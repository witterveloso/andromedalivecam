'use strict';
// Câmera chegando com a LIVE NO AR: a mesa gera o convite durante a live, o Andrômeda Cam conecta e a imagem chega; o operador
// reabre o MESMO link e a câmera volta. Precisa de Playwright (Chromium); sem ele, o teste é pulado.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(200); } throw Error('tempo esgotado: ' + what); };
(async () => {
  // Conexão direta Andrômeda: o celular abre o convite no endereço da própria mesa (HTTPS com o certificado da mesa) e fala
  // direto com ela. Nenhum ponto de encontro, nenhum servidor de terceiros.
  const env = { ...process.env, ANDROMEDA_RELAY_URLS: '', ANDROMEDA_DATA_DIR: fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'camlive-')) };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 15000, 'serviço');
    const desk = await (await browser.newContext({ permissions: ['microphone'] })).newPage(); desk.on('pageerror', e => errors.push('mesa: ' + e.message));
    await desk.goto('http://localhost:3180/'); await desk.waitForTimeout(1500);
    // Live no ar (só gravando, para não depender de plataforma): a partir daqui tudo acontece com a transmissão rodando.
    const rec = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'camlive-rec-'));
    await desk.evaluate(dir => { const m = andromedaBroadcast.model; Object.assign(m, { mode: 'record', record: true, dir, recordFormats: '16:9', policy: 'fixed' }); andromedaBroadcast.save(); }, rec);
    await desk.evaluate(() => startBroadcast());
    await until(() => desk.evaluate(() => liveTx.phase === 'sending'), 60000, 'live no ar');
    const inv = await desk.evaluate(async () => { const s = await (await fetch('/api/session')).json(); return (await fetch('/api/cam/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': s.token }, body: JSON.stringify({ slot: 0, name: 'CAM 1 — Palco', profile: { width: 1280, height: 720, fps: 30, bitrate: 3 } }) })).json(); });
    assert.match(inv.url || '', /^http:\/\/[^/]+\/cam\/#[0-9a-f]{48}$/, 'convite direto gerado com a live no ar: ' + JSON.stringify(inv));
    assert(['direta', 'rede-local'].includes(inv.route), 'caminho Andrômeda: ' + inv.route);
    // O convite aponta para o endereço da mesa (IP público, ou o da rede local); o ensaio abre o mesmo convite pelo endereço local
    // do computador (o navegador de teste deste ambiente não alcança o IP externo da própria máquina).
    // O certificado é da própria mesa: no celular, "Avançado → Continuar" na 1ª vez; aqui, o navegador de teste aceita.
    const camCtx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 430, height: 900 }, ignoreHTTPSErrors: true });
    const join = async () => { const cam = await camCtx.newPage(); cam.on('pageerror', e => errors.push('câmera: ' + e.message)); await cam.goto(inv.url.replace(/^http:\/\/[^/]+/, m => m.replace(/\/\/.+:/, '//127.0.0.1:'))); await cam.waitForURL(/^https:\/\//, { timeout: 10000 }); await cam.waitForTimeout(800); await cam.click('#start'); return cam; };
    const frames = () => desk.evaluate(() => { const el = media[0]?.element; return el && el.videoWidth ? el.videoWidth + 'x' + el.videoHeight : ''; });
    let cam = await join();
    await until(async () => (await desk.evaluate(() => !!cams[0].conn)) && !!(await frames()), 40000, 'imagem da câmera na mesa com a live no ar');
    const first = await frames(); assert(await desk.evaluate(() => liveTx.phase === 'sending'), 'a live continua no ar');
    // O operador fecha e reabre o mesmo link (ou o celular troca de rede).
    await cam.close(); cam = await join();
    await until(async () => (await desk.evaluate(() => !!cams[0].conn)) && !!(await frames()), 40000, 'câmera de volta pelo mesmo link');
    assert(await desk.evaluate(() => liveTx.phase === 'sending'), 'a live seguiu no ar durante a reconexão');
    // Troca de rede sem cair (Wi-Fi ↔ 5G): o caminho da imagem cai; o celular refaz só ele, na MESMA conexão com a mesa.
    await desk.evaluate(() => { camDesk.peers.get('0:media').pc._antiga = true; });
    const repathed = await cam.evaluate(async () => { cam.ws._mesma = true; cam.pcs.get('media').pc.close(); return await repath('network'); });
    assert.equal(repathed, true, 'o celular refez o caminho da imagem');
    await until(() => desk.evaluate(() => { const p = camDesk.peers.get('0:media'); return !!p && !p.pc._antiga && p.pc.connectionState === 'connected'; }), 30000, 'imagem de volta pelo caminho novo');
    assert(await cam.evaluate(() => cam.ws._mesma === true), 'sem reconectar à mesa (mesma conexão)');
    assert(await desk.evaluate(() => liveTx.phase === 'sending'), 'a live seguiu no ar durante a troca de rede');
    // A mesa sabe qual microfone a câmera está usando (aqui, o do aparelho: o navegador de teste não tem microfone externo).
    await until(() => desk.evaluate(() => camDesk.cameras.get(0)?.mic?.source === 'phone' && /MIC DO CELULAR/.test($('#cameraPresence').textContent)), 15000, 'microfone da câmera informado à mesa');
    assert.equal(await cam.evaluate(() => q('#micSource').textContent), 'MIC DO CELULAR');
    // Retorno do DTV sempre ligado: sem botão para liberar; quando o DTV fala, o celular mostra "DTV FALANDO" e apaga quando ele para.
    assert(await cam.evaluate(() => q('#hear').hidden), 'sem botão de liberar o retorno');
    await desk.click('[data-page="effects"]'); // 0.45: o intercom fica em Funções no padrão
     await desk.click('#dtvEnable'); await until(() => desk.evaluate(() => !$('#dtvTalk').disabled), 15000, 'intercom do DTV habilitado');
    await until(() => cam.evaluate(() => { const a = q('#returnAudio'); return !!a.srcObject && !a.paused; }), 15000, 'retorno do DTV tocando sozinho no celular');
    assert(await cam.evaluate(() => q('#dtvTalking').hidden), 'sem aviso enquanto o DTV não fala');
    await desk.evaluate(() => setDtvTalk(true));
    await until(() => cam.evaluate(() => !q('#dtvTalking').hidden && document.body.dataset.dtv === 'on'), 15000, 'aviso DTV FALANDO no celular');
    await desk.evaluate(() => setDtvTalk(false));
    await until(() => cam.evaluate(() => q('#dtvTalking').hidden), 15000, 'aviso some quando o DTV para de falar');
    await desk.evaluate(() => stopTransport()); await until(() => desk.evaluate(() => liveTx.phase === 'idle'), 20000, 'live encerrada');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), []);
    console.log('PASS: com a live no ar: convite direto (' + inv.route + ') gerado, câmera conectou (' + first + '), voltou pelo mesmo link, trocou de rede sem cair, retorno do DTV sempre ligado com aviso DTV FALANDO, live seguiu no ar');
  } finally { await browser.close(); server.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
