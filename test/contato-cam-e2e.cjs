'use strict';
// 0.45.3: Andrômeda Cam aberta com o celular EM PÉ já sai vertical (sem precisar girar), e o canal de contato mesa ↔ celular:
// recado escrito do DTV (botão MSG na câmera do multiview) aparece no celular, o operador responde com um toque e a resposta
// volta para a câmera na mesa; FALAR (segurar) abre a voz do DTV só para aquela câmera e o celular mostra "DTV FALANDO".
// Mesmo caminho real dos convites: página do "GitHub" (docs/) → ponto de encontro → mesa.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { startRede } = require('../andromeda-rede.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
(async () => {
  const github = http.createServer((req, res) => { let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html'; const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); });
  await new Promise(r => github.listen(3293, '127.0.0.1', r));
  const rede = await startRede({ port: 34892, bind: '127.0.0.1', turnSecret: 'c'.repeat(40), turnPort: 34893, publicIp: '127.0.0.1', onEvent: () => {} });
  const brokers = ['ws://127.0.0.1:34892/mqtt'], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contato-cam-'));
  const bridge = createBridge({ port: 3292, lanPort: 0, dataDir, relayBrokers: brokers, publicBrokers: brokers, audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3292/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const desk = await (await browser.newContext({ permissions: ['microphone'], viewport: { width: 1600, height: 1000 } })).newPage();
    desk.on('pageerror', e => errors.push('mesa: ' + e.message)); await desk.goto('http://localhost:3292/'); await desk.waitForTimeout(1500);
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 4 } }) })).json(); });
    // Celular EM PÉ (tela 430×900, orientação retrato) abrindo o link do convite.
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 430, height: 900 }, screen: { width: 430, height: 900 }, isMobile: true, hasTouch: true });
    await camCtx.addInitScript(b => { window.ANDROMEDA_RELAY = b; }, brokers);
    const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message));
    await cam.goto(inv.url.replace('https://witterveloso.github.io/andromedalivecam/', 'http://127.0.0.1:3293/')); await cam.waitForTimeout(1200);
    const portrait = await cam.evaluate(() => isPortrait());
    assert.equal(portrait, true, 'o app reconhece o celular em pé');
    await cam.click('#start');
    const frames = () => desk.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? [el.videoWidth, el.videoHeight] : null; });
    await until(async () => !!(await frames()), 40000, 'imagem da câmera na mesa');
    const local = await cam.evaluate(() => { const v = document.querySelector('#view'); return [v.videoWidth, v.videoHeight]; });
    assert.ok(local[1] > local[0], 'celular em pé captura vertical já na abertura: ' + local.join('×'));
    await until(async () => { const f = await frames(); return f && f[1] > f[0]; }, 20000, 'mesa recebendo a imagem vertical');
    const [w, h] = await frames();
    // A mesa mostra a vertical INTEIRA no monitor 16:9 (enquadramento automático, sem cortar).
    assert.equal(await desk.evaluate(() => window.andromedaStage.orientOf(0)), '9:16', 'mesa identifica a câmera como vertical');

    // 0.48: a câmera do multiview fica limpa (sem FALAR/MSG); recado e voz ficam no painel INTERCOM.
    assert.equal(await desk.$('#mvGrid > .mv-cell:nth-child(1) .cam-contact'), null, 'sem botões sobre a imagem da câmera');
    await desk.evaluate(() => document.querySelector('#ccOpen')?.closest('[hidden]')?.removeAttribute('hidden'));
    await until(async () => desk.evaluate(() => { const b = document.querySelector('#ccOpen'); return !!b && !b.disabled; }), 15000, 'botão RECADO no Intercom');
    await desk.evaluate(() => document.querySelector('#ccOpen').click());
    await desk.waitForSelector('.cam-contact-pop:not([hidden])');
    await desk.click('.cam-contact-pop .cc-quick button:has-text("VOCÊ ESTÁ NO AR")');
    await cam.waitForSelector('#dtvNote:not([hidden])', { timeout: 15000 });
    assert.equal(await cam.textContent('#dtvNoteText'), 'VOCÊ ESTÁ NO AR', 'recado do DTV no celular');
    await cam.click('#dtvNote [data-reply="PRONTO"]');
    await desk.waitForSelector('#mvGrid > .mv-cell:nth-child(1) > .cam-reply', { timeout: 15000 });
    assert.match(await desk.textContent('#mvGrid > .mv-cell:nth-child(1) > .cam-reply'), /PRONTO/, 'resposta do operador na câmera da mesa');
    assert.equal(await cam.isHidden('#dtvNote'), true, 'recado some depois da resposta');
    // Texto livre.
    await desk.fill('.cam-contact-pop .cc-text', 'Plano aberto no palco, por favor');
    await desk.press('.cam-contact-pop .cc-text', 'Enter');
    await until(async () => (await cam.textContent('#dtvNoteText')) === 'Plano aberto no palco, por favor', 15000, 'texto livre no celular');
    await cam.click('#dtvNote [data-reply="OK"]');
    await until(async () => /OK/.test(await desk.textContent('#mvGrid > .mv-cell:nth-child(1) > .cam-reply')), 15000, 'resposta OK');
    await desk.click('.cam-contact-pop .cc-close');

    // Voz: no Intercom, "Falar com" CAM 1 e segurar SEGURE PARA FALAR abre o microfone do DTV só para ela; o celular mostra DTV FALANDO.
    await until(async () => desk.evaluate(() => camDesk.peers.get('0:intercom')?.pc.connectionState === 'connected'), 30000, 'intercom conectado');
    await desk.evaluate(async () => { await document.querySelector('#dtvEnable').onclick?.(); const t = document.querySelector('#dtvTarget'); if (![...t.options].some(o => o.value === '0')) t.add(new Option('CAM 1', '0')); t.value = '0'; });
    await until(async () => desk.evaluate(() => !!camDesk.mic && !document.querySelector('#dtvTalk').disabled), 15000, 'microfone do DTV liberado');
    await desk.evaluate(() => setDtvTalk(true));
    await until(async () => desk.evaluate(() => camDesk.talking && camDesk.peers.get('0:intercom')?.txTrack?.enabled === true), 15000, 'DTV falando com a CAM 1');
    await cam.waitForSelector('#dtvTalking:not([hidden])', { timeout: 15000 });
    await desk.evaluate(() => setDtvTalk(false));
    await until(async () => desk.evaluate(() => !camDesk.talking && camDesk.peers.get('0:intercom')?.txTrack?.enabled === false), 5000, 'soltou: microfone do DTV fechado');
    assert.deepEqual(errors.filter(e => !/Failed to fetch|NetworkError/.test(e)), [], 'sem erros nas páginas');
    console.log('PASS: celular em pé abre vertical (' + local.join('×') + ' no celular, ' + w + '×' + h + ' na mesa); recado DTV → celular, resposta PRONTO/OK → mesa; Intercom fala só com a CAM 1 e o celular mostra DTV FALANDO');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); rede.close(); github.close(); process.exit(process.exitCode || 0); }
})();
