'use strict';
// SEIS PLATAFORMAS (0.46): YouTube, Facebook, Twitch e Kick (16:9) + Instagram e TikTok (9:16) ao mesmo tempo, a partir da mesa real.
// Cada plataforma de teste é um servidor RTMP local. Com UPLINK_MBPS, todas passam por um "modem" de teste com a internet de envio
// limitada a esse total (um balde de fichas único para as seis conexões), como a internet do operador.
// Confere em cada uma: H.264 + AAC, 30 q/s e nenhum buraco longo na imagem.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(150); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'seis-')), LIVE_S = Number(process.env.LIVE_S || 40), UPLINK = Number(process.env.UPLINK_MBPS || 0);
const N = Number(process.env.N || 6), PORT = Number(process.env.PORT || 3180), NUVEM = process.env.MODO === 'nuvem';
const PLAT = [['YouTube', '16:9'], ['Facebook', '16:9'], ['Instagram', '9:16'], ['Twitch', '16:9'], ['TikTok', '9:16'], ['Kick', '16:9']].slice(0, N);
function probe(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) return null;
  const info = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr, v = /Video: (\w+)[^\n]*?, (\d{3,4})x(\d{3,4})/.exec(info), a = /Audio: (\w+)/.exec(info);
  const dec = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }), out = dec.stdout, decodeErrors = (dec.stderr || '').trim();
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(out) || [0, 1, 1000], pts = out.split('\n').filter(l => /^\d/.test(l)).map(l => Number(l.split(',')[2]) * Number(tb[1]) / Number(tb[2]));
  let gap = 0; for (let i = 1; i < pts.length; i++) gap = Math.max(gap, pts[i] - pts[i - 1]);
  const seconds = pts.length > 1 ? pts[pts.length - 1] - pts[0] : 0;
  return { decodeErrors, mbps: Math.round(fs.statSync(file).size * 8 / Math.max(1, seconds) / 1e5) / 10, codec: v?.[1], w: Number(v?.[2]), h: Number(v?.[3]), audio: a?.[1] || null, seconds: Math.round(seconds * 10) / 10, fps: seconds > 0 ? Math.round((pts.length - 1) / seconds * 10) / 10 : 0, gapMs: Math.round(gap * 1000) };
}
// "Modem" de teste: todas as conexões de saída dividem a mesma internet de envio (balde de fichas a UPLINK Mbit/s, fila curta como um roteador).
function modem(listen, target) {
  const rate = UPLINK * 1e6 / 8, flows = [];
  let tokens = 0, last = Date.now();
  setInterval(() => {
    const t = Date.now(); tokens = Math.min(rate * 0.05, tokens + rate * (t - last) / 1000); last = t;
    // divide a vez entre as conexões (justo, como o TCP faz na prática)
    let moved = true;
    while (tokens > 0 && moved) { moved = false; for (const f of flows) { if (!f.q.length || tokens <= 0) continue; const b = f.q[0], n = Math.min(b.length, 16384, Math.ceil(tokens)); f.out.write(b.subarray(0, n)); tokens -= n; if (n === b.length) f.q.shift(); else f.q[0] = b.subarray(n); f.bytes -= n; moved = true; if (f.paused && f.bytes < 256 * 1024) { f.paused = false; f.in.resume(); } } }
  }, 5).unref();
  return net.createServer(sock => {
    const out = net.connect(target, '127.0.0.1'), f = { in: sock, out, q: [], bytes: 0, paused: false };
    flows.push(f);
    sock.on('data', d => { f.q.push(d); f.bytes += d.length; if (f.bytes > 512 * 1024 && !f.paused) { f.paused = true; sock.pause(); } });
    out.on('data', d => sock.write(d));
    const close = () => { flows.splice(flows.indexOf(f), 1); sock.destroy(); out.destroy(); };
    sock.on('error', close); out.on('error', close); sock.on('close', () => out.end()); out.on('close', () => sock.destroy());
  }).listen(listen, '127.0.0.1');
}
(async () => {
  const P = {};
  PLAT.forEach(([name], i) => {
    const port = 19700 + i; P[name] = { files: [], n: 0, port: UPLINK && !NUVEM ? 19750 + i : port };
    if (UPLINK && !NUVEM) modem(19750 + i, port);
    // Chegada medida como a plataforma vê: a cada meio segundo, quanto de imagem já chegou (out_time) contra o relógio. Se o tempo
    // de imagem anda mais devagar que o relógio, a plataforma "não recebe vídeo suficiente" (o público vê carregando).
    const go = () => { if (P[name].ended) return; const f = path.join(work, name + '-' + P[name].n++ + '.flv'); P[name].files.push(f); const arr = []; (P[name].arrivals ||= []).push(arr);
      P[name].child = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:' + port + '/live2/chave', '-c', 'copy', '-progress', 'pipe:1', '-stats_period', '0.5', '-f', 'flv', f], { stdio: ['ignore', 'pipe', 'ignore'] });
      let buf = ''; P[name].child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = /^out_time_us=(\d+)/.exec(line); if (m) arr.push([Date.now(), Number(m[1]) / 1e6]); } });
      P[name].child.on('exit', () => setTimeout(go, 150)); };
    go();
  });
  // Modo nuvem: Distribuidor Andrômeda de teste; a internet limitada fica entre a mesa e ele.
  let dist = null; const distEnv = {}, distLog = [];
  if (NUVEM) {
    const token = 'teste-' + 'y'.repeat(40); let dport = 19790;
    if (process.env.DIST_CPU) {
      // Servidor de verdade com poucos núcleos (o KVM 1 da Hostinger tem 1): o distribuidor roda num processo próprio, preso a DIST_CPU.
      const child = spawn('taskset', ['-c', process.env.DIST_CPU, process.execPath, path.join(root, 'distribuidor.cjs')], { env: { ...process.env, DISTRIBUIDOR_TOKEN: token, DISTRIBUIDOR_PORT: String(dport), FFMPEG_PATH: ffmpeg }, stdio: ['ignore', 'pipe', 'inherit'] });
      child.stdout.on('data', d => { for (const l of String(d).split('\n')) if (/9:16/.test(l)) distLog.push(l.replace(/^\S+ \[\w+\] ?/, '')); });
      dist = { close: () => child.kill('SIGINT') }; await until(async () => new Promise(r => { const c = net.connect(dport, '127.0.0.1', () => { c.destroy(); r(true); }).on('error', () => r(false)); }), 10000, 'distribuidor');
    } else { dist = require('../distribuidor.cjs').createDistribuidor({ token, ffmpeg, log: (...a) => { if (/9:16/.test(a.join(' '))) distLog.push(a.join(' ').replace(/^\[\w+\] ?/, '')); } }); dport = await dist.listen(19790, '127.0.0.1'); }
    if (UPLINK) modem(19791, dport);
    Object.assign(distEnv, { ANDROMEDA_DISTRIBUIDOR_URL: 'ws://127.0.0.1:' + (UPLINK ? 19791 : dport) + '/distribuir', ANDROMEDA_DISTRIBUIDOR_TOKEN: token });
  }
  const env = { ...process.env, ...distEnv, PORT: String(PORT), ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const limit = process.env.CPU_LIMIT ? ['taskset', '-c', process.env.CPU_LIMIT] : [];
  const server = spawn(limit[0] || process.execPath, [...limit.slice(1), ...(limit.length ? [process.execPath] : []), path.join(root, 'server.cjs')], { env, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.CAM_Y4M ? ['--use-file-for-fake-video-capture=' + process.env.CAM_Y4M] : [])] });
  const base = 'http://localhost:' + PORT;
  try {
    await until(async () => { try { return (await fetch(base + '/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    await p.goto(base + '/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    if (process.env.CAM_Y4M) { await p.evaluate(() => andromedaWebcam.open(0)); await p.waitForTimeout(2000); }
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    for (const [i, [name, aspect]] of PLAT.entries()) {
      await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
      await p.evaluate(([i, name, port, aspect]) => { const c = document.querySelectorAll('.dest')[i], set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), name); set(ins[0], 'rtmp://127.0.0.1:' + port + '/live2'); set(ins[1], 'chave'); set(c.querySelector('.dest-aspect select'), aspect); }, [i, name, P[name].port, aspect]);
    }
    const plan = await p.evaluate(() => ({ dist: document.querySelector('#txDistribution')?.value, cloudOk: !document.querySelector('#txDistribution')?.options[0].disabled, note: document.querySelector('.quality-note')?.textContent }));
    console.log('Transmissão:', plan.dist, plan.cloudOk ? '(nuvem disponível)' : '(nuvem não configurada)', '·', plan.note);
    if (NUVEM) assert(plan.cloudOk && /Distribuidor Andrômeda: daqui sai 1 cópia por formato/.test(plan.note), 'a mesa mostra o envio de uma cópia só');
    else assert(/saindo deste computador/.test(plan.note || ''), 'sem nuvem: envio por plataforma');
    const t0 = Date.now();
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 120000, 'live no ar');
    await until(() => p.evaluate(n => { const s = [...document.querySelectorAll('.dest .dest-state')]; return s.length === n && s.every(x => /no ar/i.test(x.textContent)); }, PLAT.length), 90000, 'as ' + PLAT.length + ' plataformas no ar');
    console.log('todas no ar em', Math.round((Date.now() - t0) / 100) / 10, 's');
    await wait(LIVE_S * 1000);
    const notices = await p.evaluate(() => [...document.querySelectorAll('#log li, .log-line, .events li, .notice')].map(l => l.textContent).slice(-6));
    const cards = await p.evaluate(() => [...document.querySelectorAll('.dest')].map(c => c.querySelector('.dest-name').value + ': ' + c.querySelector('.dest-state')?.textContent));
    // 0.52: SAÍDA na barra = o que sai deste computador (não a soma das plataformas que saem do servidor).
    const saida = await p.evaluate(() => { const st = document.querySelectorAll('.tb-stat')[3]; return { text: st?.querySelector('.tb-val')?.textContent || '', title: st?.title || '' }; });
    console.log('SAÍDA na barra:', saida.text, '|', saida.title);
    if (NUVEM) {
      const mb = t => Number((/([\d,.]+) Mbps/.exec(t) || [])[1]?.replace(',', '.'));
      assert.match(saida.text, new RegExp('nuvem ×' + PLAT.length), 'SAÍDA diz que as plataformas saem da nuvem');
      const up = mb(saida.text), server = mb(saida.title.split('plataformas:')[1] || '');
      assert(up > 0 && server > 0 && up < server, 'o envio deste computador (' + up + ') é menor que o que o servidor manda às plataformas (' + server + ')');
    }
    await p.click('#transmitYouTube'); await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'encerrada'); await wait(2500);
    for (const x of Object.values(P)) { x.ended = true; x.child.kill('SIGINT'); } await wait(1500);
    console.log('cartões no fim:', cards.join(' · '));
    if (notices.length) console.log('avisos da mesa:', notices.join(' || ').slice(0, 600));
    const res = {};
    for (const [name, x] of Object.entries(P)) { const parts = x.files.map(probe).filter(Boolean).filter(q => q.seconds > 3); res[name] = parts; console.log(name.padEnd(10), parts.length ? parts.map(q => q.codec + ' ' + q.w + '×' + q.h + ' ' + q.fps + ' q/s · ' + q.seconds + ' s · maior buraco ' + q.gapMs + ' ms · ' + q.mbps + ' Mbit/s · áudio ' + q.audio).join(' | ') : 'NADA RECEBIDO'); }
    // Chegada em tempo real: maior trecho em que a imagem parou de chegar e o quanto a plataforma ficou atrás do relógio.
    const arrival = {};
    for (const [name, x] of Object.entries(P)) {
      const arr = (x.arrivals || []).filter(a => a.length > 6).sort((a, b) => b.length - a.length)[0] || []; if (!arr.length) continue;
      let stall = 0, from = arr[0]; for (const pt of arr) { if (pt[1] > from[1] + 0.05) from = pt; else stall = Math.max(stall, pt[0] - from[0]); }
      const start = arr.find(pt => pt[1] > 0.5) || arr[0], end = arr[arr.length - 1], wall = (end[0] - start[0]) / 1000, media = end[1] - start[1];
      let behind = 0; for (const pt of arr) if (pt[0] >= start[0]) behind = Math.max(behind, (pt[0] - start[0]) / 1000 - (pt[1] - start[1]));
      arrival[name] = { stallMs: stall, behindS: Math.round(behind * 10) / 10, rate: Math.round(media / Math.max(1, wall) * 100) / 100 };
      console.log(name.padEnd(10), 'chegada: ritmo ' + arrival[name].rate + 'x do relógio · maior parada ' + stall + ' ms · até ' + arrival[name].behindS + ' s atrás');
    }
    for (const [name, aspect] of PLAT) {
      const parts = res[name];
      if (arrival[name]) { assert(arrival[name].stallMs <= 1500, name + ': a imagem não para de chegar (' + arrival[name].stallMs + ' ms parada)'); assert(arrival[name].behindS <= 3, name + ': a plataforma não fica atrás do tempo real (' + arrival[name].behindS + ' s)'); }
      assert.equal(parts.length, 1, name + ': uma conexão só, sem quedas (' + parts.length + ' partes)');
      const q = parts[0]; assert.equal(q.codec, 'h264'); assert(/aac/.test(q.audio || ''), name + ': áudio AAC');
      assert(q.fps >= 28, name + ': ao menos 28 q/s (' + q.fps + ')'); assert(q.gapMs <= 400, name + ': sem buraco longo (' + q.gapMs + ' ms)');
      assert(q.seconds >= LIVE_S - 2, name + ': cobre a live inteira (' + q.seconds + ' s)');
      assert.equal(q.h > q.w, aspect === '9:16', name + ': formato ' + aspect);
      // 0.53.1: CBR de verdade. Com a cena parada, o 16:9 chegava a 0,3 Mbit/s numa live de 6 (o YouTube avisava "não está recebendo
      // vídeo suficiente"). Agora o fluxo fica perto do bitrate escolhido, como no x264.
      assert.equal(q.decodeErrors, '', name + ': a imagem decodifica sem erro (o enchimento do H.264 é válido)');
      assert(q.mbps >= (q.h > q.w ? 3 : 4), name + ': fluxo constante perto do bitrate escolhido (' + q.mbps + ' Mbit/s)');
    }
    // 0.52: pela nuvem, o 9:16 do Instagram/TikTok é criado no Distribuidor (a mesa manda só o 16:9).
    if (NUVEM && PLAT.some(([, a]) => a === '9:16')) { console.log('distribuidor: ' + distLog.join(' | ')); assert(distLog.some(l => /9:16 criado na nuvem/.test(l)), '9:16 criado no Distribuidor'); }
    console.log('PASS: ' + PLAT.length + ' plataformas juntas, fluidas' + (NUVEM ? ' pelo Distribuidor Andrômeda' : '') + (UPLINK ? ' com ' + UPLINK + ' Mbit/s de envio' : '') + (process.env.CPU_LIMIT ? ', computador limitado a ' + process.env.CPU_LIMIT.split(',').length + ' núcleos' : ''));
  } finally { await browser.close(); server.kill(); dist?.close(); for (const x of Object.values(P)) { x.ended = true; x.child?.kill('SIGKILL'); } }
  process.exit(0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
