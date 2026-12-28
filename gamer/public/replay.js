/*
 * Replay: guarda na memória o último trecho da tela escolhida, com a voz da squad. Dois gravadores se revezam a cada 30 s, então há
 * sempre um arquivo completo com os últimos 30 a 60 segundos (cortar um arquivo no meio perderia o quadro-chave do começo).
 *
 * Conferência: se a imagem não chega ao gravador, ele não avisa: não entrega nada até parar, ou entrega só som. Por isso cada gravação é
 * aberta depois de 2 s; sem imagem, ela recomeça no formato seguinte.
 */
// avc3: a qualidade da tela muda durante o jogo, e em avc1 a troca de resolução corrompe o resto do vídeo (avc1 só onde não há outro).
const TIPOS = ['video/mp4;codecs=avc3.640028,mp4a.40.2', 'video/mp4;codecs=avc3.640028,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.640028,opus'];
export function temImagem(blob) {
  return new Promise(ok => {
    const v = document.createElement('video'), url = URL.createObjectURL(blob), fim = r => { clearTimeout(t); v.removeAttribute('src'); URL.revokeObjectURL(url); ok(r); }, t = setTimeout(() => fim(false), 4000);
    v.muted = true; v.preload = 'auto'; v.onloadeddata = () => fim(v.videoWidth > 0); v.onerror = () => fim(false); v.src = url;
  });
}
export function criarReplay({ passo = 30000, confere = 2000 } = {}) {
  let faixas = null, rodando = [], relogio = null, tipos = [];
  const arquivo = g => new Blob(g.partes, { type: g.tipo.split(';')[0] });
  function novo() {
    const g = { partes: [], em: Date.now(), tipo: tipos[0] }; g.r = new MediaRecorder(faixas, { mimeType: g.tipo, videoBitsPerSecond: 8e6 });
    g.r.ondataavailable = e => { if (e.data.size) g.partes.push(e.data); }; g.r.start(500);
    let esperas = 0; setTimeout(async function ver() {
      if (!rodando.includes(g) || (g.partes.length && await temImagem(arquivo(g))) || !rodando.includes(g)) return;
      if (esperas++ < 4) return setTimeout(ver, 500); // o primeiro pedaço pode demorar ou vir com 1 byte: só troca se a imagem faltar por mais 2 s
      if (tipos.length > 1) tipos.shift(); para(g); rodando[rodando.indexOf(g)] = novo();
    }, confere);
    return g;
  }
  const para = g => new Promise(ok => { if (g.r.state === 'inactive') return ok(g); g.r.onstop = () => ok(g); g.r.stop(); });
  function gira() { rodando.push(novo()); if (rodando.length > 2) para(rodando.shift()); }
  return {
    ligado: () => !!faixas, formato: () => tipos[0],
    ligar(video, audio) {
      this.desligar(); tipos = TIPOS.filter(t => MediaRecorder.isTypeSupported(t)); if (!tipos.length) throw Error('Este navegador não grava vídeo.');
      faixas = new MediaStream([video, ...audio.getAudioTracks()]); gira(); relogio = setInterval(gira, passo);
    },
    desligar() { clearInterval(relogio); for (const g of rodando) para(g); rodando = []; faixas = null; },
    async salvar() {
      const todos = rodando; clearInterval(relogio); rodando = []; await Promise.all(todos.map(para));
      if (faixas?.getVideoTracks()[0]?.readyState === 'live') { gira(); relogio = setInterval(gira, passo); } else faixas = null;
      for (const g of todos) { const blob = arquivo(g); if (blob.size && await temImagem(blob)) return { blob, segundos: Math.round((Date.now() - g.em) / 1000), ext: g.tipo.includes('mp4') ? 'mp4' : 'webm' }; }
      return null;
    },
  };
}
