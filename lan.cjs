'use strict';
const net = require('node:net');
/*
 * Modo Rede local e conexão direta Andrômeda: a mesa abre um endereço HTTPS no IP do computador (porta 3443),
 * com certificado próprio gerado na primeira vez. O celular no mesmo Wi-Fi abre
 * https://IP:3443/cam/ sem internet e sem Tailscale. Como o certificado não é de uma
 * autoridade pública, o celular avisa uma vez e o operador confirma.
 */
const fs = require('node:fs'), https = require('node:https'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');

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

async function certificateFor(dataDir, addresses) {
  const file = path.join(dataDir, 'certificado-rede-local.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const x509 = new crypto.X509Certificate(saved.cert);
    // IPv6 aparece no certificado por extenso e em maiúsculas (2001:DB8:0:0:0:0:0:10): compara pela forma normalizada.
    const sans = String(x509.subjectAltName || '').split(/,\s*/).map(x => x.startsWith('IP Address:') ? 'IP:' + normIp(x.slice(11)) : x);
    const covers = addresses.every(a => sans.includes(net.isIP(a) ? 'IP:' + normIp(a) : 'DNS:' + a));
    if (covers && Date.parse(x509.validTo) - Date.now() > 30 * 86400000) return saved;
  } catch { /* gera um novo */ }
  const selfsigned = require('selfsigned');
  const altNames = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...addresses.map(a => net.isIP(a) ? { type: 7, ip: a } : { type: 2, value: a })];
  const pem = await selfsigned.generate([{ name: 'commonName', value: 'Andromeda Live (conexao direta)' }, { name: 'organizationName', value: 'Andromeda Live' }], { keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames }] });
  const saved = { key: pem.private, cert: pem.cert, fingerprint: pem.fingerprint };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
  return saved;
}

// Mesmo atendimento do gateway da câmera (páginas, /signal), servido em HTTPS para a rede.
// Conexão direta Andrômeda (modo internet): o mesmo servidor atende pelo IP público da mesa (porta aberta no roteador), com o
// certificado cobrindo também esse IP; handler junta o PONTO no mesmo endereço.
// bind '::' atende IPv4 e IPv6 ao mesmo tempo (o celular no 4G/5G chega pelo IPv6 da mesa, sem servidor). Sem IPv6 no sistema, volta ao IPv4.
async function startLan({ hub, dataDir, address, port = PORT, bind = '::', cover = [], handler = null }) {
  const addresses = [...new Set([address, ...cover, ...lanAddresses().map(a => a.address)].filter(Boolean))];
  const { key, cert, fingerprint } = await certificateFor(dataDir, addresses);
  const server = https.createServer({ key, cert }, (req, res) => { if (handler?.request?.(req, res)) return; hub.gateway.emit('request', req, res); });
  server.on('upgrade', (req, socket, head) => { if (handler?.upgrade?.(req, socket, head)) return; hub.gateway.emit('upgrade', req, socket, head); });
  const listen = host => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolve(); }); });
  try { await listen(bind); } catch (e) { if (bind === '::' && /EAFNOSUPPORT|EADDRNOTAVAIL|EINVAL/.test(e.code || '')) await listen('0.0.0.0'); else throw e; }
  const actual = server.address().port, origin = 'https://' + (net.isIPv6(address) ? '[' + address + ']' : address) + ':' + actual;
  hub.configure(origin + '/');
  return { origin, port: actual, fingerprint, close: () => new Promise(r => server.close(() => r())) };
}

module.exports = { lanAddresses, startLan, certificateFor, normIp, PORT };
