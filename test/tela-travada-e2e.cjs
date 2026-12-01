'use strict';
// LIVE COM A TELA DA MESA TRAVADA — reproduz o registro de 01/12 (notebook Intel UHD 620): com a live no ar, a tela principal
// da mesa ficou 14 a 20 s sem responder, nenhum pacote chegou ao serviço por 10 s e a transmissão caiu.
// Roteiro: mesa real (Chromium) → serviço → "YouTube" de teste (RTMP). Com a live no ar, a tela da mesa é travada de propósito
// por 15 s (laço ocupado na tela principal). Confere que:
//   - o vídeo vai do processo de vídeo (Worker) direto ao serviço (canal de dados), sem depender da tela;
//   - a live NÃO cai durante a trava e segue no ar depois;
//   - o YouTube de teste recebeu a live inteira, sem buraco, em 1920×1080 a 30 q/s com áudio.
// Precisa de Playwright (Chromium) e do FFmpeg do projeto; sem eles, o teste é pulado.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-travada-')), FREEZE_MS = Number(process.env.FREEZE_MS || 15000);

function probe(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) return null;
  const info = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr;
  const v = /Video: (\w+)[^\n]*?, (\d{3,4})x(\d{3,4})/.exec(info), a = /Audio: (\w+)/.exec(info);
  const out = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }).stdout;
  const tb = /#tb 0: (\d+)\/(\d+)/.exec(out) || [0, 1, 1000], pts = out.split('\n').filter(l => /^\d/.test(l)).map(l => Number(l.split(',')[2]) * Number(tb[1]) / Number(tb[2]));
  let gap = 0; for (let i = 1; i < pts.length; i++) gap = Math.max(gap, pts[i] - pts[i - 1]);
  const seconds = pts.length > 1 ? pts[pts.length - 1] - pts[0] : 0;
  return { codec: v?.[1], w: Number(v?.[2]), h: Number(v?.[3]), audio: a?.[1] || null, frames: pts.length, seconds: Math.round(seconds * 10) / 10, fps: seconds > 0 ? Math.round((pts.length - 1) / seconds * 10) / 10 : 0, maiorBuracoMs: Math.round(gap * 1000) };
}

(async () => {
  const files = []; let rx = null, ended = false, n = 0;
  const listen = () => { if (ended) return; const file = path.join(work, 'youtube-' + n++ + '.flv'); files.push(file); rx = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19621/live2/yt-chave', '-c', 'copy', '-f', 'flv', file], { stdio: 'ignore' }); rx.on('exit', () => setTimeout(listen, 300)); };
  listen();
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = [], errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: Number(process.env.VW || 1500), height: Number(process.env.VH || 1100) } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
    await p.evaluate(() => { const c = document.querySelector('.dest'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), 'YouTube'); set(ins[0], 'rtmp://127.0.0.1:19621/live2'); set(ins[1], 'yt-chave'); });
    await p.click('.tx-mode button[data-mode=stream]').catch(() => {}); await p.waitForTimeout(500);
    const t0 = Date.now();
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 90000, 'live no ar');
    await until(() => p.evaluate(() => /no ar/i.test(document.querySelector('.dest .dest-state')?.textContent || '')), 45000, 'YouTube no ar');
    const motor = await p.evaluate(() => ({ engine: liveTx.engine, direct: !!liveTx.direct, light: !!window.andromedaLight }));
    report.push('no ar em ' + Math.round((Date.now() - t0) / 1000) + ' s · motor ' + motor.engine + ' · canal direto do Worker: ' + (motor.direct ? 'sim' : 'NÃO') + (motor.light ? ' · modo leve' : ''));
    // Modo leve (computador no limite): a mesa compõe 15 imagens novas por segundo; a saída continua 30 q/s.
    const composed = await p.evaluate(async () => { window.andromedaLight = true; await new Promise(r => setTimeout(r, 1000)); const f0 = window.andromedaProgramFrames, t0 = performance.now(); await new Promise(r => setTimeout(r, 4000)); return (window.andromedaProgramFrames - f0) * 1000 / (performance.now() - t0); });
    report.push('modo leve: mesa compondo ' + composed.toFixed(1) + ' imagens/s');
    assert(composed >= 12 && composed <= 17, 'modo leve compõe ~15 imagens por segundo (medido ' + composed.toFixed(1) + ')');
    await wait(1000);
    // A tela da mesa trava (como no notebook do registro): nada roda na tela principal durante FREEZE_MS.
    const frozeAt = Date.now();
    await p.evaluate(ms => { const end = performance.now() + ms; while (performance.now() < end) { /* tela principal presa */ } }, FREEZE_MS);
    report.push('tela da mesa travada por ' + Math.round((Date.now() - frozeAt) / 1000) + ' s');
    await wait(8000);
    const after = await p.evaluate(() => ({ phase: liveTx.phase, state: document.querySelector('.dest .dest-state')?.textContent.trim() }));
    report.push('depois da trava: envio ' + after.phase + ' · YouTube ' + after.state);
    if (process.env.SHOT) { await p.click('[data-page="operation"]'); await p.waitForTimeout(800); await p.screenshot({ path: path.join(process.env.SHOT, 'no-ar-operacao.png') }); await p.click('[data-page="transmission"]'); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(process.env.SHOT, 'no-ar-transmissao.png') }); }
    const svc = fs.readFileSync(path.join(work, 'servico.log'), 'utf8');
    if (motor.engine === 'native') assert(motor.direct, 'o vídeo vai do Worker direto ao serviço');
    assert.equal(after.phase, 'sending', 'a live seguiu no ar depois de a tela travar');
    assert(!/parou de entregar pacotes/.test(svc), 'o serviço não ficou sem pacotes durante a trava');
    const liveSeconds = (Date.now() - t0) / 1000;
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada');
    await wait(3000); ended = true; rx.kill('SIGINT'); await wait(1500);
    const parts = files.map(probe).filter(Boolean);
    for (const x of parts) report.push('YouTube recebeu: ' + x.codec + ' ' + x.w + '×' + x.h + ' ' + x.fps + ' q/s ' + x.seconds + ' s · áudio ' + x.audio + ' · maior buraco ' + x.maiorBuracoMs + ' ms');
    const main = parts.filter(x => x.seconds > 3);
    assert.equal(main.length, 1, 'uma conexão só com o YouTube (não caiu e voltou)');
    const x = main[0];
    assert.equal(x.codec, 'h264'); assert.deepEqual([x.w, x.h], [1920, 1080]); assert(/aac/.test(x.audio || ''), 'áudio AAC');
    assert(x.fps >= 29 && x.fps <= 31, '30 q/s (medido ' + x.fps + ')');
    assert(x.maiorBuracoMs <= 500, 'sem buraco na imagem durante a trava (maior ' + x.maiorBuracoMs + ' ms)');
    assert(x.seconds >= liveSeconds - 20, 'live inteira (' + x.seconds + ' de ' + Math.round(liveSeconds) + ' s)');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), [], 'sem erros na mesa');
    console.log(report.join('\n'));
    console.log('PASS: tela da mesa travada ' + Math.round(FREEZE_MS / 1000) + ' s com a live no ar — a transmissão seguiu, sem buraco, 1080p a 30 q/s');
  } catch (e) {
    console.log(report.join('\n')); console.log('SERVIÇO (fim do registro):\n' + fs.readFileSync(path.join(work, 'servico.log'), 'utf8').split('\n').slice(-30).join('\n'));
    throw e;
  } finally {
    ended = true; await browser.close(); server.kill(); rx?.kill('SIGINT');
    if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
