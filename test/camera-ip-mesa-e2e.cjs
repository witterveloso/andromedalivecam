'use strict';
// CÂMERA IP (RTSP) NA MESA DE VERDADE (0.53): a mesa (Chromium) + serviço local + uma "câmera IP" de teste (servidor RTSP com
// senha, alimentado pelo FFmpeg em 1920×1080 25 q/s com som). Pelo painel Câmeras IP: cola o endereço com usuário e senha
// (os campos se separam), conecta no CAM 2 e confere que a imagem chega ao canal em 1920×1080, com o rótulo e o botão certos,
// que o estado mostra resolução, codec, q/s e som, que a senha não fica no computador, que senha errada avisa e para, e que
// desconectar libera o canal. Precisa de Playwright e do FFmpeg do projeto; sem eles, o teste é pulado.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const { createRtspServer } = require('./rtsp-servidor.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-ip-mesa-'));
const SENHA = 'Culto@2026#';

(async () => {
  const cam = createRtspServer({ path: '/cam/realmonitor', user: 'igreja', password: SENHA }), port = await cam.listen();
  const pub = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'rtsp', '-rtsp_transport', 'tcp', 'rtsp://127.0.0.1:' + port + '/cam/realmonitor'], { stdio: 'ignore' });
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '', ANDROMEDA_DISTRIBUIDOR_URL: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    await until(() => cam.publishing, 15000, 'câmera de teste no ar');
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1500, height: 1100 }, deviceScaleFactor: Number(process.env.SHOT_SCALE || 1) })).newPage();
    p.on('pageerror', e => errors.push(e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' | ').trim()));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.evaluate(() => openWorkspace('configuration')); await p.waitForTimeout(300);
    assert(await p.isVisible('#ipUrl'), 'painel Câmeras IP visível na página Câmera');
    await p.selectOption('#ipSlot', '1');
    // Endereço colado com usuário e senha: separa nos campos, a senha some do endereço.
    const colado = 'rtsp://igreja:' + encodeURIComponent(SENHA) + '@127.0.0.1:' + port + '/cam/realmonitor';
    await p.fill('#ipUrl', colado); await p.dispatchEvent('#ipUrl', 'change');
    assert.equal(await p.inputValue('#ipUrl'), 'rtsp://127.0.0.1:' + port + '/cam/realmonitor');
    assert.equal(await p.inputValue('#ipUser'), 'igreja'); assert.equal(await p.inputValue('#ipPass'), SENHA);
    await p.click('#ipStart');
    await until(() => p.evaluate(() => media[1]?.remote && media[1].element?.naturalWidth === 1920), 25000, 'imagem da câmera IP no CAM 2');
    await until(() => p.evaluate(() => cams[1].conn), 5000, 'canal marcado como conectado (consulta de estado a cada segundo)');
    const canal = await p.evaluate(() => ({ w: media[1].element.naturalWidth, h: media[1].element.naturalHeight, rotulo: sources[1], botao: document.querySelectorAll('.conn-toggle')[1].textContent, conectado: cams[1].conn }));
    assert.deepEqual(canal, { w: 1920, h: 1080, rotulo: 'CAM 2 · Câmera IP', botao: 'RTSP ●', conectado: true });
    assert.equal(await p.evaluate(() => media[1].ip), true, 'o canal sabe que é câmera IP (rótulos do PGM e do Preview)');
    await until(() => p.evaluate(() => /Recebendo · 1920×1080 · H\.264 · 25 q\/s · com som/.test(document.querySelector('#ipStatus').textContent)), 10000, 'estado da câmera no painel');
    const estado = await p.textContent('#ipStatus');
    assert(await p.isDisabled('#ipStart')); assert(!(await p.isDisabled('#ipStop'))); assert(await p.isDisabled('#ipUrl'));
    assert.match(await p.evaluate(() => document.querySelector('#ipSlot').options[1].textContent), /CAM 2 · câmera IP ●/);
    const guardado = await p.evaluate(() => JSON.stringify(localStorage));
    assert(!guardado.includes(SENHA) && !guardado.includes(encodeURIComponent(SENHA)), 'a senha não fica no computador');
    assert(guardado.includes('/cam/realmonitor'), 'o endereço fica lembrado no computador');
    assert(!(await (await fetch('http://localhost:3180/api/input/status')).text()).includes('Culto'), 'a senha não sai no estado');
    // O painel Blackmagic não mexe no canal ocupado pela câmera IP.
    await p.selectOption('#bmSlot', '1'); await p.waitForTimeout(1300);
    assert.match(await p.textContent('#bmStatus'), /câmera IP/); assert(await p.isDisabled('#bmStart'));
    if (process.env.SHOT) { await p.evaluate(() => document.querySelector('.ip-panel').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await (await p.$('.ip-panel')).screenshot({ path: process.env.SHOT }); }
    if (process.env.SHOT_MESA) { await p.evaluate(() => openWorkspace('operation')); await p.waitForTimeout(1500); await p.screenshot({ path: process.env.SHOT_MESA }); await p.evaluate(() => openWorkspace('configuration')); }
    // A mesa recarregada (o serviço continua recebendo): o painel mostra a câmera conectada, sem a senha.
    await p.reload(); await p.waitForTimeout(1500); await p.evaluate(() => openWorkspace('configuration')); await p.selectOption('#ipSlot', '1');
    await until(() => p.evaluate(() => media[1]?.element?.naturalWidth === 1920 && document.querySelector('#ipUrl').value.includes('/cam/realmonitor')), 20000, 'câmera de volta depois de recarregar a mesa');
    assert.equal(await p.inputValue('#ipPass'), ''); assert.equal(await p.getAttribute('#ipPass', 'placeholder'), 'guardada no programa');
    // Desconectar libera o canal.
    await p.click('#ipStop');
    await until(() => p.evaluate(() => !media[1]?.remote && sources[1] === 'CAM 2'), 10000, 'canal liberado');
    // Senha errada: avisa e para (não fica tentando e bloqueando o usuário na câmera).
    await p.fill('#ipPass', 'errada'); await p.click('#ipStart');
    await until(() => p.evaluate(() => /usuário ou a senha/.test(document.querySelector('#ipStatus').textContent)), 15000, 'aviso de senha errada');
    assert(!(await p.isDisabled('#ipStart')), 'pode tentar de novo');
    assert.deepEqual(errors, [], 'sem erro na mesa');
    console.log('PASS câmera IP na mesa: ' + estado.trim());
  } catch (e) {
    console.error(e); try { console.error(fs.readFileSync(path.join(work, 'servico.log'), 'utf8').slice(-3000)); } catch { /* sem registro */ }
    process.exitCode = 1;
  } finally {
    await browser.close(); server.kill(); pub.kill(); cam.close();
  }
})();
