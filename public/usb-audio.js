'use strict';
/*
 * Áudio do programa (0.45): o operador escolhe de onde vem o som da live.
 *  - Câmeras: o áudio de cada câmera, pelo mixer (OFF / AFV / ON), como sempre foi.
 *  - Mesa de som (USB): a saída da mesa de som entra por uma interface USB (ou a própria mesa com USB). As câmeras ficam em OFF
 *    para não somar o som ambiente; o canal MESA USB vai direto para o master.
 *  - Os dois: mesa de som USB e câmeras juntas.
 * O áudio USB entra sem cancelamento de eco, sem supressão de ruído e sem ganho automático: o som da mesa chega como saiu dela.
 * A escolha e a entrada ficam salvas neste computador. Se a interface for desligada, a mesa avisa e religa quando ela voltar.
 */
(() => {
  const KEY = 'andromeda.usbAudio.v1';
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
  const mixer = window.audioMixer, panel = document.querySelector('.operation-audio');
  if (!mixer || !panel) return;
  const saved = store.get();
  const cfg = { origin: ['cams', 'usb', 'both'].includes(saved.origin) ? saved.origin : 'cams', deviceId: saved.deviceId || '', label: saved.label || '', volume: Number.isFinite(saved.volume) ? saved.volume : 0.8, mode: saved.mode === 'off' ? 'off' : 'on', camModes: Array.isArray(saved.camModes) ? saved.camModes : null };
  const persist = () => store.set(cfg);
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };
  const log = msg => { try { window.log?.(msg); } catch { /* sem registro */ } };

  /* ---------- interface: origem do áudio + canal MESA USB no mixer ---------- */
  const box = make('div', 'usb-audio'); box.id = 'usbAudio';
  const origin = make('div', 'usb-origin'); origin.setAttribute('role', 'radiogroup'); origin.setAttribute('aria-label', 'Origem do áudio do programa');
  const ORIGINS = [['cams', 'Câmeras', 'O áudio de cada câmera, pelo mixer'], ['usb', 'Mesa de som (USB)', 'Só a mesa de som pela entrada USB; câmeras em OFF'], ['both', 'Os dois', 'Mesa de som USB e câmeras juntas']];
  const originButtons = ORIGINS.map(([value, text, tip]) => { const b = make('button', '', text); b.type = 'button'; b.dataset.origin = value; b.title = tip; b.setAttribute('role', 'radio'); b.onclick = () => setOrigin(value); origin.append(b); return b; });
  const device = make('select'); device.id = 'usbAudioDevice'; device.setAttribute('aria-label', 'Entrada USB da mesa de som');
  const note = make('small'); note.setAttribute('role', 'status');
  box.append(make('strong', '', 'Áudio do programa'), origin, device, note);
  const legend = panel.querySelector('.mixer-legend') || panel.querySelector('.mixer-toolbar');
  (legend || panel.firstChild)?.after ? (legend || panel.firstChild).after(box) : panel.prepend(box);

  const strip = make('div', 'source-strip usb-strip aux-strip'); strip.dataset.usb = '1';
  strip.innerHTML = '<strong title="Mesa de som pela entrada USB">MESA USB</strong><meter min="0" max="1" value="0" aria-label="Áudio da mesa de som USB"></meter><select aria-label="Modo de áudio da mesa USB"><option value="off">OFF</option><option value="on">ON</option></select><input type="range" min="0" max="100" aria-label="Volume da mesa USB"><em class="strip-state"></em><small>Mesa de som desligada</small>';
  const meter = strip.querySelector('meter'), modeSel = strip.querySelector('select'), vol = strip.querySelector('input'), stateEl = strip.querySelector('.strip-state'), stripNote = strip.querySelector('small');
  try { window.installVu?.(meter); } catch { /* medidor simples */ }
  const sourceMixer = panel.querySelector('.source-mixer'); sourceMixer?.prepend(strip);
  modeSel.value = cfg.mode; vol.value = String(Math.round(cfg.volume * 100));
  modeSel.onchange = () => { cfg.mode = modeSel.value; persist(); applyGain(); paint(); };
  vol.oninput = () => { cfg.volume = Number(vol.value) / 100; persist(); applyGain(); };

  /* ---------- áudio ---------- */
  const usb = { stream: null, source: null, gain: null, analyser: null, starting: null, error: '', deviceId: '' };
  const wanted = () => cfg.origin !== 'cams';
  function applyGain() { if (usb.gain && mixer.context) usb.gain.gain.setTargetAtTime(cfg.mode === 'on' && wanted() ? cfg.volume : 0, mixer.context.currentTime, 0.015); }
  function stop() {
    usb.stream?.getTracks().forEach(t => t.stop()); try { usb.source?.disconnect(); usb.gain?.disconnect(); } catch { /* já desligado */ }
    Object.assign(usb, { stream: null, source: null, gain: null, analyser: null, deviceId: '' });
  }
  const USB_HINT = /usb|interface|mixer|mesa|focusrite|scarlett|behringer|xenyx|umc|yamaha|mg\d|ag0|zoom|presonus|steinberg|motu|tascam|roland|soundcraft|line|codec/i;
  async function inputs() { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch { return []; } }
  function pickDefault(list) { return list.find(d => d.deviceId === cfg.deviceId) || list.find(d => d.label && d.label === cfg.label) || list.find(d => d.deviceId !== 'default' && d.deviceId !== 'communications' && USB_HINT.test(d.label)) || list.find(d => d.deviceId === 'default') || list[0] || null; }
  async function start() {
    if (!wanted()) { stop(); return; }
    if (usb.starting) return usb.starting;
    usb.starting = (async () => {
      try {
        const ac = await mixer.enable();
        const list = await inputs(), chosen = pickDefault(list);
        if (!chosen && !list.length) throw Error('nenhuma entrada de áudio encontrada neste computador');
        const id = chosen?.deviceId || cfg.deviceId;
        if (usb.stream && usb.deviceId === id && usb.stream.getAudioTracks().some(t => t.readyState === 'live')) { applyGain(); return; }
        stop();
        const constraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 } };
        if (id && id !== 'default') constraints.deviceId = { exact: id };
        const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
        const track = stream.getAudioTracks()[0];
        const src = ac.createMediaStreamSource(stream), gain = ac.createGain(), analyser = ac.createAnalyser(); analyser.fftSize = 1024; gain.gain.value = 0;
        src.connect(gain); gain.connect(analyser); gain.connect(mixer.master);
        Object.assign(usb, { stream, source: src, gain, analyser, error: '', deviceId: track?.getSettings?.().deviceId || id });
        cfg.deviceId = usb.deviceId; cfg.label = track?.label || chosen?.label || cfg.label; persist();
        track?.addEventListener('ended', () => { usb.error = 'A entrada USB foi desconectada. Ligue a mesa de som de novo: a mesa religa sozinha.'; stop(); paint(); });
        applyGain(); log('Áudio do programa: mesa de som USB ligada (' + (cfg.label || 'entrada de áudio') + ')');
        window.andromedaAudit?.('info', 'audio-usb', 'Mesa de som USB ligada: ' + (cfg.label || id || 'padrão'));
      } catch (e) {
        usb.error = /Permission|NotAllowed/i.test(e.name + e.message) ? 'O Windows não liberou a entrada de áudio para a mesa. Permita o microfone/entrada e toque de novo em Mesa de som (USB).' : 'Mesa de som USB indisponível: ' + (e.message || e.name);
        stop(); log(usb.error);
      } finally { usb.starting = null; await fillDevices(); paint(); }
    })();
    return usb.starting;
  }
  async function fillDevices() {
    const list = await inputs(), current = usb.deviceId || cfg.deviceId;
    const opts = list.filter(d => d.deviceId !== 'communications').map(d => new Option(d.label || (d.deviceId === 'default' ? 'Entrada padrão do Windows' : 'Entrada de áudio'), d.deviceId));
    if (!opts.length) opts.push(new Option('Nenhuma entrada encontrada', ''));
    const sig = opts.map(o => o.value + o.text).join('|');
    if (device.dataset.sig !== sig) { device.dataset.sig = sig; device.replaceChildren(...opts); }
    if (current && [...device.options].some(o => o.value === current)) device.value = current;
  }
  device.onchange = () => { cfg.deviceId = device.value; cfg.label = device.selectedOptions[0]?.text || ''; persist(); stop(); start(); };
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { fillDevices().then(() => { if (wanted() && !usb.stream) start(); }); });

  /* ---------- origem: câmeras, mesa USB ou os dois ---------- */
  function setOrigin(value) {
    if (!ORIGINS.some(([v]) => v === value) || value === cfg.origin) { paint(); return; }
    const before = cfg.origin; cfg.origin = value;
    // Mesa de som só: as câmeras vão para OFF (o modo de cada uma fica guardado e volta ao sair da mesa USB).
    if (value === 'usb' && before !== 'usb') { cfg.camModes = mixer.settings.map(s => s.mode); for (const s of mixer.settings) s.mode = 'off'; }
    else if (before === 'usb' && value !== 'usb' && cfg.camModes) { cfg.camModes.forEach((m, i) => { if (mixer.settings[i] && ['off', 'afv', 'on'].includes(m)) mixer.settings[i].mode = m; }); cfg.camModes = null; }
    persist(); log('Áudio do programa: ' + ORIGINS.find(([v]) => v === value)[1]);
    window.andromedaAudit?.('info', 'audio-origem', 'Áudio do programa: ' + value);
    if (wanted()) start(); else stop();
    paint();
  }
  function paint() {
    for (const b of originButtons) b.setAttribute('aria-pressed', String(b.dataset.origin === cfg.origin));
    const on = wanted();
    device.hidden = !on; strip.hidden = !on;
    const live = !!usb.stream;
    stateEl.textContent = !live ? 'SEM SINAL' : cfg.mode === 'on' ? 'ON' : 'MUTE'; strip.dataset.mode = live ? cfg.mode : 'off';
    stripNote.textContent = live ? (cfg.label || 'Entrada USB') : usb.starting ? 'Ligando…' : 'Mesa de som desligada';
    note.dataset.tone = usb.error && on ? 'warn' : '';
    note.textContent = !on ? 'O som vem das câmeras (mixer abaixo). Para usar a mesa de som, ligue-a numa entrada USB e toque em Mesa de som (USB).'
      : usb.error ? usb.error
      : live ? 'Mesa de som ligada: ' + (cfg.label || 'entrada USB') + (cfg.origin === 'usb' ? '. Câmeras em OFF (o som vem só da mesa).' : '. Câmeras continuam como estão no mixer.')
      : 'Ligando a entrada USB…';
  }
  // A mesa só cria o áudio depois do 1º toque (regra do navegador): quando o mixer liga, a mesa USB liga junto.
  const baseEnable = mixer.enable.bind(mixer);
  mixer.enable = async function () { const ac = await baseEnable(); if (wanted() && !usb.stream && !usb.starting) setTimeout(() => start(), 0); return ac; };
  setInterval(() => { try { window.paintVu?.(meter, usb.analyser); } catch { /* sem medidor */ } if (!window.paintVu && usb.analyser) { const a = new Float32Array(usb.analyser.fftSize); usb.analyser.getFloatTimeDomainData(a); let p = 0; for (const v of a) p = Math.max(p, Math.abs(v)); meter.value = p; } }, 50);
  setInterval(() => { if (wanted() && !usb.stream && !usb.starting && mixer.context) start(); }, 5000);
  window.andromedaUsbAudio = { setOrigin, start, state: () => ({ origin: cfg.origin, live: !!usb.stream, label: cfg.label, deviceId: usb.deviceId, mode: cfg.mode, volume: cfg.volume, error: usb.error, gain: usb.gain ? usb.gain.gain.value : null }) };
  fillDevices(); paint();
  if (wanted() && mixer.context) start();
})();
