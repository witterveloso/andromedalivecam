'use strict';
/*
 * Pré-voo e perfil automático.
 *
 * Duas perguntas que decidem se uma transmissão corre bem num computador comum:
 *  1. Os servidores das plataformas respondem a partir daqui? (conexão TCP na porta que a transmissão vai usar)
 *  2. O computador codifica com folga? O teste codifica um sinal sintético com os mesmos parâmetros da transmissão e mede
 *     quantas vezes mais rápido que o tempo real ele roda, NA RESOLUÇÃO DA TRANSMISSÃO (1080p, o padrão, ou 4K). A regra da
 *     mesa é nunca transmitir abaixo de 1080p30: o teste escolhe o codificador e a velocidade, nunca uma resolução menor.
 *     Primeiro a placa de vídeo (NVENC, Quick Sync, AMF…): se ela codifica com folga, é a escolha, porque deixa o processador
 *     para a mesa. Sem ela, o x264 na velocidade que deixa o codificador usando no máximo ~30% do computador. Se nem a
 *     velocidade mais rápida cabe, a mesa avisa que está no limite e diz o que fazer, mas mantém a resolução.
 */
const net = require('node:net'), os = require('node:os'), { spawn } = require('node:child_process');

const BUDGET = .30; // fração do computador que os codificadores podem usar

/* ---------- alcance dos destinos ---------- */
// RTMP/RTMPS e WHIP (HTTPS) usam TCP: abre a conexão. SRT usa UDP, que não tem "conexão" para testar antes: confere o nome
// do servidor (DNS) e a conexão de verdade é medida ao entrar no ar.
function parseTarget(server) {
  let u; try { u = new URL(String(server)); } catch { return null; }
  if (/^rtmps?:$/.test(u.protocol)) return { host: u.hostname, port: Number(u.port) || (u.protocol === 'rtmps:' ? 443 : 1935) };
  if (/^https?:$/.test(u.protocol)) return { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80) };
  if (u.protocol === 'srt:' && u.port) return { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port), udp: true };
  return null;
}
function reach(server, timeoutMs = 3000) {
  return new Promise(resolve => {
    const t = parseTarget(server); if (!t) { resolve({ ok: false, error: 'endereço inválido' }); return; }
    if (t.udp) {
      const start = Date.now();
      if (net.isIP(t.host)) { resolve({ host: t.host, port: t.port, ok: true, ms: 0, udp: true }); return; }
      require('node:dns').lookup(t.host, e => resolve(e ? { host: t.host, port: t.port, ok: false, error: e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'nome não encontrado (sem internet ou DNS)' : e.code } : { host: t.host, port: t.port, ok: true, ms: Date.now() - start, udp: true }));
      return;
    }
    const start = Date.now(), socket = net.connect({ host: t.host, port: t.port });
    const done = r => { socket.destroy(); resolve({ host: t.host, port: t.port, ...r }); };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done({ ok: true, ms: Date.now() - start }));
    socket.once('timeout', () => done({ ok: false, error: 'sem resposta em ' + timeoutMs / 1000 + ' s' }));
    socket.once('error', e => done({ ok: false, error: e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'nome não encontrado (sem internet ou DNS)' : e.code === 'ECONNREFUSED' ? 'conexão recusada' : (e.code || e.message) }));
  });
}
async function checkDestinations(list) {
  return Promise.all((list || []).slice(0, 8).map(async d => ({ name: String(d.name || 'Destino').slice(0, 40), ...(await reach(d.server)) })));
}

/* ---------- teste de velocidade do codificador ---------- */
// Mesmos parâmetros de codificação da transmissão, sobre um sinal sintético de movimento contínuo.
function benchmarkRun(ffmpeg, { width, height, preset, encoderArgs }, frames = 120, timeoutMs = 45000) {
  return new Promise(resolve => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', `testsrc2=size=${width}x${height}:rate=30`, '-frames:v', String(frames), '-vf', `scale=${width}:${height},setsar=1`,
      ...encoderArgs(preset), '-pix_fmt', 'yuv420p', '-g', '60', '-an', '-f', 'null', '-'];
    const t0 = process.hrtime.bigint(), child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', code => { clearTimeout(timer); const s = Number(process.hrtime.bigint() - t0) / 1e9; resolve(code === 0 && s > 0 ? frames / 30 / s : null); });
  });
}

// Tamanho medido = tamanho transmitido. 720p não existe mais como saída (regra: nunca abaixo de 1080p30).
const SIZES = { '1080p': { width: 1920, height: 1080, name: '1080p' }, '2160p': { width: 3840, height: 2160, name: '4K' } };
// Velocidades do x264, da melhor imagem para a mais leve.
const PRESETS = [
  { preset: 'veryfast', name: 'equilibrado' },
  { preset: 'superfast', name: 'rápido' },
  { preset: 'ultrafast', name: 'máximo desempenho' },
];
const HW_NAMES = { h264_nvenc: 'NVIDIA NVENC', h264_qsv: 'Intel Quick Sync', h264_amf: 'AMD AMF', h264_videotoolbox: 'Apple VideoToolbox', h264_mf: 'Windows Media Foundation' };
const HW_MIN_SPEED = 1.25; // a placa de vídeo precisa codificar ao menos 1,25× o tempo real (folga para picos)
const costOf = speed => speed ? 1 / speed : Infinity;
const fmt = n => String(Math.round(n * 10) / 10).replace('.', ',');

/*
 * opts: { ffmpeg, resolution: '1080p' | '2160p', x264Args(preset)→args, hwArgs(encoder)→args, hardware: ['h264_qsv',…],
 *         vertical: null | { width, height }, onProgress }
 * Devolve { recommended: { resolution, preset, encoder, label, load, limit }, tests: [...], cores, notes: [...] }
 * recommended.resolution é sempre a resolução pedida.
 */
async function chooseProfile(opts) {
  const { ffmpeg, x264Args, hwArgs = null, hardware = [], vertical = null, onProgress = () => {}, bench = benchmarkRun } = opts, tests = [], notes = [];
  const resolution = SIZES[opts.resolution] ? opts.resolution : '1080p', { width, height, name: R } = SIZES[resolution];
  const cores = os.cpus().length, cache = new Map();
  const measure = async (label, w, h, preset, encoderArgs, encoder) => {
    const key = w + 'x' + h + preset;
    if (!cache.has(key)) { onProgress('Medindo ' + label + '…'); const sp = await bench(ffmpeg, { width: w, height: h, preset, encoderArgs }); cache.set(key, sp); tests.push({ label, size: w + '×' + h, preset, encoder, speed: sp ? Math.round(sp * 10) / 10 : null }); }
    return cache.get(key);
  };
  const vLabel = what => 'vertical ' + vertical.width + '×' + vertical.height + ' · ' + what;

  // 1. Placa de vídeo, medida no tamanho da transmissão (e na vertical, se houver: as duas dividem a placa).
  let hw = null; const hwSlow = [];
  if (hwArgs) for (const encoder of hardware) {
    const name = HW_NAMES[encoder] || encoder, sp = await measure(R + ' · placa de vídeo (' + name + ')', width, height, encoder, hwArgs, encoder);
    let load = costOf(sp);
    if (sp && vertical) load += costOf(await measure(vLabel('placa de vídeo (' + name + ')'), vertical.width, vertical.height, encoder, hwArgs, encoder));
    if (sp && load <= 1 / HW_MIN_SPEED) { hw = { encoder, name, speed: sp }; break; }
    hwSlow.push(name + (sp ? ' (' + fmt(sp) + '× o tempo real)' : ' (não funcionou neste tamanho)'));
  }
  // 2. Processador (x264) no mesmo tamanho: decide a velocidade (é também o reserva se a placa falhar no meio da live).
  let fit = null, fastest = null;
  for (const p of PRESETS) {
    const sp = await measure(R + ' · ' + p.name, width, height, p.preset, x264Args, 'libx264'); if (!sp) continue;
    let load = costOf(sp);
    if (vertical) load += costOf(await measure(vLabel(p.name), vertical.width, vertical.height, p.preset, x264Args, 'libx264'));
    if (!fastest || load < fastest.load) fastest = { ...p, load };
    if (load <= BUDGET) { fit = { ...p, load }; break; }
  }
  if (hwSlow.length) notes.push('Placa de vídeo medida abaixo do necessário para ' + R + ': ' + hwSlow.join(', ') + '.');
  const pct = load => Math.round(load * 100);
  if (hw) {
    const preset = (fit || fastest || PRESETS[0]).preset;
    notes.push('A placa de vídeo (' + hw.name + ') codifica ' + R + ' a ' + fmt(hw.speed) + '× o tempo real e deixa o processador livre para a mesa.');
    return { recommended: { resolution, preset, encoder: hw.encoder, label: R + ' · placa de vídeo (' + hw.name + ')', load: null, limit: false }, tests, cores, notes };
  }
  if (fit) return { recommended: { resolution, preset: fit.preset, encoder: 'libx264', label: R + ' · ' + fit.name, load: pct(fit.load), limit: false }, tests, cores, notes };
  // Placa de vídeo presente mas não medida (chamada sem hwArgs): melhor que o processador no limite.
  if (!hwArgs && hardware.length) {
    const encoder = hardware[0], name = HW_NAMES[encoder] || encoder;
    notes.push('O processador não codifica ' + R + ' com folga: usando o codificador da placa de vídeo (' + name + '), que alivia a CPU.');
    return { recommended: { resolution, preset: (fastest || PRESETS[2]).preset, encoder, label: R + ' · placa de vídeo (' + name + ')', load: null, limit: false }, tests, cores, notes };
  }
  if (!fastest) { notes.push('Não foi possível medir o codificador. Confira a instalação do FFmpeg.'); return { recommended: null, tests, cores, notes }; }
  notes.push('Este computador está no limite para transmitir em ' + R + ' pelo processador (o codificador usaria cerca de ' + pct(fastest.load) + '% dele). ' +
    'A mesa mantém ' + R + ': para não travar, deixe o Motor de envio em Automático ou Andrômeda (codifica no navegador, pela placa de vídeo quando houver), ' +
    'atualize o driver de vídeo, feche outros programas e use o cabo de força.');
  return { recommended: { resolution, preset: fastest.preset, encoder: 'libx264', label: R + ' · ' + fastest.name, load: pct(fastest.load), limit: true }, tests, cores, notes };
}

function machineInfo() {
  const cpus = os.cpus();
  return { cores: cpus.length, model: (cpus[0]?.model || '').replace(/\s+/g, ' ').trim(), freeMemoryMB: Math.round(os.freemem() / 1048576), totalMemoryMB: Math.round(os.totalmem() / 1048576), load1: Math.round(os.loadavg()[0] * 100) / 100, platform: process.platform };
}

module.exports = { parseTarget, reach, checkDestinations, benchmarkRun, chooseProfile, machineInfo, SIZES, PRESETS, HW_NAMES, HW_MIN_SPEED, BUDGET };
