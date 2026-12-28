// Porta de voz: só deixa passar quando a pessoa fala (ou segura a tecla). Roda na linha de áudio do navegador, então continua
// funcionando com o jogo em tela cheia e a página escondida (os temporizadores comuns param nessa hora).
registerProcessor('porta-voz', class extends AudioWorkletProcessor {
  constructor() { super(); this.c = { modo: 'voz', limiar: 0.01, aberta: true, mudo: false }; this.ganho = 0; this.resta = 0; this.falando = false; this.port.onmessage = e => { this.c = e.data; }; }
  process([entrada], [[saida]]) {
    const x = entrada[0], c = this.c; let soma = 0; if (x) for (const v of x) soma += v * v;
    const rms = x ? Math.sqrt(soma / x.length) : 0;
    if (rms > c.limiar) this.resta = sampleRate * 0.35; else this.resta -= saida.length; // segura 350 ms para não cortar o fim da palavra
    const abre = !c.mudo && c.aberta && (c.modo === 'tecla' || this.resta > 0), alvo = abre ? 1 : 0;
    for (let i = 0; i < saida.length; i++) { this.ganho += (alvo - this.ganho) * (alvo ? 0.02 : 0.002); saida[i] = (x ? x[i] : 0) * this.ganho; }
    const fala = abre && this.resta > 0; if (fala !== this.falando) { this.falando = fala; this.port.postMessage({ on: fala }); }
    return true;
  }
});
