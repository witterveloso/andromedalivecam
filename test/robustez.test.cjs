'use strict';
// Auditoria 1.0: nada que chegue de fora (rede, disco, câmera, rádio) pode fechar o serviço no meio da live.
// Cada teste abaixo derrubava o processo antes da correção.
const test = require('node:test'), assert = require('node:assert/strict'), net = require('node:net'), http = require('node:http'), dgram = require('node:dgram'), crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events'), { WebSocket } = require('ws');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-robustez-')), wait = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = 'token-de-teste-'.padEnd(40, 'x');

// Pedido cru (o navegador e o fetch não deixam mandar endereço malformado).
const raw = (port, text) => new Promise(resolve => { const s = net.connect(port, '127.0.0.1', () => s.write(text)); let out = ''; s.on('data', d => { out += d; }); s.on('error', () => {}); s.on('close', () => resolve(out)); setTimeout(() => s.destroy(), 1500); });
const abort = (port, text, delay) => new Promise(resolve => { const s = net.connect(port, '127.0.0.1', () => { s.write(text); setTimeout(() => s.resetAndDestroy(), delay); }); s.on('error', () => {}); s.on('close', resolve); });
const freePort = () => new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function desk(t) {
  const dir = tmp(), port = await freePort(), brokers = ['ws://127.0.0.1:9/mqtt']; // ponto de encontro que não existe: nada sai para a internet
  const bridge = require('../server.cjs').createBridge({ port, dataDir: dir, lanPort: await freePort(), relayBrokers: brokers, publicBrokers: brokers });
  await new Promise(r => { bridge.server.once('listening', r); bridge.listen(); });
  t.after(async () => { bridge.shutdown(); await wait(100); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const session = await (await fetch('http://localhost:' + port + '/api/session')).json();
  return { bridge, port, dir, session };
}

test('mesa: endereço malformado recebe 400 e o serviço continua', async t => {
  const { port } = await desk(t);
  assert.match(await raw(port, 'GET // HTTP/1.1\r\nHost: localhost:' + port + '\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400/);
  assert.equal((await fetch('http://localhost:' + port + '/')).status, 200);
});

test('mesa: comando "null" no canal de envio é recusado sem fechar o serviço', async t => {
  const { port, session } = await desk(t);
  const ws = new WebSocket('ws://localhost:' + port + '/publish', 'andromeda.' + session.token, { origin: 'http://localhost:' + port });
  const reply = new Promise(r => ws.on('message', d => r(JSON.parse(d)))); ws.on('error', () => {});
  await new Promise(r => ws.on('open', r)); ws.send('null');
  assert.match(JSON.stringify(await reply), /Comando inválido/); ws.terminate();
});

test('mesa: nome com acento cortado entre dois pacotes chega inteiro', async t => {
  const { port, dir, session } = await desk(t), body = Buffer.from(JSON.stringify({ slot: 0, name: 'Câmera do João' })), cut = body.indexOf(Buffer.from('ã')) + 1;
  await new Promise(resolve => {
    const req = http.request({ host: 'localhost', port, path: '/api/cam/invite', method: 'POST', headers: { 'x-andromeda-token': session.token, 'content-length': body.length } }, res => { res.resume(); res.on('end', resolve); });
    req.write(body.subarray(0, cut)); setTimeout(() => req.end(body.subarray(cut)), 80);
  });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'convites-cameras.json'), 'utf8'))[0].name, 'Câmera do João');
});

test('mesa: arquivo que o disco ou o antivírus não entrega dá erro só naquele pedido', async t => {
  const { port } = await desk(t), real = fs.createReadStream;
  fs.createReadStream = (file, ...rest) => real(String(file).endsWith('stage.js') ? file + '.bloqueado' : file, ...rest);
  t.after(() => { fs.createReadStream = real; });
  assert.equal((await fetch('http://localhost:' + port + '/stage.js')).status, 500);
  assert.equal((await fetch('http://localhost:' + port + '/marks.js')).status, 200);
});

test('distribuidor: endereço malformado, conexão derrubada no pedido e comando "null" não derrubam as lives', async t => {
  const d = require('../distribuidor.cjs').createDistribuidor({ token: TOKEN, log() {} }), port = await d.listen(0, '127.0.0.1'); t.after(() => d.close());
  const up = url => 'GET ' + url + ' HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n';
  assert.match(await raw(port, up('//')), /^HTTP\/1\.1 401/);
  for (let i = 0; i < 40; i++) await abort(port, up('/outro'), i % 3);
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/distribuir', { headers: { Authorization: 'Bearer ' + TOKEN } }); await new Promise(r => ws.on('open', r));
  const hello = new Promise(r => ws.on('message', m => r(JSON.parse(m)))); ws.send('null'); ws.send(JSON.stringify({ type: 'hello', session: 'a'.repeat(32) }));
  assert.equal((await hello).type, 'hello'); ws.terminate();
});

test('retransmissão: porta 0 é recusada e quem desiste no meio da ligação TCP não fecha o serviço', async t => {
  const turn = require('../andromeda-turn.cjs'), I = turn._internal, secret = 's'.repeat(32), port = await freePort();
  const server = await turn.createTurnServer({ secret, port, bind: '127.0.0.1', relayAddress: '127.0.0.1' }).listen(); t.after(() => server.close());
  await Promise.all(Array.from({ length: 200 }, () => new Promise(r => { const c = net.connect(port, '127.0.0.1', () => c.resetAndDestroy()); c.on('error', () => {}); c.on('close', r); })));
  const sock = dgram.createSocket('udp4'); await new Promise(r => sock.bind(0, '127.0.0.1', r)); t.after(() => sock.close());
  const ask = b => new Promise(r => { sock.once('message', m => r(I.parse(m))); sock.send(b, port, '127.0.0.1'); }), tid = () => crypto.randomBytes(12), udp = [0x19, Buffer.from([17, 0, 0, 0])];
  const nonce = (await ask(I.build(3, 0, tid(), [udp]))).get(0x15).value, c = turn.credentials(secret), key = crypto.createHash('md5').update(c.username + ':andromeda:' + c.credential).digest();
  const auth = [[0x06, Buffer.from(c.username)], [0x14, Buffer.from('andromeda')], [0x15, nonce]];
  assert.equal((await ask(I.build(3, 0, tid(), [udp, ...auth], key))).cls, 0x100, 'alocação');
  const bind = p => { const id = tid(); return ask(I.build(9, 0, id, [[0x0c, Buffer.from([0x40, 0, 0, 0])], [0x12, I.encodeXorAddress({ address: '127.0.0.1', port: p }, id)], ...auth], key)); };
  assert.equal((await bind(0)).cls, 0x110, 'porta 0 recusada');
  // Envio avulso (SEND) para a porta 0, com a permissão do endereço já dada.
  const pid = tid(); assert.equal((await ask(I.build(8, 0, pid, [[0x12, I.encodeXorAddress({ address: '127.0.0.1', port: 9 }, pid)], ...auth], key))).cls, 0x100);
  const sid = tid(); sock.send(I.build(6, 0x10, sid, [[0x12, I.encodeXorAddress({ address: '127.0.0.1', port: 0 }, sid)], [0x13, Buffer.from('x')]]), port, '127.0.0.1');
  assert.equal((await bind(9)).cls, 0x100, 'o serviço continua atendendo');
});

test('ponto: mensagem "null" do celular é ignorada', () => {
  const hub = require('../ponto-hub.cjs').createPontoHub({ sessionToken: 'x', inviteURL: k => 'https://x/#' + k }), ws = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0, send() {}, close() {} });
  hub.join(ws, hub.invite(0, 'Apresentador').url.split('#')[1]); ws.emit('message', 'null'); assert.equal(hub.state().pontos.length, 1); hub.close(); ws.emit('close');
});

test('trilha: redirecionamento malformado vira erro e o IPv4 em hexadecimal continua bloqueado', async t => {
  const { createAudioProxy, isPrivateAddress } = require('../trilha-proxy.cjs');
  const radio = http.createServer((_q, r) => r.writeHead(302, { Location: 'http://' }).end()); await new Promise(r => radio.listen(0, '127.0.0.1', r)); t.after(() => radio.close());
  const status = await new Promise(resolve => createAudioProxy({ allowPrivate: true }).stream({ headers: {} }, { headersSent: false, writeHead: resolve, end() {}, destroy() {}, on() {} }, 'http://127.0.0.1:' + radio.address().port + '/a.mp3'));
  assert.equal(status, 400);
  for (const ip of ['::ffff:7f00:1', '::ffff:c0a8:0a01', '::ffff:127.0.0.1']) assert.equal(isPrivateAddress(ip), true, ip);
  assert.equal(isPrivateAddress('::ffff:808:808'), false);
});

test('controle da tela: a ajudante que fecha no meio de um comando vira recusa, não queda', async () => {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { write() { setImmediate(() => { child.stdin.emit('error', Object.assign(Error('write EPIPE'), { code: 'EPIPE' })); child.emit('exit', 1); }); }, end() {} }), kill() {} });
  const sc = require('../controle-tela.cjs').createScreenControl({ platform: 'win32', spawnProcess: () => child }); sc.setTarget({ id: 'window:12:0', name: 'Aula' }); child.stdout.emit('data', 'pronto\n');
  await assert.rejects(sc.send({ type: 'key', key: 'ArrowRight' }), /fechou/);
});

test('roteador: a porta aberta por 1 hora é renovada durante a live; IP público novo chama as câmeras', async t => {
  const dir = tmp(), events = []; let calls = 0, ip = '203.0.113.9', open = true;
  const turn = require('../turn.cjs').createTurn({ dataDir: dir, port: await freePort(), lan: () => '192.168.1.10', watchMs: 10, renewMs: 60, ipv6: () => '', network: null, closePorts: async () => {}, onEvent: (...e) => events.push(e),
    openPorts: async () => { calls++; return open ? { ok: true, reachable: true, externalIP: ip, mapped: [] } : { ok: false, reachable: false, error: 'sem resposta', mapped: [] }; } });
  t.after(() => { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const until = async f => { for (let i = 0; i < 300 && !f(); i++) await wait(10); assert.ok(f()); };
  await turn.start(); await until(() => calls >= 3); assert.equal(events.filter(e => e[1] === 'rede-pronta').length, 0, 'renovar com o mesmo IP não mexe nas câmeras');
  ip = '203.0.113.10'; await until(() => turn.publicAddress() === ip); assert.ok(events.some(e => e[1] === 'rede-pronta' && e[2].includes(ip)));
  open = false; const at = calls; await until(() => calls > at + 1); assert.equal(turn.publicAddress(), ip, 'uma falha passageira não fecha o caminho');
});

test('guarda: erro inesperado é registrado (sem repetir a cada quadro) e não fecha o serviço', () => {
  const target = new EventEmitter(), seen = []; let t = 0; const off = require('../guarda.cjs').installGuard({ target, now: () => t, report: (...a) => seen.push(a) }), e = Error('quebrou');
  for (let i = 0; i < 50; i++) target.emit('uncaughtException', e);
  assert.equal(seen.length, 1); t = 10001; target.emit('uncaughtException', e); assert.equal(seen[1][2].vezes, 50);
  target.emit('unhandledRejection', 'texto solto'); assert.equal(seen[2][0], 'promessa-sem-tratamento'); off(); assert.equal(target.listenerCount('uncaughtException'), 0);
});

// Arquivos da conexão travada, corrigidos com autorização do dono (1.0).
test('ponto de encontro: pacote malformado encerra só aquela ligação', async t => {
  const broker = require('../andromeda-rede.cjs').createBroker({}), server = http.createServer(); server.on('upgrade', broker.upgrade); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { broker.close(); server.close(); });
  const join = async () => { const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/mqtt', 'mqtt'); ws.on('error', () => {}); await new Promise(r => ws.on('open', r)); const ack = new Promise(r => ws.once('message', r)); ws.send(Buffer.from([0x10, 0])); await ack; return ws; };
  const good = await join();
  for (const bad of [[0x30, 0], [0x82, 0], [0xa2, 0], [0x82, 3, 0, 1, 0]]) { const ws = await join(), closed = new Promise(r => ws.on('close', r)); ws.send(Buffer.from(bad)); await closed; }
  const pong = new Promise(r => good.once('message', r)); good.send(Buffer.from([0xc0, 0])); assert.equal((await pong)[0], 0xd0, 'quem já estava ligado continua atendido');
});

test('câmeras: mensagem "null" de uma câmera convidada é ignorada', async t => {
  const { bridge, port, session } = await desk(t);
  const inv = await (await fetch('http://localhost:' + port + '/api/cam/invite', { method: 'POST', headers: { 'x-andromeda-token': session.token }, body: JSON.stringify({ slot: 0, name: 'Teste' }) })).json();
  const ws = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0, sent: [], send(m) { this.sent.push(m); }, close() {}, terminate() {} });
  bridge.cameraHub.join(ws, inv.key); assert(ws.sent.length > 0, 'câmera entrou');
  for (const m of ['null', '1', '"x"']) ws.emit('message', m); ws.emit('close');
});
