'use strict';
// Tracking com a PTZ (0.57): o núcleo gira a câmera (velocidade de giro, inclinação e zoom) para manter quem fala no quadro, numa
// PTZ simulada com o atraso do RTSP, inércia do motor, ruído da detecção e a posição informada pela câmera.
const test = require('node:test'), assert = require('node:assert/strict');
const { PtzTracker, SimPtz, PtzMetrics, groupOf, PTZ_FRAMES } = require('../public/tracking-core.js');
const { simulatePtz } = require('./helpers/ptz-sim.cjs');

const walk = t => ({ x: 18 * Math.sin(t * 0.35), y: 0, h: 1.6 });
const late = (r, from = 5) => r.trace.filter(x => x.t > from && x.view);
const meanErr = r => { const v = late(r).map(x => Math.abs(x.view.x - 0.5)); return v.reduce((a, b) => a + b, 0) / v.length; };
const BASE = { cam: { th: -10, worldW: 160 } };

test('pessoa andando no palco: a câmera acompanha, sem perder e sem balançar', () => {
  for (const speed of ['suave', 'normal', 'rapido']) {
    const r = simulatePtz({ ...BASE, subject: walk, seconds: 40, tracker: { speed } });
    assert.equal(r.metrics.losses, 0, speed + ': não perdeu a pessoa'); assert(r.metrics.inFrame >= 99, speed + ': no quadro ' + r.metrics.inFrame + '%');
    assert(r.metrics.swayPerMin <= 10, speed + ': balanço ' + r.metrics.swayPerMin + '/min'); assert(meanErr(r) < 0.1, speed + ': perto do ponto ideal (' + meanErr(r).toFixed(3) + ')');
  }
});

test('atraso maior do RTSP e câmera mais rápida ou mais lenta: continua estável (aprende a velocidade pela posição)', () => {
  for (const [deg, dVid] of [[40, 0.2], [80, 0.7], [140, 0.35]]) {
    const r = simulatePtz({ subject: walk, seconds: 40, dVid, cam: { th: -10, worldW: 160, degPerSec: deg } });
    assert.equal(r.metrics.losses, 0, deg + '°/s, ' + dVid + ' s'); assert(r.metrics.inFrame >= 98, deg + '°/s: ' + r.metrics.inFrame + '%'); assert(r.metrics.swayPerMin <= 12, deg + '°/s balanço ' + r.metrics.swayPerMin);
    assert(Math.abs(r.trk.gain.pan - deg) / deg < 0.35, 'velocidade aprendida perto da real: ' + r.trk.gain.pan.toFixed(0) + ' de ' + deg);
  }
});

test('câmera que não informa a posição: o modelo dos comandos segura, com movimento mais contido', () => {
  for (const deg of [40, 80, 140]) {
    const r = simulatePtz({ subject: walk, seconds: 40, feedback: false, cam: { th: -10, worldW: 160, degPerSec: deg } });
    assert.equal(r.metrics.losses, 0, deg + '°/s sem posição'); assert(r.metrics.inFrame >= 98, deg + '°/s sem posição: ' + r.metrics.inFrame + '%'); assert(r.metrics.swayPerMin <= 10);
  }
});

test('pessoa parada dentro da zona de conforto: a câmera não mexe', () => {
  const r = simulatePtz({ subject: t => ({ x: -10 + (t > 3 ? 0.6 * Math.sin(t * 2) : 0), y: 0, h: 1.6 }), seconds: 25, tracker: { zoomFollow: false } });
  const moves = r.cmds.filter(c => c.t > 6 && (Math.abs(c.pan) > 0.01 || Math.abs(c.tilt) > 0.01)); assert.equal(moves.length, 0, 'mexidinha pequena não move a câmera');
});

test('pessoa sumiu: segura a posição por 2 s e depois volta devagar para a posição escolhida (uma vez)', () => {
  const gone = t => (t < 10 ? walk(t) : null);
  const r = simulatePtz({ ...BASE, subject: gone, seconds: 20, tracker: { lostPreset: 3 } });
  assert.equal(r.recalls.length, 1, 'chamou a posição uma vez'); assert.equal(r.recalls[0].n, 3);
  assert(r.recalls[0].t > 11.6 && r.recalls[0].t < 13.5, 'depois de ~2 s sem ver a pessoa (' + r.recalls[0].t.toFixed(2) + ' s)');
  const held = r.cmds.filter(c => c.t > 11 && c.t < r.recalls[0].t); assert(held.every(c => Math.abs(c.pan) < 0.05 && Math.abs(c.tilt) < 0.05), 'enquanto espera, a câmera fica parada');
  const r2 = simulatePtz({ ...BASE, subject: gone, seconds: 16 }); assert.equal(r2.recalls.length, 0, 'sem posição escolhida, só segura');
});

test('limites de giro: a câmera nunca passa do limite marcado', () => {
  const r = simulatePtz({ ...BASE, subject: walk, seconds: 40, tracker: { limits: { left: -6, right: 5, up: null, down: null } } });
  const ths = r.trace.map(x => x.th); assert(Math.max(...ths) <= 5.6, 'direita ' + Math.max(...ths).toFixed(2)); assert(Math.min(...ths.filter((_, i) => r.trace[i].t > 4)) >= -6.6, 'esquerda');
});

test('no ar com cuidado: só correções suaves (mais devagar que fora do ar)', () => {
  const free = simulatePtz({ ...BASE, subject: walk, seconds: 30 }), air = simulatePtz({ ...BASE, subject: walk, seconds: 30, onAir: () => true });
  const peak = r => Math.max(...r.cmds.map(c => Math.abs(c.pan)));
  assert(peak(air) < peak(free) * 0.75, 'no ar gira mais devagar (' + peak(air).toFixed(2) + ' × ' + peak(free).toFixed(2) + ')'); assert(air.metrics.inFrame >= 97, 'e continua com a pessoa no quadro');
});

test('zoom: fecha depois de ~10 s com a pessoa parada e abre quando ela anda', () => {
  const r = simulatePtz({ ...BASE, subject: t => ({ x: t < 18 ? 0 : (t - 18) * 3, y: 0, h: 1.6 }), seconds: 30 });
  const zAt = s => r.trace.find(x => x.t >= s).z;
  assert(zAt(8) < 50, 'antes de 10 s parada, não fecha (' + zAt(8).toFixed(0) + ')'); assert(zAt(17.5) > 1500, 'depois de ~10 s parada, fechou (' + zAt(17.5).toFixed(0) + ')');
  assert(zAt(29) < zAt(18), 'andando, abre de novo (' + zAt(18).toFixed(0) + ' → ' + zAt(29).toFixed(0) + ')');
  const fr = PTZ_FRAMES.medio.face, hAt = s => late(r, s - 0.05).find(x => x.t >= s).view.h; assert(Math.abs(hAt(17.9) - fr) / fr < 0.3, 'parada, chega perto do enquadramento Médio');
});

test('duas pessoas no quadro: a câmera abre para caber as duas e mira o meio delas', () => {
  // duas pessoas juntas (a câmera fecha nelas); depois elas se afastam: a câmera abre e mira o meio
  const apart = t => (t < 22 ? 2 : Math.min(10, 2 + (t - 22) * 0.8));
  const r = simulatePtz({ ...BASE, subject: t => ({ x: -apart(t), y: 0, h: 1.6 }), others: t => [{ x: apart(t), y: 0, h: 1.6 }], seconds: 36 });
  const zAt = s => r.trace.find(x => x.t >= s).z; assert(zAt(21.9) > 2000, 'juntas e paradas, fechou (' + zAt(21.9).toFixed(0) + ')'); assert(zAt(35) < zAt(21.9) * 0.95, 'afastando, abriu (' + zAt(21.9).toFixed(0) + ' → ' + zAt(35).toFixed(0) + ')');
  for (const x of r.trace.filter(x => x.t > 8)) { const hf = 50 / Math.pow(4, x.z / 16384), b = 0.5 + (apart(x.t) - x.th) / hf; assert(x.view.x > 0.04 && x.view.x < 0.96 && b > 0.04 && b < 0.96, 'as duas no quadro em ' + x.t.toFixed(1) + ' s (' + x.view.x.toFixed(2) + ', ' + b.toFixed(2) + ')'); }
  assert(Math.abs(r.trace.at(-1).th) < 1.5, 'a câmera mira o meio do grupo (' + r.trace.at(-1).th.toFixed(1) + '°)');
  // duas pessoas paradas desde o começo: fecha só até caberem as duas
  const solo = simulatePtz({ ...BASE, subject: () => ({ x: -4, y: 0, h: 1.6 }), seconds: 30 }), duo = simulatePtz({ ...BASE, subject: () => ({ x: -4, y: 0, h: 1.6 }), others: () => [{ x: 6, y: 0, h: 1.6 }], seconds: 30 });
  assert(duo.sim.z < solo.sim.z * 0.8, 'com duas pessoas fecha menos (' + duo.sim.z.toFixed(0) + ' × ' + solo.sim.z.toFixed(0) + ')');
  assert.equal(groupOf([{ cx: 0.3, cy: 0.4, w: 0.05, h: 0.1, kind: 'face' }], null), null);
  const g = groupOf([{ cx: 0.3, cy: 0.4, w: 0.05, h: 0.1, kind: 'face' }, { cx: 0.7, cy: 0.45, w: 0.05, h: 0.09, kind: 'face' }, { cx: 0.5, cy: 0.5, w: 0.01, h: 0.02, kind: 'face' }], { cx: 0.3, cy: 0.4, w: 0.05, h: 0.1, kind: 'face' });
  assert.equal(g.n, 2, 'rosto pequeno ao fundo não entra no grupo'); assert(Math.abs(g.w - 0.45) < 1e-9);
});

test('mão do operador manda: pausa sem comandos; áreas ignoradas ficam presas à cena quando a câmera gira', () => {
  const trk = new PtzTracker({ latency: 0 });
  trk.observe({ cx: 0.9, cy: 0.5, w: 0.05, h: 0.1, kind: 'face' }, 1); trk.holdOff(3);
  for (let t = 1; t < 3.9; t += 0.05) { const o = trk.tick(t); assert.equal(o.pan, 0); assert.equal(o.state, 'hold'); }
  const t2 = new PtzTracker({ latency: 0, hfovWide: 60, unitsPerDeg: 10 }); t2.feedback({ pan: 0, tilt: 0, zoom: 0 }, 0); t2.tick(0.05);
  const w = t2.worldOf({ cx: 0.75, cy: 0.5 }, 0.05); assert(Math.abs(w.x - 15) < 0.01, 'quarto do quadro à direita = 15° com 60° de campo');
  for (let t = 0.1; t < 2; t += 0.05) { t2.feedback({ pan: 100, tilt: 0, zoom: 0 }, t); t2.tick(t); } // câmera girou 10° para a direita
  const v = t2.viewOf(w.x, w.y); assert(Math.abs(v.x - (0.75 - 10 / 60)) < 0.02, 'o mesmo ponto da cena aparece mais à esquerda (' + v.x.toFixed(3) + ')');
});

test('PTZ simulada e métricas do modo teste', () => {
  const sim = new SimPtz({ worldW: 100, hfovWide: 50, zoomMax: 4, cmdDelay: 0, motorTau: 0.01 });
  assert.deepEqual(sim.rect(), { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 'zoom aberto vê metade da imagem larga, no centro');
  for (let t = 0; t < 1; t += 0.01) { sim.command({ pan: 0.25 }, t); sim.step(0.01, t); }
  assert(sim.th > 15 && sim.th < 21, 'girou ~20° em 1 s com 25% de 80°/s (' + sim.th.toFixed(1) + ')');
  for (let t = 1; t < 4; t += 0.01) { sim.command({ pan: 1 }, t); sim.step(0.01, t); } assert(Math.abs(sim.th - 25) < 1e-9, 'batente: a vista não sai da imagem');
  assert(sim.position().pan > 0); const m = new PtzMetrics();
  m.add(0, { state: 'track', pan: 0.5 }, 0.4, { x: 0.5, y: 0.5 }); m.add(30, { state: 'lost', pan: -0.5 }, 0.4, { x: 1.2, y: 0.5 }); m.add(60, { state: 'track', pan: 0.5 }, 0.6, { x: 0.5, y: 0.5 });
  assert.deepEqual(m.summary(), { losses: 1, swayPerMin: 2, latency: 0.47, inFrame: 66.7 });
});
