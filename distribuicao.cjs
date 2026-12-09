'use strict';
/*
 * Distribuição das plataformas (0.46): deste computador ou pelo Distribuidor Andrômeda (nuvem).
 *
 * Mesma forma do distribuidor local (saidas.cjs), para a sessão de envio (publish.cjs) não precisar saber onde as plataformas estão:
 *  - "local": tudo como antes — uma conexão por plataforma saindo deste computador.
 *  - "nuvem": a gravação e o 9:16 continuam aqui; as plataformas ficam no distribuidor. Daqui sai UMA cópia de cada formato
 *    (uma "saída interna" do distribuidor local, com a fila, o recomeço do quadro-chave e a vigia que todas as saídas já têm).
 *
 * Plano B: se o distribuidor não responder nos primeiros FALLBACK_MS da live, as plataformas passam a sair deste computador
 * (como antes) e a mesa é avisada. Se ele cair no meio da live, a mesa reconecta sozinha; lá, as plataformas esperam até 20 s na
 * mesma conexão, e a imagem continua do quadro-chave seguinte.
 */
const crypto = require('node:crypto'), { EventEmitter } = require('node:events'), { Writable, PassThrough } = require('node:stream');
const { createOutputs } = require('./saidas.cjs');

const GROUP_BYTE = { h: 0, v: 1 }, BACKOFF = [1000, 2000, 4000, 8000], FALLBACK_MS = 10000;
const UP = 'nuvem:';

function cloudConfig(env = process.env) {
  const url = String(env.ANDROMEDA_DISTRIBUIDOR_URL || '').trim(), token = String(env.ANDROMEDA_DISTRIBUIDOR_TOKEN || '').trim();
  if (!url || !token) return null;
  try { const u = new URL(url); if (!['wss:', 'ws:'].includes(u.protocol)) return null; if (u.protocol === 'ws:' && !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null; } catch { return null; }
  return { url, token };
}

function createDistribution({ ffmpeg, spawnProcess, send = () => {}, audit = { info() {}, warn() {}, error() {} }, cloud = cloudConfig(), WebSocketImpl = require('ws').WebSocket, fallbackMs = FALLBACK_MS, now = () => Date.now() }) {
  const local = createOutputs({ ffmpeg, spawnProcess, send, audit });
  const remote = new Map(), groups = new Map(), channels = new Set();
  let mode = 'local', ws = null, open = false, everOpen = false, closed = false, retries = 0, retryTimer = null, fallbackTimer = null;
  // 0.51: o distribuidor diz quanto de cada formato já recebeu (rx). Distribuidor antigo, sem isso: vale o que saiu daqui.
  const rx = { h: [0, 0], v: [0, 0] }, seq = { h: 0, v: 0 }, current = {}; let rxOn = false;
  const session = crypto.randomBytes(16).toString('hex');
  const tx = m => { if (open && ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const wire = d => ({ id: d.id, name: d.name, protocol: d.protocol, aspect: d.aspect, target: d.target });
  const tell = (r, state, reason = '') => { r.state = state; r.reason = reason; send({ type: 'destination', id: r.dest.id, state, reason, protocol: r.dest.protocol }); };

  /* ---------- ligação com o distribuidor ---------- */
  function connect() {
    if (closed || mode !== 'nuvem' || ws) return;
    const sock = new WebSocketImpl(cloud.url, { headers: { Authorization: 'Bearer ' + cloud.token }, perMessageDeflate: false, handshakeTimeout: 8000 });
    ws = sock;
    sock.on('open', () => { if (ws !== sock) return; sock.send(JSON.stringify({ type: 'hello', session })); });
    sock.on('message', (data, binary) => {
      if (binary || ws !== sock) return; let m; try { m = JSON.parse(data); } catch { return; }
      if (m.type === 'hello') {
        open = true; retries = 0; clearTimeout(fallbackTimer);
        audit.info('saidas', everOpen ? 'distribuidor-voltou' : 'distribuidor-conectado', everOpen ? 'Distribuidor Andrômeda: conexão retomada' + (m.resumed ? ' (plataformas mantidas)' : '') : 'Distribuidor Andrômeda conectado: as plataformas saem da nuvem');
        if (!everOpen) send({ type: 'distribution', mode: 'nuvem', state: 'connected' });
        else send({ type: 'notice', message: 'Distribuidor Andrômeda: conexão retomada' + (m.resumed ? '; as plataformas continuaram conectadas.' : '; reabrindo as plataformas.') });
        everOpen = true;
        // A mesa repete o que o distribuidor precisa saber (na volta de uma queda, ele pode ter perdido a sessão).
        for (const [id, size] of groups) tx({ type: 'group', id, size });
        for (const r of remote.values()) { tx({ type: 'add', group: r.groupId, destination: wire(r.dest) }); if (r.want) tx({ type: 'start', id: r.dest.id }); }
        return;
      }
      if (m.type === 'destination') { const r = remote.get(String(m.id)); if (r) { if (!r.want && m.state !== 'off') return; r.state = m.state; r.reason = m.reason || ''; if (m.state === 'sending' && !r.since) r.since = now(); if (m.state === 'off') r.since = 0; } send({ type: 'destination', id: m.id, state: m.state, reason: m.reason || '', protocol: m.protocol }); return; }
      if (m.type === 'rx') { rxOn = true; for (const g of ['h', 'v']) if (Array.isArray(m[g])) rx[g] = [Number(m[g][0]) || 0, Number(m[g][1]) || 0]; return; }
      if (m.type === 'outputs' && Array.isArray(m.list)) { for (const s of m.list) { const r = remote.get(String(s.id)); if (r) { r.kbps = Number(s.kbps) || 0; r.dropped = Number(s.dropped) || 0; } } return; }
      if (m.type === 'notice' && m.message) send({ type: 'notice', message: 'Distribuidor: ' + String(m.message).slice(0, 400) });
    });
    sock.on('error', e => { if (ws === sock) sock.lastError = e.message; });
    sock.on('close', code => {
      if (ws !== sock) return;
      const was = open; ws = null; open = false; rxOn = false;
      for (const c of [...channels]) c.fail('conexão com o distribuidor caiu');
      if (closed || mode !== 'nuvem') return;
      if (was) {
        audit.warn('saidas', 'distribuidor-caiu', 'Distribuidor Andrômeda: conexão caiu (' + code + '). Reconectando; lá as plataformas aguardam até 20 s.');
        send({ type: 'notice', message: 'A conexão com o Distribuidor Andrômeda caiu. Reconectando… As plataformas aguardam lá até 20 s, na mesma conexão.' });
        for (const r of remote.values()) if (r.want) tell(r, 'retrying', 'reconectando ao distribuidor');
      }
      const wait = code === 4001 ? 15000 : BACKOFF[Math.min(retries++, BACKOFF.length - 1)];
      retryTimer = setTimeout(connect, wait); retryTimer.unref?.();
    });
  }

  // Envio de um formato ao distribuidor, com a mesma forma de um processo do FFmpeg (o distribuidor local só sabe lidar com processos).
  function channel(g) {
    const child = new EventEmitter(), progress = new PassThrough(), stderr = new PassThrough();
    let sent = 0, done = false; const mine = ++seq[g];
    // Quanto deste envio já chegou ao distribuidor: o que ele confirmou (rx), ou o que saiu daqui se ele não confirma.
    child.acked = () => rxOn ? (rx[g][0] === mine ? rx[g][1] : 0) : sent;
    const finish = code => { if (done) return; done = true; clearInterval(timer); channels.delete(child); setImmediate(() => { progress.end(); stderr.end(); child.emit('close', code); }); };
    child.fail = why => { if (done) return; stderr.write(why); finish(1); };
    const stdin = new Writable({
      highWaterMark: 256 * 1024,
      write(chunk, _enc, cb) {
        if (done) { cb(); return; }
        if (!open || ws?.readyState !== 1) { cb(); child.fail('distribuidor indisponível'); return; }
        ws.send(Buffer.concat([Buffer.from([GROUP_BYTE[g]]), chunk]), err => { if (!err) sent += chunk.length; cb(); });
      },
      final(cb) { cb(); finish(0); },
    });
    stdin.on('error', () => {});
    const timer = setInterval(() => progress.write('total_size=' + child.acked() + '\n'), 1000); timer.unref?.();
    Object.assign(child, { stdin, stdout: null, stderr, stdio: [stdin, null, stderr, progress], pid: undefined, kill: () => child.fail('encerrado') });
    channels.add(child);
    if (!open || ws?.readyState !== 1) setImmediate(() => child.fail('distribuidor indisponível'));
    else tx({ type: 'stream', group: g, seq: mine });
    current[g] = child;
    return child;
  }

  function uplink(g) {
    const id = UP + g;
    if (!local.has(id)) {
      const aspect = g === 'v' ? '9:16' : '16:9', label = 'Envio ao Distribuidor (' + aspect + ')';
      // Saída de rede (conta para o Fluxo Adaptativo), com fila curta: ~8 s em 6 Mbit/s. Com o bitrate se ajustando, ela não enche;
      // se encher (internet abaixo até do piso), a imagem pula para o presente em vez de as plataformas ficarem 20 s atrasadas.
      const big = groups.get(g) === '3840:2160';
      local.add({ id, name: label, protocol: 'derive', aspect, internal: true, network: true, limit: (big ? 24 : 6) * 1024 * 1024, acked: () => current[g]?.acked() ?? 0, exact: () => rxOn, connect: () => channel(g), stallMs: 15000,
        reasonOf: s => /indispon|caiu/.test(String(s)) ? 'distribuidor indisponível' : 'conexão interrompida',
        onSlow: () => { audit.warn('saidas', 'envio-nuvem-lento', label + ': a internet não acompanha nem uma cópia.'); send({ type: 'notice', message: 'A internet de envio deste computador não está acompanhando nem a cópia única para o Distribuidor (' + aspect + '). Reduza o bitrate em Transmissão.' }); },
        onState: (state, reason) => { if (state === 'retrying') audit.warn('saidas', 'envio-nuvem-reconectando', label + ': ' + reason); } }, g);
    }
    local.start(id);
  }
  const groupWanted = g => [...remote.values()].some(r => r.groupId === g && r.want);

  // Plano B: o distribuidor não respondeu no começo da live — as plataformas saem deste computador.
  function fallBack() {
    if (everOpen || closed || mode !== 'nuvem') return;
    const why = ws?.lastError ? ' (' + ws.lastError + ')' : '';
    mode = 'local'; clearTimeout(retryTimer); const sock = ws; ws = null; try { sock?.terminate(); } catch { /* já fechado */ }
    for (const g of groups.keys()) if (local.has(UP + g)) local.stop(UP + g);
    const m = 'O Distribuidor Andrômeda não respondeu' + why + '. As plataformas estão saindo deste computador (como antes). Confira o servidor e a internet; com 3 ou mais plataformas, a internet de envio pode não comportar.';
    audit.warn('saidas', 'distribuidor-indisponivel', m); send({ type: 'notice', message: m }); send({ type: 'distribution', mode: 'local', state: 'fallback' });
    for (const r of [...remote.values()]) { remote.delete(r.dest.id); local.add(r.dest, r.groupId); if (r.want) local.start(r.dest.id); }
  }

  const isRemote = id => remote.has(id);
  return {
    // Escolhe onde as plataformas ficam nesta live (antes de adicionar os destinos).
    useCloud(on) {
      if (!on || !cloud) { mode = 'local'; return false; }
      mode = 'nuvem'; connect();
      fallbackTimer = setTimeout(fallBack, fallbackMs); fallbackTimer.unref?.();
      return true;
    },
    get mode() { return mode; },
    session,
    group(id, opts = {}) { const f = local.group(id, opts); if (opts.size || !groups.has(id)) groups.set(id, opts.size || groups.get(id) || '1920:1080'); tx({ type: 'group', id, size: groups.get(id) }); return f; },
    feed: (g, chunk) => local.feed(g, chunk),
    add(dest, gid) {
      if (dest.internal || mode !== 'nuvem') return local.add(dest, gid);
      if (remote.has(dest.id)) return remote.get(dest.id);
      if (!groups.has(gid)) groups.set(gid, '1920:1080');
      const r = { dest, groupId: gid, want: false, state: 'standby', reason: '', kbps: 0, since: 0, dropped: 0 };
      remote.set(dest.id, r); tx({ type: 'add', group: gid, destination: wire(dest) }); return r;
    },
    has: id => isRemote(id) || local.has(id),
    update(id, dest) { const r = remote.get(id); if (!r) return local.update(id, dest); if (r.want) return false; r.dest = dest; r.reason = ''; tx({ type: 'add', group: r.groupId, destination: wire(dest) }); return true; },
    groupOf: id => remote.get(id)?.groupId ?? local.groupOf(id),
    restart: (id, dest) => local.restart(id, dest),
    start(id) {
      const r = remote.get(id); if (!r) return local.start(id);
      if (r.want) return true;
      r.want = true; r.since = 0; audit.info('saidas', 'destino-ligado', r.dest.name + ': entrando no ar pelo Distribuidor Andrômeda', { protocolo: r.dest.protocol, formato: r.dest.aspect });
      uplink(r.groupId); tell(r, 'connecting'); tx({ type: 'start', id }); return true;
    },
    stop(id) {
      const r = remote.get(id); if (!r) return local.stop(id);
      r.want = false; tx({ type: 'stop', id }); audit.info('saidas', 'destino-desligado', r.dest.name + ': saiu do ar');
      if (!open) tell(r, 'off');
      if (!groupWanted(r.groupId) && local.has(UP + r.groupId)) local.stop(UP + r.groupId);
      return true;
    },
    // Codificador recomeçou com tempos novos: o distribuidor reabre as plataformas; a emenda (mesma linha do tempo) passa direto.
    resetGroup(g, opts = {}) { if (!opts.splice) tx({ type: 'reset', group: g }); local.resetGroup(g, opts); },
    endGroup(g) { tx({ type: 'end', group: g }); local.endGroup(g); for (const r of remote.values()) if (r.groupId === g && r.want) { r.want = false; } },
    close() {
      closed = true; clearTimeout(retryTimer); clearTimeout(fallbackTimer); local.close();
      const sock = ws; if (sock) { tx({ type: 'close' }); setTimeout(() => { try { sock.close(1000); } catch { /* já fechado */ } }, 500).unref?.(); }
    },
    status: () => [...local.status().filter(s => !String(s.id).startsWith(UP)), ...[...remote.values()].map(r => ({ id: r.dest.id, name: r.dest.name, protocol: r.dest.protocol, aspect: r.dest.aspect, state: r.state, reason: r.reason, kbps: r.state === 'sending' ? r.kbps : 0, since: r.since, dropped: r.dropped, via: 'nuvem' }))],
    pressure: g => local.pressure(g),
    running: () => local.running(),
    isRunning: id => local.isRunning(id),
  };
}

module.exports = { createDistribution, cloudConfig };
