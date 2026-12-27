'use strict';
// ANDRÔMEDA CAM — visor broadcast (0.50), com a câmera ligada (teste local), em celulares de vários tamanhos:
// deitado, a imagem fica numa área própria e NADA a cobre (barra de status em cima, comandos nas laterais, medidores embaixo);
// em pé, a faixa central da imagem fica livre; em qualquer posição todos os comandos cabem na tela e a página não rola de lado.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..', 'docs'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : decodeURIComponent(u)); if (!f.startsWith(root)) { r.writeHead(403).end(); return; } fs.readFile(f, (e, d) => { if (e) { r.writeHead(404).end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }).end(d); }); }).listen(3304);

const SCREENS = [
  ['deitado 844×390', { width: 844, height: 390 }], ['deitado 640×360', { width: 640, height: 360 }], ['deitado 915×412', { width: 915, height: 412 }],
  ['em pé 390×844', { width: 390, height: 844 }], ['em pé 360×740', { width: 360, height: 740 }],
  // 0.63: Safari com as barras à vista (link aberto pelo navegador) e iPhone SE
  ['deitado Safari 844×340', { width: 844, height: 340 }], ['deitado iPhone SE 667×375', { width: 667, height: 375 }], ['em pé Safari 390×664', { width: 390, height: 664 }],
];

// Mede, dentro da página: o retângulo da imagem de verdade (preencher ou imagem inteira), as barras e os comandos.
function measure() {
  const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const shown = el => !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  const v = document.querySelector('#viewProc:not([hidden])') || document.querySelector('#view'), e = box(v);
  const vw = v.videoWidth || v.width || 16, vh = v.videoHeight || v.height || 9, cover = getComputedStyle(v).objectFit === 'cover', s = (cover ? Math.max : Math.min)(e.w / vw, e.h / vh), pw = Math.min(e.w, vw * s), ph = Math.min(e.h, vh * s);
  const pic = { x: e.x + (e.w - pw) / 2, y: e.y + (e.h - ph) / 2, r: e.x + (e.w + pw) / 2, b: e.y + (e.h + ph) / 2, w: pw, h: ph, cover }; // 0.59: preencher = a imagem ocupa o visor inteiro
  const bars = {}; for (const sel of ['.top', '.rail-l', '.rail-r', '.strip']) { const el = document.querySelector(sel); if (shown(el)) bars[sel] = box(el); }
  const controls = {}; for (const sel of ['#start', '#mute', '#ptt', '#settings', '#gridToggle', '#tally', '#elapsed', '.param[data-param="zoom"]', '.meter-row']) { const el = document.querySelector(sel); if (shown(el)) controls[sel] = box(el); }
  return { pic, bars, controls, W: innerWidth, H: innerHeight, scrollW: document.documentElement.scrollWidth, run: document.body.dataset.run, landscape: innerWidth > innerHeight };
}
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const [name, viewport] of SCREENS) {
      const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'] }), p = await ctx.newPage(), errors = [];
      p.on('pageerror', e => errors.push(e.message));
      await p.goto('http://localhost:3304/'); await p.waitForTimeout(600); await p.click('#heroTest'); await p.waitForTimeout(600); await p.click('#start'); await p.waitForTimeout(3000);
      const m = await p.evaluate(measure);
      assert.equal(m.run, 'test', name + ': câmera ligada em teste local');
      assert(m.pic.w > 50 && m.pic.h > 50, name + ': a imagem aparece');
      assert(m.scrollW <= m.W + 1, name + ': a página não rola de lado (' + m.scrollW + ' > ' + m.W + ')');
      for (const [sel, c] of Object.entries(m.controls)) assert(c.x >= -1 && c.y >= -1 && c.r <= m.W + 1 && c.b <= m.H + 1, name + ': ' + sel + ' fora da tela ' + JSON.stringify(c));
      for (const sel of ['#start', '#mute', '#ptt', '#settings']) assert(m.controls[sel], name + ': comando ' + sel + ' à vista');
      if (m.landscape) {
        // 0.63 (como o app da Blackmagic Camera): a imagem ocupa a ALTURA TODA; os trilhos ficam nas sobras laterais (nunca sobre a
        // imagem); os ajustes, numa faixa fina e translúcida em cima, e o áudio, numa linha embaixo. O centro fica livre.
        for (const sel of ['.rail-l', '.rail-r']) if (m.bars[sel]) assert(overlap(m.pic, m.bars[sel]) < 1, name + ': ' + sel + ' cobre a imagem');
        assert(m.pic.h >= m.H - 1, name + ': a imagem usa a altura toda da tela (' + Math.round(m.pic.h) + ' de ' + m.H + ')');
        assert(m.pic.w * m.pic.h > 0.75 * m.W * m.H, name + ': a imagem ocupa quase a tela toda (' + Math.round(100 * m.pic.w * m.pic.h / (m.W * m.H)) + '%)');
        const free = { x: m.pic.x, y: m.H * 0.2, r: m.pic.r, b: m.H * 0.8 };
        for (const [sel, b] of Object.entries(m.bars)) assert(overlap(free, b) < 1, name + ': ' + sel + ' invade o centro do enquadramento');
        const top = m.bars['.top'], strip = m.bars['.strip'];
        assert(top && top.h <= m.H * 0.2, name + ': faixa de ajustes fina em cima (' + Math.round(top?.h) + ' px)');
        assert(strip && strip.h <= m.H * 0.15, name + ': linha de áudio fina embaixo (' + Math.round(strip?.h) + ' px)');
        const fit = await p.evaluate(() => { const row = document.querySelector('.params-row'), t = document.querySelector('.tally'); return { params: row ? row.scrollWidth - row.clientWidth : 0, tally: t.scrollWidth - t.clientWidth }; });
        assert(fit.params <= 1 && fit.tally <= 1, name + ': os ajustes cabem inteiros na faixa de cima, sem rolar ' + JSON.stringify(fit));
      } else {
        const free = { x: 0, y: m.H * 0.25, r: m.W, b: m.H * 0.7 };
        for (const [sel, b] of Object.entries(m.bars)) assert(overlap(free, b) < 1, name + ': ' + sel + ' invade a faixa central da imagem');
        const fit = await p.evaluate(() => { const row = document.querySelector('.params-row'); return row ? row.scrollWidth - row.clientWidth : 0; });
        assert(fit <= 1, name + ': em pé os ajustes cabem inteiros na faixa de cima (' + fit + ' px a mais)');
        assert(m.pic.w >= m.W - 2, name + ': em pé a imagem usa a largura toda');
        // 0.59: imagem deitada com o celular em pé: preencher cortaria demais, então a imagem fica inteira (trava de 30%).
        const r = await p.evaluate(() => { const v = document.querySelector('#viewProc:not([hidden])') || document.querySelector('#view'); return { block: document.body.dataset.fillBlock, ratio: (v.videoWidth || v.width) / (v.videoHeight || v.height) }; });
        if (r.ratio > 1.2) { assert.equal(r.block, 'true', name + ': imagem deitada com o celular em pé fica inteira'); assert.equal(m.pic.cover, false, name + ': sem cortar a imagem deitada'); }
      }
      // 0.52.1: tally NO AR inteiro à vista — moldura dentro da tela e da área segura (ilha da câmera, indicador de início),
      // com cantos arredondados para os cantos curvos da tela não cortarem a borda. Área segura do iPhone simulada pelas variáveis.
      const frame = () => p.evaluate(() => { const el = document.querySelector('.frame'), r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { x: r.left, y: r.top, r: r.right, b: r.bottom, radius: parseFloat(cs.borderTopLeftRadius), shadow: cs.boxShadow }; });
      await p.evaluate(() => { document.body.dataset.tally = 'program'; });
      { const f = await frame(); assert(f.x >= 3 && f.y >= 3 && f.r <= m.W - 3 && f.b <= m.H - 3, name + ': tally dentro da tela ' + JSON.stringify(f)); assert(f.radius >= 20, name + ': tally com cantos arredondados'); assert.match(f.shadow, /inset/, name + ': tally como borda'); }
      const safe = m.landscape ? { t: 0, r: 59, b: 21, l: 59 } : { t: 59, r: 0, b: 34, l: 0 };
      await p.evaluate(s => { for (const [k, v] of Object.entries(s)) document.documentElement.style.setProperty('--safe-' + k, v + 'px'); }, safe);
      { const f = await frame(); assert(f.x >= Math.max(3, safe.l) && f.y >= Math.max(3, safe.t) && f.r <= m.W - Math.max(3, safe.r) && f.b <= m.H - Math.max(3, safe.b), name + ': tally fora da ilha da câmera e do indicador de início ' + JSON.stringify(f)); }
      // 0.59: preencher a tela (padrão) e dois toques na imagem alternam com a imagem inteira; um toque = foco ali.
      if (m.landscape) {
        assert.equal(m.pic.cover, true, name + ': por padrão a imagem preenche o visor');
        const view = m.pic, area = m.W * m.H; assert(view.w * view.h > 0.5 * area, name + ': sem faixas pretas, a imagem ocupa o visor (' + Math.round(100 * view.w * view.h / area) + '%)');
        const cx = (view.x + view.r) / 2, cy = (view.y + view.b) / 2;
        await p.touchscreen.tap(cx, cy); await p.waitForTimeout(120); await p.touchscreen.tap(cx, cy); await p.waitForTimeout(300);
        assert.equal(await p.evaluate(() => document.body.dataset.fill), 'contain', name + ': dois toques mostram a imagem inteira');
        const whole = await p.evaluate(measure); assert(whole.pic.w < view.w - 10 || whole.pic.h < view.h - 10, name + ': imagem inteira com faixas');
        await p.waitForTimeout(400); await p.touchscreen.tap(cx, cy); await p.waitForTimeout(120); await p.touchscreen.tap(cx, cy); await p.waitForTimeout(300);
        assert.equal(await p.evaluate(() => document.body.dataset.fill), 'cover', name + ': dois toques de novo voltam a preencher');
        await p.waitForTimeout(400); await p.touchscreen.tap(cx + 40, cy); await p.waitForTimeout(500);
        const f = await p.evaluate(() => ({ ring: !document.querySelector('.focus-ring').hidden, msg: document.querySelector('#status, .status')?.textContent || '' }));
        assert(f.ring || /ponto de foco/.test(f.msg), name + ': um toque foca ali ou avisa que o celular não deixa: ' + f.msg);
        assert.equal(await p.evaluate(() => document.body.dataset.fill), 'cover', name + ': um toque não troca o preencher');
      }
      assert.deepEqual(errors, [], name + ': sem erros');
      console.log(name + ': imagem ' + Math.round(m.pic.w) + '×' + Math.round(m.pic.h) + ' livre · comandos na tela · ok');
      await ctx.close();
    }
    // Instruções da tela inicial: aparecem na primeira vez; "Não mostrar mais" vale nas próximas aberturas; voltam pelos Ajustes.
    { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await ctx.newPage();
      const steps = () => p.evaluate(() => getComputedStyle(document.querySelector('.steps')).display !== 'none');
      await p.goto('http://localhost:3304/'); await p.waitForTimeout(500);
      assert.equal(await steps(), true, 'instruções na primeira abertura');
      await p.click('#heroHide'); assert.equal(await steps(), false, 'Não mostrar mais esconde as instruções');
      await p.reload(); await p.waitForTimeout(500); assert.equal(await steps(), false, 'continuam escondidas na próxima abertura');
      await p.click('#settings'); await p.check('#tipsPref'); assert.equal(await steps(), true, 'voltam pelos Ajustes');
      await ctx.close(); console.log('instruções da tela inicial: Não mostrar mais / voltar pelos Ajustes · ok'); }
    // 0.62.1: iPhone aberto pela Tela de Início informando altura menor que a tela (iOS): o app ocupa a tela INTEIRA, sem faixa
    // preta embaixo, em pé e deitado; e deitado a lente mais longa (Frontal) cabe dentro do trilho.
    for (const [name, viewport, screen] of [['iPhone em pé (Tela de Início)', { width: 430, height: 870 }, { width: 430, height: 932 }], ['iPhone deitado (Tela de Início)', { width: 932, height: 376 }, { width: 430, height: 932 }]]) {
      const ctx = await browser.newContext({ viewport, screen, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'], userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
      await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.goto('http://localhost:3304/'); await p.waitForTimeout(600); await p.click('#heroTest'); await p.waitForTimeout(600); await p.click('#start'); await p.waitForTimeout(2500);
      const full = viewport.width > viewport.height ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
      const r = await p.evaluate(() => { document.body.dataset.tally = 'preview'; const b = el => el.getBoundingClientRect();
        const rail = document.querySelector('.rail-l'), host = document.querySelector('.lenses'); host.innerHTML = ''; for (const n of ['0,5×', '1×', 'Tele', 'Frontal']) { const x = document.createElement('button'); x.className = 'lens'; x.textContent = n; host.append(x); } const lens = host.lastChild;
        return { body: b(document.body).bottom, frame: b(document.querySelector('.frame')).bottom, strip: b(document.querySelector('.strip')).bottom, rrail: b(document.querySelector('.rail-r')).bottom,
          lens: lens && getComputedStyle(lens).display !== 'none' ? { r: b(lens).right, w: lens.scrollWidth, cw: lens.clientWidth, rail: b(rail).right } : null }; });
      assert(Math.abs(r.body - full) <= 1, name + ': o app vai até o fim da tela (' + Math.round(r.body) + ' de ' + full + ')');
      assert(r.frame > full - 40, name + ': a moldura do tally desce até embaixo (' + Math.round(r.frame) + ')');
      assert(Math.max(r.strip, r.rrail) > full - 60, name + ': os comandos de baixo ficam embaixo, sem faixa preta');
      if (viewport.width > viewport.height) assert(r.lens && r.lens.r <= r.lens.rail + 1 && r.lens.w <= r.lens.cw + 1, name + ': "Frontal" cabe no trilho ' + JSON.stringify(r.lens));
      assert.deepEqual(errors, [], name + ': sem erros'); console.log(name + ': tela inteira (' + full + ' px) · ok'); await ctx.close();
    }
    console.log('PASS: Andrômeda Cam — visor broadcast: nada cobre a imagem e todos os comandos cabem na tela; instruções dispensáveis; iPhone sem faixa preta');
  } finally { await browser.close(); srv.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
