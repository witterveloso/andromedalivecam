'use strict';
// Simulador de câmera PTZ com VISCA sobre IP (para a suíte, sem câmera de verdade): recebe os pacotes, guarda cada comando
// byte a byte, responde ACK e "completado" como a câmera, responde às perguntas de posição e guarda as posições gravadas.
// sony: UDP com o cabeçalho de 8 bytes; udp: VISCA puro (porta 1259 nas câmeras reais).
const dgram = require('node:dgram');

function createViscaSim({ protocol = 'sony', silent = false } = {}) {
  const sock = dgram.createSocket('udp4'), log = [], presets = new Map();
  const cam = { pan: 0, tilt: 0, zoom: 0, vPan: 0, vTilt: 0, vZoom: 0, at: Date.now(), resets: 0 };
  const advance = () => { const now = Date.now(), dt = (now - cam.at) / 1000; cam.at = now; cam.pan += cam.vPan * dt; cam.tilt += cam.vTilt * dt; cam.zoom = Math.min(0x4000, Math.max(0, cam.zoom + cam.vZoom * dt)); };
  const nib = (v, n) => { const out = []; v = v & 0xffff; for (let i = n - 1; i >= 0; i--) out.push((v >> (i * 4)) & 0x0f); return out; };
  function reply(rinfo, seq, payload) {
    if (silent) return;
    let pkt = Buffer.from(payload);
    if (protocol === 'sony') { const h = Buffer.alloc(8); h.writeUInt16BE(0x0111, 0); h.writeUInt16BE(pkt.length, 2); h.writeUInt32BE(seq >>> 0, 4); pkt = Buffer.concat([h, pkt]); }
    sock.send(pkt, rinfo.port, rinfo.address);
  }
  sock.on('message', (msg, rinfo) => {
    let payload = msg, seq = 0, type = null;
    if (protocol === 'sony') {
      type = msg.readUInt16BE(0); seq = msg.readUInt32BE(4); payload = msg.subarray(8, 8 + msg.readUInt16BE(2));
      if (type === 0x0200) { cam.resets++; log.push({ type, seq, bytes: [...payload], header: [...msg.subarray(0, 8)], at: Date.now() }); if (!silent) { const h = Buffer.alloc(8); h.writeUInt16BE(0x0201, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(seq, 4); sock.send(Buffer.concat([h, Buffer.from([0x01])]), rinfo.port, rinfo.address); } return; }
    }
    const b = [...payload]; log.push({ type, seq, bytes: b, header: protocol === 'sony' ? [...msg.subarray(0, 8)] : null, at: Date.now() }); advance();
    if (b[1] === 0x09) { // pergunta
      if (b[2] === 0x06 && b[3] === 0x12) reply(rinfo, seq, [0x90, 0x50, ...nib(Math.round(cam.pan), 4), ...nib(Math.round(cam.tilt), 4), 0xff]);
      else if (b[2] === 0x04 && b[3] === 0x47) reply(rinfo, seq, [0x90, 0x50, ...nib(Math.round(cam.zoom), 4), 0xff]);
      else reply(rinfo, seq, [0x90, 0x60, 0x02, 0xff]);
      return;
    }
    if (b[2] === 0x06 && b[3] === 0x01 && b.length === 9) { // girar e inclinar
      cam.vPan = b[6] === 0x01 ? -b[4] * 20 : b[6] === 0x02 ? b[4] * 20 : 0; cam.vTilt = b[7] === 0x01 ? b[5] * 20 : b[7] === 0x02 ? -b[5] * 20 : 0;
    } else if (b[2] === 0x04 && b[3] === 0x07) cam.vZoom = (b[4] & 0xf0) === 0x20 ? ((b[4] & 7) + 1) * 400 : (b[4] & 0xf0) === 0x30 ? -((b[4] & 7) + 1) * 400 : 0;
    else if (b[2] === 0x04 && b[3] === 0x3f) { if (b[4] === 0x01) presets.set(b[5], { pan: cam.pan, tilt: cam.tilt, zoom: cam.zoom }); else if (b[4] === 0x02 && presets.has(b[5])) Object.assign(cam, presets.get(b[5]), { vPan: 0, vTilt: 0, vZoom: 0 }); else if (b[4] === 0x00) presets.delete(b[5]); }
    reply(rinfo, seq, [0x90, 0x41, 0xff]); reply(rinfo, seq, [0x90, 0x51, 0xff]);
  });
  return {
    log, cam, presets,
    listen: () => new Promise(resolve => sock.bind(0, '127.0.0.1', () => resolve(sock.address().port))),
    commands: () => log.filter(e => e.type !== 0x0200).map(e => e.bytes),
    hex: () => log.filter(e => e.type !== 0x0200).map(e => Buffer.from(e.bytes).toString('hex')),
    clear: () => { log.length = 0; },
    close: () => new Promise(resolve => sock.close(resolve)),
  };
}

module.exports = { createViscaSim };
