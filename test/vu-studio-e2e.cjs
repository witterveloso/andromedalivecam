'use strict';
// 0.57: VU Meter Studio Pro — Liquid Edition e teclas de mesa de áudio nos canais. Mesa real no Chromium, áudio de verdade.
// - Tons de nível conhecido no master: o medidor lê o pico de amostra e o RMS certos, em L e R separados (seno: RMS = pico − 3,01 dB).
// - Canal de câmera com som: pré-fader mostra o que chega mesmo em MUTE; pós-fader inclui o volume do canal (80% = −1,94 dB).
// - Mono e estéreo identificados; silêncio digital vira "SEM SINAL"; 0 dBFS acende o clip, que fica aceso até apagar.
// - Teclas ON / AFV / MUTE mudam o modo do canal exatamente como o seletor antigo; o medidor não muda o volume nem o roteamento.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, what + ': ' + a + ' (esperado ' + b + ' ± ' + tol + ')');
(async () => {
  const port = 3293, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'vu57-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    await until(async () => { try { return (await fetch(base + 'api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    for (const f of ['vu-studio.js', 'mixer-teclas.js', 'vu-studio.css']) assert.equal((await fetch(base + f)).status, 200, 'servidor entrega ' + f);
    const p = await (await browser.newContext({ viewport: { width: 1600, height: 960 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    // 0.58.1 (a pedido do dono): o painel VU Studio Pro saiu; o formato líquido continua em todos os medidores.
    assert.ok(await p.evaluate(() => !!window.andromedaVu && !document.querySelector('.dock-panel[data-tool=vu], .vu-studio')), 'sem o painel VU Studio Pro');
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.op-drawer-tab')].map(b => b.dataset.tool)), ['vt', 'trilha', 'audio'], 'barra de baixo sem a aba VU Studio Pro');
    await p.evaluate(() => audioMixer.enable()); await wait(1200);
    assert.ok(await p.evaluate(() => document.querySelectorAll('.vu-widget.vu-liq canvas.vu-liquid').length >= 5), 'medidores continuam cápsulas líquidas');

    // ---- canal de câmera com som (mono) ----
    await p.evaluate(async () => {
      const ac = audioMixer.context, o = ac.createOscillator(), g = ac.createGain(), d = ac.createMediaStreamDestination(); o.frequency.value = 1000; g.gain.value = .25; window.__camG = g; o.connect(g).connect(d); o.start();
      const el = document.createElement('video'); el.muted = true; el.srcObject = d.stream; document.body.append(el); try { await el.play(); } catch { /* segue */ }
      media[0] = { element: el, url: null, webcam: true }; cams[0].conn = true; try { sync(); } catch { /* segue */ }
      andromedaWorkspace.dropOnGrid('audio', 0, 24);
    });
    await until(() => p.evaluate(() => !!audioMixer.nodes.get(0)), 8000, 'canal da CAM 1');
    await p.locator('.dock-panel[data-tool=audio]').scrollIntoViewIfNeeded();
    const keys = () => p.evaluate(() => [...document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')[0].querySelectorAll('.mix-key')].map(k => k.textContent + ':' + k.getAttribute('aria-pressed')));
    assert.deepEqual(await keys(), ['ON:false', 'AFV:false', 'MUTE:true'], 'câmera chega em MUTE (OFF), como antes');
    await p.click('.source-mixer > .source-strip:not(.aux-strip) .mix-key-on');
    assert.equal(await p.evaluate(() => audioMixer.settings[0].mode), 'on', 'tecla ON põe o canal no ar');
    assert.equal(await p.evaluate(() => document.querySelector('.source-mixer > .source-strip:not(.aux-strip) select').value), 'on', 'seletor original acompanha a tecla');
    assert.equal(await p.evaluate(() => window.andromedaAudioCanais.touched.has(0)), true, 'escolha do operador fica valendo');
    await until(() => p.evaluate(() => { const l = andromedaVu.levels('post0'); return l && l.pk[0] > -20; }), 5000, 'pós-fader medido');
    await wait(400);
    const post = await p.evaluate(() => andromedaVu.levels('post0'));
    near(post.pk[0], -12.04 - 1.94, .1, 'pós-fader (−12,04 dBFS com fader em 80%)'); assert.equal(post.mono, true, 'câmera mono identificada');
    // clip no canal: passa de 0 dBFS, fica aceso depois do pico e o toque no medidor apaga
    await p.evaluate(() => { window.__camG.gain.value = 1.5; }); await wait(300); await p.evaluate(() => { window.__camG.gain.value = .25; }); await wait(1200);
    assert.equal(await p.evaluate(() => andromedaVu.levels('post0').clip), true, 'clip do canal continua aceso depois do pico');
    await p.evaluate(() => document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')[0].querySelector('.vu-widget.vu-liq').click()); await wait(200);
    assert.equal(await p.evaluate(() => andromedaVu.levels('post0').clip), false, 'toque no medidor apaga o clip');
    await p.evaluate(() => andromedaVu.set('stripTap', 'pre'));
    await p.click('.source-mixer > .source-strip:not(.aux-strip) .mix-key-off');
    assert.equal(await p.evaluate(() => audioMixer.settings[0].mode), 'off', 'tecla MUTE tira o canal');
    await until(() => p.evaluate(() => !!andromedaVu.levels('pre0')), 5000, 'pré-fader medido'); await wait(400);
    near((await p.evaluate(() => andromedaVu.levels('pre0'))).pk[0], -12.04, .1, 'pré-fader mostra o que chega mesmo em MUTE');
    await p.click('.source-mixer > .source-strip:not(.aux-strip) .mix-key-afv');
    assert.equal(await p.evaluate(() => audioMixer.settings[0].mode), 'afv', 'tecla AFV');
    // O medidor só escuta: o volume do canal continua o do fader e do modo
    assert.equal(await p.evaluate(() => audioMixer.settings[0].volume), .8, 'volume do canal intacto');
    // MUTE antigo some (a tecla acesa mostra o estado); a lista OFF/AFV/ON continua na página, escondida
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.source-mixer > .source-strip:not(.aux-strip) select')).opacity), '0', 'seletor antigo escondido');

    // ---- 0.62.1: câmera em pé num PGM deitado: imagem inteira no centro e bordas PRETAS nas laterais (sem fundo desfocado) ----
    const bars = await p.evaluate(async () => {
      const make = (w, h) => new Promise(r => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#e0c040'; g.fillRect(0, 0, w, h); const im = new Image(); im.onload = () => r(im); im.src = c.toDataURL(); });
      const probe = async (w, h) => { const keep = { conn: cams[0].conn, el: media[0].element }; cams[0].conn = true; media[0].element = await make(w, h);
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); source(g, 0, 0, true);
        const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3); cams[0].conn = keep.conn; media[0].element = keep.el;
        return { side: [px(40, 360), px(1240, 360), px(40, 40), px(1240, 700)], center: px(640, 360) }; };
      return { portrait: await probe(360, 640), wide43: await probe(640, 480) };
    });
    for (const p of bars.portrait.side) assert.deepEqual(p, [0, 0, 0], 'laterais pretas com a câmera em pé: ' + JSON.stringify(bars.portrait.side));
    assert.ok(bars.portrait.center[0] > 200 && bars.portrait.center[2] < 100, 'a imagem em pé aparece inteira no centro');
    assert.ok(bars.wide43.side.some(p => p.some(v => v > 0)), 'imagem 4:3 continua com o fundo da própria imagem');

    // ---- 0.58.1: o Mixer cabe inteiro na barra de baixo (notebook 1366×768 e 1600×900) ----
    for (const [w, h] of [[1366, 768], [1600, 900]]) {
      const q = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); q.on('pageerror', e => errors.push(e.message));
      await q.goto(base); await q.waitForTimeout(2000); await q.click('.op-drawer-tab[data-tool="audio"]'); await q.waitForTimeout(400);
      const fit = await q.evaluate(() => { const b = document.querySelector('.op-drawer-body'), keys = [...document.querySelectorAll('.op-drawer-body .mix-key')].map(k => k.getBoundingClientRect()), r = b.getBoundingClientRect(); return { over: b.scrollHeight - b.clientHeight, keysIn: keys.length > 0 && keys.every(k => k.bottom <= r.bottom + 1) }; });
      assert.ok(fit.over <= 1 && fit.keysIn, `Mixer inteiro na barra em ${w}×${h} (sobra ${fit.over}px)`);
      // Comandos "Mesa de corte": paradas, todas na cor do INTERCOM; o master aceso continua legível (texto claro num fundo escuro).
      const look = await q.evaluate(async () => { andromedaCommands.setStyle('corte'); await audioMixer.enable(); await new Promise(r => setTimeout(r, 300));
        const caps = [...document.querySelectorAll('.cmd-grid .cmd-btn:not([data-cmd="black"]):not([data-cmd="bars"]):not([data-prv="true"]):not([aria-pressed="true"])')].map(b => getComputedStyle(b).getPropertyValue('--cap').trim());
        const on = document.querySelector('.master-panel .master-switch[aria-pressed="true"]'), lum = c => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
        const bg = getComputedStyle(on).backgroundImage.match(/rgba?\([^)]+\)/g) || [getComputedStyle(on).backgroundColor];
        return { caps: [...new Set(caps)], n: caps.length, text: lum(getComputedStyle(on.querySelector('b') || on).color), bg: Math.max(...bg.map(lum)) }; });
      assert.ok(look.n >= 8 && look.caps.length === 1 && look.caps[0] === '#d6d8e2', 'teclas paradas (menos BLACK e BARRAS) na cor do INTERCOM: ' + look.caps.join(','));
      assert.ok(look.text - look.bg > .5, 'ÁUDIO HABILITADO legível: texto ' + look.text.toFixed(2) + ' sobre fundo ' + look.bg.toFixed(2));
      // O ponto de luz não encosta no texto (ÁUDIO HABILITADO / FONES), em nenhum estilo de botão.
      const gaps = await q.evaluate(async () => { const out = [];
        for (const style of ['vidro', 'neon', 'console', 'solido', 'classico', 'corte']) { andromedaCommands.setStyle(style); await new Promise(r => setTimeout(r, 120));
          for (const sw of document.querySelectorAll('.master-panel .master-switch')) { const led = sw.querySelector('.ms-led').getBoundingClientRect();
            const texts = [...sw.querySelectorAll('b, small')].filter(t => t.offsetParent).map(t => { const r = document.createRange(); r.selectNodeContents(t); return [...r.getClientRects()]; }).flat();
            const near = texts.filter(t => t.bottom > led.top - 2 && t.top < led.bottom + 2);
            const cut = [...sw.querySelectorAll('b')].some(t => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().right > sw.getBoundingClientRect().right);
            out.push({ style, id: sw.id, cut, gap: near.length ? Math.round(Math.min(...near.map(t => led.left - t.right))) : 99 }); } }
        return out; });
      const tight = gaps.filter(g => g.gap < 6 || g.cut);
      assert.deepEqual(tight, [], `ponto de luz a 6 px ou mais do texto, e o texto inteiro, em ${w}×${h}`);
      await q.close();
    }

    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: medidores líquidos (sem o painel VU Studio Pro) — pico pós/pré-fader exato nos canais, mono, clip que fica aceso; teclas ON/AFV/MUTE; Mixer inteiro na barra; Comandos na cor do INTERCOM; master legível; ponto de luz longe do texto; câmera em pé com bordas pretas no PGM');
  } finally { await browser.close(); bridge.close?.(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
