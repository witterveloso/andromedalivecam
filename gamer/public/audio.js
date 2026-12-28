/*
 * Som da sala. Tudo passa por um AudioContext, com saídas separadas:
 *  voz (o que vai para a squad) · live (o que vai para a Twitch, YouTube…) · replay (o que entra na jogada salva) · o fone do jogador
 */
export function criarAudio({ aoFalar }) {
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  const voz = ctx.createMediaStreamDestination(), live = ctx.createMediaStreamDestination(), replay = ctx.createMediaStreamDestination();
  voz.channelCount = 1;
  const barra = () => ctx.createGain();
  const bus = { mic: barra(), squad: barra(), jogo: barra(), sons: barra() };
  bus.mic.connect(voz); bus.sons.gain.value = 0.5; bus.sons.connect(ctx.destination);
  for (const b of Object.values(bus)) { b.connect(live); b.connect(replay); }
  let mic = null, porta = null, modo = 'voz', sens = 50, mudo = false, apertado = false;

  const ajusta = () => porta?.port.postMessage({ modo, limiar: 10 ** ((-20 - sens * 0.5) / 20), aberta: modo === 'tecla' ? apertado : true, mudo });

  async function abrirMic(deviceId) {
    // Eco, ruído e ganho tratados pelo navegador: no jogo a pessoa costuma estar com caixa de som ou teclado mecânico por perto.
    const novo = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    if (!porta) {
      await ctx.audioWorklet.addModule('/g/porta-voz.js');
      porta = new AudioWorkletNode(ctx, 'porta-voz', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      porta.port.onmessage = e => aoFalar(e.data.on); porta.connect(bus.mic);
    }
    fecharMic(); mic = { stream: novo, no: ctx.createMediaStreamSource(novo) }; mic.no.connect(porta); ajusta();
    return novo.getAudioTracks()[0].getSettings().deviceId;
  }
  function fecharMic() { if (!mic) return; mic.no.disconnect(); mic.stream.getTracks().forEach(t => t.stop()); mic = null; }

  // Liga uma fonte (voz de um amigo, som do jogo) às saídas da live e do replay. O fone continua no elemento <audio>/<video>.
  function ligar(stream, destino) {
    if (!stream.getAudioTracks().length) return () => {};
    const no = ctx.createMediaStreamSource(stream); no.connect(bus[destino]); return () => no.disconnect();
  }

  // Sons da mesa de som: sintetizados aqui, sem arquivos nem direitos autorais de terceiros.
  function nota(f, t0, dur, { tipo = 'sine', vol = 0.4, ate = f } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + t0; o.type = tipo; o.frequency.setValueAtTime(f, t); if (ate !== f) o.frequency.exponentialRampToValueAtTime(ate, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus.sons); o.start(t); o.stop(t + dur + 0.05);
  }
  const SONS = {
    buzina: () => { for (const t of [0, 0.18, 0.36]) for (const f of [349, 440, 523]) nota(f, t, t === 0.36 ? 0.7 : 0.14, { tipo: 'sawtooth', vol: 0.12 }); },
    vitoria: () => [523, 659, 784, 1047].forEach((f, i) => { nota(f, i * 0.13, i === 3 ? 0.7 : 0.16, { tipo: 'triangle' }); nota(f / 2, i * 0.13, i === 3 ? 0.7 : 0.16, { tipo: 'square', vol: 0.06 }); }),
    derrota: () => [392, 370, 349, 311].forEach((f, i) => nota(f, i * 0.28, i === 3 ? 0.9 : 0.26, { tipo: 'sawtooth', vol: 0.16, ate: i === 3 ? 260 : f })),
    tambor: () => { for (let i = 0; i < 18; i++) nota(150, i * 0.06, 0.07, { tipo: 'triangle', vol: 0.1 + i * 0.012, ate: 70 }); nota(120, 1.15, 0.5, { vol: 0.7, ate: 40 }); },
    moeda: () => { nota(988, 0, 0.09, { tipo: 'square', vol: 0.12 }); nota(1319, 0.09, 0.45, { tipo: 'square', vol: 0.12 }); },
    alerta: () => { for (const t of [0, 0.24]) nota(880, t, 0.15, { tipo: 'square', vol: 0.14 }); },
    entrou: () => { nota(440, 0, 0.09, { vol: 0.2 }); nota(660, 0.09, 0.14, { vol: 0.2 }); },
    saiu: () => { nota(660, 0, 0.09, { vol: 0.2 }); nota(440, 0.09, 0.14, { vol: 0.2 }); },
  };
  return {
    ctx, bus, live0: live, voz: voz.stream, live: live.stream, replay: replay.stream, abrirMic, ligar, temMic: () => !!mic,
    tocar: n => SONS[n]?.(), volumeSons: v => { bus.sons.gain.value = v; },
    config(c) { if (c.modo) modo = c.modo; if (c.sens != null) sens = c.sens; if (c.mudo != null) mudo = c.mudo; if (c.apertado != null) apertado = c.apertado; ajusta(); },
    fechar() { fecharMic(); ctx.close(); },
  };
}
