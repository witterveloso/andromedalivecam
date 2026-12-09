'use strict';
// Andrômeda Fluxo Adaptativo: o controle de bitrate desce quando a saída atrasa, sobe quando a internet folga e nunca passa do
// alvo nem do piso. Relógio simulado: cada amostra é meio segundo de live.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { createAdaptive, floorFor } = require('../abr.cjs');

function clock() { let t = 1e6; return { now: () => t, step: (ms = 500) => { t += ms; } }; }
// Roda N amostras e devolve as decisões tomadas.
function run(abr, c, n, s) { const out = []; for (let i = 0; i < n; i++) { c.step(); const d = abr.sample(typeof s === 'function' ? s(i) : s); if (d) out.push(d); } return out; }

test('pisos por resolução', () => {
  assert.equal(floorFor(1920, 1080), 2.5e6);
  assert.equal(floorFor(1080, 1920), 2.5e6);
  assert.equal(floorFor(1280, 720), 1.5e6);
  assert.equal(floorFor(960, 540), 1e6);
  assert.equal(floorFor(3840, 2160), 10e6);
});

test('conexão folgada: fica no alvo, sem mexer', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  assert.deepEqual(run(abr, c, 120, { lag: 0.1, ratio: 1, out: 6e6 }), []);
  assert.equal(abr.rate, 6e6);
});

test('soluço curto (atraso que já está caindo) não derruba o bitrate', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 10, { lag: 0.1, ratio: 1 });
  // um pico de 1,4 s que já começa a escoar
  const d = run(abr, c, 8, i => ({ lag: Math.max(0.1, 1.4 - i * 0.3), ratio: 1.2 }));
  assert.deepEqual(d, []);
});

test('internet abaixo do bitrate: desce em segundos para caber, e sem cair para o piso', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  // envio de 4,5 Mbit/s com imagem de 6: o atraso cresce 0,25 s por segundo
  let lag = 0;
  const d = run(abr, c, 12, () => { lag += (abr.rate - 4.5e6) / abr.rate * 0.5; lag = Math.max(0, lag); return { lag, ratio: 4.5e6 / abr.rate, out: 4.5e6 }; });
  assert(d.length >= 1, 'desceu');
  assert.equal(d[0].kind, 'down');
  assert(abr.rate <= 4.5e6 * 0.86, 'cabe na conexão com folga para escoar a fila: ' + abr.rate);
  assert(abr.rate >= 3.0e6, 'não desce além do necessário: ' + abr.rate);
});

test('atraso severo: desce na hora', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 4, { lag: 0.1, ratio: 1 });
  c.step(); const d = abr.sample({ lag: 2.6, ratio: 0.5, out: 3e6 });
  assert(d && d.kind === 'down', 'uma amostra basta');
  assert.equal(d.bps, 3e6, 'metade no máximo de uma vez (85% de 3 = 2,55 < 3)');
});

test('nunca abaixo do piso; parado no piso e ainda atrasando: avisa', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  let lag = 0;
  run(abr, c, 80, () => { lag += 0.5; return { lag, ratio: 0.3, out: 1e6 }; });
  assert.equal(abr.rate, 2.5e6);
  assert(abr.starving() > 5000, 'percebe que nem o piso cabe');
});

test('volta sozinho quando a internet melhora, sem passar do alvo', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  c.step(); abr.sample({ lag: 3, ratio: 0.5, out: 3.5e6 });
  assert(abr.rate < 6e6);
  const ups = run(abr, c, 400, { lag: 0.05, ratio: 1, out: abr.rate });
  assert(ups.every(u => u.kind === 'up'));
  assert.equal(abr.rate, 6e6);
  // espera de verdade entre as subidas (8 s de folga em cada degrau)
  assert(ups.length >= 3);
});

test('o degrau que falhou não é tentado de novo por 60 s', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 4, { lag: 0.1, ratio: 1 });
  c.step(); abr.sample({ lag: 3, ratio: 0.6, out: 4.2e6 }); // falhou em 6
  const after = abr.rate;
  run(abr, c, 100, { lag: 0.05, ratio: 1 }); // 50 s de folga
  assert(abr.rate <= 6e6 * 0.95, 'fica abaixo do degrau que falhou: ' + abr.rate);
  assert(abr.rate > after, 'mas sobe até perto dele');
  run(abr, c, 120, { lag: 0.05, ratio: 1 });
  assert.equal(abr.rate, 6e6, 'depois de 60 s, tenta de novo');
});

test('troca do alvo pelo operador', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  abr.reset(4e6);
  assert.equal(abr.rate, 4e6);
  assert.equal(abr.target, 4e6);
});

test('fila do começo escoando devagar (GOP guardado) não derruba o bitrate', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  // começa com 2 s de atraso e escoa 0,1 s por segundo (internet só um pouco acima do bitrate)
  const d = run(abr, c, 30, i => ({ lag: Math.max(0.1, 2 - i * 0.05), ratio: 1.05, out: 6.5e6 }));
  assert.deepEqual(d, []);
});

test('conexão aceitando menos que a imagem: desce antes de o atraso chegar a 1 s', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 4, { lag: 0.1, ratio: 1 });
  let lag = 0.4;
  const d = run(abr, c, 6, () => { lag += 0.12; return { lag, ratio: 0.75, out: 4.5e6 }; });
  assert(d.length === 1 && d[0].kind === 'down', 'desceu');
  assert(/aceita 75%/.test(d[0].reason), d[0].reason);
  assert(lag < 1.2);
});

test('aperto com várias descidas seguidas: lembra o degrau do começo, não o último', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 4, { lag: 0.1, ratio: 1 });
  let lag = 0.5;
  // sem medida da taxa aceita: desce 30% por vez (6 → 4,2 → 2,94) até o atraso começar a cair
  run(abr, c, 30, () => { lag += abr.rate > 3.5e6 ? 0.15 : -0.05; return { lag: Math.max(0.1, lag) }; });
  assert.equal(abr.cuts, 2, 'desceu duas vezes');
  run(abr, c, 70, { lag: 0.05, ratio: 1 });
  assert(abr.rate > 4.2e6, 'subiu além do segundo degrau de descida (4,2): ' + abr.rate);
  assert(abr.rate <= 6e6 * 0.95, 'mas não volta ao que falhou antes de 60 s: ' + abr.rate);
});

test('depois de descer, a conexão já leva mais do que a imagem produz: não corta de novo enquanto a fila esvazia', () => {
  const c = clock(), abr = createAdaptive({ target: 6e6, floor: 2.5e6, now: c.now });
  run(abr, c, 10, { lag: 0.1, ratio: 1, out: 6e6 });
  abr.reset(2.9e6, 2.5e6);
  // atraso alto e oscilando (a fila guardada ainda está saindo), mas a internet leva 4 Mbit/s com a imagem em 2,9
  const d = run(abr, c, 12, i => ({ lag: 3 + (i % 2 ? 0.05 : -0.02) * i / 4, ratio: 4e6 / 2.9e6, out: 4e6 }));
  assert.deepEqual(d.filter(x => x.kind === 'down'), [], 'sem corte enquanto escoa');
  assert.equal(abr.rate, 2.9e6);
});
