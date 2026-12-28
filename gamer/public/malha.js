/*
 * Malha: uma ligação WebRTC direta com cada jogador da sala. A voz vai para todos; a tela só vai para quem pediu para assistir
 * (cada pessoa assistindo custa uma cópia do seu envio de internet).
 */
export const PERFIS = {
  leve: { nome: '720p a 30 quadros', w: 1280, h: 720, fps: 30, mbps: 3 },
  rapido: { nome: '720p a 60 quadros', w: 1280, h: 720, fps: 60, mbps: 5 },
  full: { nome: '1080p a 60 quadros', w: 1920, h: 1080, fps: 60, mbps: 9 },
  max: { nome: '1440p a 60 quadros', w: 2560, h: 1440, fps: 60, mbps: 16 },
};
// H.264 primeiro: é o que as placas de vídeo codificam sozinhas. VP8 e VP9 por software tiram quadros do jogo.
function ordemCodecs() {
  const c = RTCRtpSender.getCapabilities?.('video')?.codecs || [], peso = x => /h264/i.test(x.mimeType) ? (/profile-level-id=64/i.test(x.sdpFmtpLine || '') ? 0 : 1) : /vp8/i.test(x.mimeType) ? 2 : 3;
  return [...c].sort((a, b) => peso(a) - peso(b));
}

// O Chromium começa qualquer vídeo em ~300 kbit/s e sobe devagar: a tela abriria em 180p. Quem envia a tela começa perto do que quer.
const largada = (sdp, kbps) => sdp.replace(/^(a=fmtp:\d+ (?!apt=)[^\r\n]*(?:profile|packetization)[^\r\n]*)/gm, `$1;x-google-start-bitrate=${kbps}`);

export function criarMalha({ eu, ice, voz, enviar, aoStream, aoLigacao }) {
  const pares = new Map(); let tela = null, cam = null, camMbps = 0.6, perfil = PERFIS.full, teto = 30;
  const codecs = ordemCodecs();

  // Só quem chega à sala faz a primeira oferta. Se os dois oferecem juntos na abertura, o Chromium às vezes desfaz uma das ofertas e
  // a ligação nunca começa (visto em teste). Depois de aberta, qualquer lado pode oferecer.
  function par(id, inicia = false) {
    if (pares.has(id)) return pares.get(id);
    const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: 'max-bundle' });
    const p = { id, pc, gentil: eu < id, oferecendo: false, vezDele: false, pediu: false, adiada: false, aberto: false, fila: Promise.resolve(), tela: [], cam: null, assiste: false };
    pares.set(id, p);
    pc.onnegotiationneeded = () => p.gentil ? enviar(id, { vez: 'peco' }) : ofertar(p);
    pc.onicecandidate = e => { if (e.candidate) enviar(id, { ice: e.candidate }); };
    pc.ontrack = e => { const s = e.streams[0]; if (!s) return; if (e.track.kind === 'video') e.receiver.jitterBufferTarget = 0; aoStream(id, s, e.track); }; // vídeo de jogo: menor atraso possível
    pc.onconnectionstatechange = () => { aoLigacao(id, pc.connectionState); if (pc.connectionState === 'failed') pc.restartIce(); };
    if (inicia) abrir(p);
    return p;
  }
  function abrir(p) { if (p.aberto) return; p.aberto = true; for (const t of voz.getAudioTracks()) p.pc.addTrack(t, voz); if (cam) p.cam = poeCam(p); }
  // As ofertas nunca se cruzam. Se os dois oferecem juntos (duas câmeras ligadas no mesmo instante), o navegador desfaz uma delas e a
  // tela que já estava passando congela para quem assiste, sem nenhum erro (visto em teste). Por isso o lado gentil pede a vez, e o
  // outro só a entrega quando não tem oferta em curso, segurando as próprias até responder.
  async function ofertar(p) {
    if (p.vezDele || p.oferecendo || p.pc.signalingState !== 'stable') { p.adiada = true; return; }
    try { p.adiada = false; p.oferecendo = true; await p.pc.setLocalDescription(); enviar(p.id, { sdp: p.pc.localDescription }); }
    catch (e) { p.oferecendo = false; if (p.gentil) enviar(p.id, { vez: 'passo' }); console.warn('negociação', e); }
  }
  function passarVez(p) {
    if (p.gentil || p.vezDele || p.oferecendo || p.pc.signalingState !== 'stable') return;
    if (p.pediu) { p.pediu = false; p.vezDele = true; enviar(p.id, { vez: 'sua' }); } else if (p.adiada) ofertar(p);
  }
  function sinal(id, dado) {
    const p = par(id), pc = p.pc;
    p.fila = p.fila.then(async () => {
      if (dado.vez === 'peco') { p.pediu = true; passarVez(p); }
      else if (dado.vez === 'sua') await ofertar(p);
      else if (dado.vez === 'passo') { p.vezDele = false; passarVez(p); }
      else if (dado.sdp) {
        await pc.setRemoteDescription(p.assiste ? { type: dado.sdp.type, sdp: largada(dado.sdp.sdp, Math.round(Math.min(perfil.mbps, teto / publico().length) * 600)) } : dado.sdp);
        if (dado.sdp.type === 'offer') { p.vezDele = false; abrir(p); await pc.setLocalDescription(); enviar(id, { sdp: pc.localDescription }); } else p.oferecendo = false;
        passarVez(p);
      } else if (dado.ice) await pc.addIceCandidate(dado.ice);
    }).catch(e => console.warn('sinal', e));
  }
  function preferir(pc, sender) { const t = pc.getTransceivers().find(x => x.sender === sender); try { if (codecs.length) t?.setCodecPreferences(codecs); } catch { /* fica na ordem do navegador */ } }
  async function limitar(sender, max, fps, prefere) {
    const q = sender.getParameters(); if (!q.encodings?.length) return;
    q.encodings[0].maxBitrate = Math.round(max * 1e6); q.encodings[0].maxFramerate = fps; q.encodings[0].priority = 'high'; q.degradationPreference = prefere;
    try { await sender.setParameters(q); } catch { /* negociação em curso: repete no próximo ajuste */ }
  }
  function poeCam(p) { const t = cam.getVideoTracks()[0], s = p.pc.addTrack(t, cam); preferir(p.pc, s); limitar(s, camMbps, 30, 'balanced'); return s; }
  const publico = () => [...pares.values()].filter(p => p.assiste);
  // O envio total respeita o teto da internet da pessoa: com mais gente assistindo, cada cópia fica mais leve.
  function repartir() { const n = publico().length; for (const p of publico()) for (const s of p.tela) if (s.track?.kind === 'video') limitar(s, Math.min(perfil.mbps, teto / n), perfil.fps, 'maintain-framerate'); }
  function tiraTela(p) { for (const s of p.tela) try { p.pc.removeTrack(s); } catch { /* ligação fechada */ } p.tela = []; p.assiste = false; }

  return {
    par, sinal, publico: () => publico().length,
    tira(id) { const p = pares.get(id); if (p) { p.pc.close(); pares.delete(id); repartir(); } },
    assistir(id, on) {
      const p = pares.get(id); if (!p) return;
      if (on && tela && !p.assiste && p.aberto) { p.assiste = true; for (const t of tela.getTracks()) { const s = p.pc.addTrack(t, tela); p.tela.push(s); if (t.kind === 'video') preferir(p.pc, s); } }
      else if (!on && p.assiste) tiraTela(p);
      repartir(); setTimeout(repartir, 1500); // de novo depois da negociação, quando os parâmetros já existem
    },
    setTela(s, novo) { for (const p of publico()) tiraTela(p); tela = s; if (novo) perfil = novo; },
    setCam(s, mbps = 0.6) { camMbps = mbps; for (const p of pares.values()) if (p.cam) { try { p.pc.removeTrack(p.cam); } catch { /* fechada */ } p.cam = null; } cam = s; if (s) for (const p of pares.values()) if (p.aberto) p.cam = poeCam(p); },
    setTeto(m) { teto = m; repartir(); },
    // Números do que se vê: quadros por segundo, tamanho e atraso (rede + fila de recepção + decodificação).
    async medir(id, faixa) {
      const p = pares.get(id); if (!p) return null; const r = await p.pc.getStats(); let v = null, rtt = 0;
      r.forEach(x => { if (x.type === 'inbound-rtp' && x.kind === 'video' && x.trackIdentifier === faixa.id) v = x; if (x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded') rtt = x.currentRoundTripTime || 0; });
      if (!v) return null; const n = v.jitterBufferEmittedCount || 1, a = p.antes?.[faixa.id]; const dn = a ? Math.max(1, n - a.n) : n, dj = a ? v.jitterBufferDelay - a.j : v.jitterBufferDelay, dd = a ? v.totalDecodeTime - a.d : v.totalDecodeTime, db = a ? (v.bytesReceived - a.b) * 8 / Math.max(1, v.timestamp - a.t) / 1000 : 0;
      p.antes = { ...p.antes, [faixa.id]: { n, j: v.jitterBufferDelay, d: v.totalDecodeTime, b: v.bytesReceived, t: v.timestamp } };
      return { fps: Math.round(v.framesPerSecond || 0), h: v.frameHeight || 0, atraso: Math.round((rtt / 2 + dj / dn + dd / dn) * 1000), mbps: db };
    },
    async enviando() { let kb = 0; for (const p of publico()) { const r = await p.pc.getStats(); r.forEach(x => { if (x.type === 'outbound-rtp' && x.kind === 'video') { const a = p['s' + x.id]; if (a) kb += (x.bytesSent - a.b) * 8 / Math.max(1, x.timestamp - a.t); p['s' + x.id] = { b: x.bytesSent, t: x.timestamp }; } }); } return kb / 1000; },
    fechar() { for (const p of pares.values()) p.pc.close(); pares.clear(); },
  };
}
