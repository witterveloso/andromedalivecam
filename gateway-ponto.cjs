'use strict';
/*
 * Endereço HTTPS da mesa (rede local e conexão direta): entrega só os arquivos comuns que as páginas do PONTO e da mesa remota
 * usam (relay.js, config.js, icon.png) e /health. As páginas do PONTO e da mesa remota e a sinalização deles ficam no
 * directHandler de server.cjs. Não há recepção de câmera de celular.
 */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');

const FILES = { '/cam/relay.js': ['relay.js', 'text/javascript; charset=utf-8'], '/cam/config.js': ['config.js', 'text/javascript; charset=utf-8'], '/cam/icon.png': ['icon.png', 'image/png'] };

function createPontoGateway() {
  const gateway = http.createServer((req, res) => {
    if (req.url === '/health' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"ok":true}'); return; }
    const f = req.method === 'GET' && FILES[req.url.split('?')[0]];
    if (!f) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    fs.createReadStream(path.join(__dirname, 'public', 'cam', f[0])).on('error', () => res.destroy()).pipe(res);
  });
  gateway.on('upgrade', (req, socket) => socket.destroy());
  return { gateway, configure() {}, close() { gateway.close(); } };
}

module.exports = { createPontoGateway };
