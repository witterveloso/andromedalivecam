const { test } = require('node:test'), assert = require('node:assert/strict'), os = require('node:os');

// 0.41.2 — registro do operador (02/12): o computador tinha uma placa com IP público 54.232.189.113 (VPN/adaptador virtual) além do
// Wi-Fi 192.168.68.107. O convite pegava a 1ª placa da lista e apontava para 54.232…: o celular não chegava nem no mesmo Wi-Fi.
test('endereço do Wi-Fi da mesa vem antes de placa com IP público (VPN, adaptador virtual) e de VPN conhecida', () => {
  const real = os.networkInterfaces;
  os.networkInterfaces = () => ({
    'Ethernet 3': [{ family: 'IPv4', address: '54.232.189.113', internal: false }],
    'Tailscale': [{ family: 'IPv4', address: '100.101.102.103', internal: false }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.68.107', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    'Loopback': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
  });
  try {
    delete require.cache[require.resolve('../lan.cjs')];
    const list = require('../lan.cjs').lanAddresses().map(a => a.address);
    assert.equal(list[0], '192.168.68.107', 'o Wi-Fi da mesa primeiro: ' + list.join(' '));
    assert(list.indexOf('54.232.189.113') > 0 && list.at(-1) === '100.101.102.103', 'IP público depois; VPN por último: ' + list.join(' '));
  } finally { os.networkInterfaces = real; delete require.cache[require.resolve('../lan.cjs')]; }
});
