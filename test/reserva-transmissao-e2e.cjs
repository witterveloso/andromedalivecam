'use strict';
// RESERVA DA TRANSMISSÃO (0.62) COM A MESA DE VERDADE: mesa (Chromium, motor Andrômeda H.264) → serviço → "YouTube" de teste.
// Regra do dono do produto: "o processador do computador não pode prejudicar a transmissão". Confere que:
//   - quando o codificador relata perda de quadros (computador no limite), a mesa entra na reserva NA HORA: para de desenhar
//     PREVIEW, miniaturas e medidores, e o AR continua sendo composto e enviado;
//   - com o processador ocupado por outros programas (todos os núcleos), a plataforma continua recebendo a imagem, sem buraco
//     e sem ficar para trás;
//   - quando o computador volta a acompanhar, a reserva desliga sozinha e as prévias voltam.
// Precisa de Playwright (Chromium) e do FFmpeg; sem eles, é pulado. Sem o motor Andrômeda neste computador, também.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const RX = 19671, HOG_S = Number(process.env.HOG_S || 15);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'reserva-'));

(async () => {
  // "YouTube" de teste: grava o que chega e anota a hora de chegada de cada quadro de vídeo.
  const file = path.join(work, 'youtube.flv'), conns = []; let rx = null, ended = false;
  const listen = () => {
    if (ended) return;
    const out = fs.createWriteStream(file + '.' + conns.length), st = { buf: Buffer.alloc(0), head: false, frames: 0, arrivals: [] }; conns.push(st);
    rx = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-analyzeduration', '1000000', '-listen', '1', '-i', 'rtmp://127.0.0.1:' + RX + '/live2/yt-chave', '-c', 'copy', '-flush_packets', '1', '-f', 'flv', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    rx.stdout.on('data', d => {
      out.write(d); const t = Date.now(); let b = st.buf.length ? Buffer.concat([st.buf, d]) : d, p = 0;
      if (!st.head) { if (b.length < 13) { st.buf = b; return; } p = 13; st.head = true; }
      while (p + 11 <= b.length) {
        const size = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3], ts = ((b[p + 7] << 24) | (b[p + 4] << 16) | (b[p + 5] << 8) | b[p + 6]) >>> 0;
        if (p + 15 + size > b.length) break;
        if ((b[p] & 0x1f) === 9 && b[p + 12] === 1) { st.frames++; st.arrivals.push([t, ts]); }
        p += 15 + size;
      }
      st.buf = b.subarray(p);
    });
    rx.on('exit', () => { out.end(); setTimeout(listen, 300); });
  };
  listen();
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '', ANDROMEDA_DISTRIBUIDOR_URL: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = [], errors = [], logs = [], hogs = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
    // Guarda os processos de vídeo da mesa: o teste entrega a eles o relatório de um codificador sem fôlego.
    await ctx.addInitScript(() => { const W = window.Worker; window.__workers = []; window.Worker = class extends W { constructor(...a) { super(...a); window.__workers.push(this); } }; });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.exposeFunction('__log', t => logs.push(t));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
    await p.evaluate(port => { const c = document.querySelector('.dest'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), 'YouTube'); set(ins[0], 'rtmp://127.0.0.1:' + port + '/live2'); set(ins[1], 'yt-chave'); }, RX);
    await p.click('.tx-mode button[data-mode=stream]').catch(() => {}); await p.waitForTimeout(500);
    await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.textContent) window.__log(n.textContent); }).observe(document.body, { childList: true, subtree: true }); });
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 120000, 'live no ar');
    if (await p.evaluate(() => liveTx.engine) !== 'native') { console.log('SKIP: este computador não sustentou o motor Andrômeda.'); return; }
    await until(() => p.evaluate(() => /no ar/i.test(document.querySelector('.dest .dest-state')?.textContent || '')), 45000, 'YouTube no ar');
    // Volta à operação (é lá que ficam PREVIEW, miniaturas e medidores) e conta quantas vezes cada parte é desenhada.
    await p.click('[data-page="operation"]').catch(() => {}); await p.waitForTimeout(800);
    await p.evaluate(() => {
      window.__draws = { mini: 0, med: 0 };
      const mv = window.refreshMultiview, au = window.currentAudioValues;
      window.refreshMultiview = (...a) => { window.__draws.mini++; return mv(...a); };
      window.currentAudioValues = (...a) => { window.__draws.med++; return au(...a); };
    });
    const sample = async ms => { const a = await p.evaluate(() => ({ ...window.__draws, ar: window.andromedaProgramFrames })); await wait(ms); const b = await p.evaluate(() => ({ ...window.__draws, ar: window.andromedaProgramFrames })); return { mini: (b.mini - a.mini) / ms * 1000, med: (b.med - a.med) / ms * 1000, ar: (b.ar - a.ar) / ms * 1000 }; };
    const before = await sample(3000);
    report.push('antes: AR ' + before.ar.toFixed(1) + ' q/s · miniaturas ' + before.mini.toFixed(1) + '/s · medidores ' + before.med.toFixed(1) + '/s');
    assert.ok(before.mini > 1 && before.med > 1, 'antes da reserva a mesa desenha miniaturas e medidores');
    assert.equal(await p.evaluate(() => !!window.andromedaReserve), false);

    // O codificador relata o que a auditoria de 26/12 mostrou: 13 q/s e 14 quadros descartados, dois segundos seguidos.
    const stats = (fps, dropped, fresh) => p.evaluate(([fps, dropped, fresh]) => { for (const w of window.__workers) w.onmessage?.({ data: { type: 'stats', stats: { fps, dropped, freshFps: fresh, receivedFps: fresh, submittedFps: fps, outputs: [] } } }); }, [fps, dropped, fresh]);
    await stats(13, 14, 4); await stats(13, 14, 4);
    assert.equal(await p.evaluate(() => !!window.andromedaReserve), true, 'codificador sem fôlego por 2 s: a mesa entra na reserva na hora');
    assert.equal(await p.evaluate(() => !!window.andromedaLight), true, 'e em modo leve');
    assert.ok(logs.some(t => /Reserva da Transmissão: o computador está no limite/.test(t)), 'o operador é avisado');

    // Processador ocupado por outros programas: um laço sem fim em cada núcleo, na prioridade normal.
    const hogAt = Date.now();
    for (let i = 0; i < os.cpus().length; i++) hogs.push(spawn(process.execPath, ['-e', 'const e=Date.now()+' + HOG_S * 1000 + ';while(Date.now()<e){}'], { stdio: 'ignore' }));
    const during = await sample(HOG_S * 1000 - 1000);
    if (process.env.DEBUG) console.log('estado na reserva:', await p.evaluate(() => ({ reserva: window.andromedaReserve, noAr: onAirNow(), leve: window.andromedaLight, cad: window.andromedaComposeFps })));
    report.push('na reserva, com todos os núcleos ocupados por ' + HOG_S + ' s: AR ' + during.ar.toFixed(1) + ' q/s · miniaturas ' + during.mini.toFixed(1) + '/s · medidores ' + during.med.toFixed(1) + '/s');
    assert.equal(during.mini, 0, 'na reserva, miniaturas não são desenhadas');
    assert.equal(during.med, 0, 'na reserva, medidores não são desenhados');
    assert.ok(during.ar >= 5, 'o AR continua sendo composto (' + during.ar.toFixed(1) + ' q/s)');
    await until(() => hogs.every(h => h.exitCode != null), 10000, 'fim da carga');
    assert.equal(await p.evaluate(() => liveTx.phase), 'sending', 'a live continuou no ar');

    // O computador volta a acompanhar: relatórios bons sobem os degraus (10 → 15 → 20) e a reserva desliga sozinha.
    const recoverAt = Date.now();
    while (Date.now() - recoverAt < 60000 && await p.evaluate(() => !!window.andromedaReserve)) { const lv = await p.evaluate(() => window.andromedaComposeFps || 30); await stats(30, 0, lv); await wait(500); if (process.env.DEBUG && Math.random() < 0.1) console.log('recuperando:', JSON.stringify(await p.evaluate(() => ({ cad: window.andromedaComposeFps, leve: window.andromedaLight, comp: liveTx.native?.stats?.()?.composedFps, real: liveTx.nativeStats && { fps: liveTx.nativeStats.fps, fresh: liveTx.nativeStats.freshFps, dropped: liveTx.nativeStats.dropped } })))); }
    report.push('reserva desligou ' + Math.round((Date.now() - hogAt + HOG_S * 0) / 1000) + ' s depois do início da carga (mínimo de 30 s na reserva)');
    assert.equal(await p.evaluate(() => !!window.andromedaReserve), false, 'a reserva desliga sozinha quando o computador acompanha');
    await wait(1500); const after = await sample(3000);
    report.push('depois: AR ' + after.ar.toFixed(1) + ' q/s · miniaturas ' + after.mini.toFixed(1) + '/s · medidores ' + after.med.toFixed(1) + '/s');
    assert.ok(after.mini > 1 && after.med > 1, 'miniaturas e medidores de volta');

    await p.click('[data-page="transmission"]'); await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada');
    await wait(2500); ended = true; rx.kill('SIGINT'); await wait(1500);

    // O que a plataforma recebeu durante a carga: imagem contínua, no ritmo do relógio.
    const got = conns.filter(c => c.frames > 30); assert.equal(got.length, 1, 'uma conexão só com a plataforma');
    const arr = got[0].arrivals, w0 = arr[0][0], base = Math.min(...arr.filter(([w]) => w - w0 > 6000).map(([w, ts]) => w - ts));
    const win = arr.filter(([w]) => w >= hogAt && w <= hogAt + HOG_S * 1000);
    let gap = 0; for (let i = 1; i < win.length; i++) gap = Math.max(gap, win[i][1] - win[i - 1][1]);
    const lag = Math.max(...win.map(([w, ts]) => w - ts - base)) / 1000, pace = (win.at(-1)[1] - win[0][1]) / Math.max(1, win.at(-1)[0] - win[0][0]);
    report.push('YouTube durante a carga: ' + win.length + ' quadros em ' + HOG_S + ' s · ritmo ' + pace.toFixed(2) + '× o relógio · maior buraco ' + gap + ' ms · atraso máximo ' + lag.toFixed(2) + ' s');
    const dec = spawnSync(ffmpeg, ['-v', 'error', '-i', file + '.' + conns.indexOf(got[0]), '-map', '0:v:0', '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(dec.stderr.trim(), '', 'a imagem recebida decodifica sem erro');
    assert.ok(gap <= 1000, 'sem buraco na imagem durante a carga (' + gap + ' ms)');
    assert.ok(lag <= 3, 'a plataforma não ficou para trás (' + lag.toFixed(2) + ' s)');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), [], 'sem erros na mesa');
    console.log(report.join('\n'));
    console.log('PASS: Reserva da Transmissão — o processador ocupado não tira a imagem das plataformas');
  } catch (e) {
    console.log(report.join('\n')); console.log('REGISTRO DA MESA:\n' + logs.slice(-15).join('\n')); console.log('SERVIÇO (fim do registro):\n' + fs.readFileSync(path.join(work, 'servico.log'), 'utf8').split('\n').slice(-25).join('\n'));
    throw e;
  } finally {
    ended = true; for (const h of hogs) h.kill(); await browser.close(); server.kill(); rx?.kill('SIGINT');
    if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
