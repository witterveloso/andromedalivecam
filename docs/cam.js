'use strict';
/*
 * Andromeda Cam — câmera de contribuição por convite (WebRTC).
 * O mesmo arquivo é publicado em docs/ (GitHub Pages) e em public/cam/ (gateway);
 * test/cam-sync.test.cjs falha se as duas cópias divergirem.
 */
const localTest = new URLSearchParams(location.search).get('teste') === '1';
const gateway = String(window.ANDROMEDA_GATEWAY || '').replace(/\/+$/, '');
const KEY = /^[a-f0-9]{48}$/;
const SHORT = /^[A-Za-z0-9_-]{32}$/; // 0.63: link curto = a mesma chave de 24 bytes em base64url
// Convite pela internet: #r=CHAVE (ponto de encontro + WebRTC direto). Convite por gateway ou rede local: #CHAVE.
// #r=CHAVE&p=wss://…/mqtt: ponto de encontro do servidor da Rede Andrômeda da empresa. Convite direto (#CHAVE, aberto no endereço
// público da própria mesa): conexão direta Andrômeda. Nenhum servidor de terceiros.
const parseHash = hash => {
  const [h, ...rest] = String(hash || '').replace(/^#/, '').split('&'), extra = new URLSearchParams(rest.join('&'));
  let point = null; try { const u = new URL(extra.get('p') || ''); if (u.protocol === 'wss:' && !u.username && !u.password) point = u.toString(); } catch { /* sem ponto próprio */ }
  if (h.startsWith('r=') && KEY.test(h.slice(2))) return { key: h.slice(2), relay: true, point };
  // 0.63: link curto (pedido do dono): #<chave em base64url, 32 letras>, sem "r=" e sem "&p=". Vale só na página do servidor da
  // empresa (HTTPS próprio): o ponto de encontro é o desse mesmo servidor. A chave continua inteira (cifra de ponta a ponta).
  if (SHORT.test(h) && globalThis.location?.protocol === 'https:' && !/github\.io$/.test(location.hostname)) {
    try { const b = atob(h.replace(/-/g, '+').replace(/_/g, '/')); const key = Array.from(b, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
      if (KEY.test(key)) return { key, relay: true, point: 'wss://' + location.host + '/mqtt' }; } catch { /* não é um link curto */ }
  }
  return KEY.test(h) ? { key: h, relay: false } : null;
};
const firstInvite = parseHash(location.hash);
const relayBrokers = Array.isArray(window.ANDROMEDA_RELAY) && window.ANDROMEDA_RELAY.length ? window.ANDROMEDA_RELAY : window.AndromedaRelay?.DEFAULT_BROKERS || [];
const q = s => document.querySelector(s);
const root = q('body');
const cam = {
  stream: null, ws: null, pcs: new Map(), ice: [],
  key: firstInvite?.key || '', relay: !!firstInvite?.relay, point: firstInvite?.point || null, channel: null,
  running: false, muted: false, talking: false,
  lastTally: 0, shownTally: '', started: 0, generation: 0, retry: null,
  ac: null, meter: null, intercomTrack: null, wake: null, lastBytes: 0, lastStatsAt: 0,
};
const prefs = {
  get(name, fallback) { try { const v = localStorage.getItem('andromeda.cam.' + name); return v === null ? fallback : v; } catch { return fallback; } },
  set(name, value) { try { localStorage.setItem('andromeda.cam.' + name, value); } catch { /* armazenamento indisponível */ } },
};

/* ---------- tela cheia ---------- */

// iPhone: o Safari não deixa uma página ocupar a tela toda. Aberto pelo ícone na Tela de Início, o app ocupa a tela
// inteira, sem barras do navegador. Android e computador: tela cheia do próprio navegador.
const iOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || !!window.matchMedia?.('(display-mode: standalone), (display-mode: fullscreen)').matches;
const canFullscreen = () => !/iP(hone|od)/.test(navigator.userAgent) && !!(document.documentElement?.requestFullscreen || document.documentElement?.webkitRequestFullscreen);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function enterFullscreen() {
  const el = document.documentElement; if (!el) return;
  try { Promise.resolve(el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.()).catch(() => {}); } catch { /* negado */ }
}
function exitFullscreen() { try { Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen)?.call(document)).catch(() => {}); } catch { /* já saiu */ } }
// 0.48: o ponto de encontro da empresa (&p=) vai junto; sem ele, a câmera instalada no iPhone não usaria o servidor no 5G.
function inviteHash() { return cam.key ? '#' + (cam.relay ? 'r=' : '') + cam.key + (cam.point ? '&p=' + encodeURIComponent(cam.point) : '') : ''; }
function toggleFullscreen() {
  if (standalone()) { say('Já está em tela cheia: o app foi aberto pela Tela de Início.', 'ok'); return; }
  if (canFullscreen()) { if (isFullscreen()) exitFullscreen(); else enterFullscreen(); return; }
  if (iOS) { offerHomeScreen(); return; }
  say('Este navegador não oferece tela cheia. Use o Chrome ou o Safari atualizados.', 'warn');
}
// iPhone: o ícone na Tela de Início guarda o endereço da página. O convite volta para a barra para ir junto; sem o manifesto,
// o iPhone usa este endereço em vez do inicial.
function offerHomeScreen() {
  if (cam.key) history.replaceState(null, '', location.pathname + inviteHash());
  document.querySelector('link[rel="manifest"]')?.remove();
  try { q('#homeSheet').showModal(); } catch { /* já aberto */ }
  prefs.set('homeOffered', '1');
}
// 0.48: no iPhone, pelo Safari, a tela cheia só existe instalando na Tela de Início. Na primeira vez que o convite abre,
// o passo a passo aparece sozinho (uma vez por aparelho; depois fica no botão de tela cheia).
if (iOS && !standalone() && !localTest && !navigator.webdriver && cam.key && prefs.get('homeOffered', '') !== '1') setTimeout(() => { if (!cam.running) offerHomeScreen(); }, 600);
function paintFullscreen() {
  const b = q('#fullToggle'); if (!b) return;
  b.hidden = standalone();
  b.setAttribute('aria-pressed', String(isFullscreen()));
  b.setAttribute('aria-label', isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia');
}
document.addEventListener('fullscreenchange', paintFullscreen);
document.addEventListener('webkitfullscreenchange', paintFullscreen);

// 0.62.1: iPhone aberto pela Tela de Início: o iOS às vezes informa uma altura menor que a tela (sobra uma faixa preta
// embaixo, em pé e deitado). Em tela cheia o app ocupa a tela inteira, então a altura vem da própria tela do aparelho.
function fitScreen() {
  const root = document.documentElement; if (!root?.style) return;
  const w = globalThis.innerWidth || 0, h = globalThis.innerHeight || 0, sw = globalThis.screen?.width || 0, sh = globalThis.screen?.height || 0;
  const full = w > h ? Math.min(sw, sh) : Math.max(sw, sh);
  if (iOS && standalone() && full && h && h < full - 2 && full - h < 160) root.style.setProperty('--app-h', full + 'px');
  else root.style.removeProperty('--app-h');
}
fitScreen();
globalThis.addEventListener?.('resize', fitScreen);
globalThis.addEventListener?.('orientationchange', () => { fitScreen(); setTimeout(fitScreen, 250); setTimeout(fitScreen, 700); });

if (standalone() && !localTest) {
  if (firstInvite) prefs.set('invite', (firstInvite.relay ? 'r=' : '') + firstInvite.key + (firstInvite.point ? '&p=' + encodeURIComponent(firstInvite.point) : ''));
  else { const last = parseHash(prefs.get('invite', '')); if (last) { cam.key = last.key; cam.relay = last.relay; cam.point = last.point || null; } }
}
// A chave do convite sai da barra de endereço assim que é lida.
history.replaceState(null, '', location.pathname + (localTest ? '?teste=1' : ''));

/* ---------- estado visível ---------- */

// Com a câmera ativa, avisos informativos saem do visor depois de alguns segundos; alertas ficam.
let quiet = null;
function say(text, kind = 'info') {
  const el = q('#connection'); el.textContent = text; el.dataset.kind = kind; el.dataset.quiet = 'off';
  clearTimeout(quiet);
  if (kind !== 'error') quiet = setTimeout(() => { el.dataset.quiet = 'on'; }, kind === 'warn' ? 9000 : 6000);
}
function setRun(state) { root.dataset.run = state; }
function setStartLabel(text) { q('#startLabel').textContent = text; }

const TALLY = { program: 'NO AR', preview: 'PREVIEW', standby: 'EM ESPERA' };
function tally(state) {
  const el = q('#tally');
  if (localTest) { el.dataset.state = 'offline'; root.dataset.tally = 'offline'; el.textContent = 'TESTE LOCAL'; return; } // 0.63: curto, cabe inteiro na faixa de cima (teste local nunca vai ao ar)
  el.dataset.state = state; root.dataset.tally = state;
  el.textContent = TALLY[state] || (cam.running ? 'SEM RETORNO DA MESA' : 'DESCONECTADO');
  if (state === 'program' && cam.shownTally !== 'program') { try { navigator.vibrate?.([70, 40, 70]); } catch { /* sem vibração */ } }
  cam.shownTally = state;
}

function describeHero() {
  const set = (title, text) => { q('#heroTitle').textContent = title; q('#heroText').textContent = text; };
  q('#heroInvite').hidden = localTest || !!cam.key;
  q('#heroTest').hidden = localTest;
  if (localTest) set('Teste local da câmera', 'Câmera e microfone ligam apenas neste aparelho. Nenhum sinal é enviado à mesa.');
  else if (cam.key) set('Convite recebido', 'Conecte os fones, toque em ATIVAR CÂMERA e permita câmera e microfone.');
  else set('Abra o convite da mesa', 'Use o link privado enviado pelo diretor de TV ou cole o convite aqui.');
}

/* ---------- sinalização ---------- */

function send(message) { if (cam.ws?.readyState === 1) cam.ws.send(JSON.stringify(message)); }
function cleanPeers() {
  for (const p of cam.pcs.values()) p.pc.close();
  cam.pcs.clear(); cam.intercomTrack?.stop(); cam.intercomTrack = null; ptt(false);
  const link = q('#link'); link.hidden = true; link.textContent = '';
}

/* ---------- áudio: mudo e intercom ---------- */

function ptt(on) {
  cam.talking = on && cam.running;
  cam.stream?.getAudioTracks().forEach(t => { t.enabled = !cam.muted && !cam.talking; });
  if (cam.intercomTrack) cam.intercomTrack.enabled = cam.talking;
  q('#ptt').classList.toggle('active', cam.talking);
  root.dataset.talking = cam.talking ? 'on' : 'off';
  send({ type: 'talk', active: cam.talking });
}
q('#mute').onclick = () => {
  cam.muted = !cam.muted; ptt(false);
  q('#muteLabel').textContent = cam.muted ? 'MUDO' : 'MIC';
  q('#mute').setAttribute('aria-pressed', String(cam.muted));
  root.dataset.muted = cam.muted ? 'on' : 'off';
};
const talk = q('#ptt');
talk.onpointerdown = e => { e.preventDefault(); talk.setPointerCapture(e.pointerId); ptt(true); };
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) talk.addEventListener(name, () => ptt(false));
talk.onkeydown = e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); ptt(true); } };
talk.onkeyup = () => ptt(false);
window.addEventListener('blur', () => ptt(false));

/* ---------- retorno do DTV: sempre ligado ----------
 * Toda Andrômeda Cam recebe o DTV sem botão para liberar: o som do retorno começa sozinho quando o intercom conecta.
 * O navegador já deixa tocar porque a página está usando câmera e microfone (e o toque em ATIVAR conta como gesto).
 * Se mesmo assim o aparelho segurar o som, o primeiro toque em qualquer lugar da tela libera, sem aviso nem botão.
 * O único controle do intercom no celular é chamar o DTV (SEGURE P/ FALAR). Quando o DTV fala, aparece "DTV FALANDO". */
function playReturn() {
  const a = q('#returnAudio'); if (!a.srcObject || !a.play) return;
  a.muted = false; a.play().then(() => { cam.returnBlocked = false; }, () => { cam.returnBlocked = true; });
}
document.addEventListener('pointerdown', () => { if (cam.returnBlocked) playReturn(); if (cam.ac?.state === 'suspended') cam.ac.resume().catch(() => {}); }, true);
// Voz do DTV chegando: medida no próprio retorno (a mesa só abre o microfone do DTV enquanto ele fala).
const dtv = { lastVoice: 0, on: false };
function watchDtv(stream) {
  try { if (!cam.ac) return; cam.dtvMeter = cam.ac.createAnalyser(); cam.dtvMeter.fftSize = 1024; cam.ac.createMediaStreamSource(stream).connect(cam.dtvMeter); } catch { cam.dtvMeter = null; }
}
function showDtv(on) {
  if (dtv.on === on) return; dtv.on = on;
  root.dataset.dtv = on ? 'on' : 'off'; const el = q('#dtvTalking'); if (el) el.hidden = !on;
}
setInterval(() => {
  const m = cam.dtvMeter; if (!m || !cam.running) { showDtv(false); return; }
  const a = new Float32Array(m.fftSize); m.getFloatTimeDomainData(a);
  const rms = Math.sqrt(a.reduce((x, v) => x + v * v, 0) / a.length), now = Date.now();
  if (rms > 0.008) dtv.lastVoice = now; // acima de cerca de −42 dBFS: voz, não ruído de linha
  showDtv(now - dtv.lastVoice < 900);
}, 120);

/* ---------- lentes e dispositivos ---------- */

// Nomes que o sistema dá às câmeras: iPhone ("Câmera Ultra-angular Traseira", "Back Telephoto Camera"…),
// Android ("camera2 0, facing back"). As câmeras "Dupla"/"Tripla" do iPhone não são lentes: são combinações
// virtuais que trocam de lente sozinhas. Elas ficam fora dos botões; só aparecem as lentes físicas.
function lensInfo(label, index) {
  const l = String(label || '').toLowerCase();
  if (/triple|tripla|dual|dupla/.test(l)) return { name: 'Auto', kind: 'Virtual', rank: 7, virtual: true };
  if (/front|frontal|user|selfie|truedepth/.test(l)) return { name: 'Frontal', kind: /truedepth/.test(l) ? 'Frontal TrueDepth' : 'Frontal (selfie)', rank: 9 };
  if (/ultra/.test(l)) return { name: '0,5×', kind: 'Ultra-angular', rank: 1 };
  if (/tele/.test(l)) return { name: 'Tele', kind: 'Teleobjetiva', rank: 3 };
  if (/macro/.test(l)) return { name: 'Macro', kind: 'Macro', rank: 4 };
  if (/back|rear|traseira|environment|facing back|principal|main/.test(l)) return { name: '1×', kind: 'Grande-angular (principal)', rank: 2 };
  return { name: 'Câm ' + (index + 1), kind: 'Câmera', rank: 8 };
}
function lensName(label, index) { return lensInfo(label, index).name; }
function renderLenses() {
  const select = q('#lens'), box = q('#lensChips');
  // Ultra, principal, tele, automáticas e frontal por último; nomes repetidos ganham número.
  const options = [...select.options].map((o, i) => ({ o, i, info: lensInfo(o.text, i) })).filter(x => !x.info.virtual).sort((a, b) => a.info.rank - b.info.rank || a.i - b.i);
  const seen = {};
  box.replaceChildren(); box.hidden = options.length < 2;
  options.forEach(({ o: option, info }) => {
    seen[info.name] = (seen[info.name] || 0) + 1;
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'lens';
    chip.textContent = info.name + (seen[info.name] > 1 ? ' ' + seen[info.name] : '');
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', String(option.value === select.value));
    chip.setAttribute('title', info.kind + (option.text ? ' · ' + option.text : ''));
    chip.setAttribute('aria-label', info.name + ', ' + info.kind);
    chip.onclick = () => { if (select.value === option.value) return; select.value = option.value; select.onchange(); };
    box.append(chip);
  });
  if (cam.stream) { window.AndromedaOptics?.lensBar(box); window.AndromedaOptics?.notify(); }
}
// O navegador às vezes abre uma câmera virtual (Dupla/Tripla) ao pedir "traseira": troca uma vez pela 1× física.
let leftVirtual = false;
async function preferPhysicalLens() {
  if (leftVirtual || !cam.stream) return;
  const select = q('#lens'), current = [...select.options].find(o => o.value === select.value);
  if (!current || !lensInfo(current.text, 0).virtual) return;
  const main = [...select.options].find(o => lensInfo(o.text, 0).name === '1×') || [...select.options].find(o => !lensInfo(o.text, 0).virtual && lensInfo(o.text, 0).name !== 'Frontal');
  leftVirtual = true;
  if (main) { select.value = main.value; await reopenVideo(main.value); renderLenses(); }
}
async function enumerate() {
  const devices = await navigator.mediaDevices.enumerateDevices(), current = q('#lens').value;
  for (const [selector, kind] of [['#lens', 'videoinput'], ['#input', 'audioinput']]) {
    const select = q(selector), old = select.value;
    select.replaceChildren();
    if (kind === 'audioinput') select.add(new Option('Automático · microfone externo quando conectado', ''));
    devices.filter(d => d.kind === kind).forEach((d, i) => select.add(new Option(d.label || (kind === 'videoinput' ? 'Câmera ' : 'Microfone ') + (i + 1), d.deviceId)));
    if ([...select.options].some(o => o.value === old)) select.value = old;
  }
  const actual = cam.stream?.getVideoTracks()[0]?.getSettings().deviceId;
  if (actual) q('#lens').value = actual || current;
  renderLenses();
}
let micTimer = null;
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (!cam.stream) return;
  enumerate().catch(() => {});
  // Microfone plugado ou tirado: espera o sistema terminar de listar e escolhe de novo (externo, se houver).
  clearTimeout(micTimer); micTimer = setTimeout(() => pickMic().catch(() => {}), 700);
});

/* ---------- microfone externo: reconhecido sozinho ----------
 * Com fio (P2/fone com microfone), USB-C, Lightning, receptor de microfone sem fio (DJI, Rode, Hollyland, Boya…) ou Bluetooth:
 * ao conectar, o Andrômeda Cam passa a enviar esse microfone para a mesa; ao tirar, volta ao microfone do celular (áudio ambiente).
 * Prioridade: com fio/USB antes de Bluetooth (o Bluetooth do celular grava em qualidade de telefone).
 * Em Ajustes › Áudio dá para fixar um microfone; "Automático" volta a escolher sozinho. */
const PHONE_MIC = /built-?in|internal|interno|integrad|iphone|ipad|speakerphone|viva-voz|bottom|top mic|front|back|rear|traseir|frontal|handset|telephone|phone mic|do telefone|do celular/i;
const BT_MIC = /bluetooth|\bbt\b|airpods|buds|hands-?free|hfp/i;
const EXT_MIC = /usb|type-?c|lightning|headset|head set|\bfones?\b|earphone|wired|com fio|lapela|lavalier|\blav\b|rode|shure|boya|dji|saramonic|hollyland|sennheiser|comica|synco|maono|tascam|zoom h\d|interface|line ?in|jack|extern|wireless|sem fio|mic(rophone)? \d|receiver|receptor/i;
function micKind(d) {
  const label = d?.label || '';
  if (!label || ['default', 'communications'].includes(d.deviceId)) return 'phone';
  if (BT_MIC.test(label)) return 'bluetooth';
  if (EXT_MIC.test(label) && !(PHONE_MIC.test(label) && !/usb|headset|\bfones?\b/i.test(label))) return 'wired';
  return 'phone';
}
const micName = label => String(label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
function showMicSource() {
  const el = q('#micSource'); if (!el) return;
  const kind = cam.micKind || 'phone';
  el.hidden = !cam.running; el.dataset.kind = kind;
  el.textContent = kind === 'phone' ? 'MIC DO CELULAR' : 'MIC EXTERNO' + (cam.micLabel ? ' · ' + micName(cam.micLabel).slice(0, 28) : '');
}
async function pickMic(quiet = false) {
  if (!cam.stream || !navigator.mediaDevices?.enumerateDevices) return;
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const manual = q('#input').value;
  if (manual) { // microfone fixado em Ajustes: só confere se ainda existe
    const d = inputs.find(x => x.deviceId === manual);
    if (d) { cam.micKind = micKind(d); cam.micLabel = micName(d.label); showMicSource(); return; }
    q('#input').value = '';
  }
  const rank = d => ({ wired: 0, bluetooth: 1 })[micKind(d)] ?? 9;
  const ext = inputs.filter(d => rank(d) < 9).sort((a, b) => rank(a) - rank(b))[0];
  const want = ext?.deviceId || '', track = cam.stream.getAudioTracks()[0];
  const live = !!track && track.readyState !== 'ended';
  if (live && want === (cam.autoMic ?? '')) return;
  const before = cam.micKind || 'phone';
  cam.autoMic = want; cam.micKind = ext ? micKind(ext) : 'phone'; cam.micLabel = micName(ext?.label);
  await applyMic(true);
  showMicSource(); send({ type: 'mic', source: cam.micKind === 'phone' ? 'phone' : 'external', label: cam.micLabel });
  if (quiet) return;
  if (cam.micKind !== 'phone') say('Microfone externo conectado' + (cam.micLabel ? ': ' + cam.micLabel : '') + '. É ele que vai para a mesa.' + (cam.micKind === 'bluetooth' ? ' Bluetooth tem qualidade de telefone; para o programa, prefira microfone com fio ou receptor USB.' : ''), cam.micKind === 'bluetooth' ? 'warn' : 'ok');
  else if (before !== 'phone') say('Microfone externo desconectado. Voltou o microfone do celular (áudio ambiente).', 'warn');
}

// Áudio de programa como num equipamento de transmissão: sem cancelamento de eco, sem supressão de ruído e sem ganho
// automático (esses filtros "bombeiam" o som, abafam música e cortam o ambiente). Com fones, não há eco a cancelar.
// "Celular sem fones" liga o cancelamento de eco para o retorno do DTV não voltar pelo microfone.
function audioConstraints() {
  const noHeadphones = prefs.get('echo', '0') === '1', id = q('#input').value || cam.autoMic || '';
  return { deviceId: id ? { exact: id } : undefined, channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 },
    echoCancellation: noHeadphones, noiseSuppression: false, autoGainControl: false };
}
// A imagem acompanha o celular: em pé, sai em pé (9:16, ex. 1080×1920); deitado, sai deitada (16:9, ex. 1920×1080).
// iPhone e iPad (0.52.1): o pedido vai sempre no sentido do sensor (deitado, ex. 1920×1080) e o próprio Safari gira a imagem
// junto com o celular. Pedir em pé (1080×1920) fazia o Safari pegar o formato largo do sensor sem girar: com o celular em pé a
// câmera abria deitada e só ficava vertical depois de girar o celular e voltar (WebKit 323550).
function videoConstraints(deviceId = q('#lens').value) {
  const [long, short] = q('#resolution').value.split('x').map(Number);
  const upright = isPortrait() && !safariRotates();
  const width = upright ? short : long, height = upright ? long : short;
  return {
    width: { ideal: width }, height: { ideal: height }, aspectRatio: { ideal: width / height }, frameRate: { ideal: 30, max: 30 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
  };
}

// Celular em pé? Três sinais (algum navegador não informa um deles): orientação da tela, media query e proporção da janela.
function isPortrait() {
  const type = globalThis.screen?.orientation?.type || '';
  if (type) return type.startsWith('portrait');
  if (typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches) return true;
  return (globalThis.innerHeight || 0) > (globalThis.innerWidth || 0);
}
// Safari do iPhone/iPad (no iOS todo navegador usa o motor do Safari): gira sozinho a imagem da câmera conforme o celular.
function safariRotates() {
  const nav = (typeof navigator !== 'undefined' && navigator) || {}, ua = String(nav.userAgent || '');
  return /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
}

function showCapabilities() {
  const track = cam.stream.getVideoTracks()[0], st = track.getSettings();
  q('#qualityActual').textContent = st.width + '×' + st.height + ' · captura ' + (Number.isFinite(st.frameRate) ? st.frameRate.toFixed(1) : 'não informada') + ' fps · alvo 30';
  try { track.contentHint = 'motion'; } catch { /* navegador sem dica de conteúdo */ }
  window.AndromedaOptics?.attach(track);
  renderLenses(); layoutGrid();
}

// Fluidez acima de tudo: se a rede ou o processador apertarem, o envio reduz a nitidez e mantém os quadros por
// segundo (maintain-framerate), em vez de travar o movimento. Vale para 720p, 1080p e 4K.
async function bitrate() {
  const p = cam.pcs.get('media'); if (!p) return;
  const sender = p.pc.getSenders().find(s => s.track?.kind === 'video'); if (!sender) return;
  const params = sender.getParameters(); if (!params.encodings?.length) return;
  const e = params.encodings[0], fps = 30;
  e.maxBitrate = Math.max(1, Math.min(MAX_MBPS, Number(q('#bitrate').value) || 3)) * 1000000;
  e.maxFramerate = fps; e.priority = 'high'; e.networkPriority = 'high';
  // 0.45.7: alta definição acima de tudo (pedido do operador): a imagem chega na resolução pedida (1080p/4K); se a rede
  // apertar, o WebRTC segura a resolução e só então alivia os quadros.
  e.scaleResolutionDownBy = 1;
  params.degradationPreference = 'maintain-resolution';
  // 0.46.1 (5G, autorizado pelo dono): rede do celular apertada → imagem fluida em resolução menor, sem derrubar a conexão.
  if (pathGuard.mode === 'fluid') { params.degradationPreference = 'maintain-framerate'; e.maxBitrate = Math.min(e.maxBitrate, pathGuard.cap); }
  await sender.setParameters(params).catch(() => { delete e.priority; delete e.networkPriority; delete params.degradationPreference; return sender.setParameters(params); });
  const audio = p.pc.getSenders().find(s => s.track?.kind === 'audio'), ap = audio?.getParameters();
  if (ap?.encodings?.length) { ap.encodings[0].maxBitrate = 128000; ap.encodings[0].priority = 'high'; await audio.setParameters(ap).catch(() => {}); }
}
/* 0.46.1 — a câmera no 4G/5G SEGURA a conexão (autorizado pelo dono do produto: "AUTORIZo atualizar a conexão 5g").
 * A 0.45.7 mandava a imagem em alta definição a qualquer custo (resolução travada e nunca abaixo de 1,5 Mbit/s). No 5G com
 * sinal fraco a subida do celular é menor que isso: a fila da operadora enche, a imagem quase para e as mensagens de controle
 * (que mantêm a câmera ligada na mesa) deixam de chegar — a mesa desligava a câmera ("parou de responder").
 * Agora o celular vigia o caminho a cada 2 s: se a rede aperta (quadros caindo por falta de banda, atraso acima de 1 s ou a mesa
 * sem responder às mensagens de controle), passa para imagem FLUIDA (resolução menor, 30 q/s, taxa abaixo do que a rede aguenta).
 * Quando a rede folga por 20 s, volta para a alta definição pedida. No Wi-Fi nada muda: a rede sobra e fica em HD. */
const pathGuard = { mode: 'hd', bad: 0, good: 0, cap: 0, busy: false };
async function watchPath() {
  const p = cam.pcs.get('media'); if (pathGuard.busy || !p || p.pc.connectionState !== 'connected') { if (!p) Object.assign(pathGuard, { mode: 'hd', bad: 0, good: 0 }); return; }
  pathGuard.busy = true;
  try {
    let out = null, pair = null, src = null; (await p.pc.getStats()).forEach(r => { if (r.type === 'outbound-rtp' && r.kind === 'video') out = r; if (r.type === 'media-source' && r.kind === 'video') src = r; if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
    if (!out) return;
    const target = Math.max(1, Math.min(MAX_MBPS, Number(q('#bitrate').value) || 3)) * 1e6, avail = pair?.availableOutgoingBitrate || 0, rtt = pair?.currentRoundTripTime || 0;
    // Quadros que saíram de fato nos últimos 2 s, contra os que a câmera entregou (no escuro a câmera já entrega menos: não é a rede).
    const now = Date.now(), prev = pathGuard.last; pathGuard.last = { at: now, sent: out.framesSent || 0, pc: p.pc };
    if (!prev || prev.pc !== p.pc) return;
    const fps = ((out.framesSent || 0) - prev.sent) * 1000 / Math.max(1, now - prev.at), camFps = Math.min(30, src?.framesPerSecond || 30);
    const silent = cam.relay && cam.pongAt > 0 && now - cam.pongAt > 8000;
    // 0.63 tempo real (autorizado pelo dono): ida e volta acima de 0,4 s já é fila na rede (a imagem chega atrasada);
    // antes só reagia acima de 1 s. Com fila, passa para a imagem fluida e a fila esvazia.
    const tight = silent || rtt > 0.4 || fps < camFps * 0.7;
    if (tight) {
      pathGuard.good = 0; if (++pathGuard.bad < 2 && !silent) return;
      // Teto abaixo do que a rede está levando de fato; sem resposta da mesa, corta pela metade para o controle passar.
      const now = pathGuard.mode === 'fluid' ? pathGuard.cap : target, cap = Math.round(Math.max(300000, Math.min(target, silent ? now * 0.5 : (avail ? avail * 0.85 : now * 0.6))));
      if (pathGuard.mode === 'fluid' && cap >= pathGuard.cap * 0.95) return;
      const was = pathGuard.mode; Object.assign(pathGuard, { mode: 'fluid', cap }); await bitrate();
      if (was !== 'fluid') say('Rede do celular apertada: imagem fluida em resolução menor (' + (cap / 1e6).toFixed(1) + ' Mbps) para não cair. Volta para HD quando a rede melhorar.', 'warn');
    } else {
      pathGuard.bad = 0; if (pathGuard.mode !== 'fluid') return;
      // Folga de verdade: a rede comporta a taxa de HD com margem por 20 s seguidos.
      if (avail >= Math.min(target, 3000000) * 1.2) { if (++pathGuard.good >= 10) { Object.assign(pathGuard, { mode: 'hd', good: 0 }); await bitrate(); say('Rede do celular folgada: imagem de volta à alta definição.', 'ok'); } }
      else { pathGuard.good = 0; if (avail > pathGuard.cap * 1.3) { pathGuard.cap = Math.round(Math.min(target, avail * 0.85)); await bitrate(); } }
    }
  } catch { /* sem estatísticas agora */ } finally { pathGuard.busy = false; }
}
setInterval(() => { watchPath(); }, 2000)?.unref?.(); // no Node (testes) não segura o processo
const MAX_MBPS = 25;
// Codificador de hardware: os celulares codificam H.264 no chip (iPhone sempre, Android quase sempre).
// Em 1080p60 e 4K o codificador por software não acompanha e o vídeo engasga.
function preferHardwareCodec(pc) {
  const caps = window.RTCRtpSender?.getCapabilities?.('video'); if (!caps?.codecs?.length) return;
  const rank = c => /h264/i.test(c.mimeType) ? (/packetization-mode=1/.test(c.sdpFmtpLine || '') ? 0 : 1) : /vp8/i.test(c.mimeType) ? 2 : /vp9/i.test(c.mimeType) ? 3 : 4;
  const codecs = [...caps.codecs].sort((a, b) => rank(a) - rank(b));
  for (const t of pc.getTransceivers()) if (t.sender.track?.kind === 'video' && t.setCodecPreferences) { try { t.setCodecPreferences(codecs); } catch { /* o navegador escolhe */ } }
}
q('#bitrate').onchange = () => bitrate().catch(e => say(e.message, 'warn'));

// Reabre a câmera (troca de lente ou formato que o aparelho não muda ao vivo). A atual é liberada antes.
async function reopenVideo(deviceId) {
  const old = cam.stream.getVideoTracks()[0], previous = old.getSettings().deviceId;
  const open = async id => (await navigator.mediaDevices.getUserMedia({ video: videoConstraints(id), audio: false })).getVideoTracks()[0];
  old.stop();
  let track;
  try { track = await open(deviceId); }
  catch (e) {
    say('A câmera não abriu com este ajuste: ' + captureMessage(e), 'error');
    try { track = await open(previous); q('#lens').value = previous; } catch { /* a anterior também não abriu */ }
  }
  if (!track) return null;
  cam.stream.removeTrack(old); cam.stream.addTrack(track); q('#view').srcObject = cam.stream; q('#view').play().catch(() => {});
  showCapabilities();
  const sender = cam.pcs.get('media')?.pc.getSenders().find(s => s.track?.kind === 'video' || s.track === null);
  const out = window.AndromedaOptics?.output() || track;
  if (sender && sender.track !== out) await sender.replaceTrack(out).catch(e => say('Troca de câmera falhou: ' + e.message, 'error'));
  await bitrate().catch(() => {});
  return track;
}
q('#lens').onchange = async () => {
  if (!cam.stream) { renderLenses(); return; }
  await reopenVideo(q('#lens').value);
  renderLenses();
};

// Resolução e quadros/s valem na hora: primeiro sem fechar a câmera; se o aparelho não muda ao vivo, reabre.
async function applyFormat() {
  if (!cam.stream) return;
  const [width, height] = q('#resolution').value.split('x').map(Number), fps = 30, want = videoConstraints();
  const track = cam.stream.getVideoTracks()[0];
  const fits = () => { const st = track.getSettings(), long = Math.max(st.width || 0, st.height || 0), short = Math.min(st.width || 0, st.height || 0); return long >= width * 0.95 && short >= height * 0.95 && (st.frameRate || 0) >= fps * 0.95 && st.frameRate <= fps + 0.1; };
  let ok = await track.applyConstraints({ width: want.width, height: want.height, aspectRatio: want.aspectRatio, frameRate: { ideal: fps, max: fps } }).then(() => true, () => false);
  if (!ok || !fits()) ok = !!(await reopenVideo(q('#lens').value));
  else { showCapabilities(); await bitrate().catch(() => {}); }
  const now = cam.stream?.getVideoTracks()[0]?.getSettings() || {};
  const got = (now.width || 0) + '×' + (now.height || 0) + ' · ' + Math.round(now.frameRate || 0) + ' fps';
  const matches = Math.max(now.width || 0, now.height || 0) >= width * 0.95 && Math.min(now.width || 0, now.height || 0) >= height * 0.95 && (now.frameRate || 0) >= fps * 0.95 && now.frameRate <= fps + 0.1;
  say(matches ? 'Formato aplicado: ' + got + '.' : 'Este aparelho entregou ' + got + ' nesta lente (pedido: ' + q('#resolution').selectedOptions[0].text + ' · ' + fps + ' fps).', matches ? 'ok' : 'warn');
}
// Microfone novo: troca no envio e no intercom sem derrubar o vídeo.
async function applyMic(auto = false) {
  if (!cam.stream) return;
  if (!auto && !q('#input').value) { cam.autoMic = null; return pickMic(); } // voltou para "Automático": escolhe sozinho de novo
  const old = cam.stream.getAudioTracks()[0];
  let fresh;
  try { fresh = (await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints() })).getAudioTracks()[0]; }
  catch (e) {
    if (auto && cam.autoMic) { cam.autoMic = ''; cam.micKind = 'phone'; cam.micLabel = ''; return applyMic(true); } // externo não abriu: fica no do celular
    say('Microfone não abriu: ' + captureMessage(e), 'error'); return;
  }
  fresh.enabled = !cam.muted && !cam.talking;
  // Microfone desconectado no meio da live (a faixa termina): escolhe de novo na hora, sem esperar a lista do sistema.
  fresh.addEventListener('ended', () => { if (cam.stream?.getAudioTracks()[0] === fresh) { cam.autoMic = null; pickMic().catch(() => {}); } });
  if (old) { cam.stream.removeTrack(old); old.stop(); }
  cam.stream.addTrack(fresh);
  const media = cam.pcs.get('media')?.pc.getSenders().find(s => s.track?.kind === 'audio');
  if (media) await media.replaceTrack(fresh).catch(() => {});
  const ic = fresh.clone(); ic.enabled = cam.intercomTrack ? cam.intercomTrack.enabled : false;
  const intercom = cam.pcs.get('intercom')?.pc.getSenders().find(s => s.track?.kind === 'audio');
  if (intercom) await intercom.replaceTrack(ic).catch(() => {});
  cam.intercomTrack?.stop(); cam.intercomTrack = ic;
  if (cam.ac && cam.meter) cam.ac.createMediaStreamSource(new MediaStream([fresh])).connect(cam.meter);
  if (!auto) { const d = q('#input').selectedOptions[0]; cam.micKind = q('#input').value ? micKind({ label: d?.text, deviceId: q('#input').value }) : cam.micKind; showMicSource(); say('Microfone trocado: ' + (d?.text || 'automático') + '.', 'ok'); }
}
// A lista não tem mais 720p: um convite antigo que peça 1280×720 abre em 1080p.
function setResolution(w, h) { const v = w + 'x' + h, sel = q('#resolution'); sel.value = [...sel.options].some(o => o.value === v) ? v : '1920x1080'; }
// Girou o celular com a câmera ligada: a imagem gira junto (em pé ↔ deitada), sem desligar a câmera nem cair da mesa.
const uprightQuery = typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;
let orientTimer = null;
// 0.45.3: também na ABERTURA. Celular em pé ao ligar a câmera = imagem vertical já de saída, mesmo quando o navegador entrega
// a primeira captura deitada (acontece em vários Android). Confere a imagem de verdade (tamanho do quadro), não só o pedido.
const frameUpright = track => {
  const v = q('#view'), st = track.getSettings?.() || {};
  const w = v?.videoWidth || st.width || 0, h = v?.videoHeight || st.height || 0;
  return w && h ? h > w : null;
};
// No iPhone o Safari gira o quadro sozinho, alguns instantes depois do giro (ou da abertura): espera até 1,5 s antes de mexer na câmera.
async function settledUpright(track, upright) {
  const end = Date.now() + (safariRotates() ? 1500 : 0);
  let now = frameUpright(track);
  while (now !== null && now !== upright && Date.now() < end && track.readyState === 'live') { await new Promise(r => setTimeout(r, 150)); now = frameUpright(track); }
  return now;
}
async function followOrientation(opening = false) {
  const track = cam.stream?.getVideoTracks()[0]; if (!track || track.readyState !== 'live') return;
  const upright = isPortrait(), now = await settledUpright(track, upright);
  if (cam.stream?.getVideoTracks()[0] !== track) return; // a câmera foi trocada enquanto esperava
  cam.orientation = upright ? 'portrait' : 'landscape';
  if (now === null || now === upright) { if (opening && upright) say('Celular em pé: imagem vertical (9:16) reconhecida automaticamente.', 'info'); return; }
  const c = videoConstraints();
  const ok = await track.applyConstraints({ width: c.width, height: c.height, aspectRatio: c.aspectRatio, frameRate: c.frameRate }).then(() => true, () => false);
  await new Promise(r => setTimeout(r, 250));
  if (!ok || (await settledUpright(track, upright)) !== upright) { if (!(await reopenVideo(q('#lens').value))) return; }
  else { showCapabilities(); await bitrate().catch(() => {}); }
  await new Promise(r => setTimeout(r, 300));
  const got = cam.stream ? await settledUpright(cam.stream.getVideoTracks()[0], upright) : null;
  if (got !== null && got !== upright) { say('Esta câmera só entrega a imagem ' + (got ? 'em pé' : 'deitada') + ' neste aparelho.', 'warn'); return; }
  say(upright ? 'Celular em pé: imagem vertical (9:16).' : 'Celular deitado: imagem horizontal (16:9).', 'info');
}
const orientChanged = () => { clearTimeout(orientTimer); orientTimer = setTimeout(() => followOrientation().catch(() => {}), 400); };
uprightQuery?.addEventListener?.('change', orientChanged);
globalThis.screen?.orientation?.addEventListener?.('change', orientChanged);
q('#resolution').onchange = q('#fps').onchange = () => { if (cam.running) applyFormat().catch(e => say(e.message, 'warn')); };
q('#input').onchange = () => { if (cam.running) applyMic().catch(e => say(e.message, 'warn')); };

/* ---------- recado do DTV (0.45.3) ----------
 * A mesa manda um recado escrito (VOCÊ ESTÁ NO AR, PREPARA, ABRE O PLANO…): aparece grande no meio da tela, o celular vibra
 * e o operador responde com um toque. A resposta aparece na câmera dele no multiview da mesa. Voz continua no SEGURE P/ FALAR. */
const note = { id: '', timer: null };
function showNote(m) {
  const box = q('#dtvNote'); if (!box) return;
  note.id = String(m.id || ''); q('#dtvNoteText').textContent = String(m.text || '');
  q('#dtvNoteTime').textContent = '· ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  box.hidden = false; box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  try { navigator.vibrate?.([120, 80, 120]); } catch { /* sem vibração */ }
  clearTimeout(note.timer); note.timer = setTimeout(() => { box.hidden = true; }, 30000);
}
for (const b of (document.querySelectorAll?.('#dtvNote [data-reply]') || [])) b.onclick = () => {
  send({ type: 'reply', text: b.dataset.reply, id: note.id });
  q('#dtvNote').hidden = true; clearTimeout(note.timer);
  say('Resposta enviada ao DTV: ' + b.dataset.reply + '.', 'ok');
};

/* ---------- WebRTC ---------- */

// Áudio de programa com qualidade de transmissão: Opus a 128 kb/s, estéreo e com correção de perdas (o padrão do
// WebRTC é ~32 kb/s, pensado para voz). Quem recebe declara no SDP o que aceita; os dois lados declaram o mesmo.
function opusBroadcast(sdp) {
  const pt = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp)?.[1]; if (!pt) return sdp;
  const want = { maxaveragebitrate: '128000', stereo: '1', 'sprop-stereo': '1', useinbandfec: '1', cbr: '0' };
  const line = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
  const add = cur => { const have = Object.fromEntries(cur.split(';').filter(Boolean).map(kv => kv.split('='))); return Object.entries({ ...have, ...want }).map(([k, v]) => k + '=' + v).join(';'); };
  return line.test(sdp) ? sdp.replace(line, (_, cur) => 'a=fmtp:' + pt + ' ' + add(cur)) : sdp.replace(new RegExp('(a=rtpmap:' + pt + ' opus\\/48000\\/2[^\\r\\n]*\\r?\\n)', 'i'), '$1a=fmtp:' + pt + ' ' + add('') + '\r\n');
}
// 0.45.7: imagem já sai em alta definição. Sem isso o WebRTC começa em ~300 kb/s e passa os primeiros segundos (ou minutos,
// numa rede instável) em 180p–360p até "descobrir" a rede. A mesa responde e o celular lê do SDP da mesa o ponto de partida
// (início, mínimo e teto da taxa), como fazem as câmeras de transmissão.
function videoHD(sdp, maxMbps) {
  const max = Math.round(Math.max(1, maxMbps) * 1000), start = Math.min(max, 6000), min = Math.min(max, 300); // 0.46.1: piso de 300 kbit/s (5G fraco não sustenta 1,5)
  const want = { 'x-google-start-bitrate': String(start), 'x-google-min-bitrate': String(min), 'x-google-max-bitrate': String(max) };
  const pts = [...sdp.matchAll(/a=rtpmap:(\d+) (H264|VP8|VP9|AV1)\/90000/gi)].map(m => m[1]);
  for (const pt of pts) {
    const line = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
    const add = cur => { const have = Object.fromEntries(cur.split(';').filter(Boolean).map(kv => kv.split('='))); return Object.entries({ ...have, ...want }).map(([k, v]) => k + '=' + v).join(';'); };
    sdp = line.test(sdp) ? sdp.replace(line, (_, cur) => 'a=fmtp:' + pt + ' ' + add(cur)) : sdp.replace(new RegExp('(a=rtpmap:' + pt + ' [^\\r\\n]*\\r?\\n)'), '$1a=fmtp:' + pt + ' ' + add('') + '\r\n');
  }
  return sdp;
}
// Troca de rede sem cair (Wi-Fi ↔ 4G/5G): refaz só o caminho da imagem, na mesma conexão com a mesa (a mesa troca a conexão
// velha pela nova ao receber a oferta). Bem mais rápido que derrubar e reconectar tudo.
async function repath(reason) {
  if (!cam.running || cam.repathing || cam.ws?.readyState !== 1) return false;
  const media = cam.pcs.get('media')?.pc; if (media && media.connectionState === 'connected') return false;
  cam.repathing = true;
  try { cleanPeers(); await makePeer('media'); await makePeer('intercom'); say(reason === 'network' ? 'Rede mudou: imagem seguindo pelo sinal novo…' : 'Sinal oscilou: refazendo o caminho da imagem…', 'info'); return true; }
  catch { return false; }
  finally { cam.repathing = false; }
}
async function makePeer(lane) {
  const pc = new RTCPeerConnection({ iceServers: cam.ice }), p = { pc, queue: [] };
  cam.pcs.set(lane, p);
  pc.onicecandidate = e => { if (e.candidate) send({ type: 'signal', lane, signal: { candidate: e.candidate.toJSON() } }); };
  if (lane === 'media') {
    const video = cam.stream.getVideoTracks()[0], out = window.AndromedaOptics?.output() || video;
    for (const t of cam.stream.getTracks()) pc.addTrack(t === video ? out : t, cam.stream);
    preferHardwareCodec(pc);
  }
  else {
    cam.intercomTrack = cam.stream.getAudioTracks()[0].clone(); cam.intercomTrack.enabled = false;
    pc.addTrack(cam.intercomTrack, new MediaStream([cam.intercomTrack]));
    pc.ontrack = e => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      q('#returnAudio').srcObject = stream; playReturn(); watchDtv(stream);
    };
  }
  pc.onconnectionstatechange = () => {
    if (lane !== 'media') return;
    if (pc.connectionState === 'connected') {
      // 0.45.5: no 5G a ligação direta às vezes abre e cai em segundos. Só larga o ponto de encontro depois de 8 s estável.
      clearTimeout(cam.backToDirect);
      if (cloud.on) cam.backToDirect = setTimeout(() => { if (cam.pcs.get('media')?.pc === pc && pc.connectionState === 'connected') stopCloud('direct'); }, 8000); bitrate().catch(() => {}); say('Vídeo conectado à mesa. O tally indica o barramento PGM, não a confirmação do YouTube.', 'ok'); q('#ptt').disabled = false; }
    if (['failed', 'disconnected'].includes(pc.connectionState)) {
      tally('offline'); ptt(false);
      // Retransmissão alcançável de fora do Wi-Fi da mesa = algum turn: com endereço público (porta aberta no roteador ou servidor da Rede Andrômeda).
      const publicRelay = (cam.ice || []).some(s => [].concat(s.urls || []).some(u => /^turns?:/.test(u) && !/^turns?:(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?f[cd]|\[?fe80)/i.test(u)));
      clearTimeout(cam.backToDirect);
      if (pc.connectionState === 'failed' && cam.relay && cloudReady()) { startCloud('failed'); return; }
      // Tropeço da ligação direta (troca de antena no 5G): se não voltar em 2 s, a imagem segue pelo ponto de encontro sem apagar na mesa.
      if (pc.connectionState === 'disconnected' && cam.relay && cloudReady() && !cloud.on) setTimeout(() => { if (cam.running && cam.pcs.get('media')?.pc === pc && pc.connectionState !== 'connected') startCloud('drop'); }, 2000);
      if (cam.cloud) return; // imagem já seguindo pelo ponto de encontro
      if (pc.connectionState === 'failed') {
        send({ type: 'path', reach: publicRelay ? 'public' : 'local' });
        say(publicRelay ? 'A imagem não achou caminho até a mesa. Confira a internet do celular e peça para a mesa conferir o firewall do Windows (Permitir o Andrômeda Live). Tentando de novo…'
          : 'A imagem não chega à mesa por esta rede. No 4G/5G ou em outro Wi-Fi, a mesa precisa abrir a porta da Rede Andrômeda no roteador (avise o operador). No mesmo Wi-Fi da mesa funciona. Tentando de novo…', 'warn');
      } else say('Conexão interrompida. Reconectando…', 'warn');
      // "disconnected" é muitas vezes passageiro (troca de antena, Wi-Fi → 5G): o WebRTC se recupera sozinho em segundos.
      // Só refaz a conexão se continuar sem caminho; "failed" refaz logo.
      clearTimeout(cam.retry);
      // Primeiro refaz só o caminho da imagem (1,5 s); se ainda assim não voltar, reconecta tudo.
      if (pc.connectionState === 'disconnected') setTimeout(() => { if (cam.running && cam.pcs.get('media')?.pc === pc && pc.connectionState !== 'connected') repath('signal'); }, 1500);
      cam.retry = setTimeout(() => { const now = cam.pcs.get('media')?.pc; if (cam.running && (!now || now.connectionState !== 'connected')) cam.ws?.close(); }, pc.connectionState === 'failed' ? 1000 : 8000);
    }
  };
  // Ligação direta não abriu em 10 s (5G atrás do CGNAT, rede que bloqueia): a imagem segue pelo ponto de encontro, sem esperar.
  if (lane === 'media' && cam.relay) setTimeout(() => { if (cam.running && cam.pcs.get('media')?.pc === pc && pc.connectionState !== 'connected' && cloudReady()) startCloud('timeout'); }, 10000);
  const offer = await pc.createOffer(); if (lane === 'media') offer.sdp = opusBroadcast(offer.sdp);
  await pc.setLocalDescription(offer);
  send({ type: 'signal', lane, signal: { description: pc.localDescription.toJSON() } });
}

async function message(m) {
  if (m.type === 'ready') { q('#cameraName').textContent = m.name; cam.ice = m.iceServers; send({ type: 'mic', source: (cam.micKind || 'phone') === 'phone' ? 'phone' : 'external', label: cam.micLabel || '' }); return; }
  if (m.type === 'negotiate') { cleanPeers(); cam.ice = m.iceServers; await makePeer('media'); await makePeer('intercom'); return; }
  if (m.type === 'desk-offline') { cleanPeers(); tally('offline'); say('Mesa desconectada. Aguardando o operador abrir a mesa.', 'warn'); return; }
  if (m.type === 'tally') { cam.lastTally = Date.now(); tally(m.state); return; }
  if (m.type === 'control') { window.AndromedaOptics?.remote(m); return; }
  if (m.type === 'note') { showNote(m); return; }
  if (m.type === 'cloud-key') { cloud.forceKey = true; return; }
  if (m.type === 'cloud-ack') { if (m.bytes > (cloud.ackBytes || 0) || m.bytes < (cloud.ackBytes || 0) - 1e6) { cloud.ackBytes = m.bytes; cloud.ackAt = Date.now(); } return; }
  if (m.type === 'signal') {
    const p = cam.pcs.get(m.lane); if (!p) return;
    if (m.signal.description) {
      const desc = m.lane === 'media' && m.signal.description.type === 'answer' ? { type: 'answer', sdp: videoHD(m.signal.description.sdp, Math.min(MAX_MBPS, Number(q('#bitrate').value) || 5)) } : m.signal.description;
      await p.pc.setRemoteDescription(desc);
      for (const ice of p.queue) await p.pc.addIceCandidate(ice);
      p.queue = [];
      if (m.lane === 'media') await bitrate();
    } else if (m.signal.candidate) {
      if (p.pc.remoteDescription) await p.pc.addIceCandidate(m.signal.candidate); else p.queue.push(m.signal.candidate);
    }
  }
}

/* ---------- imagem pelo ponto de encontro (0.45.4) ----------
 * No Wi-Fi da mesa a imagem vai direto (WebRTC). No 5G a operadora põe o celular atrás de um endereço compartilhado (CGNAT) e o
 * roteador da mesa não deixa entrar: a ligação direta não abre. Então a imagem e o som seguem pelo MESMO ponto de encontro que já
 * leva o convite (o link do GitHub), cifrados com a chave do convite: o celular codifica (H.264 ou VP8 + Opus) e manda em pedaços
 * por um mensageiro; a mesa monta e mostra como qualquer câmera. A qualidade se ajusta à rede: quando a saída acumula, descarta
 * quadros e baixa a taxa; quando folga, sobe de novo. Se a ligação direta abrir depois, volta para ela sozinha. */
const cloud = { on: false, enc: null, aenc: null, timer: null, frame: 0, seq: 0, aseq: 0, bitrate: 3000000, forceKey: false, lastAdapt: 0, lastStep: 0, drops: 0, sent: 0, el: null, canvas: null, audio: null, rung: 0, w: 0, h: 0, calm: 0 };
const cloudReady = () => cam.relay && typeof VideoEncoder === 'function' && typeof VideoFrame === 'function' && !!cam.channel;
const CHUNK = 30000; // pedaço de cada mensagem (os mensageiros públicos aceitam pacotes pequenos)
/* 0.45.5: o caminho do 5G segue a resolução escolhida (1080p ou 4K), como o Wi-Fi. Escada de qualidade: cada degrau tem a taxa
 * mínima para ficar nítido; se a rede não sustenta, baixa a taxa e, no limite, desce um degrau (4K → 1080p → 720p) sem
 * cortar a imagem; quando a rede folga por 20 s, sobe de novo até o que foi pedido. */
const CLOUD_RUNGS = [
  { short: 2160, min: 6000000, start: 10000000, max: 20000000, levels: ['640033', '4D0033', '42E033'] },
  { short: 1080, min: 1200000, start: 4000000, max: 8000000, levels: ['640028', '4D0028', '42E028'] },
  { short: 720, min: 600000, start: 2000000, max: 4000000, levels: ['64001F', '4D001F', '42E01F', '42001F'] },
];
function cloudLadder() { const short = Number((q('#resolution').value || '1920x1080').split('x')[1]) || 1080; return CLOUD_RUNGS.filter(r => r.short <= short); }
const cloudTargetBps = () => Math.max(1, Math.min(MAX_MBPS, Number(q('#bitrate').value) || 5)) * 1000000;
async function cloudSend(kind, meta, data) {
  const ch = cam.channel; if (!ch || !cloud.on) return;
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data), parts = Math.max(1, Math.ceil(bytes.length / CHUNK)), id = kind === 'v' ? ++cloud.seq : ++cloud.aseq;
  for (let i = 0; i < parts; i++) await ch.sendMedia({ sid: cam.sid, k: kind, id, n: i, of: parts, ...meta }, bytes.subarray(i * CHUNK, (i + 1) * CHUNK));
  cloud.sent += bytes.length;
}
async function pickCodec(w, h, bitrate, rung) {
  const list = [...(rung?.levels || ['42E01F']).map(l => 'avc1.' + l), 'vp8'];
  for (const codec of list) {
    const config = { codec, width: w, height: h, bitrate, framerate: 30, latencyMode: 'realtime', bitrateMode: 'variable', ...(codec.startsWith('avc') ? { avc: { format: 'annexb' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch { /* próximo */ }
    try { const c = { ...config }; delete c.bitrateMode; if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* próximo */ }
  }
  return null;
}
// Tamanho do degrau mantendo a orientação e a proporção da câmera (em pé sai em pé).
function cloudSize(rung) {
  const el = cloud.el, vw = el?.videoWidth || 1920, vh = el?.videoHeight || 1080;
  const scale = Math.min(1, rung.short / Math.min(vw, vh));
  return [Math.round(vw * scale / 2) * 2, Math.round(vh * scale / 2) * 2];
}
// (Re)configura o codificador no degrau pedido. Tenta o degrau e, se o aparelho não codifica nele, desce.
async function cloudConfigure(rungIndex, bitrate) {
  const ladder = cloudLadder();
  for (let i = Math.min(rungIndex, ladder.length - 1); i < ladder.length; i++) {
    const rung = ladder[i], [w, h] = cloudSize(rung), bps = Math.round(Math.min(cloudTargetBps(), rung.max, Math.max(rung.min, bitrate ?? rung.start)));
    const config = await pickCodec(w, h, bps, rung);
    if (!config || !cloud.on) continue;
    try { cloud.enc.configure(config); } catch { continue; }
    cloud.config = config; cloud.rung = i; cloud.bitrate = bps; cloud.w = w; cloud.h = h; cloud.forceKey = true; cloud.lastStep = Date.now();
    cloud.canvas.width = w; cloud.canvas.height = h;
    return true;
  }
  return false;
}
async function startCloud(reason) {
  if (cloud.on || !cam.running) return;
  const track = window.AndromedaOptics?.output?.() || cam.stream?.getVideoTracks()[0]; if (!track) return;
  cloud.on = true; cam.cloud = true; cloud.frame = 0; cloud.sent = 0; cloud.drops = 0; cloud.calm = 0;
  const el = cloud.el = document.createElement('video'); el.muted = true; el.playsInline = true; el.srcObject = new MediaStream([track]);
  await el.play().catch(() => {});
  for (let i = 0; i < 40 && !el.videoWidth; i++) await new Promise(r => setTimeout(r, 50));
  const canvas = cloud.canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
  let description = null;
  cloud.enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) description = new Uint8Array(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      cloudSend('v', { key: chunk.type === 'key', ts: chunk.timestamp, codec: cloud.config.codec, w: cloud.w, h: cloud.h, ...(chunk.type === 'key' && description ? { d: btoa(String.fromCharCode(...description)) } : {}) }, data).catch(() => {});
    },
    error: e => say('Imagem pelo caminho alternativo: ' + e.message, 'warn'),
  });
  // Começa um degrau abaixo do pedido (4K pedido → começa em 1080p) e sobe quando a rede provar que aguenta.
  const ladder = cloudLadder();
  if (!(await cloudConfigure(Math.max(0, ladder.findIndex(r => r.short <= 1080))))) { try { cloud.enc.close(); } catch { /* fechado */ } cloud.on = false; cam.cloud = false; say('Este navegador não consegue mandar a imagem pelo caminho alternativo. Use o Chrome atualizado.', 'error'); return; }
  const t0 = performance.now();
  let busy = false;
  cloud.timer = setInterval(() => {
    if (!cloud.on || busy || cloud.enc?.state !== 'configured' || el.readyState < 2) return;
    // Celular girou: a câmera agora entrega na outra orientação. Refaz o codificador no mesmo degrau.
    if (el.videoWidth && (el.videoWidth > el.videoHeight) !== (cloud.w > cloud.h)) { busy = true; cloudConfigure(cloud.rung, cloud.bitrate).finally(() => { busy = false; }); return; }
    // Rede apertada: a saída acumula. Mede em SEGUNDOS de vídeo na fila (vale para 720p e para 4K).
    const backlog = cam.channel?.mediaBacklog?.() ?? 0, secs = backlog / (cloud.bitrate / 8);
    if (secs > 0.5 || cloud.enc.encodeQueueSize > 2) { cloud.drops++; cloud.calm = 0; cloud.forceKey = true; busy = true; adaptCloud(-1).finally(() => { busy = false; }); return; }
    if (secs < 0.08) { cloud.calm++; if (cloud.calm > 30) { busy = true; adaptCloud(+1).finally(() => { busy = false; }); } } else cloud.calm = 0;
    let frame;
    // 0.47: sempre pelo quadro 2D. No iPhone, VideoFrame(vídeo) sai na orientação do sensor (deitado) com o celular em pé, e a
    // imagem chegava espremida na mesa; o desenho 2D respeita a orientação da tela.
    ctx.drawImage(el, 0, 0, cloud.w, cloud.h); frame = new VideoFrame(canvas, { timestamp: Math.round((performance.now() - t0) * 1000) });
    const key = cloud.forceKey || cloud.frame % 60 === 0; cloud.forceKey = false; cloud.frame++;
    try { cloud.enc.encode(frame, { keyFrame: key }); } finally { frame.close(); }
  }, 1000 / 30);
  startCloudAudio();
  // 0.45.6: a mesa confirma o que recebe. Se em 6 s nada novo chegou lá, o mensageiro escolhido não alcança a mesa: troca.
  cloud.ackAt = Date.now(); cloud.ackBytes = 0;
  cloud.watch = setInterval(() => {
    if (!cloud.on || cloud.sent < 50000 || Date.now() - cloud.ackAt < 6000) return;
    const next = cam.channel?.rotateMedia?.(); cloud.ackAt = Date.now(); cloud.forceKey = true; cloud.rotations = (cloud.rotations || 0) + 1;
    say(next ? 'A mesa não estava recebendo a imagem por este caminho. Trocando de caminho do ponto de encontro…' : 'A mesa ainda não confirmou a imagem. Tentando de novo…', 'warn');
  }, 2000);
  send({ type: 'cloud', on: true, w: cloud.w, h: cloud.h, codec: cloud.config.codec });
  say('Imagem seguindo pelo ponto de encontro (a ligação direta não abriu nesta rede' + (reason === 'failed' ? '' : ', como no 5G') + '): ' + cloudLabel() + '. A qualidade sobe sozinha até a pedida se a rede aguentar.', 'ok');
}
const cloudLabel = () => (Math.min(cloud.w, cloud.h) >= 2160 ? '4K' : Math.min(cloud.w, cloud.h) + 'p') + ' · ' + (cloud.bitrate / 1e6).toFixed(1) + ' Mbps';
async function adaptCloud(dir) {
  const now = Date.now(); if (now - cloud.lastAdapt < (dir < 0 ? 1500 : 5000)) return; cloud.lastAdapt = now;
  const ladder = cloudLadder(), rung = ladder[cloud.rung] || ladder[ladder.length - 1], cap = Math.min(cloudTargetBps(), rung.max);
  if (dir < 0) {
    const next = Math.round(cloud.bitrate * 0.7);
    // Abaixo do mínimo nítido deste degrau: desce um degrau (menos pixels, imagem limpa) em vez de borrar.
    if (next < rung.min && cloud.rung < ladder.length - 1) { await cloudConfigure(cloud.rung + 1, ladder[cloud.rung + 1].start * 0.7); return; }
    cloud.bitrate = Math.max(300000, next);
  } else {
    if (cloud.bitrate >= cap * 0.95) {
      // Degrau no teto e a rede folgada por 20 s: sobe um degrau (ex.: 1080p → 4K).
      if (cloud.rung > 0 && now - cloud.lastStep > 20000) { const up = ladder[cloud.rung - 1]; if (cloudTargetBps() >= up.min) await cloudConfigure(cloud.rung - 1, up.min * 1.2); }
      return;
    }
    cloud.bitrate = Math.round(Math.min(cap, cloud.bitrate * 1.15));
  }
  if (cloud.enc?.state !== 'configured') return;
  try { cloud.enc.configure({ ...cloud.config, bitrate: cloud.bitrate }); cloud.config.bitrate = cloud.bitrate; } catch { /* mantém */ }
}
// Som: Opus (AudioEncoder) quando o navegador tem; senão PCM 16 kHz (mais pesado, mas sai em qualquer navegador moderno).
function startCloudAudio() {
  const tr = cam.stream?.getAudioTracks()[0]; if (!tr || !cam.ac) return;
  const ac = cam.ac, src = ac.createMediaStreamSource(new MediaStream([tr])), proc = ac.createScriptProcessor(2048, 1, 1), mute = ac.createGain(); mute.gain.value = 0;
  src.connect(proc); proc.connect(mute); mute.connect(ac.destination);
  const rate = ac.sampleRate; let aenc = null, ts = 0;
  if (typeof AudioEncoder === 'function' && typeof AudioData === 'function') {
    try {
      aenc = new AudioEncoder({ output: chunk => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); cloudSend('a', { codec: 'opus', ts: chunk.timestamp, rate: 48000 }, d).catch(() => {}); }, error: () => { aenc = null; } });
      aenc.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: 64000 });
    } catch { aenc = null; }
  }
  proc.onaudioprocess = e => {
    if (!cloud.on) return;
    const pcm = e.inputBuffer.getChannelData(0);
    if (cam.muted) pcm.fill(0);
    if (aenc?.state === 'configured') {
      const data = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: pcm.length, numberOfChannels: 1, timestamp: ts, data: new Float32Array(pcm) });
      ts += Math.round(pcm.length / rate * 1e6); try { aenc.encode(data); } finally { data.close(); }
    } else {
      const step = rate / 16000, n = Math.floor(pcm.length / step), out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, pcm[Math.floor(i * step)])) * 32767;
      cloudSend('a', { codec: 'pcm16', rate: 16000 }, new Uint8Array(out.buffer)).catch(() => {});
    }
  };
  cloud.audio = { src, proc, mute, aenc };
}
function stopCloud(reason) {
  if (!cloud.on) return;
  cloud.on = false; cam.cloud = false; clearInterval(cloud.timer); clearInterval(cloud.watch);
  try { cloud.enc?.close(); } catch { /* fechado */ } cloud.enc = null;
  const a = cloud.audio; if (a) { try { a.proc.onaudioprocess = null; a.src.disconnect(); a.proc.disconnect(); a.mute.disconnect(); a.aenc?.close(); } catch { /* fechado */ } cloud.audio = null; }
  clearTimeout(cam.backToDirect);
  if (cloud.el) { cloud.el.srcObject = null; cloud.el = null; }
  if (reason === 'direct') { send({ type: 'cloud', on: false }); say('Ligação direta aberta: a imagem voltou a ir direto para a mesa.', 'ok'); }
}

/* ---------- ponto de encontro pela internet ---------- */

function relayChannel() {
  if (!window.AndromedaRelay) throw Object.assign(Error('Página incompleta: recarregue o link do convite.'), { name: 'InviteError' });
  if (!cam.point && !relayBrokers.length) throw Object.assign(Error('Convite antigo. Peça um convite novo à mesa: agora a câmera fala direto com a mesa, sem servidores de terceiros.'), { name: 'InviteError' });
  if (!cam.channel || cam.channel.inviteKey !== cam.key) {
    cam.channel?.close();
    cam.channel = new AndromedaRelay.Channel({ inviteKey: cam.key, role: 'cam', brokers: cam.point ? [cam.point] : relayBrokers });
    cam.channel.inviteKey = cam.key;
  }
  return cam.channel;
}
// Pergunta à mesa, pelo ponto de encontro, o nome e o perfil deste convite.
async function relaySession() {
  const channel = relayChannel(), invite = message => Object.assign(Error(message), { name: 'InviteError' });
  if (!(await channel.whenConnected(12000))) throw invite('Sem internet ou ponto de encontro indisponível. Confira o Wi-Fi ou os dados móveis e tente de novo.');
  const sid = AndromedaRelay.randomHex(8);
  return new Promise((resolve, reject) => {
    let tries = 0;
    const off = channel.on(env => { if (env.sid !== sid || env.msg?.type !== 'session') return; clearInterval(timer); off(); if (env.msg.ok) resolve(env.msg); else reject(invite(env.msg.error || 'Convite recusado pela mesa.')); });
    const ask = () => { if (++tries > 6) { clearInterval(timer); off(); reject(invite('A mesa não respondeu. Confira se o Andrômeda Live está aberto no computador e conectado à internet.')); return; } channel.send({ sid, msg: { type: 'session' } }); };
    const timer = setInterval(ask, 2000); ask();
  });
}
// Mesma interface de um WebSocket (send, close, onopen, onmessage, onclose) sobre o ponto de encontro.
function relaySocket() {
  const channel = relayChannel(), sid = AndromedaRelay.randomHex(8); cam.sid = sid; cam.pongAt = 0;
  const sock = { readyState: 0, send(text) { if (sock.readyState === 1) channel.send({ sid, msg: JSON.parse(text) }); }, close(code = 1000) { if (sock.readyState > 1) return; sock.readyState = 3; channel.send({ sid, msg: { type: 'leave' } }); finish(code); } };
  let off = null, ping = null, quiet = null;
  const finish = code => { off?.(); clearInterval(ping); clearTimeout(quiet); sock.readyState = 3; sock.onclose?.({ code }); };
  const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { if (sock.readyState === 1) { sock.readyState = 3; channel.send({ sid, msg: { type: 'leave' } }); finish(1006); } }, 30000); }; // 0.45.5: rede móvel engasga alguns segundos; 9 s derrubava a câmera. 0.46.1: 30 s (como a mesa)
  off = channel.on(env => {
    if (env.sid !== sid || !env.msg) return; alive();
    if (env.msg.type === 'pong') { cam.pongAt = Date.now(); return; } // 0.46.1: a mesa confirma o controle (mede se ele está passando)
    if (env.msg.type === 'closed') { if (sock.readyState < 2) finish(env.msg.code || 1000); return; }
    sock.onmessage?.({ data: JSON.stringify(env.msg) });
  });
  channel.whenConnected(12000).then(ok => {
    if (sock.readyState !== 0) return;
    if (!ok) { finish(1006); return; }
    sock.readyState = 1; alive(); ping = setInterval(() => channel.send({ sid, msg: { type: 'ping' } }), 4000); sock.onopen?.();
  });
  return sock;
}

function signal() {
  if (!cam.running) return;
  const generation = ++cam.generation; cleanPeers();
  const ws = cam.relay ? relaySocket() : new WebSocket(gateway.replace(/^http/, 'ws') + '/signal'); cam.ws = ws;
  ws.onopen = () => send({ type: 'join', key: cam.key });
  let chain = Promise.resolve();
  ws.onmessage = e => { if (generation !== cam.generation) return; chain = chain.then(() => message(JSON.parse(e.data))).catch(err => say('Conexão: ' + err.message, 'error')); };
  ws.onerror = () => {};
  ws.onclose = e => {
    if (generation !== cam.generation) return;
    cleanPeers(); tally('offline'); q('#ptt').disabled = true;
    if ([4001, 4002, 4003].includes(e.code)) { stop(); say('Convite inválido, ocupado, revogado ou expirado. Peça outro à mesa.', 'error'); return; }
    // O mesmo link foi aberto em outro aparelho (ou nesta página de novo): esta conexão para, sem ficar disputando a câmera.
    if (e.code === 4007) { stop(); say('Esta câmera foi conectada de novo pelo mesmo link (outro aparelho ou outra aba). Para voltar aqui, toque em Ativar câmera.', 'warn'); return; }
    if (cam.relay && e.code === 1006 && !navigator.onLine) say('Sem internet. Reconectando quando o sinal voltar…', 'warn'); else
    say('Reconectando à mesa…', 'warn');
    if (cam.running) { clearTimeout(cam.retry); cam.retry = setTimeout(signal, 2500); }
  };
}

/* ---------- convite ---------- */

function readInvite(text) {
  text = String(text || '').trim();
  if (KEY.test(text)) return { key: text, relay: !gateway };
  let url; try { url = new URL(text); } catch { return { error: 'Convite inválido. Cole o link completo recebido da mesa.' }; }
  const parsed = parseHash(url.hash);
  if (!parsed) return { error: 'Convite inválido. Cole o link completo recebido da mesa.' };
  if (url.origin !== location.origin) { location.href = url.href; return { error: 'Abrindo o convite no endereço da mesa…' }; }
  return parsed;
}
function useInvite() {
  const result = readInvite(q('#invite').value);
  if (result.error) { say(result.error, 'error'); return false; }
  cam.key = result.key; cam.relay = result.relay; cam.point = result.point || null; q('#invite').value = '';
  return true;
}
q('#inviteApply').onclick = () => {
  if (!q('#invite').value) { say('Cole o link de convite gerado na mesa.', 'warn'); return; }
  if (!useInvite()) return;
  q('#setup').close(); describeHero(); setStartLabel('ATIVAR CÂMERA');
  say('Convite carregado. Conecte os fones e toque em ATIVAR CÂMERA.', 'ok');
};

/* ---------- iniciar e parar ---------- */

function captureMessage(e) { return captureError(e); }
function captureError(e) {
  if (e.name === 'InviteError') return e.message;
  if (e.name === 'NotAllowedError') return 'Permissão negada. Libere câmera e microfone nas permissões do site e toque de novo.';
  if (e.name === 'NotFoundError') return 'Nenhuma câmera ou microfone foi encontrado neste aparelho.';
  if (e.name === 'NotReadableError') return 'A câmera está em uso por outro aplicativo. Feche-o e tente de novo.';
  if (e.name === 'OverconstrainedError') return 'Este aparelho não oferece a lente ou a resolução escolhida. Mude nos ajustes.';
  return 'Não foi possível capturar câmera/microfone: ' + e.message;
}

async function start() {
  if (!localTest && q('#invite').value && !useInvite()) return;
  if (!localTest && !KEY.test(cam.key)) { q('#setup').showModal(); say('Cole um convite válido gerado na mesa.', 'warn'); return; }
  if (!localTest && !cam.relay && !gateway) { say('Este convite precisa do endereço da mesa. Abra o link recebido no celular.', 'warn'); return; }
  if (!isSecureContext) { say('Abra o link com https://. O celular não libera a câmera em endereço sem segurança.', 'error'); return; }
  q('#start').disabled = true; setRun('starting');
  if (prefs.get('fullscreen', '1') === '1' && canFullscreen()) enterFullscreen();
  try {
    if (!localTest && cam.relay) {
      const info = await relaySession();
      q('#cameraName').textContent = info.name;
      if (info.profile) { setResolution(info.profile.width, info.profile.height); q('#fps').value = '30'; q('#bitrate').value = info.profile.bitrate; }
    } else if (!localTest) {
      const invite = message => Object.assign(Error(message), { name: 'InviteError' });
      const response = await fetch(gateway + '/cam/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: cam.key }) })
        .catch(() => { throw invite('Sem resposta da mesa. Confira a internet e tente de novo.'); });
      const info = await response.json().catch(() => ({}));
      if (!response.ok) throw invite(info.error || 'Convite recusado pela mesa.');
      q('#cameraName').textContent = info.name;
      if (info.profile) { setResolution(info.profile.width, info.profile.height); q('#fps').value = '30'; q('#bitrate').value = info.profile.bitrate; }
    }
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(Error('Abra este link no Safari ou Chrome atualizado. O navegador interno do mensageiro pode não permitir a câmera.'), { name: 'InviteError' });
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints(),
      audio: audioConstraints(),
    });
    q('#view').srcObject = cam.stream; await q('#view').play();
    await enumerate(); showCapabilities(); await preferPhysicalLens();
    await followOrientation(true).catch(() => {});
    cam.ac = new AudioContext(); await cam.ac.resume();
    cam.meter = cam.ac.createAnalyser(); cam.ac.createMediaStreamSource(cam.stream).connect(cam.meter);
    // Microfone externo já conectado ao abrir: é ele que vai para a mesa (os nomes só aparecem depois da permissão).
    cam.autoMic = ''; cam.micKind = 'phone'; cam.micLabel = ''; await pickMic(true).catch(() => {}); if (cam.micKind !== 'phone') say('Microfone externo reconhecido: ' + cam.micLabel + '.', 'ok');
    cam.running = true; cam.started = Date.now(); cam.lastTally = 0; cam.lastBytes = 0; cam.lastStatsAt = 0;
    ptt(false); setStartLabel('PARAR'); setRun(localTest ? 'test' : 'live'); wakeHud(); showMicSource();
    if (localTest) { tally('offline'); say('Câmera e microfone reais ativos somente neste aparelho. Nenhum sinal enviado à mesa.', 'ok'); }
    else { tally('offline'); say('Câmera ativa. Conectando à mesa…', 'info'); signal(); }
    await keepAwake();
  } catch (e) { stop(); say(captureError(e), 'error'); }
  finally { q('#start').disabled = false; }
}

// Segundo plano: o sistema do celular suspende a câmera de qualquer página fora da tela (proteção de privacidade;
// não há como contornar no navegador). A conexão com a mesa continua; a mesa mostra "CÂMERA EM SEGUNDO PLANO" e,
// ao voltar, a câmera religa sozinha, sem reconectar nem pedir permissão de novo.
let backgroundSince = 0;
document.addEventListener('visibilitychange', () => {
  if (!cam.running) return;
  if (document.hidden) { backgroundSince = Date.now(); send({ type: 'presence', state: 'background' }); return; }
  send({ type: 'presence', state: 'foreground' });
  keepAwake();
  resumeCamera().catch(e => say('A câmera não voltou: ' + e.message, 'error'));
});
async function resumeCamera() {
  const video = cam.stream?.getVideoTracks()[0], audio = cam.stream?.getAudioTracks()[0];
  const away = backgroundSince ? Math.round((Date.now() - backgroundSince) / 1000) : 0; backgroundSince = 0;
  if (video && video.readyState === 'live' && !video.muted) { if (away > 2) say('De volta: câmera ativa.', 'ok'); q('#view').play().catch(() => {}); return; }
  say('Religando a câmera…', 'info');
  if (!video || video.readyState !== 'live' || video.muted) await reopenVideo(q('#lens').value);
  if (!audio || audio.readyState !== 'live') await applyMic();
  q('#view').play().catch(() => {});
  say('Câmera religada' + (away ? ' depois de ' + away + ' s em segundo plano' : '') + '.', 'ok');
}

// Tela no ar limpa: 8 s depois do último toque, saem o botão de escuta e o lembrete de girar, os avisos informativos
// somem e os instrumentos ficam discretos. Ficam a imagem, o tally, a barra de ajustes, o medidor e o timecode.
// Qualquer toque traz tudo de volta; alertas e erros nunca são escondidos.
let cleanTimer = null;
function wakeHud() {
  root.dataset.clean = 'off'; clearTimeout(cleanTimer);
  if (cam.running) cleanTimer = setTimeout(() => { if (cam.running && !root.dataset.drawer && !q('#setup').open) root.dataset.clean = 'on'; else wakeHud(); }, 8000);
}
document.addEventListener('pointerdown', wakeHud, { capture: true, passive: true });
document.addEventListener('keydown', wakeHud, { capture: true });

async function keepAwake() { try { cam.wake = await navigator.wakeLock?.request('screen'); } catch { /* o sistema pode negar */ } }

function stop() {
  clearTimeout(stopTimer); stopTimer = null; stopArmed = 0; q('#start').dataset.confirm = '';
  cam.running = false; cam.generation++; clearTimeout(cam.retry); clearTimeout(cleanTimer); root.dataset.clean = 'off';
  stopCloud('stop'); cam.ws?.close(); cleanPeers();
  window.AndromedaOptics?.reset();
  cam.stream?.getTracks().forEach(t => t.stop()); cam.stream = null; q('#view').srcObject = null;
  cam.ac?.close().catch(() => {}); cam.ac = null; cam.meter = null; cam.dtvMeter = null; showDtv(false); showMicSource();
  cam.wake?.release().catch(() => {}); cam.wake = null;
  if (document.fullscreenElement) document.exitFullscreen?.()?.catch(() => {});
  setStartLabel(localTest ? 'ATIVAR TESTE' : cam.key ? 'ATIVAR CÂMERA' : 'CONECTAR');
  setRun('idle'); q('#ptt').disabled = true; showMicLevel(0); q('#elapsed').textContent = '00:00:00';
  tally('offline'); q('#stats').textContent = localTest ? 'SEM TRANSMISSÃO' : '0 Mbps'; q('#sendRate').hidden = true;
  if (localTest) {
    q('#returnAudio').pause(); q('#returnAudio').srcObject = null;
    q('#hear').textContent = 'Ouvir microfone nos fones';
    say('Teste parado. Câmera e microfone desligados.', 'info');
  }
}

// PARAR pede confirmação: o primeiro toque só arma (3 s); o segundo toque para. Evita derrubar a câmera sem querer no ar.
let stopArmed = 0, stopTimer = null; // horário do 1º toque em PARAR (0 = não armado)
function disarmStop() { clearTimeout(stopTimer); stopTimer = null; stopArmed = 0; q('#start').dataset.confirm = ''; if (cam.running) setStartLabel('PARAR'); }
q('#start').onclick = () => {
  if (!cam.running) return start();
  if (!stopArmed || Date.now() - stopArmed > 3000) { stopArmed = Date.now(); q('#start').dataset.confirm = 'on'; setStartLabel('TOQUE DE NOVO'); say('Toque de novo em PARAR para desligar a câmera.', 'warn'); clearTimeout(stopTimer); stopTimer = setTimeout(disarmStop, 3000); return; }
  disarmStop(); stop();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ptt(false); tally('offline'); say('Mantenha o app visível e a tela ligada. O sistema pode suspender a câmera em segundo plano.', 'warn'); }
  else if (cam.running && !cam.wake) keepAwake();
});
window.addEventListener('pagehide', stop);
// A rede do celular voltou ou mudou (Wi-Fi ↔ 5G): reconecta o ponto de encontro já, sem esperar a conexão velha cair.
window.addEventListener('online', () => { if (cam.running) cam.channel?.reconnect?.(); });
navigator.connection?.addEventListener?.('change', () => { if (cam.running && navigator.onLine) { cam.channel?.reconnect?.(); setTimeout(() => repath('network'), 800); } });
window.addEventListener('offline', () => { tally('offline'); ptt(false); say('Sem rede. Aguardando reconexão.', 'warn'); cam.ws?.close(); });

/* ---------- telemetria ---------- */

// Barra em escala de dB (−60 a 0 dBFS); o <meter> guarda o valor RMS para leitores de tela.
// Medidor de transmissão: barra em dBFS (−60 a 0) com as cores no lugar (verde até −18, amarelo até −6, vermelho),
// marca de pico que segura 1,5 s e aviso CLIP quando o pico encosta em 0 dBFS.
const peakHold = { db: -60, at: 0, clipAt: 0 };
function showMicLevel(rms, peak = rms) {
  q('#micLevel').value = rms;
  const bar = q('#micBar'); if (!bar.style) return;
  const toPos = db => Math.max(0, Math.min(1, (db + 60) / 60));
  const db = 20 * Math.log10(rms || 1e-6), pdb = 20 * Math.log10(peak || 1e-6), now = Date.now();
  bar.style.clipPath = 'inset(0 ' + ((1 - toPos(db)) * 100).toFixed(1) + '% 0 0)';
  // Também em variáveis de CSS: o painel broadcast desenha o mesmo medidor na vertical (celular deitado).
  bar.parentElement?.style?.setProperty?.('--lvl', toPos(db).toFixed(3));
  bar.dataset.level = db > -6 ? 'poor' : db > -18 ? 'fair' : 'good';
  if (pdb >= peakHold.db || now - peakHold.at > 1500) { peakHold.db = pdb; peakHold.at = now; }
  if (pdb > -0.5) peakHold.clipAt = now;
  bar.parentElement?.style?.setProperty?.('--pk', toPos(peakHold.db).toFixed(3));
  const mark = q('#micPeak'); if (mark?.style) { mark.style.left = (toPos(peakHold.db) * 100).toFixed(1) + '%'; mark.hidden = peakHold.db <= -59; }
  const clip = q('#micClip'); if (clip) clip.dataset.on = now - peakHold.clipAt < 2000 ? 'on' : 'off';
}

setInterval(async () => {
  if (Date.now() - cam.lastTally > 3500) tally('offline');
  if (cam.running) {
    const sec = Math.floor((Date.now() - cam.started) / 1000);
    q('#elapsed').textContent = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':');
  }
  if (cam.meter) {
    const a = new Float32Array(cam.meter.fftSize); cam.meter.getFloatTimeDomainData(a);
    showMicLevel(Math.sqrt(a.reduce((x, v) => x + v * v, 0) / a.length), a.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  }
  const p = cam.pcs.get('media'); if (!p) return;
  try {
    // Imagem pelo ponto de encontro: mostra o que sai por ele (a ligação direta está parada).
    if (cam.cloud) { const now = Date.now(); if (cam.lastStatsAt) q('#stats').textContent = (Math.max(0, cloud.sent - cam.lastBytes) * 8 / (now - cam.lastStatsAt) / 1000).toFixed(2) + ' Mbps · ' + (Math.min(cloud.w, cloud.h) >= 2160 ? '4K' : Math.min(cloud.w, cloud.h) + 'p') + ' · PONTO DE ENCONTRO'; cam.lastBytes = cloud.sent; cam.lastStatsAt = now; return; }
    const reports = await p.pc.getStats(); let bytes = 0, rtt = null, lost = null, out = null;
    reports.forEach(r => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') { bytes += r.bytesSent || 0; if (!out || (r.frameWidth || 0) > (out.frameWidth || 0)) out = r; }
      if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
        if (typeof r.roundTripTime === 'number') rtt = r.roundTripTime;
        if (typeof r.fractionLost === 'number') lost = r.fractionLost;
      }
    });
    const now = Date.now();
    if (cam.lastStatsAt) q('#stats').textContent = (Math.max(0, bytes - cam.lastBytes) * 8 / (now - cam.lastStatsAt) / 1000).toFixed(2) + ' Mbps';
    cam.lastBytes = bytes; cam.lastStatsAt = now;
    // Envio real: tamanho e quadros/s que saem para a mesa, e o que está segurando (rede ou processador do celular).
    if (out?.frameWidth) {
      const el = q('#sendRate'), fps = Math.round(out.framesPerSecond || 0), why = ({ bandwidth: 'rede', cpu: 'processador' })[out.qualityLimitationReason];
      el.hidden = false; el.dataset.level = fps >= 28 && !why ? 'good' : fps >= 24 ? 'fair' : 'poor';
      el.textContent = 'ENVIO ' + out.frameWidth + '×' + out.frameHeight + ' · ' + fps + ' q/s' + (why ? ' · limite: ' + why : '');
    }
    if (rtt !== null) {
      const link = q('#link'), ms = Math.round(rtt * 1000), loss = lost || 0;
      const level = ms < 150 && loss < .02 ? 'good' : ms < 400 && loss < .08 ? 'fair' : 'poor';
      link.hidden = false; link.dataset.level = level;
      // 0.50: na faixa de baixo, só as barras de sinal e o atraso; a descrição fica no título (toque longo / leitor de tela).
      link.textContent = ms + ' ms'; link.title = ({ good: 'Enlace bom', fair: 'Enlace instável', poor: 'Enlace fraco' })[level] + ' · ' + ms + ' ms';
    }
  } catch { /* estatísticas indisponíveis neste navegador */ }
}, 1000);

if (navigator.getBattery) navigator.getBattery().then(b => {
  const update = () => { const el = q('#battery'); el.hidden = false; el.dataset.level = b.level < .2 && !b.charging ? 'poor' : ''; el.textContent = Math.round(b.level * 100) + '%' + (b.charging ? ' ⚡' : ''); el.title = 'Bateria ' + Math.round(b.level * 100) + '%' + (b.charging ? ' · carregando' : ''); };
  update(); b.addEventListener('levelchange', update); b.addEventListener('chargingchange', update);
}).catch(() => {});

const connection = navigator.connection;
function showNetwork() {
  const name = ({ wifi: 'Wi-Fi', cellular: 'Móvel', ethernet: 'Cabo' })[connection?.type];
  const el = q('#network'); el.hidden = !name; el.textContent = name || '';
}
if (connection) { showNetwork(); connection.addEventListener?.('change', showNetwork); }

/* ---------- grade de enquadramento ---------- */

// A grade acompanha a área real da imagem (object-fit: contain), não a tela inteira.
function layoutGrid() {
  const view = q('#view'), grid = q('#grid');
  if (!view.videoWidth || !grid.style) return;
  const scale = Math.min(view.clientWidth / view.videoWidth, view.clientHeight / view.videoHeight);
  const width = view.videoWidth * scale, height = view.videoHeight * scale;
  Object.assign(grid.style, { width: width + 'px', height: height + 'px', left: (view.clientWidth - width) / 2 + 'px', top: (view.clientHeight - height) / 2 + 'px' });
}
function setGrid(on) { root.dataset.grid = on ? 'on' : 'off'; q('#gridToggle').setAttribute('aria-pressed', String(on)); prefs.set('grid', on ? '1' : '0'); }
q('#gridToggle').onclick = () => setGrid(root.dataset.grid !== 'on');
setGrid(prefs.get('grid', '0') === '1');
window.addEventListener('resize', layoutGrid);
for (const name of ['loadedmetadata', 'resize']) q('#view').addEventListener(name, layoutGrid);

/* ---------- ajustes ---------- */

const sheet = q('#setup');
q('#settings').onclick = () => sheet.showModal();
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
q('#heroInvite').onclick = () => { sheet.showModal(); q('#invite').focus?.(); };
q('#heroTest').onclick = () => { location.href = location.pathname + '?teste=1'; };
q('#localTest').onclick = () => { location.href = location.pathname + (localTest ? '' : '?teste=1'); };
q('#echoPref').checked = prefs.get('echo', '0') === '1';
q('#echoPref').onchange = () => { prefs.set('echo', q('#echoPref').checked ? '1' : '0'); if (cam.stream) applyMic().catch(() => {}); };
q('#fullscreenPref').checked = prefs.get('fullscreen', '1') === '1';
q('#fullscreenPref').onchange = () => prefs.set('fullscreen', q('#fullscreenPref').checked ? '1' : '0');
// 0.50: as instruções da tela inicial (fones, permissões, posição) aparecem na primeira vez e podem ser dispensadas
// com "Não mostrar mais"; voltam pelos Ajustes → Aparelho.
function paintTips() { const on = prefs.get('tips', 'on') !== 'off'; root.dataset.tips = on ? 'on' : 'off'; q('#tipsPref').checked = on; }
q('#heroHide').onclick = () => { prefs.set('tips', 'off'); paintTips(); };
q('#tipsPref').onchange = () => { prefs.set('tips', q('#tipsPref').checked ? 'on' : 'off'); paintTips(); };
paintTips();
q('#fullToggle').onclick = toggleFullscreen;
// 0.48: visor limpo. Resolução, taxa e enlace ficam escondidos; um toque no relógio mostra ou esconde (fica lembrado).
{
  const t = q('#elapsed'), paint = on => { if (document.body?.dataset) document.body.dataset.info = on ? 'on' : 'off'; t?.setAttribute?.('aria-pressed', String(on)); if (t) t.title = on ? 'Esconder dados da conexão' : 'Mostrar dados da conexão'; };
  if (t?.setAttribute) { t.setAttribute('role', 'button'); t.tabIndex = 0; } t?.setAttribute?.('aria-label', 'Dados da conexão');
  const flip = () => { const on = document.body?.dataset?.info !== 'on'; prefs.set('info', on ? '1' : '0'); paint(on); };
  t?.addEventListener?.('click', flip); t?.addEventListener?.('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  paint(prefs.get('info', '0') === '1');
}
q('#fullHelp').onclick = () => { q('#setup').close(); toggleFullscreen(); };
paintFullscreen();

/* ---------- estado inicial ---------- */

setRun('idle'); tally('offline'); describeHero();
root.dataset.mode = localTest ? 'test' : 'desk';
if (localTest) {
  setStartLabel('ATIVAR TESTE');
  q('#cameraName').textContent = 'Teste neste celular'; q('#stats').textContent = 'SEM TRANSMISSÃO';
  q('#invite').disabled = true; q('#inviteApply').disabled = true; q('#bitrate').disabled = true; q('#ptt').disabled = true;
  q('#notice').textContent = 'Teste local: câmera, microfone e lentes funcionam. Tally e intercom dependem da mesa.';
  q('#localTest').textContent = 'Sair do teste local';
  q('#hear').hidden = false; q('#hear').textContent = 'Ouvir microfone nos fones';
  q('#hear').onclick = async () => {
    if (!cam.running) { say('Ative o teste primeiro.', 'warn'); return; }
    const a = q('#returnAudio');
    if (a.srcObject) { a.pause(); a.srcObject = null; q('#hear').textContent = 'Ouvir microfone nos fones'; return; }
    try {
      a.srcObject = new MediaStream(cam.stream.getAudioTracks()); await a.play();
      q('#hear').textContent = 'Desligar escuta do microfone';
      say('Escuta local ligada. Use fones para evitar microfonia.', 'ok');
    } catch (e) { a.srcObject = null; say('Escuta indisponível: ' + e.message, 'error'); }
  };
  say('Toque em ATIVAR TESTE e permita câmera e microfone. Não é necessário convite.', 'info');
} else if (cam.key && (cam.relay || gateway)) {
  setStartLabel('ATIVAR CÂMERA');
  say('Convite recebido. Toque em ATIVAR CÂMERA e permita câmera e microfone.', 'ok');
} else {
  setStartLabel('CONECTAR');
  say('Abra o link de convite enviado pela mesa.', 'info');
}
