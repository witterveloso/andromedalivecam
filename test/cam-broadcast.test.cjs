'use strict';
// Andrômeda Cam como câmera de transmissão: áudio de programa limpo e em qualidade de transmissão, nos dois lados.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n'); // checkout do Windows vem com CRLF
const cam = read('../docs/cam.js'), desk = read('../public/cam-desk.js');
const fn = src => new Function(src.match(/function opusBroadcast\(sdp\) ?\{[\s\S]*?\n\}\n|function opusBroadcast\(sdp\)\{.*\}\n/)[0] + ';return opusBroadcast')();
const SDP = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111 63\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=rtpmap:63 red/48000/2\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=rtpmap:96 H264/90000\r\n';

test('Opus de transmissão: 128 kb/s, estéreo e correção de perdas, igual no celular e na mesa (medido: 24 → 128 kb/s)', () => {
  const a = fn(cam), b = fn(desk), out = a(SDP);
  assert.equal(out, b(SDP), 'celular e mesa declaram o mesmo');
  const fmtp = /a=fmtp:111 (.*)/.exec(out)[1].split(';');
  for (const p of ['maxaveragebitrate=128000', 'stereo=1', 'sprop-stereo=1', 'useinbandfec=1', 'minptime=10']) assert(fmtp.includes(p), p);
  assert.match(out, /m=video 9 UDP\/TLS\/RTP\/SAVPF 96\r\na=rtpmap:96 H264\/90000/, 'vídeo intacto');
  assert.equal(a(a(SDP)), a(SDP), 'aplicar duas vezes não duplica');
  const noFmtp = a(SDP.replace('a=fmtp:111 minptime=10;useinbandfec=1\r\n', ''));
  assert.match(noFmtp, /a=rtpmap:111 opus\/48000\/2\r\na=fmtp:111 maxaveragebitrate=128000;stereo=1/, 'cria a linha quando não existe');
  assert.equal(a('v=0\r\nm=video 9 X 96\r\n'), 'v=0\r\nm=video 9 X 96\r\n', 'sem Opus, não mexe');
});

test('áudio de programa limpo: sem cancelamento de eco, supressão de ruído nem ganho automático (exceto "sem fones")', () => {
  const body = cam.match(/function audioConstraints\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(body, /noiseSuppression: false/); assert.match(body, /autoGainControl: false/); assert.match(body, /echoCancellation: noHeadphones/);
  assert(!/echoCancellation: true|noiseSuppression: true/.test(cam), 'nenhum getUserMedia com filtros ligados');
});

test('queda momentânea da rede: espera o WebRTC se recuperar antes de refazer a conexão', () => {
  assert.match(cam, /pc\.connectionState === 'failed' \? 1000 : 8000/);
  assert.match(cam, /now\.connectionState !== 'connected'\)\) cam\.ws\?\.close\(\)/, 'só refaz tudo se continuar sem caminho');
  assert.match(cam, /async function repath\(reason\)/, 'antes, refaz só o caminho da imagem (troca de rede sem cair)');
  assert.match(cam, /setTimeout\(\(\) => repath\('network'\), 800\)/, 'rede mudou: refaz o caminho na hora');
});

test('tela no ar limpa: some em 8 s sem toque, volta com qualquer toque, e nunca esconde alertas nem erros', () => {
  assert.match(cam, /function wakeHud\(\)[\s\S]*?8000/); assert.match(cam, /addEventListener\('pointerdown', wakeHud/);
  assert.match(cam, /setRun\(localTest \? 'test' : 'live'\); wakeHud\(\);/, 'começa a contar ao ativar a câmera');
  const css = read('../docs/cam.css');
  assert.match(css, /body\[data-clean="on"\] \.status:not\(\[data-kind="error"\]\):not\(\[data-kind="warn"\]\)/, 'alertas e erros continuam visíveis');
});

test('visor broadcast (0.50): imagem livre entre as barras, tally como moldura e comandos fora do quadro', () => {
  const css = read('../docs/cam.css').replace(/\r\n/g, '\n');
  assert.equal(css, read('../public/cam/cam.css').replace(/\r\n/g, '\n'), 'cópia publicada igual à da mesa');
  assert.match(css, /grid-template-areas: "lrail top rrail" "lrail view rrail" "lrail strip rrail";/, 'deitado: barra de status em cima, comandos nas laterais, medidores embaixo, imagem no meio');
  assert.match(css, /#view, #viewProc \{[^}]*grid-area: view;[^}]*object-fit: contain;/, 'imagem inteira na área própria (com dois toques)');
  // 0.59 (pedido do dono): por padrão a imagem PREENCHE o visor, sem faixas pretas; dois toques voltam à imagem inteira.
  assert.match(css, /body\[data-fill="cover"\]:not\(\[data-fill-block="true"\]\) #view, body\[data-fill="cover"\]:not\(\[data-fill-block="true"\]\) #viewProc \{ object-fit: cover; \}/, 'preencher a tela sem faixas pretas');
  assert.match(css, /^\.ident \{ flex: 0 0 auto;[^}]*margin-right: 6px;/m, 'ANDRÔMEDA CAM não encosta em LENTE');
  assert.match(css, /body\[data-tally="program"\] \.frame \{ box-shadow: inset 0 0 0 4px var\(--pgm\); \}/, 'tally só como borda sólida, sem véu vermelho por cima da imagem');
  // 0.52.1: a moldura do tally fica dentro da área segura e com cantos arredondados (os cantos curvos da tela cortavam a borda).
  assert.match(css, /\.frame \{ position: absolute; inset: max\(var\(--safe-t\), 3px\) max\(var\(--safe-r\), 3px\) max\(var\(--safe-b\), 3px\) max\(var\(--safe-l\), 3px\);\s*border-radius: 26px;/, 'tally inteiro à vista: dentro da área segura e com cantos arredondados (0.63: dentro do corpo, que tem a altura real da tela)');
  assert.match(css, /body\[data-clean="on"\] \.chip-btn \{ display: none; \}/, 'botão escondido não ocupa lugar');
  assert.match(css, /body:not\(\[data-info="on"\]\) #qualityActual/, 'números técnicos só quando o operador pede');
  const html = read('../docs/index.html');
  for (const id of ['tally', 'cameraName', 'params', 'elapsed']) assert.match(html.slice(html.indexOf('<header class="top">'), html.indexOf('</header>')), new RegExp('id="' + id + '"'), 'na barra de status: ' + id);
  const dock = html.slice(html.indexOf('<aside class="rail rail-r dock"'), html.indexOf('</aside>', html.indexOf('<aside class="rail rail-r dock"')));
  for (const id of ['mute', 'start', 'ptt', 'settings']) assert.match(dock, new RegExp('id="' + id + '"'), 'comando na lateral direita: ' + id);
});

test('imagem acompanha o celular: em pé sai 9:16 (1080×1920), deitado sai 16:9, e girar com a câmera ligada gira a imagem', () => {
  const text = cam.slice(cam.indexOf('function videoConstraints('), cam.indexOf('function showCapabilities('));
  const fields = { '#resolution': { value: '1920x1080' }, '#lens': { value: '' } };
  const make = upright => new Function('q', 'matchMedia', text + ';return videoConstraints;')(k => fields[k], () => ({ matches: upright }));
  const up = make(true)(), flat = make(false)();
  assert.deepEqual([up.width.ideal, up.height.ideal], [1080, 1920]); assert.equal(up.aspectRatio.ideal, 1080 / 1920);
  assert.deepEqual([flat.width.ideal, flat.height.ideal], [1920, 1080]); assert.equal(flat.aspectRatio.ideal, 1920 / 1080);
  fields['#resolution'].value = '3840x2160'; assert.deepEqual([make(true)().width.ideal, make(true)().height.ideal], [2160, 3840]);
  // 0.52.1: no iPhone/iPad o pedido vai no sentido do sensor (deitado) e o Safari gira a imagem; em pé pedir 1080×1920 fazia o
  // Safari abrir a câmera deitada até o celular ser girado e voltar.
  const makeUA = (upright, userAgent, extra = {}) => new Function('q', 'matchMedia', 'navigator', text + ';return [videoConstraints, isPortrait];')(k => fields[k], () => ({ matches: upright }), { userAgent, ...extra });
  fields['#resolution'].value = '1920x1080';
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
  { const [vc, portrait] = makeUA(true, iphone), c = vc(); assert.equal(portrait(), true, 'iPhone em pé continua reconhecido em pé'); assert.deepEqual([c.width.ideal, c.height.ideal], [1920, 1080], 'iPhone em pé: pede no sentido do sensor e o Safari gira'); assert.equal(c.aspectRatio.ideal, 1920 / 1080); }
  { const c = makeUA(true, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', { platform: 'MacIntel', maxTouchPoints: 5 })[0](); assert.deepEqual([c.width.ideal, c.height.ideal], [1920, 1080], 'iPad (se apresenta como Mac): também no sentido do sensor'); }
  { const c = makeUA(true, 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')[0](); assert.deepEqual([c.width.ideal, c.height.ideal], [1080, 1920], 'Android em pé continua pedindo em pé'); }
  assert.match(cam, /async function settledUpright\(track, upright\)[\s\S]*?safariRotates\(\) \? 1500 : 0/, 'no iPhone espera o Safari girar o quadro antes de mexer na câmera');
  assert.match(cam, /uprightQuery\?\.addEventListener\?\.\('change'/, 'girar o celular refaz a imagem na hora');
  assert.match(cam, /async function followOrientation\(opening = false\)[\s\S]*?applyConstraints[\s\S]*?reopenVideo/, 'primeiro sem fechar a câmera; se o aparelho não girar, reabre');
  // 0.45.3: confere também na ABERTURA (celular em pé com a 1ª captura deitada) e pelo tamanho real do quadro.
  assert.match(cam, /await followOrientation\(true\)/, 'abrir com o celular em pé já sai vertical');
  assert.match(cam, /screen\?\.orientation\?\.addEventListener\?\.\('change'/, 'orientação da tela também é ouvida');
});

test('microfone externo reconhecido sozinho: com fio/USB/receptor/Bluetooth vão para a mesa; o do celular é o áudio ambiente', () => {
  const start = cam.indexOf('const PHONE_MIC'), end = cam.indexOf('const micName');
  const micKind = new Function(cam.slice(start, end) + ';return micKind;')();
  const kind = (label, deviceId = 'x') => micKind({ label, deviceId });
  for (const l of ['USB Audio Device', 'USB-C Wireless Mic Receiver (2e8a:00c0)', 'Headset Microphone', 'Fone de ouvido com microfone', 'Wired headset', 'RODE Wireless GO II RX', 'DJI Mic 2', 'Hollyland Lark M1', 'BOYA BY-M1', 'Lightning Microphone']) assert.equal(kind(l), 'wired', l);
  for (const l of ['AirPods Pro', 'Bluetooth headset', 'Galaxy Buds2 Hands-Free']) assert.equal(kind(l), 'bluetooth', l);
  for (const l of ['iPhone Microphone', 'Microfone do iPhone', 'Built-in Microphone', 'Speakerphone', 'Bottom microphone', 'Back Microphone', '']) assert.equal(kind(l), 'phone', l);
  assert.equal(kind('USB Audio Device', 'default'), 'phone', 'a entrada "padrão" do sistema não conta como externa');
  assert.match(cam, /addEventListener\?\.\('devicechange'[\s\S]*?pickMic\(\)/, 'plugar ou tirar o microfone escolhe de novo, com a câmera no ar');
  assert.match(cam, /fresh\.addEventListener\('ended'[\s\S]*?pickMic\(\)/, 'microfone arrancado: volta ao do celular na hora');
  assert.match(cam, /send\(\{ type: 'mic', source:/, 'a mesa sabe qual microfone está no ar');
  const hub = read('../camera-hub.cjs'); assert.match(hub, /m\.type==='mic'\)send\(desk,\{type:'mic',slot,source:m\.source==='external'\?'external':'phone'/, 'o serviço repassa e limpa o aviso');
});
