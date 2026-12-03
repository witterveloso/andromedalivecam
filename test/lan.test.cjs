const { test } = require('node:test'), assert = require('node:assert/strict'), https = require('node:https'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { once } = require('node:events');
const { WebSocket } = require('ws');
const { createCameraHub } = require('../camera-hub.cjs'), { startLan, certificateFor } = require('../lan.cjs'), { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');

const get = (url, pathname) => new Promise((resolve, reject) => {
  https.get(url + pathname, { rejectUnauthorized: false, agent: false }, res => { const cert = res.socket.getPeerCertificate(); let body = ''; res.on('data', d => body += d); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body, cert })); }).on('error', reject);
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-lan-'));
const clean = dir => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Windows pode segurar arquivos */ } };

test('rede local: HTTPS no IP do computador entrega os arquivos do PONTO e da mesa remota; o app da câmera foi removido (0.42.0)', async () => {
  const dir = tmp(), hub = createCameraHub({ sessionToken: 't' });
  let lan;
  try {
    lan = await startLan({ hub, dataDir: dir, address: '127.0.0.1', port: 0 });
    assert.equal(lan.origin, 'https://127.0.0.1:' + lan.port);
    assert.equal((await get(lan.origin, '/cam/')).status, 404, 'app da câmera removido');
    assert.equal((await get(lan.origin, '/cam/cam.js')).status, 404);
    const cfg = await get(lan.origin, '/cam/config.js'); assert.equal(cfg.body.trim(), 'window.ANDROMEDA_GATEWAY = location.origin;');
    assert.match(cfg.cert.subjectaltname, /IP Address:127\.0\.0\.1/);
    assert.equal((await get(lan.origin, '/cam/relay.js')).status, 200);
    assert.equal((await get(lan.origin, '/health')).body, '{"ok":true}');
  } finally { await lan?.close(); hub.close(); clean(dir); }
});

test('the certificate is kept while the IPs stay the same and renewed when the network changes', async () => {
  const dir = tmp();
  try {
    const a = await certificateFor(dir, ['10.1.2.3']), b = await certificateFor(dir, ['10.1.2.3']);
    assert.equal(a.fingerprint, b.fingerprint, 'phones accept the warning only once per network');
    const c = await certificateFor(dir, ['10.1.2.3', '192.168.50.7']);
    assert.notEqual(c.fingerprint, a.fingerprint);
    assert.match(new crypto.X509Certificate(c.cert).subjectAltName, /IP Address:192\.168\.50\.7/);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'certificado-rede-local.json')).mode & 0o777, 0o600);
  } finally { clean(dir); }
});

test('desk switches between internet and local network; internet invites need no address and the choice is remembered', async () => {
  const dir = tmp(), port = 3187;
  let bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: [], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
  bridge.listen(); await once(bridge.server, 'listening');
  bridge.turn.publicAddress = () => ''; // roteador sem portas abertas (o ambiente de teste pode ter IP público)
  await bridge.ready();
  const base = 'http://localhost:' + port;
  try {
    const { token } = await (await fetch(base + '/api/session')).json();
    const post = (url, body, auth = token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': auth }, body: JSON.stringify(body) });
    const first = await (await fetch(base + '/api/cam/status')).json();
    assert.equal(first.mode, 'internet'); assert.equal(first.page, 'https://cam.example.test/'); assert(Array.isArray(first.lanAddresses));
    assert.equal((await post('/api/cam/invite', { slot: 0, name: 'CAM 1' })).status, 410, 'recepção de câmeras de celular removida (0.42.0)');
    const inv = await (await post('/api/ponto/invite', { slot: 0, name: 'Repórter' })).json();
    // Sem IP público (roteador sem portas abertas) e sem servidor da empresa: o convite do PONTO é a conexão direta pelo Wi-Fi da mesa.
    // Nunca um ponto de encontro público de terceiros.
    assert.match(inv.url, /^https:\/\/[0-9.]+:\d+\/cam\/ponto\.html#r=[a-f0-9]{48}$/); assert.equal(inv.route, 'rede-local');
    assert.equal(first.relayBrokers.length, 0, 'nenhum servidor público de terceiros');
    assert.equal((await post('/api/cam/mode', { mode: 'lan', address: '127.0.0.1' }, 'wrong')).status, 403);
    const lanState = await (await post('/api/cam/mode', { mode: 'lan', address: '127.0.0.1' })).json();
    assert.equal(lanState.mode, 'lan'); assert.match(lanState.lan.origin, /^https:\/\/127\.0\.0\.1:\d+$/);
    const lanInvite = await (await post('/api/ponto/invite', { slot: 1, name: 'Apresentador' })).json();
    assert.equal(lanInvite.url.startsWith(lanState.lan.origin + '/cam/ponto.html#r='), true, lanInvite.url);
    assert.equal((await get(lanState.lan.origin, '/cam/ponto.html')).status, 200);

    bridge.shutdown(); await new Promise(r => setTimeout(r, 300));
    bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: [], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
    bridge.listen(); await once(bridge.server, 'listening');
    const restored = await bridge.ready();
    assert.equal(restored.mode, 'lan', 'the mode survives a restart'); assert.match(restored.lan.origin, /^https:\/\/127\.0\.0\.1:/);
    const back = await (await post('/api/cam/mode', { mode: 'internet' }, (await (await fetch(base + '/api/session')).json()).token)).json();
    assert.equal(back.mode, 'internet'); assert.equal(back.lan.fingerprint.length > 0, true, 'internet: conexão direta Andrômeda ligada');
  } finally { bridge.shutdown(); clean(dir); }
});

test('conexão direta Andrômeda: com o IP público da mesa, o convite do PONTO vai direto nela (PONTO e mesa remota), sem terceiros', async () => {
  const dir = tmp(), port = 3188;
  const bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: [], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
  bridge.listen(); await once(bridge.server, 'listening');
  bridge.turn.publicAddress = () => '203.0.113.7'; // o roteador abriu as portas: IP público conhecido
  const base = 'http://localhost:' + port; let ponto, mqtt;
  try {
    const state = await bridge.ready();
    assert.match(state.direct.public, /^https:\/\/203\.0\.113\.7:\d+$/); assert.equal(state.company, null);
    const { token } = await (await fetch(base + '/api/session')).json();
    const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': token }, body: JSON.stringify(body) });
    // O certificado da mesa cobre o IP público e os da rede local.
    const lanOrigin = state.direct.lan; assert.match(lanOrigin, /^https:\/\/[0-9.]+:\d+$/);
    const cfg = await get(lanOrigin, '/cam/config.js'); assert.equal(cfg.status, 200); assert.match(cfg.cert.subjectaltname, /IP Address:203\.0\.113\.7/);
    // PONTO pela mesma conexão direta.
    const pinv = await (await post('/api/ponto/invite', { slot: 1, name: 'Repórter' })).json();
    assert.equal(pinv.route, 'direta'); assert.match(pinv.url, /^https:\/\/203\.0\.113\.7:\d+\/cam\/ponto\.html#r=[a-f0-9]{48}$/);
    const pkey = pinv.url.split('#r=')[1];
    assert.equal((await get(lanOrigin, '/cam/ponto.html')).status, 200); assert.equal((await get(lanOrigin, '/cam/ponto.js')).status, 200);
    ponto = new WebSocket(lanOrigin.replace('https', 'wss') + '/ponto-signal', { origin: lanOrigin, rejectUnauthorized: false });
    await once(ponto, 'open');
    const pready = new Promise(res => ponto.on('message', raw => { const m = JSON.parse(raw); if (m.type === 'ready') res(m); }));
    ponto.send(JSON.stringify({ type: 'join', key: pkey }));
    assert.equal((await pready).name, 'Repórter');
    // Mesa remota: página e ponto de encontro Andrômeda dentro da própria mesa.
    assert.equal((await get(lanOrigin, '/cam/remoto.html')).status, 200);
    mqtt = new WebSocket(lanOrigin.replace('https', 'wss') + '/mqtt', 'mqtt', { rejectUnauthorized: false });
    await once(mqtt, 'open');
  } finally { ponto?.terminate(); mqtt?.terminate(); bridge.shutdown(); clean(dir); }
});

test('servidor da Rede Andrômeda da empresa: sem IP público na mesa, o convite do PONTO usa o ponto de encontro da empresa', async () => {
  const dir = tmp(), port = 3189;
  const bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: ['wss://rede.empresa.test/mqtt'], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
  bridge.listen(); await once(bridge.server, 'listening'); bridge.turn.publicAddress = () => '';
  try {
    await bridge.ready();
    const base = 'http://localhost:' + port, { token } = await (await fetch(base + '/api/session')).json();
    const inv = await (await fetch(base + '/api/ponto/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': token }, body: JSON.stringify({ slot: 0, name: 'Repórter' }) })).json();
    assert.equal(inv.route, 'empresa'); assert.match(inv.url, /^https:\/\/cam\.example\.test\/ponto\.html#r=[a-f0-9]{48}&p=wss%3A%2F%2Frede\.empresa\.test%2Fmqtt$/);
  } finally { bridge.shutdown(); clean(dir); }
});
