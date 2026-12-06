'use strict';
// 0.47: celular EM PÉ → imagem EM PÉ na mesa, sem distorção, por qualquer caminho (Wi-Fi: ligação direta; 5G: retransmissão/ponto
// de encontro). A câmera de teste mostra um QUADRADO vermelho: na mesa (no monitor da câmera e no PGM) ele tem de continuar quadrado
// e a imagem tem de chegar em pé (altura > largura), inteira (o quadrado inteiro aparece).
// Uso: CAM_Y4M=retrato.y4m MODO=wifi|5g node test/cam-retrato-e2e.cjs  (retrato.y4m: ver test/sim-5g/README.md)
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const Y4M = process.env.CAM_Y4M; if (!Y4M || !fs.existsSync(Y4M)) { console.log('SKIP: defina CAM_Y4M (vídeo em pé com o quadrado vermelho)'); process.exit(0); }
const MODO = process.env.MODO === '5g' ? '5g' : 'wifi', SHOTS = process.env.SHOTS || '';
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json' };
// Caixa do vermelho puro num quadro (canvas ou vídeo), em pixels da origem.
const RED_BOX = (el, w, h) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(el, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const k = (y * w + i) * 4; if (d[k] > 170 && d[k + 1] < 90 && d[k + 2] < 90) { n++; if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return n < 30 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, x0, y0, x1, y1, W: w, H: h };
};
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream'); res.end(fs.readFileSync(file)); });
  await new Promise(r => github.listen(3297, '127.0.0.1', r));
  const rede = await startRede({ port: 34906, bind: '127.0.0.1', turnSecret: 'r'.repeat(40), turnPort: 34907, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34906/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-retrato-'));
  const bridge = createBridge({ port: 3296, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--use-file-for-fake-video-capture=' + Y4M] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3296/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'], viewport: { width: 1600, height: 900 } })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3296/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 5 } }) })).json(); });
    // Celular em pé de verdade: tela de iPhone em retrato, toque.
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await camCtx.addInitScript(({ b, five }) => {
      window.ANDROMEDA_RELAY = b;
      if (five) { const Real = window.RTCPeerConnection; window.RTCPeerConnection = function (cfg) { return new Real({ ...(cfg || {}), iceServers: [], iceTransportPolicy: 'relay' }); }; window.RTCPeerConnection.prototype = Real.prototype; }
    }, { b: brokers, five: MODO === '5g' });
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3297/')); await cam.waitForTimeout(1200);
    await cam.click('#start');
    // DIGITAL=1: zoom digital ligado no celular (a imagem passa pela placa de vídeo, como com estabilização ou cor manual).
    if (process.env.DIGITAL === '1') { await until(async () => cam.evaluate(() => !!window.AndromedaOptics?.setZoom && !!cam.stream), 20000, 'câmera aberta'); await cam.evaluate(() => window.AndromedaOptics.setZoom(1.2)); await until(async () => (await cam.evaluate(() => document.body.dataset.optics)) === 'digital', 10000, 'processamento digital ligado'); }
    const dims = () => desk.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? [el.videoWidth, el.videoHeight, !!media[0].cloud] : null; });
    await until(async () => { const d = await dims(); return d && (MODO === 'wifi' ? !d[2] : d[2]); }, 45000, 'imagem na mesa (' + MODO + ')');
    await wait(4000);
    const d = await dims();
    assert.ok(d[1] > d[0], 'imagem chega EM PÉ na mesa (' + d[0] + '×' + d[1] + ')');
    // Quadrado vermelho na imagem recebida: continua quadrado (sem esticar nem achatar) e inteiro.
    const src = await desk.evaluate(f => eval(f)(media[0].element, media[0].element.videoWidth / 4 | 0, media[0].element.videoHeight / 4 | 0), RED_BOX.toString());
    assert.ok(src, 'quadrado visível na imagem recebida');
    const srcRatio = src.w / src.h; assert.ok(Math.abs(srcRatio - 1) < 0.08, 'quadrado continua quadrado na imagem recebida (' + src.w + '×' + src.h + ')');
    // No AR (PGM): também quadrado e inteiro.
    // Produção vertical (Instagram/TikTok): PGM em pé, 1080×1920.
    if (process.env.PROD === '9:16') { await desk.evaluate(() => document.querySelector('[data-production="9:16"]').click()); await wait(800); }
    await desk.evaluate(() => { select('prv', 0); }); await desk.keyboard.press('Space'); await wait(1500);
    assert.equal(await desk.evaluate(() => state.pgm), 0, 'câmera no AR');
    const pgm = await desk.evaluate(f => { const c = programOutput; return eval(f)(c, c.width, c.height); }, RED_BOX.toString());
    assert.ok(pgm, 'quadrado visível no PGM');
    assert.ok(Math.abs(pgm.w / pgm.h - 1) < 0.08, 'quadrado continua quadrado no PGM (' + pgm.w + '×' + pgm.h + ' de ' + pgm.W + '×' + pgm.H + ')');
    assert.ok(pgm.x0 > 0 && pgm.y0 > 0 && pgm.x1 < pgm.W - 1 && pgm.y1 < pgm.H - 1, 'quadrado inteiro no PGM');
    // Girar o celular no meio: deitado → a mesa recebe deitado, sem distorção.
    if (SHOTS) { await desk.screenshot({ path: path.join(SHOTS, 'mesa-' + MODO + (process.env.PROD ? '-v' : '') + '.png') }); await cam.screenshot({ path: path.join(SHOTS, 'celular-' + MODO + '.png') }); }
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: celular em pé (' + MODO + '): imagem ' + d[0] + '×' + d[1] + ' em pé; quadrado ' + src.w + '×' + src.h + ' na imagem e ' + pgm.w + '×' + pgm.h + ' no PGM (' + pgm.W + '×' + pgm.H + '), sem distorção');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
