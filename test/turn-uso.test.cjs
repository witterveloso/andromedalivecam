'use strict';
// Contador de uso do servidor Andrômeda: cada sessão de retransmissão vira uma linha (mesa, tempo, dados) e o relatório soma por mês.
const { test } = require('node:test'), assert = require('node:assert/strict'), dgram = require('node:dgram'), crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { createTurnServer, credentials, _internal: T } = require('../andromeda-turn.cjs');
const { createTurn } = require('../turn.cjs');

const tid = () => crypto.randomBytes(12);
function client() {
  const s = dgram.createSocket('udp4'), waiting = [];
  s.on('message', b => waiting.shift()?.(T.parse(b)));
  return { ready: new Promise(r => s.bind(0, '127.0.0.1', r)), ask: (port, msg) => new Promise(r => { waiting.push(r); s.send(msg, port, '127.0.0.1'); }), send: (port, msg) => s.send(msg, port, '127.0.0.1'), close: () => s.close() };
}

test('contador de uso: a sessão da câmera fica registrada com o nome da mesa, o tempo e os dados retransmitidos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-uso-')), usageFile = path.join(dir, 'uso.jsonl');
  const secret = 'u'.repeat(64), port = 34861;
  const srv = await createTurnServer({ secret, port, relayAddress: '127.0.0.1', relayBind: '127.0.0.1', usageFile }).listen();
  const cam = client(), mesa = dgram.createSocket('udp4');
  try {
    await cam.ready; await new Promise(r => mesa.bind(0, '127.0.0.1', r));
    const transport = [0x0019, Buffer.from([17, 0, 0, 0])];
    const first = await cam.ask(port, T.build(0x003, 0x000, tid(), [transport]));
    const realm = first.get(0x0014).value.toString(), nonce = first.get(0x0015).value.toString();
    const c = credentials(secret, { ttl: 600, id: 'loja-centro' }), key = crypto.createHash('md5').update(c.username + ':' + realm + ':' + c.credential).digest();
    const auth = [[0x0006, Buffer.from(c.username)], [0x0014, Buffer.from(realm)], [0x0015, Buffer.from(nonce)]];
    const alloc = await cam.ask(port, T.build(0x003, 0x000, tid(), [transport, ...auth], key));
    assert.equal(alloc.cls, 0x100, 'alocação aceita');
    const relayed = T.xorAddress(alloc.get(0x0016).value, alloc.tid), peer = { address: '127.0.0.1', port: mesa.address().port };
    let t = tid(); assert.equal((await cam.ask(port, T.build(0x008, 0x000, t, [[0x0012, T.encodeXorAddress(peer, t)], ...auth], key))).cls, 0x100, 'permissão para a mesa');
    const got = new Promise(r => mesa.once('message', r));
    t = tid(); cam.send(port, T.build(0x006, 0x010, t, [[0x0012, T.encodeXorAddress(peer, t)], [0x0013, Buffer.alloc(1000, 7)]]));
    assert.equal((await got).length, 1000, 'a imagem da câmera chega à mesa pela retransmissão');
    const back = new Promise(r => cam.ask(port, Buffer.alloc(0)).then(r)); mesa.send(Buffer.alloc(300, 1), relayed.port, '127.0.0.1');
    await back; // indicação de dados da mesa de volta para a câmera
    const end = await cam.ask(port, T.build(0x004, 0x000, tid(), [[0x000D, Buffer.alloc(4)], ...auth], key));
    assert.equal(end.cls, 0x100, 'câmera encerra a sessão');
    assert.deepEqual(srv.usage()['loja-centro'], { sessoes: 1, segundos: srv.usage()['loja-centro'].segundos, bytes: 1300 });
    // 0.48: caminho reservado e nunca usado (0 bytes) não vira sessão nem linha no arquivo.
    assert.equal((await cam.ask(port, T.build(0x003, 0x000, tid(), [transport, ...auth], key))).cls, 0x100, 'segunda alocação, sem dados');
    assert.equal((await cam.ask(port, T.build(0x004, 0x000, tid(), [[0x000D, Buffer.alloc(4)], ...auth], key))).cls, 0x100, 'encerrada sem uso');
    assert.equal(srv.usage()['loja-centro'].sessoes, 1, 'alocação de 0 bytes não conta');
    // A linha do uso é gravada logo depois do fim da sessão; no Windows do CI isso passou de 100 ms. Espera a linha (até 5 s).
    for (const end = Date.now() + 5000; Date.now() < end && !(fs.existsSync(usageFile) && fs.readFileSync(usageFile, 'utf8').trim()); ) await new Promise(r => setTimeout(r, 50));
    const line = JSON.parse(fs.readFileSync(usageFile, 'utf8').trim());
    assert.equal(line.mesa, 'loja-centro'); assert.equal(line.via, 'udp'); assert.equal(line.bytesEntrada, 1000); assert.equal(line.bytesSaida, 300);
    // Relatório do servidor (cloud/uso.py) lê o mesmo arquivo.
    const tmpCloud = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-uso-rel-'));
    fs.copyFileSync(path.join(__dirname, '..', 'cloud', 'uso.py'), path.join(tmpCloud, 'uso.py')); fs.mkdirSync(path.join(tmpCloud, 'uso'));
    fs.copyFileSync(usageFile, path.join(tmpCloud, 'uso', 'uso.jsonl'));
    let rel = ''; try { rel = execFileSync('python3', [path.join(tmpCloud, 'uso.py')], { encoding: 'utf8' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (rel) assert.match(rel, /loja-centro\s+1\s/, 'relatório soma a sessão da mesa');
    fs.rmSync(tmpCloud, { recursive: true, force: true });
  } finally { cam.close(); mesa.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a mesa se identifica no servidor da empresa pelo ANDROMEDA_MESA_ID do mesa-cloud.env', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-uso-mesa-')), saved = process.env.ANDROMEDA_MESA_ID;
  process.env.ANDROMEDA_MESA_ID = 'Estúdio Centro:2';
  const turn = createTurn({ dataDir: dir, port: 34862, lan: () => '127.0.0.1', openPorts: async () => ({ ok: false, reachable: false, error: 'sem UPnP' }), closePorts: async () => {},
    network: { urls: ['turn:rede.exemplo.com.br:3478?transport=udp'], secret: 'm'.repeat(64) } });
  try {
    await turn.start();
    const net = turn.servers().find(s => s.urls.includes('turn:rede.exemplo.com.br:3478?transport=udp'));
    assert.match(net.username, /^\d+:estdiocentro2$/, 'nome limpo, sem ":" nem acentos');
  } finally { turn.stop(); if (saved === undefined) delete process.env.ANDROMEDA_MESA_ID; else process.env.ANDROMEDA_MESA_ID = saved; fs.rmSync(dir, { recursive: true, force: true }); }
});
