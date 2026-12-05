'use strict';
// 0.45.6: a mesa não alcança todos os mensageiros do ponto de encontro (log real: "Ponto de encontro indisponível" na mesa).
// O celular alcança os dois. A conversa (convite, "CAM 1 conectou") passa porque vai por todos; a imagem vai por um só e
// tem de ser um que a MESA também alcança. Aqui: mensageiro A só o celular alcança; B os dois. Ligação direta bloqueada (5G).
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3297, '127.0.0.1', r));
  const ra = await startRede({ port: 34896, bind: '127.0.0.1', turnSecret: 'a'.repeat(40), turnPort: 34897, publicIp: '127.0.0.1', onEvent: () => {} });
  const rb = await startRede({ port: 34898, bind: '127.0.0.1', turnSecret: 'b'.repeat(40), turnPort: 34899, publicIp: '127.0.0.1', onEvent: () => {} });
  // Mesa: [X, B], X fora do ar para ela (igual ao log: "Ponto de encontro indisponível"). Celular: [A, B], A só ele alcança.
  const A = 'ws://127.0.0.1:34896/mqtt', B = 'ws://127.0.0.1:34898/mqtt', X = 'ws://127.0.0.1:34900/mqtt', dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-msg-'));
  const bridge = createBridge({ port: 3296, lanPort: 0, dataDir, relayBrokers: [X, B], publicBrokers: [X, B], audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3296/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3296/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 5 } }) })).json(); });
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 900, height: 500 } });
    await camCtx.addInitScript(b => {
      window.ANDROMEDA_RELAY = b;
      const Real = window.RTCPeerConnection;
      window.RTCPeerConnection = function (cfg) { return new Real({ ...(cfg || {}), iceServers: [], iceTransportPolicy: 'relay' }); };
      window.RTCPeerConnection.prototype = Real.prototype;
    }, [A, B]);
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3297/')); await cam.waitForTimeout(1200);
    await cam.click('#start');
    await until(async () => desk.evaluate(() => (window.andromedaNuvem?.stats(0)?.frames || 0) > 30), 60000, 'imagem chegando na mesa pelo mensageiro que a mesa alcança');
    const used = await cam.evaluate(() => cam.channel.mediaBroker()?.url);
    assert.equal(used, B, 'imagem pelo mensageiro que a mesa também alcança');
    const flaps = await desk.evaluate(async () => { let bad = 0; for (let i = 0; i < 25; i++) { if (cams[0].conn === false || !media[0]?.element?.videoWidth) bad++; await new Promise(r => setTimeout(r, 200)); } return bad; });
    assert.equal(flaps, 0, 'câmera estável');
    const st = await desk.evaluate(() => window.andromedaNuvem.stats(0));
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: mesa sem acesso ao mensageiro A; imagem ' + st.w + '×' + st.h + ' chegou pelo B (' + st.frames + ' quadros), estável');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); ra.close(); rb.close(); github.close(); process.exit(process.exitCode || 0); }
})();
