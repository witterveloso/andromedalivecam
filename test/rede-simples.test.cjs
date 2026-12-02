const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { once } = require('node:events');
const chave = require('../rede-chave.cjs'), { startRede } = require('../andromeda-rede.cjs'), { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');

// 0.38 — Rede Andrômeda simples: UMA chave liga a mesa ao Servidor Andrômeda; a câmera chega de qualquer rede sem roteador.
const SECRET = 'f'.repeat(64);

test('chave da Rede Andrômeda: uma linha com o servidor e o segredo; recusa chave quebrada', () => {
  const k = chave.encode({ url: 'https://cam.exemplo.com.br', secret: SECRET });
  assert.match(k, /^AR1\.[A-Za-z0-9_-]+$/);
  const c = chave.decode('  ' + k.slice(0, 20) + '\n' + k.slice(20) + ' '); // colada com quebra de linha e espaços
  assert.equal(c.origin, 'https://cam.exemplo.com.br'); assert.equal(c.broker, 'wss://cam.exemplo.com.br/mqtt'); assert.equal(c.camPage, 'https://cam.exemplo.com.br/cam/');
  assert.deepEqual(c.turnUrls, ['turn:cam.exemplo.com.br:3478?transport=udp', 'turn:cam.exemplo.com.br:3478?transport=tcp']);
  assert.equal(chave.decode(''), null);
  assert.throws(() => chave.decode('xyz'), /começa com AR1/); assert.throws(() => chave.decode('AR1.@@'), /inválida|incompleta/);
  assert.throws(() => chave.decode('AR1.' + Buffer.from(JSON.stringify({ u: 'https://x.com', s: 'curto' })).toString('base64url')), /segredo/);
  assert.throws(() => chave.encode({ url: 'https://x.com', secret: 'curto' }), /curto/);
});

test('Servidor Andrômeda tudo-em-um: entrega a página do Andrômeda Cam (sem GitHub Pages), o ponto de encontro e nada além', async () => {
  const rede = await startRede({ port: 0, bind: '127.0.0.1', onEvent: () => {} });
  try {
    const base = 'http://127.0.0.1:' + rede.server.address().port;
    const home = await fetch(base + '/', { redirect: 'manual' }); assert.equal(home.status, 302); assert.equal(home.headers.get('location'), '/cam/');
    const page = await fetch(base + '/cam/'); assert.equal(page.status, 200); assert.match(await page.text(), /<html/i);
    assert.match(page.headers.get('content-security-policy') || '', /default-src 'self'/);
    const cfg = await (await fetch(base + '/cam/config.js')).text(); assert.match(cfg, /ANDROMEDA_GATEWAY = ""/, 'o app fala com a mesa pelo ponto de encontro deste servidor');
    for (const f of ['cam.js', 'relay.js', 'optics.js', 'cam.css', 'ponto.html', 'remoto.html']) assert.equal((await fetch(base + '/cam/' + f)).status, 200, f);
    for (const f of ['/cam/../package.json', '/cam/%2e%2e/server.cjs', '/package.json', '/cam/validation/x', '/server.cjs']) assert.equal((await fetch(base + f)).status, 404, f);
    assert.equal((await fetch(base + '/health')).status, 200);
  } finally { rede.close(); }
});

test('mesa com a chave: convite sempre pelo Servidor Andrômeda (qualquer rede), retransmissão dele na lista, troca e remoção com o programa aberto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rede-simples-')), port = 3331;
  const bridge = createBridge({ dataDir: dir, port, relayBrokers: [], audit: createAudit({ write: false }) }); bridge.listen(); await once(bridge.server, 'listening');
  const base = 'http://localhost:' + port, origin = { origin: base };
  try {
    const s = await (await fetch(base + '/api/session')).json(), H = { 'X-Andromeda-Token': s.token, 'Content-Type': 'application/json', ...origin };
    assert.equal((await (await fetch(base + '/api/rede')).json()).configured, false);
    assert.equal((await fetch(base + '/api/rede', { method: 'POST', headers: { 'Content-Type': 'application/json', ...origin }, body: '{}' })).status, 403, 'sem token não muda nada');
    const bad = await (await fetch(base + '/api/rede', { method: 'POST', headers: H, body: JSON.stringify({ key: 'AR1.quebrada' }) })).json();
    assert.match(bad.error || '', /Chave/);
    const key = chave.encode({ url: 'https://cam.exemplo.com.br', secret: SECRET });
    const on = await (await fetch(base + '/api/rede', { method: 'POST', headers: H, body: JSON.stringify({ key }) })).json();
    assert.equal(on.configured, true); assert.equal(on.origin, 'https://cam.exemplo.com.br'); assert.equal(on.source, 'operador');
    assert(fs.existsSync(path.join(dir, 'rede-andromeda.json')), 'fica salva: vale nas próximas aberturas');
    const inv = await (await fetch(base + '/api/cam/invite', { method: 'POST', headers: H, body: JSON.stringify({ slot: 0, name: 'CAM 1' }) })).json();
    assert.match(inv.url, /^https:\/\/cam\.exemplo\.com\.br\/cam\/#r=[0-9a-f]{48}&p=wss%3A%2F%2Fcam\.exemplo\.com\.br%2Fmqtt$/, 'convite pelo servidor: ' + inv.url);
    const ice = (await (await fetch(base + '/api/ice', { headers: H })).json()).iceServers.flatMap(x => x.urls);
    assert(ice.includes('turn:cam.exemplo.com.br:3478?transport=udp') && ice.includes('stun:cam.exemplo.com.br:3478'), 'retransmissão do servidor: ' + ice.join(' '));
    const st = await (await fetch(base + '/api/cam/status')).json(); assert.equal(st.rede.configured, true);
    const off = await (await fetch(base + '/api/rede', { method: 'POST', headers: H, body: JSON.stringify({ key: '' }) })).json();
    assert.equal(off.configured, false); assert(!fs.existsSync(path.join(dir, 'rede-andromeda.json')));
    const ice2 = (await (await fetch(base + '/api/ice', { headers: H })).json()).iceServers.flatMap(x => x.urls);
    assert(!ice2.some(u => /exemplo/.test(u)), 'retransmissão do servidor saiu');
  } finally { bridge.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); }
});
