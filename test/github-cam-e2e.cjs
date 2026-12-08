'use strict';
// 0.45.2: a mesa recebe a câmera aberta pela PÁGINA DO GITHUB. A página é servida a partir de docs/ (o que o GitHub Pages publica),
// em outra origem, sem nenhuma ligação com a mesa além do ponto de encontro. Um ponto de encontro local faz o papel dos públicos
// (que este ambiente não alcança). Confere: imagem chegando, reabrir o mesmo link, mesa reiniciada com o convite salvo.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
(async () => {
  // "GitHub Pages": só arquivos estáticos de docs/.
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3297, '127.0.0.1', r));
  const rede = await startRede({ port: 34890, bind: '127.0.0.1', turnSecret: 'g'.repeat(40), turnPort: 34891, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34890/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'github-cam-'));
  const open = port => { const b = createBridge({ port, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); b.listen(); return b; };
  let bridge = open(3296);
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const deskAt = async port => { await until(async () => { try { return (await fetch('http://localhost:' + port + '/api/session')).ok; } catch { return false; } }, 15000, 'mesa'); const d = await (await browser.newContext({ permissions: ['microphone'] })).newPage(); d.on('pageerror', e => errors.push('mesa: ' + e.message)); await d.goto('http://localhost:' + port + '/'); await d.waitForTimeout(1500); return d; };
    let desk = await deskAt(3296);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1 — GitHub', profile: { width: 1280, height: 720, fps: 30, bitrate: 3 } }) })).json(); });
    assert.match(inv.url, /^https:\/\/witterveloso\.github\.io\/andromedalivecam\/#r=[0-9a-f]{48}$/, 'convite pelo link do GitHub: ' + inv.url);
    // O celular abre o link: mesma página, servida pelo "GitHub" local; os pontos de encontro da página = o ponto local.
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 430, height: 900 } });
    await camCtx.addInitScript(b => { window.ANDROMEDA_RELAY = b; }, brokers);
    const link = inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3297/');
    const join = async () => { const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message)); await cam.goto(link); await cam.waitForTimeout(1200); await cam.click('#start'); return cam; };
    const frames = d => d.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? el.videoWidth + 'x' + el.videoHeight : ''; });
    let cam = await join();
    await until(async () => (await desk.evaluate(() => !!cams[0].conn)) && !!(await frames(desk)), 40000, 'imagem da página do GitHub na mesa');
    const first = await frames(desk);
    // Áudio do celular (microfone do aparelho = ambiente; externo quando ligado) chega no Mixer DESLIGADO (0.48): o operador liga.
    const level = d => d.evaluate(() => { const n = audioMixer.nodes.get(0); if (!n) return 0; const a = new Float32Array(n.analyser.fftSize); n.analyser.getFloatTimeDomainData(a); let p = 0; for (const v of a) p = Math.max(p, Math.abs(v)); return p; });
    const heard = async (d, what) => { await until(async () => (await d.evaluate(() => audioMixer.settings[0].mode)) === 'on' && (await level(d)) > 0.01, 30000, what); };
    await until(async () => !!(await desk.evaluate(() => audioMixer.nodes.get(0))), 30000, 'canal da câmera no Mixer');
    assert.equal(await desk.evaluate(() => audioMixer.settings[0].mode), 'off', 'áudio da câmera chega em OFF');
    await desk.evaluate(() => { const sel = document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip) select')[0]; sel.value = 'on'; audioMixer.settings[0].mode = 'on'; window.andromedaAudioCanais?.touched.add(0); });
    await heard(desk, 'som da Andrômeda Cam no Mixer (operador ligou ON)');
    assert.equal(await cam.evaluate(() => location.origin), 'http://127.0.0.1:3297', 'a câmera está na página do "GitHub", não na mesa');
    // Reabrir o mesmo link (celular fechou a aba / trocou de rede).
    await cam.close(); cam = await join();
    await until(async () => !!(await frames(desk)) && await desk.evaluate(() => camDesk.peers.get('0:media')?.pc.connectionState === 'connected'), 40000, 'câmera de volta pelo mesmo link');
    await heard(desk, 'som de volta depois de reabrir o link (Mixer no fluxo novo)');
    // A mesa fecha e abre de novo: o convite salvo continua valendo e a mesa volta a escutar o ponto de encontro sozinha.
    await cam.close(); await desk.close(); bridge.shutdown(); await wait(500);
    bridge = open(3295); desk = await deskAt(3295);
    cam = await join();
    await until(async () => !!(await frames(desk)), 40000, 'mesma câmera depois de reabrir a mesa (convite salvo)');
    await desk.evaluate(() => { audioMixer.settings[0].mode = 'on'; });
    await heard(desk, 'som depois de reabrir a mesa');
    // Escolha do operador vale: canal em OFF continua OFF quando a câmera reconecta.
    await desk.evaluate(() => { const sel = document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip) select')[0]; sel.value = 'off'; audioMixer.settings[0].mode = 'off'; window.andromedaAudioCanais?.touched.add(0); });
    // A mesa troca para "Rede local" e volta: o link do GitHub segue funcionando sem convite novo.
    await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); const h = { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }; await fetch('/api/cam/mode', { method: 'POST', headers: h, body: JSON.stringify({ mode: 'gateway' }) }); await fetch('/api/cam/mode', { method: 'POST', headers: h, body: JSON.stringify({ mode: 'internet' }) }); });
    await cam.close(); cam = await join();
    await until(async () => !!(await frames(desk)) && await desk.evaluate(() => camDesk.peers.get('0:media')?.pc.connectionState === 'connected'), 40000, 'câmera depois de trocar o modo da mesa');
    assert.equal(await desk.evaluate(() => audioMixer.settings[0].mode), 'off', 'OFF escolhido pelo operador respeitado');
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: página do GitHub → ponto de encontro → mesa: imagem ' + first + ' e som no Mixer, reabriu o link, mesa reiniciada e troca de modo sem convite novo');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
