'use strict';
// PTZ (0.57): o módulo que fala VISCA sobre IP com a câmera, conferido contra o simulador (test/helpers/visca-sim.cjs),
// byte a byte, nas duas variantes (Sony 52381 com cabeçalho e VISCA puro da porta 1259), o PARAR automático e o token das rotas.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { once } = require('node:events');
const { createPtz, visca, sonyPacket, glideSpeed, validHost } = require('../ptz.cjs');
const { createViscaSim } = require('./helpers/visca-sim.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw Error('tempo esgotado: ' + what); await wait(10); } };
const hex = b => Buffer.from(b).toString('hex');

test('comandos VISCA byte a byte', () => {
  assert.equal(hex(visca.drive(1, 0)), '8101060118010203ff', 'direita na velocidade máxima, sem inclinar');
  assert.equal(hex(visca.drive(-1, 1)), '8101060118140101ff', 'esquerda e para cima, máximas');
  assert.equal(hex(visca.drive(0, -0.5)).slice(12, 16), '0302', 'só inclinar para baixo');
  assert.equal(visca.drive(0, -0.5)[5], Math.round(1 + 0.5 * 19), 'velocidade da inclinação proporcional');
  assert.equal(hex(visca.drive(0.01, -0.01)), hex(visca.stop()), 'quase zero no joystick é parar');
  assert.equal(hex(visca.stop()), '8101060101010303ff');
  assert.equal(hex(visca.zoom(1)), '8101040727ff', 'fechar o zoom na velocidade 7');
  assert.equal(hex(visca.zoom(-0.5)), '8101040734ff', 'abrir o zoom na velocidade 4');
  assert.equal(hex(visca.zoom(0)), '8101040700ff', 'parar o zoom');
  assert.equal(hex(visca.focus(1)), '8101040827ff'); assert.equal(hex(visca.focus(-1)), '8101040837ff'); assert.equal(hex(visca.focus(0)), '8101040800ff');
  assert.equal(hex(visca.focusMode('auto')), '8101043802ff'); assert.equal(hex(visca.focusMode('manual')), '8101043803ff'); assert.equal(hex(visca.onePush()), '8101041801ff');
  assert.equal(hex(visca.presetSave(2)), '8101043f0102ff'); assert.equal(hex(visca.presetRecall(2)), '8101043f0202ff'); assert.equal(hex(visca.presetReset(2)), '8101043f0002ff');
  assert.equal(hex(visca.presetSpeed('sony', 3, 0x18)), '81017e010b0318ff'); assert.equal(hex(visca.presetSpeed('udp', 3, 0x0c)), '810106010cff');
  assert.equal(hex(visca.panTiltInquiry()), '81090612ff'); assert.equal(hex(visca.zoomInquiry()), '81090447ff');
  assert.equal(hex(sonyPacket(0x0100, 7, visca.stop())), '0100000900000007' + '8101060101010303ff', 'cabeçalho Sony: tipo, tamanho, sequência');
  assert.deepEqual([0, 1, 2, 3, 5].map(glideSpeed), [0x18, 0x14, 0x0c, 0x08, 0x04]);
  assert.equal(validHost('192.168.0.20'), '192.168.0.20'); assert.equal(validHost('camera-palco.local'), 'camera-palco.local');
  for (const bad of ['', 'rtsp://x', '1.2.3.4:80', 'a b', '../etc']) assert.equal(validHost(bad), null, bad);
});

for (const protocol of ['sony', 'udp']) {
  test('conversa com a câmera (' + protocol + '): conectar, mover, parar, posições e posição atual', async () => {
    const sim = createViscaSim({ protocol }), port = await sim.listen(), ptz = createPtz({ resendMs: 10000 });
    try {
      const st = await ptz.connect({ slot: 1, protocol, host: '127.0.0.1', port });
      assert.equal(st.connected, true); assert.equal(st.port, port);
      if (protocol === 'sony') { await until(() => sim.cam.resets === 1, 1000, 'zerar sequência'); assert.deepEqual(sim.log[0].header, [2, 0, 0, 1, 0, 0, 0, 0], 'controle "reset" da Sony antes de tudo'); }
      await until(() => sim.commands().length >= 1, 1000, 'parar inicial'); assert.equal(sim.hex()[0], '8101060101010303ff', 'ao conectar, a câmera recebe um PARAR');
      sim.clear(); ptz.move({ slot: 1, pan: 0.5, tilt: -0.25 }); await until(() => sim.commands().length >= 2, 1000, 'mover');
      assert.equal(sim.hex()[0], hex(visca.drive(0.5, -0.25))); assert.equal(sim.hex()[1], '8101040700ff', 'zoom parado vai junto (estado completo)');
      if (protocol === 'sony') { const seqs = sim.log.map(e => e.seq); assert(seqs.every((s, i) => i === 0 || s === seqs[i - 1] + 1), 'sequência cresce de 1 em 1'); assert.equal(sim.log[0].header[0], 1, 'tipo comando 0x0100'); }
      else assert.equal(sim.log[0].header, null, 'porta 1259: VISCA puro, sem cabeçalho');
      sim.clear(); ptz.move({ slot: 1, pan: 0.5, tilt: -0.25 }); await wait(60); assert.equal(sim.commands().length, 0, 'comando repetido igual não sai de novo (a câmera continua andando)');
      ptz.move({ slot: 1, zoom: 1 }); await until(() => sim.hex().includes('8101040727ff'), 1000, 'zoom');
      sim.clear(); ptz.stop({ slot: 1 }); await until(() => sim.hex().filter(h => h === '8101060101010303ff').length >= 2, 1000, 'parar duas vezes');
      assert(sim.hex().includes('8101040700ff'), 'parar também para o zoom');
      Object.assign(sim.cam, { pan: 0, tilt: 0, zoom: 0 }); sim.clear(); await ptz.preset({ slot: 1, action: 'gravar', n: 0 }); await until(() => sim.hex().includes('8101043f0100ff'), 1000, 'gravar');
      sim.cam.pan = 300; sim.cam.tilt = -40; sim.cam.zoom = 0x1200; sim.clear();
      await ptz.preset({ slot: 1, action: 'chamar', n: 0, seconds: 2 }); await until(() => sim.hex().includes('8101043f0200ff'), 1000, 'chamar');
      assert(sim.hex().includes(protocol === 'sony' ? '81017e010b000cff' : '810106010cff'), 'velocidade de chegada antes de chamar');
      assert.equal(Math.round(sim.cam.pan), 0, 'a câmera voltou à posição gravada');
      sim.cam.pan = -1234; sim.cam.tilt = 222; sim.cam.zoom = 0x2345;
      const pos = await ptz.preset({ slot: 1, action: 'ler' }); assert.deepEqual({ pan: pos.position.pan, tilt: pos.position.tilt, zoom: pos.position.zoom }, { pan: -1234, tilt: 222, zoom: 0x2345 }, 'posição lida com sinal');
      ptz.move({ slot: 1, focusMode: 'manual' }); ptz.move({ slot: 1, focus: -1 }); await until(() => sim.hex().includes('8101043803ff') && sim.hex().includes('8101040837ff'), 1000, 'foco manual');
      ptz.stop({ slot: 1 }); sim.clear(); ptz.move({ slot: 1, focusMode: 'auto', onePush: true }); await until(() => sim.hex().includes('8101043802ff') && sim.hex().includes('8101041801ff'), 1000, 'foco auto');
      const t = await ptz.test({ slot: 1 }); assert.equal(t.answered, true, 'teste de movimento: a câmera respondeu');
      assert.throws(() => ptz.move({ slot: 4, pan: 1 }), /não tem controle PTZ/); assert.throws(() => ptz.move({ slot: 11, pan: 1 }), /Canal/);
      await assert.rejects(ptz.preset({ slot: 1, action: 'chamar', n: 99 }), /Posição/);
    } finally { ptz.close(); await wait(50); await sim.close(); }
  });
}

test('PARAR automático: a mesa some no meio de um giro e o serviço para a câmera', async () => {
  const sim = createViscaSim({ protocol: 'udp' }), port = await sim.listen(), ptz = createPtz({ watchdogMs: 300 });
  try {
    await ptz.connect({ slot: 0, protocol: 'udp', host: '127.0.0.1', port });
    // a mesa repete o comando enquanto o operador segura o joystick: nada de parar
    for (let i = 0; i < 6; i++) { ptz.move({ slot: 0, pan: -1 }); await wait(100); }
    await wait(20); sim.clear(); const t0 = Date.now(); assert.equal(ptz.state(0).moving, true);
    await until(() => sim.hex().includes('8101060101010303ff'), 1500, 'PARAR automático');
    const took = Date.now() - t0; assert(took >= 150 && took <= 800, 'parou depois de ~meio segundo sem a mesa (' + took + ' ms)');
    assert.equal(ptz.state(0).moving, false);
    await wait(150); assert(sim.hex().filter(h => h === '8101060101010303ff').length >= 2, 'o PARAR automático também sai duas vezes');
    sim.clear(); await wait(500); assert.equal(sim.hex().filter(h => h === '8101060101010303ff').length, 0, 'parada, a câmera não recebe PARAR sem fim');
  } finally { ptz.close(); await wait(50); await sim.close(); }
});

test('câmera que não responde: o teste de movimento avisa', async () => {
  const sim = createViscaSim({ protocol: 'sony', silent: true }), port = await sim.listen(), ptz = createPtz();
  try { await ptz.connect({ slot: 2, protocol: 'sony', host: '127.0.0.1', port }); const t = await ptz.test({ slot: 2 }); assert.equal(t.answered, false); assert.equal(t.answering, false); }
  finally { ptz.close(); await wait(50); await sim.close(); }
});

test('rotas /api/ptz exigem o token da sessão e movem a câmera', async () => {
  const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');
  const sim = createViscaSim({ protocol: 'sony' }), simPort = await sim.listen(), port = 3297;
  const bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ptz-')), audit: createAudit({ write: false }) }); bridge.listen(); await once(bridge.server, 'listening');
  const base = 'http://localhost:' + port;
  try {
    const { token } = await (await fetch(base + '/api/session')).json();
    const post = (route, body, t = token) => fetch(base + '/api/ptz/' + route, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { 'x-andromeda-token': t } : {}) }, body: JSON.stringify(body) });
    for (const route of ['conectar', 'mover', 'parar', 'posicao', 'estado', 'testar']) { assert.equal((await post(route, { slot: 0 }, null)).status, 403, route + ' sem token'); assert.equal((await post(route, { slot: 0 }, 'errado')).status, 403, route + ' com token errado'); }
    assert.equal(sim.commands().length, 0, 'sem token nada chega à câmera');
    assert((await post('outra', {})).status >= 400, 'rota desconhecida recusada');
    const bad = await post('conectar', { slot: 0, protocol: 'sony', host: 'rtsp://x' }); assert.equal(bad.status, 400); assert.match((await bad.json()).error, /IP da câmera/);
    const st = await (await post('conectar', { slot: 0, protocol: 'sony', host: '127.0.0.1', port: simPort })).json(); assert.equal(st.connected, true);
    await post('mover', { slot: 0, pan: 1 }); await until(() => sim.hex().includes('8101060118010203ff'), 1000, 'mover pela rota');
    await post('parar', { slot: 'all' }); await until(() => sim.hex().filter(h => h === '8101060101010303ff').length >= 2, 1000, 'parar pela rota');
    const estado = await (await post('estado', {})).json(); assert.equal(estado.cameras.length, 1); assert.equal(estado.cameras[0].slot, 0);
    const off = await (await post('conectar', { slot: 0, protocol: 'nenhum' })).json(); assert.equal(off.connected, false);
    assert.equal((await (await post('estado', {})).json()).cameras.length, 0);
  } finally { bridge.shutdown(); await wait(80); await sim.close(); }
});
