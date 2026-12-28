'use strict';
// Andrômeda Gamer: salas, permissões, interações e a live para fora (FFmpeg de verdade até um servidor RTMP local).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process'), WebSocket = require('ws');
const { startGamer } = require('../gamer/server.cjs'), { destinos, argumentos } = require('../gamer/aovivo.cjs'), { findFFmpeg } = require('../encoder.cjs');

const espera = ms => new Promise(r => setTimeout(r, ms));
async function ate(f, o, ms = 5000) { const fim = Date.now() + ms; for (;;) { const v = f(); if (v) return v; if (Date.now() > fim) throw Error('tempo esgotado: ' + o); await espera(20); } }
const novaSala = async (g, corpo = { nome: 'Os Randola' }, headers = {}) => { const r = await fetch(g.url + '/api/salas', { method: 'POST', headers: { origin: g.url, ...headers }, body: JSON.stringify(corpo) }); return { status: r.status, ...(await r.json()) }; };
async function jogador(g, sala, nick, mais = {}) {
  const ws = new WebSocket(g.url.replace('http', 'ws') + '/ws', { origin: g.url }), rec = []; ws.on('message', d => rec.push(JSON.parse(d))); await new Promise((ok, nao) => { ws.on('open', ok); ws.on('error', nao); });
  const j = { ws, rec, diz: m => ws.send(JSON.stringify(m)), um: (t, f = () => true, ms) => ate(() => rec.findLast(m => m.t === t && f(m)), nick + ' esperando ' + t, ms) };
  j.diz({ t: 'entrar', sala, nick, aparelho: nick, ...mais }); const r = await ate(() => rec.find(m => m.t === 'bem-vindo' || m.t === 'recusado'), 'resposta'); j.id = r.id; j.sessao = r.sessao; j.oi = r; return j;
}
const com = (opts, f) => async () => { const g = await startGamer({ port: 0, ffmpeg: null, log() {}, ...opts }); try { await f(g); } finally { g.close(); } };

test('gamer: entra, conversa, sinaliza só para o destinatário e respeita o limite da sala', com({}, async g => {
  const s = await novaSala(g); assert.equal(s.status, 201); const a = await jogador(g, s.id, 'Ana', { dono: s.dono }), b = await jogador(g, s.id, 'Beto'), c = await jogador(g, s.id, 'Caio');
  assert.equal(a.oi.dono, true); assert.equal(b.oi.dono, false); assert.deepEqual(c.oi.pessoas.map(p => p.nick), ['Ana', 'Beto']);
  a.diz({ t: 'chat', texto: '  bora\u202e  jogar ' }); assert.equal((await b.um('chat', m => m.nick)).texto, 'bora jogar');
  a.diz({ t: 'sinal', para: b.id, dado: { x: 1 } }); assert.deepEqual(await b.um('sinal'), { t: 'sinal', de: a.id, dado: { x: 1 } }); await espera(50); assert.ok(!c.rec.some(m => m.t === 'sinal'));
  for (let i = 0; i < 5; i++) await jogador(g, s.id, 'J' + i); assert.equal((await jogador(g, s.id, 'Nono')).oi.motivo, 'cheia');
  assert.ok(!JSON.stringify(c.rec).includes(a.sessao), 'a sessão de um jogador nunca chega a outro');
}));
test('gamer: piloto de cada jogador chega à squad, muda na sala e valor inválido vira o primeiro', com({}, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana', { piloto: 5 }), b = await jogador(g, s.id, 'Beto', { piloto: '<x>' }); assert.equal(b.oi.pessoas[0].piloto, 5); assert.equal((await a.um('pessoa')).pessoa.piloto, 0);
  b.diz({ t: 'piloto', i: 7 }); await a.um('pessoa', m => m.pessoa.piloto === 7); b.diz({ t: 'chat', texto: 'oi' }); assert.equal((await a.um('chat', m => m.nick)).piloto, 7); b.diz({ t: 'piloto', i: 99 }); await a.um('pessoa', m => m.pessoa.piloto === 0);
  const pub = path.join(__dirname, '..', 'gamer', 'public'), { PILOTOS } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(pub, 'pilotos.js'), 'utf8'))); assert.equal(PILOTOS.length, 8);
  for (const f of ['hangar', 'base', 'aro', 'controle', 'pilotos', ...PILOTOS.map(p => 'piloto-' + p.i)]) { const r = await fetch(g.url + '/g/' + f + '.webp'); assert.equal(r.headers.get('content-type'), 'image/webp', f); assert.ok((await r.arrayBuffer()).byteLength < 400000, f + ' leve o bastante para o celular'); }
}));
test('gamer: só o dono tranca e expulsa; expulso e estranho não entram', com({}, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana', { dono: s.dono }), b = await jogador(g, s.id, 'Beto');
  b.diz({ t: 'expulsar', para: a.id }); b.diz({ t: 'trancar', on: true }); await espera(80); assert.ok(!a.rec.some(m => m.t === 'fora')); assert.equal((await b.um('jogo')).trancada, false);
  a.diz({ t: 'expulsar', para: b.id }); await b.um('fora'); assert.equal((await jogador(g, s.id, 'Beto')).oi.motivo, 'barrado');
  a.diz({ t: 'trancar', on: true }); await a.um('jogo', m => m.trancada); assert.equal((await jogador(g, s.id, 'Zeca')).oi.motivo, 'trancada'); assert.equal((await jogador(g, s.id, 'Dono2', { dono: s.dono })).oi.t, 'bem-vindo');
}));
test('gamer: enquete, fila e "todo mundo pronto?"', com({ salasOpts: { prontoMs: 300 } }, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana', { dono: s.dono }), b = await jogador(g, s.id, 'Beto');
  b.diz({ t: 'enquete', pergunta: 'Mapa?', opcoes: ['Dust', 'Mirage', ''] }); const q = (await a.um('jogo', m => m.enquete)).enquete; assert.deepEqual(q.opcoes, ['Dust', 'Mirage']);
  a.diz({ t: 'voto', id: q.id, i: 0 }); a.diz({ t: 'voto', id: q.id, i: 1 }); b.diz({ t: 'voto', id: q.id, i: 9 }); await a.um('jogo', m => m.enquete?.votos.join() === '0,1');
  a.diz({ t: 'fila' }); b.diz({ t: 'fila' }); await a.um('jogo', m => m.fila.length === 2); b.diz({ t: 'fila', proximo: true }); await a.um('chat', m => m.texto === 'Sua vez, Ana!');
  a.diz({ t: 'pronto', chamar: true }); b.diz({ t: 'pronto' }); await a.um('jogo', m => m.pronto?.fechado === 'todos'); a.diz({ t: 'pronto', chamar: true }); await a.um('chat', m => m.texto === 'Faltou: Beto');
}));
test('gamer: queda rápida volta com a mesma identidade e recebe os sinais perdidos; queda longa sai', com({ salasOpts: { voltaMs: 250 } }, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana'), b = await jogador(g, s.id, 'Beto'); b.ws.terminate(); await a.um('pessoa', m => m.pessoa.fora);
  a.diz({ t: 'sinal', para: b.id, dado: 7 }); await espera(50); const b2 = await jogador(g, s.id, 'Beto', { sessao: b.sessao }); assert.equal(b2.id, b.id); assert.equal((await b2.um('sinal')).dado, 7);
  b2.ws.terminate(); assert.equal((await a.um('saiu')).id, b.id);
}));
test('gamer: excesso de mensagens é descartado', com({}, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana'), b = await jogador(g, s.id, 'Beto'); for (let i = 0; i < 200; i++) a.diz({ t: 'chat', texto: 'x' + i }); await espera(300); const n = b.rec.filter(m => m.t === 'chat' && m.nick).length; assert.ok(n >= 25 && n <= 40, 'passaram ' + n);
}));
test('gamer: outro site não abre conexão nem cria sala; código de acesso; arquivos fora da lista', com({ codigo: 'segredo' }, async g => {
  await assert.rejects(new Promise((ok, nao) => { const w = new WebSocket(g.url.replace('http', 'ws') + '/ws', { origin: 'https://outro.site' }); w.on('open', ok); w.on('error', nao); }));
  assert.equal((await novaSala(g, {}, { origin: 'https://outro.site' })).status, 403); assert.equal((await novaSala(g, { nome: 'x' })).status, 403); assert.equal((await novaSala(g, { nome: 'x', codigo: 'segredo' })).status, 201);
  for (const u of ['/g/../server.cjs', '/g/%2e%2e/server.cjs', '/package.json', '/s/..']) assert.notEqual((await fetch(g.url + u)).headers.get('content-type'), 'text/javascript; charset=utf-8'); assert.equal((await fetch(g.url + '/package.json')).status, 404);
}));
test('gamer: a sala continua existindo depois de reiniciar, sem guardar a chave do dono em claro', async () => {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'gamer-')); let g = await startGamer({ port: 0, dados, ffmpeg: null }); const s = await novaSala(g); g.close();
  assert.ok(!fs.readFileSync(path.join(dados, 'salas.json'), 'utf8').includes(s.dono)); g = await startGamer({ port: 0, dados, ffmpeg: null }); try { assert.equal((await jogador(g, s.id, 'Ana', { dono: s.dono })).oi.dono, true); } finally { g.close(); fs.rmSync(dados, { recursive: true, force: true }); }
});
test('gamer: TURN da Rede Andrômeda entra na lista com credencial temporária', com({ turnHost: 'turn.exemplo.com', turnSecret: 's'.repeat(40) }, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana'), t = a.oi.ice[1]; assert.match(t.urls[0], /^turn:turn\.exemplo\.com:3478/); assert.match(t.username, /^\d+:gamer-/); assert.ok(!JSON.stringify(a.oi).includes('ssss'));
}));
test('gamer: live só vai para o endereço oficial das plataformas', () => {
  assert.match(destinos([{ platform: 'twitch', key: 'live_123_abc' }])[0].target, /^rtmps:\/\/live\.twitch\.tv\/app\/live_123_abc$/);
  assert.throws(() => destinos([{ platform: 'twitch', server: 'rtmp://10.0.0.1/app', key: 'live_123' }])); assert.throws(() => destinos([{ platform: 'custom', server: 'rtmp://x.com/app', key: 'abcd' }])); assert.throws(() => destinos([{ platform: 'kick', key: 'abcd' }]), /URL do servidor/); assert.throws(() => destinos([]));
  assert.ok(argumentos({ h264: true, fps: 60, kbps: 6000 }).join(' ').includes('-c:v copy'));
});
const ff = findFFmpeg();
test('gamer: navegador sem H.264 não vai ao ar com a conversão desligada (padrão)', com({ ffmpeg: '/nao/deve/abrir' }, async g => {
  const s = await novaSala(g), a = await jogador(g, s.id, 'Ana'), w = new WebSocket(g.url.replace('http', 'ws') + '/aovivo', { origin: g.url }), rec = []; w.on('message', d => rec.push(JSON.parse(d))); await new Promise(r => w.on('open', r));
  w.send(JSON.stringify({ t: 'comecar', sala: s.id, sessao: a.sessao, h264: false, fps: 60, kbps: 6000, destinos: [{ platform: 'twitch', key: 'live_123' }] })); const e = await ate(() => rec.find(m => m.t === 'erro'), 'recusa'); assert.match(JSON.stringify(e), /Chrome ou no Edge/); assert.equal(g.aovivo.total(), 0); assert.ok(!rec.some(m => m.t === 'no-ar'));
}));
for (const h264 of [true, false]) test('gamer: live até o RTMP, ' + (h264 ? 'copiando o H.264 do navegador' : 'codificando no servidor'), { skip: !ff && 'FFmpeg ausente' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamer-')), porta = await new Promise(r => { const x = net.createServer().listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => r(p)); }); });
  const saida = path.join(dir, 'x.flv'), rx = spawn(ff, ['-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${porta}/app/chave1234`, '-c', 'copy', '-y', saida]), fechou = new Promise(r => rx.on('exit', r));
  const g = await startGamer({ port: 0, ffmpeg: ff, livre: true, converter: true, log() {} });
  try {
    const s = await novaSala(g), a = await jogador(g, s.id, 'Ana'), b = await jogador(g, s.id, 'Beto'), w = new WebSocket(g.url.replace('http', 'ws') + '/aovivo', { origin: g.url }), rec = []; w.on('message', d => rec.push(JSON.parse(d))); await new Promise(r => w.on('open', r));
    w.send(JSON.stringify({ t: 'comecar', sala: s.id, sessao: a.sessao, h264, fps: 60, kbps: 3000, destinos: [{ platform: 'twitch', server: `rtmp://127.0.0.1:${porta}/app`, key: 'chave1234' }] })); await ate(() => rec.find(m => m.t === 'no-ar'), 'no ar'); assert.deepEqual((await b.um('jogo', m => m.aoVivo)).aoVivo.plataformas, ['Twitch']);
    const fonte = spawn(ff, ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=60', '-f', 'lavfi', '-i', 'sine=r=48000', '-t', '6', ...(h264 ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '60'] : ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2M', '-g', '60']), '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-f', h264 ? 'matroska' : 'webm', '-live', '1', 'pipe:1']);
    fonte.stdout.on('data', d => w.send(d)); await new Promise(r => fonte.on('exit', r)); await ate(() => rec.find(m => m.t === 'destino' && m.estado === 'sending'), 'enviando', 15000); await espera(1500); w.send('{"t":"parar"}'); await ate(() => rec.find(m => m.t === 'fim'), 'fim'); await fechou;
    const info = spawnSync(ff, ['-hide_banner', '-i', saida], { encoding: 'utf8' }).stderr; assert.match(info, /Video: h264/); assert.match(info, /Audio: aac/); assert.match(info, h264 ? /1280x720/ : /1920x1080/); assert.equal((await b.um('jogo')).aoVivo, null); assert.ok(!JSON.stringify(b.rec).includes('chave1234'));
  } finally { g.close(); rx.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('gamer: leitura do chat da Twitch', async () => {
  const { lerLinha } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(__dirname, '../gamer/public/twitch-chat.js'), 'utf8')));
  assert.deepEqual(lerLinha('@badge-info=;display-name=Zé_Gamer;mod=0 :ze!ze@ze.tmi.twitch.tv PRIVMSG #canal :boa: demais'), { nick: 'Zé_Gamer', texto: 'boa: demais' }); assert.equal(lerLinha(':tmi.twitch.tv 001 x :Welcome'), null);
});
