const { test } = require('node:test'), assert = require('node:assert/strict'), https = require('node:https'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { once } = require('node:events');
const { WebSocket } = require('ws');
const { createCameraHub } = require('../camera-hub.cjs'), { startLan, certificateFor } = require('../lan.cjs'), { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');

const get = (url, pathname) => new Promise((resolve, reject) => {
  https.get(url + pathname, { rejectUnauthorized: false, agent: false }, res => { const cert = res.socket.getPeerCertificate(); let body = ''; res.on('data', d => body += d); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body, cert })); }).on('error', reject);
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-lan-'));
const clean = dir => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Windows pode segurar arquivos */ } };

test('local network mode: HTTPS on the computer IP serves the camera page and signaling without internet', async () => {
  const dir = tmp(), hub = createCameraHub({ sessionToken: 't' });
  let lan, cam;
  try {
    lan = await startLan({ hub, dataDir: dir, address: '127.0.0.1', port: 0 });
    assert.equal(lan.origin, 'https://127.0.0.1:' + lan.port);
    const page = await get(lan.origin, '/cam/');
    assert.equal(page.status, 200); assert.match(page.body, /relay\.js/); assert.match(page.headers['content-security-policy'], /connect-src 'self'/);
    assert.match(page.cert.subjectaltname, /IP Address:127\.0\.0\.1/);
    assert.equal((await get(lan.origin, '/cam/config.js')).body.trim(), 'window.ANDROMEDA_GATEWAY = location.origin;');
    assert.equal((await get(lan.origin, '/health')).body, '{"ok":true}');

    const inv = hub.invite(0, 'CAM 1');
    assert.equal(inv.url, lan.origin + '/cam/#' + inv.key, 'the invite carries the computer IP');
    cam = new WebSocket(lan.origin.replace('https', 'wss') + '/signal', { origin: lan.origin, rejectUnauthorized: false });
    await once(cam, 'open');
    const ready = new Promise(r => cam.on('message', raw => { const m = JSON.parse(raw); if (m.type === 'ready') r(m); }));
    cam.send(JSON.stringify({ type: 'join', key: inv.key }));
    assert.equal((await ready).name, 'CAM 1');
  } finally { cam?.terminate(); await lan?.close(); hub.close(); clean(dir); }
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
    const inv = await (await post('/api/cam/invite', { slot: 0, name: 'CAM 1', profile: { width: 1280, height: 720, fps: 30, bitrate: 3 } })).json();
    // Sem IP público (roteador sem portas abertas) e sem servidor da empresa: o convite é a conexão direta pelo Wi-Fi da mesa.
    // Nunca um ponto de encontro público de terceiros.
    assert.match(inv.url, /^http:\/\/[0-9.]+:\d+\/cam\/#[a-f0-9]{48}$/, 'convite pela página de entrada (http), que vai para o HTTPS'); assert.equal(inv.route, 'rede-local');
    assert.equal(first.relayBrokers.length, 0, 'nenhum servidor público de terceiros');
    assert.equal((await post('/api/cam/mode', { mode: 'lan', address: '127.0.0.1' }, 'wrong')).status, 403);
    const lanState = await (await post('/api/cam/mode', { mode: 'lan', address: '127.0.0.1' })).json();
    assert.equal(lanState.mode, 'lan'); assert.match(lanState.lan.origin, /^https:\/\/127\.0\.0\.1:\d+$/);
    const lanInvite = await (await post('/api/cam/invite', { slot: 1, name: 'CAM 2', profile: { width: 1280, height: 720, fps: 30, bitrate: 3 } })).json();
    assert.equal(lanInvite.url.startsWith(lanState.lan.entry + '/cam/#'), true, 'convite pela página de entrada'); assert.equal(lanState.lan.entry, lanState.lan.origin.replace('https:', 'http:'));
    assert.equal((await get(lanState.lan.origin, '/cam/')).status, 200);

    bridge.shutdown(); await new Promise(r => setTimeout(r, 300));
    bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: [], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
    bridge.listen(); await once(bridge.server, 'listening');
    const restored = await bridge.ready();
    assert.equal(restored.mode, 'lan', 'the mode survives a restart'); assert.match(restored.lan.origin, /^https:\/\/127\.0\.0\.1:/);
    const back = await (await post('/api/cam/mode', { mode: 'internet' }, (await (await fetch(base + '/api/session')).json()).token)).json();
    assert.equal(back.mode, 'internet'); assert.equal(back.lan.fingerprint.length > 0, true, 'internet: conexão direta Andrômeda ligada');
  } finally { bridge.shutdown(); clean(dir); }
});

test('conexão direta Andrômeda: com o IP público da mesa, o convite vai direto nela (câmera, PONTO e mesa remota), sem terceiros', async () => {
  const dir = tmp(), port = 3188;
  const bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: [], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
  bridge.listen(); await once(bridge.server, 'listening');
  bridge.turn.publicAddress = () => '203.0.113.7'; // o roteador abriu as portas: IP público conhecido
  const base = 'http://localhost:' + port; let cam, ponto, mqtt;
  try {
    const state = await bridge.ready();
    assert.match(state.direct.public, /^https:\/\/203\.0\.113\.7:\d+$/); assert.equal(state.company, null);
    const { token } = await (await fetch(base + '/api/session')).json();
    const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': token }, body: JSON.stringify(body) });
    const inv = await (await post('/api/cam/invite', { slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 5 } })).json();
    assert.equal(inv.route, 'direta'); assert.match(inv.url, /^http:\/\/203\.0\.113\.7:\d+\/cam\/#[a-f0-9]{48}$/);
    assert.match(inv.lanUrl, /^http:\/\/[0-9.]+:\d+\/cam\/#[a-f0-9]{48}$/, 'link para o Wi-Fi da mesa junto');
    // O certificado da mesa cobre o IP público e os da rede local; a página e a sinalização respondem no mesmo endereço.
    const lanOrigin = new URL(inv.lanUrl).origin.replace('http:', 'https:'), page = await get(lanOrigin, '/cam/');
    assert.equal(page.status, 200); assert.match(page.cert.subjectaltname, /IP Address:203\.0\.113\.7/);
    cam = new WebSocket(lanOrigin.replace('https', 'wss') + '/signal', { origin: lanOrigin, rejectUnauthorized: false });
    await once(cam, 'open');
    const ready = new Promise(r => cam.on('message', raw => { const m = JSON.parse(raw); if (m.type === 'ready') r(m); }));
    cam.send(JSON.stringify({ type: 'join', key: inv.url.split('#')[1] }));
    const r = await ready; assert.equal(r.name, 'CAM 1');
    assert(!JSON.stringify(r.iceServers).replace(/stun:[^"',\]]+/g, '').match(/cloudflare|google|twilio|metered/i), 'só retransmissão Andrômeda (STUN público só descobre endereço)');
    // PONTO pela mesma conexão direta.
    const pinv = await (await post('/api/ponto/invite', { slot: 1, name: 'Repórter' })).json();
    assert.equal(pinv.route, 'direta'); assert.match(pinv.url, /^http:\/\/203\.0\.113\.7:\d+\/cam\/ponto\.html#r=[a-f0-9]{48}$/);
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
  } finally { cam?.terminate(); ponto?.terminate(); mqtt?.terminate(); bridge.shutdown(); clean(dir); }
});

test('servidor da Rede Andrômeda da empresa: sem IP público na mesa, o convite usa o ponto de encontro da empresa', async () => {
  const dir = tmp(), port = 3189;
  const bridge = createBridge({ port, ffmpeg: null, dataDir: dir, lanPort: 0, relayBrokers: ['wss://rede.empresa.test/mqtt'], camPage: 'https://cam.example.test/', audit: createAudit({ write: false }) });
  bridge.listen(); await once(bridge.server, 'listening'); bridge.turn.publicAddress = () => '';
  try {
    await bridge.ready();
    const base = 'http://localhost:' + port, { token } = await (await fetch(base + '/api/session')).json();
    const inv = await (await fetch(base + '/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1280, height: 720, fps: 30, bitrate: 3 } }) })).json();
    assert.equal(inv.route, 'empresa'); assert.match(inv.url, /^https:\/\/cam\.example\.test\/#r=[a-f0-9]{48}&p=wss%3A%2F%2Frede\.empresa\.test%2Fmqtt$/);
  } finally { bridge.shutdown(); clean(dir); }
});
