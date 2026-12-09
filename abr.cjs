'use strict';
/*
 * Andrômeda Fluxo Adaptativo (0.51) — o bitrate acompanha a internet de envio, ao vivo, sem derrubar a transmissão.
 *
 * Por que existe: com bitrate fixo (CBR), quando a internet de envio cai abaixo do bitrate a imagem não "cabe" no cano. Os bytes
 * se acumulam numa fila (antes, até ~20 s), a plataforma passa a receber MAIS DEVAGAR que o tempo real e o público vê a live
 * travando e carregando; depois a fila estoura e a imagem pula. Nenhum aviso resolvia isso: só o operador baixando o bitrate.
 *
 * Como funciona (como os codificadores de broadcast com "adaptive bitrate"):
 *  - o serviço mede, a cada meio segundo, o ATRASO REAL de cada saída de rede (quantos segundos de imagem ainda não saíram do
 *    computador) e a taxa que a conexão está aceitando;
 *  - atraso subindo acima de 1 s (ou acima de 2,5 s, na hora): o codificador desce para 70% (ou 85% do que a conexão está
 *    aceitando, se for menos), sem trocar resolução nem 30 q/s e sem reiniciar nada: o próximo quadro já sai mais leve;
 *  - atraso baixo e conexão folgada por 8 s: sobe 15% por vez até voltar ao bitrate escolhido. O degrau que falhou fica
 *    guardado por 60 s, para não ficar subindo e caindo em cima do limite;
 *  - nunca desce abaixo do piso da resolução (1080p: 2,5 Mbit/s). Se nem o piso couber, o operador é avisado.
 */

// Piso de cada resolução (bit/s): abaixo disso a imagem perde mais do que ganha; quem decide ir abaixo é o operador.
function floorFor(width, height) {
  const px = (width || 1920) * (height || 1080);
  if (px >= 3840 * 2160) return 10e6;
  if (px >= 1920 * 1080) return 2.5e6;
  if (px >= 1280 * 720) return 1.5e6;
  return 1e6;
}

const DEFAULTS = {
  high: 1.0,        // atraso (s) que, mantido e sem estar caindo, pede descida
  severe: 2.5,      // atraso (s) que pede descida imediata
  calm: 0.35,       // atraso (s) abaixo do qual a conexão está folgada
  cut: 0.7,         // descida: 70% do bitrate atual…
  fit: 0.85,        // …ou 85% do que a conexão está aceitando, se for menos
  minCut: 0.5,      // nunca mais que metade de uma vez (um soluço da rede não derruba a imagem para o piso)
  grow: 1.15,       // subida: +15% por vez perto do degrau que falhou (ou do alvo)…
  growFar: 1.25,    // …e +25% quando ainda está abaixo de 75% dele: a qualidade volta em menos tempo
  blindGrow: 1.08,  // sem confirmação de quem recebe, acima do que a internet levava no último aperto: +8% por vez…
  blindCalm: 20000, // …e só depois de 20 s no degrau atual
  holdDown: 4000,   // ms entre duas descidas (o efeito de uma descida leva uns segundos para aparecer no atraso)
  holdSevere: 2000, // ms entre descidas com atraso severo
  holdUp: 6000,     // ms depois de qualquer mudança antes de subir (e entre duas subidas seguidas)
  calmFor: 8000,    // ms de conexão folgada antes da primeira subida depois de uma descida
  memory: 60000,    // ms em que o degrau que falhou não é tentado de novo
  window: 2000,     // janela (ms) para saber se o atraso está escoando
  falling: 0.2,     // atraso (s) abaixo do pico recente que indica fila escoando: não precisa descer mais
  drain: 4000,      // janela (ms) para perceber uma fila escoando devagar (ex.: o GOP guardado no começo da live)
  emptying: 1.08,   // a conexão leva 8% a mais do que a imagem produz: o atraso já está esvaziando, não corta de novo
  settle: 8000,     // ms depois de uma descida em que ela ainda está chegando à saída
  carries: 1.05,    // a conexão leva o bitrate pedido com 5% de folga (e a imagem já não passa do que ela leva): a fila
                    // esvazia sozinha depois da descida anterior, que ainda está chegando; descer mais só tiraria qualidade
  slow: 0.85,       // conexão aceitando menos que 85% do que a imagem produz…
  slowLag: 0.5,     // …com o atraso já acima de 0,5 s e subindo por 3 amostras: desce antes de chegar a 1 s
  probeWatch: 15000, // ms em que um degrau recém-subido fica em teste…
  probeLag: 0.5,    // …e falha com o atraso passando de 0,5 s e subindo…
  probeSlow: 0.93,  // …ou com a conexão aceitando menos de 93% da imagem (com alguma fila): volta ao degrau anterior
};

function createAdaptive({ target, floor = 0, now = () => Date.now(), ...opts }) {
  const c = { ...DEFAULTS, ...opts };
  if (!(target > 0)) throw Error('bitrate alvo inválido');
  floor = Math.min(target, floor || target * 0.4);
  let rate = target, lastChange = -Infinity, lastCut = -Infinity, calmSince = 0, highCount = 0, slowCount = 0, episode = false, ceiling = Infinity, ceilingAt = -Infinity, cuts = 0, atFloorSince = 0, lastUp = false, probeAt = 0, probeFrom = 0, capacity = Infinity;
  const hist = [];

  // Uma amostra: lag (s de imagem ainda no computador, a pior saída), ratio (taxa aceita / taxa da imagem, a pior saída; 0 = sem
  // medida), out (bit/s aceitos pela pior saída; 0 = sem medida). Devolve uma decisão {bps, reason, kind} ou null.
  function sample({ lag, ratio = 0, out = 0, exact = false } = {}) {
    const t = now();
    if (!Number.isFinite(lag)) { hist.length = 0; highCount = 0; slowCount = 0; calmSince = 0; return null; }
    hist.push([t, lag]); while (hist.length && t - hist[0][0] > c.drain) hist.shift();
    // Fila escoando (o atraso já caiu do pico recente, ou vem caindo devagar e sempre): a descida anterior, ou a própria rede, já
    // está resolvendo; descer mais só tiraria qualidade.
    const recent = hist.filter(h => t - h[0] <= c.window), old = hist[0];
    const carried = t - lastCut < c.settle && out > 0 && out >= rate * c.carries && ratio >= 0.97;
    const draining = carried || ratio >= c.emptying || lag < Math.max(...recent.map(h => h[1])) - c.falling || (t - old[0] >= 1500 && (lag - old[1]) / ((t - old[0]) / 1000) < -0.03);
    // Tendência só com pelo menos 1,5 s de histórico (antes disso, só o atraso severo decide).
    const rising = !draining && t - old[0] >= 1500;
    // Folga: atraso baixo e a conexão aceitando tudo o que a imagem produz.
    const calm = lag <= c.calm && (!ratio || ratio >= 0.7);
    if (!calm) { calmSince = 0; lastUp = false; } else { if (!calmSince) calmSince = t; episode = false; }
    // Degrau recém-subido em teste: a internet pode não levá-lo, e o aviso chega mais cedo (a fila ainda é pequena).
    const trial = probeAt > 0 && lastChange === probeAt && t - probeAt < c.probeWatch;
    highCount = lag >= (trial ? c.probeLag : c.high) && rising ? highCount + 1 : 0;
    slowCount = ratio > 0 && ratio < (trial ? c.probeSlow : c.slow) && lag >= (trial ? 0.1 : c.slowLag) && rising ? slowCount + 1 : 0;
    // Severo: acima de 2,5 s e ainda crescendo nesta amostra (uma fila grande que já começou a cair não pede outra descida).
    const severe = lag >= c.severe && !draining && (hist.length < 2 || lag > hist[hist.length - 2][1]);

    if ((severe && t - lastCut >= c.holdSevere) || ((highCount >= 2 || slowCount >= 3) && t - lastCut >= c.holdDown)) {
      if (rate <= floor) { if (!atFloorSince) atFloorSince = t; return null; }
      let next = rate * c.cut;
      if (out > 0) next = Math.min(next, out * c.fit);
      next = Math.max(next, rate * c.minCut, floor);
      // O degrau novo não passou no teste: volta ao anterior (que a internet levava), não 30% abaixo do novo.
      if (trial && !severe && probeFrom < rate) next = Math.max(Math.min(probeFrom, out > 0 ? out * 0.95 : Infinity), floor);
      // O degrau que falhou é o do começo do aperto; as descidas seguintes, com a fila ainda escoando, não contam como falha.
      if (!episode) { ceiling = rate; ceilingAt = t; episode = true; capacity = Infinity; }
      // Quanto a internet levava no aperto (o menor medido no episódio): perto disso, a subida é de 15% por vez.
      if (out > 0) capacity = Math.min(capacity, out);
      return change(next, t, severe ? 'atraso de ' + lag.toFixed(1) + ' s na saída' : trial ? 'a internet não levou o degrau novo' : highCount >= 2 ? 'atraso subindo (' + lag.toFixed(1) + ' s)' : 'a conexão aceita ' + Math.round(ratio * 100) + '% da imagem', 'down');
    }
    if (rate > floor) atFloorSince = 0; else if (!calm && lag >= c.high && !atFloorSince) atFloorSince = t;
    if (calm) atFloorSince = 0;
    if (rate < target && calmSince && t - calmSince >= (lastUp ? c.holdUp : c.calmFor) && t - lastChange >= c.holdUp) {
      const remembered = t - ceilingAt < c.memory, goal = Math.min(target, remembered ? ceiling : target, exact ? Infinity : capacity);
      let next = Math.min(target, rate * (rate < goal * 0.75 ? c.growFar : c.grow));
      if (remembered) next = Math.min(next, ceiling * 0.95);
      // Sem confirmação de quem recebe, a fila que passa do que a internet leva fica escondida nos buffers da rede por vários
      // segundos. Até o que ela levava no último aperto, sobe no ritmo normal; acima disso, 8% por vez e com 20 s de folga.
      const safe = capacity * 0.95;
      if (!exact && next > safe) {
        if (rate < safe) next = safe;
        else if (t - lastChange >= c.blindCalm) next = Math.min(next, rate * c.blindGrow);
        else return null;
      }
      if (next <= rate || (next < target && next <= rate * 1.02)) return null;
      calmSince = t; // a próxima subida espera mais um período de folga no degrau novo
      const from = rate, d = change(next, t, 'internet folgada', 'up');
      if (d) { probeAt = t; probeFrom = from; }
      return d;
    }
    return null;
  }
  function change(next, t, reason, kind) {
    next = Math.round(next / 1000) * 1000;
    if (next === rate) return null;
    rate = next; lastChange = t; lastUp = kind === 'up'; if (kind === 'down') { lastCut = t; cuts++; } highCount = 0; slowCount = 0; hist.length = 0;
    return { bps: rate, reason, kind };
  }
  return {
    sample,
    get rate() { return rate; },
    get target() { return target; },
    get floor() { return floor; },
    get cuts() { return cuts; },
    // Há quanto tempo (ms) está no piso e ainda assim atrasando: o operador precisa saber (internet abaixo do mínimo).
    starving: () => atFloorSince ? now() - atFloorSince : 0,
    // O operador mudou o bitrate escolhido (ou a resolução): recomeça do novo alvo.
    reset(newTarget = target, newFloor = floor) { target = newTarget; floor = Math.min(target, newFloor); rate = Math.min(rate, target); if (rate < floor) rate = floor; ceiling = Infinity; ceilingAt = -Infinity; episode = false; lastUp = false; probeAt = 0; capacity = Infinity; },
  };
}

module.exports = { createAdaptive, floorFor, DEFAULTS };
