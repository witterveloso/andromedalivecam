'use strict';
/*
 * Codificação do PROGRAM por formato de tela: um grupo 16:9 (YouTube, Facebook,
 * Twitch, Kick, LinkedIn…) e um grupo 9:16 (Instagram, TikTok…). Cada grupo é uma
 * codificação H.264 + AAC que alimenta o arquivo de gravação do formato (com fila própria)
 * e o distribuidor de saídas do serviço (saidas.cjs), que liga, desliga e reconecta cada
 * destino de forma independente, com a live no ar (RTMP, RTMPS e SRT).
 */
const { spawnSync } = require('node:child_process');
const { clampOffset } = require('./avsync.cjs');
const path = require('node:path');
// Áudio do programa para as plataformas e a gravação: AAC-LC 256 kb/s, 48 kHz, estéreo. Alta qualidade dentro do limite
// de todas as plataformas (Facebook e Instagram aceitam até 256 kb/s em estéreo; YouTube, Twitch e Kick, mais).
const AUDIO_KBPS = '256k';

const PLATFORMS = {
  youtube:   { name: 'YouTube',      example: 'rtmps://a.rtmps.youtube.com:443/live2',      hosts: /^[ab]\.rtmps?\.youtube\.com$/, strict: true },
  facebook:  { name: 'Facebook',     example: 'rtmps://live-api-s.facebook.com:443/rtmp/',   hosts: /(^|\.)(facebook\.com|fbcdn\.net)$/ },
  instagram: { name: 'Instagram',    example: 'rtmps://live-upload.instagram.com:443/rtmp/', hosts: /(^|\.)(instagram\.com|fbcdn\.net)$/, aspect: '9:16' },
  twitch:    { name: 'Twitch',       example: 'rtmps://live.twitch.tv/app',                  hosts: /(^|\.)(twitch\.tv|live-video\.net)$/ },
  kick:      { name: 'Kick',         example: 'rtmps://…global-contribute.live-video.net/app', hosts: /(^|\.)(kick\.com|live-video\.net)$/ },
  tiktok:    { name: 'TikTok',       example: 'rtmp://push-rtmp-….tiktokcdn.com/…',          hosts: /tiktok/, aspect: '9:16' },
  linkedin:  { name: 'LinkedIn',     example: 'rtmps://….linkedin.com:443/live',             hosts: /(^|\.)(linkedin\.com|licdn\.com|live-video\.net|azure\.net|media\.azure\.net)$/ },
  custom:    { name: 'RTMP próprio', example: 'rtmp://servidor/app',                         hosts: null },
  srt:       { name: 'SRT',          example: 'srt://servidor:porta',                        hosts: null, protocol: 'srt' },
};
// Destinos simultâneos: cada um recebe uma CÓPIA da mesma codificação (o processador não cresce com o número de destinos);
// o limite real é a internet de envio, que a mesa mostra antes de entrar no ar.
const MAX_DESTINATIONS = 12;
// Formato de exibição de cada plataforma: Instagram e TikTok ao vivo são verticais; as demais, horizontais.
const ASPECTS = ['16:9', '9:16'];
const aspectOf = platform => PLATFORMS[platform]?.aspect || '16:9';
const KEY = /^[A-Za-z0-9_\-.~?=&%+]{4,512}$/;

function fail(message) { throw Error(message); }

function validateDestination(input, index) {
  const platform = PLATFORMS[input?.platform] ? input.platform : 'custom', rule = PLATFORMS[platform];
  const label = String(input?.name || rule.name).slice(0, 40);
  if (rule.protocol === 'srt') return validateSrt(input, index, label);
  let u;
  try { u = new URL(String(input?.server || '').trim()); } catch { fail('Destino ' + label + ': informe a URL do servidor (rtmp:// ou rtmps://).'); }
  if (!['rtmp:', 'rtmps:'].includes(u.protocol) || !u.hostname || u.username || u.password || u.search || u.hash) fail('Destino ' + label + ': use somente a URL do servidor, começando com rtmp:// ou rtmps://, sem chave nem parâmetros.');
  if (/[|'\[\]\\\s]/.test(u.pathname)) fail('Destino ' + label + ': a URL do servidor contém caracteres não aceitos.');
  if (rule.strict && (!rule.hosts.test(u.hostname) || !/^\/live2\/?$/.test(u.pathname) || (u.port && !['443', '1935'].includes(u.port)))) fail('Use a URL RTMP/RTMPS principal fornecida pelo YouTube Studio, terminando em /live2.');
  const key = String(input?.key || '').trim();
  if (!KEY.test(key)) fail('Destino ' + label + ': informe apenas a chave de transmissão, sem espaços nem a URL.');
  const warning = rule.hosts && !rule.hosts.test(u.hostname) ? 'O servidor de ' + label + ' não parece ser de ' + rule.name + '. Confira a URL copiada da plataforma.' : null;
  const aspect = ASPECTS.includes(input?.aspect) ? input.aspect : aspectOf(platform);
  return { id: String(input?.id ?? index).slice(0, 40), platform, protocol: 'rtmp', secure: u.protocol === 'rtmps:', name: label, aspect, target: u.toString().replace(/\/$/, '') + '/' + key, warning, on: input?.on !== false };
}

// SRT: o Andrômeda Live chama o servidor (modo caller). Stream ID e senha são opcionais; a latência (ms) segura perdas da rede.
const SRT_PARAMS = ['streamid', 'passphrase', 'latency', 'pbkeylen', 'mode'];
function validateSrt(input, index, label) {
  let u;
  try { u = new URL(String(input?.server || '').trim()); } catch { fail('Destino ' + label + ': informe o endereço SRT (srt://servidor:porta).'); }
  if (u.protocol !== 'srt:' || !u.hostname || !u.port || u.username || u.password || u.hash || (u.pathname && u.pathname !== '/')) fail('Destino ' + label + ': use o endereço no formato srt://servidor:porta.');
  for (const k of u.searchParams.keys()) if (!SRT_PARAMS.includes(k)) fail('Destino ' + label + ': o parâmetro "' + k + '" do endereço SRT não é aceito. Use os campos Stream ID e Senha.');
  if (u.searchParams.get('mode') && u.searchParams.get('mode') !== 'caller') fail('Destino ' + label + ': o Andrômeda Live chama o servidor SRT (modo caller). Configure o servidor para escutar (listener).');
  const streamid = String(input?.key ?? '').trim() || u.searchParams.get('streamid') || '';
  if (streamid.length > 512 || /[\s\x00-\x1f]/.test(streamid)) fail('Destino ' + label + ': Stream ID inválido (sem espaços, até 512 caracteres).');
  const passphrase = String(input?.passphrase ?? '').trim() || u.searchParams.get('passphrase') || '';
  if (passphrase && (passphrase.length < 10 || passphrase.length > 79 || /[\x00-\x1f]/.test(passphrase))) fail('Destino ' + label + ': a senha SRT precisa ter de 10 a 79 caracteres.');
  // Latência em ms (campo da mesa). No endereço colado de outro programa ela pode vir em microssegundos.
  let latency = Number(input?.latency ?? NaN);
  if (!Number.isFinite(latency)) { const q = Number(u.searchParams.get('latency')); latency = Number.isFinite(q) && q > 0 ? (q > 20000 ? q / 1000 : q) : 2000; }
  latency = Math.round(Math.min(8000, Math.max(120, latency)));
  const pbkeylen = [16, 24, 32].includes(Number(u.searchParams.get('pbkeylen'))) ? Number(u.searchParams.get('pbkeylen')) : 16;
  const enc = encodeURIComponent;
  const target = 'srt://' + u.host + '?mode=caller&transtype=live&latency=' + latency * 1000 + '&pkt_size=1316' + (streamid ? '&streamid=' + enc(streamid) : '') + (passphrase ? '&passphrase=' + enc(passphrase) + '&pbkeylen=' + pbkeylen : '');
  const aspect = ASPECTS.includes(input?.aspect) ? input.aspect : '16:9';
  return { id: String(input?.id ?? index).slice(0, 40), platform: 'srt', protocol: 'srt', secure: !!passphrase, name: label, aspect, target, latency, warning: passphrase ? null : 'SRT sem senha: o sinal vai sem criptografia. Se o servidor aceitar, defina uma senha.', on: input?.on !== false };
}

function validateBroadcast(input) {
  if (!input || typeof input !== 'object') fail('Configuração ausente.');
  const list = Array.isArray(input.destinations) ? input.destinations : [];
  if (list.length > MAX_DESTINATIONS) fail('Use no máximo ' + MAX_DESTINATIONS + ' destinos simultâneos.');
  const destinations = list.map(validateDestination);
  if (new Set(destinations.map(d => d.target)).size !== destinations.length) fail('Há dois destinos com o mesmo servidor e a mesma chave.');
  const record = input.record ? validateRecording(input.record) : null;
  // Regra do produto: toda transmissão sai em 1080p (ou 4K) a 30 fps. A vertical (9:16) sai em 1080×1920.
  // Só a gravação sem destinos (ex.: calibração do sincronismo) pode usar um tamanho menor.
  // Destinos WHIP saem direto da mesa (WebRTC): o serviço só precisa manter o formato deles rodando (sem enviar a lugar nenhum).
  const whip = { h: Math.max(0, Math.min(6, Number(input.whip?.h) || 0)), v: Math.max(0, Math.min(6, Number(input.whip?.v) || 0)) };
  const live = destinations.length > 0 || whip.h > 0 || whip.v > 0;
  const v = input.vertical || {}, vres = ['540p', '720p', '1080p'].includes(v.resolution) ? v.resolution : '720p'; // 9:16: 720×1280 por padrão (o que Instagram e TikTok pedem); 1080×1920 só se o operador escolher
  void live; const vbit = Number(v.bitrate ?? (vres === '1080p' ? 6 : vres === '540p' ? 3 : 4));
  if (!Number.isFinite(vbit) || vbit < 2 || vbit > 12) fail('Bitrate da saída vertical deve ficar entre 2 e 12 Mbps.');
  if (!destinations.length && !record && !whip.h && !whip.v) fail('Ative pelo menos um destino ou a gravação.');
  let resolution = input.resolution; if (!['540p', '720p', '1080p', '2160p'].includes(resolution)) fail('Escolha 540p, 720p, 1080p ou 2160p (4K).');
  if (live && resolution !== '2160p') resolution = '1080p';
  let bitrate = Number(input.bitrate); if (live && resolution === '1080p' && Number.isFinite(bitrate)) bitrate = Math.max(6, bitrate); if (!Number.isFinite(bitrate) || bitrate < (resolution === '2160p' ? 30 : 3) || bitrate > (resolution === '2160p' ? 60 : 20)) fail('Bitrate fora do limite da resolução escolhida.');
  const encoder = ENCODERS[input.encoder] ? input.encoder : 'libx264';
  // Sincronismo: positivo atrasa o som, negativo atrasa a imagem (ms). Vem da calibração automática ou do ajuste fino.
  // Tecnologia Andrômeda Multiplataforma: a mesa manda uma imagem só (16:9) e o serviço cria o 9:16 a partir dela.
  const derive = input.derive === true;
  const vmode = ['crop', 'blur', 'bars'].includes(v.mode) ? v.mode : 'crop', vpos = Number.isFinite(Number(v.pos)) ? Math.min(1, Math.max(0, Number(v.pos))) : 0.5;
  return { destinations, record, whip, derive, resolution, bitrate, fps: 30, encoder, avSync: clampOffset(input.avSyncMs), preset: PRESETS.includes(input.preset) ? input.preset : 'veryfast', engine: input.engine === 'native' ? 'native' : 'webm', vertical: { resolution: vres, bitrate: vbit, mode: vmode, pos: vpos } };
}

// Grupos de codificação: cada formato com seus destinos e sua gravação. Só existe o grupo que tiver uso.
function groupsFor(cfg) {
  const h = cfg.destinations.filter(d => d.aspect !== '9:16'), v = cfg.destinations.filter(d => d.aspect === '9:16');
  const formats = cfg.record?.formats || '16:9', recH = !!cfg.record && formats !== '9:16', recV = !!cfg.record && formats !== '16:9';
  const groups = [];
  const wh = cfg.whip?.h > 0, wv = cfg.whip?.v > 0;
  const vNeeded = v.length > 0 || recV || wv;
  if (h.length || recH || wh || (cfg.derive && vNeeded)) groups.push({ id: 'h', aspect: '16:9', size: cfg.resolution === '2160p' ? '3840:2160' : cfg.resolution === '540p' ? '960:540' : cfg.resolution === '720p' ? '1280:720' : '1920:1080', bitrate: cfg.bitrate, destinations: h, record: recH ? { ...cfg.record, file: cfg.record.file.replace(/\.mkv$/, '_16x9.mkv') } : null });
  if (vNeeded) groups.push({ id: 'v', aspect: '9:16', size: ({ '1080p': '1080:1920', '540p': '540:960' })[cfg.vertical?.resolution] || '720:1280', bitrate: cfg.vertical?.bitrate || 4, destinations: v, record: recV ? { ...cfg.record, file: cfg.record.file.replace(/\.mkv$/, '_9x16.mkv') } : null, derived: !!cfg.derive });
  // A imagem principal alimenta o distribuidor sempre que o 9:16 é criado a partir dela (inclusive se ele for ligado no meio da live).
  if (cfg.derive && groups[0]?.id === 'h') groups[0].feed = true;
  // Toda gravação sai do distribuidor (Gravação Andrômeda): o formato gravado sempre o alimenta.
  for (const g of groups) if (g.record && !g.derived) g.feed = true;
  return groups;
}

function validateRecording(input) {
  const dir = String(input.dir || '').trim();
  if (!dir || !path.isAbsolute(dir)) fail('Escolha a pasta de gravação.');
  if (/[|\r\n]/.test(dir)) fail('A pasta de gravação contém caracteres não aceitos.');
  // A mesa manda o formato (padrão: os dois). Um cliente antigo, sem o campo, só tem a saída 16:9.
  const formats = ['16:9', '9:16', 'both'].includes(input.formats) ? input.formats : '16:9';
  // Nome com a data e a hora locais do computador, que é como o operador procura o arquivo.
  const now = new Date(), two = n => String(n).padStart(2, '0');
  const stamp = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate()) + '-' + two(now.getHours()) + '-' + two(now.getMinutes()) + '-' + two(now.getSeconds());
  return { dir, formats, file: path.join(dir, 'Andromeda_' + stamp + '.mkv') };
}

/* Compatibilidade: destino único do YouTube (formato da 0.3 em diante). */
function validateConfig(input) {
  if (!input || typeof input !== 'object') fail('Configuração ausente.');
  try { new URL(input.server); } catch { fail('Informe a URL do servidor do YouTube.'); }
  const key = String(input.key || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,256}$/.test(key)) fail('Informe apenas a chave de stream do YouTube, sem espaços ou URL.');
  const cfg = validateBroadcast({ destinations: [{ platform: 'youtube', server: input.server, key }], resolution: input.resolution, bitrate: input.bitrate });
  return { ...cfg, target: cfg.destinations[0].target };
}

/* ---------- argumentos do FFmpeg ---------- */

// Velocidade do x264: mais rápido = menos CPU e um pouco menos de qualidade por bitrate (o pré-voo escolhe pelo computador).
const PRESETS = ['veryfast', 'superfast', 'ultrafast'];
// Codificadores por GPU são opcionais: só entram se o teste de um quadro passar nesta máquina.
const ENCODERS = {
  libx264: (kb, preset = 'veryfast') => ['-c:v', 'libx264', '-preset', preset, '-tune', 'zerolatency', '-profile:v', 'high', '-b:v', kb + 'k', '-minrate', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb + 'k', '-x264-params', 'nal-hrd=cbr:force-cfr=1'],
  h264_nvenc: kb => ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-profile:v', 'high', '-rc', 'cbr', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-bf', '0'],
  h264_qsv: kb => ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-profile:v', 'high', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-bf', '0'],
  h264_amf: kb => ['-c:v', 'h264_amf', '-usage', 'lowlatency', '-profile:v', 'high', '-rc', 'cbr', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-bf', '0'],
  // Windows Media Foundation: usa a placa de vídeo que o Windows tiver (Intel, AMD ou NVIDIA), sem driver extra. Só entra se o teste de codificação passar.
  h264_mf: kb => ['-c:v', 'h264_mf', '-hw_encoding', '1', '-rate_control', 'cbr', '-b:v', kb + 'k', '-bf', '0'],
  h264_videotoolbox: kb => ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-profile:v', 'high', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-bf', '0'],
};
const detected = new Map();
function detectEncoders(ffmpeg) {
  if (!ffmpeg) return ['libx264'];
  if (detected.has(ffmpeg)) return detected.get(ffmpeg);
  const list = ['libx264'];
  for (const name of Object.keys(ENCODERS)) {
    if (name === 'libx264') continue;
    const probe = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=1280x720:r=30', '-frames:v', '5', ...ENCODERS[name](4000), '-pix_fmt', 'yuv420p', '-f', 'null', '-'], { timeout: 8000, windowsHide: true });
    if (probe.status === 0) list.push(name);
  }
  detected.set(ffmpeg, list);
  return list;
}

// No tee, | separa saídas e [ ] delimita opções: escapamos o que puder aparecer num caminho de arquivo.
const teeEscape = value => value.replace(/\\/g, '/').replace(/(['\[\]])/g, '\\$1');
// Cada destino se identifica com marca e versão (flashVer do RTMP, como pede o programa YouTube Live Verified):
// format_opts vai entre aspas e com ':' escapado, senão o tee separa as opções antes de chegarem à conexão RTMP.
const FLASHVER = 'AndromedaLive/' + String(require('./package.json').version).replace(/[^0-9A-Za-z.\-]/g, '');
// Fila de cada destino: 300 pacotes (~4 s de imagem e som) seguram uma trava da rede ou da plataforma sem descartar nada.
// Com 80 (~1 s), uma trava de 3,5 s descartava ~60 quadros no meio do GOP: sumia um quadro-chave (intervalo de 4 s) e a
// imagem corrompia até o próximo (test/fifo-stall.test.cjs). A fila só enche durante a trava; sem trava, não soma atraso.
const FIFO = "f=fifo:fifo_format=flv:format_opts='flush_packets=1\\:rtmp_flashver=" + FLASHVER + "':queue_size=300:drop_pkts_on_overflow=1:attempt_recovery=1:recover_any_error=1:recovery_wait_time=2:restart_with_keyframe=1:onfail=ignore";

// ~30 s de imagem e som (2400 pacotes): um disco travado por até ~30 s não perde nada; mais que isso, a gravação descarta em
// vez de segurar a transmissão.
const RECORD_FIFO = "f=fifo:fifo_format=matroska:format_opts='flush_packets=1':queue_size=2400:drop_pkts_on_overflow=1:onfail=ignore";

// Saída para o distribuidor (saidas.cjs): FLV na saída padrão do processo. Cada destino é ligado, desligado e reconectado lá,
// sem tocar no codificador. A configuração do vídeo (SPS/PPS) e do som vem em etiquetas próprias, que o distribuidor guarda e
// repete para quem entra no meio da live, a partir do último quadro-chave.
const FEED = '[f=flv:flvflags=no_duration_filesize:flush_packets=1:onfail=abort]pipe:1';
function outputArgs(group) {
  const outputs = [];
  if (group.destinations.length || group.feed) outputs.push(FEED);
  // A gravação não sai daqui: o distribuidor grava a mesma imagem que vai aos destinos (Gravação Andrômeda, publish.cjs), com
  // fila e vigia próprias. Se o disco falhar, ela recomeça sozinha numa parte nova sem tocar no codificador nem na transmissão.
  // Só destinos WHIP neste formato (saem direto da mesa): o codificador roda sem saída, para a sessão e os relatórios seguirem iguais.
  if (!outputs.length) return ['-f', 'null', '-'];
  return ['-flags', '+global_header', '-f', 'tee', outputs.join('|')];
}
// Compatibilidade de testes antigos: a fila por destino do FFmpeg (fifo) deu lugar ao distribuidor; fica exportada para referência.
void FIFO;

// Entrada do WebM vindo do navegador com sondagem curta: o navegador manda o cabeçalho com as duas faixas no começo, então
// 256 KB bastam para identificar imagem e som. NÃO usar -fflags +nobuffer: ele descarta o primeiro quadro-chave lido na
// sondagem e a imagem só aparece no quadro-chave seguinte (medido: clarões iniciais perdidos).
// Filtros de imagem e som com a compensação de sincronismo: só o lado que está adiantado recebe atraso.
const videoFilter = (size, avSync = 0) => `scale=${size}:flags=bilinear,setsar=1` + (avSync < 0 ? `,setpts=PTS+${(-avSync / 1000).toFixed(3)}/TB` : '');
const audioFilter = (avSync = 0) => 'aresample=async=1:first_pts=0' + (avSync > 0 ? `,adelay=${avSync}:all=1` : '');
const INPUT_FLAGS = ['-flags', '+low_delay', '-thread_queue_size', '64', '-probesize', '262144', '-analyzeduration', '200000'];
// Uma codificação por grupo (formato). Cada grupo roda num FFmpeg próprio: a queda de um não derruba o outro.
function argsForGroup(cfg, group) {
  // Motor próprio: o navegador já entrega H.264 e Opus (Matroska ao vivo). O vídeo é só copiado; o som vira AAC. A compensação de
  // sincronismo já está nos instantes dos pacotes (feita no navegador), então nenhum filtro de atraso entra aqui.
  // 0.61 (emenda sem queda): -copyts mantém os instantes do navegador (relógio único da sessão). Se este processo for refeito no meio
  // da live, o novo continua a mesma linha do tempo e o distribuidor emenda no quadro-chave seguinte: as plataformas não reconectam.
  if (cfg.engine === 'native') return ['-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin', '-copyts', ...INPUT_FLAGS, '-f', 'matroska', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', AUDIO_KBPS, '-ar', '48000', '-ac', '2', '-af', 'aresample=async=1', '-progress', 'pipe:3', '-stats_period', '1', ...outputArgs(group)];
  const size = group.size, kb = Math.round(group.bitrate * 1000);
  return ['-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin', ...INPUT_FLAGS, '-f', 'webm', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0', '-vf', videoFilter(size, cfg.avSync), '-r', '30', '-fps_mode:v', 'cfr',
    ...ENCODERS[cfg.encoder || 'libx264'](kb, cfg.preset), '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', AUDIO_KBPS, '-ar', '48000', '-ac', '2', '-af', audioFilter(cfg.avSync), '-progress', 'pipe:3', '-stats_period', '1',
    ...outputArgs(group)];
}
// Compatibilidade: o grupo principal (16:9, ou o único que houver).
function argsForBroadcast(cfg) { return argsForGroup(cfg, groupsFor(cfg)[0]); }

/* Compatibilidade: um destino, saída FLV direta (falha de conexão encerra o processo). */
function argsFor(c) {
  const size = c.resolution === '540p' ? '960:540' : c.resolution === '720p' ? '1280:720' : '1920:1080', kb = Math.round(c.bitrate * 1000);
  return ['-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin', ...INPUT_FLAGS, '-f', 'webm', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0', '-vf', `scale=${size}:flags=bilinear,setsar=1`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-b:v', kb + 'k', '-minrate', kb + 'k', '-maxrate', kb + 'k', '-bufsize', (kb * 2) + 'k', '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', AUDIO_KBPS, '-ar', '48000', '-ac', '2', '-af', 'aresample=async=1:first_pts=0', '-progress', 'pipe:3', '-stats_period', '1', '-f', 'flv', '-flvflags', 'no_duration_filesize', '-rw_timeout', '15000000', c.target];
}

function findFFmpeg() {
  // A versão instalada com o pacote vem antes da do sistema: é a que os testes validam.
  const candidates = []; if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  // No programa instalado o binário fica fora do pacote asar (asarUnpack), na pasta app.asar.unpacked.
  try { const bundled = require('ffmpeg-static'); if (bundled) candidates.push(bundled.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')); } catch { /* opcional */ }
  candidates.push('ffmpeg');
  for (const candidate of candidates) {
    const v = spawnSync(candidate, ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (v.status === 0 && /libx264/.test(v.stdout) && /\baac\b/.test(v.stdout)) return candidate;
  }
  return null;
}

/* ---------- leitura do log do FFmpeg ---------- */

// Remove qualquer URL de destino (que carrega a chave) antes de um texto sair do processo.
function redact(text, cfg) {
  let out = String(text);
  for (const d of cfg?.destinations || []) out = out.split(d.target).join((d.protocol === 'srt' ? 'srt://' : 'rtmp://') + d.name + '/•••');
  return out.replace(/rtmps?:\/\/[^\s'"]+/g, m => m.replace(/\/[^/]*$/, '/•••')).replace(/srt:\/\/[^\s'"]+/g, m => m.replace(/\?.*$/, '?•••'));
}

// Associa uma linha de erro do FFmpeg ao destino a que ela se refere.
function destinationEvents(chunk, cfg) {
  const events = [];
  for (const line of String(chunk).split('\n')) {
    if (!/Error opening|Connection (refused|timed out|reset)|Failed to resolve|Broken pipe|failed|Server error|NetStream/i.test(line)) continue;
    const target = cfg.destinations.find(d => line.includes(d.target) || line.includes(new URL(d.target).host));
    if (!target) continue;
    const reason = /refused/i.test(line) ? 'conexão recusada' : /resolve/i.test(line) ? 'endereço não encontrado' : /timed out/i.test(line) ? 'tempo esgotado' : /Server error|NetStream|40[13]/i.test(line) ? 'recusado pela plataforma (confira a chave)' : 'conexão interrompida';
    if (!events.some(e => e.id === target.id)) events.push({ id: target.id, name: target.name, state: 'retrying', reason });
  }
  return events;
}

function safeError(stderr) {
  if (/Server error|NetStream.Publish|403|401|Authentication|not authorized|Already publishing/i.test(stderr)) return 'O YouTube recusou a publicação. Confira a chave e se outra aplicação está usando a mesma transmissão.';
  if (/Connection refused|Failed to resolve|Connection timed out|I\/O error|Network is unreachable|Error opening output/i.test(stderr)) return 'Falha ao conectar ao YouTube. Confira URL, internet, firewall e chave no YouTube Studio.';
  if (/Invalid data|EBML|does not contain any stream|matches no streams/i.test(stderr)) return 'O codificador não recebeu vídeo e áudio válidos. Reinicie o envio no Chrome ou Edge.';
  return 'O codificador foi interrompido. Confira as credenciais, a conexão e tente iniciar novamente.';
}
function safeBroadcastError(stderr) {
  if (/Invalid data|EBML|does not contain any stream|matches no streams/i.test(stderr)) return 'O codificador não recebeu vídeo e áudio válidos. Reinicie o envio no Chrome ou Edge.';
  if (/No space left|Permission denied|Read-only file system/i.test(stderr)) return 'Não foi possível gravar na pasta escolhida: sem espaço ou sem permissão.';
  return 'O codificador foi interrompido. Confira a conexão e os destinos e inicie novamente.';
}

// Grade exata de 30 fps (relógio de 90 kHz, 3000 tiques por quadro) para quem guarda o tempo com precisão (MPEG-TS, MP4).
// Arredonda cada quadro para o múltiplo de 1/30 s mais próximo: a saída já é 30 fps constantes, só o arredondamento em ms sai.
// Proteção: se o codificador da mesa entregar dois quadros muito juntos (computador atrasando), o segundo vai para o próximo
// ponto da grade em vez de repetir o instante (o tempo de cada quadro é sempre maior que o do anterior). Visto no CI do Windows.
const CFR30 = 'setts=pts=max(round(PTS*TB*30)*3000\\,PREV_OUTPTS+3000):dts=max(round(DTS*TB*30)*3000\\,PREV_OUTDTS+3000):time_base=1/90000';

/* ---------- Saída 9:16 criada no serviço a partir da imagem 16:9 (Tecnologia Andrômeda Multiplataforma) ----------
 * A mesa desenha e codifica uma imagem só. O serviço recorta (ou encaixa com fundo desfocado / barras) o 9:16 da imagem
 * que já está saindo, codifica com a placa de vídeo quando houver (Quick Sync, NVENC, AMF) e entrega ao distribuidor e à
 * gravação 9:16. O enquadramento é o mesmo da prévia vertical da mesa (recorte com posição, desfocado ou barras). */
const SAFE_WIDTH = 0.8; // parte da largura do 9:16 que aparece em qualquer celular (as laterais são cortadas nos mais altos)
function verticalFilter({ mode = 'crop', pos = 0.5 } = {}, [W, H] = [1080, 1920]) {
  const p = Math.min(1, Math.max(0, Number(pos) || 0)).toFixed(3), cw = 'trunc(ih*' + W + '/' + H + '/2)*2';
  const tail = ',fps=30,setsar=1,format=yuv420p[v]';
  // Quadro inteiro (fundo desfocado ou barras): o Instagram/TikTok enche a tela de celulares mais altos que 9:16 cortando as laterais
  // (~9% de cada lado num 19,5:9). O 16:9 fica em 80% da largura, dentro do que aparece em qualquer celular.
  // Fundo: média de 4×7 pontos ampliada e suavizada, escurecida: só cor, sem manchas de letras ou do relógio. A suavização é
  // feita em 1/4 do tamanho (16× menos pontos) e ampliada depois: mesmo visual, 6× mais leve (cabe num processador sem placa de vídeo).
  const SW = Math.round(W * SAFE_WIDTH / 2) * 2;
  if (mode === 'blur') return '[0:v:0]split[a][b];[a]crop=' + cw + ':ih:(iw-' + cw + ')/2:0,scale=4:7:flags=area,scale=' + Math.round(W / 4) + ':' + Math.round(H / 4) + ':flags=bilinear,boxblur=24:2,colorlevels=romax=0.45:gomax=0.45:bomax=0.45,scale=' + W + ':' + H + ':flags=bilinear[bg];[b]scale=' + SW + ':-2:flags=bicubic[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2' + tail;
  if (mode === 'bars') return '[0:v:0]scale=' + SW + ':-2:flags=bicubic,pad=' + W + ':' + H + ':(ow-iw)/2:(oh-ih)/2:black' + tail;
  return '[0:v:0]crop=' + cw + ':ih:(iw-' + cw + ')*' + p + ':0,scale=' + W + ':' + H + ':flags=bicubic' + tail;
}
// Codificador do 9:16 feito neste computador: placa de vídeo primeiro (não pesa no processador), senão x264 rápido.
// gpuBusy (0.52): a mesa já usa a placa (motor Andrômeda codificando o 16:9 e a composição). A placa integrada (Intel QSV, Media
// Foundation, AMD de processador) é a mesma que desenha a mesa: um segundo vídeo nela travou a mesa por até 24 s num notebook
// i5-8265U (0,26× e depois quadros parados). Nesse caso só entram codificadores em chip próprio (NVIDIA, Apple).
const pickDeriveEncoder = (available = [], { gpuBusy = false } = {}) => (gpuBusy ? ['h264_nvenc', 'h264_videotoolbox'] : ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'h264_videotoolbox']).find(e => available.includes(e)) || 'libx264';
// O 9:16 é um segundo H.264: mais pesado que todo o resto do envio junto. Por isso roda com no máximo 2 fios de processamento (o resto
// do computador fica para a mesa e para a codificação principal) e, se mesmo assim não acompanhar, o serviço desce um degrau sozinho (fast).
const DERIVE_SIZE = { '1080p': [1080, 1920], '720p': [720, 1280], '540p': [540, 960] };
function deriveArgs({ vertical = {}, encoder = 'libx264', record = null, fast = false }) {
  const [W, H] = DERIVE_SIZE[vertical.resolution] || DERIVE_SIZE['720p'], kb = Math.round((vertical.bitrate || 4) * 1000);
  const preset = fast || vertical.resolution === '540p' ? 'ultrafast' : 'superfast';
  const outs = [FEED]; if (record) outs.push('[' + RECORD_FIFO + ']' + teeEscape(record.file));
  // -copyts: o 9:16 segue o relógio da imagem principal. Refeito no meio da live (enquadramento novo), continua na mesma linha do
  // tempo, e o distribuidor emenda sem derrubar a conexão com as plataformas.
  // Decodificação pela placa só quando o 9:16 também é codificado nela (Windows). Com x264, decodificar na placa e trazer cada quadro
  // de volta para a memória só disputa a placa com a mesa: o processador decodifica o 16:9 com folga.
  const gpu = encoder !== 'libx264' && !!ENCODERS[encoder];
  return ['-hide_banner', '-loglevel', 'warning', '-nostdin', '-nostats', '-copyts', '-probesize', '500000', '-analyzeduration', '300000', ...(process.platform === 'win32' && gpu ? ['-hwaccel', 'auto'] : []), '-f', 'flv', '-i', 'pipe:0',
    '-filter_complex_threads', '1', '-filter_complex', verticalFilter(vertical, [W, H]), '-map', '[v]', '-map', '0:a:0?', '-r', '30',
    ...ENCODERS[ENCODERS[encoder] ? encoder : 'libx264'](kb, preset), ...(encoder === 'libx264' || !ENCODERS[encoder] ? ['-threads', '2'] : []), '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'copy', '-progress', 'pipe:3', '-stats_period', '1', '-flags', '+global_header', '-f', 'tee', outs.join('|')];
}

module.exports = { verticalFilter, deriveArgs, pickDeriveEncoder, CFR30, FLASHVER, PLATFORMS, MAX_DESTINATIONS, validateConfig, validateBroadcast, validateDestination, argsFor, argsForBroadcast, argsForGroup, groupsFor, ASPECTS, detectEncoders, findFFmpeg, safeError, safeBroadcastError, redact, destinationEvents, ENCODERS, PRESETS };
