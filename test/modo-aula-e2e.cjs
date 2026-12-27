'use strict';
// 0.59: MODO AULA (Gravar aula / Aula ao vivo), mesa real no Chromium com câmera falsa.
// Entrar pelo botão AULA; a Operação mostra só a tela da aula; as teclas da aula comandam o
// painel Gravar aula (layout, zoom, holofote, nome, intervalo); gravar com contagem, capítulo marcado no tempo da gravação,
// parar; Aula ao vivo escolhe "transmitir e gravar"; ESC e "Sair do modo aula" devolvem a Operação de sempre.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(100); } throw Error('tempo esgotado: ' + what); };
(async () => {
  const port = 3293, bridge = createBridge({ port, lanPort: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'maula-')), audit: createAudit({ write: false }) }); bridge.listen();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const base = 'http://localhost:' + port + '/';
    await until(async () => { try { return (await fetch(base + 'api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    for (const [w, h] of [[1366, 768], [1920, 1080]]) {
      const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(base); await p.waitForTimeout(2000);
      const S = () => p.evaluate(() => ({ open: andromedaModoAula.isOpen(), s: andromedaAula.settings(), rec: andromedaAula.recording(), counting: andromedaAula.counting(), paused: andromedaAula.paused(), mode: andromedaAula.mode(),
        mainVisible: [...document.querySelectorAll('.main > *')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.className), monitorIn: !!document.querySelector('.ma-screen #aulaMonitor') }));

      // 1) Entrar pelo botão AULA: a Operação mostra só a tela da aula, com o monitor da aula dentro.
      await p.click('#modoAulaNav'); await p.waitForTimeout(400);
      let s = await S();
      assert.equal(s.open, true, 'o botão AULA abre o modo');
      assert.deepEqual(s.mainVisible, ['ma-view'], 'na Operação só a tela da aula aparece: ' + s.mainVisible);
      assert.equal(s.monitorIn, true, 'o monitor da aula vai para a tela do modo');
      const fit = await p.evaluate(() => { const r = [...document.querySelectorAll('.ma-view .ma-k, .ma-view .ma-big, .ma-view .ma-mk')].map(b => b.getBoundingClientRect()); const v = document.querySelector('.ma-view').getBoundingClientRect();
        return { over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, out: r.filter(b => b.right > v.right + 1 || b.bottom > innerHeight + 1).length, n: r.length }; });
      assert(fit.n >= 20, 'teclas da aula na tela: ' + fit.n);
      assert.equal(fit.out, 0, w + 'x' + h + ': nenhuma tecla para fora da tela');
      assert(fit.over <= 4 && fit.wide <= 0, w + 'x' + h + ': a tela da aula cabe sem rolar (' + fit.over + ' / ' + fit.wide + ')');
      const press = async k => { await p.click('.ma-k[data-k="' + k + '"]'); await p.waitForTimeout(80); };
      const pressed = k => p.getAttribute('.ma-k[data-k="' + k + '"]', 'aria-pressed');

      // 2) Teclas da aula: layout, zoom/holofote no clique, nome, intervalo — e o atalho de teclado.
      await press('lay-lado'); assert.equal((await S()).s.layout, 'lado', 'LADO A LADO troca o layout'); assert.equal(await pressed('lay-lado'), 'true');
      await p.keyboard.press('2'); await p.waitForTimeout(100); assert.equal((await S()).s.layout, 'tela', 'tecla 2 = SÓ A TELA');
      await press('zoom'); assert.equal((await S()).s.clickAction, 'zoom', 'ZOOM: clique na imagem dá zoom');
      await p.keyboard.press('h'); await p.waitForTimeout(100); assert.equal((await S()).s.clickAction, 'holofote', 'H: holofote');
      await press('spot'); assert.equal((await S()).s.clickAction, 'controlar', 'HOLOFOTE de novo volta a controlar o slide');
      await press('nome'); assert.equal(await p.evaluate(() => document.querySelector('.ma-dialog').open), true, 'NOME sem nome abre os ajustes no Nome na tela');
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      assert.equal((await S()).open, true, 'ESC fecha a janela de ajustes e continua no modo aula');
      assert.equal(await p.evaluate(() => andromedaAula.panel.closest('.ma-dialog')), null, 'ao fechar, o painel Gravar aula volta para o lugar dele');
      await p.evaluate(() => andromedaAula.set('name', 'Prof. Teste'));
      await press('nome'); assert.equal((await S()).s.nameOn, true, 'NOME liga o nome do professor');
      await press('pausa'); assert.equal((await S()).paused, true, 'INTERVALO põe o "já voltamos"');
      await p.waitForTimeout(700);
      const lum = await p.evaluate(() => { const c = andromedaAula.canvas, g = c.getContext('2d'), d = g.getImageData(c.width * .3, c.height * .42, c.width * .4, c.height * .06).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230) n++; return n; });
      assert(lum > 500, 'o cartão "Já voltamos" aparece na imagem da aula (' + lum + ' px de texto)');
      await p.keyboard.press('i'); await p.waitForTimeout(100); assert.equal((await S()).paused, false, 'I tira o intervalo');

      // 3) Gravar: contagem, capítulo no tempo da gravação, parar.
      await p.evaluate(() => andromedaAula.set('countdown', 3));
      await p.click('.ma-recrow [data-a="start"]'); await p.waitForTimeout(300);
      assert.equal((await S()).counting, true, 'GRAVAR começa a contagem');
      await until(async () => (await S()).rec, 9000, 'gravação começar');
      assert.equal((await S()).mode, 'record', 'Gravar aula grava em Só gravar');
      await until(async () => /GRAVANDO \d\d:\d\d/.test(await p.textContent('.ma-live')), 2000, 'o topo do monitor mostrar GRAVANDO e o tempo');
      await p.waitForTimeout(1200); await p.keyboard.press('c'); await p.waitForTimeout(150);
      const ch = await p.evaluate(() => andromedaModoAula.chapters());
      assert.equal(ch.length, 2, 'Início + capítulo marcado'); assert.equal(ch[0].t, 0, 'o primeiro capítulo é 00:00 (regra do YouTube)'); assert(ch[1].t >= 1000, 'capítulo no tempo da gravação: ' + ch[1].t);
      assert.match(await p.evaluate(() => andromedaModoAula.chapterText()), /^00:00 Início\n00:0[1-9] Capítulo 1$/, 'capítulos no formato do YouTube');
      assert.equal(await p.isDisabled('.ma-kind [data-kind="vivo"]'), true, 'gravando, não dá para trocar para Aula ao vivo');
      await p.click('.ma-recrow [data-a="stop"]');
      await until(async () => !(await S()).rec, 8000, 'gravação parar');

      // 4) Aula ao vivo: GRAVAR JUNTO escolhe "transmitir e gravar".
      await p.click('.ma-kind [data-kind="vivo"]'); await p.waitForTimeout(300);
      assert.equal(await p.textContent('.ma-recbox h4'), 'TRANSMISSÃO', 'Aula ao vivo mostra TRANSMISSÃO');
      assert.match(await p.textContent('.ma-recrow'), /IR AO VIVO.*GRAVAR JUNTO.*ENCERRAR/s);
      assert.equal(await p.evaluate(() => { andromedaAula.record('both'); const m = andromedaAula.mode(); andromedaAula.record(); return m; }), 'both', 'ao vivo com gravar junto = transmitir e gravar');

      // 5) Sair: ESC volta à Operação mas mantém o modo aula; "Sair do modo aula" devolve a Operação de sempre e o monitor ao painel.
      await p.click('[data-a="sair"]'); await p.waitForTimeout(300);
      s = await S();
      assert.equal(s.open, false, 'Sair do modo aula fecha o modo');
      assert(s.mainVisible.length > 1 && !s.mainVisible.includes('ma-view'), 'a Operação de sempre volta: ' + s.mainVisible);
      assert.equal(await p.evaluate(() => andromedaAula.panel.contains(andromedaAula.monitor)), true, 'o monitor volta para o painel Gravar aula');
      // 6) O botão AULA fica antes de AJUDA (AJUDA continua colada em PERSONALIZAR); o modelo Gravar aula de Personalizar segue como antes.
      assert.deepEqual(await p.evaluate(() => { const b = [...document.querySelector('#modoAulaNav').parentNode.children].map(x => x.textContent.trim()); const i = b.indexOf('AULA'); return b.slice(i, i + 3); }), ['AULA', 'AJUDA', 'PERSONALIZAR']);
      await p.click('#modoAulaNav'); await p.waitForTimeout(300);
      assert.equal((await S()).open, true, 'AULA abre o modo de novo');
      // 7) O modo é lembrado ao abrir a mesa de novo.
      await p.reload(); await p.waitForTimeout(2000);
      assert.equal((await S()).open, true, 'o modo aula volta aberto ao recarregar');
      await p.click('[data-a="sair"]');
      await p.context().close();
    }
    // 8) Joystick do Controlar câmera (celular): empurrar move o recorte com velocidade, soltar volta a alavanca ao centro e o
    // recorte fica onde parou; segurar T aproxima e W abre o zoom; o mapa mostra o recorte do tamanho de 1/zoom.
    {
      const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(base); await p.waitForTimeout(1500);
      // 0.60: botão TELA CHEIA no canto direito do topo: entra e sai da tela cheia e mostra o estado.
      assert.equal(await p.evaluate(() => { const b = document.querySelector('#telaCheiaNav'), r = b.getBoundingClientRect(); return !!b.closest('.topbar') && r.right <= innerWidth && r.right > innerWidth - 120 && r.width > 0; }), true, 'TELA CHEIA no canto direito do topo');
      await p.click('#telaCheiaNav'); await until(() => p.evaluate(() => !!document.fullscreenElement), 3000, 'entrar na tela cheia');
      assert.equal(await p.getAttribute('#telaCheiaNav', 'aria-pressed'), 'true'); assert.match(await p.textContent('#telaCheiaNav'), /SAIR DA TELA CHEIA/);
      await p.click('#telaCheiaNav'); await until(() => p.evaluate(() => !document.fullscreenElement), 3000, 'sair da tela cheia');
      assert.equal(await p.getAttribute('#telaCheiaNav', 'aria-pressed'), 'false');
      // 0.60: o topo nunca corta o NO AR (lâmpada de estúdio) nem o REC, do notebook (1280) ao monitor 2560.
      for (const w of [1280, 1366, 1440, 1600, 1700, 1800, 1920, 2560]) {
        await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(150);
        const t = await p.evaluate(() => { const c = document.querySelector('.topbar-center'), vis = [...c.children].filter(e => getComputedStyle(e).display !== 'none'); return { need: vis.reduce((a, e) => a + e.getBoundingClientRect().width, 0), cw: c.clientWidth, text: vis.map(e => e.textContent.trim()).join(' '), wide: document.documentElement.scrollWidth - innerWidth }; });
        assert(t.need + 12 <= t.cw, w + ' px: o topo corta os indicadores ou fica sem folga de 12 px para fontes um pouco mais largas ('  + Math.round(t.need) + ' > ' + t.cw + ')');
        assert(/PARADO|NO AR/.test(t.text) && /REC/.test(t.text), w + ' px: NO AR e REC sempre à vista: ' + t.text);
        assert(t.wide <= 0, w + ' px: a página não rola de lado');
      }
      await p.setViewportSize({ width: 1600, height: 900 });
      await p.click('text=FUNÇÕES'); await p.waitForTimeout(500);
      await p.evaluate(() => { window.__sent = []; camSend = m => { if (m.type === 'control') __sent.push(m); }; camCtlSetEnabled(true);
        andromedaCamCtl.caps({ slot: 0, lenses: [{ id: 'w', name: '1×', kind: 'principal', active: true }], zoom: { min: 1, max: 5, value: 2, native: true } }); camCtlPaint(); });
      const C = () => p.evaluate(() => ({ pan: camCtl.caps.get(0).pan, zoom: camCtl.caps.get(0).zoom.value, sent: __sent.slice(), knob: document.querySelector('#camCtlKnob').style.transform, crop: document.querySelector('#camCtlCrop').style.width }));
      assert.equal((await C()).crop, '50%', 'zoom 2× = recorte de metade do quadro no mapa');
      // Posição do joystick só depois que a página parou de se acomodar (duas leituras iguais): pegar a alavanca fora do centro
      // dava movimento vertical e velocidade menor (falha intermitente).
      // Em 1600×900 o joystick fica na borda de baixo da janela; com as fontes do CI (um pouco maiores) o centro dele caía fora
      // da área visível e o cursor parava na borda, acima do centro (lia "para cima"). Como uma pessoa: rola até ele aparecer.
      await p.locator('#camCtlJoy').scrollIntoViewIfNeeded();
      let j = await p.locator('#camCtlJoy').boundingBox();
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(100); const b = await p.locator('#camCtlJoy').boundingBox(); if (Math.abs(b.x - j.x) < .5 && Math.abs(b.y - j.y) < .5) { j = b; break; } j = b; }
      assert(j.y >= 0 && j.y + j.height <= 900, 'joystick inteiro na área visível antes de pegar: ' + JSON.stringify(j));
      await p.mouse.move(j.x + j.width / 2, j.y + j.height / 2); await p.mouse.down(); await p.mouse.move(j.x + j.width * .98, j.y + j.height / 2, { steps: 3 });
      // 0.63: a página se mexe durante o arrasto (aviso que aparece acima do painel): com o dedo parado, a direção não muda.
      await p.evaluate(() => { document.querySelector('#camCtlJoy').closest('.camctl-frame').style.setProperty('transform', 'translateY(60px)', 'important'); });
      const moved = (await p.locator('#camCtlJoy').boundingBox()).y - j.y;
      assert(Math.abs(moved) > 20, 'o teste desloca de fato o painel no meio do arrasto: ' + moved);
      await p.mouse.move(j.x + j.width * .98 + 1, j.y + j.height / 2);
      await p.waitForTimeout(250); const mid = (await C()).pan.x;
      // Segurando parado, o recorte continua andando (velocidade, não posição). Espera até 2 s em vez de uma janela fixa:
      // numa máquina ocupada a animação entrega menos quadros em 350 ms (falhava 1 vez em 4).
      let c = await C(); const end = Date.now() + 2000;
      while (!(c.pan.x > mid + .1 && c.pan.x > .3) && Date.now() < end) { await p.waitForTimeout(50); c = await C(); }
      assert(c.pan.x > mid + .1 && c.pan.x > .3, 'segurando o joystick à direita, o recorte continua andando: ' + mid + ' → ' + c.pan.x);
      assert(Math.abs(c.pan.y) < .05, 'sem subir nem descer (mesmo com o painel deslocado no meio do arrasto): ' + c.pan.y);
      await p.evaluate(() => document.querySelector('#camCtlJoy').closest('.camctl-frame').style.removeProperty('transform'));
      assert(c.sent.some(m => m.pan && m.pan.x > .1), 'a posição do recorte vai para o celular');
      assert(c.sent.length < 20, 'no máximo ~15 envios por segundo: ' + c.sent.length);
      await p.mouse.up(); await p.waitForTimeout(300);
      const stop = await C(); await p.waitForTimeout(300); c = await C();
      assert.equal(c.pan.x, stop.pan.x, 'soltou: o recorte fica onde parou');
      assert.match(c.knob, /calc\(-50%( \+ 0%)?\)/, 'soltou: a alavanca volta ao centro');
      assert.deepEqual(c.sent.at(-1).pan, c.pan, 'o último envio é a posição onde parou');
      await p.keyboard.press('Tab'); await p.focus('#camCtlJoy'); await p.keyboard.down('ArrowUp'); await p.waitForTimeout(400); await p.keyboard.up('ArrowUp'); await p.waitForTimeout(100);
      assert((await C()).pan.y < -.1, 'seta para cima no joystick sobe o recorte');
      const t = await p.locator('.camctl-body .camctl-rocker [data-z="1"]').boundingBox();
      await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(150);
      c = await C(); assert(c.zoom > 2.3, 'segurar T aproxima: ' + c.zoom); assert.equal(c.sent.at(-1).zoom, Math.round(c.zoom * 100) / 100, 'o zoom final vai para o celular');
      assert(parseFloat(c.crop) < 45, 'o recorte no mapa diminui com o zoom: ' + c.crop);
      const wz = await p.locator('.camctl-body .camctl-rocker [data-z="-1"]').boundingBox();
      await p.mouse.move(wz.x + wz.width / 2, wz.y + wz.height / 2); await p.mouse.down(); await p.waitForTimeout(5000); await p.mouse.up(); await p.waitForTimeout(150);
      assert.equal((await C()).zoom, 1, 'segurar W abre até o mínimo da lente, sem passar');
      // PTZ: o mesmo joystick redondo com T/W (os botões seguram o zoom da PTZ pelo mesmo caminho do − Abrir / + Fechar).
      assert.equal(await p.evaluate(() => { const j = document.querySelector('#ptzJoy'); return j.classList.contains('camctl-joy') && !!j.parentElement.querySelector('.camctl-rocker .ptz-hold[data-z="1"]'); }), true, 'PTZ com o mesmo joystick e T/W');
      await p.context().close();
    }
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('ok — Modo Aula: tela própria, teclas da aula, intervalo, gravar com contagem e capítulos, ao vivo e sair; joystick do Controlar câmera; botão TELA CHEIA; topo inteiro de 1280 a 2560');
  } finally { await browser.close(); bridge.shutdown?.(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
