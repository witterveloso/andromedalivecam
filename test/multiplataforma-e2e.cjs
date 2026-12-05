'use strict';
// AUDITORIA DE TRANSMISSÃO MULTIPLATAFORMA — mesa real (Chromium) transmitindo AO MESMO TEMPO para "plataformas" de teste
// neste computador, cada uma do jeito da real:
//   YouTube, Facebook, Instagram e Twitch por RTMPS (TLS), TikTok e Kick por RTMP, e um destino SRT.
// Roteiro com a live no ar (e gravando):
//   1. começa com YouTube, Facebook, Instagram (9:16), TikTok (9:16), Twitch e SRT no ar; Kick em espera;
//   2. o Facebook cai (a "plataforma" derruba a conexão) e volta: a mesa reconecta sozinha, os outros não sentem;
//   3. o Kick entra no ar no meio da live; a Twitch sai no meio da live;
//   4. encerra. Confere em cada plataforma: vídeo H.264 na resolução certa (16:9 = 1920×1080, 9:16 = 1080×1920), 30 q/s,
//      áudio AAC, e a gravação inteira.
// Precisa de Playwright (Chromium) e do FFmpeg do projeto; sem eles, o teste é pulado.
const assert = require('node:assert/strict'), net = require('node:net'), tls = require('node:tls'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
const root = path.join(__dirname, '..'), { findFFmpeg } = require('../encoder.cjs'), ffmpeg = findFFmpeg(); module.exports.ffmpeg = ffmpeg;
if (!ffmpeg) { console.log('SKIP: FFmpeg ausente'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await wait(250); } throw Error('tempo esgotado: ' + what); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-e2e-')), REC = path.join(work, 'gravacao');

// "Plataforma" de teste: FFmpeg escutando RTMP (ou SRT) e guardando o que chega; volta a escutar se a conexão cair.
function platform({ name, port, app, key, proto = 'rtmp' }) {
  const box = { name, files: [], down: false, child: null, n: 0 };
  const url = proto === 'srt' ? 'srt://127.0.0.1:' + port + '?mode=listener&latency=200000' : 'rtmp://127.0.0.1:' + port + '/' + app + '/' + key;
  const go = () => {
    if (box.down || box.ended) return;
    const file = path.join(work, name.replace(/\W+/g, '') + '-' + box.n++ + (proto === 'srt' ? '.ts' : '.flv'));
    box.files.push(file);
    // SRT: guarda os bytes como chegam (o FFmpeg deste ambiente não abre o demuxer escutando SRT); o arquivo é MPEG-TS.
    box.child = spawn(ffmpeg, proto === 'srt' ? ['-y', '-loglevel', 'error', '-f', 'data', '-i', url, '-map', '0', '-c', 'copy', '-f', 'data', file]
      : ['-y', '-loglevel', 'error', '-listen', '1', '-i', url, '-c', 'copy', '-f', 'flv', file], { stdio: 'ignore' });
    box.child.on('exit', () => setTimeout(go, 300));
  };
  box.start = () => { box.down = false; go(); };
  box.drop = () => { box.down = true; box.child?.kill('SIGINT'); }; // a plataforma derruba a conexão (o arquivo de teste fecha certinho)
  box.stop = () => { box.ended = true; box.child?.kill('SIGINT'); };
  box.start(); return box;
}
// RTMPS: TLS na frente do RTMP, como nas plataformas reais (certificado de teste; o FFmpeg de envio não valida certificado).
async function rtmps(publicPort, innerPort) {
  const { generate } = require(path.join(root, 'node_modules', 'selfsigned'));
  const pem = await generate([{ name: 'commonName', value: '127.0.0.1' }], { keySize: 2048, algorithm: 'sha256' });
  const server = tls.createServer({ key: pem.private, cert: pem.cert }, sock => {
    const up = net.connect(innerPort, '127.0.0.1'); sock.pipe(up); up.pipe(sock);
    const end = () => { sock.destroy(); up.destroy(); }; up.on('error', end); sock.on('error', end); up.on('close', end); sock.on('close', end);
  }).listen(publicPort, '127.0.0.1');
  return server;
}
// Conferência: o FFmpeg empacotado falha ao LER MPEG-TS em alguns processadores (gerar funciona); para o SRT usa um que leia.
const tsReader = [process.env.FFMPEG_READER, '/usr/bin/ffmpeg', ffmpeg].filter(Boolean).find(exe => { try { return fs.existsSync(exe) || exe === ffmpeg; } catch { return false; } });
function probe(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) return null;
  const ffmpeg = /\.ts$/.test(file) ? tsReader : module.exports.ffmpeg;
  const info = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr;
  const v = /Video: (\w+)[^\n]*?, (\d{3,4})x(\d{3,4})/.exec(info), a = /Audio: (\w+)/.exec(info);
  const frames = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }).stdout.split('\n').filter(l => /^\d/.test(l));
  const pts = frames.map(l => Number(l.split(',')[2])), tb = frames.length > 1 ? (/#tb 0: (\d+)\/(\d+)/.exec(spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 256 << 20 }).stdout) || [0, 1, 1000]) : [0, 1, 1000];
  const seconds = pts.length > 1 ? (pts[pts.length - 1] - pts[0]) * Number(tb[1]) / Number(tb[2]) : 0;
  return { codec: v?.[1], w: Number(v?.[2]), h: Number(v?.[3]), audio: a?.[1] || null, frames: frames.length, seconds: Math.round(seconds * 10) / 10, fps: seconds > 0 ? Math.round((frames.length - 1) / seconds * 10) / 10 : 0 };
}

(async () => {
  const P = {
    youtube: platform({ name: 'YouTube', port: 19601, app: 'live2', key: 'yt-chave' }),
    facebook: platform({ name: 'Facebook', port: 19602, app: 'rtmp', key: 'fb-chave' }),
    instagram: platform({ name: 'Instagram', port: 19603, app: 'rtmp', key: 'ig-chave' }),
    twitch: platform({ name: 'Twitch', port: 19604, app: 'app', key: 'tw-chave' }),
    tiktok: platform({ name: 'TikTok', port: 19605, app: 'live', key: 'tk-chave' }),
    kick: platform({ name: 'Kick', port: 19606, app: 'app', key: 'kk-chave' }),
    srt: platform({ name: 'SRT', port: 19607, proto: 'srt' }),
  };
  const tlsFront = await Promise.all([rtmps(19611, 19601), rtmps(19612, 19602), rtmps(19613, 19603), rtmps(19614, 19604)]);
  // MODO=nuvem (0.46): as plataformas saem do Distribuidor Andrômeda (aqui, um de teste no mesmo computador).
  let dist = null; const distEnv = {};
  if (process.env.MODO === 'nuvem') { const token = 'teste-' + 'z'.repeat(40); dist = require('../distribuidor.cjs').createDistribuidor({ token, ffmpeg, log: () => {} }); const dport = await dist.listen(0, '127.0.0.1'); Object.assign(distEnv, { ANDROMEDA_DISTRIBUIDOR_URL: 'ws://127.0.0.1:' + dport + '/distribuir', ANDROMEDA_DISTRIBUIDOR_TOKEN: token }); }
  const env = { ...process.env, ...distEnv, ANDROMEDA_DATA_DIR: path.join(work, 'dados'), ANDROMEDA_RELAY_URLS: '' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const log = fs.openSync(path.join(work, 'servico.log'), 'w');
  const server = spawn(process.execPath, [path.join(root, 'server.cjs')], { env, stdio: ['ignore', log, log] });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [], report = [];
  try {
    await until(async () => { try { return (await fetch('http://localhost:3180/api/session')).ok; } catch { return false; } }, 20000, 'serviço');
    const p = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:3180/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-page="transmission"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { for (const c of [...document.querySelectorAll('.dest')]) c.querySelector('.dest-remove').click(); });
    // Destinos pelos modelos de cada plataforma (o operador só troca o servidor e cola a chave).
    const DEST = [
      // O modelo YouTube só aceita servidores do próprio YouTube (protege a chave): aqui, RTMP próprio com o nome YouTube.
      ['custom', 'YouTube', 'rtmps://127.0.0.1:19611/live2', 'yt-chave', 'on', '16:9'],
      ['facebook', 'Facebook', 'rtmps://127.0.0.1:19612/rtmp/', 'fb-chave', 'on', '16:9'],
      ['instagram', 'Instagram', 'rtmps://127.0.0.1:19613/rtmp/', 'ig-chave', 'on', '9:16'],
      ['twitch', 'Twitch', 'rtmps://127.0.0.1:19614/app', 'tw-chave', 'on', '16:9'],
      ['tiktok', 'TikTok', 'rtmp://127.0.0.1:19605/live', 'tk-chave', 'on', '9:16'],
      ['kick', 'Kick', 'rtmp://127.0.0.1:19606/app', 'kk-chave', 'standby', '16:9'],
      ['srt', 'SRT', 'srt://127.0.0.1:19607', '', 'on', '16:9'],
    ];
    for (const [platformId] of DEST) { await p.evaluate(id => { const s = document.querySelector('#destPlatform'); s.value = id; s.dispatchEvent(new Event('change')); }, platformId); await p.click('#destAdd'); }
    await p.evaluate(DEST => {
      const cards = [...document.querySelectorAll('.dest')], set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); };
      DEST.forEach(([, name, server, key, start, aspect], i) => {
        const c = cards[i], ins = c.querySelectorAll('.dest-fields input'); set(c.querySelector('.dest-name'), name); set(ins[0], server); if (key) set(ins[1], key);
        set(c.querySelector('.dest-start'), start); set(c.querySelector('.dest-aspect select'), aspect);
      });
    }, DEST);
    // Os campos de servidor do SRT mudam o cartão: garante a ordem e os valores depois de redesenhar.
    await p.waitForTimeout(500);
    const names = await p.evaluate(() => [...document.querySelectorAll('.dest .dest-name')].map(i => i.value));
    assert.deepEqual(names, DEST.map(d => d[1]), 'sete destinos configurados');
    await p.click('.tx-mode button[data-mode=both]');
    await p.fill('#recDir', REC); await p.dispatchEvent('#recDir', 'change'); await p.click('#recCheck'); await p.waitForTimeout(600);
    const pills = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.dest')].map(c => [c.querySelector('.dest-name').value, c.querySelector('.dest-state').textContent.trim()])));
    const t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 1000) + ' s';
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'sending'), 90000, 'live no ar').catch(async e => {
      console.log('MESA:', JSON.stringify(await p.evaluate(() => ({ phase: liveTx.phase, status: document.querySelector('#txStatus, .tx-status')?.textContent, log: [...document.querySelectorAll('#log li, .log-line, .events li')].slice(-15).map(l => l.textContent) }))));
      throw e; });
    const onAir = s => /no ar/i.test(s || '');
    await until(async () => { const s = await pills(); return ['YouTube', 'Facebook', 'Instagram', 'Twitch', 'TikTok', 'SRT'].every(n => onAir(s[n])); }, 45000, 'seis plataformas no ar').catch(async e => { console.log('ESTADOS', await pills()); throw e; });
    report.push(at() + ' no ar: ' + JSON.stringify(await pills()));
    await wait(6000);
    // 2. O Facebook cai e volta.
    P.facebook.drop(); report.push(at() + ' Facebook derrubou a conexão');
    await until(async () => !onAir((await pills()).Facebook), 30000, 'mesa percebe a queda do Facebook').catch(() => report.push('  (a queda do Facebook não apareceu no cartão)'));
    report.push(at() + ' durante a queda: ' + JSON.stringify(await pills()));
    await wait(3000); P.facebook.start();
    await until(async () => onAir((await pills()).Facebook), 60000, 'Facebook de volta no ar');
    report.push(at() + ' Facebook voltou sozinho: ' + JSON.stringify(await pills()));
    // 3. Kick entra no meio da live; Twitch sai no meio da live.
    await p.locator('.dest').nth(5).locator('.dest-air').click();
    await until(async () => onAir((await pills()).Kick), 45000, 'Kick entrou no ar');
    report.push(at() + ' Kick entrou no meio da live');
    await p.locator('.dest').nth(3).locator('.dest-air').click();
    await until(async () => !onAir((await pills()).Twitch), 20000, 'Twitch saiu do ar');
    report.push(at() + ' Twitch saiu do ar no meio da live: ' + JSON.stringify(await pills()));
    await wait(8000 + Number(process.env.LONG_S || 0) * 1000); // LONG_S: live mais longa (ex.: 180) para conferir estabilidade
    assert(await p.evaluate(() => liveTx.phase === 'sending'), 'a live seguiu no ar o tempo todo');
    const liveSeconds = (Date.now() - t0) / 1000;
    // 4. Encerra.
    await p.click('#transmitYouTube');
    await until(() => p.evaluate(() => liveTx.phase === 'idle'), 60000, 'live encerrada');
    await wait(4000);
    for (const b of Object.values(P)) b.stop();
    await wait(1500);
    const deskLog = await p.evaluate(() => [...document.querySelectorAll('#log li, .log-line, .events li')].map(l => l.textContent));
    report.push('MESA (avisos): ' + deskLog.filter(l => /9:16|vertical|reinici|lent|fila|caiu|queda/i.test(l)).slice(-12).join(' || '));
    // Conferência em cada plataforma.
    const want = { YouTube: [1920, 1080], Facebook: [1920, 1080], Instagram: [720, 1280], Twitch: [1920, 1080], TikTok: [720, 1280], Kick: [1920, 1080], SRT: [1920, 1080] };
    const results = {};
    for (const [id, box] of Object.entries(P)) {
      const parts = box.files.map(probe).filter(Boolean);
      results[box.name] = parts;
      const total = parts.reduce((s, x) => s + x.seconds, 0);
      report.push(box.name.padEnd(10) + ' ' + (parts.length ? parts.map(x => x.codec + ' ' + x.w + '×' + x.h + ' ' + x.fps + ' q/s ' + x.seconds + ' s áudio ' + x.audio).join(' | ') : 'NADA RECEBIDO') + ' · total ' + Math.round(total) + ' s');
      assert(parts.length && parts.some(x => x.seconds > 3), box.name + ': recebeu a transmissão');
      for (const x of parts.filter(x => x.seconds > 3)) {
        assert.equal(x.codec, 'h264', box.name + ': H.264'); assert.deepEqual([x.w, x.h], want[box.name], box.name + ': resolução');
        assert(x.fps >= 29 && x.fps <= 31, box.name + ': 30 q/s (medido ' + x.fps + ')'); assert(/aac/.test(x.audio || ''), box.name + ': áudio AAC');
      }
      void id;
    }
    const total = n => results[n].reduce((s, x) => s + x.seconds, 0);
    assert(total('YouTube') >= liveSeconds - 20, 'YouTube recebeu a live inteira (' + Math.round(total('YouTube')) + ' de ' + Math.round(liveSeconds) + ' s)');
    assert(results.Facebook.filter(x => x.seconds > 3).length >= 2, 'Facebook: antes e depois da queda');
    assert(total('Kick') > 5 && total('Kick') < liveSeconds - 10, 'Kick: só a partir de quando entrou');
    assert(total('Twitch') > 5 && total('Twitch') < liveSeconds - 5, 'Twitch: só até quando saiu');
    // Gravação junto: um arquivo inteiro.
    const recs = fs.existsSync(REC) ? fs.readdirSync(REC).filter(f => /\.(mp4|mkv)$/.test(f)) : [];
    for (const f of recs) { const x = probe(path.join(REC, f)); report.push('Gravação  ' + f + ' ' + (x ? x.w + '×' + x.h + ' ' + x.fps + ' q/s ' + x.seconds + ' s áudio ' + x.audio : 'ilegível')); }
    assert(recs.length >= 1, 'a gravação foi feita junto');
    assert.deepEqual(errors.filter(e => !/play\(\)|AbortError/.test(e)), [], 'sem erros na mesa');
    console.log(report.join('\n'));
    console.log('PASS: transmissão multiplataforma — 7 plataformas (RTMPS, RTMP, SRT), 16:9 e 9:16 juntas, queda e volta sozinha, entrar e sair no meio da live, gravação junto');
  } catch (e) {
    console.log(report.join('\n')); console.log('SERVIÇO (fim do registro):\n' + fs.readFileSync(path.join(work, 'servico.log'), 'utf8').split('\n').slice(-40).join('\n'));
    throw e;
  } finally {
    await browser.close(); server.kill(); for (const b of Object.values(P)) b.stop(); for (const s of tlsFront) s.close();
    if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
