const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { once } = require('node:events');
const { createTurn } = require('../turn.cjs');

// 4G/5G 100% Andrômeda: a imagem do celular chega à mesa pela retransmissão Andrômeda da própria mesa (e pelo servidor da
// Rede Andrômeda da empresa, se houver). Nenhum serviço de terceiros: sem Cloudflare, sem Google, sem TURN avulso.
const THIRD_RE = /cloudflare|google|twilio|metered|xirsys|hivemq|emqx|mosquitto/i;
// 0.45.1: STUN público é permitido (só endereço, nunca imagem/som); retransmissão (TURN) de terceiros continua proibida.
const THIRD = { test: text => THIRD_RE.test(String(text).replace(/stun:[^"',\]]+/g, '')) };
const tmp = name => fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-turn-' + name + '-'));

test('só Andrômeda: chave antiga da Cloudflare é apagada do computador e nenhum terceiro entra na lista do celular', async () => {
  const dir = tmp('purga');
  fs.writeFileSync(path.join(dir, 'turn.json'), JSON.stringify({ provider: 'cloudflare', keyId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', token: 'tok_SEGREDO_ANTIGO_0123456789', cloudflare: { keyId: 'x', token: 'tok_SEGREDO_ANTIGO_0123456789' }, custom: { urls: ['turn:turn.example.test:3478'], username: 'u', credential: 'p' }, secret: 'ab'.repeat(32) }));
  const events = [], opts = { dataDir: dir, port: 34791, lan: () => '192.168.1.10', onEvent: (...e) => events.push(e), openPorts: async () => ({ ok: false, reachable: false, error: 'sem UPnP', mapped: [] }), closePorts: async () => {} };
  const turn = createTurn(opts);
  try {
    const disk = fs.readFileSync(path.join(dir, 'turn.json'), 'utf8');
    assert(!/SEGREDO_ANTIGO|cloudflare|turn\.example\.test/.test(disk), 'a chave da Cloudflare e o TURN avulso saíram do disco');
    assert.equal(JSON.parse(disk).secret, 'ab'.repeat(32), 'o segredo da retransmissão desta mesa continua o mesmo (convites antigos valem)');
    await turn.start(); await new Promise(r => setTimeout(r, 30));
    assert(events.some(e => e[1] === 'rede-so-andromeda'), 'o registro avisa que os terceiros foram removidos');
    const urls = turn.servers().flatMap(s => s.urls).filter(u => !/^stun:stun\.(l\.google|cloudflare)\.com/.test(u)); // STUN público: só endereço
    assert(urls.length && urls.every(u => /^(stun|turn):192\.168\.1\.10:34791/.test(u)), 'só a retransmissão Andrômeda desta mesa: ' + urls.join(' '));
    assert(!THIRD.test(JSON.stringify(turn.servers())) && !THIRD.test(JSON.stringify(turn.status())));
    assert.equal(turn.status().provider, 'andromeda');
    await assert.rejects(turn.save({ provider: 'cloudflare', keyId: 'x', token: 'y' }), /só Andrômeda/, 'não aceita mais retransmissão de terceiros');
    await assert.rejects(turn.save({ provider: 'custom', urls: 'turn:x' }), /só Andrômeda/);
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('conexão direta: o roteador abre a retransmissão (UDP/TCP) e a porta do app da câmera (TCP); a mesa fica alcançável no 4G/5G', async () => {
  const dir = tmp('portas'), asked = [];
  const turn = createTurn({ dataDir: dir, port: 34792, directPort: 3443, lan: () => '192.168.1.20', closePorts: async () => {},
    openPorts: async ({ internalClient, ports }) => { asked.push({ internalClient, ports }); return { ok: true, reachable: true, externalIP: '203.0.113.9', via: 'UPnP', mapped: ports }; } });
  try {
    await turn.start(); await new Promise(r => setTimeout(r, 30));
    assert.deepEqual(asked[0].ports, [{ port: 34792, protocol: 'UDP' }, { port: 34792, protocol: 'TCP' }, { port: 3443, protocol: 'TCP' }]);
    assert.equal(asked[0].internalClient, '192.168.1.20');
    const st = turn.status();
    assert.equal(st.mobile, true); assert.equal(turn.publicAddress(), '203.0.113.9');
    assert(st.paths[0].includes('Rede Andrômeda'), st.paths.join());
    const urls = turn.servers().flatMap(s => s.urls);
    assert(urls.some(u => u.startsWith('turn:203.0.113.9:34792?transport=udp')) && urls.some(u => u.startsWith('turn:203.0.113.9:34792?transport=tcp')), 'o celular no 4G/5G chega pelo IP público da mesa');
    const relay = turn.servers().find(s => s.username);
    assert.match(relay.username, /^\d+:camera$/, 'credencial temporária (24 h)');
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('roteador fechado: a mesa diz o que fazer e "Testar de novo" pede ao roteador outra vez', async () => {
  const dir = tmp('fechado'); let open = false;
  const turn = createTurn({ dataDir: dir, port: 34793, directPort: 3443, lan: () => '192.168.1.30', closePorts: async () => {},
    openPorts: async ({ ports }) => open ? { ok: true, reachable: true, externalIP: '198.51.100.4', mapped: ports } : { ok: false, reachable: false, error: 'o roteador não respondeu ao UPnP', mapped: [] } });
  try {
    await turn.start(); await new Promise(r => setTimeout(r, 30));
    assert.equal(turn.status().mobile, false); assert.equal(turn.publicAddress(), '');
    open = true; // o operador ligou o UPnP
    const st = await turn.save({ provider: 'andromeda' });
    assert.equal(st.mobile, true, 'testar de novo abriu as portas'); assert.equal(turn.publicAddress(), '198.51.100.4');
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('servidor da Rede Andrômeda da empresa soma-se à mesa (reserva para mesa atrás de CGNAT)', async () => {
  const dir = tmp('empresa');
  const turn = createTurn({ dataDir: dir, port: 34794, lan: () => '192.168.1.40', closePorts: async () => {}, openPorts: async () => ({ ok: false, reachable: false, error: 'CGNAT', mapped: [] }),
    network: { urls: ['turn:rede.empresa.test:3478', 'turn:rede.empresa.test:3478?transport=tcp'], secret: 'segredo-da-rede-andromeda-da-empresa-123456' } });
  try {
    await turn.start(); await new Promise(r => setTimeout(r, 30));
    const urls = turn.servers().flatMap(s => s.urls);
    assert(urls.some(u => u.startsWith('turn:192.168.1.40')) && urls.includes('turn:rede.empresa.test:3478'), 'mesa e empresa juntas');
    assert.equal(turn.status().mobile, true); assert(turn.status().paths.some(p => /empresa/.test(p)));
    assert(!JSON.stringify(turn.status()).includes('segredo-da-rede'), 'o segredo da rede nunca vai à tela');
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('API da mesa: mostra o estado, recusa terceiros e só aceita mudanças com o token da sessão', async () => {
  const { createBridge } = require('../server.cjs'), { createAudit } = require('../audit.cjs');
  const dir = tmp('api'), port = 3197;
  const bridge = createBridge({ port, dataDir: dir, ffmpeg: null, lanPort: 0, audit: createAudit({ write: false }) }); bridge.listen(); await once(bridge.server, 'listening');
  try {
    const base = 'http://localhost:' + port;
    assert.equal((await (await fetch(base + '/api/turn')).json()).provider, 'andromeda');
    assert.equal((await fetch(base + '/api/turn', { method: 'POST', body: JSON.stringify({ provider: 'andromeda' }) })).status, 403);
    const { token } = await (await fetch(base + '/api/session')).json();
    const bad = await fetch(base + '/api/turn', { method: 'POST', headers: { 'X-Andromeda-Token': token }, body: JSON.stringify({ provider: 'cloudflare', keyId: 'x', token: 'y' }) });
    assert.equal(bad.status, 400); assert.match((await bad.json()).error, /só Andrômeda/);
    assert.equal((await fetch(base + '/api/ice')).status, 403, 'credenciais só com o token da sessão');
    const ice = await (await fetch(base + '/api/ice', { headers: { 'X-Andromeda-Token': token } })).json();
    assert(!THIRD.test(JSON.stringify(ice)), 'nenhum servidor de terceiros para a mesa remota');
    const status = await (await fetch(base + '/api/cam/status')).json();
    assert.equal(status.turn.provider, 'andromeda'); assert.deepEqual(status.relayBrokers, [], 'nenhum ponto de encontro público');
    assert(!THIRD.test(JSON.stringify(status)));
  } finally { bridge.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('roteador sem UPnP (0.37.6): o operador informa o endereço público (IP ou DDNS), a mesa confere a porta e convida o celular no 4G/5G', async () => {
  const dir = tmp('manual'), probes = []; let answers = false;
  const opts = { dataDir: dir, port: 34795, directPort: 3443, lan: () => '192.168.1.50', closePorts: async () => {},
    openPorts: async () => ({ ok: false, reachable: false, error: 'o roteador não respondeu ao UPnP', mapped: [] }),
    tcpReach: async (host, port) => { probes.push(host + ':' + port); return answers; } };
  let turn = createTurn(opts);
  try {
    await turn.start(); await new Promise(r => setTimeout(r, 30));
    assert.equal(turn.publicAddress(), ''); assert.equal(turn.status().mobile, false);
    await assert.rejects(turn.save({ provider: 'andromeda', publicHost: '192.168.1.50' }), /endereço/i, 'IP da rede local não serve');
    await assert.rejects(turn.save({ provider: 'andromeda', publicHost: '100.64.3.2' }), /endereço/i, 'IP de CGNAT não serve');
    let st = await turn.save({ provider: 'andromeda', publicHost: ' Estudio.Exemplo.net ' });
    assert.equal(turn.publicAddress(), 'estudio.exemplo.net', 'nome DDNS aceito');
    assert.equal(st.mobile, true, 'o celular recebe o caminho pelo endereço informado');
    assert.deepEqual(probes, ['estudio.exemplo.net:3443'], 'a mesa testou a porta do app da câmera');
    assert.equal(st.manual.check.ok, false);
    answers = true; st = await turn.save({ provider: 'andromeda', publicHost: '203.0.113.9' });
    assert.equal(turn.publicAddress(), '203.0.113.9'); assert.equal(st.manual.check.ok, true, 'a porta respondeu');
    assert(turn.servers().flatMap(s => s.urls).some(u => u.includes('203.0.113.9')), 'a retransmissão anuncia o endereço público');
    assert.match(fs.readFileSync(path.join(dir, 'turn.json'), 'utf8'), /203\.0\.113\.9/, 'fica salvo');
    turn.stop(); turn = createTurn(opts); await turn.start(); await new Promise(r => setTimeout(r, 30));
    assert.equal(turn.publicAddress(), '203.0.113.9', 'continua depois de reabrir a mesa');
    await turn.save({ provider: 'andromeda', publicHost: '' });
    assert.equal(turn.publicAddress(), ''); assert.doesNotMatch(fs.readFileSync(path.join(dir, 'turn.json'), 'utf8'), /203\.0\.113\.9/, 'remover apaga');
  } finally { turn.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
