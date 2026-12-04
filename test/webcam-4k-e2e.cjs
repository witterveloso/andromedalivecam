'use strict';
// 0.45.1: "Usar webcam" abre na capacidade real da webcam (4K → escolha 1080p/4K), com o áudio dela no Mixer de áudio.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const port = 3298, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }), errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + 'api/session')).ok) break; } catch { /* subindo */ } await wait(100); }
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['camera', 'microphone'] }), p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    assert.equal(await p.evaluate(() => typeof andromedaWebcam), 'object', 'módulo da webcam carregado');
    // Regra de tamanho: 4K só com webcam 4K e escolha 4K; senão o máximo até 1080p.
    assert.deepEqual(await p.evaluate(() => [andromedaWebcam.target({ w: 3840, h: 2160, can4k: true }, '4k'), andromedaWebcam.target({ w: 3840, h: 2160, can4k: true }, '1080'), andromedaWebcam.target({ w: 1280, h: 720, can4k: false }, '4k'), andromedaWebcam.target({ w: 1920, h: 1080, can4k: false }, '4k')]),
      [[3840, 2160], [1920, 1080], [1280, 720], [1920, 1080]]);
    await p.evaluate(() => andromedaWebcam.open(0)); await p.waitForTimeout(1500);
    const st = await p.evaluate(() => { const m = media[0], v = m.element.srcObject.getVideoTracks()[0]; return { webcam: m.webcam, audio: m.element.srcObject.getAudioTracks().length, set: v.getSettings(), cap: m.webcamCap, status: document.querySelector('#mediaRow0 .media-status').textContent, hidden: document.querySelector('#mediaRow0 .webcam-res').hidden, ec: m.element.srcObject.getAudioTracks()[0]?.getSettings().echoCancellation }; });
    console.log(JSON.stringify(st));
    assert.equal(st.webcam, true); assert.equal(st.audio, 1, 'áudio da webcam junto'); assert.equal(st.ec, false, 'sem filtro de chamada no áudio');
    assert(st.set.height >= 720, 'não abre em 480p: ' + st.set.height);
    assert.match(st.status, /Webcam local · \d+×\d+/); assert.match(st.status, /no Mixer/);
    assert.equal(st.hidden, !st.cap.can4k, 'escolha 1080p/4K só para webcam 4K');
    if (st.cap.can4k) {
      assert.equal(st.set.height, 1080, '4K começa em 1080p');
      await p.selectOption('#mediaRow0 .webcam-res', '4k').catch(async () => { await p.evaluate(() => andromedaWebcam.setResolution(0, '4k')); });
      await p.waitForTimeout(800);
      assert.equal(await p.evaluate(() => media[0].element.srcObject.getVideoTracks()[0].getSettings().height), 2160, 'troca para 4K na hora');
      assert.match(await p.textContent('#mediaRow0 .media-status'), /3840×2160 \(4K\)/);
    }
    // O áudio da webcam aparece no Mixer de áudio (o canal da câmera recebe o som).
    await p.evaluate(() => { audioMixer.ensure?.(); audioMixer.scan?.(); });
    const node = await p.evaluate(() => !!audioMixer.nodes?.get(0));
    assert.equal(node, true, 'áudio da webcam no Mixer de áudio');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: webcam em ' + st.set.width + '×' + st.set.height + ' com áudio sem filtros' + (st.cap.can4k ? ', 1080p ↔ 4K na hora' : ''));
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.close?.(); process.exit(process.exitCode || 0); }
})();
