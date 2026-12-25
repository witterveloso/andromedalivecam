'use strict';
// 0.45 (desenho do operador): layout padrão Estúdio, barra de ajustes com arrastar no Personalizar, Funções (tirar da Operação e
// voltar), Comandos no padrão (3 por linha) e áudio do programa pela mesa de som USB. Mesa real no Chromium.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
(async () => {
  const port = 3296, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'barra-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    await until(async () => { try { return (await fetch(base + 'api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['microphone'] })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForTimeout(2500);
    const where = id => p.evaluate(id => andromedaWorkspace.where(id), id);
    const visible = sel => p.evaluate(sel => { const el = document.querySelector(sel); return !!el && !!el.offsetParent; }, sel);

    // 1) Layout padrão: PREVIEW, PGM, Câmeras, Áudio master e Comandos na tela; VT, Trilha e Mixer na barra; o resto em Funções.
    for (const id of ['preview', 'program', 'cameras', 'layers', 'bus']) assert.equal(await where(id), 'operation', id + ' na Operação');
    for (const id of ['vt', 'trilha', 'audio', 'vu']) assert.equal(await where(id), 'drawer', id + ' na barra');
    for (const id of ['cut', 'camctl', 'intercom']) assert.equal(await where(id), 'effects', id + ' em Funções');
    assert.equal(await p.evaluate(() => !!document.querySelector('.dock-panel[data-tool="marks"], #marksDock')), false, '0.45.7: Posições de câmera removida');
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.op-drawer-tab')].map(b => b.dataset.tool)), ['vt', 'trilha', 'audio', 'vu'], 'abas da barra (0.57: + VU Studio Pro)');
    assert.equal(await p.evaluate(() => document.querySelector('[data-page="effects"]').textContent.trim()), 'FUNÇÕES', 'aba FUNÇÕES');
    // 0.45.7: aba AJUSTE com GC, logotipo, arte e janela (mesmo editor de antes); abas do topo em caixa alta.
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.workspace-tabs button[data-page]')].map(b => b.textContent.trim())), ['OPERAÇÃO', 'TRANSMISSÃO', 'CÂMERA', 'FUNÇÕES', 'AJUSTE', 'DIAGNÓSTICO', 'AJUDA'], 'abas em caixa alta, AJUSTE e AJUDA');
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#layoutNavButton')).textTransform), 'uppercase', 'Personalizar em caixa alta');
    for (const id of ['fx-editor', 'fx-preview']) assert.equal(await where(id), 'ajuste', id + ' no AJUSTE');
    await p.click('[data-page="ajuste"]'); await p.waitForTimeout(500);
    assert(await visible('#gcTitle') && await visible('#logoFile') && await visible('#pipSource'), 'GC, logotipo e janela no AJUSTE');
    assert(await visible('.ajuste-arte .arte-panel'), 'Arte no AJUSTE');
    assert.equal(await p.evaluate(() => document.querySelector('.effects-page.funcoes-page #gcTitle')), null, 'GC saiu de FUNÇÕES');
    await p.click('[data-page="effects"]'); await p.waitForTimeout(300);
    assert(await visible('.dock-panel[data-tool="cut"]') && await visible('.dock-panel[data-tool="camctl"]') && await visible('.dock-panel[data-tool="intercom"]'), 'corte, controle de câmera e intercom em FUNÇÕES');
    await p.click('[data-page="operation"]'); await p.waitForTimeout(300);
    const cmds = await p.evaluate(() => [...document.querySelectorAll('.cmd-btn')].filter(b => b.offsetParent).map(b => b.dataset.cmd));
    assert.deepEqual(cmds, ['gc0', 'logo', 'arte', 'countdown', 'pip', 'vinheta', 'trilha', 'vt', 'bars', 'black', 'mosaic', 'ponto'], 'Comandos no padrão');
    const rows = await p.evaluate(() => { const ys = [...document.querySelectorAll('.cmd-btn')].filter(b => b.offsetParent).map(b => Math.round(b.getBoundingClientRect().top)); return [...new Set(ys)].length; });
    assert.equal(rows, 4, '12 comandos em 4 linhas de 3');
    assert.equal(await p.evaluate(() => andromedaStage.monitors), 3, '3 monitores de câmera');
    // Texto centralizado nos botões do master.
    const centered = await p.evaluate(() => { const b = document.querySelector('#masterAudioOn'), r = b.getBoundingClientRect(), t = b.querySelector('b').getBoundingClientRect(); return Math.abs((t.left + t.right) / 2 - (r.left + r.right) / 2); });
    assert(centered < 18, 'texto do botão HABILITAR ÁUDIO centralizado (desvio ' + centered.toFixed(1) + ' px)');

    // 2) Barra: um clique abre o ajuste por cima da mesa, outro recolhe.
    await p.click('.op-drawer-tab[data-tool="vt"]'); await p.waitForTimeout(300);
    assert(await visible('.dock-panel[data-tool="vt"]'), 'VT entra em cena');
    await p.click('.op-drawer-tab[data-tool="vt"]'); await p.waitForTimeout(300);
    assert(!(await visible('.dock-panel[data-tool="vt"]')), 'VT recolhe');

    // 3) Personalizar: arrastar o painel Câmeras pelo título até a barra.
    await p.click('#layoutNavButton'); await p.waitForTimeout(500);
    assert(await visible('.op-drawer-drop'), 'barra mostra onde soltar');
    const h = await p.locator('.dock-panel[data-tool="cameras"] > .dock-handle').boundingBox();
    const bar = await p.locator('.op-drawer-tabs').boundingBox();
    await p.mouse.move(h.x + 60, h.y + h.height / 2); await p.mouse.down();
    for (let i = 1; i <= 12; i++) await p.mouse.move(h.x + 60, h.y + h.height / 2 + (bar.y + bar.height / 2 - h.y - h.height / 2) * i / 12);
    await p.mouse.up(); await p.waitForTimeout(400);
    assert.equal(await where('cameras'), 'drawer', 'Câmeras arrastado para a barra');
    // E a aba arrastada de volta para a mesa vira painel de novo.
    const tab = await p.locator('.op-drawer-tab[data-tool="cameras"]').boundingBox(), g = await p.locator('.free-grid').boundingBox();
    await p.mouse.move(tab.x + 20, tab.y + tab.height / 2); await p.mouse.down();
    for (let i = 1; i <= 12; i++) await p.mouse.move(tab.x + 20 + (g.x + 200 - tab.x) * i / 12, tab.y + (g.y + g.height * 0.6 - tab.y) * i / 12);
    await p.mouse.up(); await p.waitForTimeout(400);
    assert.equal(await where('cameras'), 'operation', 'aba arrastada de volta para a mesa');

    // 4) ✕ no título tira da Operação; em Funções, "Voltar para a Operação" devolve (para a barra).
    await p.click('.dock-panel[data-tool="layers"] .dock-remove'); await p.waitForTimeout(300);
    assert.equal(await where('layers'), 'effects', 'Áudio master guardado em Funções');
    await p.click('#freeDone'); await p.click('[data-page="effects"]'); await p.waitForTimeout(1200);
    const back = p.locator('.funcs-row', { hasText: 'Áudio master' }).locator('button');
    await back.click(); await p.waitForTimeout(300);
    assert.equal(await where('layers'), 'drawer', 'Áudio master voltou para a barra da Operação');
    // Botão de Comandos escondido volta por Funções.
    await p.locator('.funcs-row', { hasText: 'TRACKING' }).locator('button').click(); await p.waitForTimeout(300);
    assert(!(await p.evaluate(() => andromedaCommands.layout().hidden.includes('tracking'))), 'TRACKING voltou aos Comandos');
    // O layout fica salvo: depois de recarregar, continua igual.
    await p.reload(); await p.waitForTimeout(2500);
    assert.equal(await where('layers'), 'drawer', 'layout salvo depois de recarregar');

    // 5) Áudio do programa pela mesa de som USB: câmeras em OFF, canal MESA USB no master; voltar a Câmeras restaura.
    await p.click('[data-page="operation"]'); await p.click('.op-drawer-tab[data-tool="audio"]'); await p.waitForTimeout(300);
    await p.evaluate(() => { audioMixer.settings[0].mode = 'afv'; audioMixer.settings[1].mode = 'on'; });
    await p.click('#usbAudio [data-origin="usb"]');
    await until(() => p.evaluate(() => andromedaUsbAudio.state().live), 10000, 'mesa USB ligada');
    const st = await p.evaluate(() => ({ ...andromedaUsbAudio.state(), cams: audioMixer.settings.slice(0, 3).map(s => s.mode) }));
    assert.deepEqual(st.cams, ['off', 'off', 'off'], 'câmeras em OFF com a mesa de som');
    assert(st.gain > 0.5, 'canal MESA USB aberto no master');
    // A entrada de teste do Chromium é um bipe por segundo: mede o pico durante 2,5 s.
    const level = await p.evaluate(async () => { const a = audioMixer.analyser, d = new Float32Array(a.fftSize); let peak = 0; const end = performance.now() + 2500; while (performance.now() < end) { a.getFloatTimeDomainData(d); for (const v of d) peak = Math.max(peak, Math.abs(v)); await new Promise(r => setTimeout(r, 10)); } return peak; });
    assert(level > 0.001, 'som da entrada USB chega ao master (pico ' + level.toFixed(4) + ')');
    await p.click('#usbAudio [data-origin="cams"]'); await p.waitForTimeout(300);
    const after = await p.evaluate(() => ({ ...andromedaUsbAudio.state(), cams: audioMixer.settings.slice(0, 2).map(s => s.mode) }));
    assert.deepEqual(after.cams, ['afv', 'on'], 'modos das câmeras voltam ao sair da mesa USB');
    assert(!after.live, 'entrada USB desligada no modo Câmeras');
    // 6) Canal TRILHA no Mixer de áudio: o volume é o da Trilha (o painel acompanha) e não entra na contagem de câmeras.
    assert(await visible('.trilha-strip'), 'canal TRILHA no mixer');
    await p.locator('.trilha-strip input[type=range]').fill('35');
    assert.equal(await p.evaluate(() => andromedaTrilha.settings.volume), 35, 'volume da Trilha mudou pelo mixer');
    assert.equal(await p.evaluate(() => document.getElementById('trVolume').value), '35', 'painel da Trilha acompanha');
    assert.equal(await p.locator('.trilha-strip output').textContent(), '35%');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.source-strip:not(.aux-strip)').length >= 3 && !document.querySelector('.source-strip:not(.aux-strip).trilha-strip')), true, 'canais das câmeras intactos');
    await p.evaluate(() => { const v = document.getElementById('trVolume'); v.value = '70'; v.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await p.locator('.trilha-strip input[type=range]').inputValue(), '70', 'mexer no painel da Trilha move o mixer');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: layout padrão, barra de ajustes com arrastar (painel → barra → mesa), Funções (tirar e voltar), Comandos 3 por linha, áudio do programa pela mesa de som USB, volume da Trilha no mixer (pico ' + level.toFixed(3) + ')');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser.close(); bridge.close?.(); process.exit(process.exitCode || 0); }
})();
