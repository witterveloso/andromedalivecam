'use strict';
// 0.47: a página da Andrômeda Cam fica guardada no celular. Depois da primeira abertura, se o GitHub não responder (como no 5G:
// "Não é possível acessar esse site"), o link do convite abre a cópia guardada; com o GitHub de volta, vem a versão nova.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const DOCS = path.join(__dirname, '..', 'docs'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
let up = true;
const github = http.createServer((req, res) => {
  if (!up) { req.socket.destroy(); return; } // GitHub fora do alcance: a conexão cai, como o ERR_CONNECTION_FAILED do celular
  let f = decodeURIComponent((req.url || '/').split('?')[0]); if (f.endsWith('/')) f += 'index.html';
  const file = path.join(DOCS, path.normalize(f)); if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream'); res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(r => github.listen(3295, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  try {
    const page = await (await browser.newContext()).newPage(), url = 'http://127.0.0.1:3295/#k=' + 'a'.repeat(48);
    await page.goto(url);
    await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 });
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(1500);
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'página guardada no aparelho');
    up = false;
    await page.goto('about:blank'); await page.goto(url, { timeout: 20000 });
    const ok = await page.evaluate(() => ({ start: !!document.querySelector('#start'), relay: typeof AndromedaRelay === 'object', optics: !!window.AndromedaOptics }));
    assert.deepEqual(ok, { start: true, relay: true, optics: true }, 'com o GitHub fora do ar, o link abre a página guardada completa');
    up = true; await page.reload(); assert.ok(await page.$('#start'), 'GitHub de volta: página normal');
    console.log('PASS: GitHub fora do alcance → o link do convite abre a Andrômeda Cam guardada no celular (botão, ponto de encontro e ajustes)');
  } catch (e) { console.error('FALHOU', e.message); process.exitCode = 1; }
  finally { await browser.close(); github.close(); process.exit(process.exitCode || 0); }
})();
