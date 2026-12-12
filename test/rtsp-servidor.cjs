'use strict';
// Servidor RTSP mínimo, só para os testes da câmera IP (0.53). Faz o papel da câmera: o FFmpeg publica nele (ANNOUNCE/RECORD)
// e a mesa busca o vídeo como numa câmera de verdade (DESCRIBE/SETUP/PLAY), por TCP (intercalado) ou UDP.
// Opções: path (caminho do vídeo), user/password (exige Basic), udpOnly (recusa TCP com 461, como algumas câmeras).
const net = require('node:net'), dgram = require('node:dgram'), crypto = require('node:crypto');

function createRtspServer({ path = '/stream1', user = '', password = '', udpOnly = false } = {}) {
  let sdp = null, publisher = null;
  const pubChannels = new Map();                 // canal intercalado do publicador → índice da faixa
  const players = new Set();
  const stats = { requests: [], unauthorized: 0, played: 0 };
  const udp = dgram.createSocket('udp4'); udp.bind(0, '127.0.0.1');
  const trackOf = uri => { const m = /streamid=(\d+)/.exec(uri); return m ? Number(m[1]) : 0; };
  const pathOf = uri => { try { return new URL(uri).pathname.replace(/\/streamid=\d+$/, '').replace(/\/$/, '') || '/'; } catch { return ''; } };

  function authorized(headers) {
    if (!user) return true;
    const want = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
    return headers.authorization === want;
  }

  function handle(sock, state, req) {
    const cseq = req.headers.cseq || '0';
    stats.requests.push(req.method);
    const reply = (code, text, extra = {}, body = '') => {
      const head = ['RTSP/1.0 ' + code + ' ' + text, 'CSeq: ' + cseq, ...Object.entries(extra).map(([k, v]) => k + ': ' + v)];
      if (body) head.push('Content-Length: ' + Buffer.byteLength(body));
      sock.write(head.join('\r\n') + '\r\n\r\n' + body);
    };
    if (req.method === 'OPTIONS') return reply(200, 'OK', { Public: 'OPTIONS, DESCRIBE, ANNOUNCE, SETUP, PLAY, RECORD, TEARDOWN, GET_PARAMETER' });
    if (req.method === 'GET_PARAMETER') return reply(200, 'OK', state.session ? { Session: state.session } : {});
    if (req.method === 'TEARDOWN') { reply(200, 'OK'); return sock.end(); }
    if (req.method === 'ANNOUNCE') { sdp = req.body.toString(); state.role = 'publisher'; publisher = sock; return reply(200, 'OK'); }
    if (state.role !== 'publisher' && !authorized(req.headers)) { stats.unauthorized++; return reply(401, 'Unauthorized', { 'WWW-Authenticate': 'Basic realm="camera"' }); }
    if (req.method === 'DESCRIBE') {
      if (pathOf(req.uri) !== path || !sdp) return reply(404, 'Not Found');
      const base = req.uri.replace(/\/?$/, '/');
      return reply(200, 'OK', { 'Content-Base': base, 'Content-Type': 'application/sdp' }, sdp);
    }
    if (req.method === 'SETUP') {
      const transport = req.headers.transport || '', track = trackOf(req.uri);
      state.session = state.session || crypto.randomBytes(6).toString('hex');
      if (state.role === 'publisher') {
        const m = /interleaved=(\d+)-(\d+)/.exec(transport); if (m) pubChannels.set(Number(m[1]), track);
        return reply(200, 'OK', { Session: state.session, Transport: transport });
      }
      state.role = 'player'; state.tracks = state.tracks || new Map();
      if (/RTP\/AVP\/TCP/.test(transport)) {
        if (udpOnly) return reply(461, 'Unsupported Transport');
        const m = /interleaved=(\d+)-(\d+)/.exec(transport); state.tracks.set(track, { channel: m ? Number(m[1]) : track * 2 });
        return reply(200, 'OK', { Session: state.session, Transport: transport });
      }
      const m = /client_port=(\d+)-(\d+)/.exec(transport); if (!m) return reply(461, 'Unsupported Transport');
      state.tracks.set(track, { rtp: Number(m[1]) });
      const port = udp.address().port;
      return reply(200, 'OK', { Session: state.session, Transport: 'RTP/AVP;unicast;client_port=' + m[1] + '-' + m[2] + ';server_port=' + port + '-' + (port + 1) });
    }
    if (req.method === 'PLAY') { state.playing = true; players.add(state); stats.played++; return reply(200, 'OK', { Session: state.session, Range: 'npt=0.000-' }); }
    if (req.method === 'RECORD') return reply(200, 'OK', { Session: state.session });
    reply(501, 'Not Implemented');
  }

  function forward(channel, payload) {
    const track = pubChannels.get(channel); if (track === undefined) return;   // RTCP do publicador fica aqui
    for (const p of players) {
      const t = p.playing && p.tracks.get(track); if (!t || p.sock.destroyed) continue;
      if (t.rtp) { udp.send(payload, t.rtp, '127.0.0.1'); continue; }
      const head = Buffer.from([0x24, t.channel, payload.length >> 8, payload.length & 255]);
      if (p.sock.writableLength < 4 * 1024 * 1024) p.sock.write(Buffer.concat([head, payload]));
    }
  }

  const server = net.createServer(sock => {
    const state = { sock, role: null, session: null, tracks: null, playing: false };
    let buf = Buffer.alloc(0);
    sock.on('data', data => {
      buf = Buffer.concat([buf, data]);
      while (buf.length) {
        if (buf[0] === 0x24) {
          if (buf.length < 4) return; const len = buf.readUInt16BE(2); if (buf.length < 4 + len) return;
          if (state.role === 'publisher') forward(buf[1], buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len); continue;
        }
        const end = buf.indexOf('\r\n\r\n'); if (end < 0) return;
        const lines = buf.subarray(0, end).toString().split('\r\n'), [method, uri] = lines[0].split(' ');
        const headers = Object.fromEntries(lines.slice(1).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
        const length = Number(headers['content-length'] || 0); if (buf.length < end + 4 + length) return;
        const body = buf.subarray(end + 4, end + 4 + length); buf = buf.subarray(end + 4 + length);
        handle(sock, state, { method, uri, headers, body });
      }
    });
    const gone = () => { players.delete(state); if (publisher === sock) { publisher = null; sdp = null; pubChannels.clear(); for (const p of players) p.sock.destroy(); } };
    sock.on('close', gone); sock.on('error', gone);
  });
  const listen = () => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  return {
    stats, listen,
    get publishing() { return !!sdp; },
    get playing() { return [...players].filter(p => p.playing).length; },
    dropPlayers() { for (const p of players) p.sock.destroy(); },
    close() { for (const p of players) p.sock.destroy(); publisher?.destroy(); server.close(); try { udp.close(); } catch { /* já fechado */ } },
  };
}
module.exports = { createRtspServer };
