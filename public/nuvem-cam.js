'use strict';
// 0.45.4: Andrômeda Cam pelo ponto de encontro. Quando a ligação direta (WebRTC) não abre — celular no 5G atrás do endereço
// compartilhado da operadora (CGNAT) e roteador da mesa fechado —, o celular manda a imagem (H.264/VP8) e o som (Opus ou PCM)
// pelo mesmo ponto de encontro do convite, cifrados. Aqui a mesa monta os pedaços, decodifica e entrega uma câmera comum
// (elemento de vídeo com imagem e som): monitores, PGM, mosaico, Mixer e gravação tratam igual a uma câmera direta.
(() => {
  if (typeof VideoDecoder !== 'function') return;
  const slots = new Map(); // slot -> estado
  const td = new TextDecoder();
  const now = () => performance.now();

  function askKey(st, slot) { if (now() - (st.keyAskedAt || 0) < 1000) return; st.keyAskedAt = now(); camSend({ type: 'cloud-key', slot }); }

  function ensure(slot) {
    let st = slots.get(slot); if (st) return st;
    st = { slot, parts: new Map(), lastVid: 0, needKey: true, decoder: null, codec: '', w: 0, h: 0, frames: 0, bytes: 0, since: now(), ac: null, dest: null, playAt: 0, adec: null };
    // Imagem: gerador de trilha (Chromium/Electron) ou, se não houver, desenho num canvas capturado.
    if (typeof MediaStreamTrackGenerator === 'function') {
      st.gen = new MediaStreamTrackGenerator({ kind: 'video' }); st.writer = st.gen.writable.getWriter(); st.vtrack = st.gen;
    } else {
      st.canvas = document.createElement('canvas'); st.canvas.width = 1280; st.canvas.height = 720; st.ctx = st.canvas.getContext('2d');
      st.vtrack = st.canvas.captureStream(30).getVideoTracks()[0];
    }
    // Som: tocado com um pequeno colchão (150 ms) para absorver a variação da internet, numa trilha própria.
    st.ac = new AudioContext({ latencyHint: 'interactive' }); st.dest = st.ac.createMediaStreamDestination(); st.ac.resume().catch(() => {});
    const stream = new MediaStream([st.vtrack, st.dest.stream.getAudioTracks()[0]]);
    disposeMedia(slot);
    const el = document.createElement('video'); el.muted = true; el.autoplay = true; el.playsInline = true; el.srcObject = stream;
    el.play().catch(() => {});
    media[slot] = { element: el, url: null, webcam: false, andromeda: true, cloud: true };
    st.el = el; st.stream = stream; slots.set(slot, st);
    cams[slot].conn = true; try { sync(); } catch { /* mesa ainda montando */ }
    try { mediaStatus(slot, 'Andromeda Cam · pelo ponto de encontro (5G/rede sem ligação direta)'); } catch { /* sem painel */ }
    setTimeout(() => window.audioMixer?.scan?.(), 300);
    return st;
  }
  function reset(slot) {
    const st = slots.get(slot); if (!st) return;
    slots.delete(slot);
    try { st.decoder?.close(); } catch { /* fechado */ }
    try { st.adec?.close(); } catch { /* fechado */ }
    try { st.writer?.close(); } catch { /* fechado */ }
    st.ac?.close().catch(() => {});
    if (media[slot]?.element === st.el && st.el.srcObject === st.stream) { disposeMedia(slot); cams[slot].conn = false; try { sync(); } catch { /* idem */ } }
  }

  function configure(st, meta) {
    try { st.decoder?.close(); } catch { /* fechado */ }
    st.codec = meta.codec; st.w = meta.w; st.h = meta.h;
    st.decoder = new VideoDecoder({
      output: frame => {
        st.frames++; st.lastAt = Date.now();
        if (!cams[st.slot].conn && media[st.slot]?.element === st.el) { cams[st.slot].conn = true; try { sync(); } catch { /* idem */ } }
        if (st.writer) st.writer.write(frame).catch(() => frame.close());
        else { if (st.canvas.width !== frame.displayWidth || st.canvas.height !== frame.displayHeight) { st.canvas.width = frame.displayWidth; st.canvas.height = frame.displayHeight; } st.ctx.drawImage(frame, 0, 0); frame.close(); }
      },
      error: () => { st.needKey = true; st.decoder = null; askKey(st, st.slot); },
    });
    st.decoder.configure({ codec: meta.codec, codedWidth: meta.w, codedHeight: meta.h, optimizeForLatency: true, hardwareAcceleration: 'no-preference' });
  }
  function video(st, meta, data) {
    if (meta.id <= st.lastVid) return; // atrasado
    const gap = st.lastVid && meta.id !== st.lastVid + 1; st.lastVid = meta.id;
    if (gap && !meta.key) { st.needKey = true; askKey(st, st.slot); return; }
    if (!st.decoder || st.decoder.state === 'closed' || meta.codec !== st.codec || meta.w !== st.w || meta.h !== st.h) {
      if (!meta.key) { st.needKey = true; askKey(st, st.slot); return; }
      configure(st, meta);
    }
    if (st.needKey && !meta.key) { askKey(st, st.slot); return; }
    st.needKey = false;
    if (st.decoder.decodeQueueSize > 10) { st.needKey = true; askKey(st, st.slot); return; } // mesa atrasada: pula até o próximo quadro-chave
    try { st.decoder.decode(new EncodedVideoChunk({ type: meta.key ? 'key' : 'delta', timestamp: meta.ts, data })); }
    catch { st.needKey = true; askKey(st, st.slot); }
  }
  function play(st, samples, rate) {
    const ac = st.ac; if (!samples.length) return; st.audioIn = (st.audioIn || 0) + 1;
    const buf = ac.createBuffer(1, samples.length, rate); buf.copyToChannel(samples, 0);
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(st.dest);
    const t = ac.currentTime;
    if (st.playAt < t + 0.02 || st.playAt > t + 0.6) st.playAt = t + 0.15; // colchão de 150 ms; atraso demais é descartado
    src.start(st.playAt); st.playAt += buf.duration;
  }
  function audio(st, meta, data) {
    if (meta.codec === 'pcm16') {
      const pcm = new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + (data.length & ~1))), f = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
      play(st, f, meta.rate || 16000); return;
    }
    if (meta.codec !== 'opus' || typeof AudioDecoder !== 'function') return;
    if (!st.adec || st.adec.state === 'closed') {
      st.adec = new AudioDecoder({
        output: ad => { const f = new Float32Array(ad.numberOfFrames); try { ad.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); play(st, f, ad.sampleRate); } finally { ad.close(); } },
        error: () => { st.adec = null; },
      });
      st.adec.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
    }
    try { st.adec.decode(new EncodedAudioChunk({ type: 'key', timestamp: meta.ts, data })); } catch { /* pacote perdido */ }
  }

  function chunk(buf) {
    const b = new Uint8Array(buf); if (b.length < 3) return;
    const n = (b[0] << 8) | b[1]; let meta; try { meta = JSON.parse(td.decode(b.subarray(2, 2 + n))); } catch { return; }
    const data = b.subarray(2 + n);
    if (!Number.isInteger(meta.slot) || !camDesk.cameras.has(meta.slot)) return;
    const st = ensure(meta.slot); st.bytes += data.length;
    let whole = data;
    if (meta.of > 1) {
      const key = meta.k + meta.id; let p = st.parts.get(key);
      if (!p) { p = { got: 0, list: new Array(meta.of), at: now() }; st.parts.set(key, p); }
      if (!p.list[meta.n]) { p.list[meta.n] = data.slice(); p.got++; }
      if (p.got < meta.of) { if (st.parts.size > 60) for (const [k, v] of st.parts) if (now() - v.at > 2000) st.parts.delete(k); return; }
      st.parts.delete(key);
      const size = p.list.reduce((s, x) => s + x.length, 0); whole = new Uint8Array(size); let o = 0; for (const x of p.list) { whole.set(x, o); o += x.length; }
    }
    if (meta.k === 'v') video(st, meta, whole); else audio(st, meta, whole);
  }

  // 0.45.6: a mesa confirma ao celular, a cada 2 s, quanto recebeu pelo ponto de encontro. Sem confirmação, o celular troca de
  // mensageiro (a mesa pode não alcançar o que ele escolheu) até achar um que chegue.
  setInterval(() => { for (const [slot, st] of slots) camSend({ type: 'cloud-ack', slot, bytes: st.bytes, frames: st.frames }); }, 2000);

  window.andromedaNuvem = {
    chunk,
    on(m) {
      if (m.type === 'cloud') {
        if (m.on) { ensure(m.slot); const t = sources[m.slot] + ': imagem chegando pelo ponto de encontro (a ligação direta não abriu nesta rede, ex.: 5G).'; try { log(t); setupMessage(t); } catch { /* sem log */ } }
        else reset(m.slot);
      } else if (m.type === 'camera' || m.type === 'camera-left') reset(m.slot);
    },
    stats(slot) { const st = slots.get(slot); if (!st) return null; const s = (now() - st.since) / 1000; return { lastAt: st.lastAt || 0, frames: st.frames, kbps: Math.round(st.bytes * 8 / 1000 / Math.max(1, s)), codec: st.codec, w: st.w, h: st.h }; },
    slots,
  };
})();
