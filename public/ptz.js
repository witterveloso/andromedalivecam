'use strict';
/*
 * PTZ (0.58): o painel Controle de câmera passa a mover câmeras PTZ de rede.
 *
 * A imagem da PTZ chega pelo RTSP (Câmeras IP) ou por outra entrada; o controle é ligado no mesmo canal, em Câmeras IP →
 * Controle PTZ (VISCA sobre IP). Com esse canal escolhido no Controle de câmera, o quadrado de enquadramento vira JOYSTICK
 * (quanto mais longe do centro, mais rápido a câmera gira; soltou, ela para), o zoom vira zoom contínuo, o foco ganha AUTO e
 * MANUAL, as 4 posições ficam guardadas na própria câmera e o botão PARAR (ou a tecla Esc) interrompe qualquer movimento.
 *
 * Como no celular, o controle nasce DESLIGADO: nada é enviado à câmera até o operador ativar o painel. Os comandos vão ao
 * serviço local (rotas /api/ptz, com o token da sessão), no máximo 20 por segundo, repetidos enquanto o operador segura o
 * joystick: se a mesa travar, o serviço para a câmera sozinho em meio segundo.
 */
(() => {
  const P = window.andromedaCamCtl, panel = typeof camCtlPanel !== 'undefined' ? camCtlPanel : null;
  if (!P || !panel) return;
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
  const META_KEY = 'andromeda.ptz.presets.v1', OPT_KEY = 'andromeda.ptz.opts.v1', SPEED_KEY = 'andromeda.ptz.speed.v1', MARKS = 4;
  const meta = store.get(META_KEY, {}), opts = store.get(OPT_KEY, {});
  const cfgOf = slot => (typeof ptzConfigOf === 'function' ? ptzConfigOf(slot) : null);
  const live = new Map(); // canal → estado informado pelo serviço local
  const camName = i => (typeof sources !== 'undefined' && sources[i]) || 'CAM ' + (i + 1);
  const say = msg => { try { log(msg); } catch { /* antes da mesa pronta */ } };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- serviço local ---------- */
  async function api(route, body) {
    const s = (typeof liveTx !== 'undefined' && liveTx.session) || (typeof checkBridge === 'function' ? await checkBridge() : null);
    if (!s) throw Error('Inicie o serviço local primeiro.');
    const r = await fetch('/api/ptz/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify(body || {}) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || 'O serviço local recusou o comando da PTZ (' + r.status + ').');
    return data;
  }
  async function refresh() {
    try { const st = await api('estado', {}); live.clear(); for (const c of st.cameras || []) live.set(c.slot, c); } catch { return; }
    // Programa reaberto: o serviço local esqueceu as câmeras; a mesa lembra e liga de novo (ligar não move a câmera).
    for (let slot = 0; slot < 10; slot++) { const cfg = cfgOf(slot), cur = live.get(slot); if (cfg && (!cur || cur.host !== cfg.host || cur.port !== cfg.port || cur.protocol !== cfg.protocol)) connect(slot).catch(() => {}); }
  }
  async function connect(slot, test = false) {
    const cfg = cfgOf(slot) || { protocol: 'nenhum' };
    const st = await api('conectar', { slot, ...cfg, test });
    if (st.connected) live.set(slot, st); else live.delete(slot);
    paint(); return st;
  }

  /* ---------- movimento: um "estado do joystick" por câmera, enviado no máximo 20 vezes por segundo ---------- */
  const motion = new Map();
  const mOf = slot => { if (!motion.has(slot)) motion.set(slot, { hand: { pan: 0, tilt: 0, zoom: 0, focus: 0 }, auto: null, sentAt: 0, dirty: false, inflight: false, moving: false, handAt: 0 }); return motion.get(slot); };
  const has = slot => live.has(slot);
  const moving = v => !!(v && (v.pan || v.tilt || v.zoom || v.focus));
  // A mão do operador manda: enquanto ele mexe, o tracking espera.
  function setHand(slot, change) {
    if (!has(slot) || !camCtl.enabled) return false;
    const m = mOf(slot); Object.assign(m.hand, change); m.dirty = true; if (moving(m.hand)) m.handAt = performance.now();
    pump(); return true;
  }
  function setAuto(slot, vec) {
    if (!has(slot) || !camCtl.enabled) return false; const m = mOf(slot), next = vec ? { pan: vec.pan || 0, tilt: vec.tilt || 0, zoom: vec.zoom || 0, focus: 0 } : null;
    const same = (a, b) => (!a && !b) || (a && b && a.pan === b.pan && a.tilt === b.tilt && a.zoom === b.zoom);
    if (!same(m.auto, next)) { m.auto = next; m.dirty = true; } return true; // igual ao anterior: só a repetição de segurança (a cada 150 ms)
  }
  const handActive = slot => { const m = motion.get(slot); return !!m && (moving(m.hand) || performance.now() - m.handAt < 400); };
  function pump() {
    const now = performance.now();
    for (const [slot, m] of motion) {
      if (m.inflight || !has(slot)) continue;
      const v = moving(m.hand) ? m.hand : m.auto, go = moving(v) && camCtl.enabled;
      if (go && (m.dirty || now - m.sentAt > 150)) { m.inflight = true; m.dirty = false; m.sentAt = now; m.moving = true; api('mover', { slot, pan: v.pan, tilt: v.tilt, zoom: v.zoom, focus: v.focus }).catch(e => note(slot, e.message)).finally(() => { m.inflight = false; }); }
      else if (!go && m.moving) { m.inflight = true; m.moving = false; m.dirty = false; api('parar', { slot }).catch(e => note(slot, e.message)).finally(() => { m.inflight = false; }); }
    }
  }
  setInterval(pump, 50);
  // PARAR: interrompe qualquer movimento de todas as PTZ na hora (e desliga o tracking delas, para ninguém girar de novo).
  function stopAll(reason) {
    for (const m of motion.values()) { m.hand = { pan: 0, tilt: 0, zoom: 0, focus: 0 }; m.auto = null; m.moving = false; m.dirty = false; m.handAt = 0; }
    if (live.size) api('parar', { slot: 'all' }).catch(() => {});
    for (const slot of live.keys()) if (window.andromedaTracking?.info(slot)?.on) window.andromedaTracking.set(slot, false);
    resetControls(); say('PTZ: PARAR' + (reason ? ' (' + reason + ')' : '') + '.');
  }
  camCtl.ptzWasOn = camCtl.enabled;
  setInterval(() => { if (camCtl.ptzWasOn && !camCtl.enabled && live.size) { for (const m of motion.values()) { m.hand = { pan: 0, tilt: 0, zoom: 0, focus: 0 }; m.auto = null; } api('parar', { slot: 'all' }).catch(() => {}); } camCtl.ptzWasOn = camCtl.enabled; }, 200);

  /* ---------- posições (guardadas na própria câmera; aqui só o nome e se estão ocupadas) ---------- */
  const keyOf = slot => { const c = cfgOf(slot); return c ? c.host + ':' + c.port : 'slot' + slot; };
  const marks = slot => (meta[keyOf(slot)] ||= Array(MARKS).fill(null));
  const optsOf = slot => (opts[keyOf(slot)] ||= { previewRecall: null });
  const lastBy = {};
  async function save(slot, n) {
    if (!has(slot)) return false;
    try { await api('posicao', { slot, action: 'gravar', n }); } catch (e) { note(slot, e.message); return false; }
    const list = marks(slot); list[n] = { name: list[n]?.name || 'Posição ' + (n + 1), at: Date.now() }; store.set(META_KEY, meta); lastBy[slot] = n;
    say('PTZ ' + camName(slot) + ': posição ' + (n + 1) + ' gravada na câmera.'); dispatchEvent(new CustomEvent('andromeda:preset', { detail: { slot, n, saved: true } })); paint(); return true;
  }
  function recall(slot, n, seconds = camCtl.glideSeconds) {
    if (!has(slot) || !camCtl.enabled || !marks(slot)[n]) return false;
    const m = mOf(slot); m.hand = { pan: 0, tilt: 0, zoom: 0, focus: 0 }; m.auto = null; m.moving = false; lastBy[slot] = n;
    window.andromedaTracking?.holdOff?.(slot, Math.max(2, seconds + 1.5));
    api('posicao', { slot, action: 'chamar', n, seconds }).catch(e => note(slot, e.message)); paint(); return true;
  }
  function clear(slot, n) {
    marks(slot)[n] = null; store.set(META_KEY, meta); if (lastBy[slot] === n) lastBy[slot] = null;
    if (has(slot)) api('posicao', { slot, action: 'apagar', n }).catch(() => {});
    dispatchEvent(new CustomEvent('andromeda:preset', { detail: { slot, n, saved: false } })); paint();
  }
  function rename(slot, n, name) { const list = marks(slot); if (!list[n]) return; list[n].name = String(name || '').trim().slice(0, 24) || 'Posição ' + (n + 1); store.set(META_KEY, meta); paint(); }

  // As MARCAÇÕES (tecla P e 1 a 4 sobre o PREVIEW) e a caixa POSIÇÕES passam a chamar e gravar posições da PTZ também.
  const base = { connected: P.connected, presetOf: P.presetOf, recallFor: P.recallFor, saveFor: P.saveFor, lastOf: P.lastOf };
  Object.assign(P, {
    connected: slot => has(slot) || base.connected(slot),
    presetOf: (slot, n) => (has(slot) ? (n < MARKS && marks(slot)[n] ? { ...marks(slot)[n], ptz: true } : null) : base.presetOf(slot, n)),
    recallFor: (slot, n) => (has(slot) ? recall(slot, n) : base.recallFor(slot, n)),
    saveFor: (slot, n) => (has(slot) ? (save(slot, n), true) : base.saveFor(slot, n)),
    lastOf: slot => (has(slot) ? lastBy[slot] ?? null : base.lastOf(slot)),
  });

  // Chamar a posição ao pôr a câmera no PREVIEW (se o operador escolheu): nunca move a câmera que está no AR.
  let lastPrv = typeof state !== 'undefined' ? state.prv : null;
  setInterval(() => {
    if (typeof state === 'undefined' || state.prv === lastPrv) return; lastPrv = state.prv;
    const slot = state.prv; if (!(slot >= 0 && slot < 10) || !has(slot) || state.pgm === slot || !camCtl.enabled) return;
    const n = optsOf(slot).previewRecall; if (n !== null && n !== undefined && marks(slot)[n]) { recall(slot, n); say('PTZ ' + camName(slot) + ' no PREVIEW: indo para ' + marks(slot)[n].name + '.'); }
  }, 150);

  /* ---------- painel (dentro do Controle de câmera) ---------- */
  const body = document.createElement('div'); body.className = 'camctl-ptz'; body.hidden = true;
  body.innerHTML = '<div class="ptz-head"><b>PTZ</b><span id="ptzInfo"></span><span id="ptzLink" class="ptz-link"></span></div>' +
    '<div class="ptz-row"><div class="camctl-joywrap"><div class="camctl-pad camctl-joy ptz-joy" id="ptzJoy" role="slider" tabindex="0" aria-label="Joystick da PTZ: arraste para girar, solte para parar; setas também" aria-valuetext="parada"><span class="camctl-joy-ar" aria-hidden="true"><b>▲</b><b>▶</b><b>▼</b><b>◀</b></span><i id="ptzKnob"></i></div>' +
    '<div class="camctl-rocker" role="group" aria-label="Zoom da PTZ: segure"><button type="button" class="ptz-hold" data-z="1" title="Segure para fechar o zoom (tele)">T</button><button type="button" class="ptz-hold" data-z="-1" title="Segure para abrir o zoom (grande angular)">W</button></div></div>' +
    '<div class="ptz-side"><button type="button" id="ptzStop" class="ptz-stop" title="Para qualquer movimento das câmeras PTZ na hora (tecla Esc também)">■ PARAR</button>' +
    '<label class="camctl-zoom">Velocidade <input id="ptzSpeed" type="range" min="0.15" max="1" step="0.05"><output id="ptzSpeedOut"></output></label><small class="ptz-note" id="ptzNote"></small></div></div>' +
    '<div class="ptz-row ptz-zoomrow"><span class="camctl-hint">Zoom</span><button type="button" class="ptz-hold" data-z="-1" title="Segure para abrir o zoom">− Abrir</button><input id="ptzZoom" type="range" min="-1" max="1" step="0.01" value="0" aria-label="Zoom contínuo: segure para um lado; solte para parar"><button type="button" class="ptz-hold" data-z="1" title="Segure para fechar o zoom">+ Fechar</button></div>' +
    '<div class="ptz-row"><span class="camctl-hint">Foco</span><div class="camctl-seg" id="ptzFocusMode" role="radiogroup" aria-label="Modo do foco"><button type="button" data-mode="auto" role="radio">AUTO</button><button type="button" data-mode="manual" role="radio">MANUAL</button></div>' +
    '<button type="button" class="ptz-hold" data-f="-1" title="Segure para focar mais perto">Perto</button><button type="button" class="ptz-hold" data-f="1" title="Segure para focar mais longe">Longe</button><button type="button" id="ptzOnePush" title="Foca uma vez sozinho e fica no MANUAL">Focar agora</button></div>' +
    '<div class="camctl-sec" id="ptzBank"><span class="camctl-hint">4 posições guardadas na câmera</span><div class="camctl-bank-top"><div class="camctl-seg" id="ptzPresetMode" role="radiogroup" aria-label="O que fazer ao tocar numa posição"><button type="button" data-pm="call" role="radio" title="Leva a câmera até a posição">CHAMAR</button><button type="button" data-pm="save" role="radio" title="Grava na câmera o enquadramento atual">GRAVAR</button><button type="button" data-pm="name" role="radio" title="Dá nome à posição (Púlpito, Coral, Plano geral)">NOMEAR</button><button type="button" data-pm="clear" role="radio" title="Apaga a posição">APAGAR</button></div>' +
    '<label class="camctl-glide">Chegar em <select id="ptzGlide" aria-label="Tempo para chegar à posição"><option value="0">na hora</option><option value="1">1 s</option><option value="2">2 s</option><option value="3">3 s</option><option value="5">5 s</option></select></label></div>' +
    '<div class="camctl-presets" id="ptzPresets" role="group" aria-label="Posições da PTZ"></div>' +
    '<label class="ptz-prv">Ao pôr no PREVIEW <select id="ptzPrv" aria-label="Posição a chamar quando a câmera for para o PREVIEW"></select></label><small class="camctl-pnote" id="ptzPNote"></small></div>' +
    '<datalist id="ptzNames"><option value="Púlpito"><option value="Coral"><option value="Plano geral"><option value="Altar"><option value="Banda"><option value="Plateia"></datalist>';
  (panel.querySelector('.camctl-controls') || panel).append(body);
  const pq = s => body.querySelector(s);
  let presetMode = 'call', noteText = '', noteAt = 0, joyDrag = false;
  const note = (slot, text) => { if (slot === camCtl.slot) { noteText = text; noteAt = performance.now(); } };
  const presetBox = pq('#ptzPresets'), pbtns = [];
  for (let n = 0; n < MARKS; n++) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'camctl-preset'; b.dataset.n = String(n + 1);
    b.innerHTML = '<i>' + (n + 1) + '</i><b></b><small></small><input class="ptz-name" list="ptzNames" maxlength="24" hidden>'; presetBox.append(b); pbtns.push(b);
    const input = b.querySelector('input');
    for (const t of ['click', 'keydown', 'pointerdown']) input.addEventListener(t, e => e.stopPropagation());
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
    input.addEventListener('change', () => { rename(camCtl.slot, n, input.value); presetMode = 'call'; paint(); });
    b.onclick = () => {
      const slot = camCtl.slot, p = marks(slot)[n];
      if (presetMode === 'save') { save(slot, n); presetMode = 'call'; }
      else if (presetMode === 'clear') { clear(slot, n); presetMode = 'call'; }
      else if (presetMode === 'name') { if (!p) { note(slot, 'Grave a posição ' + (n + 1) + ' antes de dar nome.'); paint(); return; } input.hidden = false; input.value = p.name; input.focus(); input.select(); return; }
      else if (!p) note(slot, 'Posição ' + (n + 1) + ' vazia: use GRAVAR para guardar o enquadramento atual.');
      else recall(slot, n);
      paint();
    };
  }
  for (const btn of pq('#ptzPresetMode').children) btn.onclick = () => { presetMode = btn.dataset.pm; paint(); };
  pq('#ptzGlide').onchange = e => { camCtl.glideSeconds = Number(e.target.value) || 0; store.set('andromeda.camctl.glide.v1', camCtl.glideSeconds); };
  pq('#ptzPrv').onchange = e => { optsOf(camCtl.slot).previewRecall = e.target.value === '' ? null : Number(e.target.value); store.set(OPT_KEY, opts); };
  pq('#ptzStop').onclick = () => stopAll('botão');
  const speed = () => clamp(Number(store.get(SPEED_KEY, 0.7)) || 0.7, 0.15, 1);
  pq('#ptzSpeed').value = String(speed()); pq('#ptzSpeed').oninput = e => { store.set(SPEED_KEY, Number(e.target.value)); paint(); };

  // Joystick: o ponto vai aonde o dedo está; a distância do centro é a velocidade (curva suave perto do centro).
  const joy = pq('#ptzJoy'), knob = pq('#ptzKnob');
  const curve = v => Math.sign(v) * Math.pow(Math.min(1, Math.abs(v)), 1.6);
  function joyTo(e) {
    const r = joy.getBoundingClientRect(); if (!r.width || !r.height) return;
    let x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1), y = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } // 0.59: alavanca redonda
    knob.style.left = (50 + x * 30) + '%'; knob.style.top = (50 + y * 30) + '%'; // a alavanca fica dentro da base redonda
    const k = speed(); setHand(camCtl.slot, { pan: Math.round(curve(x) * k * 100) / 100, tilt: Math.round(-curve(y) * k * 100) / 100 });
    joy.setAttribute('aria-valuetext', (x < 0 ? 'esquerda ' : 'direita ') + Math.round(Math.abs(x) * 100) + '%, ' + (y < 0 ? 'para cima ' : 'para baixo ') + Math.round(Math.abs(y) * 100) + '%');
  }
  function joyRelease() { joyDrag = false; knob.style.left = '50%'; knob.style.top = '50%'; joy.setAttribute('aria-valuetext', 'parada'); setHand(camCtl.slot, { pan: 0, tilt: 0 }); }
  joy.addEventListener('pointerdown', e => { e.stopPropagation(); if (!has(camCtl.slot)) return; joyDrag = true; joy.setPointerCapture?.(e.pointerId); joyTo(e); });
  joy.addEventListener('pointermove', e => { if (joyDrag) joyTo(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) joy.addEventListener(t, () => { if (joyDrag) joyRelease(); });
  const keysDown = new Set();
  const keyVec = () => { const k = speed() * 0.45; return { pan: (keysDown.has('ArrowRight') ? k : 0) - (keysDown.has('ArrowLeft') ? k : 0), tilt: (keysDown.has('ArrowUp') ? k : 0) - (keysDown.has('ArrowDown') ? k : 0) }; };
  joy.addEventListener('keydown', e => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); e.stopPropagation(); keysDown.add(e.key); setHand(camCtl.slot, keyVec()); });
  joy.addEventListener('keyup', e => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); keysDown.delete(e.key); setHand(camCtl.slot, keyVec()); });
  joy.addEventListener('blur', () => { if (keysDown.size) { keysDown.clear(); setHand(camCtl.slot, { pan: 0, tilt: 0 }); } });
  // Zoom contínuo: a barra volta ao centro ao soltar; os botões funcionam enquanto seguros.
  const zoom = pq('#ptzZoom');
  zoom.addEventListener('input', () => setHand(camCtl.slot, { zoom: Math.round(Number(zoom.value) * 100) / 100 }));
  for (const t of ['change', 'pointerup', 'pointercancel', 'blur']) zoom.addEventListener(t, () => { zoom.value = '0'; setHand(camCtl.slot, { zoom: 0 }); });
  for (const b of body.querySelectorAll('.ptz-hold')) {
    const axis = b.dataset.z ? 'zoom' : 'focus', v = Number(b.dataset.z || b.dataset.f) * (axis === 'zoom' ? 0.6 : 0.4);
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); if (axis === 'focus' && live.get(camCtl.slot)?.focusMode !== 'manual') focusMode('manual'); setHand(camCtl.slot, { [axis]: v }); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => setHand(camCtl.slot, { [axis]: 0 }));
  }
  function focusMode(mode) { const slot = camCtl.slot; if (!has(slot) || !camCtl.enabled) return; api('mover', { slot, focusMode: mode }).then(st => { live.set(slot, st); paint(); }).catch(e => note(slot, e.message)); }
  for (const btn of pq('#ptzFocusMode').children) btn.onclick = () => focusMode(btn.dataset.mode);
  pq('#ptzOnePush').onclick = () => { const slot = camCtl.slot; if (!has(slot) || !camCtl.enabled) return; api('mover', { slot, onePush: true }).catch(e => note(slot, e.message)); };
  function resetControls() { joyDrag = false; keysDown.clear(); knob.style.left = '50%'; knob.style.top = '50%'; zoom.value = '0'; }

  // Esc faz o mesmo que PARAR quando uma PTZ está se movendo ou seguindo alguém (antes dos outros atalhos da mesa).
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || document.querySelector('.trk-drawing')) return;
    const busy = [...motion.values()].some(m => m.moving || moving(m.hand) || moving(m.auto)) || [...live.keys()].some(s => window.andromedaTracking?.info(s)?.on);
    if (busy) stopAll('tecla Esc');
  }, true);

  function paint() {
    const slot = camCtl.slot, st = live.get(slot), on = !!st;
    body.hidden = !on; panel.dataset.ptz = String(on);
    if (!on) return;
    pq('#ptzInfo').textContent = (st.protocol === 'sony' ? 'VISCA sobre IP' : 'VISCA UDP') + ' · ' + st.host + ':' + st.port;
    const link = pq('#ptzLink'); link.textContent = st.answering ? 'respondendo' : 'sem resposta ainda'; link.dataset.ok = String(!!st.answering);
    pq('#ptzSpeedOut').textContent = Math.round(speed() * 100) + '%';
    for (const btn of pq('#ptzFocusMode').children) btn.setAttribute('aria-checked', String(btn.dataset.mode === (st.focusMode || 'auto')));
    for (const btn of pq('#ptzPresetMode').children) btn.setAttribute('aria-checked', String(btn.dataset.pm === presetMode));
    pq('#ptzBank').dataset.mode = presetMode; if (document.activeElement !== pq('#ptzGlide')) pq('#ptzGlide').value = String(camCtl.glideSeconds);
    const list = marks(slot);
    pbtns.forEach((b, n) => {
      const p = list[n], input = b.querySelector('input'); b.dataset.filled = String(!!p); b.setAttribute('aria-pressed', String(!!p && lastBy[slot] === n));
      b.querySelector('b').textContent = p ? p.name : 'Posição ' + (n + 1); b.querySelector('small').textContent = p ? 'na câmera' : 'vazio';
      if (presetMode !== 'name' && document.activeElement !== input) input.hidden = true;
      b.title = p ? p.name + ' (posição ' + (n + 1) + '): tecla ' + (n + 1) + ' nas MARCAÇÕES' : 'Posição ' + (n + 1) + ' vazia';
    });
    const prv = pq('#ptzPrv'), want = ['<option value="">não mover</option>', ...list.map((p, n) => p ? '<option value="' + n + '"></option>' : '').filter(Boolean)].join('');
    if (prv.dataset.sig !== want + list.map(p => p?.name).join('|')) { prv.innerHTML = want; [...prv.options].slice(1).forEach(o => { o.textContent = list[+o.value].name; }); prv.dataset.sig = want + list.map(p => p?.name).join('|'); }
    const sel = optsOf(slot).previewRecall; if (document.activeElement !== prv) prv.value = sel === null || sel === undefined || !list[sel] ? '' : String(sel);
    const hint = { call: 'Toque numa posição para levar a câmera até ela. Nas MARCAÇÕES (tecla P), as teclas 1 a 4 chamam as posições.', save: 'GRAVAR: toque na posição onde guardar o enquadramento atual da câmera.', name: 'NOMEAR: toque na posição e escreva o nome (Púlpito, Coral, Plano geral).', clear: 'APAGAR: toque na posição que deve ficar vazia.' }[presetMode];
    pq('#ptzPNote').textContent = hint;
    const text = performance.now() - noteAt < 5000 ? noteText : window.andromedaTracking?.info(slot)?.on ? 'Tracking ligado: mexer no joystick pausa o tracking por alguns segundos.' : 'Quanto mais longe do centro, mais rápido. Soltou, para.';
    if (pq('#ptzNote').textContent !== text) pq('#ptzNote').textContent = text;
  }
  setInterval(paint, 400); setInterval(refresh, 3000); setTimeout(refresh, 600);

  window.andromedaPtz = {
    has, state: slot => live.get(slot) || null, connect: slot => connect(slot), test: slot => connect(slot, true), cameras: () => [...live.keys()],
    disconnect: slot => { if (typeof ptzConfigSet === 'function') ptzConfigSet(slot, null); return connect(slot); },
    hand: setHand, drive: setAuto, handActive, stopAll, recall, save, clear, rename, presets: slot => marks(slot).slice(), options: slot => ({ ...optsOf(slot) }),
    position: slot => (has(slot) ? api('posicao', { slot, action: 'ler' }).then(r => r.position).catch(() => null) : Promise.resolve(null)),
    paint, refresh, api, pump,
  };
})();
