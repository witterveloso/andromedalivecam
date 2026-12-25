'use strict';
/*
 * PTZ (0.58): a mesa move câmeras PTZ de rede pelo VISCA sobre IP.
 *
 * A imagem da PTZ continua chegando pelo RTSP (receiver.cjs). Os comandos fazem o caminho contrário: a mesa (navegador) não
 * consegue mandar pacotes UDP, então manda ao serviço local (rotas /api/ptz/*, com o token da sessão) e este módulo fala com
 * a câmera. Duas variantes do VISCA sobre IP:
 *   sony: UDP 52381, com o cabeçalho de 8 bytes da Sony (tipo, tamanho e número de sequência). Sony e muitas outras marcas.
 *   udp:  UDP 1259, o VISCA puro, sem cabeçalho. PTZOptics e muitas marcas chinesas.
 *
 * Segurança do movimento: girar, inclinar, zoom e foco são movimentos CONTÍNUOS (a câmera anda até receber PARAR). A mesa
 * repete o comando enquanto o operador segura o joystick; se o serviço ficar mais de meio segundo sem ouvir a mesa no meio
 * de um movimento (mesa travada, aba fechada), ele manda PARAR sozinho. O PARAR sai duas vezes (o UDP pode perder pacote).
 * O VISCA não tem senha: o serviço só fala com o IP configurado e só aceita comandos da mesa que tem o token.
 */
const dgram = require('node:dgram'), net = require('node:net');

const PROTOCOLS = {
  sony: { label: 'VISCA sobre IP (Sony, porta 52381)', port: 52381, header: true },
  udp: { label: 'VISCA UDP (porta 1259)', port: 1259, header: false },
};
const PAN_MAX = 0x18, TILT_MAX = 0x14, PRESETS = 16;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

/* ---------- comandos VISCA (câmera no endereço 1: 0x81) ---------- */
const visca = {
  // Girar e inclinar: pan e tilt de −1 a 1 (tilt positivo = para cima). Zero num eixo para aquele eixo.
  drive(pan, tilt) {
    const p = Math.abs(pan) < 0.02 ? 0 : pan, t = Math.abs(tilt) < 0.02 ? 0 : tilt;
    const vv = p ? clamp(Math.round(1 + Math.abs(p) * (PAN_MAX - 1)), 1, PAN_MAX) : 1, ww = t ? clamp(Math.round(1 + Math.abs(t) * (TILT_MAX - 1)), 1, TILT_MAX) : 1;
    return Buffer.from([0x81, 0x01, 0x06, 0x01, vv, ww, p < 0 ? 0x01 : p > 0 ? 0x02 : 0x03, t > 0 ? 0x01 : t < 0 ? 0x02 : 0x03, 0xff]);
  },
  stop: () => Buffer.from([0x81, 0x01, 0x06, 0x01, 0x01, 0x01, 0x03, 0x03, 0xff]),
  // Zoom contínuo: z de −1 (abrir) a 1 (fechar), velocidade 0 a 7. Zero para.
  zoom(z) { if (Math.abs(z) < 0.02) return Buffer.from([0x81, 0x01, 0x04, 0x07, 0x00, 0xff]); const p = clamp(Math.round(Math.abs(z) * 7), 0, 7); return Buffer.from([0x81, 0x01, 0x04, 0x07, (z > 0 ? 0x20 : 0x30) | p, 0xff]); },
  // Foco contínuo: f de −1 (perto) a 1 (longe). Zero para.
  focus(f) { if (Math.abs(f) < 0.02) return Buffer.from([0x81, 0x01, 0x04, 0x08, 0x00, 0xff]); const p = clamp(Math.round(Math.abs(f) * 7), 0, 7); return Buffer.from([0x81, 0x01, 0x04, 0x08, (f > 0 ? 0x20 : 0x30) | p, 0xff]); },
  focusMode: mode => Buffer.from([0x81, 0x01, 0x04, 0x38, mode === 'manual' ? 0x03 : 0x02, 0xff]),
  onePush: () => Buffer.from([0x81, 0x01, 0x04, 0x18, 0x01, 0xff]),
  presetSave: n => Buffer.from([0x81, 0x01, 0x04, 0x3f, 0x01, n, 0xff]),
  presetRecall: n => Buffer.from([0x81, 0x01, 0x04, 0x3f, 0x02, n, 0xff]),
  presetReset: n => Buffer.from([0x81, 0x01, 0x04, 0x3f, 0x00, n, 0xff]),
  // Velocidade de chegada à posição: cada família de câmera tem o seu comando (confirmar no modelo real).
  presetSpeed: (protocol, n, speed) => protocol === 'sony' ? Buffer.from([0x81, 0x01, 0x7e, 0x01, 0x0b, n, speed, 0xff]) : Buffer.from([0x81, 0x01, 0x06, 0x01, speed, 0xff]),
  home: () => Buffer.from([0x81, 0x01, 0x06, 0x04, 0xff]),
  panTiltInquiry: () => Buffer.from([0x81, 0x09, 0x06, 0x12, 0xff]),
  zoomInquiry: () => Buffer.from([0x81, 0x09, 0x04, 0x47, 0xff]),
};
// "Chegar em" (segundos) vira a velocidade VISCA de chegada (1 a 0x18). Aproximado: o tempo real depende da distância e do modelo.
const glideSpeed = seconds => { const s = num(seconds); return s <= 0 ? 0x18 : s <= 1 ? 0x14 : s <= 2 ? 0x0c : s <= 3 ? 0x08 : 0x04; };
const nibbles = (buf, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 4) | (buf[at + i] & 0x0f); return v; };
const signed16 = v => (v & 0x8000 ? v - 0x10000 : v);

// Cabeçalho Sony: tipo (2 bytes), tamanho (2), sequência (4).
const SONY = { command: 0x0100, inquiry: 0x0110, reply: 0x0111, control: 0x0200, controlReply: 0x0201 };
function sonyPacket(type, seq, payload) { const h = Buffer.alloc(8); h.writeUInt16BE(type, 0); h.writeUInt16BE(payload.length, 2); h.writeUInt32BE(seq >>> 0, 4); return Buffer.concat([h, payload]); }

function validHost(host) {
  const h = String(host || '').trim();
  if (net.isIPv4(h)) return h;
  if (/^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?)*$/i.test(h) && h.length <= 253) return h;
  return null;
}

/* ---------- uma câmera ---------- */
function createLink({ host, port, protocol, socket: makeSocket = () => dgram.createSocket('udp4'), onReply = () => {} }) {
  const proto = PROTOCOLS[protocol]; let seq = 0, closed = false;
  const sock = makeSocket(); const inquiries = []; let lastReplyAt = 0, replies = 0, errors = 0;
  sock.on('error', () => {});
  sock.on('message', (msg, rinfo) => {
    if (rinfo && rinfo.address !== host && !(host === 'localhost' && rinfo.address === '127.0.0.1')) return; // só a câmera configurada
    let payload = msg;
    if (proto.header) { if (msg.length < 8) return; const type = msg.readUInt16BE(0); if (type === SONY.controlReply) { lastReplyAt = Date.now(); replies++; return; } payload = msg.subarray(8, 8 + msg.readUInt16BE(2)); }
    // Um datagrama pode trazer mais de uma resposta (ACK + completado).
    let start = 0; for (let i = 0; i < payload.length; i++) if (payload[i] === 0xff) { handle(payload.subarray(start, i + 1)); start = i + 1; }
  });
  function handle(r) {
    if (r.length < 3 || (r[0] & 0xf0) !== 0x90) return;
    lastReplyAt = Date.now(); replies++;
    const kind = r[1] & 0xf0;
    if (kind === 0x60) { errors++; onReply({ type: 'error', code: r[2] }); if (inquiries.length && (r[2] === 0x02 || r[2] === 0x41)) { const i = inquiries.shift(); clearTimeout(i.timer); i.resolve(null); } return; } // pergunta que a câmera não entende
    if (kind === 0x50 && r.length > 3 && inquiries.length) { const i = inquiries.shift(); clearTimeout(i.timer); i.resolve(i.parse(r)); return; }
    onReply({ type: kind === 0x40 ? 'ack' : 'done' });
  }
  const raw = (packet) => new Promise(resolve => { if (closed) return resolve(false); sock.send(packet, port, host, err => resolve(!err)); });
  const send = payload => raw(proto.header ? sonyPacket(SONY.command, ++seq, payload) : payload);
  function inquire(payload, parse, ms = 400) {
    return new Promise(resolve => {
      if (closed) return resolve(null);
      const item = { parse, resolve, timer: setTimeout(() => { const k = inquiries.indexOf(item); if (k >= 0) inquiries.splice(k, 1); resolve(null); }, ms) };
      inquiries.push(item); raw(proto.header ? sonyPacket(SONY.inquiry, ++seq, payload) : payload);
    });
  }
  // A Sony pede para zerar a sequência antes do primeiro comando.
  const reset = () => { if (proto.header) { seq = 0; return raw(sonyPacket(SONY.control, 0, Buffer.from([0x01]))); } return Promise.resolve(true); };
  return {
    send, inquire, reset,
    position: async () => {
      const pt = await inquire(visca.panTiltInquiry(), r => (r.length >= 11 ? { pan: signed16(nibbles(r, 2, 4)), tilt: signed16(nibbles(r, 6, 4)) } : null));
      const z = await inquire(visca.zoomInquiry(), r => (r.length >= 7 ? nibbles(r, 2, 4) : null));
      return pt || z !== null ? { pan: pt?.pan ?? null, tilt: pt?.tilt ?? null, zoom: z, at: Date.now() } : null;
    },
    info: () => ({ lastReplyAt, replies, errors }),
    close() { closed = true; for (const i of inquiries.splice(0)) { clearTimeout(i.timer); i.resolve(null); } try { sock.close(); } catch { /* já fechado */ } },
  };
}

/* ---------- as câmeras da mesa (uma por canal) ---------- */
function createPtz({ socket, onEvent = () => {}, watchdogMs = 500, resendMs = 300, stopRepeatMs = 80 } = {}) {
  const cams = new Map();
  const ev = (level, code, message, data) => { try { onEvent(level, code, message, data); } catch { /* registro opcional */ } };
  const slotOf = v => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 9) throw Error('Canal deve estar entre 1 e 10'); return n; };
  const camOf = v => { const c = cams.get(slotOf(v)); if (!c) throw Error('CAM ' + (slotOf(v) + 1) + ' não tem controle PTZ ligado.'); return c; };

  function stopNow(c, reason) {
    const wasMoving = c.moving;
    c.want = { pan: 0, tilt: 0, zoom: 0, focus: 0 }; c.sent = { drive: null, zoom: null, focus: null }; c.moving = false;
    const burst = () => { c.link.send(visca.stop()); c.link.send(visca.zoom(0)); c.link.send(visca.focus(0)); };
    burst(); clearTimeout(c.stopTimer); c.stopTimer = setTimeout(burst, stopRepeatMs); // de novo: o UDP pode perder o primeiro
    if (reason && wasMoving) ev('warn', 'ptz-parar-automatico', 'CAM ' + (c.slot + 1) + ': ' + reason, {});
  }
  function apply(c, force) {
    const w = c.want, now = Date.now(), drive = visca.drive(w.pan, w.tilt), zoom = visca.zoom(w.zoom), focus = visca.focus(w.focus);
    const stale = now - c.sentAt > resendMs;
    if (force || stale || !c.sent.drive || !drive.equals(c.sent.drive)) { c.link.send(drive); c.sent.drive = drive; }
    if (force || stale || !c.sent.zoom || !zoom.equals(c.sent.zoom)) { c.link.send(zoom); c.sent.zoom = zoom; }
    if (c.focusManual && (force || stale || !c.sent.focus || !focus.equals(c.sent.focus))) { c.link.send(focus); c.sent.focus = focus; }
    if (stale || force) c.sentAt = now;
    c.moving = !!(w.pan || w.tilt || w.zoom || w.focus);
  }
  // PARAR automático: a mesa sumiu no meio de um movimento.
  const watchdog = setInterval(() => { const now = Date.now(); for (const c of cams.values()) if (c.moving && now - c.heardAt > watchdogMs) stopNow(c, 'a mesa parou de mandar comandos no meio de um movimento; a câmera foi parada.'); }, Math.max(20, Math.min(100, watchdogMs / 5)));
  watchdog.unref?.();

  async function connect(input) {
    const slot = slotOf(input.slot), protocol = String(input.protocol || '');
    const old = cams.get(slot); if (old) { stopNow(old); old.link.close(); cams.delete(slot); }
    if (!protocol || protocol === 'nenhum' || protocol === 'none') { ev('info', 'ptz-desligado', 'CAM ' + (slot + 1) + ': controle PTZ desligado', {}); return { slot, protocol: 'nenhum', connected: false }; }
    if (!PROTOCOLS[protocol]) throw Error('Controle PTZ desconhecido: escolha VISCA sobre IP.');
    const host = validHost(input.host); if (!host) throw Error('Informe o IP da câmera (exemplo: 192.168.0.20).');
    const port = input.port === undefined || input.port === '' ? PROTOCOLS[protocol].port : Number(input.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Porta inválida: use um número de 1 a 65535.');
    const c = { slot, protocol, host, port, want: { pan: 0, tilt: 0, zoom: 0, focus: 0 }, sent: { drive: null, zoom: null, focus: null }, sentAt: 0, heardAt: Date.now(), moving: false, focusManual: false, stopTimer: null, last: null, connectedAt: Date.now() };
    c.link = createLink({ host, port, protocol, socket, onReply: r => { if (r.type === 'error') c.lastError = r.code; } });
    cams.set(slot, c); await c.link.reset(); // nenhum movimento ao conectar: o controle só age quando o operador mexe
    ev('info', 'ptz-conectado', 'CAM ' + (slot + 1) + ': controle PTZ ' + PROTOCOLS[protocol].label + ' em ' + host + ':' + port, {});
    return state(slot);
  }
  function move(input) {
    const c = camOf(input.slot); c.heardAt = Date.now();
    for (const k of ['pan', 'tilt', 'zoom', 'focus']) if (input[k] !== undefined) c.want[k] = clamp(num(input[k]), -1, 1);
    if (input.focusMode) { c.focusManual = input.focusMode === 'manual'; c.link.send(visca.focusMode(input.focusMode)); if (!c.focusManual) c.want.focus = 0; }
    if (input.onePush) c.link.send(visca.onePush());
    if (!c.focusManual) c.want.focus = 0; // foco contínuo só no MANUAL
    if (!c.want.pan && !c.want.tilt && !c.want.zoom && !c.want.focus && c.moving) { stopNow(c); return state(c.slot); }
    apply(c); return state(c.slot);
  }
  function stop(input) {
    const list = input?.slot === undefined || input?.slot === 'all' ? [...cams.values()] : [camOf(input.slot)];
    for (const c of list) { c.heardAt = Date.now(); stopNow(c); }
    return { stopped: list.map(c => c.slot) };
  }
  async function preset(input) {
    const c = camOf(input.slot), n = Number(input.n), action = String(input.action || input.acao || 'chamar');
    if (action === 'ler') { const p = await c.link.position(); if (p) c.last = p; return { slot: c.slot, position: p }; }
    if (!Number.isInteger(n) || n < 0 || n >= PRESETS) throw Error('Posição deve estar entre 1 e ' + PRESETS + '.');
    stopNow(c);
    if (action === 'gravar') await c.link.send(visca.presetSave(n));
    else if (action === 'apagar') await c.link.send(visca.presetReset(n));
    else if (action === 'chamar') { await c.link.send(visca.presetSpeed(c.protocol, n, glideSpeed(input.seconds))); await c.link.send(visca.presetRecall(n)); }
    else throw Error('Ação de posição desconhecida.');
    return { slot: c.slot, n, action };
  }
  // Testar movimento: gira um pouco para a direita, para, volta. Diz se a câmera respondeu ao VISCA.
  async function test(input) {
    const c = camOf(input.slot), before = c.link.info().replies, wait = ms => new Promise(r => setTimeout(r, ms));
    const at = await c.link.position(); if (at) c.last = at;
    c.heardAt = Date.now(); c.want = { pan: 0.3, tilt: 0, zoom: 0, focus: 0 }; apply(c, true);
    await wait(450); stopNow(c); await wait(250);
    c.heardAt = Date.now(); c.want = { pan: -0.3, tilt: 0, zoom: 0, focus: 0 }; apply(c, true);
    await wait(450); stopNow(c); await wait(200);
    const answered = c.link.info().replies > before;
    ev(answered ? 'info' : 'warn', answered ? 'ptz-teste-ok' : 'ptz-sem-resposta', 'CAM ' + (c.slot + 1) + (answered ? ': a câmera respondeu ao teste de movimento' : ': a câmera não respondeu ao VISCA'), {});
    return { ...state(c.slot), answered, position: at };
  }
  function state(slot) {
    const c = cams.get(slot); if (!c) return { slot, protocol: 'nenhum', connected: false };
    const info = c.link.info();
    return { slot, protocol: c.protocol, label: PROTOCOLS[c.protocol].label, host: c.host, port: c.port, connected: true, answering: info.replies > 0 && Date.now() - info.lastReplyAt < 15000, replies: info.replies, moving: c.moving, focusMode: c.focusManual ? 'manual' : 'auto', position: c.last };
  }
  const status = () => ({ cameras: [...cams.keys()].sort((a, b) => a - b).map(state), protocols: Object.fromEntries(Object.entries(PROTOCOLS).map(([k, v]) => [k, { label: v.label, port: v.port }])) });
  // Rotas: /api/ptz/conectar, /mover, /parar, /posicao, /estado e /testar.
  const routes = { conectar: m => (m.test ? connect(m).then(() => test(m)) : connect(m)), mover: move, parar: stop, posicao: preset, estado: status, testar: test };
  return {
    connect, move, stop, preset, test, state, status, routes: Object.keys(routes),
    handle: (route, body) => { const fn = routes[route]; if (!fn) throw Error('Rota PTZ desconhecida.'); return fn(body || {}); },
    disconnect(slot) { const c = cams.get(slotOf(slot)); if (!c) return; stopNow(c); setTimeout(() => c.link.close(), stopRepeatMs + 20); cams.delete(c.slot); },
    close() { clearInterval(watchdog); for (const c of cams.values()) { try { c.link.send(visca.stop()); c.link.send(visca.zoom(0)); } catch { /* fechando */ } clearTimeout(c.stopTimer); setTimeout(() => c.link.close(), 30); } cams.clear(); },
  };
}

module.exports = { createPtz, createLink, visca, sonyPacket, glideSpeed, validHost, PROTOCOLS, SONY };
