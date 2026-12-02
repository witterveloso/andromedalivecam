'use strict';
// LIVE RESILIENTE (auditoria 0.37.7): a live só termina quando o operador para.
// Mesa real (Chromium) → serviço → "YouTube" de teste. Com a live no ar pelo motor reserva (padrão):
//   1. o microfone adicional desconecta → a live continua e o microfone volta sozinho;
//   2. o envio acumula vídeo (computador sem fôlego) → a mesa esvazia, pede codificador novo e retoma; a live continua.
// Antes da auditoria, os dois casos tiravam a live do ar.
// (Cabeçalho herdado do ensaio da tela travada:)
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'live-resiliente-')), FREEZE_MS = Number(process.env.FREEZE_MS || 15000);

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
  const listen = () => { if (ended) return; const file = path.join(work, 'youtube-' + n++ + '.flv'); files.push(file); rx = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19631/live2/yt-chave', '-c', 'copy', '-f', 'flv', file], { stdio: 'ignore' }); rx.on('exit', () => setTimeout(listen, 300)); };
  listen();
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = [], errors = [], logs = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.exposeFunction('__log', t => logs.push(t));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    // Computador sem codificador de vídeo no navegador: a mesa usa o motor reserva (padrão).
    await p.evaluate(() => { window.AndromedaEngine = undefined; });
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
    await p.evaluate(() => { const c = document.querySelector('.dest'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), 'YouTube'); set(ins[0], 'rtmp://127.0.0.1:19631/live2'); set(ins[1], 'yt-chave'); });
    await p.click('.tx-mode button[data-mode=stream]').catch(() => {}); await p.waitForTimeout(500);
    await p.evaluate(() => { const s = document.querySelector('#txAudio'); s.value = 'mic'; s.dispatchEvent(new Event('change')); });
    // Tudo que a mesa escreve no registro da transmissão vira texto observável pelo ensaio.
    await p.evaluate(() => { const box = document.body; new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.textContent) window.__log(n.textContent); }).observe(box, { childList: true, subtree: true }); });
    const t0 = Date.now();
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 90000, 'live no ar');
    await until(() => p.evaluate(() => /no ar/i.test(document.querySelector('.dest .dest-state')?.textContent || '')), 45000, 'YouTube no ar');
    const motor = await p.evaluate(() => ({ engine: liveTx.engine, mic: !!liveTx.micStream }));
    report.push('no ar em ' + Math.round((Date.now() - t0) / 1000) + ' s · motor ' + motor.engine + ' · microfone adicional: ' + (motor.mic ? 'sim' : 'não'));
    assert.equal(motor.engine, 'webm', 'motor reserva (padrão) nesta live'); assert(motor.mic, 'microfone adicional ligado');
    await wait(3000);
    // 1. Microfone desconecta (cabo/USB/Bluetooth).
    await p.evaluate(() => liveTx.micStream.getAudioTracks()[0].dispatchEvent(new Event('ended')));
    await wait(1000);
    assert.equal(await p.evaluate(() => liveTx.phase), 'sending', 'microfone caiu e a live continuou');
    await until(() => logs.some(t => /Microfone de volta no ar/.test(t)), 15000, 'microfone voltou sozinho');
    report.push('microfone desconectado: live seguiu no ar; microfone voltou sozinho');
    await wait(3000);
    // 2. Acúmulo de vídeo no envio (computador não acompanhou).
    const before = await p.evaluate(() => liveTx.frames);
    await p.evaluate(() => { liveTx.pending = 64 * 1024 * 1024; });
    await until(() => logs.some(t => /Acúmulo de vídeo: o computador não acompanhou/.test(t)), 10000, 'acúmulo detectado');
    await wait(1500);
    assert.equal(await p.evaluate(() => liveTx.phase), 'sending', 'acúmulo e a live continuou');
    await until(() => p.evaluate(b => liveTx.frames > b + 120, before), 40000, 'quadros voltaram a sair depois da retomada');
    report.push('acúmulo de vídeo: mesa esvaziou o envio e retomou; quadros ' + before + ' → ' + await p.evaluate(() => liveTx.frames));
    await wait(4000);
    assert.equal(await p.evaluate(() => liveTx.phase), 'sending');
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada pelo operador');
    await wait(3000); ended = true; rx.kill('SIGINT'); await wait(1500);
    const parts = files.map(probe).filter(Boolean);
    for (const x of parts) report.push('YouTube recebeu: ' + x.codec + ' ' + x.w + '×' + x.h + ' ' + x.fps + ' q/s ' + x.seconds + ' s · áudio ' + x.audio + ' · maior buraco ' + x.maiorBuracoMs + ' ms');
    assert(parts.some(x => x.seconds > 5 && x.codec === 'h264' && x.w === 1920), 'o YouTube de teste recebeu a live');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), [], 'sem erros na mesa');
    console.log(report.join('\n'));
    console.log('PASS: live resiliente — microfone caiu e voltou, acúmulo de vídeo retomado, a live só terminou quando o operador parou');
  } catch (e) {
    console.log(report.join('\n')); console.log('REGISTRO DA MESA:\n' + logs.slice(-15).join('\n')); console.log('SERVIÇO (fim do registro):\n' + fs.readFileSync(path.join(work, 'servico.log'), 'utf8').split('\n').slice(-30).join('\n'));
    throw e;
  } finally {
    ended = true; await browser.close(); server.kill(); rx?.kill('SIGINT');
    if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
