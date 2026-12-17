'use strict';
/*
 * GRAVAR AULA · tela do computador + professor, num clique.
 *
 * O professor captura a tela (slides, navegador, programa) e a mesa monta uma imagem 16:9 com a câmera dele por cima, como numa
 * cena do OBS, só que pronta: slide em tela cheia com o professor no canto, lado a lado, tela na diagonal em 3D, tela dentro de
 * um notebook, professor em destaque. Câmera redonda, quadrada ou retangular, com borda, sombra e nome. Zoom suave e holofote
 * no ponto clicado, contagem regressiva antes de gravar e atalhos (Alt+1…7) para trocar o layout durante a aula.
 *
 * A aula vira uma entrada da mesa (uma das CAMs), então passa pelo PGM, pelos efeitos, pela transmissão e pela gravação como
 * qualquer câmera. O áudio é o do professor (o canal dele fica ON no Mixer) e, se ele quiser, o som do computador.
 */
(() => {
  const A = window.AndromedaAula; if (!A || typeof media === 'undefined') return;
  const KEY = 'andromeda.aula.v1', W = 1920, H = 1080;
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
  const saved = store.get();
  let s = A.normalize(saved.settings);
  const slots = { aula: Number.isInteger(saved.aulaSlot) ? saved.aulaSlot : null, teacher: Number.isInteger(saved.teacherSlot) ? saved.teacherSlot : null };
  const save = () => store.set({ settings: s, aulaSlot: slots.aula, teacherSlot: slots.teacher });
  const limit = () => Math.min(10, (typeof config !== 'undefined' && config?.limit) || 10);
  const name = i => (typeof sources !== 'undefined' && sources[i]) || 'CAM ' + (i + 1);

  // ---------- saída: um canvas 1920×1080 que a mesa trata como câmera ----------
  const out = document.createElement('canvas'); out.width = W; out.height = H; out.className = 'aula-out';
  Object.defineProperty(out, 'videoWidth', { get: () => W }); Object.defineProperty(out, 'videoHeight', { get: () => H });
  const ctx = out.getContext('2d');
  const screen = { stream: null, video: null, audio: null, label: '' };
  const live = { slot: null, from: null, start: 0, dur: 650, last: 0, prevLayout: s.layout };
  const zoom = { cur: 1, target: 1, u: .5, v: .5, cu: .5, cv: .5 }, spot = { on: false, u: .5, v: .5, a: 0 };
  let lastL = null, lastFrame = 0, raf = 0;

  // ---------- painel ----------
  const seg = (k, list) => '<div class="aula-seg" data-k="' + k + '" role="radiogroup">' + list.map(([v, t]) => '<button type="button" data-v="' + v + '" role="radio">' + t + '</button>').join('') + '</div>';
  const range = (k, label, min, max, step, unit) => '<label class="aula-range">' + label + '<input type="range" data-k="' + k + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '"><output data-o="' + k + '" data-unit="' + (unit || '') + '"></output></label>';
  const check = (k, label) => '<label class="aula-check"><input type="checkbox" data-k="' + k + '"> ' + label + '</label>';
  const panel = document.createElement('section'); panel.className = 'aula-panel'; panel.dataset.state = 'off';
  panel.innerHTML =
    '<div class="aula-head"><strong>GRAVAR AULA</strong><span class="aula-state" id="aulaState">Desligada</span><span class="aula-rec" id="aulaRec" hidden>● REC <b id="aulaClock">00:00</b></span></div>' +
    '<div class="aula-monitor" id="aulaMonitor" title="Clique na tela para dar zoom ou acender o holofote naquele ponto"><div class="aula-count" id="aulaCount" hidden></div></div>' +
    '<div class="aula-row aula-capture"><button type="button" id="aulaCapture" class="aula-primary">🖥 Capturar tela</button><button type="button" id="aulaStop" hidden>Parar captura</button>' +
    '<label>Professor <select id="aulaTeacher" aria-label="Câmera do professor"></select></label><button type="button" id="aulaWebcam" title="Liga a webcam deste computador na entrada do professor">📷 Usar webcam</button>' +
    '<label>Entrada da aula <select id="aulaSlot" aria-label="Entrada da mesa que recebe a aula"></select></label></div>' +
    '<p class="aula-info" id="aulaInfo" role="status">Toque em <b>Capturar tela</b> e escolha o monitor ou a janela da aula.</p>' +
    '<div class="aula-layouts" data-k="layout" role="radiogroup" aria-label="Layout da aula">' + A.LAYOUTS.map((l, i) => '<button type="button" data-v="' + l.id + '" role="radio" title="' + l.name + ' (Alt+' + (i + 1) + ')"><i class="aula-ico aula-ico-' + l.id + '" aria-hidden="true"></i><span>' + l.short + '</span><kbd>Alt+' + (i + 1) + '</kbd></button>').join('') + '</div>' +
    '<details class="aula-group" open><summary>Câmera do professor</summary>' +
    '<div class="aula-grid"><span class="aula-label">Formato</span>' + seg('shape', A.SHAPES) + '<span class="aula-label">Canto</span>' + seg('corner', A.CORNERS.map(([v, t]) => [v, { nw: '↖', ne: '↗', sw: '↙', se: '↘' }[v] + '<span class="sr">' + t + '</span>'])) + '</div>' +
    range('size', 'Tamanho', 10, 40, 1, '%') + range('radius', 'Cantos arredondados', 0, 50, 1, '%') + range('border', 'Borda', 0, 20, 1, ' px') +
    '<label class="aula-color">Cor da borda <input type="color" data-k="borderColor"></label>' + check('ring', 'Borda em gradiente Andromeda') + check('shadow', 'Sombra') + check('mirror', 'Espelhar câmera') +
    range('camZoom', 'Enquadrar (aproximar)', 100, 250, 5, '%') + '</details>' +
    '<details class="aula-group" open><summary>Tela e efeitos</summary>' +
    '<div class="aula-grid"><span class="aula-label">Fundo</span>' + seg('background', A.BACKGROUNDS) + '</div><label class="aula-color">Cor do fundo <input type="color" data-k="bgColor"></label>' +
    range('angle', 'Ângulo da diagonal 3D', 5, 40, 1, '°') + '<div class="aula-grid"><span class="aula-label">Diagonal</span>' + seg('direction', [['esquerda', 'Tela à esquerda'], ['direita', 'Tela à direita']]) + '</div>' +
    check('float', 'Movimento suave na diagonal') + range('margin', 'Margem', 0, 10, 1, '%') + range('screenRadius', 'Cantos da tela', 0, 6, .5, '%') +
    '<div class="aula-grid"><span class="aula-label">Clique no monitor</span>' + seg('clickAction', A.CLICKS) + '</div>' + range('zoom', 'Força do zoom', 1.25, 4, .25, '×') +
    '<button type="button" id="aulaClear">Tirar zoom e holofote (Alt+0)</button></details>' +
    '<details class="aula-group"><summary>Nome na tela</summary>' + check('nameOn', 'Mostrar nome do professor') +
    '<label class="aula-text">Nome <input type="text" data-k="name" maxlength="48" placeholder="Prof. Ana Souza"></label><label class="aula-text">Disciplina ou tema <input type="text" data-k="subtitle" maxlength="64" placeholder="Matemática · Aula 3"></label></details>' +
    '<details class="aula-group"><summary>Som</summary><p class="aula-note">A voz entra pela câmera do professor: o canal dela fica <b>ON</b> no Mixer enquanto a aula estiver ligada.</p>' +
    check('screenAudio', 'Som do computador (vídeos e programas da aula)') + range('screenVolume', 'Volume do computador', 0, 100, 1, '%') +
    '<p class="aula-note">O som do computador é escolhido ao capturar a tela. No Windows ele vem do sistema todo: use fones para a mesa não captar o próprio retorno.</p></details>' +
    '<div class="aula-row aula-go"><label>Contagem <select data-k="countdown"><option value="0">Sem contagem</option><option value="3">3 segundos</option><option value="5">5 segundos</option><option value="10">10 segundos</option></select></label>' +
    '<button type="button" id="aulaRecord" class="aula-record">● GRAVAR AULA</button><button type="button" id="aulaOff" title="Solta a entrada da mesa e para a captura">Desligar aula</button></div>' +
    '<p class="aula-note">Gravar aula coloca a aula no AR e grava em <b>Só gravar</b> (nada vai para as plataformas). Com outro programa na frente, use <b>Ctrl+Alt+Shift+1…7</b> para trocar o layout e <b>Ctrl+Alt+Shift+0</b> para tirar o zoom.</p>';
  const $a = sel => panel.querySelector(sel);
  $a('#aulaMonitor').prepend(out);
  const info = text => { $a('#aulaInfo').textContent = text; };

  // ---------- entradas ----------
  const kind = i => { const m = media[i]; return m?.element === out ? 'aula' : m?.andromeda ? 'Andromeda Cam' : m?.webcam ? 'webcam' : m?.remote ? (m.ip ? 'câmera IP' : 'Blackmagic') : m?.element ? 'mídia' : 'livre'; };
  function pickSlots() {
    const n = limit();
    if (slots.teacher === null || slots.teacher >= n) { const t = [...Array(n).keys()].find(i => ['webcam', 'Andromeda Cam'].includes(kind(i))); slots.teacher = t ?? 0; }
    if (slots.aula === null || slots.aula >= n || slots.aula === slots.teacher) {
      const free = [...Array(n).keys()].reverse().find(i => i !== slots.teacher && ['livre', 'aula'].includes(kind(i)));
      slots.aula = free ?? [...Array(n).keys()].reverse().find(i => i !== slots.teacher) ?? 0;
    }
  }
  function paintSlots() {
    pickSlots();
    for (const [id, key] of [['#aulaTeacher', 'teacher'], ['#aulaSlot', 'aula']]) {
      const sel = $a(id); if (document.activeElement === sel) continue;
      const opts = [...Array(limit()).keys()].map(i => [String(i), name(i) + ' · ' + kind(i)]);
      if (sel.options.length !== opts.length || opts.some(([v, t], k) => sel.options[k].value !== v || sel.options[k].textContent !== t)) sel.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
      sel.value = String(slots[key]);
    }
    $a('#aulaWebcam').textContent = '📷 Webcam em ' + name(slots.teacher);
  }
  const strip = i => document.querySelectorAll('.source-strip:not(.aux-strip)')[i]?.querySelector('select');
  function teacherAudioOn() {
    const sel = strip(slots.teacher); if (!sel || sel.value === 'on') return;
    sel.value = 'on'; sel.dispatchEvent(new Event('change')); log?.('Áudio de ' + name(slots.teacher) + ' em ON para a aula');
  }
  function attach() {
    pickSlots();
    const slot = slots.aula;
    if (live.slot !== null && live.slot !== slot && media[live.slot]?.element === out) { disposeMedia(live.slot); sync(); }
    if (media[slot].element !== out) {
      disposeMedia(slot); media[slot] = { element: out, url: null, webcam: false, aula: true }; cams[slot].conn = true; sync();
      mediaStatus?.(slot, 'Gravar aula · tela do computador + professor (1920×1080)');
      log?.(name(slot) + ' recebe a aula (tela + professor)');
    }
    live.slot = slot; panel.dataset.state = 'on'; teacherAudioOn(); paintSlots(); paintState(); loop();
    return slot;
  }
  function detach() {
    stopScreen(); zoom.target = 1; spot.on = false;
    if (live.slot !== null && media[live.slot]?.element === out) { disposeMedia(live.slot); sync(); log?.(name(live.slot) + ' liberada (aula desligada)'); }
    live.slot = null; panel.dataset.state = 'off'; paintSlots(); paintState();
  }
  const active = () => live.slot !== null && media[live.slot]?.element === out;

  // ---------- captura da tela ----------
  async function capture() {
    if (!navigator.mediaDevices?.getDisplayMedia) { info('Este navegador não captura a tela. Use o Andromeda Live instalado, o Chrome ou o Edge.'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 }, width: { ideal: 1920 }, height: { ideal: 1080 }, cursor: 'always' },
        audio: s.screenAudio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
        selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: s.screenAudio ? 'include' : 'exclude',
      });
    } catch (e) { info(e?.name === 'NotAllowedError' ? 'Captura cancelada. Toque em Capturar tela quando quiser.' : 'Não deu para capturar a tela: ' + (e?.message || e)); return; }
    const track = stream.getVideoTracks()[0]; if (!track) { stream.getTracks().forEach(t => t.stop()); info('A captura não trouxe imagem.'); return; }
    try { track.contentHint = 'detail'; } catch { /* sem dica */ } // texto de slide nítido
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = new MediaStream([track]);
    try { await video.play(); } catch { /* toca ao chegar o quadro */ }
    stopScreen(true);
    Object.assign(screen, { stream, video, label: track.label || '' });
    track.addEventListener('ended', () => { if (screen.video === video) { stopScreen(); info('A captura da tela terminou. Toque em Capturar tela para voltar.'); } });
    connectScreenAudio();
    attach(); describeScreen();
    if (s.layout === 'professor') setLayout('canto');
  }
  function describeScreen() {
    const t = screen.stream?.getVideoTracks()[0], st = t?.getSettings?.() || {}, surface = { monitor: 'Monitor', window: 'Janela', browser: 'Aba' }[st.displaySurface] || 'Tela';
    const size = (st.width || screen.video?.videoWidth) && (st.height || screen.video?.videoHeight) ? (st.width || screen.video.videoWidth) + '×' + (st.height || screen.video.videoHeight) : '';
    info('Tela reconhecida: ' + surface + (screen.label ? ' · ' + screen.label : '') + (size ? ' · ' + size : '') + (screen.audio ? ' · com som do computador' : '') + '. A aula está em ' + name(live.slot) + '.');
  }
  function stopScreen(keepInfo) {
    disconnectScreenAudio();
    if (screen.stream) screen.stream.getTracks().forEach(t => t.stop());
    if (screen.video) { screen.video.srcObject = null; }
    Object.assign(screen, { stream: null, video: null, label: '' });
    if (!keepInfo) paintState();
  }
  async function connectScreenAudio() {
    disconnectScreenAudio();
    const track = s.screenAudio && screen.stream?.getAudioTracks()[0]; if (!track || !window.audioMixer) return;
    try {
      const ac = await window.audioMixer.enable(); const src = ac.createMediaStreamSource(new MediaStream([track])), gain = ac.createGain();
      gain.gain.value = s.screenVolume / 100; src.connect(gain).connect(window.audioMixer.master); screen.audio = { src, gain };
    } catch (e) { info('Som do computador indisponível: ' + (e?.message || e)); }
  }
  function disconnectScreenAudio() { if (!screen.audio) return; try { screen.audio.src.disconnect(); screen.audio.gain.disconnect(); } catch { /* já solto */ } screen.audio = null; }

  // ---------- desenho ----------
  function roundPath(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + rr, y); c.lineTo(x + w - rr, y); c.arcTo(x + w, y, x + w, y + rr, rr); c.lineTo(x + w, y + h - rr); c.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    c.lineTo(x + rr, y + h); c.arcTo(x, y + h, x, y + h - rr, rr); c.lineTo(x, y + rr); c.arcTo(x, y, x + rr, y, rr); c.closePath();
  }
  const dims = el => [el?.videoWidth || el?.naturalWidth || el?.width || 0, el?.videoHeight || el?.naturalHeight || el?.height || 0];
  function cover(c, el, x, y, w, h, k, mirror) {
    const [ew, eh] = dims(el); if (!ew || !eh || w < 1 || h < 1) return false;
    const sc = Math.max(w / ew, h / eh) * (k || 1), sw = w / sc, sh = h / sc;
    c.save(); if (mirror) { c.translate(x + w, y); c.scale(-1, 1); x = 0; y = 0; }
    c.drawImage(el, (ew - sw) / 2, (eh - sh) / 2, sw, sh, x, y, w, h); c.restore(); return true;
  }
  const brand = document.createElement('canvas');
  function paintBrand() {
    brand.width = W; brand.height = H; const b = brand.getContext('2d');
    const g = b.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0A0F1D'); g.addColorStop(.55, '#11163a'); g.addColorStop(1, '#0A0F1D'); b.fillStyle = g; b.fillRect(0, 0, W, H);
    for (const [x, y, r, col] of [[W * .16, H * .18, W * .55, 'rgba(108,76,255,0.42)'], [W * .88, H * .92, W * .5, 'rgba(0,184,255,0.30)']]) { const rg = b.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(10,15,29,0)'); b.fillStyle = rg; b.fillRect(0, 0, W, H); }
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    b.fillStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 140; i++) { b.globalAlpha = .15 + rnd() * .5; b.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 1.6, 1 + rnd() * 1.6); } b.globalAlpha = 1;
  }
  paintBrand();
  const blurA = document.createElement('canvas'), blurB = document.createElement('canvas'); blurA.width = 192; blurA.height = 108; blurB.width = 24; blurB.height = 14;
  function background(t) {
    if (s.background === 'desfoque' && screen.video?.videoWidth) {
      const a = blurA.getContext('2d'), b = blurB.getContext('2d'); cover(a, screen.video, 0, 0, 192, 108); b.drawImage(blurA, 0, 0, 24, 14);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(blurB, 0, 0, W, H); ctx.fillStyle = 'rgba(10,15,29,0.45)'; ctx.fillRect(0, 0, W, H); return;
    }
    if (s.background === 'escuro') { ctx.fillStyle = '#0A0F1D'; ctx.fillRect(0, 0, W, H); return; }
    if (s.background === 'cor') { ctx.fillStyle = s.bgColor; ctx.fillRect(0, 0, W, H); return; }
    ctx.drawImage(brand, 0, 0);
  }
  function placeholder(x, y, w, h, title, sub) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#151a3d'); g.addColorStop(1, '#0d1230'); ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#e6e8f2'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '600 ' + Math.max(12, Math.round(Math.min(w, h) * .075)) + "px 'Exo 2', Montserrat, sans-serif"; ctx.fillText(title, x + w / 2, y + h / 2 - (sub ? h * .05 : 0));
    if (sub) { ctx.fillStyle = '#a9b0d2'; ctx.font = Math.max(10, Math.round(Math.min(w, h) * .045)) + 'px Inter, Montserrat, sans-serif'; ctx.fillText(sub, x + w / 2, y + h / 2 + h * .07); }
    ctx.textBaseline = 'alphabetic';
  }
  function crop() { return A.zoomCrop(zoom.cu, zoom.cv, zoom.cur); }
  function drawScreen(sr, t) {
    if (sr.alpha < .01) return;
    ctx.save(); ctx.globalAlpha = sr.alpha;
    const el = screen.video, [ew, eh] = dims(el), ok = ew > 0 && eh > 0, cr = crop();
    const sx = cr.x * ew, sy = cr.y * eh, sw = cr.w * ew, sh = cr.h * eh, fullscreen = sr.w >= W - 1 && sr.h >= H - 1;
    if (sr.laptop > .01) drawLaptop(sr, 'tampa');
    if (Math.abs(sr.tilt) > .3) {
      const th = sr.tilt + (s.float ? Math.sin(t / 2200) * 1.6 * Math.min(1, Math.abs(sr.tilt) / Math.max(1, s.angle)) : 0), rot = sr.rot + (s.float ? Math.sin(t / 3100) * .5 : 0);
      const { strips, corners } = A.tiltStrips({ ...sr, tilt: th }, 120);
      ctx.translate(sr.x + sr.w / 2, sr.y + sr.h / 2); ctx.rotate(rot * Math.PI / 180); ctx.translate(-(sr.x + sr.w / 2), -(sr.y + sr.h / 2));
      const poly = () => { ctx.beginPath(); corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = W * .04; ctx.shadowOffsetY = W * .018; ctx.fillStyle = '#05070f'; poly(); ctx.fill(); ctx.restore();
      if (ok) for (const st of strips) ctx.drawImage(el, sx + st.u0 * sw, sy, (st.u1 - st.u0) * sw, sh, st.x, st.y, st.w + .8, st.h);
      else { ctx.save(); poly(); ctx.clip(); placeholder(sr.x, sr.y, sr.w, sr.h, 'Capture a tela', 'Capturar tela, no painel Gravar aula'); ctx.restore(); }
      const gl = ctx.createLinearGradient(corners[0][0], corners[0][1], corners[2][0], corners[2][1]); gl.addColorStop(0, 'rgba(255,255,255,0.10)'); gl.addColorStop(.45, 'rgba(255,255,255,0)');
      ctx.fillStyle = gl; poly(); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
    } else {
      if (!fullscreen && sr.laptop < .5) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = W * .03; ctx.shadowOffsetY = W * .012; ctx.fillStyle = '#05070f'; roundPath(ctx, sr.x, sr.y, sr.w, sr.h, sr.radius); ctx.fill(); ctx.restore(); }
      ctx.save(); roundPath(ctx, sr.x, sr.y, sr.w, sr.h, sr.radius); ctx.clip();
      if (ok) ctx.drawImage(el, sx, sy, sw, sh, sr.x, sr.y, sr.w, sr.h); else placeholder(sr.x, sr.y, sr.w, sr.h, 'Capture a tela', 'Capturar tela, no painel Gravar aula');
      if (spot.a > .01 && ok) drawSpot(sr, cr);
      ctx.restore();
    }
    if (sr.laptop > .01) drawLaptop(sr, 'base');
    ctx.restore();
  }
  function drawSpot(sr, cr) {
    const px = sr.x + (spot.u - cr.x) / cr.w * sr.w, py = sr.y + (spot.v - cr.y) / cr.h * sr.h, R = Math.min(sr.w, sr.h) * .16;
    ctx.save(); ctx.beginPath(); ctx.rect(sr.x, sr.y, sr.w, sr.h); ctx.arc(px, py, R, 0, Math.PI * 2, true); ctx.fillStyle = 'rgba(5,7,15,' + (.62 * spot.a).toFixed(3) + ')'; ctx.fill('evenodd');
    ctx.globalAlpha *= spot.a; ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.strokeStyle = '#6C4CFF'; ctx.lineWidth = W * .0025; ctx.stroke(); ctx.restore();
  }
  // Notebook genérico (sem marca): tampa escura com câmera em cima e base prateada embaixo da tela.
  function drawLaptop(sr, part) {
    const a = Math.min(1, sr.laptop), side = sr.h * .035, top = sr.h * .05, bottom = sr.h * .07, bx = sr.x - side, by = sr.y - top, bw = sr.w + 2 * side, bh = sr.h + top + bottom;
    ctx.save(); ctx.globalAlpha *= a;
    if (part === 'tampa') {
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = W * .03; ctx.shadowOffsetY = W * .012; ctx.fillStyle = '#0d0f17'; roundPath(ctx, bx, by, bw, bh, sr.h * .045); ctx.fill(); ctx.restore();
      ctx.strokeStyle = '#2a2f45'; ctx.lineWidth = 2; roundPath(ctx, bx, by, bw, bh, sr.h * .045); ctx.stroke();
      ctx.fillStyle = '#1d2233'; ctx.beginPath(); ctx.arc(sr.x + sr.w / 2, by + top / 2, top * .16, 0, Math.PI * 2); ctx.fill();
    } else {
      const y0 = by + bh, ext = bw * .07, h = sr.h * .055, g = ctx.createLinearGradient(0, y0, 0, y0 + h); g.addColorStop(0, '#d5d9e4'); g.addColorStop(1, '#7c8193');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(bx - ext * .4, y0); ctx.lineTo(bx + bw + ext * .4, y0); ctx.lineTo(bx + bw + ext, y0 + h * .8); ctx.quadraticCurveTo(bx + bw + ext, y0 + h, bx + bw + ext * .8, y0 + h); ctx.lineTo(bx - ext * .8, y0 + h); ctx.quadraticCurveTo(bx - ext, y0 + h, bx - ext, y0 + h * .8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(40,44,60,0.55)'; roundPath(ctx, sr.x + sr.w / 2 - sr.w * .08, y0, sr.w * .16, h * .32, h * .16); ctx.fill();
    }
    ctx.restore();
  }
  function drawCam(c) {
    if (c.alpha < .01 || c.w < 2 || c.h < 2) return;
    const el = media[slots.teacher]?.element, own = el && el !== out && dims(el)[0] > 0;
    ctx.save(); ctx.globalAlpha = c.alpha;
    if (s.shadow && c.w < W - 1) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = W * .022; ctx.shadowOffsetY = W * .008; ctx.fillStyle = '#0A0F1D'; roundPath(ctx, c.x, c.y, c.w, c.h, c.r); ctx.fill(); ctx.restore(); }
    ctx.save(); roundPath(ctx, c.x, c.y, c.w, c.h, c.r); ctx.clip();
    if (!own || !cover(ctx, el, c.x, c.y, c.w, c.h, s.camZoom / 100, s.mirror)) placeholder(c.x, c.y, c.w, c.h, 'Professor', name(slots.teacher) + ' sem imagem');
    ctx.restore();
    const lw = s.border * W / 1920;
    if (lw > 0 && c.w < W - 1) {
      let st = s.borderColor; if (s.ring) { st = ctx.createLinearGradient(c.x, c.y, c.x + c.w, c.y + c.h); st.addColorStop(0, '#6C4CFF'); st.addColorStop(1, '#00B8FF'); }
      ctx.strokeStyle = st; ctx.lineWidth = lw; roundPath(ctx, c.x + lw / 2, c.y + lw / 2, c.w - lw, c.h - lw, Math.max(0, c.r - lw / 2)); ctx.stroke();
    }
    ctx.restore();
  }
  function drawName(c) {
    if (!s.nameOn || !(s.name || s.subtitle) || c.alpha < .05) return;
    const n = Math.round(H * .03), sub = Math.round(H * .021), fontN = '700 ' + n + "px 'Exo 2', Montserrat, sans-serif", fontS = '500 ' + sub + 'px Inter, Montserrat, sans-serif';
    ctx.save(); ctx.globalAlpha = c.alpha;
    ctx.font = fontN; const wn = s.name ? ctx.measureText(s.name).width : 0; ctx.font = fontS; const ws = s.subtitle ? ctx.measureText(s.subtitle).width : 0;
    const pad = n * .7, bar = n * .22, tw = Math.max(wn, ws) + pad * 2 + bar, th = (s.name ? n * 1.3 : 0) + (s.subtitle ? sub * 1.45 : 0) + n * .55;
    const m = W * s.margin / 100 || W * .02, full = c.w >= W - 1;
    let x = full ? W * .05 : c.x + c.w / 2 - tw / 2, y = full ? H * .8 : c.y + c.h + H * .014;
    if (!full && y + th > H - H * .01) y = c.y - th - H * .014;
    x = Math.min(W - m - tw, Math.max(m, x)); y = Math.min(H - th - H * .01, Math.max(H * .01, y));
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = n * .6; ctx.fillStyle = 'rgba(10,15,29,0.88)'; roundPath(ctx, x, y, tw, th, n * .35); ctx.fill(); ctx.shadowColor = 'transparent';
    const g = ctx.createLinearGradient(0, y, 0, y + th); g.addColorStop(0, '#6C4CFF'); g.addColorStop(1, '#00B8FF'); ctx.fillStyle = g; roundPath(ctx, x, y, bar, th, bar / 2); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; let ty = y + n * .3;
    if (s.name) { ty += n; ctx.font = fontN; ctx.fillStyle = '#ffffff'; ctx.fillText(s.name, x + bar + pad, ty); ty += n * .3; }
    if (s.subtitle) { ty += sub * 1.15; ctx.font = fontS; ctx.fillStyle = '#9fb6ff'; ctx.fillText(s.subtitle, x + bar + pad, ty); }
    ctx.restore();
  }
  function current(t) {
    const [ew, eh] = dims(screen.video), aspect = ew && eh ? ew / eh : 16 / 9, target = A.layout(s, W, H, aspect);
    if (s.layout !== live.prevLayout) { live.from = lastL || target; live.start = t; live.prevLayout = s.layout; }
    const k = live.from ? A.ease((t - live.start) / live.dur) : 1; if (k >= 1) live.from = null;
    return live.from ? A.mix(live.from, target, k) : target;
  }
  function draw(t) {
    const dt = Math.min(.1, Math.max(0, (t - (lastFrame || t)) / 1000)); lastFrame = t;
    const f = 1 - Math.exp(-dt * 7);
    zoom.cur += (zoom.target - zoom.cur) * f; zoom.cu += (zoom.u - zoom.cu) * f; zoom.cv += (zoom.v - zoom.cv) * f; spot.a += ((spot.on ? 1 : 0) - spot.a) * f;
    const L = current(t); lastL = L;
    ctx.save(); ctx.globalAlpha = 1; background(t); drawScreen(L.screen, t); drawCam(L.cam); drawName(L.cam); ctx.restore();
  }
  const visible = () => panel.isConnected && panel.offsetParent !== null;
  function frame(t) { if (t - live.last >= 31) { live.last = t; draw(t); } }
  function loop() {
    if (raf) return;
    const tick = t => { raf = 0; if (!active() && !visible()) return; frame(t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }
  // A mesa pede a imagem da aula no mesmo quadro em que compõe o AR: sempre o quadro mais novo, sem esperar o próximo ciclo.
  if (typeof source === 'function') { const prev = source; source = function (c, i, t) { if (active() && i === live.slot) frame(performance.now()); return prev.apply(this, arguments); }; }

  // ---------- layout, zoom e holofote ----------
  function setLayout(id) { if (!A.LAYOUTS.some(l => l.id === id)) return; s.layout = id; save(); paintControls(); if (!active()) draw(performance.now()); }
  function clearFx() { zoom.target = 1; zoom.u = zoom.v = .5; spot.on = false; }
  out.addEventListener('click', e => {
    if (s.clickAction === 'nada') return;
    const r = out.getBoundingClientRect(); if (!r.width || !r.height) return;
    const px = (e.clientX - r.left) / r.width * W, py = (e.clientY - r.top) / r.height * H, L = lastL; if (!L) return;
    let rect = L.screen;
    if (Math.abs(rect.tilt) > .3) { const c = A.tiltStrips(rect, 2).corners; rect = { ...rect, x: c[0][0], w: c[1][0] - c[0][0] }; }
    const p = A.screenPoint(px, py, rect, crop()); if (!p) return;
    if (s.clickAction === 'zoom') { if (zoom.target > 1.01) zoom.target = 1; else { zoom.target = s.zoom; zoom.u = p.u; zoom.v = p.v; } }
    else { const near = spot.on && Math.hypot(spot.u - p.u, spot.v - p.v) < .08; spot.on = !near; spot.u = p.u; spot.v = p.v; }
  });
  function hotkey(k) {
    if (!active()) return false;
    if (String(k) === '0') { clearFx(); return true; }
    const id = A.layoutForKey(k); if (!id) return false; setLayout(id); return true;
  }
  addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat || !/^Digit[0-7]$/.test(e.code) || !active()) return;
    if (hotkey(e.code.slice(5))) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ---------- gravar ----------
  const busy = () => typeof busyTx === 'function' && busyTx();
  let counting = null, recStart = 0, ours = false;
  function onAir() { const slot = attach(); if (state.pgm !== slot) { select('prv', slot); (document.querySelector('.btn-cut') || {}).click?.(); } }
  function startRecording() {
    document.querySelector('.tx-mode:not(.prod-modes) button[data-mode="record"]')?.click();
    document.getElementById('transmitYouTube')?.click(); recStart = Date.now(); ours = true;
  }
  function record() {
    if (counting) { clearInterval(counting.timer); counting = null; $a('#aulaCount').hidden = true; info('Contagem cancelada.'); paintState(); return; }
    if (busy() && !ours) { info('A mesa já está transmitindo ou gravando. Para parar, use o botão principal em Transmissão.'); return; }
    if (busy()) { document.getElementById('transmitYouTube')?.click(); ours = false; info('Gravação encerrada. O arquivo fica na pasta de gravações escolhida em Transmissão.'); return; }
    onAir();
    if (!screen.video && s.layout !== 'professor') info('Gravando sem a tela capturada: toque em Capturar tela para mostrar os slides.');
    let n = s.countdown; if (!n) { startRecording(); return; }
    const box = $a('#aulaCount'); box.hidden = false; box.textContent = n;
    counting = { timer: setInterval(() => { n--; if (n > 0) { box.textContent = n; return; } clearInterval(counting.timer); counting = null; box.hidden = true; startRecording(); paintState(); }, 1000) };
    paintState();
  }

  // ---------- controles ----------
  function paintControls() {
    for (const el of panel.querySelectorAll('[data-k]')) {
      const k = el.dataset.k, v = s[k];
      if (el.matches('.aula-seg,.aula-layouts')) el.querySelectorAll('button').forEach(b => { const on = b.dataset.v === String(v); b.setAttribute('aria-checked', on); b.classList.toggle('on', on); });
      else if (el.type === 'checkbox') el.checked = !!v;
      else if (document.activeElement !== el) el.value = String(v);
    }
    for (const o of panel.querySelectorAll('[data-o]')) { const v = s[o.dataset.o]; o.textContent = (Number.isInteger(v) ? v : v.toFixed(2).replace(/0$/, '').replace('.', ',')) + o.dataset.unit; }
    const round = s.shape === 'redonda'; $a('[data-k="radius"]').disabled = round; $a('[data-k="radius"]').closest('label').classList.toggle('off', round);
    $a('[data-k="bgColor"]').closest('label').hidden = s.background !== 'cor'; $a('[data-k="borderColor"]').closest('label').classList.toggle('off', s.ring);
  }
  function paintState() {
    const on = active(), rec = busy() && ours;
    $a('#aulaState').textContent = !on ? 'Desligada' : (screen.video ? 'Tela capturada' : 'Sem tela') + ' · ' + name(live.slot) + (state.pgm === live.slot ? ' no AR' : '');
    $a('#aulaCapture').textContent = screen.video ? '🖥 Trocar tela' : '🖥 Capturar tela'; $a('#aulaStop').hidden = !screen.video; $a('#aulaOff').disabled = !on;
    $a('#aulaRecord').textContent = counting ? '✕ CANCELAR CONTAGEM' : busy() && ours ? '■ PARAR GRAVAÇÃO' : '● GRAVAR AULA'; $a('#aulaRecord').classList.toggle('stop', (busy() && ours) || !!counting);
    $a('#aulaRec').hidden = !rec; panel.dataset.rec = rec ? 'on' : 'off';
    if (rec) { if (!recStart) recStart = Date.now(); const sec = Math.floor((Date.now() - recStart) / 1000); $a('#aulaClock').textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); } else if (!busy()) { recStart = 0; ours = false; }
  }
  panel.addEventListener('click', e => {
    const b = e.target.closest('.aula-seg button,.aula-layouts button'); if (!b) return;
    const k = b.parentElement.dataset.k; if (k === 'layout') { setLayout(b.dataset.v); return; }
    s = A.normalize({ ...s, [k]: b.dataset.v }); save(); paintControls();
  });
  panel.addEventListener('input', e => {
    const el = e.target, k = el.dataset?.k; if (!k || el.closest('.aula-seg')) return;
    s = A.normalize({ ...s, [k]: el.type === 'checkbox' ? el.checked : el.type === 'range' || el.tagName === 'SELECT' && k === 'countdown' ? Number(el.value) : el.value }); save(); paintControls();
    if (k === 'screenVolume' && screen.audio) screen.audio.gain.gain.value = s.screenVolume / 100;
    if (k === 'screenAudio') { if (!s.screenAudio) disconnectScreenAudio(); else if (screen.stream?.getAudioTracks().length) connectScreenAudio(); else if (screen.stream) info('Para trazer o som do computador, toque em Trocar tela e permita o áudio.'); }
  });
  panel.addEventListener('change', e => { if (e.target.dataset?.k === 'countdown') { s = A.normalize({ ...s, countdown: e.target.value }); save(); } });
  $a('#aulaCapture').onclick = capture;
  $a('#aulaStop').onclick = () => { stopScreen(); info('Captura parada. A aula continua na mesa com o professor.'); };
  $a('#aulaOff').onclick = () => { detach(); info('Aula desligada: a entrada voltou a ficar livre.'); };
  $a('#aulaRecord').onclick = record;
  $a('#aulaClear').onclick = clearFx;
  $a('#aulaWebcam').onclick = async () => {
    if (!window.andromedaWebcam?.open) { info('Webcam indisponível nesta mesa.'); return; }
    await window.andromedaWebcam.open(slots.teacher); teacherAudioOn(); paintSlots();
  };
  $a('#aulaTeacher').onchange = e => {
    const v = Number(e.target.value); if (v === slots.aula) slots.aula = null; slots.teacher = v; save();
    if (active()) attach(); else paintSlots();
  };
  $a('#aulaSlot').onchange = e => {
    const v = Number(e.target.value); if (v === slots.teacher) { info('A entrada da aula precisa ser diferente da câmera do professor.'); paintSlots(); return; }
    slots.aula = v; save(); if (active()) attach(); else paintSlots();
  };
  paintControls(); paintSlots(); paintState(); draw(performance.now());
  setInterval(() => { paintState(); paintSlots(); if (visible()) loop(); }, 700);

  const operationPage = typeof operation !== 'undefined' ? operation : document.querySelector('.main');
  operationPage?.append(panel); window.aulaPanel = panel;
  window.andromedaAula = { active, hotkey, capture, attach, detach, setLayout, settings: () => ({ ...s }), canvas: out, draw: () => draw(performance.now()) };
})();
