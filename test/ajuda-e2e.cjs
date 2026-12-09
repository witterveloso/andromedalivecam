'use strict';
// AJUDA (0.49): aba nova na barra de cima com tutorial interativo, atalhos, perguntas, sobre o sistema e termos de uso.
// Confere na mesa de verdade (navegador): cada passo de cada lição encontra a peça que explica; a lição prática de corte
// espera o operador (clique numa câmera, ESPAÇO para cortar) e avança sozinha; o tour nunca aciona a mesa por conta própria;
// com a mesa no ar, os passos práticos só explicam; Esc sai; progresso salvo; versão e termos visíveis.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
(async () => {
  const bridge = createBridge({ port: 3281, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ajuda-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3281/api/session')).ok; } catch { return false; } }, 15000, 'mesa');
    const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:3281/'); await p.waitForTimeout(2500);
    // Aba na barra de cima, antes de PERSONALIZAR, com o ponto de "novo".
    const tabs = await p.evaluate(() => [...document.querySelectorAll('.workspace-tabs button')].map(b => b.textContent.trim()));
    assert.deepEqual(tabs.slice(-2), ['AJUDA', 'PERSONALIZAR'], 'AJUDA logo antes de PERSONALIZAR: ' + tabs.join(', '));
    assert.equal(await p.getAttribute('[data-page="ajuda"]', 'data-new'), 'on', 'aba marcada como novidade');
    await p.click('[data-page="ajuda"]'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.body.dataset.page), 'ajuda');
    assert.notEqual(await p.getAttribute('[data-page="ajuda"]', 'data-new'), 'on', 'novidade some depois de abrir');
    assert.equal(await p.locator('.help-lesson').count(), 8, '8 lições');
    // Todas as peças de todas as lições existem na mesa.
    const missing = await p.evaluate(async () => {
      const out = [];
      for (const l of window.andromedaAjuda.lessons) {
        window.andromedaAjuda.start(l.id);
        for (let i = 0; i < l.steps.length; i++) {
          await new Promise(r => setTimeout(r, 120)); for (let k = 0; k < 10 && !window.andromedaAjuda.state().target; k++) await new Promise(r => setTimeout(r, 200));
          const s = window.andromedaAjuda.state(); if (!s.target) out.push(l.id + ' passo ' + (i + 1) + ': ' + l.steps[i].title);
          if (i < l.steps.length - 1) window.andromedaAjuda.next();
        }
        window.andromedaAjuda.stop();
      }
      return out;
    });
    assert.deepEqual(missing, [], 'peças não encontradas');
    // Lição prática: o tour espera o operador e não aciona nada.
    await p.click('[data-page="ajuda"]');
    const before = await p.evaluate(() => [state.prv, state.pgm]);
    await p.evaluate(() => { window.andromedaAjuda.start('corte'); window.andromedaAjuda.next(); });
    await p.waitForTimeout(1500);
    assert.deepEqual(await p.evaluate(() => [state.prv, state.pgm]), before, 'o tour não mexeu no Preview nem no ar');
    assert.equal(await p.evaluate(() => window.andromedaAjuda.state().step), 1, 'espera o operador');
    assert.equal(await p.isVisible('.help-try'), true, 'caixa "Sua vez"');
    const other = before[0] === 2 ? 1 : 2;
    await p.click('.mv-cell:nth-child(' + (other + 1) + ')', { force: true });
    await until(async () => (await p.evaluate(() => window.andromedaAjuda.state().step)) === 2, 5000, 'avançar depois de escolher a câmera');
    const pvw = await p.evaluate(() => state.prv);
    await p.keyboard.press('Space');
    await until(async () => (await p.evaluate(() => window.andromedaAjuda.state().step)) === 3, 5000, 'avançar depois do CUT');
    assert.equal(await p.evaluate(() => state.pgm), pvw, 'ESPAÇO cortou a câmera do Preview para o ar (tecla da mesa, não do tour)');
    // Esc sai do tour.
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => window.andromedaAjuda.state().lesson), null, 'Esc sai');
    assert.equal(await p.isVisible('.help-pop'), false);
    // No ar: o passo prático só explica.
    await p.evaluate(() => { document.body.dataset.onair = 'on'; window.andromedaAjuda.start('corte'); window.andromedaAjuda.next(); });
    await p.waitForTimeout(300);
    assert.match(await p.textContent('.help-try'), /Mesa no ar/, 'aviso de mesa no ar');
    assert.equal(await p.textContent('.help-pop-next'), 'Próximo');
    await p.evaluate(() => { window.andromedaAjuda.stop(); document.body.dataset.onair = ''; });
    // Concluir uma lição marca o progresso (salvo).
    await p.evaluate(() => window.andromedaAjuda.start('equipe'));
    await p.click('.help-pop-next'); await p.waitForTimeout(150); await p.click('.help-pop-next'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('andromeda.ajuda.v1')).done.equipe), true, 'progresso salvo');
    assert.equal(await p.evaluate(() => document.body.dataset.page), 'ajuda', 'volta para a ajuda ao concluir');
    assert.match(await p.textContent('.help-hero-progress'), /1 de 8/);
    // Atalhos lidos da mesa, Sobre com a versão e Termos.
    await p.click('[data-help="atalhos"]');
    assert.match(await p.textContent('.help-keylist'), /CUT[\s\S]*Espaço/, 'CUT com Espaço');
    await p.fill('.help-tools input', 'trilha'); await p.waitForTimeout(100);
    assert.match(await p.textContent('.help-keylist'), /TRILHA/); assert.doesNotMatch(await p.textContent('.help-keylist'), /CUT/);
    await p.click('[data-help="sobre"]'); await p.waitForTimeout(500);
    const version = require('../package.json').version;
    assert.match(await p.textContent('.help-facts'), new RegExp('Versão' + version.replace(/\./g, '\\.')), 'versão do sistema');
    await p.click('[data-help="termos"]');
    assert.match(await p.textContent('.help-terms'), /Termos de Uso do Andrômeda Live[\s\S]*LGPD[\s\S]*Lei e foro/);
    await p.click('[data-help="perguntas"]');
    assert.ok(await p.locator('.help-faq details').count() >= 6, 'perguntas frequentes');
    // Boas-vindas (0.50): cartão no canto, abre o tutorial, e "Não mostrar mais" vale nas próximas aberturas.
    await p.goto('http://localhost:3281/#boasvindas'); await p.reload(); await p.waitForTimeout(2500); // mesmo endereço com #: recarrega a mesa
    assert.ok(await p.isVisible('.welcome-card'), 'boas-vindas ao abrir a mesa');
    assert.match(await p.textContent('.welcome-card'), /Esc[\s\S]*Operação/, 'Esc volta para a Operação');
    await p.click('#welcomeLearn'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.body.dataset.page), 'ajuda', 'Abrir o tutorial leva à AJUDA');
    assert.equal(await p.locator('.welcome-card').count(), 0);
    await p.reload(); await p.waitForTimeout(2500);
    assert.ok(await p.isVisible('.welcome-card'), 'sem marcar, o aviso volta na próxima abertura');
    await p.check('#welcomeNever'); await p.click('#welcomeClose');
    await p.reload(); await p.waitForTimeout(2500);
    assert.equal(await p.locator('.welcome-card').count(), 0, 'Não mostrar mais: o aviso não volta');
    // Transmissão: primeiro abrir as lives nas plataformas, depois conectar no Andrômeda.
    const tx = await p.evaluate(() => window.andromedaAjuda.lessons.find(l => l.id === 'transmitir').steps[0]);
    assert.match(tx.text, /primeiro[\s\S]*YouTube[\s\S]*Facebook[\s\S]*Depois/i, 'Transmissão começa pelas páginas das plataformas');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: AJUDA na barra; 8 lições com todas as peças encontradas; prática de corte espera o operador (clique + ESPAÇO) sem acionar a mesa; no ar só explica; Esc sai; progresso salvo; atalhos, sobre (versão ' + version + '), perguntas e termos; boas-vindas com Não mostrar mais; Transmissão começa abrindo as lives nas plataformas');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.shutdown(); process.exit(process.exitCode || 0); }
})();
