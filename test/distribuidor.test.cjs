'use strict';
// Distribuidor Andrômeda (0.46): segurança do serviço na nuvem e plano B da mesa quando ele não responde.
const { test } = require('node:test'), assert = require('node:assert/strict'), { EventEmitter } = require('node:events'), { Writable, PassThrough } = require('node:stream');
const { WebSocket } = require('ws');
const { createDistribuidor, cleanDestination } = require('../distribuidor.cjs');
const { createDistribution, cloudConfig } = require('../distribuicao.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = 'segredo-de-teste-' + 'a'.repeat(32);

test('o distribuidor só aceita endereços de transmissão (nunca arquivos nem argumentos do FFmpeg)', () => {
  assert.deepEqual(cleanDestination({ id: 'yt', name: 'YouTube', protocol: 'rtmp', aspect: '16:9', target: 'rtmps://a.rtmp.youtube.com:443/live2/abcd-1234' }),
    { id: 'yt', name: 'YouTube', protocol: 'rtmp', aspect: '16:9', target: 'rtmps://a.rtmp.youtube.com:443/live2/abcd-1234', secure: true });
  assert.equal(cleanDestination({ id: 's', protocol: 'srt', target: 'srt://ingest.example.com:9000?streamid=abc' }).protocol, 'srt');
  for (const bad of [
    { id: 'x', protocol: 'derive', target: 'rtmp://a/b/c', args: ['-i', 'x', '/etc/passwd'] },
    { id: 'x', protocol: 'rtmp', target: '/home/node/arquivo.flv' },
    { id: 'x', protocol: 'rtmp', target: 'file:///tmp/x.flv' },
    { id: 'x', protocol: 'rtmp', target: 'rtmp://a.com/live/chave|tee' },
    { id: 'x', protocol: 'rtmp', target: 'rtmp://a.com/live/chave -f flv /tmp/x' },
    { id: 'x', protocol: 'rtmp', target: 'rtmp://a.com/live/chave?a=1 -f flv /tmp/x' },
    { id: 'x', protocol: 'rtmp', target: 'rtmp://a.com/live/chave?a=1#b' },
    { id: 'x', protocol: 'rtmp', target: "rtmp://a.com/live/chave?a='b'" },
    { id: 'x', protocol: 'rtmp', target: 'rtmp://a.com/live/chave?a=[b]' },
    { id: 'x', protocol: 'srt', target: 'srt://a.com:9000/../../x' },
    { id: '', protocol: 'rtmp', target: 'rtmp://a.com/live/k' },
  ]) assert.equal(cleanDestination(bad), null, JSON.stringify(bad));
});

test('0.52: chave com parâmetros (Instagram, Facebook) é aceita pelo distribuidor', () => {
  // Formato real da chave do Instagram ao vivo (valores trocados): a recusa disto derrubou o Instagram na live auditada.
  const ig = 'rtmps://edgetee-upload-gru1-1.xx.fbcdn.net:443/rtmp/17912345678901234?s_bl=1&s_fbp=gru1-1&s_ow=10&s_prp=gru1-1&s_sw=0&s_tids=1&s_vt=ig&a=AbCdEf123_-%2B';
  assert.equal(cleanDestination({ id: 'ig', name: 'Instagram', protocol: 'rtmp', aspect: '9:16', target: ig })?.target, ig);
  assert.equal(cleanDestination({ id: 'fb', protocol: 'rtmp', target: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-123-0-Abc?s_bl=1&a=x' })?.secure, true);
});

test('sem a senha certa o distribuidor recusa a conexão; /health responde', async () => {
  assert.throws(() => createDistribuidor({ token: 'curta' }), /DISTRIBUIDOR_TOKEN/);
  const d = createDistribuidor({ token: TOKEN, log: () => {} }), port = await d.listen(0, '127.0.0.1');
  try {
    const health = await (await fetch('http://127.0.0.1:' + port + '/health')).json();
    assert.equal(health.ok, true);
    for (const auth of [undefined, 'Bearer errada', 'Bearer ' + TOKEN + 'x']) {
      const code = await new Promise(r => { const ws = new WebSocket('ws://127.0.0.1:' + port + '/distribuir', auth ? { headers: { Authorization: auth } } : {}); ws.on('unexpected-response', (_q, res) => r(res.statusCode)); ws.on('open', () => { ws.close(); r('aberta'); }); ws.on('error', () => r('erro')); });
      assert.ok(code === 401 || code === 'erro', 'recusada: ' + auth + ' → ' + code);
    }
    const ok = await new Promise(r => { const ws = new WebSocket('ws://127.0.0.1:' + port + '/distribuir', { headers: { Authorization: 'Bearer ' + TOKEN } }); ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', session: 'f'.repeat(32) }))); ws.on('message', m => { ws.close(); r(JSON.parse(m)); }); ws.on('error', e => r(e.message)); });
    assert.deepEqual(ok, { type: 'hello', session: 'f'.repeat(32), resumed: false, derive: true }, 'o hello diz que este distribuidor cria o 9:16');
  } finally { d.close(); }
});

test('mesa: configuração do distribuidor vem do mesa-cloud.env (wss://, ou ws:// só no próprio computador)', () => {
  assert.equal(cloudConfig({}), null);
  assert.deepEqual(cloudConfig({ ANDROMEDA_DISTRIBUIDOR_URL: 'wss://nuvem.exemplo.com/distribuir', ANDROMEDA_DISTRIBUIDOR_TOKEN: 'x' }), { url: 'wss://nuvem.exemplo.com/distribuir', token: 'x' });
  assert.equal(cloudConfig({ ANDROMEDA_DISTRIBUIDOR_URL: 'ws://nuvem.exemplo.com/distribuir', ANDROMEDA_DISTRIBUIDOR_TOKEN: 'x' }), null, 'sem criptografia pela internet: recusado');
  assert.equal(cloudConfig({ ANDROMEDA_DISTRIBUIDOR_URL: 'ws://127.0.0.1:8091/distribuir', ANDROMEDA_DISTRIBUIDOR_TOKEN: 'x' })?.url, 'ws://127.0.0.1:8091/distribuir');
});

// Processo de mentira: registra o que o distribuidor local tentou abrir.
function fakeSpawn(log) {
  return (_exe, args) => {
    const child = new EventEmitter(); log.push(args[args.length - 1]);
    child.stdin = new Writable({ write(_c, _e, cb) { cb(); } }); child.stderr = new PassThrough(); child.stdio = [child.stdin, null, child.stderr, new PassThrough()];
    child.kill = () => setImmediate(() => child.emit('close', 0)); child.stdin.on('finish', () => setImmediate(() => child.emit('close', 0)));
    return child;
  };
}

test('plano B: distribuidor fora do ar no começo da live → as plataformas saem deste computador, com aviso', async () => {
  const sent = [], opened = [];
  const out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawn(opened), send: m => sent.push(m), cloud: { url: 'ws://127.0.0.1:1/distribuir', token: TOKEN }, fallbackMs: 600 });
  assert.equal(out.useCloud(true), true); assert.equal(out.mode, 'nuvem');
  out.group('h', { size: '1920:1080' });
  out.add({ id: 'yt', name: 'YouTube', protocol: 'rtmp', aspect: '16:9', target: 'rtmp://127.0.0.1:1/live2/k' }, 'h');
  out.start('yt');
  assert.equal(opened.length, 0, 'na nuvem, nenhuma conexão sai deste computador para a plataforma');
  await wait(1200);
  assert.equal(out.mode, 'local');
  assert.ok(sent.some(m => m.type === 'notice' && /não respondeu/.test(m.message)), 'operador avisado');
  assert.ok(sent.some(m => m.type === 'distribution' && m.state === 'fallback'));
  assert.ok(opened.includes('rtmp://127.0.0.1:1/live2/k'), 'YouTube passou a sair daqui');
  assert.ok(out.status().some(s => s.id === 'yt' && !s.via), 'YouTube agora é uma saída local');
  out.close();
});

test('sem distribuidor configurado, tudo sai deste computador como antes', () => {
  const opened = [], out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawn(opened), cloud: null });
  assert.equal(out.useCloud(true), false); assert.equal(out.mode, 'local');
  out.group('h'); out.add({ id: 'yt', name: 'YouTube', protocol: 'rtmp', aspect: '16:9', target: 'rtmp://x/live2/k' }, 'h'); out.start('yt');
  assert.deepEqual(opened, ['rtmp://x/live2/k']); out.close();
});

/* ---------- 9:16 criado na nuvem (0.52) ---------- */

// Processo de mentira com saída (o 9:16 escreve a imagem nova no stdout): registra os argumentos de cada processo aberto.
function fakeSpawnOut(log) {
  return (_exe, args) => {
    const child = new EventEmitter(); log.push(args);
    child.stdin = new Writable({ write(_c, _e, cb) { cb(); } }); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdio = [child.stdin, child.stdout, child.stderr, new PassThrough()];
    child.pid = undefined; child.kill = () => setImmediate(() => child.emit('close', 0)); child.stdin.on('finish', () => setImmediate(() => child.emit('close', 0)));
    return child;
  };
}
const IG = { id: 'ig', name: 'Instagram', protocol: 'rtmp', aspect: '9:16', target: 'rtmps://edgetee-upload.example.net:443/rtmp/179123?s_bl=1&a=Ab' };
const V = { mode: 'blur', pos: 0.5, resolution: '1080p', bitrate: 5 };
async function cloudPair({ maxDerive } = {}) {
  const there = [], here = [], sent = [];
  const d = createDistribuidor({ token: TOKEN, log: () => {}, spawnProcess: fakeSpawnOut(there), ...(maxDerive != null ? { maxDerive } : {}) }), port = await d.listen(0, '127.0.0.1');
  const out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawnOut(here), send: m => sent.push(m), cloud: { url: 'ws://127.0.0.1:' + port + '/distribuir', token: TOKEN }, fallbackMs: 5000 });
  return { d, out, there, here, sent };
}
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await wait(20); } return false; };

test('9:16 na nuvem: a mesa manda só o 16:9 e o distribuidor cria o 9:16 do Instagram (o notebook não codifica nada)', async () => {
  const { d, out, there, here, sent } = await cloudPair();
  try {
    let local = 0, cloud = 0;
    out.useCloud(true); out.group('h', { size: '1920:1080' }); out.group('v', { size: '1080:1920' });
    assert.equal(out.derive(V, { local: () => local++, cloud: () => cloud++ }), 'pending', 'decide na resposta do distribuidor');
    out.add(IG, 'v'); out.start('ig');
    assert.ok(await until(() => cloud === 1), 'a nuvem assumiu o 9:16');
    assert.equal(out.vertical, 'nuvem'); assert.equal(local, 0, 'nenhum 9:16 feito aqui');
    // Aqui: só o envio da cópia 16:9 ao distribuidor (nenhum FFmpeg local, nenhuma cópia 9:16).
    assert.equal(here.length, 0, 'nenhum processo de vídeo neste computador'); assert.ok(out.isRunning('nuvem:h'), 'envio 16:9 ligado'); assert.ok(!out.isRunning('nuvem:v'), 'nenhuma cópia 9:16 sai daqui');
    // Lá: o 9:16 (1080×1920, fundo desfocado) a partir do 16:9, e o Instagram lendo o 9:16.
    assert.ok(await until(() => there.length >= 2), 'processos abertos no distribuidor');
    const derive = there.find(a => a.includes('-filter_complex')); assert.ok(derive, '9:16 criado lá'); assert.match(derive.join(' '), /1080:1920|1080x1920|1080\*1920|1080/);
    assert.equal(derive[derive.indexOf('-c:v') + 1], 'libx264'); assert.ok(!derive.includes('-hwaccel'));
    assert.ok(there.some(a => a.at(-1) === IG.target), 'Instagram com a chave completa (com os parâmetros)');
    const s = [...d.sessions.values()][0]; assert.equal(s.outputs.groupOf('nuvem:9x16'), 'h'); assert.equal(s.outputs.groupOf('ig'), 'v');
    // Enquadramento novo no meio da live: só o 9:16 de lá é refeito.
    const n = there.length; out.derive({ ...V, mode: 'crop', pos: 0.3 });
    assert.ok(await until(() => there.slice(n).some(a => a.includes('-filter_complex') && /crop/.test(a.join(' ')))), '9:16 refeito com o recorte');
    const health = await (await fetch('http://127.0.0.1:' + d.server.address().port + '/health')).json(); assert.equal(health.nove16, 1);
    // Desligar o Instagram: a cópia 16:9 só segue se algum destino ainda precisar dela.
    out.stop('ig'); assert.ok(await until(() => !out.isRunning('nuvem:h')), 'sem destino, nada sai daqui');
    assert.ok(!sent.some(m => m.type === 'notice' && /neste computador/.test(m.message)), 'sem aviso de 9:16 local');
  } finally { out.close(); d.close(); }
});

test('9:16 na nuvem: distribuidor sem vaga recusa e o 9:16 volta a ser feito aqui, sem a mesa fazer nada', async () => {
  const { d, out, sent } = await cloudPair({ maxDerive: 0 });
  try {
    let local = 0; const why = [];
    out.useCloud(true); out.group('h', { size: '1920:1080' }); out.group('v', { size: '1080:1920' });
    out.derive(V, { local: w => { local++; why.push(w); }, cloud: () => {} }); out.add(IG, 'v'); out.start('ig');
    assert.ok(await until(() => local === 1), 'feito aqui'); assert.equal(out.vertical, 'local');
    assert.match(why[0], /outra live/);
    assert.ok(await until(() => out.isRunning('nuvem:v')), 'cópia 9:16 sai daqui para o Instagram de lá'); assert.ok(await until(() => !out.isRunning('nuvem:h')), 'sem destino 16:9, a cópia 16:9 desliga');
    assert.ok(sent.some(m => m.type === 'notice' && /9:16 está sendo criado neste computador/.test(m.message)), 'operador avisado');
  } finally { out.close(); d.close(); }
});

test('9:16 na nuvem: distribuidor antigo (sem derive no hello) → o 9:16 é feito aqui, como na 0.51', async () => {
  const { WebSocketServer } = require('ws'), http = require('node:http');
  const srv = http.createServer(), wss = new WebSocketServer({ server: srv });
  wss.on('connection', ws => ws.on('message', (m, bin) => { if (!bin && JSON.parse(m).type === 'hello') ws.send(JSON.stringify({ type: 'hello', session: JSON.parse(m).session, resumed: false })); }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawnOut([]), cloud: { url: 'ws://127.0.0.1:' + srv.address().port + '/distribuir', token: TOKEN }, fallbackMs: 5000 });
  try {
    let local = 0, cloud = 0; out.useCloud(true); out.group('h'); out.group('v', { size: '720:1280' });
    out.derive(V, { local: () => local++, cloud: () => cloud++ }); out.add(IG, 'v'); out.start('ig');
    assert.ok(await until(() => local === 1)); assert.equal(cloud, 0); assert.ok(await until(() => out.isRunning('nuvem:v')));
  } finally { out.close(); wss.close(); srv.close(); }
});

test('9:16 na nuvem: distribuidor fora do ar no começo → plano B com o 9:16 feito aqui antes de os destinos 9:16 entrarem', async () => {
  const opened = [], out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawnOut(opened), cloud: { url: 'ws://127.0.0.1:1/distribuir', token: TOKEN }, fallbackMs: 500 });
  try {
    const order = []; out.useCloud(true); out.group('h'); out.group('v', { size: '720:1280' });
    out.derive(V, { local: () => order.push('9:16 local'), cloud: () => order.push('nuvem') }); out.add(IG, 'v'); out.start('ig');
    assert.ok(await until(() => out.mode === 'local', 3000)); assert.deepEqual(order, ['9:16 local']);
    assert.ok(opened.some(a => a.at(-1) === IG.target), 'Instagram saindo daqui');
  } finally { out.close(); }
});

test('sem distribuidor, o 9:16 é feito aqui na hora (como antes)', () => {
  const out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawnOut([]), cloud: null }); let local = 0;
  out.useCloud(true); assert.equal(out.derive(V, { local: () => local++ }), 'local'); assert.equal(local, 1); out.close();
});

test('avisos do distribuidor na nuvem falam do servidor, não da internet deste computador; SAÍDA mede só o envio daqui', () => {
  const fs = require('node:fs'), path = require('node:path'), s = fs.readFileSync(path.join(__dirname, '..', 'saidas.cjs'), 'utf8');
  assert.match(s, /place === 'nuvem'/); assert.match(fs.readFileSync(path.join(__dirname, '..', 'distribuidor.cjs'), 'utf8'), /place: 'nuvem'/);
  assert.match(s, /plataformas estão recebendo do servidor mais devagar que a imagem/);
  const { createOutputs } = require('../saidas.cjs'), o = createOutputs({ ffmpeg: 'x', spawnProcess: fakeSpawnOut([]) });
  assert.equal(o.upload(), 0); o.close();
});

test('0.60: o distribuidor prefere IPv4 para as plataformas (IPv6 até o Facebook não respondia: 0,3 Mbit/s e quedas)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const docker = fs.readFileSync(path.join(__dirname, '..', 'cloud', 'Dockerfile.distribuidor'), 'utf8');
  const rule = docker.indexOf("precedence ::ffff:0:0/96  100"), user = docker.indexOf('USER node');
  assert(rule > 0, 'regra do IPv4 primeiro no /etc/gai.conf da imagem');
  assert(rule < user, 'a regra é gravada como root, antes de USER node');
  // A regra vale para os FFmpeg de destino porque o distribuidor usa a rede do servidor.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'cloud', 'compose.yaml'), 'utf8'), /distribuidor:[\s\S]*?network_mode: host/);
});

test('0.60: a auditoria da mesa registra a queda e a velocidade de cada plataforma que sai pelo distribuidor', async () => {
  const logs = [], socks = []; let t = 1e6;
  class FakeWS extends EventEmitter { constructor() { super(); this.readyState = 1; socks.push(this); setImmediate(() => this.emit('open')); } send() {} close() {} }
  const audit = { info: (a, c, m, d) => logs.push({ level: 'info', c, m, d }), warn: (a, c, m, d) => logs.push({ level: 'warn', c, m, d }), error() {} };
  const out = createDistribution({ ffmpeg: 'ffmpeg', spawnProcess: fakeSpawnOut([]), audit, cloud: { url: 'ws://x/distribuir', token: TOKEN }, WebSocketImpl: FakeWS, now: () => t, fallbackMs: 60000 });
  try {
    out.useCloud(true); out.group('h', { size: '1920:1080' });
    const FB = { id: 'fb', name: 'Facebook', protocol: 'rtmp', aspect: '16:9', target: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-123' };
    out.add(FB, 'h'); out.start('fb');
    assert.ok(await until(() => socks.length === 1));
    const msg = m => socks[0].emit('message', Buffer.from(JSON.stringify(m)), false);
    msg({ type: 'hello' });
    msg({ type: 'destination', id: 'fb', state: 'sending' });
    msg({ type: 'outputs', list: [{ id: 'fb', kbps: 300, dropped: 41 }] });
    msg({ type: 'destination', id: 'fb', state: 'retrying', reason: 'conexão interrompida. Nova tentativa em 12 s' });
    msg({ type: 'destination', id: 'fb', state: 'sending' });
    t += 61000; msg({ type: 'outputs', list: [{ id: 'fb', kbps: 6400, dropped: 0 }] });
    const codes = logs.map(l => l.c);
    assert.ok(codes.includes('plataforma-reconectando') && codes.includes('plataforma-voltou'), codes.join(','));
    const rates = logs.filter(l => l.c === 'plataformas-velocidade');
    assert.equal(rates.length, 2, 'uma linha por minuto, não a cada mensagem');
    assert.match(rates[0].m, /Facebook 0\.3 Mbit\/s \(41 descartes\)/); assert.match(rates[1].m, /Facebook 6\.4 Mbit\/s/);
    assert.ok(!JSON.stringify(logs).includes('FB-123'), 'a chave de transmissão nunca vai para a auditoria');
  } finally { out.close?.(); }
});
