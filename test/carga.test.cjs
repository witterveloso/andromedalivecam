'use strict';
// 0.61 — prioridade e raio-X do computador (desktop/carga.cjs), com um "sistema" de mentira em que o teste controla o processador.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { createLoadMonitor } = require('../desktop/carga.cjs');

function fakeOs(cores = 4) {
  const times = Array.from({ length: cores }, () => ({ user: 0, nice: 0, sys: 0, irq: 0, idle: 0 })), prio = new Map();
  return {
    prio, constants: { priority: { PRIORITY_ABOVE_NORMAL: -7 } },
    cpus: () => times.map(t => ({ times: { ...t } })),
    setPriority: (pid, p) => { if (pid === 666) throw Error('EACCES'); prio.set(pid, p); },
    // Avança o relógio do processador: `busy` % ocupado em todos os núcleos.
    run: busy => { for (const t of times) { t.user += busy * 10; t.idle += (100 - busy) * 10; } },
  };
}
const harness = (o = {}) => {
  const os = fakeOs(), log = [], notes = []; let live = o.live ?? true, bat = false, mesaCpu = 0;
  const metrics = () => [{ pid: 10, type: 'Browser', cpu: { percentCPUUsage: mesaCpu * 0.25 } }, { pid: 11, type: 'GPU', cpu: { percentCPUUsage: mesaCpu * 0.5 } }, { pid: 12, type: 'Tab', cpu: { percentCPUUsage: mesaCpu * 3.25 } }, { pid: 666, type: 'Utility', cpu: { percentCPUUsage: 0 } }];
  const audit = { info: (s, c, m, d) => log.push({ c, m, d }), warn: (s, c, m, d) => log.push({ c, m, d, warn: true }) };
  const m = createLoadMonitor({ os, metrics, onBattery: () => bat, isLive: () => live, audit, notify: x => notes.push(x), now: () => 0 });
  return { os, log, notes, m, set: v => { ({ live = live, bat = bat, mesaCpu = mesaCpu } = { live, bat, mesaCpu, ...v }); } };
};

test('prioridade: janela, placa de vídeo e mesa sobem para acima do normal uma vez; sem permissão, segue sem erro', () => {
  const h = harness({ live: false });
  h.m.tick(); h.m.tick();
  assert.deepEqual([...h.os.prio.entries()], [[10, -7], [11, -7], [12, -7]]);
  assert.equal(h.log.filter(l => l.c === 'prioridade').length, 1, 'avisado uma vez na auditoria');
});

test('raio-X: fora da live não escreve nada; na live, carga a cada minuto separando mesa e outros programas', () => {
  const h = harness({ live: false });
  h.m.tick(); h.os.run(50); h.set({ mesaCpu: 30 }); h.m.tick();
  assert.equal(h.log.filter(l => l.c === 'computador-carga').length, 0);
  h.set({ live: true });
  for (let i = 0; i < 8; i++) { h.os.run(50); h.m.tick(); }
  const carga = h.log.filter(l => l.c === 'computador-carga');
  assert.equal(carga.length, 2, '8 amostras de 15 s = 2 registros');
  assert.deepEqual(carga[0].d, { total: 50, mesa: 30, outros: 20, bateria: false });
  assert.match(carga[0].m, /Processador 50% \(mesa 30%, outros programas 20%\) · no carregador/);
  assert.equal(h.notes.length, 0, 'carga normal não incomoda o operador');
});

test('outros programas ocupando o processador: aviso na hora (30 s seguidos), uma vez a cada 5 minutos', () => {
  const h = harness(); h.m.tick(); h.set({ mesaCpu: 40 });
  h.os.run(95); h.m.tick(); assert.equal(h.notes.length, 0, 'uma amostra só pode ser um pico');
  h.os.run(95); h.m.tick();
  assert.equal(h.notes.length, 1); assert.match(h.notes[0], /Processador em 95%: outros programas usam 55% \(a mesa usa 40%\)/);
  assert.ok(h.log.some(l => l.c === 'outros-programas' && l.warn));
  h.os.run(95); h.m.tick(); assert.equal(h.notes.length, 1, 'sem repetir antes de 5 minutos');
  // A própria mesa cheia (outros programas leves) não é culpa de outro programa: não avisa.
  const k = harness(); k.m.tick(); k.set({ mesaCpu: 80 }); for (let i = 0; i < 3; i++) { k.os.run(95); k.m.tick(); }
  assert.equal(k.notes.length, 0);
});

test('bateria durante a live: aviso uma vez e registro da volta ao carregador', () => {
  const h = harness(); h.m.tick();
  h.set({ bat: true }); h.os.run(30); h.m.tick(); h.os.run(30); h.m.tick();
  assert.equal(h.notes.length, 1); assert.match(h.notes[0], /BATERIA/);
  h.set({ bat: false }); h.os.run(30); h.m.tick();
  assert.ok(h.log.some(l => l.c === 'no-carregador'));
});
