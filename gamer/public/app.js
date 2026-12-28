// Andrômeda Gamer — a página: entrada, sala, squad, chat e controles.
import { criarAudio } from '/g/audio.js';
import { criarMalha, PERFIS } from '/g/malha.js';
import { criarReplay } from '/g/replay.js';
import { criarEstudio, suporta } from '/g/estudio.js';
import { lerTwitch } from '/g/twitch-chat.js';
import { PILOTOS, luzDe, rosto, criarVitrine } from '/g/pilotos.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k in e) e[k] = v; else e.setAttribute(k, v); e.append(...filhos.filter(f => f != null)); return e; };
const icone = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); s.append(u); s.setAttribute('aria-hidden', 'true'); return s; };
const guarda = { ler(k, p) { try { return JSON.parse(localStorage.getItem('gamer.' + k)) ?? p; } catch { return p; } }, por(k, v) { try { localStorage.setItem('gamer.' + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
const cor = nick => [...String(nick)].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 7);
function aviso(texto, ms = 5000) { const p = el('p', { textContent: texto }); $('avisos').append(p); setTimeout(() => p.remove(), ms); while ($('avisos').children.length > 3) $('avisos').firstChild.remove(); }
const rotulo = (b, t) => { b.querySelector('span').textContent = t; };

let aparelho = guarda.ler('aparelho'); if (!aparelho) { aparelho = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); guarda.por('aparelho', aparelho); }
const conf = { modo: 'voz', tecla: 'KeyV', sens: 60, volSons: 50, perfil: 'full', teto: 30, mic: '', cam: '', camQ: 'leve', espelho: true, camImg: {}, ...guarda.ler('conf', {}) };
const salvaConf = () => guarda.por('conf', conf);
let salaId = /^\/s\/([a-z0-9]{10})$/.exec(location.pathname)?.[1] || null;

const eu = { id: null, nick: guarda.ler('nick', ''), piloto: guarda.ler('piloto', Math.floor(Math.random() * PILOTOS.length)), dono: false, mudo: false, surdo: false, tela: null, cam: null, voz: false };
const pessoas = new Map(); // id → {id, nick, dono, tela, cam, mudo, surdo, voz, streams:Map, assistindo, volume, som, soltar:[]}
let ws = null, sessao = null, saindo = false, tentativas = 0, audio = null, malha = null, jogo = {}, foco = null, pendentes = [];
const replay = criarReplay(); let estudio = null, cenaAtual = 'jogo', conversa = [], pararTwitch = null, destinosVivos = new Map();
const envia = m => { const t = JSON.stringify(m); if (ws?.readyState === 1 && eu.id) ws.send(t); else if (m.t === 'sinal') pendentes.push(t); };
const nomeDe = id => id === eu.id ? eu.nick : pessoas.get(id)?.nick || 'Jogador';

/* ---------- entrada ---------- */
const vitrine = criarVitrine($('palcoPiloto'));
function listaPilotos(nome, aoEscolher) { return PILOTOS.map(p => { const r = el('input', { type: 'radio', name: nome, value: p.i, checked: p.i === eu.piloto, 'aria-label': p.nome }); r.onchange = () => aoEscolher(p.i); const l = el('label', { title: p.nome }, r, rosto(p.i)); l.style.setProperty('--luz', p.luz); return l; }); }
function escolhe(i) { eu.piloto = i; guarda.por('piloto', i); vitrine(i); $('nomePiloto').textContent = PILOTOS[i].nome; $('escolha').style.setProperty('--luz', luzDe(i)); }
if (!PILOTOS[eu.piloto]) eu.piloto = 0; $('listaPilotos').append(...listaPilotos('piloto', escolhe)); escolhe(eu.piloto);

async function prepararEntrada() {
  $('nick').value = eu.nick; const cfg = await fetch('/api/config').then(r => r.json()).catch(() => ({}));
  if (!cfg.lives) $('btVivo').hidden = true;
  const donos = guarda.ler('salas', {}), lista = Object.entries(donos).filter(([id]) => id !== salaId).slice(-6);
  if (lista.length) { $('recentes').hidden = false; $('recentes').querySelector('ul').append(...lista.reverse().map(([id, s]) => el('li', {}, el('a', { href: '/s/' + id, textContent: s.nome })))); }
  if (salaId) {
    $('campoSala').hidden = true; $('btEntrar').textContent = 'Entrar na sala'; const r = await fetch('/api/salas/' + salaId), s = await r.json();
    if (!r.ok) { $('titulo').textContent = 'Esta sala não existe'; $('sub').textContent = 'Confira o link do convite ou crie uma sala nova.'; $('btEntrar').textContent = 'Criar sala'; $('campoSala').hidden = false; $('campoCodigo').hidden = !cfg.codigo; salaId = null; history.replaceState(null, '', '/'); return; }
    $('titulo').textContent = s.nome; $('sub').textContent = s.trancada ? 'A sala está trancada. Só o dono entra agora.' : s.pessoas ? (s.pessoas === 1 ? '1 jogador na sala' : s.pessoas + ' jogadores na sala') + ', de até ' + s.max + '.' : 'A sala está vazia. Entre e espere a squad.';
  } else $('campoCodigo').hidden = !cfg.codigo;
}
$('formEntrar').onsubmit = async ev => {
  ev.preventDefault(); $('erroEntrar').textContent = ''; $('btEntrar').disabled = true;
  try {
    eu.nick = $('nick').value.trim(); if (!eu.nick) throw Error('Escreva o seu nome no jogo.'); guarda.por('nick', eu.nick);
    if (!salaId) {
      const nome = $('nomeSala').value.trim() || 'Squad de ' + eu.nick, r = await fetch('/api/salas', { method: 'POST', body: JSON.stringify({ nome, codigo: $('codigo').value }) }), s = await r.json(); if (!r.ok) throw Error(s.erro);
      guarda.por('salas', { ...guarda.ler('salas', {}), [s.id]: { nome, dono: s.dono } }); salaId = s.id; history.replaceState(null, '', '/s/' + s.id);
    }
    if (!audio) { audio = criarAudio({ aoFalar(on) { eu.voz = on; envia({ t: 'voz', on }); pintaFala(eu.id, on); } }); audio.volumeSons(conf.volSons / 100); audio.config(conf); }
    await audio.ctx.resume();
    try { conf.mic = await audio.abrirMic(conf.mic).catch(e => { if (conf.mic && e.name !== 'NotAllowedError') return audio.abrirMic(''); throw e; }); }
    catch { eu.mudo = true; aviso('Sem microfone: você ouve a squad, mas ninguém ouve você. Libere o microfone no cadeado do endereço.', 9000); }
    conectar();
  } catch (e) { $('erroEntrar').textContent = e.message; $('btEntrar').disabled = false; }
};

/* ---------- ligação com a sala ---------- */
function conectar() {
  const w = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
  w.onopen = () => w.send(JSON.stringify({ t: 'entrar', sala: salaId, nick: eu.nick, piloto: eu.piloto, dono: guarda.ler('salas', {})[salaId]?.dono, sessao, aparelho }));
  w.onmessage = e => { if (w === ws) recebe(JSON.parse(e.data)); };
  w.onclose = () => {
    if (w !== ws || saindo) return; if (!eu.id) { $('btEntrar').disabled = false; if (!$('erroEntrar').textContent) $('erroEntrar').textContent = 'Sem resposta do servidor. Tente de novo.'; return; }
    $('ligacao').textContent = 'Reconectando…'; setTimeout(conectar, Math.min(8000, 500 * 2 ** tentativas++)); // a voz e as telas continuam: não passam pelo servidor
  };
}
function encerra(texto) { saindo = true; ws?.close(); pararTudo(); alertaFinal(texto); }
function alertaFinal(texto) { $('sala').hidden = true; $('estudio').hidden = true; $('entrada').hidden = false; $('formEntrar').hidden = true; $('escolha').hidden = true; $('titulo').textContent = 'Você saiu da sala'; $('sub').textContent = texto; $('recentes').hidden = false; $('recentes').querySelector('h2').textContent = 'Para onde agora?'; $('recentes').querySelector('ul').replaceChildren(el('li', {}, el('a', { href: '/s/' + salaId, textContent: 'Voltar para a sala' })), el('li', {}, el('a', { href: '/', textContent: 'Criar outra sala' }))); }
function pararTudo() { $('dlgAjustes').close(); pararTela(); pararCam(); replay.desligar(); estudio?.fechar(); estudio = null; malha?.fechar(); malha = null; pararTwitch?.(); audio?.fechar(); audio = null; for (const p of pessoas.values()) p.som?.remove(); pessoas.clear(); clearInterval(medidor); }

const RECEBE = {
  'bem-vindo'(m) {
    const novoEu = eu.id !== m.id; tentativas = 0; $('ligacao').textContent = ''; eu.id = m.id; eu.dono = m.dono; sessao = m.sessao;
    if (novoEu) { malha?.fechar(); for (const p of [...pessoas.values()]) tiraPessoa(p.id); malha = criarMalha({ eu: m.id, ice: m.ice, voz: audio.voz, enviar: (para, dado) => envia({ t: 'sinal', para, dado }), aoStream: chegouStream, aoLigacao: mudouLigacao }); malha.setCam(eu.cam, camQ().mbps); malha.setTela(eu.tela, PERFIS[conf.perfil]); malha.setTeto(conf.teto); }
    const vivos = new Set(m.pessoas.map(p => p.id)); for (const id of [...pessoas.keys()]) if (!vivos.has(id)) tiraPessoa(id);
    m.pessoas.forEach(p => poePessoa(p, !m.voltou)); $('chat').replaceChildren(); conversa = []; m.chat.forEach(poeChat);
    $('entrada').hidden = true; $('sala').hidden = false; $('nomeDaSala').textContent = m.sala.nome; document.title = m.sala.nome + ' | Andrômeda Gamer'; $('btTranca').hidden = !eu.dono;
    if (!m.voltou) { const s = guarda.ler('salas', {}); guarda.por('salas', { ...s, [salaId]: { ...s[salaId], nome: m.sala.nome } }); }
    estado(); for (const t of pendentes.splice(0)) ws.send(t); redesenha();
  },
  pessoa(m) { poePessoa(m.pessoa); if (m.nova) audio.tocar('entrou'); redesenha(); },
  saiu(m) { tiraPessoa(m.id); audio.tocar('saiu'); redesenha(); },
  voz(m) { const p = pessoas.get(m.id); if (p) { p.voz = m.on; pintaFala(m.id, m.on); } },
  sinal(m) { if (pessoas.has(m.de)) malha.sinal(m.de, m.dado); },
  assistir(m) { malha.assistir(m.de, m.on); squad(); },
  chat: poeChat,
  reacao(m) { const s = el('span', { textContent: m.e }); s.style.left = 5 + Math.random() * 85 + '%'; $('chuva').append(s); s.onanimationend = () => s.remove(); },
  som(m) { audio.tocar(m.n); },
  jogo(m) { const antes = jogo.pronto; jogo = m; cartoes(); squad(); if (m.pronto?.fechado === 'todos' && antes && !antes.fechado) bora(); },
  recusado(m) { if (!eu.id) $('erroEntrar').textContent = m.texto; else if (m.motivo === 'sala') encerra('A sala foi fechada.'); else encerra(m.texto); },
  fora(m) { encerra(m.texto); },
};
const recebe = m => RECEBE[m.t]?.(m);
const estado = () => envia({ t: 'estado', mudo: eu.mudo, surdo: eu.surdo, tela: eu.tela?.id || null, cam: eu.cam?.id || null, voz: eu.voz });

/* ---------- pessoas e mídia ---------- */
function poePessoa(d, inicia = false) {
  let p = pessoas.get(d.id); if (!p) { p = { streams: new Map(), assistindo: false, volume: guarda.ler('volumes', {})[d.nick] ?? 1, soltar: new Map() }; pessoas.set(d.id, p); Object.assign(p, d); malha.par(d.id, inicia); return; }
  if (p.tela && p.tela !== d.tela) { largar(p, p.tela); p.assistindo = false; } if (p.cam && p.cam !== d.cam) largar(p, p.cam);
  Object.assign(p, d);
}
function largar(p, id) { p.streams.delete(id); p.soltar.get(id)?.(); p.soltar.delete(id); if (foco === id) foco = null; if (replay.de === id) desligaReplay(); }
function tiraPessoa(id) { const p = pessoas.get(id); if (!p) return; for (const s of [...p.streams.keys()]) largar(p, s); p.soltarVoz?.(); p.som?.remove(); malha?.tira(id); pessoas.delete(id); fechaMenu(); }
function chegouStream(id, s, faixa) {
  const p = pessoas.get(id); if (!p) return;
  if (s.id === p.tela || s.id === p.cam || faixa.kind === 'video') {
    p.streams.set(s.id, s); const liga = () => { p.soltar.get(s.id)?.(); if (s.getAudioTracks().length) p.soltar.set(s.id, audio.ligar(s, 'jogo')); }; liga(); faixa.onunmute = redesenha; redesenha(); return;
  }
  if (!p.som) { p.som = el('audio', { autoplay: true }); document.body.append(p.som); }
  p.som.srcObject = s; p.som.muted = eu.surdo; p.som.volume = p.volume; p.som.play().catch(() => {}); p.soltarVoz?.(); p.soltarVoz = audio.ligar(s, 'squad');
}
function mudouLigacao(id, st) { const p = pessoas.get(id); if (!p) return; p.ligacao = st; if (st === 'failed') aviso('Sem ligação direta com ' + p.nick + '. Tentando outro caminho.'); squad(); }
function assistir(p, on) { p.assistindo = on; envia({ t: 'assistir', para: p.id, on }); if (!on) largar(p, p.tela); else foco = p.tela; redesenha(); }

async function mostrarTela() {
  if (eu.tela) return pararTela();
  if (!navigator.mediaDevices?.getDisplayMedia) return aviso('Este aparelho não consegue mostrar a tela. Use o Chrome ou o Edge no computador.');
  const q = PERFIS[conf.perfil], tem = navigator.mediaDevices.getSupportedConstraints();
  try {
    // Som só do jogo quando possível, e nunca a voz da própria squad de volta (eco).
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: q.w }, height: { max: q.h }, frameRate: { ideal: q.fps, max: q.fps } }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(tem.restrictOwnAudio ? { restrictOwnAudio: true } : {}) }, systemAudio: 'include', windowAudio: 'window', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' });
    const v = s.getVideoTracks()[0]; v.contentHint = 'motion'; v.onended = () => { if (eu.tela === s) pararTela(); };
    eu.tela = s; eu.soltaJogo = audio.ligar(s, 'jogo'); malha.setTela(s, q); if (!s.getAudioTracks().length) aviso('Sua tela vai sem o som do jogo. Para mandar o som, marque a opção de áudio ao escolher a tela.', 7000);
    foco ||= s.id; estado(); redesenha();
  } catch (e) { if (e.name !== 'NotAllowedError') aviso('Não foi possível capturar a tela: ' + e.message); }
}
function pararTela() { if (!eu.tela) return; const s = eu.tela; eu.tela = null; eu.soltaJogo?.(); malha?.setTela(null); s.getTracks().forEach(t => t.stop()); if (replay.de === s.id) desligaReplay(); estado(); redesenha(); }
const CAMERAS = { leve: { w: 640, h: 360, mbps: 0.6 }, boa: { w: 1280, h: 720, mbps: 1.5 } };
const camQ = () => CAMERAS[conf.camQ] || CAMERAS.leve;
async function abrirCam() {
  const q = camQ(), pede = id => navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: 30 } } });
  const s = await pede(conf.cam).catch(e => { if (conf.cam && ['OverconstrainedError', 'NotFoundError'].includes(e.name)) return pede(''); throw e; }); // a câmera escolhida foi desligada: usa a que houver
  const t = s.getVideoTracks()[0]; for (const [k, v] of Object.entries(conf.camImg[t.getSettings().deviceId] || {})) await t.applyConstraints({ advanced: [{ [k]: v }] }).catch(() => {}); return s;
}
const erroCam = e => e.name === 'NotAllowedError' ? 'A câmera está bloqueada no navegador. Libere no cadeado do endereço.' : e.name === 'NotFoundError' ? 'Nenhuma câmera encontrada. Conecte uma e tente de novo.' : 'Não foi possível abrir a câmera. Veja se outro programa está usando.';
function mostraCam(s) { eu.cam = s; s.getVideoTracks()[0].onended = () => { if (eu.cam === s) { pararCam(); aviso('A câmera foi desconectada.'); pintaTeste(); } }; estado(); malha.setCam(s, camQ().mbps); redesenha(); }
let abrindoCam = false;
async function ligarCam() {
  if (eu.cam) return pararCam(); if (abrindoCam) return; abrindoCam = true;
  try { const s = await abrirCam(); if (eu.id && malha && !eu.cam) mostraCam(s); else s.getTracks().forEach(t => t.stop()); } catch (e) { aviso(erroCam(e)); } finally { abrindoCam = false; }
}
function pararCam() { if (!eu.cam) return; const s = eu.cam; eu.cam = null; malha?.setCam(null); s.getTracks().forEach(t => t.stop()); estado(); redesenha(); }

/* ---------- palco ---------- */
function blocos() {
  const l = []; if (eu.tela) l.push({ chave: eu.tela.id, dono: eu, eu: true, tela: true, stream: eu.tela }); if (eu.cam) l.push({ chave: eu.cam.id, dono: eu, eu: true, stream: eu.cam });
  for (const p of pessoas.values()) { if (p.tela) l.push({ chave: p.tela, dono: p, tela: true, stream: p.assistindo ? p.streams.get(p.tela) : null, convite: !p.assistindo }); if (p.cam) l.push({ chave: p.cam, dono: p, stream: p.streams.get(p.cam) }); }
  return l;
}
const nos = new Map();
function redesenha() {
  if (!eu.id) return; const l = blocos(), g = $('grade'); for (const [k, n] of nos) if (!l.some(b => b.chave === k)) { n.remove(); nos.delete(k); }
  if (foco && !l.some(b => b.chave === foco)) foco = null; $('vazio').hidden = l.some(b => b.tela) || l.length > 0; g.classList.toggle('foco', !!foco && l.length > 1); g.style.setProperty('--col', l.length < 2 ? 1 : l.length < 5 ? 2 : 3);
  for (const b of l) {
    let n = nos.get(b.chave); if (!n) { n = bloco(b); nos.set(b.chave, n); g.append(n); }
    n.classList.toggle('maior', foco === b.chave); n.classList.toggle('convite', !!b.convite); n.querySelector('.chama').hidden = !!b.stream && !b.convite;
    n.querySelector('.chama p').textContent = b.convite ? b.dono.nick + ' está mostrando a tela' : 'Conectando…'; n.querySelector('.chama button').hidden = !b.convite; n.querySelectorAll('.pe button').forEach(x => { x.hidden = !b.stream; });
    const v = n.querySelector('video'); if (v.srcObject !== (b.stream || null)) { v.srcObject = b.stream || null; if (b.stream) v.play().catch(() => {}); } v.hidden = !b.stream; v.muted = b.eu || eu.surdo; if (!b.eu) v.volume = b.dono.volumeJogo ?? 0.7;
  }
  squad(); controles(); cenaDaLive();
}
function bloco(b) {
  const v = el('video', { autoplay: true, playsInline: true, muted: b.eu }), n = el('div', { class: 'bloco' + (b.tela ? '' : ' cam') + (b.eu && !b.tela && conf.espelho ? ' espelho' : '') });
  n.dataset.de = b.dono.id; n.style.setProperty('--luz', luzDe(b.dono.piloto)); const botao = (i, t, f) => el('button', { type: 'button', title: t, 'aria-label': t, onclick: f }, icone(i));
  n.append(v, el('div', { class: 'chama' }, rosto(b.dono.piloto), el('p'), el('button', { class: 'cheio', textContent: 'Assistir', onclick: () => assistir(b.dono, true) })),
    el('div', { class: 'pe' }, el('span', { class: 'quem' }, (b.eu ? 'Você' : b.dono.nick) + (b.tela ? '' : ' na câmera'), el('span', { class: 'numeros' })), el('span', { class: 'espaco' }),
      botao('pip', 'Ver em janela flutuante, por cima do jogo', () => (document.pictureInPictureElement === v ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => aviso('Este navegador não abre a janela flutuante.'))),
      botao('cheia', 'Tela cheia', () => (document.fullscreenElement ? document.exitFullscreen() : n.requestFullscreen())), b.tela && !b.eu ? botao('x', 'Parar de assistir', () => assistir(b.dono, false)) : null));
  v.onclick = () => { foco = foco === b.chave ? null : b.chave; redesenha(); }; v.ondblclick = () => n.requestFullscreen(); return n;
}
const medidor = setInterval(async () => {
  if (!malha) return;
  for (const p of pessoas.values()) { const s = p.assistindo ? p.streams.get(p.tela) : null, t = s?.getVideoTracks()[0]; if (!t) continue; const m = await malha.medir(p.id, t).catch(() => null), n = nos.get(p.tela)?.querySelector('.numeros'); if (m && n) n.textContent = `${m.h}p a ${m.fps} quadros, atraso ${m.atraso} ms`; }
  if (eu.tela) { const n = nos.get(eu.tela.id)?.querySelector('.numeros'), q = malha.publico(), mb = await malha.enviando().catch(() => 0); if (n) n.textContent = q ? `${q === 1 ? '1 pessoa assistindo' : q + ' pessoas assistindo'}, enviando ${mb.toFixed(1)} Mbit/s` : 'ninguém assistindo ainda'; }
}, 2000);

/* ---------- squad ---------- */
function squad() {
  if (!eu.id) return; const q = jogo.pronto && !jogo.pronto.fechado ? jogo.pronto : null;
  const linha = p => {
    const souEu = p === eu, det = p.fora ? 'voltando' : p.ligacao === 'failed' ? 'sem ligação' : q ? (q.sim.includes(p.id) ? 'pronto' : 'esperando') : p.surdo ? 'sem ouvir' : p.mudo ? 'mudo' : p.tela ? 'na tela' : p.dono ? 'dono da sala' : '';
    const b = el('button', { class: 'pessoa' + (p.voz ? ' fala' : '') + (p.fora ? ' fora' : '') + (q?.sim.includes(p.id) ? ' ok' : ''), type: 'button', onclick: e => menu(p, e.currentTarget) }, rosto(p.piloto), el('span', { class: 'nome', textContent: souEu ? 'Você' : p.nick }), el('span', { class: 'detalhe', textContent: det || '\u00a0' }), el('span', { class: 'onda', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i'), el('i')));
    b.dataset.id = p.id; b.style.setProperty('--luz', luzDe(p.piloto)); return el('li', {}, b);
  };
  const vagas = Math.max(0, 8 - 1 - pessoas.size); // lobby: as vagas abertas também aparecem, e tocar nelas copia o convite
  $('squad').replaceChildren(linha(eu), ...[...pessoas.values()].map(linha), ...Array.from({ length: vagas }, (_, i) => el('li', {}, el('button', { class: 'vaga', type: 'button', title: 'Copiar convite', 'aria-label': 'Vaga aberta: copiar convite', tabIndex: i ? -1 : 0, onclick: () => $('btConvite').click() }, i ? '' : 'Convidar'))));
}
function bora() { // todos confirmaram: a squad inteira aparece no palco
  $('boraSquad').replaceChildren(...[eu, ...pessoas.values()].map((p, i) => { const r = rosto(p.piloto); r.style.setProperty('--i', i); return r; })); $('bora').hidden = true; void $('bora').offsetWidth; $('bora').hidden = false; audio?.tocar('vitoria'); clearTimeout(bora.t); bora.t = setTimeout(() => { $('bora').hidden = true; }, 2600);
}
function pintaFala(id, on) { for (const n of document.querySelectorAll(`.pessoa[data-id="${id}"]`)) n.classList.toggle('fala', on); for (const n of document.querySelectorAll(`.bloco.cam[data-de="${id}"]`)) n.classList.toggle('fala', on); cenaDaLive(); }
let menuAberto = null; const fechaMenu = () => { menuAberto?.remove(); menuAberto = null; };
function menu(p, alvo) {
  if (menuAberto) return fechaMenu(); const vol = (t, v, f) => el('label', {}, t, el('input', { type: 'range', min: 0, max: 100, value: v * 100, oninput: e => f(e.target.value / 100) }));
  menuAberto = p === eu ? el('div', { class: 'menu' }, el('h2', { textContent: 'Trocar de piloto' }), el('div', { class: 'lista-pilotos' }, ...listaPilotos('piloto-sala', i => { escolhe(i); envia({ t: 'piloto', i }); redesenha(); document.querySelector(`#listaPilotos [value="${i}"]`).checked = true; }))) : el('div', { class: 'menu' }, el('h2', { textContent: p.nick }), vol('Volume da voz', p.volume, v => { p.volume = v; if (p.som) p.som.volume = v; guarda.por('volumes', { ...guarda.ler('volumes', {}), [p.nick]: v }); }),
    p.tela && p.assistindo ? vol('Volume do jogo', p.volumeJogo ?? 0.7, v => { p.volumeJogo = v; redesenha(); }) : null, p.tela ? el('button', { textContent: p.assistindo ? 'Parar de assistir' : 'Assistir à tela', onclick: () => { assistir(p, !p.assistindo); fechaMenu(); } }) : null,
    eu.dono ? el('button', { textContent: 'Tirar da sala', onclick: () => { envia({ t: 'expulsar', para: p.id }); fechaMenu(); } }) : null);
  document.body.append(menuAberto); const r = alvo.getBoundingClientRect(); menuAberto.style.left = Math.max(8, Math.min(innerWidth - 258, r.left)) + 'px'; menuAberto.style.bottom = innerHeight - r.top + 6 + 'px'; menuAberto.querySelector('input:checked, input').focus();
}
document.addEventListener('pointerdown', e => { if (menuAberto && !menuAberto.contains(e.target) && !e.target.closest('.pessoa')) fechaMenu(); if (!$('mesaSons').hidden && !e.target.closest('#mesaSons, #btSons')) abreSons(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { fechaMenu(); abreSons(false); } });

/* ---------- chat e interações ---------- */
function poeChat(m) {
  const c = $('chat'), fim = c.scrollHeight - c.scrollTop - c.clientHeight < 60, li = m.nick ? el('li', { class: m.twitch ? 'twitch' : '' }, m.twitch ? null : rosto(m.piloto), el('b', { textContent: m.nick }), m.texto) : el('li', { class: 'sistema', textContent: m.texto }); if (m.nick) li.style.setProperty('--cor', m.twitch ? `hsl(${cor(m.nick)} 85% 74%)` : luzDe(m.piloto));
  c.append(li); while (c.children.length > 200) c.firstChild.remove(); if (fim) c.scrollTop = c.scrollHeight; if (m.nick) { conversa.push({ nick: m.nick, texto: m.texto }); if (conversa.length > 5) conversa.shift(); cenaDaLive(); }
}
$('formChat').onsubmit = e => { e.preventDefault(); const t = $('msg').value.trim(); if (t) envia({ t: 'chat', texto: t }); $('msg').value = ''; };
$('reacoes').append(...['🔥', '😂', '👏', '😱', '❤️', 'GG'].map(x => el('button', { type: 'button', textContent: x, 'aria-label': 'Reagir com ' + x, onclick: () => envia({ t: 'reacao', e: x }) })));
let meuVoto = {}, contagem = null;
function cartoes() {
  const l = [], { enquete: q, pronto: r, fila = [] } = jogo; clearInterval(contagem);
  if (r && !r.fechado) {
    const total = pessoas.size + 1, ja = r.sim.includes(eu.id), fim = Date.now() + r.falta, rel = el('span'), tic = () => { rel.textContent = Math.max(0, Math.ceil((fim - Date.now()) / 1000)) + ' s'; }; tic(); contagem = setInterval(tic, 500);
    l.push(el('div', { class: 'cartao' }, el('h3', { textContent: nomeDe(r.de) + ' perguntou: todo mundo pronto?' }), el('div', { class: 'linha2' }, `${r.sim.length} de ${total} prontos`, rel), ja ? null : el('button', { class: 'cheio', textContent: 'Estou pronto', onclick: () => envia({ t: 'pronto' }) })));
    if (!ja && cartoes.ultimo !== r.de + total) audio?.tocar('alerta'); cartoes.ultimo = r.de + total;
  } else cartoes.ultimo = null;
  if (q) {
    const soma = q.votos.reduce((a, b) => a + b, 0) || 1;
    l.push(el('div', { class: 'cartao' }, el('h3', { textContent: q.pergunta }), ...q.opcoes.map((o, i) => { const barra = el('i'); barra.style.width = q.votos[i] / soma * 100 + '%'; return el('button', { class: 'opcao', disabled: !q.aberta, 'aria-pressed': String(meuVoto.id === q.id && meuVoto.i === i), onclick: () => { meuVoto = { id: q.id, i }; envia({ t: 'voto', id: q.id, i }); } }, barra, el('span', { textContent: o }), el('span', { textContent: q.votos[i] })); }),
      q.de === eu.id || eu.dono ? el('button', { class: 'texto', textContent: q.aberta ? 'Encerrar votação' : 'Remover enquete', onclick: () => envia({ t: 'fim-enquete' }) }) : null));
  }
  if (fila.length) l.push(el('div', { class: 'cartao' }, el('h3', { textContent: 'Fila para jogar' }), el('div', { class: 'linha2', textContent: fila.map((id, i) => i + 1 + '. ' + nomeDe(id)).join('   ') }), el('button', { textContent: 'Chamar próximo', onclick: () => envia({ t: 'fila', proximo: true }) })));
  $('cartoes').replaceChildren(...l); $('btFila').textContent = fila.includes(eu.id) ? 'Sair da fila' : 'Entrar na fila'; $('btPronto').disabled = !!r && !r.fechado; $('btEnquete').disabled = !!q?.aberta;
  $('btTranca').setAttribute('aria-pressed', !!jogo.trancada); rotulo($('btTranca'), jogo.trancada ? 'Abrir sala' : 'Trancar sala'); const v = jogo.aoVivo; $('seloVivo').hidden = !v; if (v) $('seloVivo').textContent = (v.de === eu.id ? 'Você está' : v.nick + ' está') + ' ao vivo em ' + v.plataformas.join(', ');
}
$('btPronto').onclick = () => envia({ t: 'pronto', chamar: true }); $('btFila').onclick = () => envia({ t: 'fila' }); $('btEnquete').onclick = () => $('dlgEnquete').showModal(); $('btTranca').onclick = () => envia({ t: 'trancar', on: !jogo.trancada });
$('formEnquete').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); envia({ t: 'enquete', pergunta: f.get('p'), opcoes: f.getAll('o').filter(x => x.trim()) }); e.target.reset(); $('dlgEnquete').close(); };
document.querySelectorAll('[data-fecha]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
$('btTwitch').onclick = () => { if (pararTwitch) { pararTwitch(); pararTwitch = null; $('btTwitch').textContent = 'Trazer chat da Twitch'; } else $('dlgTwitch').showModal(); };
$('formTwitch').onsubmit = e => { e.preventDefault(); const canal = new FormData(e.target).get('canal').toLowerCase(); $('dlgTwitch').close(); $('btTwitch').textContent = 'Tirar chat da Twitch'; let ja = false; pararTwitch = lerTwitch(canal, { aoMensagem: m => poeChat({ ...m, twitch: true }), aoEstado: on => { if (on !== ja) poeChat({ texto: on ? 'Lendo o chat de ' + canal + ' na Twitch' : 'O chat da Twitch caiu. Reconectando.' }); ja = on; } }); };
$('btConvite').onclick = async () => { const link = location.origin + '/s/' + salaId; try { await navigator.clipboard.writeText(link); aviso('Convite copiado. Mande para a squad.'); } catch { prompt('Copie o convite:', link); } };

/* ---------- controles ---------- */
function controles() {
  const b = (id, on, t) => { $(id).setAttribute('aria-pressed', on); rotulo($(id), t); }; b('btMic', !eu.mudo, eu.mudo ? 'Mudo' : 'Microfone'); b('btSurdo', !eu.surdo, eu.surdo ? 'Sem ouvir' : 'Ouvindo'); b('btTela', !!eu.tela, eu.tela ? 'Parar tela' : 'Mostrar tela'); b('btCam', !!eu.cam, 'Câmera'); b('btReplay', replay.ligado(), replay.ligado() ? 'Desligar replay' : 'Ligar replay'); $('btSalvar').hidden = !replay.ligado();
}
$('btMic').onclick = async () => { if (eu.mudo && !audio.temMic()) try { conf.mic = await audio.abrirMic(''); } catch { return aviso('O microfone está bloqueado. Libere no cadeado do endereço.'); } eu.mudo = !eu.mudo; audio.config({ mudo: eu.mudo }); estado(); controles(); squad(); };
$('btSurdo').onclick = () => { eu.surdo = !eu.surdo; for (const p of pessoas.values()) if (p.som) p.som.muted = eu.surdo; estado(); redesenha(); };
$('btTela').onclick = $('btTelaVazio').onclick = mostrarTela; $('btCam').onclick = ligarCam; $('btSair').onclick = () => { envia({ t: 'tchau' }); encerra('Até a próxima partida.'); };
function abreSons(on) { $('mesaSons').hidden = !on; $('btSons').setAttribute('aria-expanded', on); } $('btSons').onclick = () => abreSons($('mesaSons').hidden);
$('mesaSons').append(...[['buzina', 'Buzina'], ['vitoria', 'Vitória'], ['derrota', 'Derrota'], ['tambor', 'Tambor'], ['moeda', 'Moeda'], ['alerta', 'Alerta']].map(([n, t]) => el('button', { type: 'button', textContent: t, onclick: () => envia({ t: 'som', n }) })));

function desligaReplay() { replay.desligar(); replay.de = null; controles(); }
$('btReplay').onclick = () => {
  if (replay.ligado()) return desligaReplay(); const l = blocos().filter(b => b.tela && b.stream), b = l.find(x => x.chave === foco) || l[0]; if (!b) return aviso('O replay grava uma tela. Mostre a sua ou assista à de alguém primeiro.');
  try { replay.ligar(b.stream.getVideoTracks()[0], audio.replay); replay.de = b.chave; controles(); aviso('Replay ligado na tela de ' + (b.eu ? 'você' : b.dono.nick) + '. Toque em Salvar jogada quando rolar o lance.'); } catch (e) { aviso(e.message); }
};
$('btSalvar').onclick = async () => { const c = await replay.salvar(); if (!c) return aviso('Ainda não há imagem gravada. Espere alguns segundos e salve de novo.'); const a = el('a', { href: URL.createObjectURL(c.blob), download: 'jogada-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + c.ext }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); aviso('Jogada salva: últimos ' + c.segundos + ' segundos.'); };

/* ---------- ajustes ---------- */
$('selPerfil').append(...Object.entries(PERFIS).map(([k, p]) => new Option(p.nome, k))); const nomeTecla = c => c.replace(/^Key|^Digit/, '');
$('btAjustes').onclick = async () => {
  const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); $('selMic').replaceChildren(...l.map((d, i) => new Option(d.label || 'Microfone ' + (i + 1), d.deviceId))); $('selMic').value = conf.mic;
  $('sens').value = conf.sens; $('volSons').value = conf.volSons; $('selPerfil').value = conf.perfil; $('selTeto').value = conf.teto; $('btTecla').textContent = nomeTecla(conf.tecla); document.querySelector(`[name=modo][value=${conf.modo}]`).checked = true; $('selCamQ').value = conf.camQ; $('camEspelho').checked = conf.espelho; await listaCams(); pintaTeste(); $('dlgAjustes').showModal();
};
// Câmera nos ajustes: o teste só abre quando a pessoa pede, fica neste aparelho e fecha junto com a janela.
let teste = null, vezCam = 0;
async function listaCams() {
  const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), atual = (eu.cam || teste)?.getVideoTracks()[0].getSettings().deviceId || conf.cam;
  $('selCam').replaceChildren(...(l.length ? l.map((d, i) => new Option(d.label || 'Câmera ' + (i + 1), d.deviceId)) : [new Option('Nenhuma câmera encontrada', '')])); $('selCam').disabled = !l.length; $('selCam').value = l.some(d => d.deviceId === atual) ? atual : l[0]?.deviceId || '';
}
const IMAGEM = { brightness: 'Brilho', contrast: 'Contraste', saturation: 'Cor' };
function pintaTeste() {
  const s = eu.cam || teste, v = $('camPrevia'), t = s?.getVideoTracks()[0]; if (v.srcObject !== s) { v.srcObject = s; if (s) v.play().catch(() => {}); } v.hidden = !s; v.classList.toggle('espelho', conf.espelho);
  $('camTexto').textContent = eu.cam ? 'Sua câmera está ligada: a squad está vendo esta imagem.' : teste ? 'Teste: só você está vendo.' : 'Veja como você aparece antes de mostrar para a squad.'; $('btTestaCam').hidden = !!eu.cam; $('btTestaCam').textContent = teste ? 'Parar teste' : 'Testar câmera';
  const pode = t?.getCapabilities?.() || {}, tem = t?.getSettings() || {}, l = Object.entries(IMAGEM).filter(([k]) => pode[k]?.max > pode[k]?.min);
  $('camImagem').hidden = !l.length; $('camImagem').replaceChildren(...l.map(([k, nome]) => { const i = el('input', { type: 'range', min: pode[k].min, max: pode[k].max, step: pode[k].step || 1, value: tem[k] }); i.oninput = () => { t.applyConstraints({ advanced: [{ [k]: +i.value }] }).catch(() => {}); conf.camImg[tem.deviceId] = { ...conf.camImg[tem.deviceId], [k]: +i.value }; salvaConf(); }; return el('label', {}, nome, i); }));
}
function fechaTeste() { vezCam++; teste?.getTracks().forEach(t => t.stop()); teste = null; }
let trocando = false, denovo = false;
async function trocaCam() { // reabre o que estiver aberto (câmera no ar ou teste) com a escolha nova; trocas rápidas em seguida viram uma só
  if (trocando) { denovo = true; return; } const noAr = !!eu.cam; if (!noAr && !teste) return; trocando = true; let s = null, erro = null;
  if (noAr) pararCam(); else fechaTeste(); // solta antes: muitas webcams não abrem duas vezes
  do { denovo = false; erro = null; s?.getTracks().forEach(t => t.stop()); s = await abrirCam().catch(e => { erro = e; return null; }); } while (denovo);
  trocando = false; if (erro) aviso(erroCam(erro)); else if (!eu.id || !malha || eu.cam || (!noAr && !$('dlgAjustes').open)) s.getTracks().forEach(t => t.stop()); else if (noAr) mostraCam(s); else teste = s;
  await listaCams(); pintaTeste();
}
$('btTestaCam').onclick = async () => {
  if (teste) { fechaTeste(); return pintaTeste(); } const vez = ++vezCam; $('btTestaCam').disabled = true;
  try { const s = await abrirCam(); if (vez !== vezCam || !$('dlgAjustes').open) s.getTracks().forEach(t => t.stop()); else { teste = s; await listaCams(); pintaTeste(); } } catch (e) { $('camTexto').textContent = erroCam(e); } finally { $('btTestaCam').disabled = false; }
};
$('dlgAjustes').addEventListener('close', () => { fechaTeste(); pintaTeste(); });
$('selCam').onchange = e => { conf.cam = e.target.value; salvaConf(); trocaCam(); }; $('selCamQ').onchange = e => { conf.camQ = e.target.value; salvaConf(); trocaCam(); };
$('camEspelho').onchange = e => { conf.espelho = e.target.checked; salvaConf(); $('camPrevia').classList.toggle('espelho', conf.espelho); for (const n of document.querySelectorAll(`.bloco.cam[data-de="${eu.id}"]`)) n.classList.toggle('espelho', conf.espelho); };
$('selMic').onchange = async e => { try { conf.mic = await audio.abrirMic(e.target.value); salvaConf(); } catch { aviso('Não foi possível abrir este microfone.'); } };
document.querySelectorAll('[name=modo]').forEach(r => { r.onchange = () => { conf.modo = r.value; audio.config({ modo: r.value }); salvaConf(); }; });
$('sens').oninput = e => { conf.sens = +e.target.value; audio.config({ sens: conf.sens }); salvaConf(); }; $('volSons').oninput = e => { conf.volSons = +e.target.value; audio.volumeSons(conf.volSons / 100); salvaConf(); };
$('selPerfil').onchange = async e => { conf.perfil = e.target.value; salvaConf(); if (eu.tela) aviso('A nova qualidade vale na próxima vez que você mostrar a tela.'); }; $('selTeto').onchange = e => { conf.teto = +e.target.value; malha.setTeto(conf.teto); salvaConf(); };
$('btTecla').onclick = () => { $('btTecla').textContent = 'Aperte uma tecla'; addEventListener('keydown', e => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') conf.tecla = e.code; $('btTecla').textContent = nomeTecla(conf.tecla); salvaConf(); }, { once: true, capture: true }); };
const digitando = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
const ATALHOS = { KeyM: 'btMic', KeyD: 'btSurdo', KeyT: 'btTela', KeyC: 'btCam', KeyS: 'btSons', KeyR: 'btReplay', KeyJ: 'btSalvar' };
addEventListener('keydown', e => { const b = $(ATALHOS[e.code]); if (!b || b.hidden || $('sala').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || digitando() || document.querySelector('dialog[open]') || (conf.modo === 'tecla' && e.code === conf.tecla)) return; e.preventDefault(); b.click(); b.classList.add('batida'); setTimeout(() => b.classList.remove('batida'), 160); });
addEventListener('keydown', e => { if (audio && conf.modo === 'tecla' && e.code === conf.tecla && !e.repeat && !digitando()) audio.config({ apertado: true }); }); addEventListener('keyup', e => { if (audio && e.code === conf.tecla) audio.config({ apertado: false }); }); addEventListener('blur', () => audio?.config({ apertado: false }));

/* ---------- live ---------- */
const PLATS = [['twitch', 'Twitch'], ['youtube', 'YouTube'], ['kick', 'Kick'], ['facebook', 'Facebook']], ESTADOS = { connecting: 'conectando', sending: 'no ar', retrying: 'tentando de novo', error: 'erro', off: 'encerrado', stopping: 'encerrando', standby: 'esperando' };
$('plataformas').append(...PLATS.map(([id, nome]) => { const chk = el('input', { type: 'checkbox', name: id }), campos = el('div', { hidden: true }, ...(id === 'kick' ? [el('label', {}, 'URL do servidor da Kick', el('input', { name: id + '-url', placeholder: 'rtmps://…' }))] : []), el('label', {}, 'Chave de transmissão', el('input', { name: id + '-chave', type: 'password', autocomplete: 'off' }))); chk.onchange = () => { campos.hidden = !chk.checked; }; return el('div', { class: 'plat' }, el('label', { class: 'linha' }, chk, nome), campos); }));
$('btVivo').onclick = () => { if (!suporta()) return aviso('Para transmitir, use o Chrome ou o Edge no computador.'); $('estudio').hidden = !$('estudio').hidden; if (!$('estudio').hidden && !estudio) { estudio = criarEstudio({ audio: audio.live, aoEstado: estadoVivo }); $('previa').srcObject = estudio.previa; cenaDaLive(); } };
$('btFechaEstudio').onclick = () => { $('estudio').hidden = true; if (estudio && !estudio.ativo()) { estudio.fechar(); estudio = null; $('previa').srcObject = null; } };
let cenaPedida = false;
function cenaDaLive() { if (!estudio || cenaPedida) return; cenaPedida = true; queueMicrotask(() => { cenaPedida = false; if (!estudio) return; const l = blocos().filter(b => b.stream?.getVideoTracks()[0]), i = b => ({ id: b.chave, nome: b.dono.nick, fala: !!b.dono.voz, luz: luzDe(b.dono.piloto) }); estudio.fontes(l.map(b => ({ id: b.chave, track: b.stream.getVideoTracks()[0] }))); estudio.cena({ layout: cenaAtual, telas: l.filter(b => b.tela).map(i), cams: l.filter(b => !b.tela).map(i), principal: eu.tela?.id || foco, pilotos: [eu, ...pessoas.values()].filter(p => !p.cam).map(p => ({ i: p.piloto, nome: p.nick, fala: !!p.voz, luz: luzDe(p.piloto) })), chat: conversa, mostrarChat: $('vivoChat').checked, sala: $('nomeDaSala').textContent }); }); }
document.querySelectorAll('[data-cena]').forEach(b => { b.onclick = () => { cenaAtual = b.dataset.cena; document.querySelectorAll('[data-cena]').forEach(x => x.setAttribute('aria-pressed', x === b)); cenaDaLive(); }; }); $('vivoChat').onchange = cenaDaLive;
$('vivoVozes').onchange = e => { try { e.target.checked ? audio.bus.squad.connect(audio.live0) : audio.bus.squad.disconnect(audio.live0); } catch { /* já estava assim */ } };
function estadoVivo(m) {
  if (m.t === 'cena') { $('vivoNumeros').textContent = m.fps + ' quadros por segundo'; return; } if (m.t === 'aviso') return aviso(m.texto, 7000);
  if (m.t === 'no-ar') { $('formVivo').hidden = true; $('btParar').hidden = false; rotulo($('btVivo'), 'Ver live'); }
  if (m.t === 'destino') { destinosVivos.set(m.id, m); $('destinos').replaceChildren(...[...destinosVivos.values()].map(d => el('li', { class: d.estado === 'sending' ? 'ok' : '', textContent: PLATS.find(p => p[0] === d.id)?.[1] + ': ' + (ESTADOS[d.estado] || d.estado) + (d.motivo ? ' (' + d.motivo + ')' : '') }))); }
  if (m.t === 'erro' || m.t === 'fim') { $('formVivo').hidden = false; $('btComecar').disabled = false; $('btParar').hidden = true; rotulo($('btVivo'), 'Ir ao vivo'); destinosVivos.clear(); $('destinos').replaceChildren(); aviso(m.t === 'erro' ? m.texto : 'Live terminada: ' + m.motivo, 7000); }
}
$('formVivo').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target), destinos = PLATS.filter(([id]) => f.get(id)).map(([id]) => ({ platform: id, server: f.get(id + '-url') || undefined, key: String(f.get(id + '-chave') || '').trim() })); if (!destinos.length) return aviso('Escolha pelo menos uma plataforma e cole a chave.'); $('btComecar').disabled = true; estudio.comecar({ sala: salaId, sessao, destinos, kbps: +$('vivoKbps').value }); };
$('btParar').onclick = () => estudio.parar();
addEventListener('beforeunload', e => { if (estudio?.ativo()) e.preventDefault(); }); addEventListener('pagehide', () => envia({ t: 'tchau' }));
prepararEntrada();
