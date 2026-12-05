'use strict';
// ENVIO PARA VÁRIAS PLATAFORMAS COM A INTERNET LIMITADA: o distribuidor (saidas.cjs) recebe uma imagem 1080p30 a BITRATE Mbit/s
// (constante, imagem com muito detalhe, como uma câmera de verdade) e manda para N plataformas de teste (servidores RTMP locais)
// passando por um "modem" de teste com UPLINK Mbit/s de envio no total. Mede, em cada plataforma: buracos na imagem, quedas e atraso.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process');
const { findFFmpeg } = require('../encoder.cjs'), { createOutputs } = require('../saidas.cjs'), { createDistribution } = require('../distribuicao.cjs'), { createDistribuidor } = require('../distribuidor.cjs'), ffmpeg = findFFmpeg();
const NUVEM = process.env.MODO === 'nuvem';
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const N = Number(process.env.N || 6), UPLINK = Number(process.env.UPLINK_MBPS || 0), BITRATE = Number(process.env.BITRATE || 6), LIVE_S = Number(process.env.LIVE_S || 30), BASE = Number(process.env.BASE_PORT || 19800);
const wait = ms => new Promise(r => setTimeout(r, ms));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'envio-'));
function modem(listen, target, link) {
  return net.createServer(sock => {
    const out = net.connect(target, '127.0.0.1'), f = { in: sock, out, q: [], bytes: 0, paused: false };
    link.flows.push(f);
    sock.on('data', d => { f.q.push(d); f.bytes += d.length; if (f.bytes > 256 * 1024 && !f.paused) { f.paused = true; sock.pause(); } });
    out.on('data', d => sock.write(d));
    const close = () => { const i = link.flows.indexOf(f); if (i >= 0) link.flows.splice(i, 1); sock.destroy(); out.destroy(); };
    sock.on('error', close); out.on('error', close); sock.on('close', close); out.on('close', close);
  }).listen(listen, '127.0.0.1');
}
function uplink(mbps) {
  const rate = mbps * 1e6 / 8, link = { flows: [], sent: 0 }; let tokens = 0, last = Date.now(), rr = 0;
  link.timer = setInterval(() => {
    const t = Date.now(); tokens = Math.min(rate * 0.03, tokens + rate * (t - last) / 1000); last = t;
    let moved = true;
    while (tokens >= 1 && moved) {
      moved = false;
      for (let k = 0; k < link.flows.length && tokens >= 1; k++) {
        const f = link.flows[(rr + k) % link.flows.length]; if (!f.q.length) continue;
        const b = f.q[0], n = Math.min(b.length, 4096, Math.floor(tokens)); f.out.write(b.subarray(0, n)); tokens -= n; link.sent += n;
        if (n === b.length) f.q.shift(); else f.q[0] = b.subarray(n); f.bytes -= n; moved = true;
        if (f.paused && f.bytes < 128 * 1024) { f.paused = false; f.in.resume(); }
      }
      rr++;
    }
  }, 4);
  return link;
}
function probe(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) return null;
  const out = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }).stdout;
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(out) || [0, 1, 1000], pts = out.split('\n').filter(l => /^\d/.test(l)).map(l => Number(l.split(',')[2]) * Number(tb[1]) / Number(tb[2]));
  let gap = 0; for (let i = 1; i < pts.length; i++) gap = Math.max(gap, pts[i] - pts[i - 1]);
  const seconds = pts.length > 1 ? pts[pts.length - 1] - pts[0] : 0;
  return { seconds: Math.round(seconds * 10) / 10, frames: pts.length, gapMs: Math.round(gap * 1000), mbps: Math.round(fs.statSync(file).size * 8 / Math.max(1, seconds) / 1e5) / 10 };
}
(async () => {
  const link = UPLINK ? uplink(UPLINK) : null, P = [];
  for (let i = 0; i < N; i++) {
    const port = BASE + i, x = { name: 'Plataforma ' + (i + 1), files: [], n: 0, arrive: [] }; P.push(x);
    if (link && !NUVEM) modem(BASE + 50 + i, port, link);
    const go = () => { if (x.ended) return; const f = path.join(work, 'p' + i + '-' + x.n++ + '.flv'); x.files.push(f); x.child = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:' + port + '/live2/chave', '-c', 'copy', '-f', 'flv', f], { stdio: 'ignore' }); x.child.on('exit', () => setTimeout(go, 150)); };
    go();
  }
  await wait(600);
  const events = [], notices = []; let t0 = Date.now();
  // Modo nuvem: a internet limitada fica entre este computador e o distribuidor (a do data center, até as plataformas, é livre).
  let dist = null, cloud = null;
  if (NUVEM) {
    const token = 'teste-' + 'x'.repeat(40); dist = createDistribuidor({ token, ffmpeg, log: () => {} });
    const dport = await dist.listen(BASE + 90, '127.0.0.1'); if (link) modem(BASE + 91, dport, link);
    cloud = { url: 'ws://127.0.0.1:' + (link ? BASE + 91 : dport) + '/distribuir', token };
  }
  const outputs = (NUVEM ? createDistribution : createOutputs)({ cloud, ffmpeg, spawnProcess: spawn, send: m => { if (m.type === 'notice') notices.push(m.message); else if (m.type === 'destination') events.push(m); else if (m.type === 'uplink') { events.push(m); console.log('aviso de envio em', Math.round((Date.now() - t0) / 1000), 's:', JSON.stringify(m)); } }, audit: { info() {}, warn() {}, error() {} } });
  if (NUVEM) assert(outputs.useCloud(true), 'distribuidor configurado');
  outputs.group('h', { size: '1920:1080' });
  for (let i = 0; i < N; i++) { outputs.add({ id: 'd' + i, name: P[i].name, protocol: 'rtmp', aspect: '16:9', target: 'rtmp://127.0.0.1:' + (link && !NUVEM ? BASE + 50 + i : BASE + i) + '/live2/chave' }, 'h'); outputs.start('d' + i); }
  // Codificador de teste: 1080p30, imagem com ruído (muito detalhe), bitrate constante, GOP de 2 s, som AAC.
  const kb = Math.round(BITRATE * 1000), enc = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30,noise=alls=25:allf=t+u', '-f', 'lavfi', '-i', 'sine=f=440:r=48000',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-b:v', kb + 'k', '-minrate', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb + 'k', '-x264-params', 'nal-hrd=cbr', '-g', '60', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-t', String(LIVE_S + 4), '-f', 'flv', 'pipe:1'], { stdio: ['ignore', 'pipe', 'inherit'] });
  enc.stdout.on('data', d => outputs.feed('h', d));
  const samples = []; t0 = Date.now();
  const tick = setInterval(() => samples.push({ t: Math.round((Date.now() - t0) / 1000), st: outputs.status().map(s => s.state[0]).join('') }), 1000);
  // Queda da internet da mesa no meio da live (DROP_AT s): todas as conexões que passam pelo "modem" caem de uma vez.
  if (process.env.DROP_AT && link) setTimeout(() => { console.log('internet da mesa caiu em', process.env.DROP_AT, 's'); for (const f of [...link.flows]) { f.in.destroy(); f.out.destroy(); } }, Number(process.env.DROP_AT) * 1000);
  await new Promise(r => enc.on('close', r));
  clearInterval(tick);
  const statusEnd = outputs.status(); outputs.endGroup('h'); await wait(4000); outputs.close?.(); await wait(800); dist?.close();
  for (const x of P) { x.ended = true; x.child.kill('SIGINT'); } await wait(1500); link && clearInterval(link.timer);
  const res = P.map(x => ({ name: x.name, parts: x.files.map(probe).filter(Boolean).filter(q => q.seconds > 1), dropped: statusEnd.find(s => s.name === x.name)?.dropped }));
  console.log((NUVEM ? 'DISTRIBUIDOR NA NUVEM · ' : 'deste computador · ') + 'envio ' + (UPLINK ? UPLINK + ' Mbit/s' : 'sem limite') + ' · ' + N + ' plataformas × ' + BITRATE + ' Mbit/s = ' + (N * (BITRATE + 0.16)).toFixed(1) + ' Mbit/s necessários');
  for (const r of res) console.log(r.name.padEnd(13), r.parts.length ? r.parts.map(q => q.seconds + ' s · ' + q.mbps + ' Mbit/s · maior buraco ' + q.gapMs + ' ms').join(' | ') : 'NADA RECEBIDO', '· pulos', r.dropped);
  if (notices.length) console.log('avisos:', [...new Set(notices)].join(' || ').slice(0, 500));
  if (process.env.EXPECT !== 'falha') for (const r of res) {
    assert.equal(r.parts.length, 1, r.name + ': conexão única, sem queda');
    assert(r.parts[0].seconds >= LIVE_S - 2, r.name + ': recebeu a live inteira (' + r.parts[0].seconds + ' s)');
    assert(r.parts[0].gapMs <= (process.env.DROP_AT ? 6000 : 400), r.name + ': sem buraco na imagem (' + r.parts[0].gapMs + ' ms)');
  }
  console.log('PASS');
  process.exit(0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
