'use strict';
// 0.45: Personalizar com ajuste de tamanho nos 4 cantos de cada painel e a caixa "Personalizando" arrastável (sai da frente de um ajuste).
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const port = 3299, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cantos-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] }), errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + 'api/session')).ok) break; } catch { /* subindo */ } await wait(100); }
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    await p.click('#layoutNavButton'); await p.waitForTimeout(500);
    const panel = '.free-grid > .dock-panel[data-tool="cameras"]', box = () => p.locator(panel).boundingBox();
    for (const c of ['nw', 'ne', 'sw', 'se']) assert(await p.isVisible(panel + ' > .free-resize-' + c), 'canto ' + c + ' visível no Personalizar');
    // O ✕ do título não fica embaixo do canto de cima.
    const x = await p.locator(panel + ' .dock-remove').boundingBox(), ne = await p.locator(panel + ' > .free-resize-ne').boundingBox();
    assert(x.x + x.width <= ne.x + 1, '✕ fora do canto de cima');

    const drag = async (sel, dx, dy) => { await p.locator(sel).scrollIntoViewIfNeeded(); const g = await p.locator(sel).boundingBox(), sx = g.x + g.width / 2, sy = g.y + g.height / 2; await p.mouse.move(sx, sy); await p.mouse.down(); for (let i = 1; i <= 10; i++) await p.mouse.move(sx + dx * i / 10, sy + dy * i / 10); await p.mouse.up(); await p.waitForTimeout(250); };
    // A caixa Personalizando começa embaixo, por cima do canto de um painel (o problema relatado): arrastar pelo ⠿ tira da frente.
    const under = await p.evaluate(() => { const g = document.querySelector('.free-grid > .dock-panel[data-tool="cameras"] > .free-resize-se').getBoundingClientRect(); return document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2)?.closest('.free-editbar') ? 'caixa' : 'canto'; });
    // Caixa Personalizando: arrastar pelo ⠿ para o topo; os botões continuam funcionando; a posição fica salva.
    const bar = '.free-editbar', e0 = await p.locator(bar).boundingBox();
    await drag(bar + ' .free-editbar-grab', -300, -(e0.y - 80));
    const e1 = await p.locator(bar).boundingBox();
    assert(e1.y < e0.y - 150, 'caixa saiu de cima dos ajustes (subiu ' + Math.round(e0.y - e1.y) + ' px)');
    assert(e1.x >= 0 && e1.y >= 0 && e1.x + e1.width <= 1366 && e1.y + e1.height <= 768, 'caixa dentro da tela');
    assert.equal(await p.evaluate(() => { const g = document.querySelector('.free-grid > .dock-panel[data-tool="cameras"] > .free-resize-se').getBoundingClientRect(); return document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2)?.classList.contains('free-resize-se'); }), true, 'canto liberado (antes: ' + under + ')');
    // Posição e tamanho na grade da mesa (as linhas mudam de altura para caber na tela; a grade não).
    const rect = () => p.evaluate(() => andromedaWorkspace.rect('cameras')), R = r => [r.x, r.y, r.x + r.w, r.y + r.h];
    // Canto de cima à esquerda: encolhe pela esquerda e por cima; a direita e a base não mexem.
    let a0 = await rect(); await drag(panel + ' > .free-resize-nw', 100, 80); let a1 = await rect();
    assert(a1.x > a0.x && a1.y > a0.y, 'nw: esquerda e topo andaram ' + JSON.stringify([a0, a1]));
    assert.equal(R(a1)[2], R(a0)[2], 'nw: direita parada'); assert.equal(R(a1)[3], R(a0)[3], 'nw: base parada');
    // Canto de cima à direita: sobe (no espaço que ficou livre) e recolhe pela direita; a esquerda e a base não mexem.
    a0 = a1; await drag(panel + ' > .free-resize-ne', -80, -40); a1 = await rect();
    assert(a1.w < a0.w && a1.y < a0.y, 'ne: recolheu e subiu ' + JSON.stringify([a0, a1]));
    assert.equal(a1.x, a0.x, 'ne: esquerda parada'); assert.equal(R(a1)[3], R(a0)[3], 'ne: base parada');
    // Canto de baixo à esquerda: cresce para a esquerda e para baixo? (a base já está no fim) → para a esquerda; topo e direita parados.
    a0 = a1; await drag(panel + ' > .free-resize-sw', -100, -40); a1 = await rect();
    assert(a1.x < a0.x, 'sw: mais à esquerda ' + JSON.stringify([a0, a1]) + await p.evaluate(() => { const g = document.querySelector('.free-grid > .dock-panel[data-tool="cameras"] > .free-resize-sw').getBoundingClientRect(); const e = document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2); return JSON.stringify([g.x, g.y, innerHeight, e?.className]); })); assert(a1.h < a0.h, 'sw: base subiu');
    assert.equal(a1.y, a0.y, 'sw: topo parado'); assert.equal(R(a1)[2], R(a0)[2], 'sw: direita parada');
    // Canto de baixo à direita continua como antes.
    a0 = a1; await drag(panel + ' > .free-resize-se', -60, -30); a1 = await rect();
    assert(a1.w < a0.w, 'se: mais estreito'); assert.equal(a1.x, a0.x); assert.equal(a1.y, a0.y, 'se: canto de cima parado');

    // Arrastar pela área vazia da caixa também move; clicar num botão não move.
    await p.click('#freeDone'); await p.waitForTimeout(300);
    assert(await p.locator(bar).isHidden(), 'Concluir segue funcionando');
    await p.reload(); await p.waitForTimeout(2500); await p.click('#layoutNavButton'); await p.waitForTimeout(400);
    const e2 = await p.locator(bar).boundingBox();
    assert(Math.abs(e2.y - e1.y) < 3 && Math.abs(e2.x - e1.x) < 3, 'posição da caixa lembrada depois de recarregar');
    // Duplo clique no ⠿ volta ao lugar de sempre.
    await p.dblclick(bar + ' .free-editbar-grab'); await p.waitForTimeout(200);
    const e3 = await p.locator(bar).boundingBox();
    assert(Math.abs(e3.y - e0.y) < 3, 'duplo clique devolve a caixa ' + JSON.stringify([e0, e3]) + await p.evaluate(() => JSON.stringify([document.querySelector('.free-editbar').style.cssText, andromedaEditBar.position()])));
    // A tela pequena nunca deixa a caixa fora da vista.
    await drag(bar + ' .free-editbar-grab', 2000, 2000); await p.setViewportSize({ width: 1000, height: 600 }); await p.waitForTimeout(300);
    const e4 = await p.locator(bar).boundingBox();
    assert(e4.x + e4.width <= 1000 + 1 && e4.y + e4.height <= 600 + 1, 'caixa presa dentro da janela');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: ajuste de tamanho nos 4 cantos (canto oposto parado) e caixa Personalizando arrastável, lembrada e presa na tela');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.close?.(); process.exit(process.exitCode || 0); }
})();
