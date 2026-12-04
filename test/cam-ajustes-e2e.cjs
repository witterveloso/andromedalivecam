'use strict';
// ANDRÔMEDA CAM — aba AJUSTES (0.37.1), celular em pé e deitado, com a câmera ligada (teste local):
// os parâmetros (lente, formato, zoom, WB, exposição, estabilização, foco) começam escondidos; a aba abre e fecha;
// fechar a aba recolhe também o ajuste que estava aberto.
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
      assert.equal(await shown(), false, name + ': parâmetros começam escondidos');
      assert(await p.isVisible('#paramsTab'), name + ': aba AJUSTES visível');
      await p.click('#paramsTab'); await p.waitForTimeout(200);
      assert.equal(await shown(), true, name + ': a aba abre os parâmetros');
      await p.click('.param[data-param="zoom"]'); await p.waitForTimeout(200);
      assert.equal(await p.evaluate(() => document.querySelector('.drawer')?.hidden), false, name + ': ajuste de zoom aberto');
      await p.click('#paramsTab'); await p.waitForTimeout(200);
      assert.equal(await shown(), false, name + ': a aba fecha os parâmetros');
      assert.equal(await p.evaluate(() => document.querySelector('.drawer')?.hidden), true, name + ': fechar a aba recolhe o ajuste aberto');
      assert.deepEqual(errors, [], name + ': sem erros');
      console.log(name + ': escondido → aba abre → zoom → aba fecha tudo · ok');
      await ctx.close();
    }
    console.log('PASS: Andrômeda Cam — ajustes escondidos atrás da aba AJUSTES (em pé e deitado)');
  } finally { await browser.close(); srv.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
