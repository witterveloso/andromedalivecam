'use strict';
// Auditoria 1.0: preferências salvas estragadas (queda de energia, versão antiga, disco cheio) não podem impedir a mesa de abrir.
// Cada chave que a mesa guarda recebe um valor inválido; a mesa precisa abrir inteira, sem nenhum erro de página.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), root = path.join(__dirname, '..', 'public');
const source = fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f)).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n'), keys = new Set();
for (const m of source.matchAll(/localStorage\.(?:get|set)Item\(\s*['"]([^'"]+)['"]/g)) keys.add(m[1]);
for (const m of source.matchAll(/['"](andromeda[-_.:][a-zA-Z0-9_.:-]+)['"]/g)) keys.add(m[1]);
const BAD = ['null', '{}', '[]', '"x"', '{quebrado', '12', '[null,null]', '{"a":null}', '{"0":[{}],"settings":1}'];
(async () => {
  const port = 3296, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'dados-')), audit: createAudit({ write: false }) }); await new Promise(r => { bridge.server.once('listening', r); bridge.listen(); });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    assert(keys.size > 30, 'chaves encontradas: ' + keys.size);
    const open = async (name, script) => {
      const context = await browser.newContext(), page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message + ' ' + String(e.stack).split('\n')[1]));
      await page.addInitScript(script); await page.goto('http://localhost:' + port + '/');
      await page.waitForFunction(() => document.querySelectorAll('.cmd-grid button, .cmd-grid [role=button]').length >= 12 && window.andromedaPonto, null, { timeout: 20000 }); await page.waitForTimeout(1500);
      await context.close(); return errors.map(e => name + ': ' + e);
    };
    const found = [];
    for (let i = 0; i < BAD.length; i += 3) found.push(...(await Promise.all(BAD.slice(i, i + 3).map(v => open(v, `for (const k of ${JSON.stringify([...keys])}) localStorage.setItem(k, ${JSON.stringify(v)})`)))).flat());
    found.push(...await open('armazenamento negado', "Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new DOMException('negado'); }"));
    assert.deepEqual(found, []);
    console.log('PASS: a mesa abre inteira com ' + keys.size + ' preferências estragadas de ' + BAD.length + ' jeitos e sem armazenamento');
  } finally { await browser.close(); bridge.shutdown(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
