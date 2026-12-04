'use strict';
// ANDRÔMEDA CAM — fluidez (0.37.5): com a câmera ligada (teste local) e as configurações padrão, a imagem vai DIRETO da câmera ao codificador
// (sem o processamento digital que tirava quadros); ligar a estabilização é escolha do operador.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..', 'docs'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : decodeURIComponent(u)); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404).end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }).end(d); }); }).listen(3302);
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'] }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:3302/'); await p.waitForTimeout(600); await p.click('#heroTest'); await p.waitForTimeout(600); await p.click('#start'); await p.waitForTimeout(3500);
    const direct = await p.evaluate(() => ({ optics: document.body.dataset.optics || '', proc: !!document.querySelector('#viewProc') && !document.querySelector('#viewProc').hidden }));
    assert.equal(direct.optics, '', 'padrão: sem processamento digital (câmera direto ao codificador)'); assert.equal(direct.proc, false);
    await p.click('#paramsTab'); await p.click('.param[data-param="stab"]'); await p.waitForTimeout(300);
    await p.click('.drawer button[aria-checked="false"]:not([data-v="off"])').catch(() => {}); await p.waitForTimeout(800);
    const on = await p.evaluate(() => document.body.dataset.optics || '');
    console.log('padrão: direto · após o operador escolher estabilização: ' + (on || 'ainda direto (aparelho de teste tem estabilização própria)'));
    assert.deepEqual(errors, [], 'sem erros');
    console.log('PASS: Andrômeda Cam — imagem direto da câmera ao codificador por padrão');
  } finally { await browser.close(); srv.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
