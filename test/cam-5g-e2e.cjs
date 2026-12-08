'use strict';
// 0.45.4: câmera no 5G chega na mesa. No 5G a operadora põe o celular atrás de um endereço compartilhado (CGNAT) e a ligação direta
// (WebRTC) com a mesa não abre; no Wi-Fi da mesa abre. Aqui a ligação direta é bloqueada de propósito e a imagem e o som precisam
// chegar pelo mesmo ponto de encontro do link do GitHub (página servida de docs/).
// 0.45.3: Andrômeda Cam aberta com o celular EM PÉ já sai vertical (sem precisar girar), e o canal de contato mesa ↔ celular:
// recado escrito do DTV (botão MSG na câmera do multiview) aparece no celular, o operador responde com um toque e a resposta
// volta para a câmera na mesa; FALAR (segurar) abre a voz do DTV só para aquela câmera e o celular mostra "DTV FALANDO".
// Mesmo caminho real dos convites: página do "GitHub" (docs/) → ponto de encontro → mesa.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const K4 = process.env.CAM_5G_4K === '1';
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3291, '127.0.0.1', r));
  const rede = await startRede({ port: 34894, bind: '127.0.0.1', turnSecret: 'n'.repeat(40), turnPort: 34895, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34894/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-5g-'));
  const bridge = createBridge({ port: 3290, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3290/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3290/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async K4 => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: K4 ? { width: 3840, height: 2160, fps: 30, bitrate: 16 } : { width: 1920, height: 1080, fps: 30, bitrate: 4 } }) })).json(); }, K4);
    // "5G": a ligação direta celular ↔ mesa nunca abre (CGNAT da operadora + roteador fechado). Só o ponto de encontro passa.
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 900, height: 500 } });
    await camCtx.addInitScript(b => {
      window.ANDROMEDA_RELAY = b;
      const Real = window.RTCPeerConnection;
      window.RTCPeerConnection = function (cfg) { return new Real({ ...(cfg || {}), iceServers: [], iceTransportPolicy: 'relay' }); };
      window.RTCPeerConnection.prototype = Real.prototype;
    }, brokers);
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3291/')); await cam.waitForTimeout(1200);
    await cam.click('#start');
    // Imagem chegando na mesa sem ligação direta.
    const frames = () => desk.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? [el.videoWidth, el.videoHeight, !!media[0].cloud] : null; });
    await until(async () => { const f = await frames(); return f && f[2]; }, 45000, 'imagem do "5G" na mesa pelo ponto de encontro');
    assert.equal(await desk.evaluate(() => camDesk.peers.get('0:media')?.pc.connectionState === 'connected'), false, 'ligação direta continuou fechada (é mesmo o caminho alternativo)');
    const a = await desk.evaluate(() => window.andromedaNuvem.stats(0).frames); await wait(3000);
    const st = await desk.evaluate(() => window.andromedaNuvem.stats(0));
    const fps = (st.frames - a) / 3;
    assert.ok(fps >= 10, 'imagem em movimento contínuo (' + fps.toFixed(1) + ' quadros/s)');
    // 0.45.5: estável — durante 8 s a câmera não pisca DESLIGADA nem perde o quadro (amostra a cada 200 ms).
    const flaps = await desk.evaluate(async () => { let bad = 0; for (let i = 0; i < 40; i++) { if (cams[0].conn === false || !media[0]?.element?.videoWidth) { bad++; window.__flap = (window.__flap || []).concat([[i, cams[0].conn, media[0]?.element?.videoWidth, media[0]?.cloud]]); } await new Promise(r => setTimeout(r, 200)); } return bad; });
    assert.equal(flaps, 0, 'câmera estável no 5G, sem DESLIGADA ' + JSON.stringify(await desk.evaluate(() => window.__flap)));
    // 0.45.5: convite em 1080p → no caminho do 5G a imagem chega em 1080p (não mais 720p).
    const big = await desk.evaluate(() => { const s = window.andromedaNuvem.stats(0); return Math.min(s.w, s.h); });
    assert.ok(big >= 1080, 'imagem do 5G em 1080p (lado menor ' + big + ')');
    // 4K pedido (CAM_5G_4K=1): começa em 1080p e sobe sozinho para 4K quando a rede aguenta.
    if (K4) { await until(async () => (await desk.evaluate(() => { const s = window.andromedaNuvem.stats(0); return Math.min(s.w, s.h); })) >= 2160, 120000, 'subir para 4K'); await wait(3000); const s4 = await desk.evaluate(() => window.andromedaNuvem.stats(0)); console.log('4K pelo ponto de encontro: ' + s4.w + '×' + s4.h + ' ' + s4.codec); }
    // O quadro que chega é a imagem da câmera (não preto): mede o brilho num canvas.
    const lit = await desk.evaluate(() => { const v = media[0].element, c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d'); x.drawImage(v, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; });
    assert.ok(lit > 10, 'imagem com conteúdo (brilho médio ' + lit.toFixed(0) + ')');
    // Som do celular chega no Mixer em OFF (0.48); o operador liga.
    const level = () => desk.evaluate(() => { const n = audioMixer.nodes.get(0); if (!n) return 0; const b = new Float32Array(n.analyser.fftSize); n.analyser.getFloatTimeDomainData(b); let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p; });
    await until(async () => !!(await desk.evaluate(() => audioMixer.nodes.get(0))), 30000, 'canal do "5G" no Mixer');
    assert.equal(await desk.evaluate(() => audioMixer.settings[0].mode), 'off', 'áudio da câmera chega desligado');
    await desk.evaluate(() => { audioMixer.settings[0].mode = 'on'; });
    await until(async () => (await level()) > 0.01, 30000, 'som do "5G" no Mixer depois de o operador ligar');
    // No AR: a câmera vai para o PGM normalmente.
    await desk.evaluate(() => { select('prv', 0); }); await desk.keyboard.press('Space'); await wait(800);
    assert.equal(await desk.evaluate(() => state.pgm), 0, 'câmera do 5G no AR');
    // Recado do DTV continua funcionando pelo mesmo caminho.
    await desk.evaluate(() => window.andromedaContato.send(0, 'TESTE 5G'));
    await until(async () => (await cam.textContent('#dtvNoteText')) === 'TESTE 5G', 15000, 'recado no celular');
    const rate = await cam.textContent('#stats');
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: "5G" sem ligação direta: imagem ' + st.w + '×' + st.h + ' ' + st.codec + ' a ' + fps.toFixed(1) + ' qps (' + st.kbps + ' kbps) e som chegando na mesa pelo ponto de encontro; câmera no AR; recado ok. Celular mostra: ' + rate);
  } catch (e) {
    console.error('FALHOU', e.message, errors);
    for (const pg of browser.contexts().flatMap(c => c.pages())) console.error('  página', pg.url().slice(0, 40), await pg.evaluate(() => JSON.stringify({ status: document.querySelector('#status')?.textContent, cloud: typeof cloud !== 'undefined' ? { aud: !!cloud.audio, aenc: cloud.audio?.aenc?.state, camac: cam.ac?.state, on: cloud.on, sent: cloud.sent, frame: cloud.frame, drops: cloud.drops, codec: cloud.config?.codec } : null, nuvem: window.andromedaNuvem ? [...window.andromedaNuvem.slots.values()].map(st => ({ frames: st.frames, bytes: st.bytes, needKey: st.needKey, dec: st.decoder?.state, q: st.decoder?.decodeQueueSize, parts: st.parts.size, last: st.lastVid, codec: st.codec, vw: st.el?.videoWidth, aIn: st.audioIn, peak: st.peak, lvl: (() => { const n = audioMixer.nodes.get(st.slot); if (!n) return -1; const b = new Float32Array(n.analyser.fftSize); n.analyser.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)); })(), nstream: audioMixer.nodes.get(st.slot)?.stream === st.stream, ac: st.ac?.state, mode: audioMixer.settings[st.slot]?.mode, node: !!audioMixer.nodes.get(st.slot), mctx: audioMixer.context?.state, cloud: !!media[st.slot]?.cloud, same: media[st.slot]?.element === st.el })) : null, pc: typeof cam !== 'undefined' ? cam.pcs?.get?.('media')?.pc?.connectionState : null })).catch(x => x.message));
    process.exitCode = 1;
  }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
