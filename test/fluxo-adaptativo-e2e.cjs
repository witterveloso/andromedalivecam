'use strict';
// FLUXO ADAPTATIVO MEDIDO NA PLATAFORMA. A pergunta que importa para quem assiste: a plataforma recebe a imagem no tempo real?
// O teste antigo (saidas-envio-e2e) só olhava buracos no arquivo gravado e passava mesmo com a internet abaixo do bitrate, porque a
// imagem chegava inteira, só que cada vez mais atrasada. Aqui cada "plataforma" anota a hora em que cada quadro chega e o teste mede
// o ATRASO ACUMULADO: quanto o quadro chega depois do que deveria. Atraso que cresce = o player esvazia e o público vê travar.
//
// O codificador de teste se comporta como o motor Andrômeda da mesa: entrega 1080p30 em tempo real, GOP de 2 s, e quando o controle
// pede outro bitrate passa a codificar nele (aqui: troca, no próximo quadro-chave, entre versões pré-codificadas da mesma imagem).
//
// MODO=local|nuvem  N=plataformas  ABR=on|off  UPLINK="4.5" ou "10:12,3.8:22,10:60" (Mbit/s:segundos)  LIVE_S  EXPECT=atraso
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), crypto = require('node:crypto'), { spawn, spawnSync } = require('node:child_process');
const { findFFmpeg } = require('../encoder.cjs'), { createOutputs } = require('../saidas.cjs'), { createDistribution } = require('../distribuicao.cjs'), { createDistribuidor } = require('../distribuidor.cjs'), { createAdaptive } = require('../abr.cjs');
const ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const NUVEM = process.env.MODO === 'nuvem', N = Number(process.env.N || 1), ABR = process.env.ABR !== 'off', LIVE_S = Number(process.env.LIVE_S || 45), BASE = Number(process.env.BASE_PORT || 19600);
const PLAN = String(process.env.UPLINK || '4.5').split(',').map(p => { const [m, s] = p.split(':').map(Number); return { mbps: m, secs: s || 1e9 }; });
const VARIANTS = [6, 5, 4.2, 3.5, 3, 2.5], TARGET = 6e6;
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- versões pré-codificadas (cache entre execuções) ---------- */
function variants(seconds) {
  const dir = path.join(os.tmpdir(), 'andromeda-fluxo-' + crypto.createHash('sha1').update(JSON.stringify([VARIANTS, seconds, 3])).digest('hex').slice(0, 10));
  const files = VARIANTS.map(v => path.join(dir, 'v' + v + '.flv'));
  if (files.every(f => fs.existsSync(f) && fs.statSync(f).size > 1e6)) return files;
  fs.mkdirSync(dir, { recursive: true });
  // Mesma imagem com muito detalhe (ruído, como câmera de verdade), mesmos parâmetros do H.264; só o bitrate muda. stitchable: SPS/PPS
  // iguais em todas, como um codificador que só troca a taxa.
  const enc = (v, i) => ['-map', '[' + 'abcdef'[i] + ']', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-x264-params', 'stitchable=1', '-b:v', v * 1000 + 'k', '-maxrate', v * 1000 + 'k', '-bufsize', v * 1000 + 'k',
    '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-f', 'flv', files[i]];
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-t', String(seconds), '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30,noise=alls=25:allf=t+u', '-t', String(seconds), '-f', 'lavfi', '-i', 'sine=f=440:r=48000',
    '-filter_complex', '[0:v]split=' + VARIANTS.length + VARIANTS.map((_, i) => '[' + 'abcdef'[i] + ']').join(''), ...VARIANTS.flatMap(enc)], { stdio: 'inherit' });
  assert.equal(r.status, 0, 'pré-codificação');
  return files;
}
// FLV → cabeçalho, etiquetas de configuração e GOPs (cada um começa num quadro-chave).
function parse(file) {
  const b = fs.readFileSync(file), pre = [], gops = []; let p = 13;
  while (p + 11 <= b.length) {
    const type = b[p] & 0x1f, size = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3], ts = ((b[p + 7] << 24) | (b[p + 4] << 16) | (b[p + 5] << 8) | b[p + 6]) >>> 0, end = p + 11 + size + 4;
    if (end > b.length) break;
    const tag = b.subarray(p, end), d = p + 11;
    const config = type === 18 || (type === 9 && b[d + 1] === 0) || (type === 8 && b[d] >> 4 === 10 && b[d + 1] === 0);
    if (config) pre.push(tag);
    else { const key = type === 9 && b[d] >> 4 === 1; if (key || !gops.length) gops.push({ ts, tags: [] }); gops.at(-1).tags.push({ ts, tag }); }
    p = end;
  }
  return { head: b.subarray(0, 13), pre, gops };
}

/* ---------- internet de envio limitada (como um modem): uma fila e uma taxa para todas as conexões ---------- */
function modem(listen, target, link) {
  return net.createServer(sock => {
    const out = net.connect(target, '127.0.0.1'), f = { in: sock, out, q: [], bytes: 0, paused: false };
    link.flows.push(f);
    sock.on('data', d => { f.q.push(d); f.bytes += d.length; if (f.bytes > 128 * 1024 && !f.paused) { f.paused = true; sock.pause(); } });
    out.on('data', d => sock.write(d));
    const close = () => { const i = link.flows.indexOf(f); if (i >= 0) link.flows.splice(i, 1); sock.destroy(); out.destroy(); };
    sock.on('error', close); out.on('error', close); sock.on('close', close); out.on('close', close);
  }).listen(listen, '127.0.0.1');
}
function uplink(plan, t0) {
  const link = { flows: [], sent: 0, now: plan[0].mbps }; let tokens = 0, last = Date.now(), rr = 0;
  const rateAt = t => { let s = (t - t0) / 1000; for (const p of plan) { if (s < p.secs) return p.mbps; s -= p.secs; } return plan.at(-1).mbps; };
  link.timer = setInterval(() => {
    const t = Date.now(), rate = (link.now = rateAt(t)) * 1e6 / 8; tokens = Math.min(rate * 0.03, tokens + rate * (t - last) / 1000); last = t;
    let moved = true;
    while (tokens >= 1 && moved) {
      moved = false;
      for (let k = 0; k < link.flows.length && tokens >= 1; k++) {
        const f = link.flows[(rr + k) % link.flows.length]; if (!f.q.length) continue;
        const c = f.q[0], n = Math.min(c.length, 4096, Math.floor(tokens)); f.out.write(c.subarray(0, n)); tokens -= n; link.sent += n;
        if (n === c.length) f.q.shift(); else f.q[0] = c.subarray(n); f.bytes -= n; moved = true;
        if (f.paused && f.bytes < 64 * 1024) { f.paused = false; f.in.resume(); }
      }
      rr++;
    }
  }, 4);
  return link;
}

/* ---------- plataforma de teste: recebe por RTMP e anota a hora de chegada de cada quadro ---------- */
function platform(port, x) {
  const go = () => {
    if (x.ended) return;
    const conn = { arrivals: [], buf: Buffer.alloc(0), head: false }; x.conns.push(conn);
    x.child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-analyzeduration', '1000000', '-listen', '1', '-i', 'rtmp://127.0.0.1:' + port + '/live2/chave', '-c', 'copy', '-flush_packets', '1', '-f', 'flv', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    x.child.stdout.on('data', d => {
      const t = Date.now(); let b = conn.buf.length ? Buffer.concat([conn.buf, d]) : d, p = 0;
      if (!conn.head) { if (b.length < 13) { conn.buf = b; return; } p = 13; conn.head = true; }
      while (p + 11 <= b.length) {
        const type = b[p] & 0x1f, size = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3], ts = ((b[p + 7] << 24) | (b[p + 4] << 16) | (b[p + 5] << 8) | b[p + 6]) >>> 0;
        if (p + 15 + size > b.length) break;
        if (type === 9 && b[p + 12] === 1) conn.arrivals.push([t, ts]);
        p += 15 + size;
      }
      conn.buf = b.subarray(p);
    });
    x.child.on('exit', () => setTimeout(go, 200));
  };
  go();
}
// Atraso acumulado de uma conexão: (chegada − instante do quadro) menos o melhor valor visto depois do começo (os primeiros 6 s têm a
// rajada do GOP guardado e a análise inicial do receptor).
function lagOf(conn) {
  const a = conn.arrivals; if (a.length < 60) return null;
  const w0 = a[0][0], steady = a.filter(([w]) => w - w0 >= 6000); if (steady.length < 30) return null;
  const off = steady.map(([w, ts]) => w - ts), base = Math.min(...off);
  const end = steady.filter(([w]) => w >= steady.at(-1)[0] - 3000).map(([w, ts]) => w - ts - base);
  let gap = 0; for (let i = 1; i < a.length; i++) gap = Math.max(gap, a[i][1] - a[i - 1][1]);
  return { media: Math.round((a.at(-1)[1] - a[0][1]) / 100) / 10, max: Math.round(Math.max(...off) - base) / 1000, end: Math.round(end.reduce((s, v) => s + v, 0) / end.length) / 1000, gapMs: gap, series: steady };
}

(async () => {
  const files = variants(Math.max(66, LIVE_S + 6)), V = files.map(parse); // um só cache para todos os cenários do CI
  const sps = V.map(v => v.pre.find(t => (t[0] & 0x1f) === 9).toString('hex'));
  assert(sps.every(s => s === sps[0]), 'as versões têm o mesmo SPS/PPS (como um codificador que só troca a taxa)');
  const P = [];
  for (let i = 0; i < N; i++) { const x = { name: 'Plataforma ' + (i + 1), conns: [] }; P.push(x); platform(BASE + i, x); }
  await wait(700);
  const t0 = Date.now(), link = uplink(PLAN, t0), notices = [];
  let dist = null, cloud = null;
  if (NUVEM) {
    const token = 'teste-' + 'x'.repeat(40); dist = createDistribuidor({ token, ffmpeg, log: () => {} });
    const dport = await dist.listen(BASE + 90, '127.0.0.1'); modem(BASE + 91, dport, link);
    cloud = { url: 'ws://127.0.0.1:' + (BASE + 91) + '/distribuir', token };
  } else for (let i = 0; i < N; i++) modem(BASE + 50 + i, BASE + i, link);
  const outputs = (NUVEM ? createDistribution : createOutputs)({ cloud, ffmpeg, spawnProcess: spawn, send: m => { if (m.type === 'notice') notices.push(m.message); } });
  if (NUVEM) assert(outputs.useCloud(true), 'distribuidor configurado');
  outputs.group('h', { size: '1920:1080' });
  for (let i = 0; i < N; i++) { outputs.add({ id: 'd' + i, name: P[i].name, protocol: 'rtmp', aspect: '16:9', target: 'rtmp://127.0.0.1:' + (NUVEM ? BASE + i : BASE + 50 + i) + '/live2/chave' }, 'h'); outputs.start('d' + i); }

  // Codificador de teste em tempo real, trocando de versão no quadro-chave seguinte ao pedido do controle.
  let want = TARGET, vi = 0, gi = 0, ti = 0; const used = [], start = Date.now();
  outputs.feed('h', Buffer.concat([V[0].head, ...V[0].pre]));
  const pick = () => { const k = VARIANTS.findIndex(v => v * 1e6 <= want * 1.001); return k < 0 ? VARIANTS.length - 1 : k; };
  const pace = setInterval(() => {
    const ms = Date.now() - start, out = [];
    while (gi < V[vi].gops.length) {
      const g = V[vi].gops[gi];
      if (ti >= g.tags.length) { gi++; ti = 0; vi = pick(); continue; }
      if (g.tags[ti].ts > ms) break;
      if (ti === 0) used.push([Math.round(ms / 1000), VARIANTS[vi]]);
      out.push(g.tags[ti++].tag);
    }
    if (out.length) outputs.feed('h', Buffer.concat(out));
  }, 5);

  // Fluxo Adaptativo: o mesmo controle do serviço (abr.cjs + atraso medido pelo distribuidor), a cada meio segundo.
  const abr = createAdaptive({ target: TARGET, floor: 2.5e6 }), decisions = [], trace = [];
  const loop = setInterval(() => {
    const p = outputs.pressure('h'), d = ABR ? abr.sample(p || { lag: NaN }) : null, s = Math.round((Date.now() - t0) / 100) / 10;
    if (p) trace.push([s, +p.lag.toFixed(2), link.now, +p.ratio.toFixed(2)]);
    if (d) { want = d.bps; decisions.push([s, d.kind, +(d.bps / 1e6).toFixed(2), d.reason]); }
  }, 500);

  await wait(LIVE_S * 1000);
  clearInterval(pace); clearInterval(loop);
  outputs.endGroup('h'); await wait(3000); outputs.close(); await wait(800); dist?.close();
  for (const x of P) { x.ended = true; x.child.kill('SIGKILL'); } await wait(500); clearInterval(link.timer);

  console.log((NUVEM ? 'DISTRIBUIDOR NA NUVEM' : 'deste computador') + ' · ' + N + ' plataforma(s) · envio ' + PLAN.map(p => p.mbps + (p.secs < 1e8 ? ' Mbit/s por ' + p.secs + ' s' : ' Mbit/s')).join(' → ') + ' · Fluxo Adaptativo ' + (ABR ? 'LIGADO' : 'desligado (bitrate fixo 6 Mbit/s)'));
  if (decisions.length) console.log('decisões:', decisions.map(d => d[0] + 's ' + (d[1] === 'down' ? '↓' : '↑') + d[2]).join(' · '));
  if (process.env.DEBUG) console.log('amostras fora da folga:', trace.filter(t => t[1] > 0.35 || (t[3] && t[3] < 0.7)).map(t => t[0] + 's:' + t[1] + '/' + t[3]).join(' '));
  console.log('atraso medido no serviço (s):', trace.filter((_, i) => i % 4 === 0).map(t => t[0] + 's=' + t[1]).join(' '));
  const mean = used.length ? used.reduce((s, u) => s + u[1], 0) / used.length : 0;
  console.log('bitrate médio entregue pelo codificador: ' + mean.toFixed(2) + ' Mbit/s · versões: ' + used.map(u => u[1]).join(' '));
  const res = P.map(x => ({ name: x.name, conns: x.conns.filter(c => c.arrivals.length > 30), lag: lagOf(x.conns.filter(c => c.arrivals.length > 30)[0] || { arrivals: [] }) }));
  if (process.env.DEBUG) for (const x of P) { const a = x.conns[0]?.arrivals || [], pts = []; for (let k = 2; k <= LIVE_S; k += 2) { const q = a.filter(([w]) => w <= t0 + k * 1000).at(-1); if (q) pts.push(k + 's=' + ((q[0] - start - q[1]) / 1000).toFixed(2)); } console.log('atraso absoluto (chegada − produção):', pts.join(' ')); }
  for (const r of res) if (r.lag) { const base = Math.min(...r.lag.series.map(([w, ts]) => w - ts)), pts = []; for (let k = 2; k <= LIVE_S; k += 2) { const q = r.lag.series.filter(([w]) => w <= t0 + k * 1000).at(-1); if (q) pts.push(k + 's=' + ((q[0] - q[1] - base) / 1000).toFixed(2)); } console.log('atraso na ' + r.name + ' (s):', pts.join(' ')); }
  for (const r of res) console.log(r.name.padEnd(13), r.lag ? 'recebeu ' + r.lag.media + ' s · atraso acumulado: máximo ' + r.lag.max + ' s, no fim ' + r.lag.end + ' s · maior buraco ' + r.lag.gapMs + ' ms · conexões ' + r.conns.length : 'NADA RECEBIDO');
  if (notices.length) console.log('avisos:', [...new Set(notices)].join(' || ').slice(0, 400));

  if (process.env.EXPECT === 'atraso') {
    // Bitrate fixo acima da internet: a bancada precisa ENXERGAR o atraso crescendo (era o ponto cego da bancada antiga).
    for (const r of res) assert(r.lag && r.lag.end >= 3, r.name + ': com bitrate fixo, a plataforma fica para trás (' + r.lag?.end + ' s)');
  } else {
    for (const r of res) {
      assert(r.lag, r.name + ': recebeu a live');
      assert.equal(r.conns.length, 1, r.name + ': conexão única, sem queda');
      assert(r.lag.media >= LIVE_S - 6, r.name + ': recebeu a live inteira (' + r.lag.media + ' s)');
      assert(r.lag.gapMs <= 400, r.name + ': sem buraco na imagem (' + r.lag.gapMs + ' ms)');
      assert(r.lag.end <= 1.5, r.name + ': no tempo real no fim da live (atraso ' + r.lag.end + ' s)');
      // O codificador de teste só troca de versão no quadro-chave seguinte (até 2 s depois do pedido); o motor da mesa troca no próximo
      // quadro. O limite aqui é, portanto, folgado em relação à live de verdade.
      assert(r.lag.max <= Number(process.env.MAX_LAG || 5), r.name + ': atraso nunca passou de ' + (process.env.MAX_LAG || 5) + ' s (' + r.lag.max + ' s)');
    }
    const low = Math.min(...PLAN.map(p => p.mbps)), high = PLAN.at(-1).mbps;
    if (ABR && low < 6.2) assert(decisions.some(d => d[1] === 'down'), 'desceu quando a internet não comportava');
    if (ABR && PLAN.length > 1 && high > 8) assert(abr.rate >= 5e6, 'voltou sozinho quando a internet melhorou (' + abr.rate / 1e6 + ' Mbit/s)');
  }
  console.log('PASS');
  process.exit(0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
