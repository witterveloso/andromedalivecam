const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const upnp = require('../upnp.cjs'), { createTurn } = require('../turn.cjs'), lan = require('../lan.cjs');

// IPv6 direto, sem servidor: no IPv6 não existe CGNAT; a mesa tem endereço próprio e o celular no 4G/5G (IPv6 das operadoras)
// chega direto nela. O que pode barrar é o firewall do roteador: a mesa pede a liberação (UPnP IGDv2, WANIPv6FirewallControl).
const DESC = v6 => '<root><device><serviceList><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl</controlURL></service>' + (v6 ? '<service><serviceType>urn:schemas-upnp-org:service:WANIPv6FirewallControl:1</serviceType><controlURL>/ctl6</controlURL></service>' : '') + '</serviceList></device></root>';
function fakeRouter({ v6 = true, firewall = 1, allowed = 1 } = {}) {
  const calls = [];
  const fetchImpl = async (url, opt = {}) => {
    const action = /#(\w+)"/.exec(opt.headers?.SOAPAction || '')?.[1]; calls.push(action || url);
    const ok = body => ({ ok: true, status: 200, text: async () => body });
    if (url.endsWith('/desc.xml')) return ok(DESC(v6));
    if (action === 'GetFirewallStatus') return ok('<FirewallEnabled>' + firewall + '</FirewallEnabled><InboundPinholeAllowed>' + allowed + '</InboundPinholeAllowed>');
    if (action === 'AddPinhole') return ok('<UniqueID>7</UniqueID>');
    return ok('<NewExternalIPAddress>100.64.9.9</NewExternalIPAddress>');
  };
  return { calls, opts: { fetchImpl, discoverImpl: async () => ['http://192.168.1.1:5000/desc.xml'], gatewaysImpl: async () => ['192.168.1.1'] } };
}

test('roteador libera a entrada IPv6 da porta do app da câmera quando a mesa pede (pinhole); sem firewall, nem precisa pedir', async () => {
  let r = fakeRouter(); let out = await upnp.openPinhole({ internalClient: '2001:db8:1::10', ports: [{ port: 3443, protocol: 'TCP' }], ...r.opts });
  assert.equal(out.ok, true); assert.equal(out.firewall, 'pinhole'); assert(r.calls.includes('AddPinhole'));
  r = fakeRouter({ firewall: 0 }); out = await upnp.openPinhole({ internalClient: '2001:db8:1::10', ports: [{ port: 3443, protocol: 'TCP' }], ...r.opts });
  assert.equal(out.firewall, 'off'); assert(!r.calls.includes('AddPinhole'));
  r = fakeRouter({ allowed: 0 }); out = await upnp.openPinhole({ internalClient: '2001:db8:1::10', ports: [{ port: 3443, protocol: 'TCP' }], ...r.opts });
  assert.equal(out.ok, false); assert.equal(out.firewall, 'closed');
  r = fakeRouter({ v6: false }); out = await upnp.openPinhole({ internalClient: '2001:db8:1::10', ports: [{ port: 3443, protocol: 'TCP' }], ...r.opts });
  assert.equal(out.ok, false); assert.match(out.error, /firewall IPv6/);
});

test('mesa com IPv4 fechado (CGNAT) e IPv6: o convite usa o IPv6 da mesa, direto, sem servidor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-v6-')), events = [];
  const turn = createTurn({ dataDir: dir, port: 34796, directPort: 3443, lan: () => '192.168.1.60', closePorts: async () => {}, onEvent: (...e) => events.push(e),
    openPorts: async () => ({ ok: true, reachable: false, externalIP: '100.64.9.9', mapped: [], error: '' }),
    ipv6: () => '2001:db8:1::10', openPinhole: async ({ internalClient }) => ({ ok: internalClient === '2001:db8:1::10', firewall: 'pinhole' }) });
  try {
    await turn.start(); for (let i = 0; i < 40 && !turn.status().v6; i++) await new Promise(r => setTimeout(r, 25));
    const st = turn.status();
    assert.equal(turn.publicAddress(), '2001:db8:1::10', 'IPv4 fechado: o endereço público da mesa é o IPv6');
    assert.equal(st.v6.open, true); assert.equal(st.mobile, true, 'o celular de fora tem caminho');
    assert.equal(turn.directConfirmed(), true, 'IPv6 liberado = caminho direto confirmado (vem antes do servidor)');
    assert(st.paths.some(p => /IPv6 direto/.test(p)));
    assert(events.some(e => e[1] === 'rede-ipv6' && /sem servidor/.test(e[2])));
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('IPv4 aberto continua em primeiro; sem IPv6, nada muda', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-v6b-'));
  const turn = createTurn({ dataDir: dir, port: 34797, directPort: 3443, lan: () => '192.168.1.61', closePorts: async () => {},
    openPorts: async ({ ports }) => ({ ok: true, reachable: true, externalIP: '198.51.100.7', mapped: ports }), ipv6: () => '2001:db8:1::11', openPinhole: async () => { throw Error('não deveria pedir'); } });
  try { await turn.start(); await new Promise(r => setTimeout(r, 60)); assert.equal(turn.publicAddress(), '198.51.100.7'); assert.equal(turn.status().v6, null); assert.equal(turn.directConfirmed(), true); }
  finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-v6c-'));
  const t2 = createTurn({ dataDir: dir2, port: 34798, directPort: 3443, lan: () => '192.168.1.62', closePorts: async () => {},
    openPorts: async () => ({ ok: false, reachable: false, mapped: [], error: 'sem UPnP' }), ipv6: () => '', openPinhole: async () => ({ ok: true }) });
  try { await t2.start(); await new Promise(r => setTimeout(r, 60)); assert.equal(t2.publicAddress(), ''); assert.equal(t2.status().mobile, false); assert.equal(t2.directConfirmed(), false); }
  finally { t2.stop(); fs.rmSync(dir2, { recursive: true, force: true }); }
});

test('certificado da mesa cobre o IPv6 (comparação normalizada: não gera um certificado novo a cada abertura)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-v6cert-'));
  try {
    const a = await lan.certificateFor(dir, ['192.168.1.10', '2001:db8:1::10']), b = await lan.certificateFor(dir, ['2001:DB8:1:0:0:0:0:10', '192.168.1.10']);
    assert.equal(a.fingerprint, b.fingerprint, 'o mesmo certificado serve');
    assert.match(new (require('node:crypto').X509Certificate)(a.cert).subjectAltName, /IP Address:2001:DB8:1/i);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('0.41.1: Windows com vários IPv6 (temporários): a mesa fica no mesmo endereço e não reinicia a conexão das câmeras a cada conferência', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-v6d-')), events = [];
  const avail = ['2001:db8:1::aaaa', '2001:db8:1::bbbb'];
  const ipv6 = prefer => prefer && avail.includes(prefer) ? prefer : avail[Math.floor(Date.now() / 70) % 2]; // sem "prefer", a ordem da lista muda com o tempo (Windows)
  const turn = createTurn({ dataDir: dir, port: 34799, directPort: 3443, lan: () => '192.168.1.63', closePorts: async () => {}, watchMs: 30, onEvent: (...e) => events.push(e),
    openPorts: async () => ({ ok: false, reachable: false, mapped: [], error: 'sem UPnP' }), ipv6, openPinhole: async () => ({ ok: false, firewall: 'unknown', error: 'sem IGDv2' }) });
  try {
    await turn.start(); await new Promise(r => setTimeout(r, 400));
    const first = turn.status().v6.address;
    await new Promise(r => setTimeout(r, 400));
    assert.equal(turn.status().v6.address, first, 'continua no mesmo IPv6');
    assert.equal(events.filter(e => e[1] === 'rede-pronta').length, 1, 'a rede só foi refeita uma vez');
    assert.equal(turn.directConfirmed(), false, 'sem confirmação do roteador');
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
