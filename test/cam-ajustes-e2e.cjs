'use strict';
// ANDRÔMEDA CAM — parâmetros na barra de status (0.50), celular em pé e deitado, com a câmera ligada (teste local):
// os parâmetros (lente, formato, zoom, WB, exposição, estabilização, foco) ficam sempre à vista, como num monitor de câmera;
// tocar num parâmetro abre o ajuste, tocar de novo (ou Esc) fecha.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..', 'docs'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : decodeURIComponent(u)); if (!f.startsWith(root)) { r.writeHead(403).end(); return; } fs.readFile(f, (e, d) => { if (e) { r.writeHead(404).end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }).end(d); }); }).listen(3298);
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const [name, viewport] of [['em pé', { width: 390, height: 844 }], ['deitado', { width: 844, height: 390 }]]) {
      const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'] }), p = await ctx.newPage(), errors = [];
      p.on('pageerror', e => errors.push(e.message));
      await p.goto('http://localhost:3298/'); await p.waitForTimeout(600); await p.click('#heroTest'); await p.waitForTimeout(600); await p.click('#start'); await p.waitForTimeout(3000);
      const shown = () => p.evaluate(() => { const r = document.querySelector('.params-row'); return !!r && getComputedStyle(r).display !== 'none' && r.getBoundingClientRect().height > 20; });
      assert.equal(await shown(), true, name + ': parâmetros à vista desde o início');
      assert.equal(await p.$('#paramsTab'), null, name + ': sem aba para abrir os parâmetros');
      const drawerHidden = () => p.evaluate(() => document.querySelector('.drawer')?.hidden);
      await p.click('.param[data-param="zoom"]'); await p.waitForTimeout(200);
      assert.equal(await drawerHidden(), false, name + ': tocar no zoom abre o ajuste');
      await p.click('.param[data-param="zoom"]'); await p.waitForTimeout(200);
      assert.equal(await drawerHidden(), true, name + ': tocar de novo fecha');
      await p.click('.param[data-param="wb"]'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      assert.equal(await drawerHidden(), true, name + ': Esc fecha o ajuste');
      assert.equal(await shown(), true, name + ': os parâmetros continuam à vista');
      assert.deepEqual(errors, [], name + ': sem erros');
      console.log(name + ': parâmetros à vista → zoom abre/fecha → Esc fecha · ok');
      await ctx.close();
    }
    console.log('PASS: Andrômeda Cam — parâmetros sempre à vista na barra de status (em pé e deitado)');
  } finally { await browser.close(); srv.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
