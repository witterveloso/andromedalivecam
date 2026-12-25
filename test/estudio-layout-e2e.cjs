'use strict';
// LAYOUT ESTÚDIO (0.37) — a mesa de corte inteira numa tela de notebook (1366×768) e numa Full HD (1920×1080):
//  - PREVIEW, PGM, áudio master, câmeras, comandos e CUT/AUTO/T-bar visíveis, sem rolagem e sem conteúdo cortado;
//  - mixer, VT, trilha, controle de câmera e intercom em abas na gaveta: abre por cima e recolhe (clique e Esc);
//  - a Transmissão abre com a Central de transmissão (botão TRANSMITIR, modo, estado e resumo) e o Avançado recolhido.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-')), port = 3293;
  const bridge = createBridge({ port, lanPort: 0, dataDir: dir, audit: createAudit({ write: false }) }); bridge.listen();
  await new Promise(r => bridge.server.once('listening', r));
  const browser = await chromium.launch(), report = [];
  try {
    for (const [w, h] of [[1366, 768], [1920, 1080]]) {
      const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(), errors = [];
      p.on('pageerror', e => errors.push(e.message));
      await p.goto('http://localhost:' + port + '/'); await p.waitForTimeout(2500);
      const m = await p.evaluate(() => {
        const box = e => e.getBoundingClientRect(), tabs = document.querySelector('.op-drawer-tabs'), limit = tabs ? box(tabs).top : innerHeight;
        const panels = [...document.querySelectorAll('.free-grid > .dock-panel')].filter(e => !e.hidden).map(e => ({ id: e.dataset.tool, bottom: Math.round(box(e).bottom), cut: e.scrollHeight - e.clientHeight }));
        const inner = ['#masterFade', '.mv-grid', '.cmd-btn[data-cmd="ponto"]'].map(s => { const e = document.querySelector(s); return { s, bottom: e ? Math.round(box(e).bottom) : -1 }; });
        return { funcs: [...document.querySelectorAll('.effects-page > .dock-panel')].map(e => e.dataset.tool), scroll: document.documentElement.scrollHeight - innerHeight, limit: Math.round(limit), panels, inner, drawer: [...document.querySelectorAll('.op-drawer-tab')].map(b => b.dataset.tool) };
      });
      report.push(w + '×' + h + ': rolagem ' + m.scroll + ' px · painéis até ' + Math.max(...m.panels.map(x => x.bottom)) + ' px (abas em ' + m.limit + ') · gaveta: ' + m.drawer.join(', '));
      assert(m.scroll <= 2, w + '×' + h + ': a Operação não rola (' + m.scroll + ' px)');
      for (const x of m.panels) assert(x.bottom <= m.limit + 1, w + '×' + h + ': ' + x.id + ' passa da tela (' + x.bottom + ' > ' + m.limit + ')');
      for (const x of m.inner) assert(x.bottom > 0 && x.bottom <= m.limit + 1, w + '×' + h + ': ' + x.s + ' cortado (' + x.bottom + ')');
      assert.deepEqual([...m.drawer].sort(), ['audio', 'trilha', 'vt', 'vu'], 'painéis de apoio na barra (padrão 0.45 + VU Studio Pro da 0.57)');
      for (const id of ['cut', 'camctl', 'intercom']) assert(m.funcs.includes(id), id + ' em Funções no padrão 0.45'); assert(!m.funcs.includes('marks'), '0.45.7: Posições de câmera removida');
      assert.deepEqual(m.panels.map(x => x.id).sort(), ['bus', 'cameras', 'layers', 'preview', 'program'], 'Operação no desenho do operador');
      assert.equal(await p.evaluate(() => document.querySelectorAll('.marks-dock .pos-btn').length), 0, '0.45.7: sem a caixa Posições de câmera');
      // Gaveta: abre o VT por cima da mesa; o mesmo botão recolhe; Esc também.
      await p.click('.op-drawer-tab[data-tool="vt"]'); await p.waitForTimeout(200);
      assert(await p.evaluate(() => { const s = document.querySelector('.dock-panel[data-tool="vt"]'); return document.querySelector('.op-drawer').classList.contains('open') && s.getBoundingClientRect().height > 80 && getComputedStyle(s).display !== 'none'; }), 'VT abre na gaveta');
      await p.click('.op-drawer-tab[data-tool="vt"]'); await p.waitForTimeout(150);
      assert(!(await p.evaluate(() => document.querySelector('.op-drawer').classList.contains('open'))), 'o mesmo botão recolhe');
      await p.click('.op-drawer-tab[data-tool="audio"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
      assert(!(await p.evaluate(() => document.querySelector('.op-drawer').classList.contains('open'))), 'Esc recolhe');
      // Central de transmissão.
      await p.click('[data-page="transmission"]'); await p.waitForTimeout(1300);
      const tx = await p.evaluate(() => ({ hero: !!document.querySelector('.tx-hero #transmitYouTube') && !!document.querySelector('.tx-hero .tx-mode') && !!document.querySelector('.tx-hero #txStatus'),
        state: document.querySelector('#txHeroState')?.textContent, facts: [...document.querySelectorAll('.tx-hero-facts dt')].map(d => d.textContent),
        advanced: document.querySelector('.dock-panel[data-tool="transport"]')?.classList.contains('collapsed'), drawer: !document.querySelector('.op-drawer').hidden,
        order: [...document.querySelectorAll('.workspace-page:not([hidden]) > .tx-hero, .workspace-page:not([hidden]) > .dock-panel')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(e => e.dataset.tool || 'central') }));
      report.push('  Transmissão: ' + tx.order.join(' → ') + ' · estado "' + tx.state + '" · resumo ' + tx.facts.join('/'));
      assert(tx.hero, 'TRANSMITIR, modo e estado na Central'); assert.deepEqual(tx.facts, ['Saída', 'Destinos', 'Programa', 'Plataformas']);
      assert.deepEqual(tx.order.slice(0, 3), ['central', 'destinations', 'transport'], 'Central, depois destinos, depois o Avançado');
      assert.equal(tx.advanced, true, 'Avançado começa recolhido'); assert.equal(tx.drawer, false, 'a gaveta só aparece na Operação');
      assert.deepEqual(errors, [], 'sem erros na mesa');
      await p.close();
    }
    console.log(report.join('\n'));
    console.log('PASS: layout Estúdio — mesa inteira numa tela (1366×768 e 1920×1080), gaveta de abas, Central de transmissão');
  } finally { await browser.close(); bridge.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
