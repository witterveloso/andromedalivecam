'use strict';
// 0.53: os botões do painel Comandos só disparam com dois cliques (um clique sem querer não mexe no AR).
// Um clique só mostra "2 cliques" no botão; o botão direito abre os ajustes; dois toques na tela de toque também disparam.
// Mesa real no Chromium, com mouse e toque de verdade.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
(async () => {
  const port = 3291, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cmd2x-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    await until(async () => { try { return (await fetch(base + 'api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    const S = () => p.evaluate(() => ({ prv: state.prv, pgm: state.pgm, bars: andromedaRundown.BARS_SOURCE, black: andromedaRundown.black.on, cd: andromedaRundown.countdown.on, pop: !document.querySelector('.cmd-pop').hidden, popTitle: document.querySelector('.cmd-pop-title')?.textContent || '' }));
    const bars = '.cmd-btn[data-cmd="bars"]', black = '.cmd-btn[data-cmd="black"]', cd = '.cmd-btn[data-cmd="countdown"]';
    await until(async () => p.evaluate(s => !!document.querySelector(s)?.offsetParent, bars), 10000, 'botão BARRAS');
    const s0 = await S();

    // 1) Um clique só: nada muda, o botão avisa "2 cliques".
    await p.click(bars); await p.waitForTimeout(80);
    assert.equal(await p.locator(bars).getAttribute('data-hint'), '2 cliques', 'um clique mostra o aviso');
    const hint = await p.evaluate(s => getComputedStyle(document.querySelector(s), '::after').content, bars);
    assert.equal(hint, '"2 cliques"', 'o aviso aparece no botão');
    if (process.env.SHOT) await p.locator('[data-tool="bus"]').screenshot({ path: process.env.SHOT });
    await p.waitForTimeout(600);
    assert.equal((await S()).prv, s0.prv, 'um clique não leva as BARRAS ao PREVIEW');
    await p.waitForTimeout(1000);
    assert.equal(await p.locator(bars).getAttribute('data-hint'), null, 'o aviso some sozinho');

    // 2) Um clique em BLACK e logo outro em BARRAS não viram duplo clique (cada botão conta os seus).
    await p.click(black); await p.click(bars); await p.waitForTimeout(300);
    assert.equal((await S()).prv, s0.prv, 'cliques em botões diferentes não disparam');

    // 3) Dois cliques: BARRAS vão ao PREVIEW.
    await p.waitForTimeout(600);
    await p.dblclick(bars); await p.waitForTimeout(200);
    let s = await S();
    assert.equal(s.prv, s.bars, 'dois cliques levam as BARRAS ao PREVIEW');
    assert.equal(await p.locator(bars).getAttribute('data-prv'), 'true', 'o botão mostra que está no PREVIEW');
    assert.equal(s.pop, false, 'dois cliques não abrem os ajustes');

    // 4) Botão direito: abre os ajustes das BARRAS, sem disparar o comando e sem o menu do navegador.
    await p.click(bars, { button: 'right' }); await p.waitForTimeout(200);
    s = await S();
    assert(s.pop && /Barras/.test(s.popTitle), 'botão direito abre os ajustes das BARRAS');
    assert.equal(s.prv, s.bars, 'e não muda o PREVIEW');
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);

    // 5) Regressiva (direto no AR): um clique não entra, dois entram, dois saem.
    await p.click(cd); await p.waitForTimeout(500);
    assert.equal((await S()).cd, false, 'um clique não põe a regressiva no AR');
    await p.waitForTimeout(500); await p.dblclick(cd); await p.waitForTimeout(150);
    assert.equal((await S()).cd, true, 'dois cliques põem a regressiva no AR');
    await p.waitForTimeout(600); await p.dblclick(cd); await p.waitForTimeout(150);
    assert.equal((await S()).cd, false, 'dois cliques tiram a regressiva do AR');

    // 6) Os atalhos do teclado continuam na hora (um toque na tecla): F1 leva o BLACK ao PREVIEW, F7 põe a regressiva no AR.
    await p.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await p.keyboard.press('F7'); await p.waitForTimeout(150);
    assert.equal((await S()).cd, true, 'atalho F7 põe a regressiva no AR na hora');
    await p.keyboard.press('F7'); await p.waitForTimeout(150);
    assert.equal((await S()).cd, false);
    await p.keyboard.press('F1'); await p.waitForTimeout(200);
    assert.equal((await S()).prv, 10, 'atalho F1 leva o BLACK ao PREVIEW na hora');

    // 7) Tela de toque: um toque só não dispara; dois toques disparam.
    const t = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, hasTouch: true })).newPage();
    t.on('pageerror', e => errors.push(e.message));
    await t.goto(base); await t.waitForTimeout(2500);
    const prvT = () => t.evaluate(() => state.prv), barsT = await t.evaluate(() => andromedaRundown.BARS_SOURCE), before = await prvT();
    await t.tap(bars); await t.waitForTimeout(600);
    assert.equal(await prvT(), before, 'um toque não dispara');
    await t.waitForTimeout(500);
    await t.tap(bars); await t.waitForTimeout(90); await t.tap(bars); await t.waitForTimeout(250);
    assert.equal(await prvT(), barsT, 'dois toques levam as BARRAS ao PREVIEW');

    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: Comandos com dois cliques (um clique só avisa), botão direito abre os ajustes, teclado e atalhos na hora, dois toques na tela de toque');
  } finally { await browser.close(); bridge.close?.(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
