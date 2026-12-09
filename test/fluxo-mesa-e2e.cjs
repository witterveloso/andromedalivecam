'use strict';
// FLUXO ADAPTATIVO COM A MESA DE VERDADE: mesa (Chromium, motor Andrômeda H.264) → serviço → "YouTube" de teste, com a internet
// de envio limitada a UPLINK Mbit/s (abaixo do bitrate da live). Confere, na plataforma, que:
//   - o serviço percebeu o atraso e pediu outro bitrate, e o codificador da MESA passou a codificar nele, sem reiniciar;
//   - a plataforma recebeu uma imagem só, 1920×1080, que decodifica sem nenhum erro (a troca de bitrate não mexe no H.264);
//   - sem buraco na imagem e sem a plataforma ficar para trás no fim (com bitrate fixo ela acumularia atraso sem parar).
// Precisa de Playwright (Chromium) e do FFmpeg do projeto; sem eles, o teste é pulado. Se este computador não sustentar o motor
// Andrômeda (sem H.264 no navegador), o teste avisa e é pulado: o plano B não troca bitrate ao vivo.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg();
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const UPLINK = Number(process.env.UPLINK || 4), LIVE_S = Number(process.env.LIVE_S || 50), RX = 19661, MODEM = 19662;
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxo-mesa-'));

// Internet de envio limitada (como um modem): fila curta e taxa fixa.
function modem(rate) {
  const flows = []; let tokens = 0, last = Date.now();
  const timer = setInterval(() => {
    const t = Date.now(), r = rate * 1e6 / 8; tokens = Math.min(r * 0.03, tokens + r * (t - last) / 1000); last = t;
    for (const f of flows) while (tokens >= 1 && f.q.length) {
      const c = f.q[0], n = Math.min(c.length, 4096, Math.floor(tokens)); f.out.write(c.subarray(0, n)); tokens -= n;
      if (n === c.length) f.q.shift(); else f.q[0] = c.subarray(n); f.bytes -= n;
      if (f.paused && f.bytes < 64 * 1024) { f.paused = false; f.in.resume(); }
    }
  }, 4);
  const server = net.createServer(sock => {
    const out = net.connect(RX, '127.0.0.1'), f = { in: sock, out, q: [], bytes: 0, paused: false }; flows.push(f);
    sock.on('data', d => { f.q.push(d); f.bytes += d.length; if (f.bytes > 128 * 1024 && !f.paused) { f.paused = true; sock.pause(); } });
    out.on('data', d => sock.write(d));
    const close = () => { const i = flows.indexOf(f); if (i >= 0) flows.splice(i, 1); sock.destroy(); out.destroy(); };
    sock.on('error', close); out.on('error', close); sock.on('close', close); out.on('close', close);
  }).listen(MODEM, '127.0.0.1');
  return { close() { clearInterval(timer); server.close(); for (const f of flows) { f.in.destroy(); f.out.destroy(); } } };
}

(async () => {
  // "YouTube" de teste: grava o que chega e anota a hora de chegada de cada quadro.
  // (O teste de conexão da mesa, antes da live, abre e fecha uma conexão: a live é a conexão que recebeu quadros.)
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
  const shaper = modem(UPLINK);
  const env = { ...process.env, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '', ANDROMEDA_DISTRIBUIDOR_URL: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = [], errors = [], logs = [], rates = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.exposeFunction('__log', t => logs.push(t));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    await p.evaluate(() => { const s = document.querySelector('#destPlatform'); s.value = 'custom'; s.dispatchEvent(new Event('change')); }); await p.click('#destAdd');
    await p.evaluate(port => { const c = document.querySelector('.dest'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }, ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), 'YouTube'); set(ins[0], 'rtmp://127.0.0.1:' + port + '/live2'); set(ins[1], 'yt-chave'); }, MODEM);
    await p.click('.tx-mode button[data-mode=stream]').catch(() => {}); await p.waitForTimeout(500);
    await p.evaluate(() => { const box = document.body; new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.textContent) window.__log(n.textContent); }).observe(box, { childList: true, subtree: true }); });
    // Imagem de câmera (formas em movimento, cor mudando e um pouco de ruído de sensor): a mesa vazia comprime para quase nada e não
    // apertaria a internet. Desenhada em cada quadro do PGM, logo depois da composição e antes da captura do codificador.
    await p.evaluate(() => {
      const n = document.createElement('canvas'); n.width = 320; n.height = 180; const nc = n.getContext('2d'), img = nc.createImageData(320, 180), d = img.data;
      (window.andromedaFrameSinks ||= new Set()).add(() => {
        const ctx = programOutput.getContext('2d'), W = programOutput.width, H = programOutput.height, t = performance.now() / 1000;
        const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, 'hsl(' + (t * 40 % 360) + ',70%,50%)'); g.addColorStop(1, 'hsl(' + ((t * 40 + 180) % 360) + ',70%,35%)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        for (let k = 0; k < 20; k++) { ctx.fillStyle = 'hsl(' + (k * 6) + ',80%,' + (35 + k % 30) + '%)'; ctx.beginPath(); ctx.arc(W / 2 + Math.cos(t * (0.6 + k * 0.05) + k) * W * 0.45, H / 2 + Math.sin(t * (0.8 + k * 0.04) + k) * H * 0.45, 20 + k * 2, 0, 7); ctx.fill(); }
        for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
        nc.putImageData(img, 0, 0); ctx.globalAlpha = Number(window.__grain || 0.04); ctx.drawImage(n, 0, 0, W, H); ctx.globalAlpha = 1;
      });
    });
    const t0 = Date.now();
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 120000, 'live no ar');
    const engine = await p.evaluate(() => liveTx.engine);
    if (engine !== 'native') { console.log('SKIP: este computador não sustentou o motor Andrômeda (motor ' + engine + '); o plano B não troca bitrate ao vivo.'); return; }
    await until(() => p.evaluate(() => /no ar/i.test(document.querySelector('.dest .dest-state')?.textContent || '')), 45000, 'YouTube no ar');
    report.push('no ar em ' + Math.round((Date.now() - t0) / 1000) + ' s · motor Andrômeda · internet de envio ' + UPLINK + ' Mbit/s');
    const liveAt = Date.now();
    while (Date.now() - liveAt < LIVE_S * 1000) {
      await wait(2000);
      const s = await p.evaluate(() => { const o = liveTx.nativeStats?.outputs?.find(x => x.id === 'h'); return o ? { bitrate: o.bitrate, fps: liveTx.nativeStats.fps, bytes: o.bytes } : null; });
      if (s) rates.push([Math.round((Date.now() - liveAt) / 1000), s.bitrate, s.fps, s.bytes]);
      assert.equal(await p.evaluate(() => liveTx.phase), 'sending', 'a live continua no ar');
    }
    const flow = logs.filter(t => /Fluxo Adaptativo/.test(t));
    report.push('codificador da mesa (Mbit/s, a cada 2 s): ' + rates.map(r => (r[1] / 1e6).toFixed(1)).join(' '));
    report.push('quadros por segundo no codificador: ' + rates.map(r => r[2]).join(' '));
    report.push('taxa real que saiu do codificador (Mbit/s): ' + rates.slice(1).map((r, i) => ((r[3] - rates[i][3]) * 8 / 2e6).toFixed(1)).join(' '));
    report.push('registro da mesa: ' + [...new Set(flow)].slice(0, 6).join(' | '));
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada pelo operador');
    await wait(2500); ended = true; rx.kill('SIGINT'); await wait(1500);

    // O que a plataforma recebeu.
    if (process.env.DEBUG) console.log('conexões na plataforma (quadros):', conns.map(c => c.frames).join(', '), '\nregistro:', [...new Set(logs.filter(t => /YouTube|reconect|Fluxo|atras|internet/i.test(t) && t.length < 300))].join(' | '));
    const got = conns.map((c, i) => ({ file: file + '.' + i, frames: c.frames, arrivals: c.arrivals })).filter(c => c.frames > 30), arrivals = got[0]?.arrivals || [];
    assert.equal(got.length, 1, 'uma conexão só com a plataforma (a troca de bitrate não reabre nada)');
    const info = spawnSync(ffmpeg, ['-hide_banner', '-i', got[0].file], { encoding: 'utf8' }).stderr, v = /Video: (\w+)[^\n]*?, (\d{3,4})x(\d{3,4})/.exec(info);
    const dec = spawnSync(ffmpeg, ['-v', 'error', '-i', got[0].file, '-map', '0:v:0', '-f', 'null', '-'], { encoding: 'utf8' });
    let gap = 0, gapAt = 0; for (let i = 1; i < arrivals.length; i++) if (arrivals[i][1] - arrivals[i - 1][1] > gap) { gap = arrivals[i][1] - arrivals[i - 1][1]; gapAt = i; }
    if (process.env.DEBUG) console.log('maior buraco no quadro', gapAt, 'de', arrivals.length, arrivals.slice(Math.max(0, gapAt - 2), gapAt + 2).map(a => (a[0] - arrivals[0][0]) + 'ms:ts' + a[1]).join(' '));
    const w0 = arrivals[0][0], steady = arrivals.filter(([w]) => w - w0 >= 6000), base = Math.min(...steady.map(([w, ts]) => w - ts));
    const endLag = steady.filter(([w]) => w >= steady.at(-1)[0] - 3000).reduce((s, [w, ts], _, a) => s + (w - ts - base) / a.length, 0) / 1000;
    const maxLag = Math.max(...steady.map(([w, ts]) => w - ts - base)) / 1000;
    report.push('YouTube recebeu: ' + v?.[1] + ' ' + v?.[2] + '×' + v?.[3] + ' · ' + Math.round((arrivals.at(-1)[1] - arrivals[0][1]) / 100) / 10 + ' s · maior buraco ' + gap + ' ms · atraso acumulado: máximo ' + maxLag.toFixed(1) + ' s, no fim ' + endLag.toFixed(2) + ' s · erros ao decodificar: ' + (dec.stderr.trim() ? dec.stderr.trim().split('\n').length : 0));

    assert(flow.some(t => /Fluxo Adaptativo: 16:9 em/.test(t)), 'o serviço pediu outro bitrate e a mesa aplicou');
    assert(rates.some(r => r[1] <= UPLINK * 1e6 * 0.95), 'o codificador da mesa passou a codificar abaixo da internet de envio');
    assert.equal(v?.[1], 'h264'); assert.equal(Number(v?.[2]), 1920); assert.equal(Number(v?.[3]), 1080);
    assert.equal(dec.stderr.trim(), '', 'a imagem recebida decodifica sem nenhum erro');
    assert(gap <= 500, 'sem buraco na imagem (' + gap + ' ms)');
    assert(endLag <= 2, 'a plataforma está no tempo real no fim (' + endLag.toFixed(2) + ' s)');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), [], 'sem erros na mesa');
    console.log(report.join('\n'));
    console.log('PASS: Fluxo Adaptativo com a mesa de verdade — bitrate ajustado ao vivo, imagem íntegra e a plataforma no tempo real');
  } catch (e) {
    console.log(report.join('\n')); console.log('REGISTRO DA MESA:\n' + logs.slice(-20).join('\n')); console.log('SERVIÇO (fim do registro):\n' + fs.readFileSync(path.join(work, 'servico.log'), 'utf8').split('\n').slice(-30).join('\n'));
    throw e;
  } finally {
    ended = true; await browser.close(); server.kill(); rx?.kill('SIGINT'); shaper.close();
    if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
