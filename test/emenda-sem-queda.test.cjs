'use strict';
// 0.61 — Emenda sem queda. Auditoria de 26/12: o computador sobrecarregado atrasou o processo que repassa a imagem, a mesa refez
// esse processo e todas as plataformas reconectaram (YouTube "Ruim"). Agora o distribuidor continua a linha do tempo (reescreve
// os instantes do processo novo, que recomeça do zero) e emenda no quadro-chave seguinte, na MESMA conexão. Tudo com FFmpeg de verdade: o "navegador" é um
// Matroska com instantes absolutos (como o do Motor Andrômeda) e o "processo que repassa" usa os argumentos do programa.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process'), { EventEmitter } = require('node:events'), { PassThrough, Writable } = require('node:stream');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { validateBroadcast, argsForGroup, groupsFor, findFFmpeg } = require('../encoder.cjs');
const { createOutputs, _internal: { BACKOFF } } = require('../saidas.cjs');
const ffmpeg = findFFmpeg(), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (cond, ms) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await wait(50); return cond(); };

const cfg = validateBroadcast({ engine: 'native', resolution: '720p', bitrate: 3, destinations: [{ platform: 'youtube', server: 'rtmp://a.rtmp.youtube.com/live2', key: 'abcd-efgh-ijkl-mnop-qrst' }] });
const group = groupsFor(cfg)[0];

// Trecho do "navegador": H.264 + Opus em Matroska, começando no instante `from` (s), quadro-chave a cada 1 s.
function segment(dir, name, from, seconds) {
  const file = path.join(dir, name);
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30', '-f', 'lavfi', '-i', 'sine=r=48000', '-t', String(seconds),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '96k', '-ar', '48000', '-ac', '2',
    '-output_ts_offset', String(from), '-f', 'matroska', file]);
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
// "Processo que repassa" (o mesmo do programa): lê o Matroska e entrega FLV no stdout para o distribuidor.
function remux(file, onData, extra = []) {
  const args = argsForGroup(cfg, group), at = args.indexOf('-nostdin') + 1;
  const child = spawn(ffmpeg, [...args.slice(0, at), ...extra, ...args.slice(at)], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
  child.stdout.on('data', onData); child.stdio[3].resume(); child.stderr.resume();
  fs.createReadStream(file).pipe(child.stdin);
  return new Promise(r => child.on('close', r));
}
// Destino de rede com a forma do envio ao Distribuidor: guarda o que recebe e conta quantas conexões foram abertas.
function sink() {
  const s = { connects: 0, bytes: [] };
  s.connect = () => {
    s.connects++; const child = new EventEmitter(), progress = new PassThrough(), stderr = new PassThrough(); let total = 0;
    const stdin = new Writable({ write(chunk, _e, cb) { s.bytes.push(Buffer.from(chunk)); total += chunk.length; progress.write('total_size=' + total + '\n'); cb(); }, final(cb) { cb(); setImmediate(() => child.emit('close', 0)); } });
    Object.assign(child, { stdin, stdout: null, stderr, stdio: [stdin, null, stderr, progress], pid: undefined, kill: () => { stdin.destroy(); setImmediate(() => child.emit('close', 1)); } });
    return child;
  };
  return s;
}
// Instantes dos quadros de vídeo de um FLV (ms) e quais são quadros-chave.
function flvVideo(buf) {
  const out = []; let p = 13;
  while (p + 11 <= buf.length) {
    const type = buf[p] & 0x1f, size = (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]; if (p + 15 + size > buf.length) break;
    const ts = ((buf[p + 7] << 24) | (buf[p + 4] << 16) | (buf[p + 5] << 8) | buf[p + 6]) >>> 0;
    if (type === 9 && buf[p + 12] === 1) out.push({ ts, key: buf[p + 11] >> 4 === 1 });
    p += 15 + size;
  }
  return out;
}

function harness(s) {
  const events = [], warns = [];
  const audit = { info: (src, code) => events.push(code), warn: (src, code) => { events.push(code); warns.push(code); }, error: (src, code) => events.push(code) };
  const outputs = createOutputs({ ffmpeg, spawnProcess: spawn, send: () => {}, audit });
  outputs.group('h', { size: group.size });
  outputs.add({ id: 'up', name: 'Envio ao Distribuidor (16:9)', protocol: 'derive', aspect: '16:9', internal: true, network: true, connect: s.connect, stallMs: 15000 }, 'h');
  outputs.start('up');
  return { outputs, events, warns };
}

test('reinício do processo que repassa: a conexão continua e os instantes seguem em frente pelo relógio', { skip: !ffmpeg && 'sem FFmpeg', timeout: 60000 }, async () => {
  assert.ok(!argsForGroup(cfg, group).includes('-copyts'), 'não depende de -copyts (muda de comportamento entre versões do FFmpeg)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emenda-'));
  const s = sink(), { outputs, events } = harness(s);
  try {
    const a = segment(dir, 'a.mkv', 0, 3), b = segment(dir, 'b.mkv', 0, 3); // o processo novo recomeça do zero, como na vida real
    await remux(a, d => outputs.feed('h', d));
    assert.ok(await until(() => s.bytes.length > 0, 5000), 'o primeiro processo chegou ao destino');
    outputs.resetGroup('h', { splice: true, rebase: true }); // o que publish.cjs faz no reinício do Motor Andrômeda
    await wait(1500); // o tempo em que o computador "travou"
    await remux(b, d => outputs.feed('h', d));
    await wait(300);
    assert.equal(s.connects, 1, 'nenhuma reconexão: o destino segue na mesma conexão');
    assert.ok(!events.includes('emenda-recusada'));
    const v = flvVideo(Buffer.concat(s.bytes));
    for (let i = 1; i < v.length; i++) assert.ok(v[i].ts >= v[i - 1].ts, 'instantes nunca voltam (' + v[i - 1].ts + ' → ' + v[i].ts + ')');
    const jump = v.findIndex((f, i) => i && f.ts - v[i - 1].ts > 1000);
    assert.ok(jump > 0, 'o tempo travado vira um salto para frente, não um recomeço');
    assert.ok(v[jump].key && v[jump - 1].ts < 3000 && v[jump].ts - v[jump - 1].ts < 4000, 'a emenda entra num quadro-chave, à frente pelo tempo de relógio: ' + v[jump - 1].ts + ' → ' + v[jump].ts);
    assert.ok(v.at(-1).ts > 4000, 'o trecho novo inteiro segue depois do antigo');
    const file = path.join(dir, 'recebido.flv'); fs.writeFileSync(file, Buffer.concat(s.bytes));
    const dec = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v', '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(dec.status, 0); assert.equal(dec.stderr.trim(), '', 'decodifica sem erro');
  } finally { outputs.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('emenda sem reescrever (9:16) com relógio que voltou: o destino reabre do zero em vez de ficar sem imagem', { skip: !ffmpeg && 'sem FFmpeg', timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emenda-'));
  const s = sink(), { outputs, warns } = harness(s);
  try {
    const a = segment(dir, 'a.mkv', 20, 3), b = segment(dir, 'b.mkv', 0, 6);
    await remux(a, d => outputs.feed('h', d), ['-copyts']);
    assert.ok(await until(() => s.bytes.length > 0, 5000));
    outputs.resetGroup('h', { splice: true });
    const before = s.bytes.length;
    await remux(b, d => outputs.feed('h', d), ['-copyts']);
    assert.ok(warns.includes('emenda-recusada'), 'a emenda impossível fica na auditoria');
    assert.ok(await until(() => s.connects === 2, 5000 + BACKOFF[0]), 'o destino reabriu a conexão (' + s.connects + ')');
    assert.ok(await until(() => s.bytes.length > before, 5000), 'e voltou a receber imagem');
  } finally { outputs.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('publish.cjs: só o reinício do Motor Andrômeda emenda; troca de motor e ressincronização recomeçam do zero', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'publish.cjs'), 'utf8');
  const restart = src.slice(src.indexOf('function tryRestart'), src.indexOf('function relaunch'));
  assert.match(restart, /relaunch\(r, \{ splice: broadcast\?\.engine === 'native' \}\)/, 'o reinício automático do motor próprio emenda');
  assert.match(src, /outputs\.resetGroup\(group\.id, \{ splice, rebase: splice \}\)/, 'e o distribuidor continua a linha do tempo');
  for (const fn of ['function useStandardEngine', 'function resyncAll']) {
    const body = src.slice(src.indexOf(fn), src.indexOf('\n  }\n', src.indexOf(fn)));
    assert.match(body, /relaunch\(r\);/, fn + ': relógio novo, destinos reabrem do zero');
  }
});
