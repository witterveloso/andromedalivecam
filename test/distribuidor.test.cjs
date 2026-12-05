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
    { id: 'x', protocol: 'srt', target: 'srt://a.com:9000/../../x' },
    { id: '', protocol: 'rtmp', target: 'rtmp://a.com/live/k' },
  ]) assert.equal(cleanDestination(bad), null, JSON.stringify(bad));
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
    assert.deepEqual(ok, { type: 'hello', session: 'f'.repeat(32), resumed: false });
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
