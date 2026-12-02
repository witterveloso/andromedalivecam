'use strict';
// CONEXÃO RÁPIDA (0.37.3): tempo entre clicar em TRANSMITIR e o destino aparecer NO AR, mesa real (Chromium) + serviço + "plataforma" RTMP local.
// A 1ª live paga o teste do computador; a 2ª (teste lembrado por 24 h) tem de ser bem mais rápida. Confere também que o som chega à plataforma.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'conexao-'));
(async () => {
  const files = []; let rx = null, ended = false, n = 0;
  const listen = () => { if (ended) return; const f = path.join(work, 'p-' + n++ + '.flv'); files.push(f); rx = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19631/live2/chave', '-c', 'copy', '-f', 'flv', f], { stdio: 'ignore' }); rx.on('exit', () => setTimeout(listen, 150)); };
  listen();
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
    await p.evaluate(() => { const c = document.querySelector('.dest'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), 'Plataforma'); set(ins[0], 'rtmp://127.0.0.1:19631/live2'); set(ins[1], 'chave'); });
    const onAir = () => p.evaluate(() => /no ar/i.test(document.querySelector('.dest .dest-state')?.textContent || ''));
    const times = [];
    for (const round of [1, 2]) {
      const t0 = Date.now(); await p.click('#transmitYouTube');
      await until(onAir, 90000, 'plataforma no ar (live ' + round + ')'); times.push((Date.now() - t0) / 1000);
      await wait(2500);
      await p.click('#transmitYouTube'); await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada'); await wait(1200);
    }
    ended = true; rx.kill('SIGINT'); await wait(1000);
    console.log('1ª live (com teste do computador): ' + times[0].toFixed(1) + ' s no ar · 2ª live (teste lembrado): ' + times[1].toFixed(1) + ' s no ar');
    const last = files.filter(f => fs.existsSync(f) && fs.statSync(f).size > 5000).pop();
    const info = spawnSync(ffmpeg, ['-hide_banner', '-i', last], { encoding: 'utf8' }).stderr;
    assert(/Audio: aac/.test(info) && /Video: h264/.test(info), 'a plataforma recebeu imagem H.264 e som AAC');
    assert(times[1] <= times[0] - 2.5, 'a 2ª live entra no ar bem mais rápido (' + times[1].toFixed(1) + ' s contra ' + times[0].toFixed(1) + ' s)');
    assert(times[1] <= 6, 'a 2ª live entra no ar em até 6 s (' + times[1].toFixed(1) + ' s)');
    console.log('PASS: conexão rápida');
  } finally { ended = true; await browser.close(); server.kill(); rx?.kill('SIGINT'); fs.rmSync(work, { recursive: true, force: true }); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
