// Ir ao vivo: cena montada no worker → gravador do navegador → servidor (/aovivo) → Twitch, YouTube, Kick, Facebook.
export const suporta = () => typeof MediaStreamTrackProcessor === 'function' && typeof MediaStreamTrackGenerator === 'function' && typeof OffscreenCanvas === 'function';
const COPIA = ['video/x-matroska;codecs=avc1.64002A,opus', 'video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus'], CODIFICA = ['video/webm;codecs=vp8,opus', 'video/webm'];

export function criarEstudio({ audio, aoEstado, fps = 60 }) {
  const worker = new Worker('/g/estudio-worker.js'), gerador = new MediaStreamTrackGenerator({ kind: 'video' }), copias = new Map();
  worker.postMessage({ t: 'inicio', writable: gerador.writable, fps }, [gerador.writable]);
  worker.onmessage = e => aoEstado({ t: 'cena', ...e.data });
  let ws = null, gravador = null, pedido = null, tentativa = 0, relogio = null, noAr = false;

  function gravar() {
    gravador = new MediaRecorder(new MediaStream([gerador, ...audio.getAudioTracks()]), { mimeType: pedido.mime, videoBitsPerSecond: pedido.kbps * 1000, audioBitsPerSecond: 160000, videoKeyFrameIntervalDuration: 2000 });
    const g = gravador, w = ws, kbps = pedido.kbps; // o último pedaço chega depois de encerrar
    g.ondataavailable = e => {
      if (!e.data.size || w.readyState !== 1) return; w.send(e.data);
      const atraso = w.bufferedAmount * 8 / (kbps * 1000); if (atraso > 3) aoEstado({ t: 'aviso', texto: `Sua internet está ${Math.round(atraso)} s atrás da live. Baixe a qualidade ou pare algum download.` });
    };
    g.start(250);
  }
  function conectar() {
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/aovivo'); const w = ws;
    w.onopen = () => { const { mime, ...p } = pedido; w.send(JSON.stringify({ t: 'comecar', ...p, fps })); };
    w.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'no-ar') { tentativa = 0; noAr = true; gravar(); }
      if (m.t === 'erro' || m.t === 'fim') { if (m.t === 'erro' && tentativa) return; pedido = null; }
      aoEstado(m);
    };
    w.onclose = () => {
      if (gravador?.state === 'recording') gravador.stop(); if (ws !== w) return; ws = null;
      if (!pedido) { noAr = false; return; }
      if (noAr && ++tentativa <= 8) { aoEstado({ t: 'aviso', texto: 'A conexão caiu. Voltando ao ar…' }); relogio = setTimeout(conectar, Math.min(8000, tentativa * 1500)); }
      else { pedido = null; noAr = false; aoEstado({ t: 'fim', motivo: 'sem conexão com o servidor' }); }
    };
  }
  return {
    previa: new MediaStream([gerador]),
    fontes(lista) { // [{id, track}]
      for (const [id, x] of copias) if (!lista.some(l => l.id === id && l.track === x.de)) { worker.postMessage({ t: 'tira', id }); x.copia.stop(); copias.delete(id); }
      for (const { id, track } of lista) if (!copias.has(id) && track.readyState === 'live') { const copia = track.clone(), p = new MediaStreamTrackProcessor({ track: copia, maxBufferSize: 2 }); copias.set(id, { de: track, copia }); worker.postMessage({ t: 'fonte', id, readable: p.readable }, [p.readable]); }
    },
    cena: cena => worker.postMessage({ t: 'cena', cena }),
    comecar(p) { const h = COPIA.find(t => MediaRecorder.isTypeSupported(t)), mime = h || CODIFICA.find(t => MediaRecorder.isTypeSupported(t)); pedido = { ...p, h264: !!h, mime }; tentativa = 0; conectar(); },
    parar() { pedido = null; clearTimeout(relogio); if (gravador?.state === 'recording') gravador.stop(); if (ws?.readyState === 1) ws.send('{"t":"parar"}'); else { ws?.close(); aoEstado({ t: 'fim', motivo: 'encerrada por você' }); } },
    ativo: () => !!pedido,
    fechar() { if (pedido) this.parar(); worker.postMessage({ t: 'fim' }); for (const x of copias.values()) x.copia.stop(); copias.clear(); },
  };
}
