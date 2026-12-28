'use strict';
/*
 * Andrômeda Gamer — servidor: página, salas (/ws) e transmissão para fora (/aovivo). Atende só HTTP; o HTTPS fica no Caddy.
 *
 * Variáveis (todas opcionais no computador; veja gamer/README.md para o servidor):
 *  GAMER_PORT (3190) · GAMER_HOST (127.0.0.1) · GAMER_DADOS (pasta das salas) · GAMER_CODIGO (código exigido para criar sala)
 *  GAMER_PROXY=1 (atrás do Caddy: usa o X-Forwarded-For) · GAMER_LIVES (2) · GAMER_CONVERTER=1 (codifica no servidor a live de navegador sem H.264; pesado)
 *  TURN_HOST + TURN_SECRET: usa a retransmissão da Rede Andrômeda que já existe · PUBLIC_IP + TURN_SECRET sem TURN_HOST: liga uma aqui
 */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const { createSalas } = require('./salas.cjs');
const { createAoVivo } = require('./aovivo.cjs');
const { createTurnServer, credentials } = require('../andromeda-turn.cjs');
const { findFFmpeg } = require('../encoder.cjs');

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const RAIZ = path.join(__dirname, '..', 'public'), AQUI = path.join(__dirname, 'public');
// Lista fechada de arquivos: nada além disto sai pela rede.
function arquivos() {
  const lista = {}; for (const f of fs.readdirSync(AQUI)) if (TIPOS[path.extname(f)]) lista['/g/' + f] = path.join(AQUI, f);
  for (const f of ['exo2-latin.woff2', 'exo2-latin-ext.woff2', 'montserrat-latin.woff2', 'montserrat-latin-ext.woff2']) lista['/g/' + f] = path.join(RAIZ, 'fonts', f);
  lista['/g/icone.png'] = path.join(RAIZ, 'brand', 'andromeda-icon.png'); return lista;
}
const CSP = "default-src 'self'; connect-src 'self' wss://irc-ws.chat.twitch.tv; media-src 'self' blob:; img-src 'self' data:; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

async function startGamer({ port = 3190, host = '127.0.0.1', dados = null, codigo = '', proxy = false, maxLives = 2, converter = false, turnHost = '', turnSecret = '', turnPort = 3478, publicIp = '', ffmpeg = findFFmpeg(), livre = false, log = console.log, salasOpts = {} } = {}) {
  let turn = null;
  if (!turnHost && publicIp && turnSecret) {
    turn = await createTurnServer({ secret: turnSecret, port: turnPort, relayAddress: publicIp, maxAllocations: 300, allowPeer: ip => !/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip) }).listen();
    turnHost = publicIp;
  }
  const ice = id => {
    if (!turnHost) return [];
    const base = turnHost + ':' + turnPort, c = credentials(turnSecret, { ttl: 12 * 3600, id: 'gamer-' + id });
    return [{ urls: 'stun:' + base }, { urls: ['turn:' + base + '?transport=udp', 'turn:' + base + '?transport=tcp'], ...c }];
  };
  const vivos = new Map(); // pessoa → live, para encerrar junto quando ela sai da sala
  const salas = createSalas({ arquivo: dados && path.join(dados, 'salas.json'), ice, aoSair: p => { for (const v of vivos.values()) if (v.pessoa() === p) v.fim('você saiu da sala'); }, ...salasOpts });
  const aovivo = createAoVivo({ salas, ffmpeg, maximo: maxLives, converter, livre, log });
  const lista = arquivos(), criacoes = new Map(), conexoes = new Map();
  const ipDe = req => (proxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress || '';
  const passou = (mapa, ip, max, ms) => {
    const t = Date.now(); if (mapa.size > 5000) for (const [k, v] of mapa) if (t - v.em > ms) mapa.delete(k);
    let r = mapa.get(ip); if (!r || t - r.em > ms) mapa.set(ip, r = { n: 0, em: t }); return ++r.n > max;
  };

  const server = http.createServer((req, res) => {
    const json = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), fullscreen=(self), picture-in-picture=(self)');
    const rota = (req.url || '/').split('?')[0];
    if (rota === '/health') return json(200, { ok: true, ...salas.total(), lives: aovivo.total() });
    if (rota === '/api/config') return json(200, { codigo: !!codigo, lives: !!ffmpeg });
    if (rota === '/api/salas' && req.method === 'POST') {
      if (!mesmaOrigem(req)) return json(403, { erro: 'Origem recusada.' });
      if (passou(criacoes, ipDe(req), 10, 600000)) return json(429, { erro: 'Muitas salas em pouco tempo. Espere alguns minutos.' });
      let corpo = ''; req.on('data', d => { corpo += d; if (corpo.length > 2048) req.destroy(); });
      req.on('end', () => {
        try {
          const m = JSON.parse(corpo), h = v => crypto.createHash('sha256').update(String(v ?? '')).digest();
          if (codigo && !crypto.timingSafeEqual(h(m.codigo), h(codigo))) return json(403, { erro: 'Código de acesso incorreto.' });
          json(201, salas.criar(m.nome));
        } catch (e) { json(400, { erro: e instanceof SyntaxError ? 'Pedido inválido.' : e.message }); }
      });
      return;
    }
    const sala = /^\/api\/salas\/([a-z0-9]{10})$/.exec(rota);
    if (sala) { const r = salas.resumo(sala[1]); return r ? json(200, r) : json(404, { erro: 'Esta sala não existe. Confira o link do convite.' }); }
    const arquivo = rota === '/' || /^\/s\/[a-z0-9]{10}$/.test(rota) ? path.join(AQUI, 'index.html') : lista[rota];
    if (!arquivo || !['GET', 'HEAD'].includes(req.method)) return json(404, { erro: 'Não encontrado.' });
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arquivo)], 'Cache-Control': arquivo.endsWith('.woff2') ? 'public, max-age=604800' : arquivo.endsWith('.webp') ? 'public, max-age=86400' : 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(arquivo).on('error', () => res.destroy()).pipe(res);
  });
  // Só a própria página abre conexão (outro site não usa a sala em nome do visitante).
  function mesmaOrigem(req) { try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; } }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 }), wssVivo = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    if (!['/ws', '/aovivo'].includes(req.url) || !mesmaOrigem(req) || passou(conexoes, ipDe(req), 120, 60000)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    if (req.url === '/ws') wss.handleUpgrade(req, socket, head, atender);
    else wssVivo.handleUpgrade(req, socket, head, ws => { vivos.set(ws, aovivo.atender(ws)); ws.on('close', () => vivos.delete(ws)); });
  });
  function atender(ws) {
    let eu = null; ws.vivo = true; ws.on('pong', () => { ws.vivo = true; }); ws.on('error', () => {});
    const espera = setTimeout(() => ws.close(4001, 'Sem identificação'), 8000);
    ws.on('message', dado => {
      let m; try { m = JSON.parse(dado); } catch { return; }
      if (eu) { salas.receber(eu.sala, eu.pessoa, m); return; }
      if (m?.t !== 'entrar') return;
      clearTimeout(espera); const r = salas.entrar(ws, m);
      if (r.erro) { ws.send(JSON.stringify({ t: 'recusado', motivo: r.erro, texto: r.texto })); ws.close(4000); } else { eu = r; ws.pessoa = r.pessoa.id; }
    });
    ws.on('close', () => { clearTimeout(espera); if (eu) salas.caiu(eu.sala, eu.pessoa, ws); });
  }
  const pulso = setInterval(() => { for (const w of [wss, wssVivo]) for (const ws of w.clients) { if (ws.vivo === false) { ws.terminate(); continue; } if (w === wss) ws.vivo = false; ws.ping(); } }, 20000); pulso.unref();
  await new Promise((ok, nao) => { server.once('error', nao); server.listen(port, host, ok); });
  const derrubar = id => { for (const ws of wss.clients) if (ws.pessoa === id) ws.terminate(); }; // usado no teste de reconexão
  return { server, salas, aovivo, derrubar, port: server.address().port, url: 'http://localhost:' + server.address().port,
    close() { clearInterval(pulso); aovivo.close(); salas.close(); for (const w of [wss, wssVivo]) { for (const c of w.clients) c.terminate(); w.close(); } turn?.close(); server.close(); server.closeAllConnections?.(); } };
}

if (require.main === module) {
  const e = process.env;
  if (e.TURN_HOST && (e.TURN_SECRET || '').length < 32) { console.error('TURN_HOST pede também o TURN_SECRET (32 caracteres ou mais).'); process.exit(1); }
  startGamer({ port: Number(e.GAMER_PORT || 3190), host: e.GAMER_HOST || '127.0.0.1', dados: e.GAMER_DADOS || path.join(__dirname, '..', 'dados', 'gamer'), codigo: e.GAMER_CODIGO || '', proxy: e.GAMER_PROXY === '1', maxLives: Number(e.GAMER_LIVES || 2), converter: e.GAMER_CONVERTER === '1', turnHost: e.TURN_HOST || '', turnSecret: e.TURN_SECRET || '', turnPort: Number(e.TURN_PORT || 3478), publicIp: e.PUBLIC_IP || '' })
    .then(g => { console.log('Andrômeda Gamer em ' + g.url); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { g.close(); setTimeout(() => process.exit(0), 300); }); })
    .catch(x => { console.error(x.message); process.exit(1); });
}
module.exports = { startGamer };
