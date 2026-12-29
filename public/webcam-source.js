'use strict';
// 0.45.1: webcam como fonte de câmera na qualidade máxima dela, com o áudio dela.
// - Abre pedindo 4K e lê a capacidade real (getCapabilities). Webcam 4K: o operador escolhe 1080p ou 4K (padrão 1080p, mais leve).
//   Webcam que não chega a 4K: usa o máximo que ela entrega (ex.: 1080p ou 720p), até 1080p.
// - Áudio: o microfone da própria webcam (mesmo groupId do aparelho), sem filtros de chamada (eco, ruído, ganho automático),
//   que entra no Mixer de áudio como as outras câmeras. Sem microfone, a imagem entra assim mesmo.
(() => {
  const KEY = 'andromeda.webcam.res.v1';
  const SIZES = { '4k': [3840, 2160], '1080': [1920, 1080] };
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
  const save = (slot, v) => { try { const all = load(); all[slot] = v; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* sem armazenamento */ } };
  const label = s => s.height >= 2160 ? '4K' : s.height ? s.height + 'p' : '';

  function capacity(track) {
    const caps = track.getCapabilities?.() || {}, now = track.getSettings?.() || {};
    const w = Math.max(caps.width?.max || 0, now.width || 0), h = Math.max(caps.height?.max || 0, now.height || 0);
    return { w, h, can4k: w >= 3840 && h >= 2160 };
  }
  // Tamanho pedido: 4K só quando a webcam tem e o operador escolheu; senão o máximo dela até 1080p (mantendo a proporção 16:9).
  function target(cap, choice) {
    if (cap.can4k && choice === '4k') return SIZES['4k'];
    if (cap.w >= 1920 && cap.h >= 1080) return SIZES['1080'];
    return [cap.w || 1280, cap.h || 720];
  }
  async function apply(track, cap, choice) {
    const [w, h] = target(cap, choice);
    try { await track.applyConstraints({ width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 30 } }); } catch { /* fica no que abriu */ }
    return track.getSettings?.() || {};
  }
  // Microfone do mesmo aparelho da webcam; se não houver, o microfone padrão; se nenhum, só imagem.
  async function webcamAudio(videoTrack) {
    const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    let deviceId = null, name = '';
    try {
      const id = videoTrack.getSettings?.().deviceId, devices = await navigator.mediaDevices.enumerateDevices();
      const cam = devices.find(d => d.kind === 'videoinput' && d.deviceId === id);
      const mic = cam?.groupId && devices.find(d => d.kind === 'audioinput' && d.groupId === cam.groupId && d.deviceId !== 'default' && d.deviceId !== 'communications');
      if (mic) { deviceId = mic.deviceId; name = mic.label; }
    } catch { /* lista indisponível */ }
    for (const audio of deviceId ? [{ ...raw, deviceId: { exact: deviceId } }, raw] : [raw]) {
      try { const s = await navigator.mediaDevices.getUserMedia({ audio, video: false }); const t = s.getAudioTracks()[0]; return { track: t, own: !!deviceId && audio.deviceId != null, name: name || t.label }; } catch { /* próximo */ }
    }
    return null;
  }
  const describe = (s, audio) => 'Webcam local · ' + (s.width && s.height ? s.width + '×' + s.height + ' (' + label(s) + ')' : 'imagem real') + (s.frameRate ? ' · ' + Math.round(s.frameRate) + ' fps' : '') +
    ' · ' + (audio ? (audio.own ? 'áudio da webcam' : 'áudio: ' + (audio.name || 'microfone padrão')) + ' no Mixer' : 'sem áudio (nenhum microfone liberado)');

  // 0.55: qualquer câmera do computador (webcam, câmera USB, placa de captura HDMI/SDI): o operador escolhe pelo nome.
  async function list() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, name: d.label || 'Câmera ' + (i + 1) })); } catch { return []; }
  }
  async function open(slot, opts = {}) {
    const row = document.getElementById('mediaRow' + slot), select = row?.querySelector('.webcam-res');
    let video, audio;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Abra em localhost/HTTPS ou em um navegador que permita câmera neste arquivo.');
      const vs = await navigator.mediaDevices.getUserMedia({ video: { ...(opts.deviceId ? { deviceId: { exact: opts.deviceId } } : {}), width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } }, audio: false });
      video = vs.getVideoTracks()[0];
      const cap = capacity(video), choice = load()[slot] || '1080';
      if (select) { select.hidden = !cap.can4k; select.value = cap.can4k ? choice : '1080'; }
      const settings = await apply(video, cap, choice);
      audio = await webcamAudio(video);
      const stream = new MediaStream([video, ...(audio ? [audio.track] : [])]);
      const el = document.createElement('video'); el.muted = true; el.playsInline = true; el.srcObject = stream; await el.play();
      disposeMedia(slot); media[slot] = { element: el, url: null, webcam: true, webcamDevice: video.getSettings?.().deviceId || opts.deviceId || '', webcamName: video.label || '', webcamCap: cap, webcamAudio: audio && { own: audio.own, name: audio.name } }; cams[slot].conn = true; sync();
      mediaStatus(slot, describe(settings, audio));
      log(sources[slot] + ' usando ' + (video.label || 'webcam local') + ' '  + label(settings) + (audio ? ' com áudio' : ''));
      window.audioMixer?.scan?.();
      return true;
    } catch (e) {
      video?.stop(); audio?.track.stop();
      mediaStatus(slot, 'Webcam indisponível: ' + e.message);
      return false;
    }
  }
  // Trocar 1080p ↔ 4K com a webcam no ar: muda na hora, sem reabrir (nem cortar o som).
  async function setResolution(slot, choice) {
    save(slot, choice);
    const m = media[slot], track = m?.webcam && m.element?.srcObject?.getVideoTracks()[0];
    if (!track) return;
    const settings = await apply(track, m.webcamCap || capacity(track), choice);
    mediaStatus(slot, describe(settings, m.webcamAudio));
    log(sources[slot] + ' webcam em ' + label(settings));
  }
  for (let slot = 0; slot < 10; slot++) {
    const row = document.getElementById('mediaRow' + slot), btn = row?.querySelector('.webcam');
    if (!btn) continue;
    const select = document.createElement('select'); select.className = 'webcam-res'; select.hidden = true; select.title = 'Qualidade da webcam 4K';
    select.setAttribute('aria-label', 'Qualidade da webcam do canal ' + (slot + 1));
    select.innerHTML = '<option value="1080">1080p</option><option value="4k">4K</option>';
    select.onchange = () => setResolution(slot, select.value);
    const box = document.createElement('span'); box.className = 'webcam-box'; btn.before(box); box.append(btn, select);
    btn.onclick = () => open(slot);
  }
  window.andromedaWebcam = { open, list, setResolution, capacity, target };
})();
