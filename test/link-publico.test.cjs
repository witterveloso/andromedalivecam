// 0.45.1: o convite da Andrômeda Cam abre pela página do GitHub (HTTPS válido: sem aviso, sem instalar nada), de qualquer rede.
// A conversa inicial passa pelo ponto de encontro público, cifrada de ponta a ponta; imagem e som vão direto (STUN) ou pela
// retransmissão da própria mesa. Um servidor da empresa (ANDROMEDA_RELAY_URLS) entra no lugar do público.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs'), { DEFAULT_BROKERS, Channel } = require('../public/cam/relay.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'link-'));

test('ponto de encontro público na página do GitHub (como na 0.34) e STUN para redes diferentes', async () => {
  assert.equal(DEFAULT_BROKERS.length, 3); for (const b of DEFAULT_BROKERS) assert.match(b, /^wss:\/\//);
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'docs', 'relay.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'public', 'cam', 'relay.js'), 'utf8'), 'página do GitHub igual à da mesa');
  const port = 3191, bridge = createBridge({ port, ffmpeg: null, dataDir: tmp(), lanPort: 0, relayBrokers: DEFAULT_BROKERS, audit: createAudit({ write: false }) });
  bridge.listen(); await new Promise(r => bridge.server.once('listening', r));
  try {
    const base = 'http://127.0.0.1:' + port, token = (await (await fetch(base + '/api/session')).json()).token;
    const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-andromeda-token': token }, body: JSON.stringify(b) });
    const inv = await (await post('/api/cam/invite', { slot: 0, name: 'CAM 1', profile: { width: 1920, height: 1080, fps: 30, bitrate: 6 } })).json();
    assert.match(inv.url, /^https:\/\/witterveloso\.github\.io\/andromedalivecam\/#r=[0-9a-f]{48}$/, 'link do GitHub, sem servidor no endereço: ' + inv.url);
    const pinv = await (await post('/api/ponto/invite', { slot: 1, name: 'Repórter' })).json();
    assert.match(pinv.url, /^https:\/\/witterveloso\.github\.io\/andromedalivecam\/ponto\.html#r=[0-9a-f]{48}$/);
    // Modo "Rede local" também dá o link do GitHub: nada de página de certificado nem aviso do navegador.
    const lanMode = await post('/api/cam/mode', { mode: 'lan' });
    if (lanMode.ok) {
      const linv = await (await post('/api/cam/invite', { slot: 2, name: 'CAM 3', profile: { width: 1920, height: 1080, fps: 30, bitrate: 6 } })).json();
      assert.match(linv.url, /^https:\/\/witterveloso\.github\.io\/andromedalivecam\/#r=[0-9a-f]{48}$/, 'rede local também pelo GitHub: ' + linv.url);
      assert.equal(linv.lanUrl || '', '', 'sem endereço alternativo que leve à página de certificado');
      await post('/api/cam/mode', { mode: 'internet' });
    }
    assert.equal(inv.lanUrl || '', '', 'sem endereço alternativo que leve à página de certificado');
    const st = await (await fetch(base + '/api/cam/status')).json();
    assert.equal(st.publicLink, true); assert.equal(st.company, null);
    const ice = (await (await fetch(base + '/api/ice', { headers: { 'x-andromeda-token': token } })).json()).iceServers;
    assert.match(JSON.stringify(ice), /stun:stun\.l\.google\.com/, 'STUN para celular em outra rede');
    assert(!/turns?:[^"]*(google|cloudflare|twilio|metered)/i.test(JSON.stringify(ice)), 'nenhuma retransmissão de terceiros');
  } finally { bridge.shutdown(); }
});

test('mensagens pelo ponto de encontro são cifradas com a chave do convite (o servidor público não lê nada)', async () => {
  const sent = [];
  class FakeWS { constructor() { this.readyState = 1; setTimeout(() => this.onopen?.(), 0); } send(b) { sent.push(Buffer.from(b)); } close() {} }
  const key = 'a'.repeat(48), ch = new Channel({ inviteKey: key, role: 'cam', brokers: ['wss://broker.example/mqtt'], WebSocketImpl: FakeWS });
  await new Promise(r => setTimeout(r, 20));
  await ch.send({ sid: 'x', msg: { type: 'offer', sdp: 'SEGREDO-DA-CAMERA' } }).catch(() => {});
  const all = Buffer.concat(sent).toString('latin1');
  assert(!all.includes('SEGREDO-DA-CAMERA') && !all.includes(key), 'nem o conteúdo nem a chave aparecem em texto');
  ch.close();
});
