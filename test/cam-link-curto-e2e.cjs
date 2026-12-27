'use strict';
// 0.63: o celular abre o LINK CURTO (https://cam.andromedalive.com.br/#<chave base64url>) e chega à mesma câmera que o link
// completo (#r=<chave>&p=wss://…/mqtt): mesma chave, ponto de encontro do próprio servidor da página.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const ROOT = path.join(__dirname, '..', 'public', 'cam'), KEY = 'abababababababababababababababababababababababab';
(async () => {
  const browser = await chromium.launch(), errors = [];
  try {
    const read = async url => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.route('https://cam.andromedalive.com.br/**', r => { let u = new URL(r.request().url()).pathname; if (u === '/') u = '/index.html'; const f = path.join(ROOT, u);
        if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
        r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : u.endsWith('.png') ? 'image/png' : 'text/html' }); });
      await ctx.route(/^wss?:\/\//, r => r.abort());
      const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(url); await p.waitForTimeout(800);
      const out = await p.evaluate(() => ({ key: cam.key, relay: cam.relay, point: cam.point, bar: location.href })); await ctx.close(); return out;
    };
    const short = 'https://cam.andromedalive.com.br/#' + Buffer.from(KEY, 'hex').toString('base64url');
    const a = await read(short), b = await read('https://cam.andromedalive.com.br/#r=' + KEY + '&p=' + encodeURIComponent('wss://cam.andromedalive.com.br/mqtt'));
    assert.deepEqual({ ...a, bar: 0 }, { key: KEY, relay: true, point: 'wss://cam.andromedalive.com.br/mqtt', bar: 0 }, 'link curto lido com a chave inteira e o ponto do servidor');
    assert.deepEqual({ ...a, bar: 0 }, { ...b, bar: 0 }, 'link curto = link completo');
    assert.ok(!a.bar.includes('#'), 'a chave sai da barra de endereço depois de lida');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: link curto (' + short.length + ' caracteres) abre a mesma câmera que o link completo');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
