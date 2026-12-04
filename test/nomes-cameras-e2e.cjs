'use strict';
// 0.45.2: câmeras chegam como CAM 1 … CAM 10 (sem "Palco", "Lateral"…); o operador nomeia se quiser. Nomes de fábrica antigos já
// salvos viram CAM n; nome dado pelo operador fica.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const port = 3294, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'nomes-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] }), errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + 'api/session')).ok) break; } catch { /* subindo */ } await wait(100); }
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    const want = Array.from({ length: 10 }, (_, i) => 'CAM ' + (i + 1));
    assert.deepEqual(await p.evaluate(() => sources.slice(0, 10)), want, 'nomes padrão');
    assert.deepEqual(await p.evaluate(() => cams.slice(0, 10).map(c => c.label)), want);
    const page = await p.content(); assert(!/Palco Close|Lateral Esq|Mesa de Som\b(?! \()|Wide Geral/.test(page.replace(/OLD_NAMES=[^;]+;/, '')), 'sem descrições de fábrica na página');
    assert.equal(await p.inputValue('#camName'), 'CAM 1', 'convite com nome genérico');
    await p.evaluate(() => { const s = $('#camSlot'); s.value = '4'; s.dispatchEvent(new Event('change')); });
    assert.equal(await p.inputValue('#camName'), 'CAM 5', 'nome do convite segue o canal');
    // Perfil antigo salvo com nomes de fábrica → CAM n; nome do operador fica.
    await p.evaluate(() => { const prof = { ...config, names: ['CAM 1 — Wide Geral', 'Púlpito', 'CAM 3 — Lateral Esq.', 'BM CAM — Mesa de Som', ...config.names.slice(4)] }; simAPI.apply(prof); });
    assert.deepEqual(await p.evaluate(() => sources.slice(0, 4)), ['CAM 1', 'Púlpito', 'CAM 3', 'CAM 4']);
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: câmeras CAM 1…CAM 10 por padrão, convite acompanha o canal, nomes de fábrica antigos limpos e nome do operador mantido');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.close?.(); process.exit(process.exitCode || 0); }
})();
