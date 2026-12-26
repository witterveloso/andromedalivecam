'use strict';
const os = require('node:os');
/*
 * Saídas Andrômeda — distribuidor próprio de destinos.
 *
 * A imagem continua sendo codificada UMA vez por formato (16:9 e 9:16). O codificador entrega o resultado já pronto
 * (H.264 + AAC, em FLV interno) ao serviço, e o serviço repassa a mesma imagem a cada destino por uma conexão própria:
 *
 *   codificador 16:9 ──► distribuidor ──► YouTube   (RTMPS)   ← liga e desliga sozinho, com a live no ar
 *                                     ├──► Facebook  (RTMPS)
 *                                     └──► Servidor  (SRT)
 *
 * - Cada destino é um processo separado que só copia (não codifica de novo): custa quase nada de processador.
 * - Ligar um destino no meio da live: ele recebe primeiro o último quadro-chave guardado (cache do GOP, até 2 s) e entra
 *   no ar em seguida, sem esperar e sem imagem quebrada no começo.
 * - Desligar um destino: só aquela conexão termina, com o encerramento correto para a plataforma. Os outros nem percebem.
 * - Queda de um destino: ele reconecta sozinho (1, 2, 4, 8 e depois a cada 15 s), recomeçando de um quadro-chave.
 * - Destino lento: cada um tem a própria fila (~16 MB, cerca de 20 s em 6 Mbps). Se a fila encher, só ele descarta até o
 *   próximo quadro-chave; o codificador, a gravação e os outros destinos seguem sem esperar ninguém.
 * - Gravação Andrômeda: cada gravação (16:9 e 9:16) é uma saída daqui, como um destino, com fila grande (minutos de disco
 *   travado sem perder nada), vigia própria e reinício sozinho em parte nova, sem tocar na transmissão (publish.cjs).
 */
const { FLASHVER, redact } = require('./encoder.cjs');

const BACKOFF = [500, 1500, 3000, 6000, 12000];
const CONNECT_MS = 12000;     // sem enviar nada 20 s depois de receber imagem: tenta de novo
const STALL_MS = 15000;       // enviando e parou de avançar por 15 s: conexão presa, reconecta
const CACHE_MAX = 24 * 1024 * 1024;

/* ---------- leitura do FLV interno (como um servidor RTMP: cabeçalhos guardados + GOP desde o último quadro-chave) ----------
 * Formato interno entre o codificador e os destinos: FLV. Estrutura simples (cada etiqueta diz o próprio tamanho), com a
 * configuração do vídeo (SPS/PPS) e do som (AAC) em etiquetas próprias no começo: guardadas aqui e repetidas para quem entra
 * depois. (MPEG-TS seria o natural, mas o FFmpeg empacotado falha ao LER MPEG-TS em alguns processadores; gerar funciona.) */
const FLV_HEAD = 13; // assinatura FLV (9) + tamanho da etiqueta anterior (4)

function createFeed() {
  return { head: null, meta: null, avc: null, aac: null, rest: null, cache: [], cacheBytes: 0, cacheOk: false, keys: 0, bytes: 0 };
}

// Recebe um pedaço do codificador e devolve { data (etiquetas inteiras), firstKey } atualizando cabeçalhos e cache.
// Instante (ms) de uma etiqueta FLV: 24 bits + 8 bits de extensão.
// Emenda: quadro-chave mais de 10 s ANTES do último instante enviado = o relógio da fonte recomeçou (não é a mesma linha do tempo).
const REWIND_MS = 10000;
const tsOf = (b, p) => ((b[p + 7] << 24) | (b[p + 4] << 16) | (b[p + 5] << 8) | b[p + 6]) >>> 0;
const setTs = (b, p, ts) => { b[p + 4] = (ts >>> 16) & 255; b[p + 5] = (ts >>> 8) & 255; b[p + 6] = ts & 255; b[p + 7] = (ts >>> 24) & 255; };

function scan(feed, chunk) {
  let buf = feed.rest ? Buffer.concat([feed.rest, chunk]) : chunk, pos = 0;
  if (!feed.head || feed.splice) {
    if (buf.length < FLV_HEAD) { feed.rest = Buffer.from(buf); return { data: buf.subarray(0, 0), firstKey: -1 }; }
    if (buf[0] !== 0x46 || buf[1] !== 0x4c || buf[2] !== 0x56) throw Error('saída interna do codificador não é FLV');
    if (!feed.head) feed.head = Buffer.from(buf.subarray(0, FLV_HEAD));
    // Emenda: um processo novo continuou a mesma linha do tempo (ex.: 9:16 com enquadramento novo). A assinatura dele é
    // pulada; a configuração nova (SPS/PPS) é guardada e vai aos destinos antes do primeiro quadro-chave do processo novo.
    if (feed.splice) { feed.splice = false; feed.spliced = true; feed.after = feed.lastTs ?? -1; feed.avc = null; feed.aac = null; feed.cache = []; feed.cacheBytes = 0; feed.cacheOk = false; }
    // 0.62 (emenda sem queda): o processo novo recomeça os tempos do zero. Em vez de depender do FFmpeg (-copyts muda de
    // comportamento entre versões), o próprio distribuidor reescreve os instantes: o trecho novo continua de onde o antigo
    // parou, mais o tempo de relógio que passou entre os dois (como os distribuidores de nuvem fazem quando a fonte reconecta).
    if (feed.rebaseNext) { feed.rebaseNext = false; feed.rebasing = true; feed.offset = null; feed.after = -1; }
    pos = FLV_HEAD;
  }
  const from = pos; let firstKey = -1, lastKey = -1, media = false;
  while (pos + 11 <= buf.length) {
    const type = buf[pos] & 0x1f, size = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3], total = 11 + size + 4;
    if (pos + total > buf.length) break;
    const d = pos + 11, tag = () => Buffer.from(buf.subarray(pos, pos + total));
    if (feed.rebasing && (type === 8 || type === 9)) {
      if (feed.offset == null) feed.offset = (feed.lastTs ?? 0) + Math.max(34, Math.min(60000, Date.now() - (feed.lastWall || Date.now()))) - tsOf(buf, pos);
      setTs(buf, pos, Math.max(0, tsOf(buf, pos) + feed.offset));
    }
    if (type === 18 && !media && !feed.avc) feed.meta = tag();
    else if (type === 9 && size >= 2) {
      const frame = buf[d] >> 4, codec = buf[d] & 0x0f, packet = buf[d + 1];
      if (codec === 7 && packet === 0) feed.avc = tag();
      // 0.61: emenda cuja linha do tempo voltou (relógio recomeçado): esperar o instante antigo deixaria os destinos sem imagem.
      // Desiste da emenda; feed() reabre os destinos do zero com a configuração nova.
      else if (codec === 7 && packet === 1 && frame === 1 && feed.after >= 0 && tsOf(buf, pos) + REWIND_MS < feed.after) { feed.after = -1; feed.rewound = true; if (firstKey < 0) firstKey = pos - from; lastKey = pos - from; media = true; }
      else if (codec === 7 && packet === 1 && frame === 1 && !(feed.after >= 0 && tsOf(buf, pos) <= feed.after)) { if (firstKey < 0) firstKey = pos - from; lastKey = pos - from; media = true; feed.after = -1; }
      else media = true;
      // Borda ao vivo (0.51): instante do último quadro codificado que chegou. O atraso de cada saída é medido contra ela.
      if (codec === 7 && packet === 1 && !(feed.after >= 0)) feed.edge = tsOf(buf, pos);
    } else if (type === 8 && size >= 2) {
      if (buf[d] >> 4 === 10 && buf[d + 1] === 0) feed.aac = tag(); else media = true;
    }
    if (type === 9 && !(feed.after >= 0)) { feed.lastTs = tsOf(buf, pos); feed.lastWall = Date.now(); }
    pos += total;
  }
  const data = buf.subarray(from, pos);
  feed.rest = pos < buf.length ? Buffer.from(buf.subarray(pos)) : null;
  feed.bytes += data.length;
  if (lastKey >= 0) { const g = data.subarray(lastKey); feed.cache = [g]; feed.cacheBytes = g.length; feed.cacheOk = true; feed.keys++; }
  else if (feed.cacheOk && data.length) { feed.cache.push(data); feed.cacheBytes += data.length; if (feed.cacheBytes > CACHE_MAX) { feed.cache = []; feed.cacheBytes = 0; feed.cacheOk = false; } }
  return { data, firstKey };
}
// O que um destino recebe antes da primeira imagem: assinatura, metadados e configuração do vídeo e do som.
const header = feed => feed.head && feed.avc ? [feed.head, ...(feed.meta ? [feed.meta] : []), feed.avc, ...(feed.aac ? [feed.aac] : [])] : null;

/* ---------- argumentos do processo de cada destino (só copia, não codifica) ---------- */

// 30 fps cravados: o FLV interno (como todo RTMP) guarda o tempo em milissegundos, então os quadros chegam a 33/34 ms.
// No SRT (MPEG-TS, relógio de 90 kHz) cada quadro volta para a grade exata de 1/30 s (33,333 ms), sem recodificar.
const CFR30 = require('./encoder.cjs').CFR30;

const INPUT = ['-hide_banner', '-loglevel', 'warning', '-nostdin', '-nostats', '-probesize', '500000', '-analyzeduration', '300000', '-f', 'flv', '-i', 'pipe:0',
  '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-progress', 'pipe:3', '-stats_period', '1'];
// Fila do sistema por conexão (0.51). Sem limite, o Windows e o Linux deixam a fila TCP de envio crescer até alguns MB: segundos de
// imagem escondidos do Andrômeda, que achava que a plataforma estava em dia enquanto ela ficava para trás. Com o limite, o atraso
// aparece na hora para o Fluxo Adaptativo. O tamanho ainda leva 6 Mbit/s com 600 ms de ida e volta (e 4K com o quádruplo).
// (O Linux dobra o valor pedido; o Windows usa o valor como está.)
const sendBuffer = big => (process.platform === 'win32' ? 512 : 256) * 1024 * (big ? 4 : 1);
function outputArgs(dest, { big = false } = {}) {
  // Saída interna (ex.: o 9:16 criado a partir da imagem 16:9): os argumentos vêm prontos de quem a criou.
  if (dest.protocol === 'derive') return dest.args;
  if (dest.protocol === 'srt') return [...INPUT, '-bsf:v', CFR30, '-f', 'mpegts', dest.target];
  return [...INPUT, '-f', 'flv', '-flvflags', 'no_duration_filesize', '-rtmp_flashver', FLASHVER, '-rw_timeout', '10000000', '-send_buffer_size', String(sendBuffer(big)), dest.target];
}

// Motivo legível da queda de um destino, a partir do que o processo escreveu.
function reasonOf(stderr) {
  const s = String(stderr);
  // No Windows o FFmpeg descreve a recusa pelo número do erro (WSAECONNREFUSED = 10061; ECONNREFUSED do runtime = 107 ou 138).
  if (/Connection refused|ECONNREFUSED|actively refused|10061|Error number -(107|111|138) occurred/i.test(s)) return 'conexão recusada';
  if (/Failed to resolve|Name or service not known|getaddrinfo|No such host/i.test(s)) return 'endereço não encontrado';
  if (/timed out|timeout|Operation timed out/i.test(s)) return 'tempo esgotado';
  if (/Server error|NetStream|40[13]|Unauthorized|Forbidden|not authorized|Authentication|rejected|REJ_/i.test(s)) return 'recusado pelo servidor (confira a chave, o stream ID ou a senha)';
  if (/Protocol not found|Unknown protocol/i.test(s)) return 'protocolo indisponível neste computador';
  if (/Connection to tcp:\/\/\S+ failed|Cannot open connection/i.test(s)) return 'sem conexão com o servidor';
  if (/Broken pipe|reset by peer|End of file|I\/O error/i.test(s)) return 'conexão interrompida';
  return 'conexão interrompida';
}

/* ---------- distribuidor ---------- */

// place: onde este distribuidor roda. 'mesa' (este computador) ou 'nuvem' (Distribuidor Andrômeda): os avisos dizem a causa certa.
function createOutputs({ ffmpeg, spawnProcess, send = () => {}, audit = { info() {}, warn() {}, error() {} }, now = () => Date.now(), tickMs = 1000, place = 'mesa' }) {
  const cloud = place === 'nuvem';
  const feeds = new Map(), outputs = new Map();
  let closing = false, uplinkWarnAt = -Infinity;
  const emit = (o, state, reason = '') => {
    if (o.state === state && o.reason === reason) return;
    o.state = state; o.reason = reason;
    if (o.dest.internal) { o.dest.onState?.(state, reason); return; } // saída interna: quem a criou decide o que mostrar
    send({ type: 'destination', id: o.dest.id, state, reason, protocol: o.dest.protocol });
  };

  function group(id, { size } = {}) {
    if (!feeds.has(id)) feeds.set(id, { ...createFeed(), limit: size === '3840:2160' ? 64 * 1024 * 1024 : 16 * 1024 * 1024, ended: false });
    return feeds.get(id);
  }

  // f e from: o grupo e o instante (ms) do primeiro quadro desta escrita, para medir o atraso real de cada saída (0.51).
  function write(o, parts, f, from) {
    const stdin = o.child?.stdin; if (!stdin || stdin.destroyed || o.ending) return;
    let n = 0; for (const p of parts) { stdin.write(p); n += p.length; }
    if (!o.fedAt) o.fedAt = now();
    if (!f || f.edge == null) return;
    if (o.t0 == null && from != null) o.t0 = from;
    o.inTs = f.edge; o.wrote += n;
    // Saída que sabe quanto já chegou do outro lado (o envio ao Distribuidor): guarda onde cada instante ficou no fluxo de bytes.
    if (o.dest.acked) { o.marks.push([o.wrote, f.edge]); if (o.marks.length > 6000) o.marks.splice(0, 2000); }
  }

  /* ---------- atraso real de cada saída (0.51, Fluxo Adaptativo) ----------
   * Quantos segundos de imagem ainda não saíram deste computador por aquela conexão: a diferença entre a borda ao vivo (último
   * quadro que o codificador entregou) e o que a conexão já levou. Mede a fila do programa, a do sistema e a do processo:
   *  - plataforma (processo do FFmpeg): o próprio FFmpeg diz até que instante já enviou (out_time), a cada segundo;
   *  - envio ao Distribuidor: o servidor diz quantos bytes já recebeu (rx), e cada byte sabe a que instante pertence. */
  function lagOf(o, f, t) {
    if (f.edge == null || o.inTs == null) return 0;
    if (o.dest.acked) {
      const a = o.dest.acked(), m = o.marks;
      while (m.length && m[0][0] <= a) m.shift();
      return Math.max(0, (f.edge - (m.length ? m[0][1] : o.inTs)) / 1000);
    }
    const queued = (o.child?.stdin?.writableLength || 0) / Math.max(f.bps || 0, 1);
    if (o.t0 == null || o.outTime == null) return Math.max(0, (f.edge - o.inTs) / 1000) + queued;
    // Entre dois relatórios (1 s) a saída anda no ritmo medido entre os dois últimos (no máximo o tempo real): uma internet que
    // leva 90% da imagem aparece como atraso subindo 0,1 s por segundo já, sem esperar o processo travar de vez. Parado há
    // mais que 1,25 s, o atraso cresce no tempo real.
    const sent = o.outTime + Math.min((t - o.outAt) / 1000, 1.25) * Math.min(1, o.outSpeed ?? 1);
    return Math.max(0, (f.edge - o.t0) / 1000 - sent);
  }

  // O codificador do formato mandou mais um pedaço: guarda o necessário e repassa a cada destino ligado.
  function feed(groupId, chunk) {
    const f = feeds.get(groupId); if (!f || f.ended) return;
    const wasSplice = f.spliced; const { data, firstKey } = scan(f, chunk); if (!data.length) return;
    if (f.spliced && !wasSplice) for (const o of outputs.values()) if (o.groupId === groupId && o.child && !o.ending) { o.mode = 'key'; o.splice = true; }
    if (f.spliced && firstKey >= 0) f.spliced = false;
    if (f.rewound) {
      f.rewound = false; f.spliced = false;
      audit.warn('saidas', 'emenda-recusada', 'A imagem recomeçou com tempos anteriores: os destinos reabrem a conexão do zero.');
      for (const o of outputs.values()) if (o.groupId === groupId && o.child && o.want && !o.ending) { o.dest.onReset?.(); o.restartNow = true; end(o, 2000); }
      return;
    }
    for (const o of outputs.values()) {
      if (o.groupId !== groupId || !o.child || o.ending) continue;
      const queued = o.child.stdin.writableLength, limit = o.dest.limit || f.limit;
      if (o.mode === 'live') {
        if (queued > limit) {
          o.mode = 'key'; o.dropped++; o.lagAt = now();
          // Vários destinos atrasados ao mesmo tempo = a internet de ENVIO não comporta tudo (cada destino usa o bitrate inteiro): avisa a mesa uma vez por minuto.
          const lagging = [...outputs.values()].filter(x => x.lagAt && now() - x.lagAt < 20000 && !x.dest.internal);
          if (lagging.length >= 2 && now() - uplinkWarnAt > 60000) { uplinkWarnAt = now(); const m = cloud ? lagging.length + ' plataformas estão recebendo mais devagar do que a imagem chega ao servidor. Elas pulam alguns segundos e seguem no ar; se repetir, reduza o bitrate em Transmissão.' : lagging.length + ' destinos estão atrasados ao mesmo tempo: a internet de envio deste computador não comporta todas as saídas. Reduza o bitrate em Transmissão ou desligue um destino; as outras continuam no ar.'; audit.warn('saidas', 'envio-no-limite', m, { destinos: lagging.map(x => x.dest.name) }); send({ type: 'notice', message: m }); }
          if (now() - o.slowAt > 30000 && o.dest.onSlow) { o.slowAt = now(); o.dest.onSlow(); }
          else if (now() - o.slowAt > 30000) { o.slowAt = now(); const m = o.dest.name + ': a conexão não está acompanhando. Este destino pula alguns segundos; os outros seguem normais.'; audit.warn('saidas', 'destino-lento', m, { destino: o.dest.name }); send({ type: 'notice', message: m }); }
          continue;
        }
        write(o, [data], f);
      } else if (o.mode === 'key' && firstKey >= 0 && queued < limit / 2 && header(f)) {
        // Depois de uma emenda, a conexão continua: vão só a configuração nova e a imagem a partir do quadro-chave.
        if (o.splice) { o.splice = false; write(o, [f.avc, ...(f.aac ? [f.aac] : []), data.subarray(firstKey)], f); }
        else write(o, [...header(f), data.subarray(firstKey)], f, tsOf(data, firstKey));
        o.mode = 'live';
      }
    }
  }

  function launch(o) {
    if (o.child || !o.want || closing) return;
    const f = feeds.get(o.groupId); if (!f || f.ended) return;
    // Saída que não é um processo (o envio para o Distribuidor Andrômeda na nuvem): quem a criou entrega um objeto com a mesma forma.
    const child = o.dest.connect ? o.dest.connect() : spawnProcess(ffmpeg, outputArgs(o.dest, { big: f.limit > 16 * 1024 * 1024 }), { shell: false, windowsHide: true, stdio: ['pipe', o.dest.onStdout ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    // Saída interna que produz outra imagem (o 9:16): o que ela gera vira a entrada de outro grupo do distribuidor.
    if (o.dest.onStdout) child.stdout.on('data', d => { if (o.child === child) o.dest.onStdout(d); });
    o.dest.onStart?.();
    // Processos pesados do próprio serviço (o 9:16) rodam com prioridade abaixo do normal: se o computador apertar, quem cede é ele, nunca a mesa nem a codificação principal.
    if (o.dest.lowPriority && child.pid) { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* sem permissão: segue normal */ } }
    Object.assign(o, { child, ending: false, fedAt: 0, sentBytes: 0, advancedAt: 0, framesOut: 0, frameMoved: false, progress: '', stderr: '', launchedAt: now(), t0: null, inTs: null, outTime: null, outAt: 0, outSpeed: null, wrote: 0, marks: [], kbpsAvg: 0 });
    emit(o, o.everSent ? 'retrying' : 'connecting', o.everSent ? o.reason || 'reconectando' : '');
    child.stdin.on('error', () => { /* o processo saiu: o fechamento decide o que fazer */ });
    child.on('error', () => { o.stderr = (o.stderr + 'spawn failed').slice(-4096); });
    child.stderr.on('data', d => { o.stderr = (o.stderr + redact(d.toString(), { destinations: [o.dest] })).slice(-4096); });
    child.stdio[3].on('data', d => {
      o.progress += d.toString(); let i;
      while ((i = o.progress.indexOf('\n')) >= 0) {
        const line = o.progress.slice(0, i).trim(); o.progress = o.progress.slice(i + 1);
        // Quadros produzidos também contam como avanço: a saída que gera o 9:16 escreve pelo "tee", e aí o FFmpeg informa
        // total_size=N/A. Sem isto, o vigia achava que ela tinha travado e a reiniciava a cada 20 s (buraco no Instagram/TikTok).
        if (line.startsWith('frame=')) { const fr = Number(line.slice(6)); if (fr > o.framesOut) { o.framesOut = fr; o.frameMoved = true; } continue; }
        // Velocidade do processo (1,00x = acompanha o tempo real). Abaixo de 0,92x por 6 s seguidos: o computador não dá conta, e quem criou a saída decide o que fazer.
        // Até que instante da imagem o processo já enviou (relativo ao primeiro quadro que recebeu): mede o atraso real (0.51).
        if (line.startsWith('out_time_us=')) { const us = Number(line.slice(12)); if (Number.isFinite(us)) { const at = now(), tm = us / 1e6; if (o.outTime != null && at - o.outAt >= 300) o.outSpeed = Math.max(0, (tm - o.outTime) / ((at - o.outAt) / 1000)); o.outTime = tm; o.outAt = at; } continue; }
        if (line.startsWith('speed=')) { const sp = parseFloat(line.slice(6)); if (o.dest.onLag && o.state === 'sending' && now() - o.launchedAt > 15000 && Number.isFinite(sp)) { o.slowCount = sp < 0.92 ? (o.slowCount || 0) + 1 : 0; if (o.slowCount >= 6) { o.slowCount = 0; o.dest.onLag(sp); } } continue; }
        if (!line.startsWith('total_size=')) continue;
        if (o.ending || !o.want || o.child !== child) continue; // saindo do ar: o último relatório do processo não conta como "no ar"

        const total = Number(line.slice(11)), grew = Number.isFinite(total) && total > o.sentBytes, moved = o.frameMoved; o.frameMoved = false;
        if (!grew && !moved) continue;
        const t = now();
        if (grew) { if (o.advancedAt) { o.kbps = Math.round((total - o.sentBytes) * 8 / Math.max(1, t - o.advancedAt)); o.kbpsAvg = o.kbpsAvg ? o.kbpsAvg * 0.7 + o.kbps * 0.3 : o.kbps; } o.sentBytes = total; }
        o.advancedAt = t;
        if (o.state !== 'sending') {
          if (o.everSent) audit.info('saidas', 'destino-recuperado', o.dest.name + ' voltou a receber');
          else audit.info('saidas', 'destino-no-ar', o.dest.name + ' no ar', { protocolo: o.dest.protocol, formato: o.dest.aspect });
          o.everSent = true; o.since = o.since || t; emit(o, 'sending');
        }
        if (t - o.launchedAt > 30000) o.retries = 0; // ficou no ar: a próxima queda recomeça a espera do início
      }
    });
    // Começa do último quadro-chave guardado, se houver; senão espera o próximo.
    if (f.cacheOk && header(f)) { o.mode = 'live'; write(o, [...header(f), ...f.cache], f, tsOf(f.cache[0], 0)); } else o.mode = 'key';
    child.on('close', code => {
      const wasWanted = o.want && !closing && !o.restartNow;
      clearTimeout(o.killTimer); o.child = null; o.ending = false;
      if (o.restartNow) { o.restartNow = false; if (o.want && !closing) launch(o); return; }
      if (!wasWanted) { o.since = 0; emit(o, 'off'); o.dest.onEnd?.(); return; }
      const reason = (o.dest.reasonOf || reasonOf)(o.stderr), wait = BACKOFF[Math.min(o.retries, BACKOFF.length - 1)]; o.retries++;
      audit.warn('saidas', 'destino-reconectando', o.dest.name + ': ' + reason + '. Nova tentativa em ' + Math.round(wait / 1000) + ' s.', { codigo: code, log: o.stderr.slice(-800) });
      emit(o, 'retrying', reason);
      o.retryTimer = setTimeout(() => launch(o), wait); o.retryTimer.unref?.();
    });
  }

  function end(o, killAfter = 5000) {
    if (!o.child || o.ending) return;
    o.ending = true;
    try { o.child.stdin.end(); } catch { /* já fechado */ }
    o.killTimer = setTimeout(() => { try { o.child?.kill('SIGKILL'); } catch { /* já saiu */ } }, killAfter); o.killTimer.unref?.();
  }

  // Vigia: destino que não começa a enviar ou que parou de avançar é reiniciado (a conexão ficou presa).
  const watch = setInterval(() => {
    const t = now();
    // Internet de envio no limite (0.46): percebida em ~3 s pela fila de cada plataforma medida em SEGUNDOS de imagem (antes, só
    // depois de a fila de 16 MB encher, ~20 s de atraso). Duas ou mais plataformas atrasando juntas = o envio não comporta todas.
    for (const f of feeds.values()) { const b = f.bytes - (f.lastBytes || 0), r = b * 1000 / tickMs; f.lastBytes = f.bytes; f.bps = f.bps ? f.bps * 0.8 + r * 0.2 : r; }
    for (const o of outputs.values()) {
      const f = feeds.get(o.groupId), q = o.child?.stdin?.writableLength || 0;
      const on = o.child && !o.ending && o.want && !o.dest.internal && f?.bps > 20000;
      o.behind = on && o.mode === 'live' && q / f.bps > 2.5 ? (o.behind || 0) + 1 : 0;
      // Taxa que realmente sai (o que a conexão aceitou) abaixo da taxa da imagem: a fila cresce, mesmo que escondida no sistema.
      o.slowRate = on && o.state === 'sending' && t - o.launchedAt > 8000 && o.kbps > 0 && o.kbps * 125 < f.bps * 0.85 ? (o.slowRate || 0) + 1 : 0;
    }
    const behind = [...outputs.values()].filter(o => o.behind >= 3 || o.slowRate >= 6);
    if (behind.length >= 2 && t - uplinkWarnAt > 60000) {
      uplinkWarnAt = t;
      const live = [...outputs.values()].filter(o => o.child && o.want && !o.dest.internal), need = live.reduce((n, o) => n + (feeds.get(o.groupId)?.bps || 0) * 8 / 1e6, 0), got = live.reduce((n, o) => n + (o.kbps || 0) / 1000, 0);
      // No servidor, a causa não é a internet do computador da mesa (ela manda uma cópia só): as plataformas estão aceitando devagar,
      // ou a imagem chegou em rajada depois de uma pausa da mesa. O aviso diz isso, sem mandar usar o distribuidor que já está em uso.
      const m = cloud
        ? live.length + ' plataformas estão recebendo do servidor mais devagar que a imagem: pedem cerca de ' + need.toFixed(1) + ' Mbit/s e estão levando ' + got.toFixed(1) + ' Mbit/s. Elas seguem no ar e pulam alguns segundos se precisar. Se repetir, reduza o bitrate em Transmissão.'
        : 'A internet de envio deste computador não comporta ' + live.length + ' plataformas ao mesmo tempo: elas pedem cerca de ' + need.toFixed(1) + ' Mbit/s e estão saindo ' + got.toFixed(1) + ' Mbit/s. Use o Distribuidor Andrômeda (nuvem), que recebe uma cópia só e manda para todas, ou desligue um destino.';
      audit.warn('saidas', cloud ? 'plataformas-lentas' : 'envio-insuficiente', m, { plataformas: live.map(o => o.dest.name), precisaMbps: +need.toFixed(1), saindoMbps: +got.toFixed(1) });
      send({ type: 'notice', message: m }); if (!cloud) send({ type: 'uplink', need: +need.toFixed(1), got: +got.toFixed(1), count: live.length });
    }
    for (const o of outputs.values()) {
      if (!o.child || o.ending || !o.want) continue;
      const stuck = o.state === 'sending' ? o.advancedAt && t - o.advancedAt > (o.dest.stallMs || STALL_MS) : o.fedAt && t - o.fedAt > (o.dest.stallMs || CONNECT_MS);
      if (stuck) { o.stderr = (o.stderr + (o.state === 'sending' ? ' timed out (parou de enviar)' : ' timed out (sem resposta)')).slice(-4096); try { o.child.kill('SIGKILL'); } catch { /* já saiu */ } }
    }
  }, tickMs);
  watch.unref?.();

  const api = {
    group,
    feed,
    add(dest, groupId) {
      if (outputs.has(dest.id)) return outputs.get(dest.id);
      const o = { dest, groupId, want: false, state: 'standby', reason: '', child: null, mode: 'key', retries: 0, dropped: 0, slowAt: 0, kbps: 0, since: 0, everSent: false };
      outputs.set(dest.id, o); return o;
    },
    has: id => outputs.has(id),
    // Configuração nova de um destino fora do ar (o operador trocou a chave ou o servidor antes de pô-lo no ar).
    update(id, dest) {
      const o = outputs.get(id); if (!o || o.child || o.want) return false;
      o.dest = dest; o.reason = ''; return true;
    },
    groupOf: id => outputs.get(id)?.groupId,
    // Troca a configuração de uma saída que está no ar e reabre o processo (ex.: novo enquadramento do 9:16).
    restart(id, dest) {
      const o = outputs.get(id); if (!o) return false;
      if (dest) o.dest = dest;
      if (o.child && o.want) { o.restartNow = true; end(o, 2000); } else if (o.want) launch(o);
      return true;
    },
    // Liga um destino: no ar em segundos, sem tocar nos outros.
    start(id) {
      const o = outputs.get(id); if (!o || closing) return false;
      if (o.want && o.child) return true;
      o.want = true; o.retries = 0; o.everSent = false; o.since = 0; clearTimeout(o.retryTimer);
      audit.info('saidas', 'destino-ligado', o.dest.name + ': entrando no ar', { protocolo: o.dest.protocol, formato: o.dest.aspect });
      launch(o); return true;
    },
    // Desliga um destino: só aquela conexão termina, com encerramento correto para a plataforma.
    stop(id) {
      const o = outputs.get(id); if (!o) return false;
      o.want = false; clearTimeout(o.retryTimer);
      audit.info('saidas', 'destino-desligado', o.dest.name + ': saiu do ar');
      if (o.child) { emit(o, 'stopping'); end(o, 4000); } else { o.since = 0; emit(o, 'off'); }
      return true;
    },
    // O codificador do formato foi reiniciado: começa do zero (tabelas novas, tempos novos) e os destinos ligados reabrem a conexão.
    resetGroup(groupId, { splice = false, rebase = false } = {}) {
      const f = feeds.get(groupId); if (!f) return;
      // Emenda (processo novo): os destinos continuam conectados e só pulam para o quadro-chave novo. rebase: o processo novo
      // recomeça os tempos do zero e o distribuidor os continua (0.62); sem rebase, ele já continua a mesma linha do tempo (9:16).
      if (splice && f.head) { Object.assign(f, { rest: null, splice: true, rebaseNext: rebase, ended: false }); return; }
      Object.assign(f, createFeed(), { ended: false });
      // Quem cria outra imagem a partir desta (o 9:16) fica sabendo: a próxima abertura dele começa do zero (tempos novos), sem emenda.
      for (const o of outputs.values()) if (o.groupId === groupId) { o.dest.onReset?.(); if (o.child && o.want) { o.restartNow = true; end(o, 2000); } }
    },
    // O codificador do formato terminou: os destinos dele encerram com o fim do sinal.
    endGroup(groupId) {
      const f = feeds.get(groupId); if (f) f.ended = true;
      for (const o of outputs.values()) if (o.groupId === groupId) { o.want = false; clearTimeout(o.retryTimer); if (o.child) end(o, 6000); else if (o.state !== 'standby') emit(o, 'off'); }
    },
    close() {
      closing = true; clearInterval(watch);
      for (const o of outputs.values()) { o.want = false; clearTimeout(o.retryTimer); if (o.child) end(o, 6000); }
    },
    // Pressão de envio de um formato (0.51): o atraso da pior saída de rede que está no ar, a taxa que ela aceita e quantas há.
    // Gravação e 9:16 (saídas internas) não contam; o envio ao Distribuidor conta (dest.network). null = nada para medir.
    pressure(groupId) {
      const f = feeds.get(groupId); if (!f || f.ended || !(f.bps > 20000) || f.edge == null) return null;
      const t = now(); let lag = 0, ratio = Infinity, out = Infinity, n = 0, worst = '', exact = true;
      for (const o of outputs.values()) {
        if (o.groupId !== groupId || !o.child || o.ending || !o.want || o.state !== 'sending' || (o.dest.internal && !o.dest.network)) continue;
        if (t - o.launchedAt < 4000) continue; // começando: o GOP guardado vai de uma vez e ainda está saindo
        n++; if (!o.dest.exact?.()) exact = false; // exato: quem recebe confirma o que chegou (Distribuidor atualizado)
        const l = lagOf(o, f, t); if (l >= lag) { lag = l; worst = o.dest.name; }
        if (o.kbpsAvg > 0) { ratio = Math.min(ratio, o.kbpsAvg * 125 / f.bps); out = Math.min(out, o.kbpsAvg * 1000); }
      }
      return n ? { lag, ratio: Number.isFinite(ratio) ? ratio : 0, out: Number.isFinite(out) ? out : 0, exact, outputs: n, worst, bps: Math.round(f.bps * 8) } : null;
    },
    status: () => [...outputs.values()].map(o => ({ id: o.dest.id, name: o.dest.name, protocol: o.dest.protocol, aspect: o.dest.aspect, state: o.state, reason: o.reason, kbps: o.state === 'sending' ? o.kbps : 0, since: o.since, dropped: o.dropped })),
    running: () => [...outputs.values()].filter(o => o.child).length,
    // Envio real deste distribuidor pela internet (kbit/s): plataformas ligadas daqui e o envio ao Distribuidor Andrômeda. Gravação e
    // 9:16 (saídas internas) não usam a internet. É o número do "SAÍDA" na barra da mesa (0.52; antes somava as plataformas da nuvem).
    upload: () => [...outputs.values()].reduce((n, o) => n + (o.child && o.want && o.state === 'sending' && (!o.dest.internal || o.dest.network) ? Math.round(o.kbpsAvg || o.kbps || 0) : 0), 0),
    isRunning: id => !!outputs.get(id)?.child,
  };
  return api;
}

module.exports = { createOutputs, outputArgs, reasonOf, _internal: { scan, createFeed, header, BACKOFF } };
