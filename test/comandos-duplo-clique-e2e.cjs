'use strict';
// 0.58.1 (a pedido do operador; substitui a regra da 0.53): nos Comandos, UM clique põe no AR / tira do AR e DOIS cliques abrem os
// ajustes do comando, inclusive na TRILHA. O duplo clique não liga e desliga o comando. Botão direito também abre os ajustes;
// teclado e atalhos na hora; ESC sempre volta para a Operação (0.58.1); na tela de toque, um toque dispara e dois toques abrem os ajustes.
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

    const trilha = '.cmd-btn[data-cmd="trilha"]', TRL = () => p.evaluate(() => { const t = andromedaRundown.trilha.info(); return !!(t.on || t.state === 'in'); });
    const closePop = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(150); };

    // 1) Um clique: BARRAS vão ao PREVIEW (depois da janela do duplo clique), sem abrir os ajustes.
    await p.click(bars); await p.waitForTimeout(500);
    let s = await S();
    assert.equal(s.prv, s.bars, 'um clique leva as BARRAS ao PREVIEW');
    assert.equal(await p.locator(bars).getAttribute('data-prv'), 'true', 'o botão mostra que está no PREVIEW');
    assert.equal(s.pop, false, 'um clique não abre os ajustes');
    if (process.env.SHOT) await p.locator('[data-tool="bus"]').screenshot({ path: process.env.SHOT });

    // 2) Dois cliques: abrem os ajustes das BARRAS e NÃO mexem no PREVIEW (o primeiro clique não chega a disparar).
    await p.keyboard.press('F1'); await p.waitForTimeout(200); // BLACK no PREVIEW, para ver que as BARRAS não voltam
    await p.dblclick(bars); await p.waitForTimeout(500);
    s = await S();
    assert(s.pop && /Barras/.test(s.popTitle), 'dois cliques abrem os ajustes das BARRAS: ' + s.popTitle);
    assert.equal(s.prv, 10, 'dois cliques não levam as BARRAS ao PREVIEW');
    await closePop();

    // 3) Botão direito: também abre os ajustes, sem disparar o comando.
    await p.click(bars, { button: 'right' }); await p.waitForTimeout(500);
    s = await S();
    assert(s.pop && /Barras/.test(s.popTitle), 'botão direito abre os ajustes das BARRAS');
    assert.equal(s.prv, 10, 'e não muda o PREVIEW');
    await closePop();

    // 4) Regressiva (direto no AR): um clique entra, outro clique sai; dois cliques abrem os ajustes sem pôr no AR.
    await p.click(cd); await p.waitForTimeout(500);
    assert.equal((await S()).cd, true, 'um clique põe a regressiva no AR');
    await p.click(cd); await p.waitForTimeout(500);
    assert.equal((await S()).cd, false, 'outro clique tira a regressiva do AR');
    await p.dblclick(cd); await p.waitForTimeout(500);
    s = await S();
    assert.equal(s.cd, false, 'dois cliques não põem a regressiva no AR');
    assert(s.pop || await p.evaluate(() => document.querySelector('[data-page="ajuste"]')?.getAttribute('aria-pressed') === 'true' || !!document.querySelector('.ajuste-page:not([hidden])')), 'dois cliques abrem o ajuste da regressiva');
    await closePop(); await p.click('[data-page="operation"]').catch(() => {}); await p.waitForTimeout(300);

    // 5) TRILHA: dois cliques abrem os ajustes da trilha sem tocar; um clique liga a trilha.
    await until(async () => p.evaluate(s => !!document.querySelector(s)?.offsetParent, trilha), 10000, 'botão TRILHA');
    const trl0 = await TRL();
    await p.dblclick(trilha); await p.waitForTimeout(500);
    assert.equal(await TRL(), trl0, 'dois cliques não ligam nem desligam a trilha');
    const opened = await p.evaluate(() => !document.querySelector('.cmd-pop').hidden || !!document.querySelector('.dock-panel[data-tool="trilha"].drawer-active, .dock-panel[data-tool="trilha"]:not([hidden]) .trilha-panel'));
    assert.ok(opened, 'dois cliques abrem os ajustes da TRILHA');
    await closePop(); await p.click('[data-page="operation"]').catch(() => {}); await p.waitForTimeout(300);
    const runs = await p.evaluate(() => { const t = andromedaRundown.trilha, orig = t.toggle; let n = 0; t.toggle = (...a) => { n++; return orig.apply(t, a); }; window.__trlRuns = () => n; return 0; });
    await p.click(trilha); await p.waitForTimeout(500);
    assert.equal(await p.evaluate(() => window.__trlRuns()), runs + 1, 'um clique dispara a TRILHA (uma vez)');

    // 6) Os atalhos do teclado continuam na hora (um toque na tecla): F1 leva o BLACK ao PREVIEW, F7 põe a regressiva no AR.
    await p.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await p.keyboard.press('F7'); await p.waitForTimeout(150);
    assert.equal((await S()).cd, true, 'atalho F7 põe a regressiva no AR na hora');
    await p.keyboard.press('F7'); await p.waitForTimeout(150);
    assert.equal((await S()).cd, false);
    await p.keyboard.press('F1'); await p.waitForTimeout(200);
    assert.equal((await S()).prv, 10, 'atalho F1 leva o BLACK ao PREVIEW na hora');

    // 6b) 0.58.1: ESC SEMPRE volta para a Operação, de qualquer página, mesmo com o foco num campo de texto ou num painel que
    //     segura o teclado, e fecha os ajustes de comando abertos.
    const pagesNav = await p.evaluate(() => [...document.querySelectorAll('nav button[data-page]')].map(b => b.dataset.page).filter(x => x !== 'operation'));
    assert.ok(pagesNav.length >= 3, 'páginas na barra de cima: ' + pagesNav.join(','));
    for (const pg of pagesNav) {
      await p.click(`nav button[data-page="${pg}"]`); await p.waitForTimeout(250);
      assert.equal(await p.evaluate(() => document.querySelector('.main').hidden), true, pg + ' aberta');
      await p.evaluate(() => { const i = [...document.querySelectorAll('input[type=text],input:not([type]),input[type=number],textarea,select')].find(x => x.offsetParent && !x.closest('.main')); i?.focus(); });
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      assert.equal(await p.evaluate(() => document.querySelector('.main').hidden), false, 'ESC volta para a Operação a partir de ' + pg);
    }
    await p.click(bars, { button: 'right' }); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('.cmd-pop input, .cmd-pop select, .cmd-pop button')?.focus());
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    assert.equal((await S()).pop, false, 'ESC fecha os ajustes do comando');
    assert.equal(await p.evaluate(() => document.querySelector('.main').hidden), false, 'e fica na Operação');
    await p.click('.op-drawer-tab[data-tool="audio"]').catch(() => {}); await p.waitForTimeout(200);
    await p.click('nav button[data-page="' + pagesNav[0] + '"]'); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('.dock-panel[data-tool="audio"] select, .dock-panel[data-tool="audio"] input')?.focus());
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => document.querySelector('.main').hidden), false, 'ESC volta para a Operação com o foco no Mixer de áudio');

    // 7) Tela de toque: um toque dispara; dois toques abrem os ajustes.
    const t = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, hasTouch: true })).newPage();
    t.on('pageerror', e => errors.push(e.message));
    await t.goto(base); await t.waitForTimeout(2500);
    const prvT = () => t.evaluate(() => state.prv), barsT = await t.evaluate(() => andromedaRundown.BARS_SOURCE), before = await prvT();
    await t.tap(bars); await t.waitForTimeout(600);
    assert.equal(await prvT(), barsT, 'um toque leva as BARRAS ao PREVIEW');
    await t.keyboard.press('F1'); await t.waitForTimeout(200);
    // Os dois toques seguidos, como uma pessoa faz (sem espera entre eles): com 90 ms de espera, a máquina lenta do CI passava
    // da janela de 0,28 s e o segundo toque contava como um toque novo (0.60).
    const box = await t.locator(bars).boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await Promise.all([t.touchscreen.tap(cx, cy), new Promise(r => setTimeout(r, 40)).then(() => t.touchscreen.tap(cx, cy))]); await t.waitForTimeout(500);
    assert.equal(await prvT(), 10, 'dois toques não levam as BARRAS ao PREVIEW');
    assert.equal(await t.evaluate(() => !document.querySelector('.cmd-pop').hidden), true, 'dois toques abrem os ajustes');
    void before;

    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: Comandos com um clique (põe/tira do AR, inclusive TRILHA), dois cliques ou botão direito abrem os ajustes sem disparar, teclado e atalhos na hora, ESC sempre volta para a Operação, um toque dispara e dois toques abrem os ajustes');
  } finally { await browser.close(); bridge.close?.(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
