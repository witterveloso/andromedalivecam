'use strict';
/*
 * Rede Andrômeda: o caminho da imagem das câmeras até a mesa no Wi-Fi, 4G e 5G. 100% tecnologia Andrômeda, sem terceiros.
 *
 * No 4G/5G o celular fica atrás do endereço compartilhado da operadora (CGNAT) e a mesa atrás do roteador: sem um ponto com
 * endereço público, a imagem não chega. Esse ponto é a PRÓPRIA MESA:
 *  - retransmissão Andrômeda (andromeda-turn.cjs, código nosso): STUN e TURN na porta 3478 UDP/TCP;
 *  - conexão direta Andrômeda (lan.cjs): o app da câmera, o tally e o intercom em HTTPS na porta 3443;
 *  - o roteador abre as portas sozinho (upnp.cjs: UPnP, NAT-PMP, até dois roteadores em cascata) e a mesa descobre o IP
 *    público. Credenciais temporárias de 24 h, assinadas com um segredo que nunca sai deste computador.
 * Servidor da Rede Andrômeda da empresa (andromeda-rede.cjs, o mesmo código, num servidor da empresa): soma-se à mesa quando
 * configurado (mesa atrás de CGNAT). Nenhum serviço de terceiros: sem Cloudflare, sem Google, sem servidores MQTT públicos.
 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { createTurnServer, credentials, localAddresses, routeAddress, isCgnatIp, isLanIp } = require('./andromeda-turn.cjs');
const upnp = require('./upnp.cjs');

// STUN público (0.45.1): celular e mesa em redes diferentes (outro Wi-Fi, 4G, 5G) descobrem o próprio endereço e a imagem vai
// direto entre eles, sem abrir porta no roteador. Só endereço passa por aqui, nunca imagem nem som. A retransmissão Andrômeda
// da mesa (porta 3478) continua junto para as redes que não deixam ligar direto (CGNAT do 5G).
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

function cleanUrls(list) {
  // Porta 53 é bloqueada pelos navegadores.
  return (Array.isArray(list) ? list : [list]).map(String).filter(u => /^(stun|turns?):/.test(u) && !/:53(\?|$)/.test(u));
}
function normalize(iceServers) {
  const list = Array.isArray(iceServers) ? iceServers : iceServers ? [iceServers] : [];
  return list.map(s => ({ urls: cleanUrls(s.urls), ...(s.username ? { username: String(s.username), credential: String(s.credential || '') } : {}) })).filter(s => s.urls.length);
}
// Configurações antigas de retransmissão de terceiros (Cloudflare, TURN avulso): apagadas do disco na primeira abertura.
const THIRD_PARTY_KEYS = ['cloudflare', 'custom', 'keyId', 'token', 'urls', 'username', 'credential'];

function tcpReachDefault(host, port, ms) {
  return new Promise(resolve => { const sock = require('node:net').connect({ host, port }); const end = ok => { sock.destroy(); resolve(ok); }; sock.setTimeout(ms, () => end(false)); sock.once('connect', () => end(true)); sock.once('error', () => end(false)); });
}
// IPv6 global desta mesa (2000::/3), fora de placas virtuais/VPN. No IPv6 não existe CGNAT: o celular no 4G/5G (as operadoras do
// Brasil entregam IPv6) pode chegar direto na mesa, sem servidor — só o firewall do roteador decide.
// O Windows tem vários IPv6 ao mesmo tempo (o fixo e os temporários, que trocam sozinhos). A mesa fica no mesmo endereço enquanto
// ele existir (prefer) e, entre os outros, escolhe sempre o mesmo: trocar de endereço reinicia a conexão das câmeras e o certificado.
function globalIPv6(prefer = '') {
  const list = [];
  for (const [name, items] of Object.entries(require('node:os').networkInterfaces())) {
    if (/tailscale|zerotier|vpn|vethernet|virtualbox|vmware|docker|wsl|teredo|isatap/i.test(name)) continue;
    for (const it of items || []) if ((it.family === 'IPv6' || it.family === 6) && !it.internal && /^[23][0-9a-f]{3}:/i.test(it.address) && !/^2001:0?:/i.test(it.address) && !/^2002:/i.test(it.address)) list.push(it.address);
  }
  if (prefer && list.includes(prefer)) return prefer;
  return list.sort()[0] || '';
}

// Nome desta mesa no servidor da empresa (ANDROMEDA_MESA_ID no mesa-cloud.env): o contador de uso do servidor soma por mesa.
const mesaId = () => String(process.env.ANDROMEDA_MESA_ID || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'camera';

function createTurn({ tcpReach = tcpReachDefault, dataDir, onEvent = () => {}, port = Number(process.env.ANDROMEDA_TURN_PORT || 3478), openPorts = upnp.openPorts, openPinhole = upnp.openPinhole, closePorts = upnp.closePorts, ipv6 = globalIPv6, lan = null, watchMs = 10000, renewMs = 25 * 60000,
  directPort = 0, // porta TCP da conexão direta Andrômeda (HTTPS do app da câmera), aberta no roteador junto com a retransmissão
  network = process.env.ANDROMEDA_TURN_URLS && process.env.ANDROMEDA_TURN_SECRET ? { urls: cleanUrls(process.env.ANDROMEDA_TURN_URLS.split(',')), secret: process.env.ANDROMEDA_TURN_SECRET } : null } = {}) {
  // Servidor da Rede Andrômeda da empresa (mesa-cloud.env): soma-se à retransmissão desta mesa como reserva
  // (mesa atrás de CGNAT). Credenciais temporárias geradas aqui com o segredo da rede.
  const networkServers = () => {
    if (!network?.urls?.length || !network.secret) return [];
    const c = credentials(network.secret, { ttl: 24 * 3600, id: mesaId() }), hosts = [...new Set(network.urls.map(u => /^turns?:([^?]+)/.exec(u)?.[1]).filter(Boolean))];
    return [{ urls: hosts.map(h => 'stun:' + h) }, { urls: network.urls, username: c.username, credential: c.credential }];
  };
  const file = path.join(dataDir, 'turn.json');
  // Segredo da retransmissão desta mesa: gerado uma vez, guardado só aqui (as câmeras recebem credenciais temporárias).
  // Endereço público informado pelo operador (IP ou nome fixo/DDNS), para roteador sem UPnP: as portas são liberadas à mão no roteador.
  const validHost = v => { v = String(v || '').trim().toLowerCase(); if (!v || v.length > 253 || /[\s/:@?#]/.test(v)) return ''; if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return v.split('.').every(n => +n <= 255) && !isLanIp(v) && !isCgnatIp(v) && v !== '0.0.0.0' ? v : ''; return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(v) ? v : ''; };
  let manualHost = '', manualCheck = null;
  let secret = '', purged = false;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    secret = saved?.secret || ''; manualHost = validHost(saved?.publicHost) || '';
    purged = THIRD_PARTY_KEYS.some(k => saved?.[k] != null) || !!(saved?.provider && saved.provider !== 'andromeda');
  } catch { /* primeiro uso */ }
  const persist = () => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ provider: 'andromeda', secret, ...(manualHost ? { publicHost: manualHost } : {}) }), { mode: 0o600 }); };
  const fresh = !/^[0-9a-f]{64}$/.test(secret);
  if (fresh) secret = crypto.randomBytes(32).toString('hex');
  if (fresh || purged) { try { persist(); } catch { /* só nesta sessão */ } }
  if (purged) setTimeout(() => onEvent('info', 'rede-so-andromeda', 'Caminho das câmeras 100% Andrômeda: configurações antigas de terceiros (Cloudflare, TURN avulso) apagadas deste computador.'), 0);
  const own = { server: null, port: 0, lan: '', lans: [], router: null, error: '' }; // Rede Andrômeda nesta mesa
  // Endereços desta mesa, o da rota padrão primeiro (cabo ou Wi-Fi, o que estiver levando à internet). Refeito a cada
  // 10 s: trocar do Wi-Fi para o cabo com o programa aberto não deixa as câmeras apontando para o endereço antigo.
  const addresses = async () => lan ? [lan()] : [...new Set([await routeAddress(), ...localAddresses()].filter(Boolean))];
  let watch = null;
  // Portas que o roteador precisa abrir: retransmissão (UDP e TCP) e, se houver, a conexão direta (TCP).
  const routerPorts = () => [{ port: own.port, protocol: 'UDP' }, { port: own.port, protocol: 'TCP' }, ...(directPort ? [{ port: directPort, protocol: 'TCP' }] : [])];

  // Liga a Rede Andrômeda nesta mesa: servidor STUN/TURN próprio + porta aberta no roteador (UPnP).
  async function startOwn() {
    if (own.server) return;
    own.lans = await addresses(); own.lan = own.lans[0] || '127.0.0.1'; own.error = '';
    for (const p of [port, port + 1, port + 2]) {
      try {
        // Só entrega mídia para esta própria mesa (rede local ou os endereços deste computador): nunca vira retransmissor aberto.
        own.server = await createTurnServer({ secret, port: p, relayAddress: () => own.lan, allowPeer: ip => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || own.lans.includes(ip), onEvent }).listen();
        own.port = p; break;
      } catch (e) { own.error = 'porta ' + p + ' ocupada'; own.server = null; }
    }
    if (!own.server) return;
    onEvent('info', 'rede-andromeda', 'Rede Andrômeda ativa nesta mesa (porta ' + own.port + ' UDP/TCP) · ' + describeLan());
    probeRouter();
    clearInterval(watch); watch = setInterval(() => recheck().catch(() => {}), watchMs); watch.unref?.();
  }
  const describeLan = () => own.lan + (isLanIp(own.lan) ? ' (rede local)' : isCgnatIp(own.lan) ? ' (ligado direto no modem, endereço compartilhado da operadora)' : ' (ligado direto na internet)');
  // Como o celular de fora chega a esta mesa:
  //  - computador ligado direto no modem com IP público: chega direto, sem roteador no meio (só o firewall do Windows decide);
  //  - computador ligado direto no modem com IP de CGNAT: de fora não chega; só o servidor da Rede Andrômeda resolve;
  //  - computador atrás de roteador: o roteador precisa abrir a porta (UPnP), como antes.
  function probeRouter(changed = false, after = () => {}) {
    const lanIp = own.lan, done = r => {
      if (own.lan !== lanIp || !own.server) { after(); return; } own.router = r; if (r.reachable) own.openedAt = Date.now(); after();
      if (!r.reachable) probeV6();
      // Só depois de saber como o celular de fora chega (porta aberta, IP público) é que as câmeras são chamadas a reconectar.
      if (changed) setTimeout(() => onEvent('info', 'rede-pronta', 'Rede nova pronta: ' + describeLan() + (r.reachable ? ' · 4G/5G alcança a mesa' : ' · 4G/5G só pelo servidor da Rede Andrômeda')), 0);
      // 0.48: com o servidor da empresa configurado, o roteador fechado não é problema (o 4G/5G entra pelo servidor): só informa.
      if (!r.reachable && network) { onEvent('info', 'rede-andromeda-roteador', 'Câmeras no 4G/5G pelo servidor da empresa (' + network.urls.map(u => String(u).replace(/^turns?:/, '').split('?')[0]).filter((u, i, a) => a.indexOf(u) === i).join(', ') + '). O roteador desta mesa não abriu a porta (' + (r.error || 'CGNAT') + '), e não precisa.'); return; }
      onEvent(r.reachable ? 'info' : 'warn', 'rede-andromeda-roteador', r.reachable
        ? (r.direct ? 'Computador ligado direto na internet (IP público ' + r.externalIP + '): câmeras no 4G/5G chegam direto na mesa. Se o Windows perguntar, permita o Andrômeda Live também em redes públicas.'
          : 'Portas ' + own.port + (directPort ? ' e ' + directPort : '') + ' abertas no roteador; IP público ' + r.externalIP + ' (câmeras no 4G/5G chegam direto na mesa)')
        : 'Câmeras no 4G/5G: ' + (r.direct ? 'este computador está ligado direto no modem com endereço compartilhado da operadora (CGNAT ' + r.externalIP + '); de fora não há caminho' : r.error ? 'o roteador não abriu a porta (' + r.error + ')' : 'a internet desta mesa usa CGNAT (' + r.externalIP + ')') + '. ' + (r.direct ? 'Só o servidor da Rede Andrômeda da empresa resolve.' : 'Ligue o UPnP do roteador ou encaminhe as portas ' + own.port + ' UDP/TCP' + (directPort ? ' e ' + directPort + ' TCP' : '') + ' para ' + own.lan + '.'));
    };
    if (!isLanIp(lanIp) && lanIp !== '127.0.0.1') { const cg = isCgnatIp(lanIp); done({ ok: !cg, reachable: !cg, direct: true, externalIP: lanIp, mapped: [], error: cg ? 'CGNAT' : '' }); return; }
    own.probedAt = Date.now();
    openPorts({ internalClient: lanIp, ports: routerPorts() }).then(done).catch(e => done({ ok: false, reachable: false, error: e.message, mapped: [] }));
  }
  // IPv4 fechado (roteador sem UPnP, CGNAT): tenta o caminho IPv6 direto. Pede ao roteador a liberação da porta do app da câmera.
  let v6Busy = false;
  function probeV6() {
    const address = ipv6(own.v6?.address || ''); if (!address || v6Busy || !directPort) { if (!address) own.v6 = null; return; }
    v6Busy = true; own.v6At = Date.now();
    openPinhole({ internalClient: address, ports: [{ port: directPort, protocol: 'TCP' }] }).catch(e => ({ ok: false, firewall: 'unknown', error: e.message })).then(r => {
      v6Busy = false; const before = own.v6;
      own.v6 = { address, open: !!r.ok, firewall: r.firewall, error: r.error || '' };
      if (!before || before.address !== address || before.open !== own.v6.open) {
        onEvent(own.v6.open ? 'info' : 'warn', 'rede-ipv6', own.v6.open ? 'IPv6 direto: câmeras no 4G/5G chegam direto nesta mesa pelo endereço ' + address + ' (sem servidor)' + (r.firewall === 'off' ? '' : '; o roteador liberou a entrada')
          : 'IPv6 ' + address + ': o roteador não confirmou a liberação (' + (r.error || 'sem resposta') + '). O convite usa o IPv6 mesmo assim; muitos roteadores já deixam entrar.');
        if (!before || before.address !== address) setTimeout(() => onEvent('info', 'rede-pronta', 'Endereço IPv6 da mesa: ' + address), 0);
      }
    });
  }
  // O roteador abre a porta por 1 hora (lease). Sem renovar, uma live longa perdia o caminho do 4G/5G depois de uma hora: a mesa
  // renova a cada 25 min. Se a renovação falhar, tenta de novo em 2 min; passada a hora, volta a tratar a porta como fechada.
  let renewing = false;
  function renewRouter() {
    const lanIp = own.lan, started = Date.now(); renewing = true; own.probedAt = started;
    openPorts({ internalClient: lanIp, ports: routerPorts() }).catch(e => ({ ok: false, reachable: false, error: e.message, mapped: [] })).then(r => {
      renewing = false; if (own.lan !== lanIp || !own.server || !own.router) return;
      const before = own.router.externalIP;
      if (r.reachable) {
        own.router = r; own.openedAt = started;
        if (r.externalIP !== before) onEvent('info', 'rede-pronta', 'O IP público da mesa mudou: ' + before + ' → ' + r.externalIP + '. As câmeras usam o endereço novo.');
      } else if (started - own.openedAt >= 3600000) { own.router = r; onEvent('warn', 'rede-andromeda-roteador', 'O roteador parou de renovar a porta das câmeras (' + (r.error || 'sem resposta') + '): câmeras no 4G/5G podem não chegar. A mesa continua tentando.'); }
      else own.probedAt = Date.now() - renewMs + Math.min(120000, renewMs);
    });
  }
  async function recheck() {
    if (own.server && own.router?.reachable && !own.router.direct && !renewing && Date.now() - (own.probedAt || 0) >= renewMs) renewRouter();
    if (own.server && own.v6?.open && own.v6.firewall === 'pinhole' && Date.now() - (own.v6At || 0) >= renewMs) probeV6();
    if (own.server && !own.router?.reachable && directPort && (ipv6(own.v6?.address || '') || '') !== (own.v6?.address || '')) probeV6();
    if (!own.server) return;
    const now = await addresses();
    // 4G/5G ainda fechado: tenta o roteador de novo a cada minuto (o operador pode ter ligado o UPnP/NAT-PMP agora).
    if (now[0] === own.lan && own.router && !own.router.reachable && !own.router.direct && Date.now() - (own.probedAt || 0) > 60000) { own.probedAt = Date.now(); probeRouter(); return; }
    if (!now.length || (now[0] === own.lan && now.join() === own.lans.join())) return;
    const before = own.lan; own.lans = now; own.lan = now[0];
    if (before !== own.lan) {
      onEvent('info', 'rede-mudou', 'A rede deste computador mudou: ' + before + ' → ' + describeLan() + '. As câmeras novas e as que reconectarem já usam o endereço novo.');
      if (own.router?.control) closePorts({ control: own.router.control, upstream: own.router.upstream, ports: routerPorts() }).catch(() => {});
      own.router = null; probeRouter(true);
    }
  }
  function ownServers() {
    if (!own.server) return [];
    const c = credentials(secret, { ttl: 24 * 3600, id: 'camera' }), hosts = [];
    if (own.router?.reachable && own.router.externalIP) hosts.push(own.router.externalIP);
    else if (manualHost) hosts.push(manualHost);
    hosts.push(...own.lans);
    const uniq = [...new Set(hosts)];
    return [{ urls: uniq.map(h => 'stun:' + h + ':' + own.port) },
      { urls: uniq.flatMap(h => ['turn:' + h + ':' + own.port + '?transport=udp', 'turn:' + h + ':' + own.port + '?transport=tcp']), username: c.username, credential: c.credential }];
  }
  function stopOwn() { clearInterval(watch); watch = null; own.server?.close(); own.server = null; if (own.router?.control) closePorts({ control: own.router.control, upstream: own.router.upstream, ports: routerPorts() }).catch(() => {}); own.router = null; }
  // Caminhos que levam a imagem de fora (4G/5G, outro Wi-Fi) até esta mesa, agora.
  function paths() {
    const list = [];
    if (own.server && !own.router?.reachable && manualHost) list.push('Endereço público informado (portas liberadas no roteador à mão)');
    if (own.server && own.router?.reachable) list.push(own.router.direct ? 'Rede Andrômeda (IP público da mesa)' : 'Rede Andrômeda (portas abertas no roteador)');
    else if (own.server && own.v6?.address) list.push('IPv6 direto' + (own.v6.open ? '' : ' (liberação não confirmada pelo roteador)'));
    if (network) list.push('servidor da Rede Andrômeda da empresa');
    return list;
  }
  // Endereço público desta mesa, quando o celular de fora consegue chegar (porta aberta ou IP público direto).
  const publicAddress = () => (own.server && own.router?.reachable && own.router.externalIP) || (own.server && manualHost) || (own.server && directPort && own.v6?.address) || '';
  // Confere se a porta da conexão direta responde pelo endereço público informado. Alguns roteadores não deixam a rede de dentro testar o
  // próprio endereço público: nesse caso o resultado é "não confirmado" (não quer dizer que falhou; teste com o celular no 4G/5G).
  async function verifyManual() {
    if (!manualHost) { manualCheck = null; return null; }
    const port = directPort || own.port, ok = await tcpReach(manualHost, port, 4000);
    manualCheck = { host: manualHost, port, ok, at: Date.now() };
    return manualCheck;
  }

  return {
    // Lista enviada a cada câmera e à mesa no início da negociação: a retransmissão desta mesa e a da empresa, se houver.
    servers() { return [...ownServers(), ...networkServers(), ...STUN]; },
    publicAddress,
    // O caminho direto foi confirmado (roteador abriu as portas, IP público direto, porta informada respondeu, IPv6 liberado).
    directConfirmed: () => !!(own.server && (own.router?.reachable || manualCheck?.ok || (!own.router?.reachable && own.v6?.open))),
    status() {
      const ownState = { ready: !!own.server || !!network, network: network ? network.urls : null, error: own.server ? '' : own.error, port: own.port, directPort, lan: own.lan, lans: own.lans,
        manual: manualHost ? { host: manualHost, active: !(own.router?.reachable), check: manualCheck } : null,
        v6: own.v6 ? { ...own.v6 } : null,
        router: own.router ? { ok: own.router.ok, reachable: own.router.reachable, direct: !!own.router.direct, via: own.router.via || '', levels: own.router.levels || 0, externalIP: own.router.externalIP, error: own.router.error, mapped: own.router.mapped } : null };
      const ways = paths();
      return { provider: 'andromeda', ...ownState, own: ownState, publicAddress: publicAddress(), paths: ways, mobile: ways.length > 0 };
    },
    // Só existe a Rede Andrômeda. "Testar de novo" pede ao roteador para abrir as portas outra vez (ex.: o operador ligou o UPnP agora).
    async save(input = {}) {
      if (input.provider && input.provider !== 'andromeda') throw Error('O caminho das câmeras é só Andrômeda: não usa Cloudflare nem servidores de terceiros.');
      if ('publicHost' in input) {
        const raw = String(input.publicHost || '').trim(), host = validHost(raw);
        if (raw && !host) throw Error('Endereço público inválido: informe o IP público (ex.: 189.12.34.56) ou o nome fixo do seu endereço (ex.: minhamesa.exemplo.com), sem http:// e sem porta. IP de rede local (192.168…) ou de operadora (CGNAT, 100.64…) não serve.');
        manualHost = host; manualCheck = null; try { persist(); } catch { /* só nesta sessão */ }
        if (!own.server) await startOwn();
        await verifyManual();
        setTimeout(() => onEvent('info', 'rede-pronta', manualHost ? 'Endereço público informado: ' + manualHost + (manualCheck?.ok ? ' · a porta responde' : ' · a porta ainda não foi confirmada (teste com o celular no 4G/5G)') : 'Endereço público informado removido'), 0);
        return this.status();
      }
      if (!own.server) await startOwn();
      else if (!own.router?.direct) await new Promise(resolve => { own.probedAt = Date.now(); probeRouter(false, resolve); });
      if (manualHost && !own.router?.reachable) await verifyManual();
      onEvent('info', 'turn-configurado', 'Caminhos para 4G/5G: ' + (paths().join(' + ') || 'Rede Andrômeda nesta mesa (roteador ainda sem as portas abertas)'));
      return this.status();
    },
    async start() { await startOwn(); return this.status(); },
    stop() { stopOwn(); },
  };
}

module.exports = { createTurn, normalize, STUN };
