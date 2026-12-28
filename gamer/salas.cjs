'use strict';
/*
 * Andrômeda Gamer — salas (squads): quem está dentro, sinalização WebRTC, chat e as interações do jogo.
 *
 * Voz, tela e câmera NÃO passam por aqui: vão direto de um jogador para o outro (WebRTC). O servidor só apresenta uns aos
 * outros e repassa texto. O link da sala é fixo (a sala fica guardada em disco); chat e interações vivem só na memória.
 */
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');

const MAX_PESSOAS = 8;          // malha direta: cada um envia a própria voz a todos; acima disso é preciso um servidor de mídia
const PILOTOS = 8, piloto = v => (Number.isInteger(v) && v >= 0 && v < PILOTOS ? v : 0); // personagens da página (public/pilotos.js)
const MAX_SALAS = 5000, VOLTA_MS = 15000, PRONTO_MS = 30000, SALA_DIAS = 90;
const SONS = ['buzina', 'vitoria', 'derrota', 'tambor', 'moeda', 'alerta'];
const REACOES = ['🔥', '😂', '👏', '😱', '❤️', 'GG'];
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const codigo = n => Array.from({ length: n }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');
const igual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Texto de gente: sem caracteres de controle nem os invisíveis que invertem ou escondem a escrita.
const limpo = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function createSalas({ arquivo = null, agora = Date.now, voltaMs = VOLTA_MS, prontoMs = PRONTO_MS, ice = () => [], aoSair = () => {} } = {}) {
  const salas = new Map();
  if (arquivo) try {
    for (const s of JSON.parse(fs.readFileSync(arquivo, 'utf8'))) if (/^[a-z0-9]{10}$/.test(s.id) && agora() - s.uso < SALA_DIAS * 864e5) salas.set(s.id, nova(s));
  } catch (e) { if (e.code !== 'ENOENT') console.error('Salas guardadas ilegíveis, começando sem elas:', e.message); }

  function nova({ id, nome, dono, uso }) {
    return { id, nome, dono, uso, trancada: false, pessoas: new Map(), chat: [], enquete: null, pronto: null, fila: [], aoVivo: null, barrados: new Set() };
  }
  let gravar = null;
  function guardar() {
    if (!arquivo || gravar) return;
    gravar = setTimeout(salvar, 500); gravar.unref?.();
  }
  function salvar() {
    clearTimeout(gravar); gravar = null; if (!arquivo) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      fs.writeFileSync(arquivo + '.tmp', JSON.stringify([...salas.values()].map(({ id, nome, dono, uso }) => ({ id, nome, dono, uso }))), { mode: 0o600 });
      fs.renameSync(arquivo + '.tmp', arquivo);
    } catch (e) { console.error('Não foi possível guardar as salas:', e.message); }
  }

  function criar(nome) {
    if (salas.size >= MAX_SALAS) {
      const velha = [...salas.values()].filter(s => !s.pessoas.size).sort((a, b) => a.uso - b.uso)[0];
      if (!velha) throw Error('O servidor está cheio. Tente mais tarde.');
      salas.delete(velha.id);
    }
    const id = codigo(10), dono = crypto.randomBytes(24).toString('hex');
    salas.set(id, nova({ id, nome: limpo(nome, 40) || 'Minha squad', dono: sha(dono), uso: agora() })); guardar();
    return { id, dono };
  }
  const resumo = id => { const s = salas.get(id); return s ? { id, nome: s.nome, pessoas: s.pessoas.size, max: MAX_PESSOAS, trancada: s.trancada } : null; };

  const manda = (p, m) => {
    if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(m));
    else if (m.t === 'sinal' && p.espera.length < 200) p.espera.push(m); // caiu por instantes: a negociação não pode perder mensagens
  };
  const todos = (s, m, menos) => { for (const p of s.pessoas.values()) if (p !== menos) manda(p, m); };
  const publica = p => ({ id: p.id, nick: p.nick, piloto: p.piloto, dono: p.dono, fora: !p.ws, ...p.estado });
  const jogo = s => ({ t: 'jogo', fila: s.fila, enquete: s.enquete && { id: s.enquete.id, de: s.enquete.de, pergunta: s.enquete.pergunta, opcoes: s.enquete.opcoes, votos: s.enquete.opcoes.map((_, i) => [...s.enquete.votos.values()].filter(v => v === i).length), aberta: s.enquete.aberta },
    pronto: s.pronto && { de: s.pronto.de, sim: [...s.pronto.sim], falta: Math.max(0, s.pronto.fim - agora()), fechado: s.pronto.fechado }, trancada: s.trancada, aoVivo: s.aoVivo });
  const avisa = (s, texto) => fala(s, { de: null, nick: null, texto });
  function fala(s, m) { const c = { t: 'chat', em: agora(), ...m }; s.chat.push(c); if (s.chat.length > 100) s.chat.shift(); todos(s, c); }

  function entrar(ws, m) {
    const s = salas.get(String(m.sala || ''));
    if (!s) return { erro: 'sala', texto: 'Esta sala não existe. Confira o link do convite.' };
    const volta = m.sessao && [...s.pessoas.values()].find(p => igual(p.sessao, String(m.sessao)));
    if (volta) {
      clearTimeout(volta.timer); const antigo = volta.ws; volta.ws = ws; if (antigo && antigo !== ws) antigo.close(4002, 'Aberto em outra aba');
      boasVindas(s, volta, true); for (const x of volta.espera.splice(0)) manda(volta, x);
      todos(s, { t: 'pessoa', pessoa: publica(volta) }, volta); return { sala: s, pessoa: volta };
    }
    const aparelho = sha(String(m.aparelho || '')).slice(0, 16), dono = !!m.dono && igual(sha(m.dono), s.dono);
    if (!dono && s.barrados.has(aparelho)) return { erro: 'barrado', texto: 'O dono da sala tirou você desta sala.' };
    if (!dono && s.trancada) return { erro: 'trancada', texto: 'A sala está trancada. Peça para o dono abrir.' };
    if (s.pessoas.size >= MAX_PESSOAS) return { erro: 'cheia', texto: 'A sala está cheia (' + MAX_PESSOAS + ' jogadores).' };
    const p = { id: codigo(8), sessao: crypto.randomBytes(24).toString('hex'), nick: limpo(m.nick, 20) || 'Jogador', piloto: piloto(m.piloto), dono, aparelho, ws, espera: [], timer: null, folego: 30, em: agora(),
      estado: { mudo: false, surdo: false, tela: null, cam: null, voz: false } };
    s.pessoas.set(p.id, p); s.uso = agora(); guardar();
    boasVindas(s, p, false); todos(s, { t: 'pessoa', pessoa: publica(p), nova: true }, p); avisa(s, p.nick + ' entrou');
    return { sala: s, pessoa: p };
  }
  function boasVindas(s, p, voltou) {
    manda(p, { t: 'bem-vindo', id: p.id, sessao: p.sessao, dono: p.dono, voltou, sala: { id: s.id, nome: s.nome, max: MAX_PESSOAS }, pessoas: [...s.pessoas.values()].filter(x => x !== p).map(publica), chat: s.chat, ice: ice(p.id) });
    manda(p, jogo(s));
  }
  function caiu(s, p, ws) {
    if (p.ws !== ws || !s.pessoas.has(p.id)) return;
    p.ws = null; todos(s, { t: 'pessoa', pessoa: publica(p) });
    p.timer = setTimeout(() => sair(s, p), voltaMs); p.timer.unref?.();
  }
  function sair(s, p) {
    if (!s.pessoas.delete(p.id)) return;
    clearTimeout(p.timer); s.fila = s.fila.filter(x => x !== p.id); s.pronto?.sim.delete(p.id); s.uso = agora();
    todos(s, { t: 'saiu', id: p.id }); aoSair(p);
    if (s.pessoas.size) { avisa(s, p.nick + ' saiu'); confere(s); todos(s, jogo(s)); }
    else { s.chat = []; s.enquete = null; clearTimeout(s.pronto?.timer); s.pronto = null; s.fila = []; s.trancada = false; }
  }
  function confere(s) { // todos confirmaram?
    const q = s.pronto; if (!q || q.fechado || q.sim.size < s.pessoas.size) return;
    clearTimeout(q.timer); q.fechado = 'todos'; avisa(s, 'Todos prontos. Bora!');
  }

  // Limite por pessoa: 30 mensagens de uma vez, 5 por segundo. A sinalização WebRTC tem o próprio limite, bem mais alto.
  function freio(p, m) {
    const sinal = m.t === 'sinal', k = sinal ? 'folegoSinal' : 'folego', max = sinal ? 600 : 30, porS = sinal ? 100 : 5, em = agora();
    p[k] = Math.min(max, (p[k] ?? max) + (em - (p[k + 'Em'] ?? em)) / 1000 * porS); p[k + 'Em'] = em;
    if (p[k] < 1) return true; p[k]--; return false;
  }

  function receber(s, p, m) {
    if (!m || typeof m !== 'object' || freio(p, m)) return;
    const alvo = typeof m.para === 'string' ? s.pessoas.get(m.para) : null, manda1 = p.dono;
    switch (m.t) {
      case 'sinal': if (alvo && alvo !== p && m.dado) manda(alvo, { t: 'sinal', de: p.id, dado: m.dado }); return;
      case 'assistir': if (alvo && alvo !== p) manda(alvo, { t: 'assistir', de: p.id, on: !!m.on }); return;
      case 'estado': {
        const id = v => (typeof v === 'string' && /^[\w{}-]{1,64}$/.test(v) ? v : null);
        p.estado = { mudo: !!m.mudo, surdo: !!m.surdo, tela: id(m.tela), cam: id(m.cam), voz: !!m.voz && !m.mudo };
        todos(s, { t: 'pessoa', pessoa: publica(p) }, p); return;
      }
      case 'piloto': p.piloto = piloto(m.i); todos(s, { t: 'pessoa', pessoa: publica(p) }, p); return;
      case 'voz': p.estado.voz = !!m.on; todos(s, { t: 'voz', id: p.id, on: p.estado.voz }, p); return;
      case 'chat': { const texto = limpo(m.texto, 500); if (texto) fala(s, { de: p.id, nick: p.nick, piloto: p.piloto, texto }); return; }
      case 'reacao': if (REACOES.includes(m.e)) todos(s, { t: 'reacao', de: p.id, e: m.e }); return;
      case 'som': if (SONS.includes(m.n) && agora() - (s.somEm || 0) > 700) { s.somEm = agora(); todos(s, { t: 'som', de: p.id, n: m.n }); } return;
      case 'enquete': {
        const pergunta = limpo(m.pergunta, 120), opcoes = (Array.isArray(m.opcoes) ? m.opcoes : []).map(o => limpo(o, 40)).filter(Boolean).slice(0, 4);
        if (!pergunta || opcoes.length < 2 || s.enquete?.aberta) return;
        s.enquete = { id: codigo(6), de: p.id, pergunta, opcoes, votos: new Map(), aberta: true }; break;
      }
      case 'voto': if (!s.enquete?.aberta || m.id !== s.enquete.id || !Number.isInteger(m.i) || !s.enquete.opcoes[m.i]) return; s.enquete.votos.set(p.id, m.i); break;
      case 'fim-enquete': if (!s.enquete || (s.enquete.de !== p.id && !manda1)) return; if (s.enquete.aberta) s.enquete.aberta = false; else s.enquete = null; break;
      case 'pronto': {
        if (m.chamar) {
          if (s.pronto && !s.pronto.fechado) return;
          const q = s.pronto = { de: p.id, sim: new Set([p.id]), fim: agora() + prontoMs, fechado: null, timer: null };
          q.timer = setTimeout(() => { if (s.pronto !== q || q.fechado) return; q.fechado = 'tempo'; avisa(s, 'Faltou: ' + [...s.pessoas.values()].filter(x => !q.sim.has(x.id)).map(x => x.nick).join(', ')); todos(s, jogo(s)); }, prontoMs); q.timer.unref?.();
        } else { if (!s.pronto || s.pronto.fechado) return; s.pronto.sim.add(p.id); }
        confere(s); break;
      }
      case 'fila': {
        if (m.proximo) { const id = s.fila.shift(), x = s.pessoas.get(id); if (!x) return; avisa(s, 'Sua vez, ' + x.nick + '!'); }
        else if (s.fila.includes(p.id)) s.fila = s.fila.filter(x => x !== p.id); else s.fila.push(p.id);
        break;
      }
      case 'trancar': if (!manda1) return; s.trancada = !!m.on; avisa(s, s.trancada ? 'Sala trancada: ninguém novo entra' : 'Sala aberta'); break;
      case 'expulsar': {
        if (!manda1 || !alvo || alvo === p) return;
        s.barrados.add(alvo.aparelho); const ws = alvo.ws; manda(alvo, { t: 'fora', texto: 'O dono da sala tirou você desta sala.' }); sair(s, alvo); ws?.close(4003, 'Removido'); return;
      }
      case 'tchau': { const ws = p.ws; sair(s, p); ws?.close(1000); return; }
      default: return;
    }
    todos(s, jogo(s));
  }

  // A transmissão para fora (Twitch, YouTube…) aparece para todos: quem está na sala precisa saber que a voz está no ar.
  function aoVivo(s, p, plataformas) {
    if (!plataformas && s.aoVivo?.de !== p.id) return;
    s.aoVivo = plataformas ? { de: p.id, nick: p.nick, plataformas } : null; avisa(s, plataformas ? p.nick + ' está ao vivo em ' + plataformas.join(', ') + '. A voz da sala pode ir junto.' : 'A live terminou'); todos(s, jogo(s));
  }
  const daSessao = (id, sessao) => { const s = salas.get(String(id)), p = s && [...s.pessoas.values()].find(x => igual(x.sessao, String(sessao || ''))); return p ? { sala: s, pessoa: p } : null; };

  return { criar, resumo, entrar, receber, caiu, sair, aoVivo, daSessao, total: () => ({ salas: salas.size, pessoas: [...salas.values()].reduce((n, s) => n + s.pessoas.size, 0) }),
    close() { salvar(); for (const s of salas.values()) { clearTimeout(s.pronto?.timer); for (const p of s.pessoas.values()) clearTimeout(p.timer); } } };
}
module.exports = { createSalas, limpo, MAX_PESSOAS, SONS, REACOES };
