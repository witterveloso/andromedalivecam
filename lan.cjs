'use strict';
const net = require('node:net');
/*
 * Modo Rede local e conexão direta Andrômeda: a mesa abre um endereço HTTPS no IP do computador (porta 3443),
 * com certificado próprio gerado na primeira vez. O celular no mesmo Wi-Fi abre
 * https://IP:3443/cam/ sem internet e sem Tailscale. O certificado é assinado pela autoridade da própria mesa
 * (autoridade.cjs): o celular confia nela uma vez e, depois, abre direto, sem aviso (0.45).
 */
const fs = require('node:fs'), http = require('node:http'), https = require('node:https'), autoridade = require('./autoridade.cjs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');

const PORT = Number(process.env.ANDROMEDA_LAN_PORT || 3443);

// Endereços IPv4 da rede local (Wi-Fi e cabo), sem loopback nem faixas de VPN/link-local.
function lanAddresses() {
  const out = [];
  for (const [name, items] of Object.entries(os.networkInterfaces())) for (const item of items || []) {
    if (item.family !== 'IPv4' && item.family !== 4) continue;
    if (item.internal || item.address.startsWith('169.254.')) continue;
    const vpn = /tailscale|zerotier|vpn|vethernet|virtualbox|vmware|docker|wsl/i.test(name);
    out.push({ name, address: item.address, vpn });
  }
  // Endereços de rede local de verdade primeiro (192.168…, 10…, 172.16–31…). Uma placa com IP público (VPN, adaptador virtual de nuvem,
  // ex.: 54.232…) não é o Wi-Fi da mesa: o celular no mesmo Wi-Fi não chega por ela (0.41.2).
  const priv = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return out.sort((a, b) => Number(a.vpn) - Number(b.vpn) || Number(!priv(a.address)) - Number(!priv(b.address)));
}

// Forma única de um IP (IPv6 por extenso, minúsculas) para comparar com o que está no certificado.
function normIp(ip) {
  if (net.isIPv4(ip)) return ip;
  if (!net.isIPv6(ip)) return String(ip).toLowerCase();
  const [head, tail] = ip.toLowerCase().split('::'), a = head ? head.split(':') : [], b = tail !== undefined && tail ? tail.split(':') : [];
  const parts = tail !== undefined ? [...a, ...Array(8 - a.length - b.length).fill('0'), ...b] : a;
  return parts.map(x => parseInt(x, 16).toString(16)).join(':');
}

// Certificado do endereço da mesa, assinado pela autoridade da mesa (autoridade.cjs). Refaz quando um IP novo aparece, quando
// faltam menos de 30 dias ou quando ainda é o certificado avulso de antes da 0.45 (o celular só confia no que a autoridade assina).
async function certificateFor(dataDir, addresses) {
  const file = path.join(dataDir, 'certificado-rede-local.json'), ca = await autoridade.authority(dataDir);
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const x509 = new crypto.X509Certificate(saved.cert);
    // IPv6 aparece no certificado por extenso e em maiúsculas (2001:DB8:0:0:0:0:0:10): compara pela forma normalizada.
    const sans = String(x509.subjectAltName || '').split(/,\s*/).map(x => x.startsWith('IP Address:') ? 'IP:' + normIp(x.slice(11)) : x);
    const covers = addresses.every(a => sans.includes(net.isIP(a) ? 'IP:' + normIp(a) : 'DNS:' + a));
    if (covers && x509.checkIssued(ca.x509) && x509.verify(ca.x509.publicKey) && Date.parse(x509.validTo) - Date.now() > 30 * 86400000) return { ...saved, ca };
  } catch { /* gera um novo */ }
  const pem = await autoridade.serverCertificate(ca, addresses);
  const saved = { key: pem.key, cert: pem.cert, fingerprint: new crypto.X509Certificate(pem.cert).fingerprint256 };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
  return { ...saved, ca };
}

// Convite aberto em http:// na mesma porta (0.45): a página de entrada testa se o celular já confia na autoridade da mesa.
// Se confia, vai direto para a Andrômeda Cam em HTTPS; se não, mostra como instalar (uma vez por celular). Em HTTP só saem
// essa página e o certificado público da autoridade: nada da câmera, do sinal ou da mesa passa sem HTTPS.
const ENTRY_PAGE = path.join(__dirname, 'public', 'cam-entrar.html');
function entryHandler(ca) {
  const page = () => fs.readFileSync(ENTRY_PAGE, 'utf8').replaceAll('{{ID}}', ca.id).replaceAll('{{FP}}', autoridade.caFingerprint(ca).replace(/:/g, '').slice(0, 16).match(/.{4}/g).join(' '));
  return (req, res) => {
    const url = (req.url || '/').split('?')[0], head = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, head).end(); return; }
    if (url === '/andromeda-ca.mobileconfig') { res.writeHead(200, { ...head, 'Content-Type': 'application/x-apple-aspen-config', 'Content-Disposition': 'attachment; filename="Andromeda-Live-' + ca.id + '.mobileconfig"' }).end(autoridade.mobileconfig(ca)); return; }
    if (url === '/andromeda-ca.crt') { res.writeHead(200, { ...head, 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="Andromeda-Live-' + ca.id + '.crt"' }).end(autoridade.caDer(ca)); return; }
    res.writeHead(200, { ...head, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src https:; img-src data:" }).end(req.method === 'HEAD' ? undefined : page());
  };
}

// Mesmo atendimento do gateway da câmera (páginas, /signal), servido em HTTPS para a rede.
// Conexão direta Andrômeda (modo internet): o mesmo servidor atende pelo IP público da mesa (porta aberta no roteador), com o
// certificado cobrindo também esse IP; handler junta o PONTO no mesmo endereço.
// bind '::' atende IPv4 e IPv6 ao mesmo tempo (o celular no 4G/5G chega pelo IPv6 da mesa, sem servidor). Sem IPv6 no sistema, volta ao IPv4.
async function startLan({ hub, dataDir, address, port = PORT, bind = '::', cover = [], handler = null }) {
  const addresses = [...new Set([address, ...cover, ...lanAddresses().map(a => a.address)].filter(Boolean))];
  const { key, cert, fingerprint, ca } = await certificateFor(dataDir, addresses);
  // A cadeia leva a autoridade junto. /andromeda-ok responde à página de entrada (http) só quando o celular já confia nela.
  const tlsServer = https.createServer({ key, cert: cert.trim() + '\n' + ca.cert }, (req, res) => {
    if ((req.url || '').split('?')[0] === '/andromeda-ok') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(); return; }
    if (handler?.request?.(req, res)) return; hub.gateway.emit('request', req, res); });
  tlsServer.on('upgrade', (req, socket, head) => { if (handler?.upgrade?.(req, socket, head)) return; hub.gateway.emit('upgrade', req, socket, head); });
  const plain = http.createServer(entryHandler(ca));
  // Uma porta só (3443, a mesma aberta no roteador): conexão que começa com TLS vai para o HTTPS; o resto é o convite em http.
  const server = net.createServer(socket => {
    socket.setTimeout(20000, () => socket.destroy()); socket.on('error', () => socket.destroy());
    socket.once('data', buf => { socket.pause(); socket.setTimeout(0); socket.unshift(buf); (buf[0] === 0x16 ? tlsServer : plain).emit('connection', socket); process.nextTick(() => socket.resume()); });
  });
  const listen = host => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolve(); }); });
  try { await listen(bind); } catch (e) { if (bind === '::' && /EAFNOSUPPORT|EADDRNOTAVAIL|EINVAL/.test(e.code || '')) await listen('0.0.0.0'); else throw e; }
  const actual = server.address().port, origin = 'https://' + (net.isIPv6(address) ? '[' + address + ']' : address) + ':' + actual;
  hub.configure(origin + '/');
  return { origin, entry: origin.replace(/^https:/, 'http:'), port: actual, fingerprint, caId: ca.id, close: () => new Promise(r => { server.close(() => r()); tlsServer.closeAllConnections?.(); plain.closeAllConnections?.(); }) };
}

module.exports = { lanAddresses, startLan, certificateFor, normIp, PORT };
