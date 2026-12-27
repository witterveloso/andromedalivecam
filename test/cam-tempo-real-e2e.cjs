'use strict';
// 0.63: Andrômeda Cam em TEMPO REAL (autorizado pelo dono: "sem delay e nem lag"). A câmera mostra um relógio (código de blocos) e a
// mesa lê esse relógio na imagem que recebeu: a diferença é o atraso de verdade, do quadro capturado ao quadro na mesa.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const BITS = 22, LIMIT = Number(process.env.CAM_LAG_MS || 120);
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3289, '127.0.0.1', r));
  const rede = await startRede({ port: 34912, bind: '127.0.0.1', turnSecret: 'l'.repeat(40), turnPort: 34913, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34912/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-lag-'));
  const bridge = createBridge({ port: 3288, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3288/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3288/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 5 } }) })).json(); });
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 900, height: 500 } });
    await camCtx.addInitScript(([b, BITS]) => {
      window.ANDROMEDA_RELAY = b;
      // A "câmera" é um relógio: {BITS} blocos pretos/brancos com o instante da captura (ms), 1920×1080 a 30 q/s.
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async c => {
        const s = await real(c); if (!c || !c.video) return s;
        const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const g = cv.getContext('2d');
        const paint = () => { const t = Date.now() % (1 << BITS); g.fillStyle = '#808080'; g.fillRect(0, 0, 1920, 1080);
          for (let i = 0; i < BITS; i++) { g.fillStyle = (t >> i) & 1 ? '#fff' : '#000'; g.fillRect(40 + (i % 11) * 160, 300 + Math.floor(i / 11) * 240, 150, 220); } };
        paint(); setInterval(paint, 1000 / 60);
        const v = cv.captureStream(30).getVideoTracks()[0]; s.getVideoTracks().forEach(x => { s.removeTrack(x); x.stop(); }); s.addTrack(v); return s;
      };
    }, [brokers, BITS]);
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3289/')); await cam.waitForTimeout(1200);
    await cam.click('#start');
    await until(() => desk.evaluate(() => { const el = media[0]?.element; return !!(el && el.videoWidth >= 1280); }), 40000, 'imagem na mesa');
    await wait(4000); // passa a partida (o WebRTC acomoda a taxa)
    // A mesa lê o relógio em cada quadro novo que mostra, por 8 s.
    const r = await desk.evaluate(async BITS => {
      const el = media[0].element, cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const g = cv.getContext('2d', { willReadFrequently: true });
      const lags = []; let bad = 0; const end = performance.now() + 8000;
      await new Promise(done => { const step = () => { if (performance.now() > end) { done(); return; }
        const now = Date.now(); g.drawImage(el, 0, 0, 1920, 1080); let t = 0;
        for (let i = 0; i < BITS; i++) { const d = g.getImageData(40 + (i % 11) * 160 + 75, 300 + Math.floor(i / 11) * 240 + 110, 1, 1).data; const y = (d[0] + d[1] + d[2]) / 3; if (y > 90 && y < 165) { t = -1; break; } if (y >= 165) t |= 1 << i; }
        if (t < 0) bad++; else { let lag = (now % (1 << BITS)) - t; if (lag < -1000) lag += 1 << BITS; lags.push(lag); }
        el.requestVideoFrameCallback ? el.requestVideoFrameCallback(step) : requestAnimationFrame(step); }; step(); });
      let jb = 0; (await camDesk.peers.get('0:media').pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'video' && s.jitterBufferEmittedCount) jb = 1000 * s.jitterBufferDelay / s.jitterBufferEmittedCount; });
      lags.sort((a, b) => a - b); return { n: lags.length, bad, p50: lags[Math.floor(lags.length / 2)], p95: lags[Math.floor(lags.length * .95)], max: lags.at(-1), jb: Math.round(jb) };
    }, BITS);
    console.log('atraso câmera → mesa: mediana ' + r.p50 + ' ms · 95% ' + r.p95 + ' ms · pior ' + r.max + ' ms · buffer de chegada ' + r.jb + ' ms · ' + r.n + ' quadros lidos (' + r.bad + ' ilegíveis)');
    assert.ok(r.n > 100, 'quadros suficientes lidos na mesa (' + r.n + ')');
    assert.ok(r.p50 <= LIMIT, 'atraso mediano até ' + LIMIT + ' ms (' + r.p50 + ' ms)');
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: Andrômeda Cam em tempo real — ' + r.p50 + ' ms do quadro capturado ao quadro na mesa');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
