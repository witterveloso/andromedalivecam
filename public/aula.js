'use strict';
/*
 * GRAVAR AULA · tela do computador + professor, num clique.
 *
 * O professor captura a tela (slides, navegador, programa) e a mesa monta uma imagem 16:9 com a câmera dele por cima, como numa
 * cena do OBS, só que pronta: slide em tela cheia com o professor no canto, lado a lado, tela na diagonal em 3D, tela dentro de
 * um notebook, professor em destaque. Câmera redonda, quadrada ou retangular, com borda, sombra e nome. Zoom suave e holofote
 * no ponto clicado, contagem regressiva antes de gravar e atalhos (só o número: 1…7) para trocar o layout durante a aula.
 *
 * 0.55: o professor mexe no slide de dentro da mesa, gravando: o clique no monitor da aula vira clique na janela capturada, a
 * rodinha rola e os botões (ou 8 e 9) voltam e passam o slide (programa instalado no Windows; veja controle-tela.cjs). A câmera do
 * professor pode ser uma Andrômeda Cam (celular), uma webcam, uma câmera USB ou uma placa de captura do computador.
 *
 * A aula vira uma entrada da mesa (uma das CAMs), então passa pelo PGM, pelos efeitos, pela transmissão e pela gravação como
 * qualquer câmera. O áudio é o do professor (o canal dele fica ON no Mixer) e, se ele quiser, o som do computador.
 */
(() => {
  const A = window.AndromedaAula; if (!A || typeof media === 'undefined') return;
  const KEY = 'andromeda.aula.v1', W = 1920, H = 1080;
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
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
  const pausa = { on: false, a: 0 }; // 0.59: INTERVALO — cartão "Já voltamos" por cima da aula (a gravação continua)
  let lastL = null, lastFrame = 0, raf = 0;

  // ---------- painel ----------
  const seg = (k, list) => '<div class="aula-seg" data-k="' + k + '" role="radiogroup">' + list.map(([v, t]) => '<button type="button" data-v="' + v + '" role="radio">' + t + '</button>').join('') + '</div>';
  const range = (k, label, min, max, step, unit) => '<label class="aula-range">' + label + '<input type="range" data-k="' + k + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '"><output data-o="' + k + '" data-unit="' + (unit || '') + '"></output></label>';
  const check = (k, label) => '<label class="aula-check"><input type="checkbox" data-k="' + k + '"> ' + label + '</label>';
  const panel = document.createElement('section'); panel.className = 'aula-panel'; panel.dataset.state = 'off';
  panel.innerHTML =
    '<div class="aula-head"><strong>GRAVAR AULA</strong><span class="aula-state" id="aulaState">Desligada</span><span class="aula-rec" id="aulaRec" hidden>● REC <b id="aulaClock">00:00</b></span></div>' +
    '<div class="aula-monitor" id="aulaMonitor" tabindex="0" title="Clique no slide para mexer nele (Controlar a tela), ou para dar zoom ou acender o holofote naquele ponto"><div class="aula-count" id="aulaCount" hidden></div></div>' +
    '<div class="aula-row aula-control"><button type="button" id="aulaPrev" title="Volta o slide da tela capturada (tecla 8)">◀ Slide anterior <kbd>8</kbd></button><button type="button" id="aulaNext" class="aula-primary" title="Passa o slide da tela capturada (tecla 9)">Próximo slide ▶ <kbd>9</kbd></button>' +
    '<span class="aula-ctl" id="aulaCtl" role="status"></span></div>' +
    '<div class="aula-grid aula-click"><span class="aula-label">Clique no monitor</span>' + seg('clickAction', A.CLICKS) + '</div>' +
    '<div class="aula-row aula-capture"><button type="button" id="aulaCapture" class="aula-primary">🖥 Capturar tela</button><button type="button" id="aulaStop" hidden>Parar captura</button>' +
    '<label class="aula-cam">📷 Câmera do professor <select id="aulaCam" aria-label="Câmera do professor: Andrômeda Cam, webcam, câmera USB ou placa de captura"></select></label></div>' +
    '<div class="aula-invite" id="aulaInvite" hidden><canvas id="aulaQr" role="img" aria-label="QR code do convite da Andrômeda Cam"></canvas><div class="aula-invite-text"><b>Andrômeda Cam do professor</b>' +
    '<span>Aponte a câmera do celular para o QR code, ou envie o link. A câmera entra sozinha quando o celular abrir o convite.</span><input type="text" id="aulaInviteLink" readonly aria-label="Link do convite">' +
    '<div class="aula-row"><button type="button" id="aulaInviteCopy">Copiar link</button><a id="aulaInviteWa" target="_blank" rel="noopener">WhatsApp</a><button type="button" id="aulaInviteClose">Fechar</button></div></div></div>' +
    '<p class="aula-info" id="aulaInfo" role="status">Toque em <b>Capturar tela</b> e escolha o monitor ou a janela da aula.</p>' +
    '<div class="aula-layouts" data-k="layout" role="radiogroup" aria-label="Layout da aula">' + A.LAYOUTS.map((l, i) => '<button type="button" data-v="' + l.id + '" role="radio" title="' + l.name + ' (tecla ' + (i + 1) + ')"><i class="aula-ico aula-ico-' + l.id + '" aria-hidden="true"></i><span>' + l.short + '</span><kbd>' + (i + 1) + '</kbd></button>').join('') + '</div>' +
    '<details class="aula-group" open><summary>Câmera do professor</summary>' +
    '<div class="aula-grid"><span class="aula-label">Formato</span>' + seg('shape', A.SHAPES) + '<span class="aula-label">Canto</span>' + seg('corner', A.CORNERS.map(([v, t]) => [v, { nw: '↖', ne: '↗', sw: '↙', se: '↘' }[v] + '<span class="sr">' + t + '</span>'])) + '</div>' +
    range('size', 'Tamanho', 10, 40, 1, '%') + range('radius', 'Cantos arredondados', 0, 50, 1, '%') + range('border', 'Borda', 0, 20, 1, ' px') +
    '<label class="aula-color">Cor da borda <input type="color" data-k="borderColor"></label>' + check('ring', 'Borda em gradiente Andromeda') + check('shadow', 'Sombra') + check('mirror', 'Espelhar câmera') +
    range('camZoom', 'Enquadrar (aproximar)', 100, 250, 5, '%') + '</details>' +
    '<details class="aula-group" open><summary>Tela e efeitos</summary>' +
    '<div class="aula-grid"><span class="aula-label">Fundo</span>' + seg('background', A.BACKGROUNDS) + '</div><label class="aula-color">Cor do fundo <input type="color" data-k="bgColor"></label>' +
    range('angle', 'Ângulo da diagonal 3D', 5, 40, 1, '°') + '<div class="aula-grid"><span class="aula-label">Diagonal</span>' + seg('direction', [['esquerda', 'Tela à esquerda'], ['direita', 'Tela à direita']]) + '</div>' +
    check('float', 'Movimento suave na diagonal') + range('margin', 'Margem', 0, 10, 1, '%') + range('screenRadius', 'Cantos da tela', 0, 6, .5, '%') +
    range('zoom', 'Força do zoom', 1.25, 4, .25, '×') +
    '<button type="button" id="aulaClear">Tirar zoom e holofote (tecla 0)</button></details>' +
    '<details class="aula-group"><summary>Entradas da mesa</summary><div class="aula-row"><label>Entrada do professor <select id="aulaTeacher" aria-label="Entrada da mesa com a câmera do professor"></select></label>' +
    '<label>Entrada da aula <select id="aulaSlot" aria-label="Entrada da mesa que recebe a aula"></select></label></div></details>' +
    '<details class="aula-group"><summary>Nome na tela</summary>' + check('nameOn', 'Mostrar nome do professor') +
    '<label class="aula-text">Nome <input type="text" data-k="name" maxlength="48" placeholder="Prof. Ana Souza"></label><label class="aula-text">Disciplina ou tema <input type="text" data-k="subtitle" maxlength="64" placeholder="Matemática · Aula 3"></label></details>' +
    '<details class="aula-group"><summary>Som</summary><p class="aula-note">A voz entra pela câmera do professor: o canal dela fica <b>ON</b> no Mixer enquanto a aula estiver ligada.</p>' +
    check('screenAudio', 'Som do computador (vídeos e programas da aula)') + range('screenVolume', 'Volume do computador', 0, 100, 1, '%') +
    '<p class="aula-note">O som do computador é escolhido ao capturar a tela. No Windows ele vem do sistema todo: use fones para a mesa não captar o próprio retorno.</p></details>' +
    '<div class="aula-row aula-go"><label>Contagem <select data-k="countdown"><option value="0">Sem contagem</option><option value="3">3 segundos</option><option value="5">5 segundos</option><option value="10">10 segundos</option></select></label>' +
    '<button type="button" id="aulaRecord" class="aula-record">● GRAVAR AULA</button><button type="button" id="aulaOff" title="Solta a entrada da mesa e para a captura">Desligar aula</button></div>' +
    '<p class="aula-note">Gravar aula coloca a aula no AR e grava em <b>Só gravar</b> (nada vai para as plataformas). Atalhos, só o número: <b>1…7</b> trocam o layout, <b>8</b> e <b>9</b> voltam e passam o slide, <b>0</b> tira o zoom. ' +
    'Com o monitor da aula selecionado, as setas, Page Up/Down e Espaço vão direto para o slide. Com outro programa na frente, use <b>Ctrl+Alt+Shift</b> + o mesmo número.</p>';
  const $a = sel => panel.querySelector(sel);
  const monitor = $a('#aulaMonitor'), countBox = $a('#aulaCount'); monitor.prepend(out); // 0.59: o monitor pode ir para a tela do Modo Aula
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
    paintCam();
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
    attach(); describeScreen(); setTimeout(refreshControl, 400);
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
      else { ctx.save(); poly(); ctx.clip(); placeholder(sr.x, sr.y, sr.w, sr.h, 'Capture a tela', 'Botão Capturar tela'); ctx.restore(); }
      const gl = ctx.createLinearGradient(corners[0][0], corners[0][1], corners[2][0], corners[2][1]); gl.addColorStop(0, 'rgba(255,255,255,0.10)'); gl.addColorStop(.45, 'rgba(255,255,255,0)');
      ctx.fillStyle = gl; poly(); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
    } else {
      if (!fullscreen && sr.laptop < .5) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = W * .03; ctx.shadowOffsetY = W * .012; ctx.fillStyle = '#05070f'; roundPath(ctx, sr.x, sr.y, sr.w, sr.h, sr.radius); ctx.fill(); ctx.restore(); }
      ctx.save(); roundPath(ctx, sr.x, sr.y, sr.w, sr.h, sr.radius); ctx.clip();
      if (ok) ctx.drawImage(el, sx, sy, sw, sh, sr.x, sr.y, sr.w, sr.h); else placeholder(sr.x, sr.y, sr.w, sr.h, 'Capture a tela', 'Botão Capturar tela');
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
  // INTERVALO: o fundo da marca escurecido, "Já voltamos" e o nome/tema da aula. Some com fade, sem cortar a gravação.
  function drawPausa(a) {
    ctx.save(); ctx.globalAlpha = a; ctx.drawImage(brand, 0, 0); ctx.fillStyle = 'rgba(5,7,15,0.45)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff'; ctx.font = "700 " + Math.round(H * .1) + "px 'Exo 2', Montserrat, sans-serif"; ctx.fillText('Já voltamos', W / 2, H * .45);
    const sub = [s.name, s.subtitle].filter(Boolean).join(' · ');
    ctx.fillStyle = '#9fb6ff'; ctx.font = '500 ' + Math.round(H * .034) + 'px Inter, Montserrat, sans-serif'; ctx.fillText(sub || 'Intervalo', W / 2, H * .56);
    const g = ctx.createLinearGradient(W * .4, 0, W * .6, 0); g.addColorStop(0, '#6C4CFF'); g.addColorStop(1, '#00B8FF'); ctx.fillStyle = g; roundPath(ctx, W * .44, H * .62, W * .12, H * .008, H * .004); ctx.fill();
    ctx.restore(); ctx.textBaseline = 'alphabetic';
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
    zoom.cur += (zoom.target - zoom.cur) * f; zoom.cu += (zoom.u - zoom.cu) * f; zoom.cv += (zoom.v - zoom.cv) * f; spot.a += ((spot.on ? 1 : 0) - spot.a) * f; pausa.a += ((pausa.on ? 1 : 0) - pausa.a) * f; if (Math.abs(pausa.a - (pausa.on ? 1 : 0)) < .002) pausa.a = pausa.on ? 1 : 0;
    const L = current(t); lastL = L;
    ctx.save(); ctx.globalAlpha = 1; background(t); drawScreen(L.screen, t); drawCam(L.cam); drawName(L.cam); ctx.restore();
    if (pausa.a > .001) drawPausa(pausa.a);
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
  // Ponto do monitor da aula → ponto (u, v) dentro da imagem capturada (considera layout, diagonal e zoom).
  function pointAt(e) {
    const r = out.getBoundingClientRect(); if (!r.width || !r.height) return null;
    const px = (e.clientX - r.left) / r.width * W, py = (e.clientY - r.top) / r.height * H, L = lastL; if (!L) return null;
    let rect = L.screen;
    if (Math.abs(rect.tilt) > .3) { const c = A.tiltStrips(rect, 2).corners; rect = { ...rect, x: c[0][0], w: c[1][0] - c[0][0] }; }
    return A.screenPoint(px, py, rect, crop());
  }
  out.addEventListener('click', e => {
    monitor.focus({ preventScroll: true });
    if (s.clickAction === 'nada') return;
    const p = pointAt(e); if (!p) return;
    if (s.clickAction === 'controlar') { sendControl({ type: 'click', u: p.u, v: p.v }); return; }
    if (s.clickAction === 'zoom') { if (zoom.target > 1.01) zoom.target = 1; else { zoom.target = s.zoom; zoom.u = p.u; zoom.v = p.v; } }
    else { const near = spot.on && Math.hypot(spot.u - p.u, spot.v - p.v) < .08; spot.on = !near; spot.u = p.u; spot.v = p.v; }
  });
  // Rodinha no monitor = rodinha na janela da aula (rolar a página, o PDF, a planilha). Junta os giros rápidos num só comando.
  const wheel = { dy: 0, p: null, timer: 0 };
  out.addEventListener('wheel', e => {
    if (s.clickAction !== 'controlar' || !control.available || !screen.video) return;
    const p = pointAt(e); if (!p) return;
    e.preventDefault(); wheel.dy += e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1); wheel.p = p;
    if (!wheel.timer) wheel.timer = setTimeout(() => { const dy = wheel.dy; wheel.dy = 0; wheel.timer = 0; if (dy) sendControl({ type: 'scroll', u: wheel.p.u, v: wheel.p.v, dy }); }, 90);
  }, { passive: false });

  // ---------- controle da tela (programa instalado no Windows) ----------
  const control = { available: false, target: null };
  async function controlApi(body) {
    try {
      const ses = (typeof liveTx !== 'undefined' && liveTx.session) || (typeof checkBridge === 'function' ? await checkBridge() : null);
      if (!ses?.token) return { ok: false, available: false, reason: 'O serviço local não respondeu.' };
      const r = await fetch('/api/aula/controle', body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': ses.token }, body: JSON.stringify(body) } : { headers: { 'X-Andromeda-Token': ses.token }, cache: 'no-store' });
      return r.ok ? await r.json() : { ok: false, available: false, reason: 'Controle da tela indisponível (' + r.status + ').' };
    } catch (e) { return { ok: false, available: false, reason: 'Controle da tela indisponível: ' + (e?.message || e) }; }
  }
  async function refreshControl() { const st = await controlApi(); control.available = !!st.available; control.target = st.target || null; paintControl(); }
  function paintControl() {
    const el = $a('#aulaCtl'), ready = control.available && !!control.target && !!screen.video;
    el.dataset.on = String(ready);
    el.textContent = !control.available ? 'Mexer no slide pela mesa: no Andrômeda Live instalado no Windows.'
      : !screen.video || !control.target ? 'Capture a tela ou a janela da aula para mexer nela por aqui.'
      : 'Mexendo em: ' + (control.target.kind === 'janela' ? 'janela · ' : 'monitor · ') + (control.target.name || 'tela capturada');
  }
  async function sendControl(action) {
    if (!control.available) { info('Mexer no slide pela mesa funciona no Andrômeda Live instalado no Windows. Aqui, use Zoom suave ou Holofote no clique.'); return false; }
    if (!screen.video) { info('Capture a tela ou a janela da aula primeiro (Capturar tela).'); return false; }
    const r = await controlApi(action); if (!r.ok && r.reason) info(r.reason);
    return !!r.ok;
  }
  // Passar slide: Page Down / Page Up, as mesmas teclas dos passadores de slide (PowerPoint, Google Slides, PDF, Keynote no navegador).
  const slide = dir => sendControl({ type: 'key', key: dir > 0 ? 'PageDown' : 'PageUp' });

  function hotkey(k) {
    if (!active()) return false;
    const a = A.keyAction(k); if (!a) return false;
    if (a === 'limpar') clearFx();
    else if (a === 'anterior' || a === 'proximo') slide(a === 'proximo' ? 1 : -1);
    else setLayout(a);
    return true;
  }
  // Atalhos (0.55): só o número, sem Alt. Com a aula ligada, 1…9 e 0 são da aula (não mandam câmeras direto ao AR), menos quando
  // o operador está digitando ou com o painel de marcações aberto. Com o monitor da aula selecionado, as teclas de slide vão para a tela.
  const SLIDE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Enter', 'Escape', 'Backspace', 'F5', 'b', 'B', 'w', 'W']);
  const typing = t => !!t?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"]');
  addEventListener('keydown', e => {
    if (!active() || e.ctrlKey || e.metaKey) return;
    if (document.activeElement === monitor && s.clickAction === 'controlar' && !e.altKey && SLIDE_KEYS.has(e.key)) {
      e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat || /Arrow|Page/.test(e.key)) sendControl({ type: 'key', key: e.key }); return;
    }
    const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (!m || e.shiftKey || typing(e.target) || window.andromedaMarks?.isOpen?.()) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) hotkey(m[1]);
  }, true);

  // ---------- câmera do professor: Andrômeda Cam, webcam, câmera USB ou placa de captura ----------
  let devices = [];
  async function refreshDevices() { if (window.andromedaWebcam?.list) devices = await window.andromedaWebcam.list(); paintCam(); }
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
  const slotOfDevice = id => [...Array(limit()).keys()].find(i => media[i]?.webcam && id && media[i].webcamDevice === id);
  function camValue() { const m = media[slots.teacher]; return m?.webcam && m.webcamDevice ? 'dev:' + m.webcamDevice : 'slot:' + slots.teacher; }
  let camSig = '';
  function paintCam() {
    const sel = $a('#aulaCam'); if (!sel || document.activeElement === sel) return;
    const n = limit(), all = [...Array(n).keys()];
    const andro = all.filter(i => kind(i) === 'Andromeda Cam').map(i => ['slot:' + i, name(i) + ' · Andrômeda Cam']);
    const local = devices.filter(d => d.id).map(d => ['dev:' + d.id, d.name]);
    const others = all.filter(i => i !== slots.aula && ['câmera IP', 'Blackmagic', 'mídia'].includes(kind(i))).map(i => ['slot:' + i, name(i) + ' · ' + kind(i)]);
    const groups = [['Andrômeda Cam (celular)', [...andro, ['convidar', '＋ Conectar uma Andrômeda Cam (celular)']]],
      ['Câmeras deste computador (webcam, USB, placa de captura)', local.length ? local : [['procurar', 'Webcam deste computador (procurar câmeras)']]]];
    if (others.length) groups.push(['Outras entradas da mesa', others]);
    const want = camValue();
    if (!groups.some(([, list]) => list.some(([v]) => v === want))) groups.unshift(['', [[want, inviteSlot === slots.teacher ? 'Aguardando a Andrômeda Cam em ' + name(slots.teacher) + ' (abra o convite no celular)' : 'Escolha a câmera do professor (' + name(slots.teacher) + ' está ' + kind(slots.teacher) + ')']]]);
    const sig = JSON.stringify(groups);
    if (sig !== camSig) {
      camSig = sig;
      sel.replaceChildren(...groups.map(([label, list]) => { const opts = list.map(([v, t]) => new Option(t, v)); if (!label) return opts; const g = document.createElement('optgroup'); g.label = label; g.append(...opts); return [g]; }).flat());
    }
    sel.value = want;
  }
  function setTeacher(v) {
    if (v === slots.aula) slots.aula = null; slots.teacher = v; save();
    if (active()) attach(); else paintSlots();
  }
  // Entrada para uma câmera nova do professor: a atual, se for webcam ou estiver livre; senão uma livre. Nunca a da aula
  // nem uma Andrômeda Cam ligada (para não derrubar o celular de ninguém).
  function cameraSlot() {
    const n = limit(), ok = i => i !== null && i < n && i !== slots.aula && ['webcam', 'livre'].includes(kind(i));
    if (ok(slots.teacher)) return slots.teacher;
    return [...Array(n).keys()].find(i => i !== slots.aula && kind(i) === 'livre') ?? [...Array(n).keys()].find(ok) ?? null;
  }
  async function useDevice(id) {
    const there = slotOfDevice(id); if (there !== undefined) { setTeacher(there); teacherAudioOn(); info('Câmera do professor: ' + (media[there].webcamName || 'webcam') + ' em ' + name(there) + '.'); return; }
    if (!window.andromedaWebcam?.open) { info('Câmera do computador indisponível nesta mesa.'); return; }
    const slot = cameraSlot(); if (slot === null) { info('Nenhuma entrada livre para a câmera do professor: libere uma CAM ou aumente o número de câmeras em Câmera → Configurações gerais.'); return; }
    info('Abrindo a câmera em ' + name(slot) + '…');
    const ok = await window.andromedaWebcam.open(slot, id ? { deviceId: id } : {});
    if (ok === false) { info('Não deu para abrir essa câmera. Ela pode estar em uso por outro programa (feche o Zoom, o Teams ou o OBS) ou desconectada.'); paintCam(); return; }
    setTeacher(slot); teacherAudioOn(); refreshDevices();
    info('Câmera do professor: ' + (media[slot]?.webcamName || 'câmera do computador') + ' em ' + name(slot) + '.');
  }
  async function invite() {
    const sel = document.getElementById('camSlot'), btn = document.getElementById('camInvite'), link = document.getElementById('camLink');
    if (!sel || !btn || !link) { info('Convite da Andrômeda Cam indisponível nesta mesa.'); return; }
    const slot = [...Array(limit()).keys()].find(i => i !== slots.aula && kind(i) === 'livre') ?? cameraSlot();
    if (slot === null || slot === undefined) { info('Nenhuma entrada livre para a Andrômeda Cam: libere uma CAM ou aumente o número de câmeras.'); return; }
    sel.value = String(slot); sel.dispatchEvent(new Event('change'));
    const before = link.value;
    const done = new Promise(resolve => { let t = 0; const h = () => { link.removeEventListener('input', h); clearTimeout(t); resolve(); }; t = setTimeout(h, 10000); link.addEventListener('input', h); });
    btn.click(); await done;
    if (!link.value || link.value === before) { info('Não deu para gerar o convite: ' + (document.getElementById('camSetupStatus')?.textContent?.trim() || 'veja Câmera → Andrômeda Cam.')); return; }
    setTeacher(slot); showInvite(link.value, slot);
  }
  let inviteSlot = null;
  function showInvite(url, slot) {
    inviteSlot = slot; $a('#aulaInvite').hidden = false; $a('#aulaInviteLink').value = url;
    $a('#aulaInviteWa').href = 'https://wa.me/?text=' + encodeURIComponent('Andrômeda Cam — abra no celular, autorize câmera e microfone e toque Ativar câmera: ' + url);
    const canvas = $a('#aulaQr'), gen = window.qrcode;
    canvas.hidden = !gen;
    if (gen) {
      const code = gen(0, 'M'); code.addData(url); code.make();
      const count = code.getModuleCount(), quiet = 4, scale = Math.max(3, Math.ceil(360 / (count + quiet * 2)));
      canvas.width = canvas.height = (count + quiet * 2) * scale;
      const c = canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height); c.fillStyle = '#000';
      for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (code.isDark(row, col)) c.fillRect((col + quiet) * scale, (row + quiet) * scale, scale, scale);
    }
    info('Convite da Andrômeda Cam pronto para ' + name(slot) + '. Abra no celular do professor.'); camSig = ''; paintCam();
    try { $a('#aulaInvite').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* sem rolagem */ }
  }
  function watchInvite() {
    if (inviteSlot === null || kind(inviteSlot) !== 'Andromeda Cam') return;
    $a('#aulaInvite').hidden = true; info('Andrômeda Cam conectada em ' + name(inviteSlot) + ': é a câmera do professor.');
    if (slots.teacher === inviteSlot) teacherAudioOn(); inviteSlot = null; paintCam();
  }

  // ---------- gravar ----------
  const busy = () => typeof busyTx === 'function' && busyTx();
  let counting = null, recStart = 0, ours = false;
  function onAir() { const slot = attach(); if (state.pgm !== slot) { select('prv', slot); (document.querySelector('.btn-cut') || {}).click?.(); } }
  let recMode = 'record'; // 0.59: 'record' (Gravar aula), 'stream' ou 'both' (Aula ao vivo, sem ou com gravação junto)
  function startRecording() {
    document.querySelector('.tx-mode:not(.prod-modes) button[data-mode="' + recMode + '"]')?.click();
    document.getElementById('transmitYouTube')?.click(); recStart = Date.now(); ours = true;
  }
  function record(mode) {
    if (typeof mode === 'string' && !busy() && !counting) recMode = ['record', 'stream', 'both'].includes(mode) ? mode : 'record';
    if (counting) { clearInterval(counting.timer); counting = null; countBox.hidden = true; info('Contagem cancelada.'); paintState(); return; }
    if (busy() && !ours) { info('A mesa já está transmitindo ou gravando. Para parar, use o botão principal em Transmissão.'); return; }
    if (busy()) { document.getElementById('transmitYouTube')?.click(); ours = false; info('Gravação encerrada. O arquivo fica na pasta de gravações escolhida em Transmissão.'); return; }
    onAir();
    if (!screen.video && s.layout !== 'professor') info('Gravando sem a tela capturada: toque em Capturar tela para mostrar os slides.');
    let n = s.countdown; if (!n) { startRecording(); return; }
    const box = countBox; box.hidden = false; box.textContent = n;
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
    if (k === 'clickAction') { if (s.clickAction !== 'zoom') zoom.target = 1; if (s.clickAction !== 'holofote') spot.on = false; paintControl(); }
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
  $a('#aulaRecord').onclick = () => record('record');
  $a('#aulaClear').onclick = clearFx;
  $a('#aulaPrev').onclick = () => slide(-1);
  $a('#aulaNext').onclick = () => slide(1);
  $a('#aulaCam').onchange = e => {
    const v = e.target.value; e.target.blur();
    if (v.startsWith('slot:')) setTeacher(Number(v.slice(5)));
    else if (v === 'convidar') invite();
    else if (v === 'procurar') useDevice('');
    else if (v.startsWith('dev:')) useDevice(v.slice(4));
    paintCam();
  };
  $a('#aulaInviteCopy').onclick = async () => { const el = $a('#aulaInviteLink'); try { await navigator.clipboard.writeText(el.value); info('Link copiado.'); } catch { el.select(); info('Copie o link selecionado.'); } };
  $a('#aulaInviteClose').onclick = () => { $a('#aulaInvite').hidden = true; inviteSlot = null; };
  $a('#aulaTeacher').onchange = e => setTeacher(Number(e.target.value));
  $a('#aulaSlot').onchange = e => {
    const v = Number(e.target.value); if (v === slots.teacher) { info('A entrada da aula precisa ser diferente da câmera do professor.'); paintSlots(); return; }
    slots.aula = v; save(); if (active()) attach(); else paintSlots();
  };
  paintControls(); paintSlots(); paintState(); paintControl(); draw(performance.now());
  refreshDevices(); refreshControl();
  let ticks = 0;
  setInterval(() => { paintState(); paintSlots(); watchInvite(); if (visible()) { loop(); if (++ticks % 7 === 0) refreshControl(); else paintControl(); } }, 700);

  const operationPage = typeof operation !== 'undefined' ? operation : document.querySelector('.main');
  operationPage?.append(panel); window.aulaPanel = panel;
  window.andromedaAula = { active, hotkey, capture, attach, detach, setLayout, slide, useDevice, invite, control: () => ({ ...control }), settings: () => ({ ...s }), canvas: out, draw: () => draw(performance.now()),
    // 0.59: o Modo Aula (modo-aula.js) comanda a aula por aqui, sem duplicar nada do painel.
    panel, monitor, record, clearFx, recording: () => busy() && ours, busy, counting: () => !!counting, mode: () => recMode, startedAt: () => (busy() && ours ? recStart : 0),
    set(k, v) { s = A.normalize({ ...s, [k]: v }); save(); paintControls(); if (k === 'clickAction') { if (s.clickAction !== 'zoom') zoom.target = 1; if (s.clickAction !== 'holofote') spot.on = false; paintControl(); } if (!active()) draw(performance.now()); },
    pause(on) { pausa.on = on === undefined ? !pausa.on : !!on; if (!active()) draw(performance.now()); return pausa.on; }, paused: () => pausa.on,
    teacher: () => slots.teacher, screenVideo: () => screen.video, screenGain: () => screen.audio?.gain || null, hasScreenAudio: () => !!screen.audio };
})();
