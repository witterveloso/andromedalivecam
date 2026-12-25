'use strict';
// PTZ NA MESA (0.58): a mesa de verdade (index.html com todos os scripts, no jsdom) + o serviço local de verdade + o simulador
// VISCA. Pelo painel Câmeras IP liga o controle PTZ no CAM 3 e testa o movimento; no Controle de câmera, o joystick gira a
// câmera e soltar para; zoom contínuo; PARAR e Esc; posições gravadas na câmera, com nome, chamadas pelo painel e pelas
// MARCAÇÕES; com o controle desligado, nada chega à câmera; o painel de tracking mostra as opções da PTZ.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm'), { once } = require('node:events');
const { JSDOM } = require('jsdom');
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { createViscaSim } = require('./helpers/visca-sim.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (!(await fn())) { if (Date.now() > end) throw Error('tempo esgotado: ' + what); await wait(20); } };

test('PTZ na mesa: ligar, testar, joystick, zoom, PARAR, Esc, posições com nome e MARCAÇÕES', async () => {
  const sim = createViscaSim({ protocol: 'sony' }), simPort = await sim.listen(), port = 3298;
  const bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ptz-mesa-')), audit: createAudit({ write: false }) }); bridge.listen(); await once(bridge.server, 'listening');
  const base = 'http://localhost:' + port, root = path.join(__dirname, '..', 'public');
  const dom = new JSDOM(fs.readFileSync(root + '/index.html', 'utf8'), { url: base, runScripts: 'outside-only', pretendToBeVisual: true }), w = dom.window, ctx = dom.getInternalVMContext();
  try {
    // Como no teste da mesa: relógios parados (o envio da PTZ é chamado à mão), tela sem desenho; mas o fetch vai ao serviço local de verdade.
    w.setInterval = () => 1; w.setTimeout = (fn, ms) => (ms <= 0 ? setTimeout(fn, 0) : 1); w.requestAnimationFrame = () => 1; w.structuredClone = structuredClone; w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
    w.fetch = (u, o) => (/^\/api\/(session|ptz\/)/.test(String(u)) ? fetch(new URL(u, base), o).then(r => ({ ok: r.ok, status: r.status, json: () => r.json() })) : new Promise(() => {}));
    w.HTMLCanvasElement.prototype.getContext = function () { return new Proxy({ canvas: this, measureText: () => ({ width: 20 }), createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }) }, { get: (t, k) => (k in t ? t[k] : () => {}) }); };
    w.HTMLMediaElement.prototype.play = () => Promise.resolve(); w.HTMLMediaElement.prototype.pause = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; w.HTMLElement.prototype.scrollIntoView = () => {};
    for (const el of [...w.document.scripts]) vm.runInContext(el.src ? fs.readFileSync(root + '/' + el.getAttribute('src').slice(1), 'utf8') : el.textContent, ctx, { filename: el.src || 'inline.js' });
    const q = s => w.document.querySelector(s), run = code => vm.runInContext(code, ctx), ev = (el, type, init = {}) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
    const change = (sel, value) => { const el = q(sel); el.value = value; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
    const pump = async () => { run('andromedaPtz.pump()'); await wait(60); };

    // 1) Câmeras IP → Controle PTZ no CAM 3: o IP vem do endereço RTSP; a porta padrão da Sony; Testar movimento
    assert(q('#ipPtz') && q('#ipPtzTest'), 'campos do controle PTZ no painel Câmeras IP');
    change('#ipSlot', '2'); q('#ipUrl').value = 'rtsp://127.0.0.1:554/stream1'; change('#ipPtz', 'sony');
    assert.equal(q('#ipPtzHost').value, '127.0.0.1', 'IP preenchido pelo endereço RTSP'); assert.equal(q('#ipPtzPort').value, '52381', 'porta padrão do VISCA da Sony');
    change('#ipPtzPort', String(simPort));
    await until(() => run('andromedaPtz.has(2)'), 3000, 'controle PTZ ligado no serviço local');
    assert.equal(sim.commands().length, 0, 'ligar o controle não move a câmera');
    q('#ipPtzTest').click(); await until(() => /respondeu: girou e voltou/.test(q('#ipPtzStatus').textContent), 5000, 'teste de movimento');
    assert(sim.hex().some(h => /^81010601..010203ff$/.test(h)) && sim.hex().some(h => /^81010601..010103ff$/.test(h)), 'girou para a direita e voltou');
    assert.deepEqual(JSON.parse(w.localStorage.getItem('andromeda.ptz.v1'))['2'], { protocol: 'sony', host: '127.0.0.1', port: simPort }, 'configuração lembrada no computador');

    // 2) Controle de câmera DESLIGADO: nada sai
    run('camCtlSetEnabled(false)'); change('#camCtlSlot', '2'); sim.clear();
    assert.equal(run('andromedaPtz.hand(2, { pan: 1 })'), false); await pump(); assert.equal(sim.commands().length, 0, 'desligado, nada chega à câmera');
    // 3) Ativo: o painel da PTZ toma o lugar do painel do celular
    run('camCtlSetEnabled(true)'); run('camCtlPaint()');
    assert.equal(q('.camctl-ptz').hidden, false, 'painel da PTZ visível'); assert.equal(q('.camctl-body').hidden, true); assert.equal(q('#camCtlEmpty').hidden, true);
    assert.match(q('#camCtlSlot').options[2].textContent, /· PTZ/);
    // joystick: arrastar até a borda direita gira para a direita na velocidade escolhida (70%); soltar para
    const joy = q('#ptzJoy'); joy.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 });
    ev(joy, 'pointerdown', { clientX: 200, clientY: 50 }); await pump();
    await until(() => sim.hex().includes('8101060111010203ff'), 2000, 'girar à direita');
    assert(sim.hex().includes('8101060111010203ff'), 'velocidade 0x11 (70%) para a direita, sem inclinar');
    ev(joy, 'pointermove', { clientX: 100, clientY: 0 }); await pump(); assert(sim.hex().some(h => /^8101060101..0301ff$/.test(h)), 'para cima: só inclinar');
    sim.clear(); ev(joy, 'pointerup'); await pump(); await until(() => sim.hex().filter(h => h === '8101060101010303ff').length >= 2, 2000, 'soltou, parou');
    // zoom contínuo: a barra volta ao centro ao soltar
    const zoom = q('#ptzZoom'); zoom.value = '0.8'; zoom.dispatchEvent(new w.Event('input', { bubbles: true })); await pump();
    await until(() => sim.hex().includes('8101040726ff'), 2000, 'fechar o zoom'); sim.clear(); zoom.dispatchEvent(new w.Event('change', { bubbles: true })); await pump();
    assert.equal(zoom.value, '0'); await until(() => sim.hex().includes('8101040700ff'), 2000, 'parar o zoom');
    // PARAR e Esc
    ev(joy, 'pointerdown', { clientX: 0, clientY: 50 }); await pump(); sim.clear(); q('#ptzStop').click(); await until(() => sim.hex().includes('8101060101010303ff'), 2000, 'PARAR');
    ev(joy, 'pointerup'); await pump();
    run("andromedaPtz.hand(2, { pan: -0.5 })"); await pump(); sim.clear();
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await until(() => sim.hex().includes('8101060101010303ff'), 2000, 'Esc para a câmera');

    // 4) Posições na câmera: GRAVAR, NOMEAR, CHAMAR (com a velocidade de "Chegar em")
    const mode = m => [...q('#ptzPresetMode').children].find(b => b.dataset.pm === m).click(), preset = n => q('#ptzPresets').children[n];
    sim.clear(); mode('save'); preset(0).click(); await until(() => sim.hex().includes('8101043f0100ff'), 2000, 'gravar posição 1 na câmera');
    await until(() => run('andromedaPtz.presets(2)[0]?.name') === 'Posição 1', 1000, 'posição 1 marcada');
    mode('name'); preset(0).click(); const name = preset(0).querySelector('input'); assert.equal(name.hidden, false, 'campo de nome aberto');
    name.value = 'Púlpito'; name.dispatchEvent(new w.Event('change')); run('andromedaPtz.paint()');
    assert.equal(preset(0).querySelector('b').textContent, 'Púlpito');
    change('#ptzGlide', '2'); sim.clear(); preset(0).click(); await until(() => sim.hex().includes('8101043f0200ff'), 2000, 'chamar Púlpito');
    assert(sim.hex().includes('81017e010b000cff'), 'velocidade de chegada de 2 s antes de chamar');
    // MARCAÇÕES (tecla P, 1 a 4) e caixa POSIÇÕES usam as posições da PTZ
    assert.equal(run('andromedaCamCtl.connected(2)'), true); assert.equal(run('andromedaCamCtl.presetOf(2, 0).name'), 'Púlpito'); assert.equal(run('andromedaCamCtl.presetOf(2, 1)'), null);
    sim.clear(); assert.equal(run('andromedaCamCtl.recallFor(2, 0)'), true); await until(() => sim.hex().includes('8101043f0200ff'), 2000, 'chamar pelas MARCAÇÕES');
    // Ao pôr no PREVIEW: chama a posição escolhida (nunca a câmera que está no AR)
    change('#ptzPrv', '0'); assert.equal(JSON.parse(w.localStorage.getItem('andromeda.ptz.opts.v1'))['127.0.0.1:' + simPort].previewRecall, 0);

    // 5) Tracking: opções da PTZ (enquadramento Fechado/Médio/Aberto, voltar para a posição, limites, modo teste)
    run('andromedaTracking.paint()');
    assert.equal(q('#trkPtz').hidden, false, 'opções da PTZ no tracking'); assert.deepEqual([...q('#trkFrame').options].map(o => o.textContent), ['Fechado', 'Médio', 'Aberto']);
    assert([...q('#trkLost').options].some(o => o.textContent === 'Esperar 2 s e voltar para Púlpito'), 'pessoa sumiu: volta para uma posição salva');
    assert.equal(q('#trkPower').disabled, false, 'tracking pode ser ligado na PTZ'); assert(q('#trkTest') && q('dialog.ptz-test'), 'modo teste com vídeo gravado');
    q('#trkTest').click(); assert.equal(q('dialog.ptz-test').open, true); run('andromedaPtzTest.close()');
    // tracking ligado: a pessoa à direita do quadro faz a PTZ girar para a direita; desligar para a câmera
    change('#trkFrame', 'medio'); assert.equal(run('andromedaTracking.config(2).ptzFrame'), 'medio');
    assert.equal(run('andromedaTracking.set(2, true)'), true); sim.clear();
    for (let i = 0; i < 12; i++) { run("andromedaTracking._test.observe(2, { cx: 0.9, cy: 0.4, w: 0.05, h: 0.1, kind: 'face' })"); run('andromedaTracking._test.tick()'); await pump(); }
    await until(() => sim.hex().some(h => /^81010601..010203ff$/.test(h)), 3000, 'tracking gira a PTZ para a direita');
    assert.match(run('andromedaTracking.info(2).status'), /Seguindo o rosto com a PTZ/);
    sim.clear(); run('andromedaTracking.set(2, false)'); await pump(); await until(() => sim.hex().includes('8101060101010303ff'), 2000, 'tracking desligado para a câmera');
    // canal sem PTZ: volta o painel do celular e a lista de enquadramentos do celular
    change('#camCtlSlot', '0'); run('camCtlPaint()'); run('andromedaTracking.paint()'); assert.equal(q('.camctl-ptz').hidden, true); assert.equal(q('#trkPtz').hidden, true); assert.equal(q('#trkFrame').options.length, 5);
  } finally { w.close(); bridge.shutdown(); await wait(80); await sim.close(); }
});
