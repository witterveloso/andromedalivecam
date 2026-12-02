'use strict';
/*
 * Servidor da Rede Andrômeda — a infraestrutura própria das câmeras pela internet (Wi-Fi, 4G, 5G), sem serviços de terceiros.
 *
 * Um único programa, rodando no servidor da empresa:
 *  1. Ponto de encontro (/mqtt): onde celular e mesa trocam a conversa inicial da conexão. Fala o subconjunto do MQTT 3.1.1
 *     sobre WebSocket que o app usa (public/cam/relay.js). As mensagens já chegam cifradas de ponta a ponta com a chave do
 *     convite (AES-GCM): o servidor só repassa bytes, não consegue ler nada.
 *  2. Retransmissão de mídia (STUN/TURN, andromeda-turn.cjs) na porta 3478 UDP/TCP, com credenciais temporárias assinadas
 *     pelo mesmo segredo que a mesa conhece.
 *
 * Variáveis: REDE_PORT (HTTP interno do ponto de encontro, padrão 8090; o HTTPS fica no Caddy), TURN_SECRET (obrigatório,
 * ≥ 32 caracteres), TURN_PORT (3478), PUBLIC_IP (IP público do servidor, anunciado na retransmissão).
 */
const http = require('node:http'), https = require('node:https'), fs = require('node:fs'), path = require('node:path');
const { WebSocketServer } = require('ws');
const { createTurnServer } = require('./andromeda-turn.cjs');

const LIMITS = { packet: 64 * 1024, topics: 16, connections: 2000, perIpPerMinute: 120 };

function remaining(b, i) { let len = 0, mul = 1, byte; do { if (i >= b.length) return null; byte = b[i++]; len += (byte & 127) * mul; mul *= 128; } while (byte & 128 && mul <= 128 ** 3); return { len, i }; }
const enc = n => { const out = []; do { let byte = n % 128; n = Math.floor(n / 128); if (n > 0) byte |= 128; out.push(byte); } while (n > 0); return out; };
const pkt = (first, body) => Buffer.concat([Buffer.from([first, ...enc(body.length)]), body]);
const str = (b, o) => { const n = b.readUInt16BE(o); return { s: b.subarray(o + 2, o + 2 + n).toString(), next: o + 2 + n }; };

// Ponto de encontro: MQTT 3.1.1 com QoS 0 (CONNECT, SUBSCRIBE, UNSUBSCRIBE, PUBLISH, PINGREQ, DISCONNECT).
// trustProxy: só o servidor da empresa (atrás do Caddy) confia no X-Forwarded-For. A mesa recebe a internet direto, e lá
// esse cabeçalho é escrito por quem conecta: usá-lo deixaria burlar o limite por endereço e encher a memória.
function createBroker({ onEvent = () => {}, trustProxy = false } = {}) {
  const topics = new Map(); // tópico -> Set(cliente)
  const perIp = new Map();
  const online = new Map(); // IP -> conexões abertas: só esses endereços recebem mídia retransmitida
  const norm = ip => String(ip || '').replace(/^::ffff:/, '');
  const stats = { connections: 0, messages: 0, refused: 0 };
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.packet, handleProtocols: p => (p.has('mqtt') ? 'mqtt' : false) });
  function attach(ws, ip) {
    stats.connections++; const who = norm(ip); online.set(who, (online.get(who) || 0) + 1);
    const me = { ws, subs: new Set(), connected: false, buf: Buffer.alloc(0), last: Date.now() };
    const drop = () => { for (const t of me.subs) { const set = topics.get(t); set?.delete(me); if (set && !set.size) topics.delete(t); } me.subs.clear(); };
    const idle = setInterval(() => { if (Date.now() - me.last > 90000) ws.terminate(); }, 30000); idle.unref?.();
    ws.on('close', () => { clearInterval(idle); drop(); stats.connections--; const n = (online.get(who) || 1) - 1; if (n > 0) online.set(who, n); else online.delete(who); });
    ws.on('error', () => ws.terminate());
    ws.on('message', data => {
      me.last = Date.now(); me.buf = Buffer.concat([me.buf, Buffer.from(data)]);
      if (me.buf.length > LIMITS.packet * 2) { ws.terminate(); return; }
      for (;;) {
        if (me.buf.length < 2) return;
        const r = remaining(me.buf, 1); if (!r || me.buf.length < r.i + r.len) return;
        const type = me.buf[0] >> 4, flags = me.buf[0] & 15, body = me.buf.subarray(r.i, r.i + r.len); me.buf = me.buf.subarray(r.i + r.len);
        if (!me.connected && type !== 1) { ws.terminate(); return; }
        if (type === 1) { me.connected = true; ws.send(Buffer.from([0x20, 2, 0, 0])); }
        else if (type === 8) { // SUBSCRIBE
          const id = body.readUInt16BE(0); let o = 2; const codes = [];
          while (o < body.length) { const t = str(body, o); o = t.next + 1; const ok = /^andromeda-live\/v1\/[0-9a-f]{16,64}$/.test(t.s) && me.subs.size < LIMITS.topics; codes.push(ok ? 0 : 0x80); if (ok) { me.subs.add(t.s); if (!topics.has(t.s)) topics.set(t.s, new Set()); topics.get(t.s).add(me); } }
          ws.send(pkt(0x90, Buffer.concat([Buffer.from([id >> 8, id & 255]), Buffer.from(codes)])));
        } else if (type === 10) { // UNSUBSCRIBE
          const id = body.readUInt16BE(0); let o = 2; while (o < body.length) { const t = str(body, o); o = t.next; me.subs.delete(t.s); topics.get(t.s)?.delete(me); }
          ws.send(Buffer.from([0xb0, 2, id >> 8, id & 255]));
        } else if (type === 3) { // PUBLISH (QoS 0): repassa a quem está no tópico, menos para quem mandou
          const t = str(body, 0); let o = t.next; if ((flags >> 1) & 3) o += 2;
          const set = topics.get(t.s); if (!set) continue;
          const out = pkt(0x30, Buffer.concat([body.subarray(0, t.next), body.subarray(o)])); stats.messages++;
          for (const c of set) if (c !== me && c.ws.readyState === 1 && c.ws.bufferedAmount < 1 << 20) c.ws.send(out);
        } else if (type === 12) ws.send(Buffer.from([0xd0, 0]));
        else if (type === 14) { ws.close(); return; }
      }
    });
  }
  return {
    upgrade(req, socket, head) {
      const fwd = trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim(), ip = fwd || req.socket.remoteAddress || '', now = Date.now();
      if (perIp.size > 10000) for (const [k, v] of perIp) if (now - v.at > 60000) perIp.delete(k);
      const rec = perIp.get(ip) || { n: 0, at: now }; if (now - rec.at > 60000) { rec.n = 0; rec.at = now; } rec.n++; perIp.set(ip, rec);
      if (rec.n > LIMITS.perIpPerMinute || stats.connections >= LIMITS.connections) { stats.refused++; socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, ws => attach(ws, ip));
    },
    stats: () => ({ ...stats, topics: topics.size }),
    // Mesa e celulares conectados ao ponto de encontro agora (pelo endereço de onde vieram).
    isOnline: ip => online.has(norm(ip)),
    close() { for (const c of wss.clients) c.terminate(); wss.close(); },
  };
}

// Página do Andrômeda Cam servida pelo próprio servidor (sem GitHub Pages nem outro terceiro): o convite da mesa abre
// https://SERVIDOR/cam/#r=CHAVE. config.js vazio = o app fala com a mesa pelo ponto de encontro (/mqtt) deste servidor.
const CAM_DIR = path.join(__dirname, 'public', 'cam');
const CAM_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
const CAM_FILES = (() => { try { return new Set(fs.readdirSync(CAM_DIR).filter(f => CAM_TYPES[path.extname(f)])); } catch { return new Set(); } })();
function serveCam(req, res) {
  const u = req.url.split(/[?#]/)[0];
  if (u === '/' || u === '/cam') { res.writeHead(302, { Location: '/cam/' }).end(); return true; }
  if (!u.startsWith('/cam/') || req.method !== 'GET') return false;
  const name = u === '/cam/' ? 'index.html' : u.slice(5);
  if (!CAM_FILES.has(name)) return false;
  const headers = { 'Content-Type': CAM_TYPES[path.extname(name)], 'Cache-Control': name.endsWith('.html') ? 'no-store' : 'max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (name.endsWith('.html')) Object.assign(headers, { 'Permissions-Policy': 'camera=(self), microphone=(self)', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' wss: ws:; frame-ancestors 'none'" });
  res.writeHead(200, headers);
  res.end(name === 'config.js' ? 'window.ANDROMEDA_GATEWAY = "";\n' : fs.readFileSync(path.join(CAM_DIR, name)));
  return true;
}

// tls: { key, cert } faz o servidor atender HTTPS sozinho (sem Caddy). Em produção o Caddy entrega HTTPS com certificado
// público e repassa para cá em HTTP.
async function startRede({ port = 8090, bind = '0.0.0.0', turnSecret, turnPort = 3478, publicIp, tls = null, openRelay = false, onEvent = (l, c, m) => console.log(new Date().toISOString(), l, c, m) } = {}) {
  const broker = createBroker({ onEvent, trustProxy: !tls });
  // Credenciais temporárias da retransmissão para as mesas (POST /credenciais): o instalador não leva segredo nenhum.
  // Limite por endereço; a retransmissão só entrega mídia para quem está conectado ao ponto de encontro deste servidor.
  const credLimit = new Map();
  const handler = (req, res) => {
    if (req.url === '/credenciais' && req.method === 'POST' && turnSecret) {
      const ip = (tls ? req.socket.remoteAddress : String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress) || '', now = Date.now();
      const r = credLimit.get(ip) || { n: 0, at: now }; if (now - r.at > 3600000) { r.n = 0; r.at = now; } r.n++; credLimit.set(ip, r);
      if (credLimit.size > 10000) for (const [k, v] of credLimit) if (now - v.at > 3600000) credLimit.delete(k);
      if (r.n > 60) { res.writeHead(429).end(); return; }
      const host = String(publicIp || (req.headers.host || '').replace(/:\d+$/, '')), at = (host.includes(':') ? '[' + host + ']' : host) + ':' + turnPort;
      const c = require('./andromeda-turn.cjs').credentials(turnSecret, { ttl: 24 * 3600, id: 'mesa' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ttl: 24 * 3600, iceServers: [{ urls: ['stun:' + at] }, { urls: ['turn:' + at + '?transport=udp', 'turn:' + at + '?transport=tcp'], username: c.username, credential: c.credential }] }));
      return;
    }
    if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: true, broker: broker.stats(), turn: turn?.stats() || null })); return; }
    if (serveCam(req, res)) return;
    res.writeHead(404).end();
  };
  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
  server.on('upgrade', (req, socket, head) => { if (req.url === '/mqtt') broker.upgrade(req, socket, head); else socket.destroy(); });
  await new Promise(r => server.listen(port, bind, r));
  let turn = null;
  if (turnSecret) {
    // No servidor da empresa a mídia vai para mesas em qualquer lugar da internet, nunca para a rede interna do próprio servidor.
    // Só retransmite para quem está conectado ao ponto de encontro (mesas e celulares da Rede Andrômeda), nunca para a rede interna.
    const publicPeer = ip => !/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip);
    turn = await createTurnServer({ secret: turnSecret, port: turnPort, relayAddress: publicIp, allowPeer: ip => publicPeer(ip) && (openRelay || broker.isOnline(ip)), maxAllocations: 500, onEvent }).listen();
  }
  onEvent('info', 'rede-andromeda', 'Rede Andrômeda: ponto de encontro em :' + port + '/mqtt' + (turn ? ' · retransmissão em :' + turnPort + ' (UDP/TCP) · IP ' + (publicIp || 'automático') : ''));
  return { server, broker, turn, close() { broker.close(); server.close(); turn?.close(); } };
}

// Modo IP (sem domínio): HTTPS direto neste programa, com o certificado do Let's Encrypt para o IP (perfil de 6 dias, renovado pelo
// certbot do servidor). Porta 80: só o desafio do Let's Encrypt e /health; o resto vai para o HTTPS. O certificado é recarregado sozinho.
async function startIpMode({ secret, ip, certFile, keyFile, acmeDir, httpPort = 80, httpsPort = 443, turnPort = 3478 }) {
  const read = () => ({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) });
  const acmeServer = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.startsWith('/.well-known/acme-challenge/') && /^[A-Za-z0-9_-]+$/.test(u.slice(28))) {
      try { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(fs.readFileSync(path.join(acmeDir, '.well-known', 'acme-challenge', u.slice(28)))); } catch { res.writeHead(404).end(); }
      return;
    }
    if (u === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true,"https":' + fs.existsSync(certFile) + '}'); return; }
    res.writeHead(301, { Location: 'https://' + ip + req.url }).end();
  }).listen(httpPort, '0.0.0.0');
  console.log('Aguardando o certificado do Let\'s Encrypt para ' + ip + ' (porta ' + httpPort + ' pronta para o desafio)…');
  while (!(fs.existsSync(certFile) && fs.existsSync(keyFile))) await new Promise(r => setTimeout(r, 3000));
  let stamp = fs.statSync(certFile).mtimeMs;
  const rede = await startRede({ port: httpsPort, bind: '0.0.0.0', tls: read(), turnSecret: secret, turnPort, publicIp: ip });
  const reload = setInterval(() => { try { const m = fs.statSync(certFile).mtimeMs; if (m !== stamp) { rede.server.setSecureContext(read()); stamp = m; console.log('Certificado renovado e recarregado'); } } catch { /* renovação em andamento */ } }, 600000); reload.unref();
  const close = rede.close; rede.close = () => { clearInterval(reload); acmeServer.close(); close(); };
  return rede;
}

if (require.main === module) {
  const secret = process.env.TURN_SECRET || '';
  if (secret.length < 32) { console.error('Defina TURN_SECRET com pelo menos 32 caracteres (o mesmo configurado nas mesas).'); process.exit(1); }
  const ipMode = process.env.TLS_CERT_FILE && process.env.TLS_KEY_FILE && process.env.PUBLIC_IP;
  (ipMode ? startIpMode({ secret, ip: process.env.PUBLIC_IP, certFile: process.env.TLS_CERT_FILE, keyFile: process.env.TLS_KEY_FILE, acmeDir: process.env.ACME_DIR || '/var/lib/andromeda-acme', turnPort: Number(process.env.TURN_PORT || 3478) })
    : startRede({ port: Number(process.env.REDE_PORT || 8090), bind: process.env.REDE_BIND || '0.0.0.0', turnSecret: secret, turnPort: Number(process.env.TURN_PORT || 3478), publicIp: process.env.PUBLIC_IP || null }))
    .then(() => {
      // A chave que vai em cada mesa (ou embutida no instalador): uma linha só.
      if (process.env.PUBLIC_URL) try { console.log('\nChave da Rede Andrômeda (cole na mesa, em Convites → Rede Andrômeda):\n' + require('./rede-chave.cjs').encode({ url: process.env.PUBLIC_URL, secret, turn: process.env.TURN_PUBLIC || '' }) + '\n'); } catch (e) { console.error('PUBLIC_URL inválido: ' + e.message); }
    })
    .catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { createBroker, startRede, startIpMode };
