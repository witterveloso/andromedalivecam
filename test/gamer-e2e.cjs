'use strict';
// ANDRÔMEDA GAMER no Chromium: três jogadores numa sala; voz, tela só para quem pede, câmera, chat, enquete, replay e live de
// verdade (navegador → servidor → RTMP local). A captura de tela é simulada por um canvas 1080p com som (o CI não tem monitor).
// FOTOS=pasta guarda capturas.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const { startGamer } = require('../gamer/server.cjs'), { findFFmpeg } = require('../encoder.cjs'), ff = findFFmpeg(); if (!ff) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamer-e2e-')), FOTOS = process.env.FOTOS, wait = ms => new Promise(r => setTimeout(r, ms));

const telaFalsa = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d'); let n = 0;
    setInterval(() => { n++; const g = x.createLinearGradient(0, 0, 0, 720); g.addColorStop(0, '#1b3b6f'); g.addColorStop(.6, '#e08a4f'); g.addColorStop(.61, '#23402b'); g.addColorStop(1, '#101c14'); x.fillStyle = g; x.fillRect(0, 0, 1280, 720); x.fillStyle = '#0d1710'; for (let i = 0; i < 9; i++) x.fillRect((i * 190 - n * 3 % 190 + 1280) % 1500 - 100, 330 - i % 3 * 50, 90, 160); x.strokeStyle = '#fff'; x.lineWidth = 3; x.strokeRect(625, 345, 30, 30); x.fillStyle = '#fff'; x.font = '700 30px sans-serif'; x.fillText('Rodada ' + (1 + n / 300 | 0), 40, 60); }, 1000 / 60);
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination(); g.gain.value = .05; o.connect(g).connect(d); o.start(); return new MediaStream([...c.captureStream(60).getTracks(), ...d.stream.getTracks()]);
  };
};
(async () => {
  const g = await startGamer({ port: 0, ffmpeg: ff, livre: true, log: m => console.log('   servidor:', m) }), PORTA = 19350, saida = path.join(dir, 'live.flv');
  const rx = spawn(ff, ['-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${PORTA}/app/chave1234`, '-c', 'copy', '-y', saida]), fechou = new Promise(r => rx.on('exit', r));
  const nav = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }), erros = [];
  const abre = async (nick, url, vp = { width: 1440, height: 900 }) => { const c = await nav.newContext({ viewport: vp, acceptDownloads: true, permissions: ['microphone', 'camera', 'clipboard-read', 'clipboard-write'] }); await c.addInitScript(telaFalsa); const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => erros.push(nick + ': ' + e.message)); p.on('console', m => { if (['error', 'warning'].includes(m.type())) erros.push(nick + ': ' + m.text()); }); await p.goto(url); await p.fill('#nick', nick); return p; };
  const foto = (p, n) => FOTOS && p.screenshot({ path: path.join(FOTOS, n + '.png') }), ok = m => console.log('ok  ' + m);
  try {
    const ana = await abre('Ana', g.url); await foto(ana, '1-entrada'); await ana.fill('#nomeSala', 'Os Randola'); await ana.click('#btEntrar'); await ana.waitForSelector('#sala:not([hidden])'); const link = ana.url(); await foto(ana, '2-vazia');
    const [beto, caio] = await Promise.all([abre('Beto', link), abre('Caio', link, { width: 390, height: 844 })]); await foto(caio, '3-convite-celular'); await Promise.all([beto.click('#btEntrar'), caio.click('#btEntrar')]);
    // Voz: cada um ouve os outros dois (o áudio realmente chega e tem energia).
    const ouvir = p => p.evaluate(async () => {
      const fim = Date.now() + 12000; let n = []; const ctx = new AudioContext(), med = new Map();
      while (Date.now() < fim) { await new Promise(r => setTimeout(r, 40)); for (const a of document.querySelectorAll('audio')) { if (!a.srcObject) continue; if (!med.has(a)) { const x = ctx.createAnalyser(); ctx.createMediaStreamSource(a.srcObject).connect(x); med.set(a, { x, pico: 0 }); } const m = med.get(a), b = new Float32Array(2048); m.x.getFloatTimeDomainData(b); m.pico = Math.max(m.pico, ...b.map(Math.abs)); } n = [...med.values()].map(m => m.pico); if (n.length === 2 && n.every(v => v > .05)) break; }
      return n.map(v => +v.toFixed(2)); });
    const niveis = await Promise.all([ana, beto, caio].map(ouvir)); for (const n of niveis) assert.ok(n.length === 2 && n.every(v => v >= .05), 'cada um ouve os outros dois: ' + JSON.stringify(niveis)); ok('voz entre os três ' + JSON.stringify(niveis));
    // Tela: só vai para quem pediu.
    await ana.click('#btTelaVazio'); await beto.click('.chama button:visible'); await beto.waitForFunction(() => document.querySelector('.bloco:not(.cam) video')?.videoWidth > 0, null, { timeout: 15000 });
    assert.equal(await caio.evaluate(() => document.querySelector('.bloco video').videoWidth), 0, 'Caio não pediu, não recebe'); assert.equal(await beto.evaluate(() => document.querySelector('.bloco:not(.cam) video').srcObject.getAudioTracks().length), 1); ok('tela com som só para quem pediu');
    await ana.click('#btCam'); await beto.click('#btCam'); await beto.waitForFunction(() => [...document.querySelectorAll('.bloco.cam video')].filter(v => v.videoWidth).length === 2, null, { timeout: 15000 }); ok('câmeras');
    // Interações.
    await beto.fill('#msg', 'esse spray foi absurdo'); await beto.press('#msg', 'Enter'); await ana.waitForSelector('#chat >> text=esse spray foi absurdo'); await ana.fill('#msg', 'olha o replay'); await ana.press('#msg', 'Enter');
    await ana.click('#btEnquete'); await ana.fill('[name=p]', 'Qual mapa agora?'); await ana.locator('[name=o]').nth(0).fill('Mirage'); await ana.locator('[name=o]').nth(1).fill('Inferno'); await ana.click('#formEnquete .cheio'); await beto.click('.opcao >> text=Mirage'); await caio.click('#btFila'); await beto.click('#btPronto'); await ana.waitForSelector('text=Estou pronto'); await foto(ana, '4-sala'); await ana.click('text=Estou pronto'); await caio.click('text=Estou pronto'); await beto.waitForSelector('text=Todos prontos. Bora!'); ok('chat, enquete, fila e prontos');
    const area = await beto.locator('.bloco:not(.cam)').boundingBox(); assert.ok(area.width > 700 && area.height > 400, 'a tela assistida ocupa o palco: ' + JSON.stringify(area));
    await wait(2500); const num = await beto.textContent('.bloco:not(.cam) .numeros'); assert.match(num, /720p|540p|360p|\d+p a \d+ quadros, atraso \d+ ms/); ok('medição: ' + num); await foto(beto, '5-assistindo'); await foto(caio, '6-celular');
    // Replay: o arquivo abre e tem imagem e som.
    await beto.click('#btReplay'); await wait(4000); const [dl] = await Promise.all([beto.waitForEvent('download'), beto.click('#btSalvar')]), jogada = path.join(dir, dl.suggestedFilename()); await dl.saveAs(jogada); const ir = spawnSync(ff, ['-hide_banner', '-i', jogada, '-f', 'null', '-'], { encoding: 'utf8' }).stderr; assert.match(ir, /Video:/); assert.match(ir, /Audio:/);
    // Gravador que entrega só som: a conferência percebe e troca de formato.
    const troca = await beto.evaluate(async () => { const { criarReplay } = await import('/g/replay.js'), M = MediaRecorder; window.MediaRecorder = class extends M { constructor(s, o) { super(o.mimeType.includes('mp4') ? new MediaStream(s.getAudioTracks()) : s, o); } }; const s = document.querySelector('.bloco:not(.cam) video').srcObject, r = criarReplay({ confere: 1000 }); r.ligar(s.getVideoTracks()[0], s); await new Promise(k => setTimeout(k, 3500)); const c = await r.salvar(); r.desligar(); window.MediaRecorder = M; return c?.ext; }); assert.equal(troca, 'webm');
    ok('replay salvo: ' + dl.suggestedFilename()); await beto.click('#btReplay');
    // O servidor cai para o Beto: ele volta sozinho, com a mesma identidade, sem perder a tela.
    const id = await beto.getAttribute('#squad .pessoa', 'data-id'), n0 = await beto.evaluate(() => document.querySelector('.bloco:not(.cam) video').getVideoPlaybackQuality().totalVideoFrames); g.derrubar(id); await beto.waitForFunction(() => document.querySelector('#ligacao').textContent === 'Reconectando…'); await beto.waitForFunction(() => document.querySelector('#ligacao').textContent === ''); assert.equal(await beto.getAttribute('#squad .pessoa', 'data-id'), id); await wait(500); assert.ok(await beto.evaluate(() => document.querySelector('.bloco:not(.cam) video').getVideoPlaybackQuality().totalVideoFrames) > n0); ok('reconexão sem perder a tela');
    // Live.
    await ana.click('#btVivo'); await ana.waitForFunction(() => document.querySelector('#previa').videoWidth === 1920, null, { timeout: 10000 }); await wait(1500); await foto(ana, '7-estudio');
    await ana.evaluate(p => { const w = window.WebSocket; window.WebSocket = class extends w { send(d) { if (typeof d === 'string' && d.includes('"comecar"')) { const m = JSON.parse(d); m.destinos[0].server = 'rtmp://127.0.0.1:' + p + '/app'; d = JSON.stringify(m); } super.send(d); } }; }, PORTA);
    await ana.check('[name=twitch]'); await ana.fill('[name=twitch-chave]', 'chave1234'); await ana.click('#btComecar'); await ana.waitForSelector('#destinos .ok', { timeout: 25000 }); await beto.waitForSelector('#seloVivo:not([hidden])'); for (const c of ['squad', 'papo', 'pausa', 'jogo']) { await wait(1800); await ana.click(`[data-cena=${c}]`); } await wait(2000); console.log('    estúdio: ' + await ana.textContent('#vivoNumeros')); await foto(ana, '8-ao-vivo'); await ana.click('#btParar'); await fechou;
    const il = spawnSync(ff, ['-hide_banner', '-i', saida, '-f', 'null', '-'], { encoding: 'utf8' }).stderr; assert.match(il, /Video: h264.*1920x1080/); assert.match(il, /Audio: aac/); const seg = /time=\d+:\d+:([\d.]+)/g; const dur = Number([...il.matchAll(seg)].pop()[1]); assert.ok(dur > 6, 'duração ' + dur); ok('live 1080p no RTMP, ' + dur + ' s'); if (FOTOS) spawnSync(ff, ['-v', 'error', '-y', '-ss', '2', '-i', saida, '-frames:v', '1', path.join(FOTOS, '9-na-plataforma.png')]);
    await ana.click('#btFechaEstudio'); await ana.click('#btTela'); await beto.waitForFunction(() => !document.querySelector('.bloco:not(.cam)')); await ana.click('#btTela'); await beto.click('.chama button:visible'); await beto.waitForFunction(() => document.querySelector('.bloco:not(.cam) video')?.videoWidth > 0, null, { timeout: 15000 }); ok('tela para e volta');
    await ana.click('.pessoa:has-text("Caio")'); await ana.click('text=Tirar da sala'); await caio.waitForSelector('text=Você saiu da sala'); ok('dono tira jogador'); await beto.click('#btSair'); await ana.waitForFunction(() => document.querySelectorAll('.pessoa').length === 1); ok('sair');
    assert.deepEqual(erros, [], 'sem erros no console');
    console.log('GAMER OK');
  } catch (e) { console.error(e); console.error('erros:', erros); process.exitCode = 1; } finally { await nav.close(); g.close(); rx.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
})();
