const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { deriveArgs, pickDeriveEncoder, validateBroadcast, groupsFor } = require('../encoder.cjs');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const dest = { platform: 'custom', name: 'Instagram', server: 'rtmps://live.example.test:443/rtmp', key: 'chave-instagram-123', aspect: '9:16' };

test('9:16 leve (0.37.4): 720×1280 a 4 Mbps por padrão; 1080×1920 e 540×960 só por escolha', () => {
  const g = v => groupsFor(validateBroadcast({ resolution: '1080p', bitrate: 6, destinations: [dest], ...(v ? { vertical: v } : {}) })).find(x => x.id === 'v');
  assert.equal(g().size, '720:1280'); assert.equal(g().bitrate, 4);
  assert.equal(g({ resolution: '1080p', bitrate: 6 }).size, '1080:1920'); assert.equal(g({ resolution: '540p', bitrate: 3 }).size, '540:960');
});
test('processo do 9:16: no máximo 2 fios, degrau leve = ultrafast, placa de vídeo sem limite de fios, decodificação por placa só com codificação por placa no Windows', () => {
  const a = deriveArgs({ vertical: { resolution: '720p', bitrate: 4 } }), at = (args, k) => args[args.indexOf(k) + 1];
  assert.equal(at(a, '-threads'), '2'); assert.equal(at(a, '-preset'), 'superfast'); assert.equal(at(a, '-filter_complex_threads'), '1');
  assert.equal(at(deriveArgs({ vertical: { resolution: '720p', bitrate: 4 }, fast: true }), '-preset'), 'ultrafast');
  assert.equal(at(deriveArgs({ vertical: { resolution: '540p', bitrate: 3 } }), '-preset'), 'ultrafast');
  assert(/scale=540:960|:540:960|540/.test(deriveArgs({ vertical: { resolution: '540p', bitrate: 3, mode: 'crop' } }).join(' ')));
  assert(!deriveArgs({ vertical: { resolution: '720p', bitrate: 4 }, encoder: 'h264_nvenc' }).includes('-threads'), 'placa de vídeo não leva limite de fios');
  assert.equal(a.includes('-hwaccel'), false, 'com x264, a decodificação fica no processador (não disputa a placa com a mesa)');
  assert.equal(deriveArgs({ vertical: { resolution: '720p', bitrate: 4 }, encoder: 'h264_nvenc' }).includes('-hwaccel'), process.platform === 'win32', 'decodificação pela placa de vídeo no Windows quando o 9:16 é codificado nela');
  assert.equal(pickDeriveEncoder(['libx264', 'h264_mf']), 'h264_mf', 'Windows Media Foundation entra como codificador por placa'); assert.equal(pickDeriveEncoder(['libx264']), 'libx264');
  // 0.52: com o motor Andrômeda usando a placa integrada, o 9:16 local não vai para ela (travou a mesa num i5-8265U).
  assert.equal(pickDeriveEncoder(['libx264', 'h264_qsv', 'h264_mf'], { gpuBusy: true }), 'libx264'); assert.equal(pickDeriveEncoder(['libx264', 'h264_qsv', 'h264_nvenc'], { gpuBusy: true }), 'h264_nvenc');
});
test('o serviço protege o 16:9: 9:16 com prioridade baixa, degraus automáticos e volta ao processador se a placa falhar', () => {
  const s = read('saidas.cjs'), p = read('publish.cjs');
  assert.match(s, /PRIORITY_BELOW_NORMAL/); assert.match(s, /sp < 0\.92/); assert.match(s, /o\.slowCount >= 6/);
  assert.match(p, /lowPriority: true/); assert.match(p, /onLag: speed =>/); assert.doesNotMatch(p, /onSlow: speed =>/, 'onSlow é do aviso de fila lenta do distribuidor: o vigia do 9:16 usa onLag'); assert.match(p, /derived\.fast = true; what = 'codificação do 9:16 mais leve'/);
  assert.match(p, /'1080p': '720p', '720p': '540p'/); assert.match(p, /derived\.fast = derived\.encoder === 'libx264' && os\.cpus\(\)\.length <= 4/);
  assert.match(p, /vertical-sem-placa/);
});
