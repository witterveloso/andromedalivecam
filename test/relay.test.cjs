const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), { once } = require('node:events'), { WebSocket } = require('ws');
const { createPontoHub } = require('../ponto-hub.cjs'), { createRelay } = require('../relay.cjs');
const { Channel, mqtt, deriveChannel, seal, open } = require('../public/cam/relay.js');
const { startBroker } = require('./helpers/mqtt-broker.cjs');

const wait = ms => new Promise(r => setTimeout(r, ms));
function nextEnv(channel, sid, type, ms = 4000) {
  return new Promise((resolve, reject) => { const t = setTimeout(() => { off(); reject(Error('Timed out: ' + type)); }, ms); const off = channel.on(env => { if (env.sid === sid && env.msg?.type === type) { clearTimeout(t); off(); resolve(env.msg); } }); });
}
function nextWs(ws, type) { return new Promise((resolve, reject) => { const t = setTimeout(() => reject(Error('Timed out: ' + type)), 4000); ws.on('message', function l(raw) { const m = JSON.parse(raw); if (m.type === type) { clearTimeout(t); ws.off('message', l); resolve(m); } }); }); }

test('MQTT packets survive being split across WebSocket frames', () => {
  const big = new Uint8Array(70000).fill(7), bytes = mqtt.publish('a/b', big), parser = new mqtt.Parser();
  const got = [...parser.push(bytes.subarray(0, 3)), ...parser.push(bytes.subarray(3, 40000)), ...parser.push(bytes.subarray(40000))];
  assert.equal(got.length, 1); const m = mqtt.readPublish(got[0]); assert.equal(m.topic, 'a/b'); assert.equal(m.payload.length, 70000);
});

test('each invite has its own topic and key; the broker only sees ciphertext', async () => {
  const k1 = 'a'.repeat(48), k2 = 'b'.repeat(48), c1 = await deriveChannel(k1), c2 = await deriveChannel(k2);
  assert.notEqual(c1.topic, c2.topic); assert(!c1.topic.includes(k1)); assert.equal(c1.topic, (await deriveChannel(k1)).topic);
  const box = await seal(c1.key, { sdp: 'v=0 secret' });
  assert(!Buffer.from(box).toString('latin1').includes('secret'));
  assert.deepEqual(await open(c1.key, box), { sdp: 'v=0 secret' });
  assert.equal(await open(c2.key, box), null, 'another invite cannot read it');
  box[20] ^= 1; assert.equal(await open(c1.key, box), null, 'tampering is rejected');
});

test('PONTO pela internet: celular e mesa se encontram pelo ponto de encontro; convite, sinalização e revogação', async () => {
  const broker = await startBroker(); let relay;
  const hub = createPontoHub({ sessionToken: 'tok', iceServers: [{ urls: ['stun:stun.example.test:3478'] }], inviteURL: key => 'https://cam.example.test/ponto.html#r=' + key, onInvite: key => relay.watch(key), onInviteEnd: key => relay.unwatch(key) });
  // O segundo mensageiro está fora do ar: tudo deve funcionar pelo primeiro.
  const events = []; relay = createRelay({ hub, brokers: [broker.url, 'ws://127.0.0.1:9'], onEvent: (level, code) => events.push(code) });
  const deskServer = http.createServer(); deskServer.on('upgrade', (r, s, h) => hub.deskUpgrade(r, s, h)); deskServer.listen(0, '127.0.0.1'); await once(deskServer, 'listening');
  let desk, phone;
  try {
    const inv = hub.invite(1, 'Repórter'), key = inv.key || inv.url.split('#r=')[1];
    assert.match(inv.url, /^https:\/\/cam\.example\.test\/ponto\.html#r=[0-9a-f]{48}$/, 'sem endereço de gateway');
    desk = new WebSocket('ws://127.0.0.1:' + deskServer.address().port, 'andromeda.tok'); await once(desk, 'open');
    phone = new Channel({ inviteKey: key, role: 'cam', brokers: [broker.url, 'ws://127.0.0.1:9'] });
    assert.equal(await phone.whenConnected(5000), true);
    await wait(200); // a mesa termina de se inscrever no tópico do convite

    const session = nextEnv(phone, 's1', 'session'); phone.send({ sid: 's1', msg: { type: 'session' } });
    const info = await session; assert.equal(info.ok, true); assert.equal(info.name, 'Repórter');

    const discovered = nextWs(desk, 'ponto'), ready = nextEnv(phone, 'j1', 'ready'), negotiate = nextEnv(phone, 'j1', 'negotiate');
    phone.send({ sid: 'j1', msg: { type: 'join' } });
    assert.equal((await discovered).slot, 1); assert.equal((await ready).slot, 1);
    assert.equal((await negotiate).iceServers[0].urls[0], 'stun:stun.example.test:3478');

    const offer = nextWs(desk, 'signal'); phone.send({ sid: 'j1', msg: { type: 'signal', signal: { description: { type: 'offer', sdp: 'v=0' } } } });
    const sig = await offer; assert.equal(sig.slot, 1); assert.equal(sig.signal.description.type, 'offer');
    const answer = nextEnv(phone, 'j1', 'signal'); desk.send(JSON.stringify({ type: 'signal', slot: 1, signal: { description: { type: 'answer', sdp: 'v=0' } } }));
    assert.equal((await answer).signal.description.type, 'answer');

    // 0.46.1: a mesa responde o controle (o celular mede se ele passa e alivia a imagem quando a rede móvel aperta).
    const pong = nextEnv(phone, 'j1', 'pong'); phone.send({ sid: 'j1', msg: { type: 'ping' } }); await pong;

    const closed = nextEnv(phone, 'j1', 'closed');
    hub.revoke(1); assert.ok((await closed).code >= 4000);
    const gone = nextEnv(phone, 's2', 'session'); phone.send({ sid: 's2', msg: { type: 'session' } });
    assert.equal((await gone).ok, false, 'convite revogado é recusado');
    assert(broker.published() > 6);
    await wait(1800); // o canal do convite revogado fecha depois de 1,5 s
    assert.ok(!events.includes('internet-sem-ponto'), 'convite revogado não vira aviso de "sem internet": ' + events);
  } finally { phone?.close(); desk?.terminate(); relay.close(); hub.close(); deskServer.close(); broker.close(); }
});

