const { test } = require('node:test'), assert = require('node:assert/strict');
const { createBroker } = require('../andromeda-rede.cjs');

// Auditoria 0.37.7: o ponto de encontro (/mqtt) da mesa fica exposto à internet pela conexão direta. O limite de conexões por
// endereço não pode confiar no X-Forwarded-For escrito por quem conecta; só o servidor da empresa (atrás do Caddy) confia nele.
const attempt = (broker, ip, fwd) => { let destroyed = false; const socket = { destroy() { destroyed = true; } };
  const req = { headers: fwd ? { 'x-forwarded-for': fwd } : {}, socket: { remoteAddress: ip } };
  // Sem cabeçalho de WebSocket válido o upgrade não completa; só interessa se o limite recusou (socket.destroy) antes disso.
  try { broker.upgrade(req, Object.assign(socket, { on() {}, write() {}, end() {}, removeListener() {} }), Buffer.alloc(0)); } catch { /* upgrade incompleto */ }
  return destroyed; };

test('mesa: X-Forwarded-For inventado não burla o limite de 120 conexões por minuto por endereço', () => {
  const broker = createBroker();
  try {
    let refused = 0; for (let i = 0; i < 130; i++) if (attempt(broker, '203.0.113.7', '10.0.' + (i >> 8) + '.' + (i & 255))) refused++;
    assert(refused >= 10, 'as tentativas além de 120 foram recusadas mesmo com endereços falsos no cabeçalho (' + refused + ')');
  } finally { broker.close(); }
});

test('servidor da empresa (trustProxy): o limite usa o endereço que o proxy acrescentou (o último da lista)', () => {
  const broker = createBroker({ trustProxy: true });
  try {
    let refused = 0; for (let i = 0; i < 130; i++) if (attempt(broker, '127.0.0.1', '1.2.3.' + (i % 250) + ', 198.51.100.9')) refused++;
    assert(refused >= 10, 'o cliente real (último endereço) foi limitado, apesar do primeiro endereço variar (' + refused + ')');
  } finally { broker.close(); }
});
