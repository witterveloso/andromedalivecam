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
    assert.ok(await p.evaluate(() => !!window.andromedaVu && !!document.querySelector('.dock-panel[data-tool=vu] .vu-studio')), 'painel VU Studio Pro na mesa');
    assert.equal(await p.evaluate(() => andromedaWorkspace.where('vu')), 'drawer', 'VU Studio Pro entra na barra de baixo no layout padrão');

    // ---- master: L = 1 kHz em −6,02 dBFS, R = 440 Hz em −18,42 dBFS ----
    await p.evaluate(async () => {
      await audioMixer.enable(); const ac = audioMixer.context, m = ac.createChannelMerger(2);
      const tone = (f, g, ch) => { const o = ac.createOscillator(), k = ac.createGain(); o.frequency.value = f; k.gain.value = g; o.connect(k).connect(m, 0, ch); o.start(); return k; };
      window.__vuL = tone(1000, .5, 0); window.__vuR = tone(440, .12, 1); m.connect(audioMixer.master);
      andromedaWorkspace.dropOnGrid('vu', 0, 24);
    });
    await p.locator('.dock-panel[data-tool=vu]').scrollIntoViewIfNeeded();
    await until(() => p.evaluate(() => !!andromedaVu.levels('master')), 5000, 'medição do master');
    await wait(600);
    const m = await p.evaluate(() => andromedaVu.levels('master'));
    near(m.pk[0], -6.02, .05, 'pico L'); near(m.pk[1], -18.42, .05, 'pico R'); near(m.rms[0], -9.03, .1, 'RMS L (seno)'); near(m.rms[1], -21.43, .1, 'RMS R (seno)');
    near(m.hold[0], -6.02, .05, 'retenção L'); assert.equal(m.mono, false, 'estéreo identificado'); assert.equal(m.clip, false, 'sem clip');
    const ui = await p.evaluate(() => ({ state: document.querySelector('.vu-pill[data-k=state]').textContent, st: document.querySelector('.vu-pill[data-k=stereo]').textContent, l: document.querySelector('[data-k=nL]').textContent, r: document.querySelector('[data-k=nR]').textContent }));
    assert.deepEqual(ui, { state: 'SINAL', st: 'ESTÉREO', l: '−6.0', r: '−18.4' }, 'leituras do painel');
    // as cápsulas existem no lugar dos medidores antigos e o master manda o L e o R do PGM para o painel Áudio master
    assert.ok(await p.evaluate(() => document.querySelectorAll('.vu-widget.vu-liq canvas.vu-liquid').length >= 5), 'medidores viraram cápsulas líquidas');

    // ---- modos ----
    for (const mode of ['horizontal', 'compact', 'studio', 'vertical']) { await p.click(`.vu-studio-tabs button[data-m=${mode}]`); assert.equal(await p.evaluate(() => document.querySelector('.vu-studio').dataset.mode), mode, 'modo ' + mode); }
    await p.click('.vu-studio-tabs button[data-m=studio]'); await wait(300);
    assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.vu-studio-grid')).display === 'grid'), 'Studio Pro mostra pico, RMS, retenção, headroom, canal e ponto');
    assert.equal(await p.evaluate(() => document.querySelector('[data-k=head]').textContent), '6.0 dB', 'headroom = 0 − maior pico retido');

    // ---- clip: 0 dBFS acende e fica aceso; o botão apaga ----
    await p.evaluate(() => { window.__vuL.gain.value = 1.2; }); await wait(300); await p.evaluate(() => { window.__vuL.gain.value = .5; }); await wait(1500);
    assert.equal(await p.evaluate(() => andromedaVu.levels('master').clip), true, 'clip continua aceso depois do pico');
    assert.equal(await p.evaluate(() => document.querySelector('.vu-clip-pill').dataset.on), 'true', 'CLIP aceso no painel');
    await p.click('.vu-clip-pill'); await wait(200);
    assert.equal(await p.evaluate(() => andromedaVu.levels('master').clip), false, 'clip apagado pelo operador');

    // ---- silêncio digital ----
    await p.evaluate(() => { window.__vuL.gain.value = 0; window.__vuR.gain.value = 0; }); await wait(2000);
    assert.equal(await p.evaluate(() => document.querySelector('.vu-pill[data-k=state]').textContent), 'SEM SINAL', 'silêncio digital');
    assert.equal(await p.evaluate(() => andromedaVu.levels('master').pk[0] === -Infinity && document.querySelector('[data-k=pk]').textContent), '−∞ / −∞', 'pico de silêncio digital é −∞ (sem número falso)');

    // ---- canal de câmera com som (mono) ----
    await p.evaluate(async () => {
      const ac = audioMixer.context, o = ac.createOscillator(), g = ac.createGain(), d = ac.createMediaStreamDestination(); o.frequency.value = 1000; g.gain.value = .25; o.connect(g).connect(d); o.start();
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
      await q.close();
    }

    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: VU Meter Studio Pro — pico e RMS exatos em L/R, retenção, headroom, clip que fica aceso, silêncio, mono/estéreo, quatro modos; teclas ON/AFV/MUTE e pré/pós-fader nos canais');
  } finally { await browser.close(); bridge.close?.(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
