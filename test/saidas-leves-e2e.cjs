'use strict';
// SAÍDAS PARA PC FRACO (0.37.4): YouTube (16:9) + Instagram (9:16) ao mesmo tempo, com o computador limitado (CPU_LIMIT, ex.: "0,1" = 2 núcleos
// com taskset). Confere, em cada plataforma de teste: H.264, 30 q/s, sem buraco longo na imagem e som AAC. É o cenário do operador: o YouTube rodava bem
// e, ao ligar o Instagram, o rendimento caía e o vídeo travava.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(150); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'leves-')), LIVE_S = Number(process.env.LIVE_S || 40);
function probe(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) return null;
  const info = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr, v = /Video: (\w+)[^\n]*?, (\d{3,4})x(\d{3,4})/.exec(info), a = /Audio: (\w+)/.exec(info);
  const out = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }).stdout;
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(out) || [0, 1, 1000], pts = out.split('\n').filter(l => /^\d/.test(l)).map(l => Number(l.split(',')[2]) * Number(tb[1]) / Number(tb[2]));
  let gap = 0; for (let i = 1; i < pts.length; i++) gap = Math.max(gap, pts[i] - pts[i - 1]);
  const seconds = pts.length > 1 ? pts[pts.length - 1] - pts[0] : 0;
  return { codec: v?.[1], w: Number(v?.[2]), h: Number(v?.[3]), audio: a?.[1] || null, seconds: Math.round(seconds * 10) / 10, fps: seconds > 0 ? Math.round((pts.length - 1) / seconds * 10) / 10 : 0, gapMs: Math.round(gap * 1000) };
}
(async () => {
  const P = {}; for (const [name, port] of [['YouTube', 19641], ['Instagram', 19642]]) { P[name] = { files: [], n: 0 }; const go = () => { if (P[name].ended) return; const f = path.join(work, name + '-' + P[name].n++ + '.flv'); P[name].files.push(f); P[name].child = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:' + port + '/live2/chave', '-c', 'copy', '-f', 'flv', f], { stdio: 'ignore' }); P[name].child.on('exit', () => setTimeout(go, 150)); }; go(); }
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const limit = process.env.CPU_LIMIT ? ['taskset', '-c', process.env.CPU_LIMIT] : [];
  const server = spawn(limit[0] || process.execPath, [...limit.slice(1), ...(limit.length ? [process.execPath] : []), path.join(root, 'server.cjs')], { env, stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    for (const [i, [name, port, aspect]] of [['YouTube', 19641, '16:9'], ['Instagram', 19642, '9:16']].slice(0, process.env.ONLY_YT ? 1 : 2).entries()) {
      await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
      await p.evaluate(([i, name, port, aspect]) => { const c = document.querySelectorAll('.dest')[i], set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), name); set(ins[0], 'rtmp://127.0.0.1:' + port + '/live2'); set(ins[1], 'chave'); set(c.querySelector('.dest-aspect select'), aspect); }, [i, name, port, aspect]);
    }
    const REC = path.join(work, 'gravacao');
    if (process.env.REC_BOTH) { await p.click('.tx-mode button[data-mode=both]'); await p.fill('#recDir', REC); await p.dispatchEvent('#recDir', 'change'); await p.click('#recCheck'); await p.selectOption('#recFormats', 'both'); await p.waitForTimeout(600); }
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 120000, 'live no ar');
    await until(() => p.evaluate(() => [...document.querySelectorAll('.dest .dest-state')].every(s => /no ar/i.test(s.textContent))), 90000, 'as duas plataformas no ar');
    await wait(LIVE_S * 1000);
    const notices = await p.evaluate(() => [...document.querySelectorAll('#log li, .log-line, .events li')].map(l => l.textContent).filter(t => /9:16|leve|computador/i.test(t)).slice(-4));
    await p.click('#transmitYouTube'); await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'encerrada'); await wait(2500);
    for (const x of Object.values(P)) { x.ended = true; x.child.kill('SIGINT'); } await wait(1200);
    const res = {}; for (const [name, x] of Object.entries(P).filter(([n]) => !(process.env.ONLY_YT && n === 'Instagram'))) { const parts = x.files.map(probe).filter(Boolean).filter(q => q.seconds > 5); res[name] = parts[0]; console.log(name.padEnd(10), parts.length ? parts.map(q => q.codec + ' ' + q.w + '×' + q.h + ' ' + q.fps + ' q/s · ' + q.seconds + ' s · maior buraco ' + q.gapMs + ' ms · áudio ' + q.audio).join(' | ') : 'NADA RECEBIDO'); }
    if (notices.length) console.log('avisos da mesa:', notices.join(' || ').slice(0, 300));
    for (const [name, q] of Object.entries(res)) { assert(q, name + ' recebeu a live'); assert.equal(q.codec, 'h264'); assert(/aac/.test(q.audio || ''), name + ': áudio AAC'); assert(q.fps >= 28, name + ': ao menos 28 q/s (' + q.fps + ')'); assert(q.gapMs <= 400, name + ': sem buraco longo (' + q.gapMs + ' ms)'); }
    assert.equal(res.YouTube.w, 1920); if (!process.env.ONLY_YT) assert.equal(res.Instagram.h > res.Instagram.w, true);
    if (process.env.REC_BOTH) {
      const recs = fs.existsSync(REC) ? fs.readdirSync(REC).filter(f => /\.(mp4|mkv)$/.test(f)) : [];
      const info = recs.map(f => ({ f, q: probe(path.join(REC, f)) }));
      for (const { f, q } of info) console.log('Gravação ', f, q ? q.w + '×' + q.h + ' ' + q.fps + ' q/s ' + q.seconds + ' s · maior buraco ' + q.gapMs + ' ms · áudio ' + q.audio : 'ilegível');
      const h = info.find(x => x.q && x.q.w > x.q.h), v = info.find(x => x.q && x.q.h > x.q.w);
      assert(h && v, 'gravou os dois formatos ao mesmo tempo: ' + recs.join(', '));
      assert(Math.abs(h.q.seconds - v.q.seconds) < 4, 'as duas gravações cobrem a live inteira, juntas (' + h.q.seconds + ' s e ' + v.q.seconds + ' s)');
      assert(v.q.fps >= 28 && /aac/.test(v.q.audio || ''), 'gravação 9:16 a 30 q/s com som');
    }
    console.log('PASS: YouTube e Instagram juntos, fluidos' + (process.env.CPU_LIMIT ? ' com o computador limitado a ' + process.env.CPU_LIMIT.split(',').length + ' núcleos' : ''));
  } finally { for (const x of Object.values(P)) { x.ended = true; x.child?.kill('SIGINT'); } await browser.close(); server.kill(); fs.rmSync(work, { recursive: true, force: true }); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
