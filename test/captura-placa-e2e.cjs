'use strict';
// Captura Andrômeda pela placa (0.52): o PGM vira NV12 (BT.709, faixa de TV) na placa de vídeo, no processo de vídeo, com leitura
// assíncrona. Confere num Chromium de verdade, com um quadro de cores conhecidas:
//  - cada cor sai com o Y, o U e o V certos (vermelho, verde, azul, branco, cinza);
//  - a imagem não sai de cabeça para baixo nem espelhada (cada cor no seu canto);
//  - o croma de 2×2 é a média do bloco (borda entre duas cores);
//  - várias leituras a caminho ao mesmo tempo saem todas, na ordem, cada uma com o seu instante;
//  - a sessão dedicada completa (captura 'gpu' → codificador H.264) produz quadros novos.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const pub = path.join(__dirname, '..', 'public');

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(pub, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'x');
    if (req.url === '/' ) { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>captura</title><script src="/mkvmux.js"></script><script src="/engine.js"></script>'); return; }
    if (!file.startsWith(pub) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage(); page.on('pageerror', e => console.log('pageerror', e.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    const r = await page.evaluate(async () => {
      const W = 1920, H = 1080, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
      fill('rgb(255,0,0)', 0, 0, W / 2, H / 2); fill('rgb(0,255,0)', W / 2, 0, W / 2, H / 2); fill('rgb(0,0,255)', 0, H / 2, W / 2, H / 2); fill('rgb(255,255,255)', W / 2, H / 2, W / 2, H / 2);
      fill('rgb(128,128,128)', 100, 100, 64, 64);
      // Borda vertical preto|branco no meio de um bloco 2×2 de croma não existe em NV12 (croma por bloco): fica no x = 1001 (ímpar).
      fill('rgb(0,0,0)', 1000, 700, 1, 40);
      const src = 'importScripts(' + JSON.stringify(location.origin + '/engine.js') + ');' + `
        let reader;
        onmessage = async ({ data: m }) => {
          try {
            reader ||= AndromedaEngine.nv12Reader({ width: m.w, height: m.h, software: true }); // ensaio do conversor: vale também sem placa de vídeo
            const pushed = []; for (const [i, b] of m.bitmaps.entries()) pushed.push(reader.push(b, 1000 * (i + 1)));
            const frames = []; const t0 = performance.now();
            while (frames.length < pushed.filter(Boolean).length && performance.now() - t0 < 8000) { frames.push(...reader.poll()); await new Promise(r => setTimeout(r, 4)); }
            const out = [];
            for (const f of frames) { const buf = new Uint8Array(f.allocationSize()); const layout = await f.copyTo(buf); out.push({ format: f.format, w: f.codedWidth, h: f.codedHeight, ts: f.timestamp, cs: f.colorSpace.toJSON(), layout, buf }); f.close(); }
            postMessage({ pushed, out, stats: reader.stats() }, out.map(o => o.buf.buffer));
          } catch (e) { postMessage({ error: e.message }); }
        };`;
      const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      // Cinco quadros a caminho de uma vez (o anel tem 4): o quinto é pulado, os quatro saem na ordem.
      const bitmaps = []; for (let i = 0; i < 5; i++) bitmaps.push(await createImageBitmap(c));
      const res = await new Promise(done => { worker.onmessage = e => done(e.data); worker.postMessage({ w: W, h: H, bitmaps }, bitmaps); });
      worker.terminate();
      if (res.error) return { error: res.error };
      const f = res.out[0], Y = (x, y) => f.buf[f.layout[0].offset + y * f.layout[0].stride + x];
      const UV = (x, y) => { const o = f.layout[1].offset + (y >> 1) * f.layout[1].stride + (x >> 1) * 2; return [f.buf[o], f.buf[o + 1]]; };
      const at = (x, y) => [Y(x, y), ...UV(x, y)];
      return { pushed: res.pushed, n: res.out.length, ts: res.out.map(o => o.ts), format: f.format, w: f.w, h: f.h, cs: f.cs, stats: res.stats,
        red: at(400, 200), green: at(1500, 200), blue: at(400, 900), white: at(1500, 900), gray: at(130, 130), edge: [Y(999, 710), Y(1000, 710), Y(1001, 710), ...UV(1000, 710)] };
    });
    assert.ok(!r.error, r.error);
    console.log(JSON.stringify(r));
    assert.deepEqual(r.pushed, [true, true, true, true, false], 'anel de 4 leituras: o quinto quadro é pulado, sem fila');
    assert.equal(r.n, 4); assert.deepEqual(r.ts, [1000, 2000, 3000, 4000], 'na ordem, cada um com o seu instante');
    assert.equal(r.format, 'NV12'); assert.equal(r.w, 1920); assert.equal(r.h, 1080);
    assert.deepEqual(r.cs, { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false });
    const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 3, what + ': ' + got + ' (esperado ' + want + ')'));
    // BT.709 faixa de TV: Y = 16 + 219·(0,2126 R + 0,7152 G + 0,0722 B); U e V centrados em 128 (±112).
    near(r.red, [63, 102, 240], 'vermelho (canto de cima, à esquerda)');
    near(r.green, [173, 42, 26], 'verde (canto de cima, à direita)');
    near(r.blue, [32, 240, 118], 'azul (canto de baixo, à esquerda)');
    near(r.white, [235, 128, 128], 'branco (canto de baixo, à direita)');
    near(r.gray, [126, 128, 128], 'cinza médio');
    // Luma é por pixel (a linha preta de 1 px aparece só no x = 1000); croma é a média do bloco 2×2 (metade preto, metade branco → neutro).
    assert.ok(r.edge[0] > 200 && r.edge[1] < 25 && r.edge[2] > 200, 'linha de 1 pixel preservada na luma: ' + r.edge);
    near(r.edge.slice(3), [128, 128], 'croma do bloco na borda');

    // Sessão dedicada completa com a captura pela placa: quadros novos chegam ao codificador H.264.
    const s = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); document.body.append(c);
      const ac = new AudioContext({ sampleRate: 48000 }), osc = ac.createOscillator(), dst = ac.createMediaStreamDestination(); osc.connect(dst); osc.start();
      let n = 0, bytes = 0, stats = null, err = null;
      const session = AndromedaEngine.createDedicated({ audioTrack: dst.stream.getAudioTracks()[0], capture: 'gpu', gpuSoftware: true, outputs: [{ id: 'h', canvas: c, width: 1280, height: 720, bitrate: 3e6, onChunk: b => { bytes += b.length; } }], onStats: x => { stats = x; }, onError: e => { err = e.message; } });
      let raf = true; const draw = () => { if (!raf) return; g.fillStyle = 'hsl(' + (n * 7 % 360) + ',80%,50%)'; g.fillRect(0, 0, 1280, 720); n++; for (const sink of window.andromedaFrameSinks || []) sink(); setTimeout(draw, 33); };
      await session.start(); draw();
      await new Promise(r => setTimeout(r, 4000)); raf = false;
      await session.stop(); ac.close();
      return { err, bytes, stats };
    });
    console.log(JSON.stringify({ sessao: { err: s.err, bytes: s.bytes, receivedFps: s.stats?.receivedFps, freshFps: s.stats?.freshFps, fps: s.stats?.fps } }));
    assert.equal(s.err, null, 'sem erro na sessão'); assert.ok(s.bytes > 50000, 'H.264 saiu do codificador'); assert.ok((s.stats?.receivedFps || 0) >= 10, 'quadros da placa chegando: ' + s.stats?.receivedFps);
    console.log('PASS: captura pela placa — NV12 BT.709 correto, orientação certa, 4 leituras a caminho, sessão H.264 recebendo quadros');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
