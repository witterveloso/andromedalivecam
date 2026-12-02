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

test('mesa com a chave: convite pelo Servidor Andrômeda quando não há direto confirmado (qualquer rede), retransmissão dele na lista, troca e remoção com o programa aberto', async () => {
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
    // Ordem (0.41): direto confirmado primeiro; senão, pelo servidor. A confirmação do direto chega a qualquer momento
    // (o roteador responde depois), então o teste compara com o estado de antes e de depois do convite.
    const d0 = (await (await fetch(base + '/api/cam/status')).json()).direct || {};
    const inv = await (await fetch(base + '/api/cam/invite', { method: 'POST', headers: H, body: JSON.stringify({ slot: 0, name: 'CAM 1' }) })).json();
    const d1 = (await (await fetch(base + '/api/cam/status')).json()).direct || {};
    if (inv.url.startsWith('https://cam.exemplo.com.br/')) { assert.match(inv.url, /^https:\/\/cam\.exemplo\.com\.br\/cam\/#r=[0-9a-f]{48}&p=wss%3A%2F%2Fcam\.exemplo\.com\.br%2Fmqtt$/); assert(!(d0.confirmed && d0.public), 'servidor só quando o direto não estava pronto'); }
    else assert(d1.confirmed && d1.public && inv.url.startsWith(d1.public + '/cam/'), 'direto confirmado vem primeiro: ' + inv.url);
    const ice = (await (await fetch(base + '/api/ice', { headers: H })).json()).iceServers.flatMap(x => x.urls);
    assert(ice.includes('turn:cam.exemplo.com.br:3478?transport=udp') && ice.includes('stun:cam.exemplo.com.br:3478'), 'retransmissão do servidor: ' + ice.join(' '));
    const st = await (await fetch(base + '/api/cam/status')).json(); assert.equal(st.rede.configured, true);
    const off = await (await fetch(base + '/api/rede', { method: 'POST', headers: H, body: JSON.stringify({ key: '' }) })).json();
    assert.equal(off.configured, false); assert(!fs.existsSync(path.join(dir, 'rede-andromeda.json')));
    const ice2 = (await (await fetch(base + '/api/ice', { headers: H })).json()).iceServers.flatMap(x => x.urls);
    assert(!ice2.some(u => /exemplo/.test(u)), 'retransmissão do servidor saiu');
  } finally { bridge.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Servidor Andrômeda padrão (como o vMix Call): mesa sem chave nem segredo pede credenciais temporárias e convida pelo servidor; fora do ar, segue direto', async () => {
  const rede = await startRede({ port: 0, bind: '127.0.0.1', turnSecret: SECRET, turnPort: 0, publicIp: '127.0.0.1', onEvent: () => {} });
  const url = 'http://127.0.0.1:' + rede.server.address().port, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rede-padrao-')), port = 3332;
  const prev = process.env.ANDROMEDA_REDE_URL; process.env.ANDROMEDA_REDE_URL = url;
  const bridge = createBridge({ dataDir: dir, port, relayBrokers: [], audit: createAudit({ write: false }) }); bridge.listen(); await once(bridge.server, 'listening');
  const base = 'http://localhost:' + port, origin = { origin: base };
  try {
    const cred = await (await fetch(url + '/credenciais', { method: 'POST' })).json();
    assert(cred.iceServers.some(x => x.username && x.credential), 'o servidor entrega credencial temporária');
    let st; for (let i = 0; i < 40; i++) { st = await (await fetch(base + '/api/rede')).json(); if (st.configured) break; await new Promise(r => setTimeout(r, 100)); }
    assert.equal(st.configured, true, 'ligou sozinha, sem chave'); assert.equal(st.padrao, true); assert.equal(st.source, 'padrao');
    const s = await (await fetch(base + '/api/session')).json(), H = { 'X-Andromeda-Token': s.token, 'Content-Type': 'application/json', ...origin };
    const e0 = (await (await fetch(base + '/api/cam/status')).json()).direct || {};
    const inv = await (await fetch(base + '/api/cam/invite', { method: 'POST', headers: H, body: JSON.stringify({ slot: 0, name: 'CAM 1' }) })).json();
    const d2 = (await (await fetch(base + '/api/cam/status')).json()).direct || {};
    if (inv.url.startsWith(url + '/')) { assert(inv.url.startsWith(url + '/cam/#r='), 'convite pelo servidor padrão: ' + inv.url); assert(!(e0.confirmed && e0.public), 'servidor só quando o direto não estava pronto'); }
    else assert(d2.confirmed && d2.public && inv.url.startsWith(d2.public + '/cam/'), 'direto confirmado vem primeiro, servidor de reserva: ' + inv.url);
    const ice = (await (await fetch(base + '/api/ice', { headers: H })).json()).iceServers;
    assert(ice.some(x => x.username && [].concat(x.urls).some(u => u.startsWith('turn:127.0.0.1:'))), 'retransmissão do servidor com credencial temporária');
    assert(!fs.readdirSync(dir).some(f => fs.readFileSync(path.join(dir, f), 'utf8').includes(SECRET)), 'nenhum segredo do servidor no computador da mesa');
  } finally { bridge.shutdown(); rede.close(); if (prev === undefined) delete process.env.ANDROMEDA_REDE_URL; else process.env.ANDROMEDA_REDE_URL = prev; fs.rmSync(dir, { recursive: true, force: true }); }
  // Servidor fora do ar: a mesa não manda convite para ele.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'rede-fora-')); process.env.ANDROMEDA_REDE_URL = 'http://127.0.0.1:9';
  const b2 = createBridge({ dataDir: dir2, port: 3334, relayBrokers: [], audit: createAudit({ write: false }) }); b2.listen(); await once(b2.server, 'listening');
  try {
    await new Promise(r => setTimeout(r, 400));
    const st = await (await fetch('http://localhost:3334/api/rede')).json(); assert.equal(st.configured, false); assert.equal(st.padrao, true);
    const s = await (await fetch('http://localhost:3334/api/session')).json();
    const inv = await (await fetch('http://localhost:3334/api/cam/invite', { method: 'POST', headers: { 'X-Andromeda-Token': s.token, 'Content-Type': 'application/json', origin: 'http://localhost:3334' }, body: JSON.stringify({ slot: 0, name: 'CAM 1' }) })).json();
    // Fora do ar, o servidor não passa na frente de um caminho direto (Wi-Fi da mesa / roteador aberto). Sem nenhum outro caminho
    // (computador sem rede local, como na máquina do CI), ele fica como último recurso: o convite volta a valer quando o servidor voltar.
    const direct = (await (await fetch('http://localhost:3334/api/cam/status')).json()).direct || {};
    if (direct.lan || direct.public) assert(!String(inv.url || '').startsWith('http://127.0.0.1:9'), 'servidor fora do ar não passa na frente do caminho direto: ' + inv.url);
    else assert(String(inv.url || '').startsWith('http://127.0.0.1:9/cam/'), 'sem caminho direto, último recurso é o servidor: ' + inv.url);
  } finally { b2.shutdown(); if (prev === undefined) delete process.env.ANDROMEDA_REDE_URL; else process.env.ANDROMEDA_REDE_URL = prev; fs.rmSync(dir2, { recursive: true, force: true }); }
});

test('retransmissão do servidor: só para quem está conectado ao ponto de encontro; credenciais com limite por endereço', async () => {
  const { WebSocket } = require('ws');
  const rede = await startRede({ port: 0, bind: '127.0.0.1', turnSecret: SECRET, turnPort: 0, onEvent: () => {} });
  try {
    assert.equal(rede.broker.isOnline('127.0.0.1'), false);
    const ws = new WebSocket('ws://127.0.0.1:' + rede.server.address().port + '/mqtt', 'mqtt'); await once(ws, 'open');
    await new Promise(r => setTimeout(r, 50));
    assert.equal(rede.broker.isOnline('127.0.0.1'), true); assert.equal(rede.broker.isOnline('::ffff:127.0.0.1'), true);
    ws.close(); await once(ws, 'close'); await new Promise(r => setTimeout(r, 50));
    assert.equal(rede.broker.isOnline('127.0.0.1'), false, 'saiu do ponto de encontro: a retransmissão não entrega mais para ele');
    let last = 0; for (let i = 0; i < 62; i++) last = (await fetch('http://127.0.0.1:' + rede.server.address().port + '/credenciais', { method: 'POST' })).status;
    assert.equal(last, 429, 'limite de credenciais por endereço');
  } finally { rede.close(); }
});

test('servidor sem domínio (modo IP): porta 80 só responde o desafio do Let\'s Encrypt; HTTPS sobe quando o certificado chega', async () => {
  const { startIpMode } = require('../andromeda-rede.cjs'), https = require('node:https');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rede-ip-')), acme = path.join(dir, 'acme'), cert = path.join(dir, 'fullchain.pem'), key = path.join(dir, 'privkey.pem');
  fs.mkdirSync(path.join(acme, '.well-known', 'acme-challenge'), { recursive: true }); fs.writeFileSync(path.join(acme, '.well-known', 'acme-challenge', 'tokenABC'), 'tokenABC.prova');
  const get = (url, opt = {}) => new Promise((resolve, reject) => (url.startsWith('https') ? https : require('node:http')).get(url, { rejectUnauthorized: false, ...opt }, r => { const cert = r.socket?.getPeerCertificate?.(); let b = ''; r.on('data', d => b += d); r.on('end', () => resolve({ status: r.statusCode, body: b, headers: r.headers, cert })); }).on('error', reject));
  const lan = require('../lan.cjs'), c1 = await lan.certificateFor(path.join(dir, 'c1'), ['127.0.0.1']);
  const pending = startIpMode({ secret: SECRET, ip: '127.0.0.1', certFile: cert, keyFile: key, acmeDir: acme, httpPort: 34810, httpsPort: 34811, turnPort: 0 });
  await new Promise(r => setTimeout(r, 200));
  const before = await get('http://127.0.0.1:34810/health');
  fs.writeFileSync(key, c1.key); fs.writeFileSync(cert, c1.cert); // o certbot entrega o certificado
  const rede = await pending;
  try {
    assert.match(before.body, /"https":false/, 'antes do certificado só a porta 80 responde');
    assert.equal((await get('http://127.0.0.1:34810/.well-known/acme-challenge/tokenABC')).body, 'tokenABC.prova', 'desafio do Let\'s Encrypt respondido');
    const trav = await get('http://127.0.0.1:34810/.well-known/acme-challenge/..%2f..%2fprivkey.pem');
    assert.notEqual(trav.status, 200); assert(!/PRIVATE KEY/.test(trav.body), 'nenhum arquivo fora do desafio é entregue');
    assert.equal((await get('http://127.0.0.1:34810/cam/')).status, 301, 'o resto vai para o HTTPS');
    const page = await get('https://127.0.0.1:34811/cam/'); assert.equal(page.status, 200, 'HTTPS no ar com o certificado do IP');
    assert.match(page.cert.subject?.CN || '', /Andromeda/, 'é o certificado posto no arquivo');
  } finally { rede.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
