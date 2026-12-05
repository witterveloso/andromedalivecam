'use strict';
// 0.45.7: alta definição no Wi-Fi (ligação direta WebRTC). Convite 1080p: a imagem tem de chegar na mesa em 1920×1080 (não em
// 320×180 → 640×360 enquanto o WebRTC "descobre" a rede). Mesmo caminho real: link do GitHub → ponto de encontro → ligação direta.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3299, '127.0.0.1', r));
  const rede = await startRede({ port: 34902, bind: '127.0.0.1', turnSecret: 'h'.repeat(40), turnPort: 34903, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34902/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-hd-'));
  const bridge = createBridge({ port: 3298, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3298/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3298/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 5 } }) })).json(); });
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 900, height: 500 } });
    await camCtx.addInitScript(b => { window.ANDROMEDA_RELAY = b; }, brokers);
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3299/')); await cam.waitForTimeout(1200);
    await cam.click('#start');
    const size = () => desk.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? [el.videoWidth, el.videoHeight, !!media[0].cloud] : null; });
    await until(async () => !!(await size()), 40000, 'imagem na mesa');
    const t0 = Date.now(), seen = [];
    let hd = null;
    while (Date.now() - t0 < 6000) { const s = await size(); seen.push(s && s.slice(0, 2).join('×')); if (s && !s[2] && Math.min(s[0], s[1]) >= 1080) { hd = s; break; } await wait(500); }
    const steps = [...new Set(seen)].join(' → ');
    assert.ok(hd, 'imagem em 1080p pela ligação direta em até 6 s (recebido: ' + steps + ')');
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const fps = await desk.evaluate(async () => { const p = camDesk.peers.get('0:media'); const a = (await p.pc.getStats()); let f0 = 0; a.forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'video') f0 = r.framesDecoded; }); await new Promise(r => setTimeout(r, 3000)); const b = await p.pc.getStats(); let f1 = 0; b.forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'video') f1 = r.framesDecoded; }); return (f1 - f0) / 3; });
    assert.ok(fps >= 15, 'imagem em movimento (' + fps.toFixed(1) + ' qps)');
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: Wi-Fi (ligação direta) em alta definição: ' + hd[0] + '×' + hd[1] + ' em ' + secs + ' s, ' + fps.toFixed(1) + ' qps (passos: ' + steps + ')');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
