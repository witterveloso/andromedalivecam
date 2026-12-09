'use strict';
/*
 * Distribuidor Andrômeda (nuvem) — 6 plataformas (ou mais) sem pesar na internet do operador.
 *
 * Sem ele, o computador da mesa manda uma cópia inteira da imagem para CADA plataforma: 6 plataformas em 1080p a 6 Mbit/s pedem
 * ~37 Mbit/s de envio. Com ele, a mesa manda UMA cópia de cada formato (16:9 e, se houver, 9:16) para este servidor, que tem internet
 * de data center, e é ele quem abre uma conexão por plataforma:
 *
 *   mesa ──(1 cópia, WSS)──► distribuidor ──► YouTube · Facebook · Twitch · Kick (16:9)
 *                                         └─► Instagram · TikTok (9:16)
 *
 * Por dentro é o mesmo distribuidor da mesa (saidas.cjs): uma conexão por plataforma, só cópia (sem codificar de novo), fila e
 * reconexão próprias de cada uma, entrada no meio da live a partir do último quadro-chave.
 *
 * Protocolo (WebSocket em /distribuir, cabeçalho Authorization: Bearer <DISTRIBUIDOR_TOKEN>):
 *  texto  {type:'hello', session}                     → {type:'hello', session, resumed}
 *         {type:'group', id:'h'|'v', size}             prepara um formato
 *         {type:'add', group, destination}             destino (rtmp/rtmps/srt) — só id, nome, protocolo, formato e endereço
 *         {type:'start'|'stop', id}                    liga ou desliga uma plataforma
 *         {type:'stream', group}                       a mesa (re)abriu o envio do formato: os próximos bytes começam com o FLV
 *         {type:'reset', group}                        o codificador da mesa recomeçou (tempos novos): as plataformas reabrem
 *         {type:'end', group} · {type:'close'}
 *  binário 1 byte do formato (0 = 16:9, 1 = 9:16) + pedaço do FLV
 *  respostas: destination {id, state, reason}, outputs {list}, notice {message}
 *         rx {h:[seq, bytes], v:[seq, bytes]} a cada 250 ms (0.51): quanto do envio de cada formato já chegou aqui. A mesa mede com
 *         isso o atraso real da própria internet (o que saiu dela e ainda não chegou) e ajusta o bitrate (Fluxo Adaptativo).
 *
 * Queda da mesa (internet piscou): as plataformas continuam conectadas por até GRACE_MS esperando a mesa voltar com a mesma sessão;
 * a imagem continua do quadro-chave seguinte, na mesma conexão (o público vê uma pausa, não uma live nova).
 */
const http = require('node:http'), crypto = require('node:crypto'), { spawn } = require('node:child_process');
const { WebSocketServer } = require('ws');
const { createOutputs } = require('./saidas.cjs');

const GRACE_MS = 20000, MAX_DEST = 12, MAX_SESSIONS = 4, GROUPS = ['h', 'v'];
const SIZES = ['3840:2160', '1920:1080', '1280:720', '960:540', '1080:1920', '720:1280', '540:960'];

// Só endereços de transmissão (nunca arquivos nem argumentos do FFmpeg): o distribuidor não aceita nada além disso.
function cleanDestination(d) {
  const id = String(d?.id ?? '').slice(0, 40), name = String(d?.name || 'Destino').slice(0, 40), target = String(d?.target || '');
  if (!id || /[\s\x00-\x1f]/.test(target) || target.length > 2048) return null;
  if (d.protocol === 'srt') { if (!/^srt:\/\/[^\s/?#]+:\d+(\?[^\s#]*)?$/.test(target)) return null; }
  else if (d.protocol === 'rtmp') { if (!/^rtmps?:\/\/[^\s/?#]+(:\d+)?\/[^\s?#]+$/.test(target) || /[|'\[\]\\]/.test(target)) return null; }
  else return null;
  return { id, name, protocol: d.protocol, aspect: d.aspect === '9:16' ? '9:16' : '16:9', target, secure: target.startsWith('rtmps:') };
}

function createDistribuidor({ token = process.env.DISTRIBUIDOR_TOKEN, ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg', spawnProcess = spawn, log = (...a) => console.log(new Date().toISOString(), ...a), graceMs = GRACE_MS } = {}) {
  if (!token || token.length < 24) throw Error('Defina DISTRIBUIDOR_TOKEN (segredo longo, gerado por cloud/configure.py).');
  const want = Buffer.from('Bearer ' + token), sessions = new Map();
  const allowed = header => { const got = Buffer.from(String(header || '')); return got.length === want.length && crypto.timingSafeEqual(got, want); };

  function session(id) {
    let s = sessions.get(id);
    if (s) return s;
    s = { id, ws: null, dests: new Map(), timer: null, rx: { h: [0, 0], v: [0, 0] }, rxSent: '' };
    s.send = m => { if (s.ws?.readyState === 1) s.ws.send(JSON.stringify(m)); };
    s.outputs = createOutputs({ ffmpeg, spawnProcess, send: m => s.send(m), audit: { info: (a, b, m) => log('[' + id.slice(0, 6) + ']', m), warn: (a, b, m) => log('[' + id.slice(0, 6) + '] AVISO', m), error: (a, b, m) => log('[' + id.slice(0, 6) + '] ERRO', m) } });
    s.statusTimer = setInterval(() => s.send({ type: 'outputs', list: s.outputs.status() }), 2000); s.statusTimer.unref?.();
    // Recebido de cada formato (só quando muda): a mesa compara com o que enviou.
    s.rxTimer = setInterval(() => { const k = JSON.stringify(s.rx); if (k !== s.rxSent && s.ws) { s.rxSent = k; s.send({ type: 'rx', ...s.rx }); } }, 250); s.rxTimer.unref?.();
    sessions.set(id, s); return s;
  }
  function drop(s, why) {
    clearTimeout(s.timer); clearInterval(s.statusTimer); clearInterval(s.rxTimer); s.outputs.close(); sessions.delete(s.id);
    log('[' + s.id.slice(0, 6) + '] sessão encerrada:', why);
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/health') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, sessoes: sessions.size, saidas: [...sessions.values()].reduce((n, s) => n + s.outputs.running(), 0) })); return; }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://x').pathname !== '/distribuir' || !allowed(req.headers.authorization)) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, ws => attach(ws));
  });

  function attach(ws) {
    let s = null;
    ws.on('message', (data, binary) => {
      if (binary) {
        if (!s || data.length < 2) return;
        const g = GROUPS[data[0]]; if (g) { s.rx[g][1] += data.length - 1; s.outputs.feed(g, data.subarray(1)); }
        return;
      }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.type === 'hello') {
        const id = /^[a-f0-9]{32}$/.test(m.session) ? m.session : null; if (!id) { ws.close(4000, 'sessão inválida'); return; }
        const resumed = sessions.has(id);
        if (!resumed && sessions.size >= MAX_SESSIONS) { ws.close(4001, 'limite de sessões'); return; }
        s = session(id); clearTimeout(s.timer);
        if (s.ws && s.ws !== ws) try { s.ws.close(4002, 'substituída'); } catch { /* já fechada */ }
        s.ws = ws; s.send({ type: 'hello', session: id, resumed });
        log('[' + id.slice(0, 6) + ']', resumed ? 'mesa voltou' : 'mesa conectada');
        return;
      }
      if (!s) return;
      if (m.type === 'group' && GROUPS.includes(m.id)) s.outputs.group(m.id, { size: SIZES.includes(m.size) ? m.size : '1920:1080' });
      else if (m.type === 'add' && GROUPS.includes(m.group)) {
        const d = cleanDestination(m.destination);
        if (!d) { s.send({ type: 'destination', id: String(m.destination?.id ?? ''), state: 'error', reason: 'endereço recusado pelo distribuidor' }); return; }
        if (s.outputs.has(d.id)) { s.outputs.update(d.id, d); return; }
        if (s.dests.size >= MAX_DEST) { s.send({ type: 'destination', id: d.id, state: 'error', reason: 'no máximo ' + MAX_DEST + ' destinos' }); return; }
        s.outputs.group(m.group); s.dests.set(d.id, m.group); s.outputs.add(d, m.group);
      } else if (m.type === 'start') s.outputs.start(String(m.id));
      else if (m.type === 'stop') s.outputs.stop(String(m.id));
      // Envio do formato reaberto na mesma linha do tempo (a mesa reconectou): as plataformas seguem na mesma conexão.
      else if (m.type === 'stream' && GROUPS.includes(m.group)) { s.rx[m.group] = [Number(m.seq) || 0, 0]; if (s.outputs.group(m.group).head) s.outputs.resetGroup(m.group, { splice: true }); }
      else if (m.type === 'reset' && GROUPS.includes(m.group)) s.outputs.resetGroup(m.group);
      else if (m.type === 'end' && GROUPS.includes(m.group)) s.outputs.endGroup(m.group);
      else if (m.type === 'close') { const x = s; s = null; x.ws = null; drop(x, 'fim da live'); ws.close(1000); }
    });
    ws.on('close', () => {
      if (!s || s.ws !== ws) return;
      s.ws = null; const x = s;
      log('[' + x.id.slice(0, 6) + '] mesa desconectou; plataformas aguardam ' + Math.round(graceMs / 1000) + ' s');
      x.timer = setTimeout(() => drop(x, 'a mesa não voltou'), graceMs); x.timer.unref?.();
    });
    ws.on('error', () => { /* o fechamento decide */ });
  }

  return { server, sessions, listen: (port, host) => new Promise(r => server.listen(port, host, () => r(server.address().port))), close() { for (const s of sessions.values()) drop(s, 'serviço encerrado'); wss.close(); server.close(); } };
}

module.exports = { createDistribuidor, cleanDestination };

if (require.main === module) {
  const d = createDistribuidor();
  const port = Number(process.env.DISTRIBUIDOR_PORT || 8091);
  d.listen(port, process.env.DISTRIBUIDOR_HOST || '127.0.0.1').then(p => console.log('Distribuidor Andrômeda em', p, '(/distribuir, /health)'));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { d.close(); setTimeout(() => process.exit(0), 6000).unref(); });
}
