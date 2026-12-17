'use strict';
// Controle da tela da aula (0.55): mapeamento do ponto, teclas, alvo e a conversa com a ajudante do Windows (simulada aqui).
const test = require('node:test'), assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createScreenControl, toScreen, hwndOf, wheelDelta, KEYS, FROM_BROWSER, HELPER } = require('../controle-tela.cjs');

// Ajudante falsa: responde como o PowerShell responderia e guarda os comandos recebidos.
function fakeHelper({ rect = '100 50 1100 650', fg = '777', at = '555', focus = 'ok' } = {}) {
  const sent = [];
  const spawnProcess = () => {
    const child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    let buf = '';
    setImmediate(() => child.stdout.write('pronto\n'));
    child.stdin.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const [id, cmd, ...args] = line.split(' '); sent.push([cmd, ...args]);
        const res = cmd === 'rect' ? rect : cmd === 'fg' ? fg : cmd === 'at' ? at : cmd === 'focus' ? focus : 'ok';
        setImmediate(() => child.stdout.write(id + ' ' + res + '\n'));
      }
    });
    child.kill = () => {};
    return child;
  };
  return { sent, spawnProcess };
}

test('ponto da imagem vira pixel real dentro da janela capturada', () => {
  assert.deepStrictEqual(toScreen([100, 50, 1100, 650], 0, 0), [100, 50]);
  assert.deepStrictEqual(toScreen([100, 50, 1100, 650], 1, 1), [1099, 649]);
  assert.deepStrictEqual(toScreen([100, 50, 1100, 650], .5, .5), [600, 350]);
  assert.deepStrictEqual(toScreen([-1920, 0, 0, 1080], 2, -1), [-1, 0], 'fora da imagem fica na borda (monitor à esquerda, coordenada negativa)');
  assert.strictEqual(toScreen([0, 0, 0, 0], .5, .5), null);
  assert.strictEqual(toScreen([0, 0, 10, 10], 'x', .5), null);
});

test('identificador da janela vem do id da captura; monitor não tem', () => {
  assert.strictEqual(hwndOf('window:132456:0'), '132456');
  assert.strictEqual(hwndOf('screen:0:0'), null);
  assert.strictEqual(hwndOf(undefined), null);
});

test('rodinha: para baixo no navegador = negativo no Windows, em dentes de 120', () => {
  assert.strictEqual(wheelDelta(100), -120);
  assert.strictEqual(wheelDelta(-300), 360);
  assert.strictEqual(wheelDelta(3), -120, 'touchpad (passos pequenos) ainda rola um dente');
  assert.strictEqual(wheelDelta(99999), -1200);
  assert.strictEqual(wheelDelta(0), 0);
});

test('teclas de slide do navegador têm código do Windows', () => {
  for (const k of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', ' ', 'Home', 'End', 'Escape', 'F5', 'b', 'w']) assert.ok(KEYS[FROM_BROWSER[k]], k);
  assert.strictEqual(KEYS[FROM_BROWSER.ArrowRight], 0x27);
  assert.strictEqual(KEYS[FROM_BROWSER.PageDown], 0x22);
  assert.match(HELPER, /SendInput/); assert.match(HELPER, /SetForegroundWindow/); assert.match(HELPER, /DwmGetWindowAttribute/);
});

test('fora do Windows fica indisponível, sem abrir ajudante', async () => {
  let spawned = 0; const c = createScreenControl({ platform: 'linux', spawnProcess: () => { spawned++; } });
  c.setTarget({ id: 'window:1:0', name: 'Slides' });
  const r = await c.send({ type: 'key', key: 'ArrowRight' });
  assert.strictEqual(r.ok, false); assert.match(r.reason, /Windows/);
  assert.strictEqual(spawned, 0); assert.strictEqual(c.status().available, false);
});

test('sem tela capturada, pede a captura', async () => {
  const f = fakeHelper(), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  const r = await c.send({ type: 'key', key: 'ArrowRight' });
  assert.strictEqual(r.ok, false); assert.match(r.reason, /Capture/);
});

test('janela: tecla vai para ela e o foco volta para quem estava na frente', async () => {
  const f = fakeHelper({ fg: '777' }), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'window:4242:0', name: 'Aula.pptx - PowerPoint' });
  assert.deepStrictEqual(c.status(), { available: true, target: { name: 'Aula.pptx - PowerPoint', kind: 'janela' } });
  const r = await c.send({ type: 'key', key: 'ArrowRight' });
  assert.deepStrictEqual(r, { ok: true });
  assert.deepStrictEqual(f.sent, [['rect', '4242'], ['fg'], ['focus', '4242'], ['key', String(0x27)], ['focus', '777']]);
  c.close();
});

test('janela: clique no meio da imagem cai no meio da janela', async () => {
  const f = fakeHelper({ rect: '100 50 1100 650', fg: '4242' }), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'window:4242:0', name: 'Slides' });
  assert.deepStrictEqual(await c.send({ type: 'click', u: .5, v: .5 }), { ok: true });
  assert.deepStrictEqual(f.sent.find(x => x[0] === 'click'), ['click', '600', '350']);
  assert.ok(!f.sent.slice(3).some(x => x[0] === 'focus'), 'a janela da aula já estava na frente: o foco fica nela');
  await c.send({ type: 'scroll', u: .5, v: .5, dy: 200 });
  assert.deepStrictEqual(f.sent.find(x => x[0] === 'wheel'), ['wheel', '600', '350', '-240']);
  c.close();
});

test('monitor: o clique vai para a janela que está naquele ponto, nunca para a mesa', async () => {
  const f = fakeHelper({ at: '555', fg: '999' }), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'screen:1:0', name: 'Tela 2' }, [1920, 0, 3840, 1080]);
  assert.strictEqual(c.status().target.kind, 'monitor');
  assert.deepStrictEqual(await c.send({ type: 'click', u: .25, v: .5 }), { ok: true });
  assert.deepStrictEqual(f.sent.slice(0, 2), [['at', '2400', '540'], ['fg']]);
  c.setOwnWindow('555');
  const r = await c.send({ type: 'click', u: .25, v: .5 });
  assert.strictEqual(r.ok, false); assert.match(r.reason, /própria mesa/);
  c.close();
});

test('o Windows recusou o foco: avisa e não manda a tecla', async () => {
  const f = fakeHelper({ focus: 'sem-foco' }), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'window:4242:0', name: 'Slides' });
  const r = await c.send({ type: 'key', key: 'ArrowRight' });
  assert.strictEqual(r.ok, false); assert.ok(!f.sent.some(x => x[0] === 'key'));
  c.close();
});

test('tecla desconhecida não chega à janela', async () => {
  const f = fakeHelper(), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'window:4242:0', name: 'Slides' });
  const r = await c.send({ type: 'key', key: 'Delete' });
  assert.strictEqual(r.ok, false); assert.ok(!f.sent.some(x => x[0] === 'key'));
  c.close();
});

test('comandos seguidos chegam na ordem', async () => {
  const f = fakeHelper({ fg: '4242' }), c = createScreenControl({ platform: 'win32', spawnProcess: f.spawnProcess });
  c.setTarget({ id: 'window:4242:0', name: 'Slides' });
  await Promise.all([c.send({ type: 'key', key: 'ArrowRight' }), c.send({ type: 'key', key: 'ArrowLeft' }), c.send({ type: 'key', key: 'PageDown' })]);
  assert.deepStrictEqual(f.sent.filter(x => x[0] === 'key').map(x => Number(x[1])), [0x27, 0x25, 0x22]);
  c.close();
});

// No Windows do CI: a ajudante de verdade (PowerShell + funções do Windows) compila, responde e mede uma janela.
test('ajudante real do Windows compila e responde', { skip: process.platform !== 'win32' && 'só no Windows', timeout: 60000 }, async () => {
  const c = createScreenControl({ timeoutMs: 45000 });
  try {
    const r = await c.probe();
    assert.strictEqual(r.ping, 'ok');
    assert.match(r.fg, /^\d+$/);
    if (r.rect) assert.match(r.rect, /^-?\d+ -?\d+ -?\d+ -?\d+$/, 'limites da janela: ' + r.rect);
  } finally { c.close(); }
});

test('serviço local: /api/aula/controle pede a chave da mesa e entrega o comando ao controle', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');
  const port = 3471, base = 'http://localhost:' + port, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-controle-'));
  const bridge = createBridge({ port, ffmpeg: null, audit: createAudit({ write: false }), dataDir, camPort: null });
  await new Promise(r => { bridge.server.once('listening', r); bridge.listen(); });
  try {
    const { token } = await (await fetch(base + '/api/session')).json();
    assert.strictEqual((await fetch(base + '/api/aula/controle')).status, 403, 'sem a chave: recusado');
    assert.strictEqual((await fetch(base + '/api/aula/controle', { method: 'POST', body: '{}' })).status, 403);
    const h = { 'X-Andromeda-Token': token, 'Content-Type': 'application/json' };
    assert.deepStrictEqual(await (await fetch(base + '/api/aula/controle', { headers: h })).json(), { available: false, target: null }, 'sem o programa instalado: indisponível');
    const off = await (await fetch(base + '/api/aula/controle', { method: 'POST', headers: h, body: JSON.stringify({ type: 'key', key: 'PageDown' }) })).json();
    assert.strictEqual(off.ok, false); assert.match(off.reason, /Windows/);
    const got = [];
    bridge.setScreenControl({ status: () => ({ available: true, target: { name: 'Aula', kind: 'janela' } }), send: async m => { got.push(m); return { ok: true }; } });
    assert.deepStrictEqual(await (await fetch(base + '/api/aula/controle', { headers: h })).json(), { available: true, target: { name: 'Aula', kind: 'janela' } });
    assert.deepStrictEqual(await (await fetch(base + '/api/aula/controle', { method: 'POST', headers: h, body: JSON.stringify({ type: 'click', u: .5, v: .25 }) })).json(), { ok: true });
    assert.deepStrictEqual(got, [{ type: 'click', u: .5, v: .25 }]);
  } finally { bridge.shutdown(); await new Promise(r => bridge.server.close(r)); fs.rmSync(dataDir, { recursive: true, force: true }); }
});
