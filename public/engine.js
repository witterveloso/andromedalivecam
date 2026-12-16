/*
 * Motor Andrômeda — codificação própria no navegador.
 *
 * Caminho padrão (MediaRecorder): navegador codifica VP8 → serviço decodifica → x264 codifica de novo → plataforma. São duas
 * codificações de vídeo e uma decodificação por quadro, mais um gravador que entrega pedaços de 100 ms.
 *
 * Caminho do motor: a mesa codifica H.264 e Opus UMA vez, no próprio navegador (WebCodecs, com a placa de vídeo quando houver),
 * o empacotador próprio (mkvmux.js) leva cada pacote ao serviço assim que fica pronto, e o FFmpeg só copia o vídeo e converte o
 * som para AAC. Menos CPU, menos atraso e um único relógio: o instante de cada quadro e de cada bloco de som é o da mesa, e a
 * compensação de sincronismo é aplicada aqui, nesses instantes.
 *
 * Uso:
 *   const probe = await AndromedaEngine.probe({ width: 1280, height: 720, bitrate: 4e6 });   // { ok, hardware, codec, reason }
 *   const s = AndromedaEngine.create({ audioTrack, outputs: [{ id: 'h', canvas, width, height, bitrate, onChunk }], avSyncMs, onError });
 *   await s.start(); … s.restart('h'); … s.stop();
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.AndromedaEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FPS = 30, KEY_MS = 2000, AUDIO_BITRATE = 256000; // Opus 256 kb/s estéreo 48 kHz entre a mesa e o serviço (transparente: o AAC final não herda perdas)
  const hasApi = () => typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof AudioData !== 'undefined' && typeof MediaStreamTrackProcessor !== 'undefined';

  // Perfis em ordem de preferência. O nível acompanha a resolução (3.1 até 720p, 4.0 em 1080p).
  // 1080p30: High@4.1 (pedido pela Meta/Facebook), com 4.0 de reserva para codificadores que não aceitam 4.1. 4K: 5.1.
  const profiles = (width, height) => { const blocks = Math.ceil(width / 16) * Math.ceil(height / 16); const levels = blocks > 8192 ? ['33'] : blocks > 3600 ? ['29', '28'] : ['1f']; return ['64', '4d', '42'].flatMap(p => levels.map(level => 'avc1.' + p + '00' + level)); };
  const videoConfig = (o, codec, hardwareAcceleration) => ({ codec, width: o.width, height: o.height, bitrate: Math.round(o.bitrate), framerate: FPS, bitrateMode: 'constant', latencyMode: 'realtime', hardwareAcceleration, avc: { format: 'avc' } });

  // Descobre, neste computador, o que dá para usar. Nunca lança: devolve { ok:false, reason } para o plano B.
  async function probe(o = {}) {
    const need = { width: o.width || 1280, height: o.height || 720, bitrate: o.bitrate || 4e6 };
    if (!hasApi()) return { ok: false, reason: 'Este navegador não oferece o codificador de vídeo e áudio necessário (WebCodecs).' };
    let found = null;
    for (const hw of ['prefer-hardware', 'prefer-software']) {
      for (const codec of profiles(need.width, need.height)) {
        try { const r = await VideoEncoder.isConfigSupported(videoConfig(need, codec, hw)); if (r.supported) { found = { codec, hardware: hw === 'prefer-hardware', config: r.config }; break; } } catch { /* tenta o próximo */ }
      }
      if (found) break;
    }
    if (!found) return { ok: false, reason: 'O codificador H.264 do navegador não está disponível neste computador.' };
    let audio = false; try { audio = (await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: AUDIO_BITRATE })).supported; } catch { /* sem áudio */ }
    if (!audio) return { ok: false, reason: 'O codificador de áudio Opus não está disponível neste navegador.' };
    return { ok: true, hardware: found.hardware, codec: found.codec };
  }

  function create({ audioTrack, audioReadable, dedicated = false, outputs, avSyncMs = 0, onError = () => {}, onStats = () => {}, now = () => performance.now() }) {
    if (!outputs?.length) throw Error('Nenhuma saída configurada.');
    const frameMs = 1000 / FPS, keySlots = Math.round(KEY_MS / frameMs);
    const audioShift = avSyncMs > 0 ? avSyncMs : 0, videoShift = avSyncMs < 0 ? -avSyncMs : 0; // só o lado adiantado recebe atraso
    let t0 = 0, running = false, worker = null, timer = null, failed = false, closed = false;
    const audio = { encoder: null, reader: null, cfg: null, anchor: 0, firstTs: 0, desc: null, backlog: [], samples: 0, dropped: 0 };
    const MKV = (typeof AndromedaMkv !== 'undefined' ? AndromedaMkv : (typeof require === 'function' ? require('./mkvmux.js') : null));
    const fail = (where, e) => { if (failed) return; failed = true; try { onError(Error(where + ': ' + (e?.message || e))); } catch { /* o chamador decide */ } };

    const outs = outputs.map(o => ({ ...o, generation: 0, nextGeneration: 0, queue: [], queueDropped: 0, encodedGeneration: -1, repeated: 0, lastOut: 0, encoder: null, mux: null, desc: null, lastSlot: -1, lastKeySlot: -1e9, forceKey: true, held: [], frames: 0, emitted: 0, missed: 0, dropped: 0, keys: 0, bytes: 0, lat: [], sent: new Map() }));

    // O empacotador de cada saída só nasce quando o vídeo trouxe a descrição do H.264 e o áudio já disse seu formato.
    function ensureMux(o) {
      if (o.mux || !o.desc || !audio.cfg) return !!o.mux;
      o.mux = MKV.create({ video: { width: o.width, height: o.height, description: o.desc }, audio: { channels: audio.cfg.numberOfChannels, sampleRate: audio.cfg.sampleRate, description: audio.desc } });
      emit(o, o.mux.header());
      for (const h of o.held.splice(0)) pushVideo(o, h.data, h.ms, h.key);
      for (const a of audio.backlog) pushAudio(o, a.data, a.ms);
      return true;
    }
    const emit = (o, bytes) => { if (!closed && bytes && bytes.length) { o.bytes += bytes.length; try { o.onChunk(bytes); } catch (e) { fail('envio', e); } } };
    const pushVideo = (o, data, ms, key) => emit(o, o.mux.video(data, ms, key));
    const pushAudio = (o, data, ms) => emit(o, o.mux.audio(data, ms));

    // CBR de verdade (0.53.1). O codificador do navegador, mesmo em 'constant', entrega quase nada quando a imagem não muda
    // (arte, regressiva, slide parado): medido 0,3 Mbit/s numa live de 10 Mbit/s. A plataforma vê o fluxo minguar e avisa
    // "o YouTube não está recebendo vídeo suficiente" (saúde Ruim), e quando a cena volta a mexer o bitrate pula de uma vez
    // para o máximo, numa internet que não vinha sendo usada. O x264 resolve isso com enchimento (nal-hrd=cbr); aqui é igual:
    // cada quadro que vem abaixo do orçamento leva uma unidade de enchimento do H.264 (tipo 12, "filler data", que todo
    // decodificador descarta) até o fluxo médio ficar em PAD_RATIO do bitrate da vez (o Fluxo Adaptativo baixa e o enchimento
    // acompanha). Um quadro grande (quadro-chave) dá folga aos seguintes, para não somar enchimento em cima de pico.
    const PAD_RATIO = 0.9;
    function pad(o, data) {
      const rate = o.config?.bitrate || o.bitrate || 0; if (!(rate > 0)) return data;
      const per = rate * PAD_RATIO / 8 / FPS;
      o.padCredit = Math.max(-per * FPS, Math.min(per * 3, (o.padCredit || 0) + per - data.length));
      const lenSize = o.desc && o.desc.length > 4 ? (o.desc[4] & 3) + 1 : 4;
      const extra = Math.floor(o.padCredit); if (extra < lenSize + 2 + 16) return data;
      const out = new Uint8Array(data.length + extra); out.set(data);
      const n = extra - lenSize; let at = data.length;
      for (let k = lenSize - 1; k >= 0; k--) out[at + k] = (n >>> (8 * (lenSize - 1 - k))) & 255; at += lenSize;
      out[at++] = 0x0c; out.fill(0xff, at, at + n - 2); out[at + n - 2] = 0x80;
      o.padCredit -= extra; o.padded = (o.padded || 0) + extra; return out;
    }

    function startVideo(o) {
      o.encoder = new VideoEncoder({
        output: (chunk, meta) => {
          const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); const key = chunk.type === 'key', ms = chunk.timestamp / 1000 + videoShift;
          if (meta?.decoderConfig?.description) {
            const d = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength));
            // Fluxo Adaptativo (0.51): a troca de bitrate ao vivo não pode mudar a configuração do H.264 (SPS/PPS), que já foi ao serviço
            // no cabeçalho. Se este codificador mudou, a saída recomeça inteira (caminho de sempre) e a mesa não troca mais o bitrate.
            if (o.rateChanged && o.mux && o.desc && (d.length !== o.desc.length || d.some((b, k) => b !== o.desc[k]))) { fail('codificador de vídeo (' + o.id + ')', 'configuração H.264 mudou com a troca de bitrate'); return; }
            o.desc = d;
          }
          const t = o.sent.get(chunk.timestamp); if (t !== undefined) { o.sent.delete(chunk.timestamp); o.lat.push(now() - t); if (o.lat.length > 60) o.lat.shift(); }
          o.emitted++; o.lastOut = now(); if (key) { o.keys++; o.lastKeyOutTs = chunk.timestamp; }
          const sent = pad(o, data);
          if (!ensureMux(o)) { o.held.push({ data: sent, ms, key }); if (o.held.length > 120) fail('vídeo', 'o áudio não chegou a tempo'); return; }
          pushVideo(o, sent, ms, key);
        },
        error: e => fail('codificador de vídeo (' + o.id + ')', e),
      });
      o.encoder.configure(o.config);
    }

    async function startAudio() {
      const reader = (audioReadable || new MediaStreamTrackProcessor({ track: audioTrack }).readable).getReader(); audio.reader = reader;
      (async () => {
        try {
          for (;;) {
            const { value: data, done } = await reader.read(); if (done || !running) { data?.close(); break; }
            if (!audio.encoder) {
              // Formato real do mixer: 48 kHz estéreo (a mesa abre o mixer assim); outro formato é recusado aqui, e o plano B assume.
              const cfg = { codec: 'opus', sampleRate: data.sampleRate, numberOfChannels: data.numberOfChannels, bitrate: AUDIO_BITRATE, opus: { frameDuration: 20000, application: 'audio', signal: 'music' } };
              const sup = await AudioEncoder.isConfigSupported(cfg).catch(() => ({ supported: false })); if (closed || !running) { data.close(); return; } if (!sup.supported) { data.close(); fail('áudio', 'formato ' + data.sampleRate + ' Hz × ' + data.numberOfChannels + ' não suportado pelo Opus'); return; }
              audio.cfg = cfg; audio.anchor = now() - t0 - data.duration / 1000; audio.firstTs = data.timestamp;
              audio.encoder = new AudioEncoder({
                output: (chunk, meta) => {
                  if (!audio.desc && meta?.decoderConfig?.description) { const d = meta.decoderConfig.description; audio.desc = new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)); }
                  const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); const ms = audio.anchor + (chunk.timestamp - audio.firstTs) / 1000 + audioShift;
                  audio.samples++; audio.backlog.push({data:bytes,ms}); if(audio.backlog.length>200)audio.backlog.shift(); for(const o of outs){if(o.mux)pushAudio(o,bytes,ms);else ensureMux(o);}
                },
                error: e => fail('codificador de áudio', e),
              });
              audio.encoder.configure(cfg);
            }
            if (audio.encoder.encodeQueueSize > 50) { audio.dropped++; data.close(); continue; }
            try { audio.encoder.encode(data); } finally { data.close(); }
          }
        } catch (e) { if (running) fail('captura de áudio', e); }
      })();
    }

    function tick() {
      if (!running || failed) return;
      const elapsed = now() - t0, target = Math.floor(elapsed / frameMs);
      for (const o of outs) {
        if (!o.encoder) continue;
        // The first capture may arrive after audio/probing: do not replay a stale startup backlog.
        let slot = dedicated && o.lastSlot >= 0 ? o.lastSlot + 1 : target;
        if (slot > target || (!dedicated && slot <= o.lastSlot)) continue;
        if (dedicated && target - slot > 6) {
          // Resume at the live edge after a scheduler stall. Audio uses the same clock.
          slot = target;
          o.forceKey = true;
          while (o.queue.length > 1) { o.queue.shift().frame.close(); o.queueDropped++; }
        }
        if (dedicated && o.queue.length && o.encoder.encodeQueueSize <= 3) {
          const item = o.queue.shift(); o.canvas?.close?.(); o.canvas = item.frame; o.generation = item.generation;
        }
        if (!o.canvas) continue;
        if (o.lastSlot >= 0) o.missed += Math.max(0, slot-o.lastSlot-1);
        o.lastSlot = slot;
        // Fila do codificador cheia = computador sem fôlego: descarta este quadro em vez de acumular atraso.
        // 0.53.1: sem quadro-chave forçado aqui. O quadro descartado nunca entrou no codificador, então nenhum quadro seguinte
        // depende dele; forçar um quadro-chave (o mais pesado de todos) num computador já sem fôlego só gerava mais descarte.
        if (o.encoder.encodeQueueSize > 3) { o.dropped++; continue; }
        const ts = Math.round(slot * frameMs * 1000);
        let frame; try { frame = new VideoFrame(o.canvas, { timestamp: ts, duration: Math.round(1000000 / FPS) }); } catch (e) { fail('captura de vídeo (' + o.id + ')', e); return; }
        // Quadro-chave a cada 2 s (diretriz das plataformas: nunca acima de 4 s). Além de pedir, confere o que SAIU do codificador:
        // se passaram 2,2 s sem um quadro-chave emitido (pedido ignorado, reinício), pede de novo neste quadro.
        const keyOverdue = o.lastKeyOutTs != null && ts - o.lastKeyOutTs >= (KEY_MS + 200) * 1000 && slot - o.lastKeySlot > 3;
        const key = o.forceKey || slot - o.lastKeySlot >= keySlots || keyOverdue; if (keyOverdue) o.keyRetries = (o.keyRetries || 0) + 1;
        if (key) { o.lastKeySlot = slot; o.forceKey = false; }
        o.sent.set(ts, now()); if (o.sent.size > 120) o.sent.delete(o.sent.keys().next().value);
        try { o.encoder.encode(frame, { keyFrame: key }); o.frames++; if(dedicated && o.encodedGeneration === o.generation)o.repeated++; o.encodedGeneration=o.generation; } catch (e) { fail('codificador de vídeo (' + o.id + ')', e); } finally { frame.close(); }
      }
    }

    let statsTimer = null, last = { received: 0, frames: 0, emitted: 0, repeated: 0, dropped: 0, at: 0 };
    function stats() {
      const t = now(), dt = Math.max(1, t - last.at) / 1000;
      const sum = name => outs.reduce((n, o) => n + o[name], 0);
      const received = sum('nextGeneration'), frames = sum('frames'), emitted = sum('emitted'), repeated = sum('repeated'), dropped = sum('dropped');
      const s = {
        receivedFps: dedicated ? Math.round((received - last.received) / dt / outs.length) : null,
        fps: Math.round((emitted - last.emitted) / dt / outs.length),
        submittedFps: Math.round((frames - last.frames) / dt / outs.length),
        freshFps: dedicated ? Math.round((frames - last.frames - repeated + last.repeated) / dt / outs.length) : null,
        repeated: repeated - last.repeated, repeatedTotal: repeated,
        dropped: dropped - last.dropped, droppedTotal: dropped, audioPackets: audio.samples,
        latencyMs: Math.round(Math.max(0, ...outs.map(o => o.lat.length ? o.lat.reduce((a, b) => a + b, 0) / o.lat.length : 0))),
        outputs: outs.map(o => ({ id: o.id, bitrate: o.config?.bitrate || o.bitrate, padded: o.padded || 0, received: o.nextGeneration, frames: o.frames, emitted: o.emitted, missed: o.missed, keys: o.keys, bytes: o.bytes, dropped: o.dropped, repeated: o.repeated, queueDropped: o.queueDropped, encoderQueue: o.encoder?.encodeQueueSize || 0 }))
      };
      last = { received, frames, emitted, repeated, dropped, at: t }; return s;
    }

    return {
      async start() {
        if (closed) throw Error('Saída encerrada'); if (running) return; running = true; failed = false; t0 = now(); last.at = t0;
        for (const o of outs) { o.config = null; for (const hw of ['prefer-hardware', 'prefer-software']) { for (const codec of profiles(o.width, o.height)) { const c = videoConfig(o, codec, hw); try { if ((await VideoEncoder.isConfigSupported(c)).supported) { o.config = c; break; } if (closed || !running) return; } catch { /* próximo */ } } if (o.config) break; } if (closed || !running) return; if (!o.config) throw Error('H.264 indisponível para ' + o.width + '×' + o.height + '.'); startVideo(o); }
        if (closed || !running) return;
        t0 = now(); last.at = t0;
        await startAudio();
        if (closed) return;
        timer = setInterval(tick, dedicated ? 4 : Math.round(frameMs / 2));
        // Vigia: um codificador que deixa de entregar quadros não derruba a live, mas entrega a sessão ao plano B.
        statsTimer = setInterval(() => {
          if (!running) return; const t = now();
          for (const o of outs) { const quiet = t - (o.lastOut || t0); if (quiet > (o.lastOut ? 4000 : 8000)) { fail('codificador de vídeo (' + o.id + ')', 'parou de entregar quadros há ' + Math.round(quiet / 1000) + ' s'); return; } }
          try { onStats(stats()); } catch { /* informativo */ }
        }, 1000);
      },
      setFrame(id, frame) {
        const o = outs.find(o => o.id === id);
        if (!o || !running) { frame.close(); return; }
        // Fila de 4 capturas (até ~133 ms): absorve as rajadas em que a captura entrega 2 ou 3 quadros juntos e depois fica um vão.
        // Com fila de 2, a live de 7,8 h de 25/11 compunha 29,1 q/s mas só 26 chegavam novos ao codificador (9% descartados na fila);
        // em simulação com rajadas de 3, a fila de 2 entrega 19,6 q/s novos e a de 4 entrega 28,6 (todos). Só descarta quando a captura
        // passa mesmo da saída (o mais antigo sai primeiro).
        o.queue.push({ frame, generation: ++o.nextGeneration });
        while (o.queue.length > 4) { o.queue.shift().frame.close(); o.queueDropped++; }
      },
      // O FFmpeg do serviço foi reiniciado: cabeçalho novo e um quadro-chave logo, para a imagem voltar sem esperar 2 s.
      restart(id) { const o = outs.find(x => x.id === id); if (!o || !o.mux) return; emit(o, o.mux.restart()); o.forceKey = true; },
      requestKeyframe(id) { for (const o of outs) if (!id || o.id === id) o.forceKey = true; },
      // Fluxo Adaptativo (0.51): novo bitrate no mesmo codificador, sem reiniciar nada (mesma resolução, mesmos 30 q/s, mesmo
      // quadro-chave a cada 2 s). O próximo quadro já sai na taxa nova; o serviço e as plataformas não percebem troca nenhuma.
      setBitrate(id, bps) {
        const o = outs.find(x => x.id === id); bps = Math.round(bps);
        if (!o || !(bps >= 100000) || failed || closed) return false;
        o.bitrate = bps;
        if (!o.config || !o.encoder || o.encoder.state !== 'configured') return true; // ainda abrindo: já nasce na taxa nova
        if (Math.abs(bps - o.config.bitrate) < o.config.bitrate * 0.02) return true;
        try { o.encoder.configure({ ...o.config, bitrate: bps }); o.config = { ...o.config, bitrate: bps }; o.rateChanged = true; return true; } catch { return false; }
      },
      stats,
      get failed() { return failed; },
      // Encerramento sem descarregar nada (falha ou troca de motor): nenhum pacote a mais sai daqui.
      abort() {  closed = true; running = false; clearInterval(statsTimer); clearInterval(timer); worker?.terminate(); try { audio.reader?.cancel(); } catch { /* já encerrado */ } for (const o of outs) { try { o.encoder?.close(); } catch { /* já fechado */ } if(dedicated){o.canvas?.close?.();o.canvas=null;for(const item of o.queue.splice(0))item.frame.close();} } try { audio.encoder?.close(); } catch { /* já fechado */ } },
      async stop() {
        
        if (!running) return; running = false; clearInterval(statsTimer); clearInterval(timer); worker?.terminate();
        try { await audio.reader?.cancel(); } catch { /* já encerrado */ }
        for (const o of outs) { try { await o.encoder?.flush(); } catch { /* descartado */ } try { o.encoder?.close(); } catch { /* já fechado */ } if(dedicated){o.canvas?.close?.();o.canvas=null;for(const item of o.queue.splice(0))item.frame.close();} }
        try { await audio.encoder?.flush(); } catch {}
        closed = true;
        try { audio.encoder?.close(); } catch { /* já fechado */ }
      },
    };
  }

  // Teste do computador ANTES de ir ao ar: codifica o próprio canvas do PGM, no tamanho pedido, durante alguns segundos, com a mesa desenhando ao mesmo tempo,
  // e mede quantos quadros por segundo saem de verdade. Assim a transmissão nunca começa num tamanho que o computador não sustenta.
  async function benchmark({ canvas, width, height, bitrate = 4e6, ms = 2600, warmup = 700, now = () => performance.now() } = {}) {
    if (!hasApi() || !canvas) return { ok: false, reason: 'sem WebCodecs' };
    const o = { width, height, bitrate }; let config = null, hardware = false;
    for (const hw of ['prefer-hardware', 'prefer-software']) {
      for (const codec of profiles(width, height)) { try { const r = await VideoEncoder.isConfigSupported(videoConfig(o, codec, hw)); if (r.supported) { config = r.config; hardware = hw === 'prefer-hardware'; break; } } catch { /* tenta o próximo */ } }
      if (config) break;
    }
    if (!config) return { ok: false, reason: 'sem codificador H.264' };
    const frameMs = 1000 / FPS, t0 = now(); let out = 0, outAfter = 0, skipped = 0, sent = 0, failed = false, slot = 0;
    const enc = new VideoEncoder({ output: () => { out++; if (now() - t0 > warmup) outAfter++; }, error: () => { failed = true; } });
    try { enc.configure(config); } catch { return { ok: false, reason: 'o codificador recusou a configuração' }; }
    await new Promise(resolve => {
      const timer = setInterval(() => {
        const el = now() - t0; if (el >= ms || failed) { clearInterval(timer); resolve(); return; }
        const s = Math.round(el / frameMs); if (s <= slot) return; skipped += Math.max(0, s - slot - 1); slot = s;
        if (enc.encodeQueueSize > 3) { skipped++; return; }
        let frame; try { frame = new VideoFrame(canvas, { timestamp: Math.round(s * frameMs * 1000) }); } catch { failed = true; return; }
        try { enc.encode(frame, { keyFrame: sent === 0 || sent % 60 === 0 }); sent++; } catch { failed = true; } finally { frame.close(); }
      }, Math.round(frameMs / 2));
    });
    try { await Promise.race([enc.flush(), new Promise(r => setTimeout(r, 1500))]); } catch { /* descartado */ }
    try { enc.close(); } catch { /* já fechado */ }
    const secs = Math.max(0.5, (ms - warmup) / 1000);
    return { ok: !failed, fps: Math.round(outAfter / secs * 10) / 10, skipped, hardware, width, height };
  }

  /* ---------- Captura Andrômeda pela placa (0.52) ----------
   * O PGM é desenhado na placa de vídeo. A captura por fluxo ou por quadro lê cada quadro inteiro de volta (RGBA, 8 MB em 1080p) e
   * espera essa leitura terminar antes do próximo: num notebook com vídeo integrado (i5-8265U, UHD 620) isso parou em 12 quadros
   * por segundo com a mesa desenhando 25. Aqui, no processo de vídeo:
   *  1. o quadro chega como ImageBitmap (cópia dentro da placa, sem leitura);
   *  2. um programa da placa converte para NV12 (BT.709, faixa de TV) — o formato que o codificador H.264 usa — com 1,5 byte por
   *     pixel em vez de 4: 3 MB por quadro em 1080p;
   *  3. a leitura é assíncrona, com até 4 quadros a caminho ao mesmo tempo (anel de buffers + cercas): nenhuma espera trava a mesa,
   *     e o tempo de ida e volta da placa não limita mais a cadência.
   * Saída: VideoFrame NV12 em memória, entregue à mesma sessão (fila, 30 q/s fixos, quadro-chave a cada 2 s). */
  const NV12_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const NV12_FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D src; uniform int H;
out vec4 o;
vec3 px(int x, int y) { return texelFetch(src, ivec2(x, y), 0).rgb; }
float luma(vec3 c) { return (16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722))) / 255.0; }
vec2 chroma(vec3 c) { return vec2(128.0 + 224.0 * dot(c, vec3(-0.11457, -0.38543, 0.5)), 128.0 + 224.0 * dot(c, vec3(0.5, -0.45415, -0.04585))) / 255.0; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (p.y < H) { int x = p.x * 4; o = vec4(luma(px(x, p.y)), luma(px(x + 1, p.y)), luma(px(x + 2, p.y)), luma(px(x + 3, p.y))); return; }
  int y = (p.y - H) * 2, x = p.x * 4;
  vec2 a = chroma((px(x, y) + px(x + 1, y) + px(x, y + 1) + px(x + 1, y + 1)) * 0.25);
  vec2 b = chroma((px(x + 2, y) + px(x + 3, y) + px(x + 2, y + 1) + px(x + 3, y + 1)) * 0.25);
  o = vec4(a, b);
}`;
  const BT709 = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
  function nv12Reader({ width, height, ring = 4, software = false }) {
    if (!(width % 4 === 0 && height % 2 === 0 && width >= 16 && height >= 16)) throw Error('tamanho ' + width + '×' + height + ' fora da captura pela placa');
    if (typeof OffscreenCanvas === 'undefined') throw Error('OffscreenCanvas indisponível');
    const W4 = width / 4, H15 = height * 3 / 2, size = width * height * 3 / 2;
    const gl = new OffscreenCanvas(W4, H15).getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw Error('WebGL2 indisponível no processo de vídeo');
    // Sem placa de vídeo de verdade (driver ausente ou bloqueado, máquina virtual) o WebGL roda no processador (SwiftShader, WARP,
    // llvmpipe): a conversão e a leitura passam a disputar a CPU com a mesa e a captura pela placa fica pior que as outras. Recusa já
    // na abertura, e o teste antes da live segue para a captura por fluxo ou por quadro. (software: true só no ensaio do conversor.)
    const info = gl.getExtension('WEBGL_debug_renderer_info'), renderer = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    if (!software && /swiftshader|llvmpipe|softpipe|lavapipe|basic render|microsoft basic|\bwarp\b|software/i.test(renderer)) { gl.getExtension('WEBGL_lose_context')?.loseContext(); throw Error('sem placa de vídeo para a conversão (renderizador por software: ' + renderer.slice(0, 80) + ')'); }
    const shader = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error('programa da placa: ' + gl.getShaderInfoLog(sh)); return sh; };
    const prog = gl.createProgram(); gl.attachShader(prog, shader(gl.VERTEX_SHADER, NV12_VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, NV12_FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error('programa da placa: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog); gl.uniform1i(gl.getUniformLocation(prog, 'src'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'H'), height);
    gl.bindVertexArray(gl.createVertexArray());
    const src = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const dst = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, dst); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W4, H15); gl.bindTexture(gl.TEXTURE_2D, src);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dst, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('destino da placa incompleto');
    gl.viewport(0, 0, W4, H15); gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    const slots = Array.from({ length: ring }, () => { const b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ); return { buf: b, fence: null, ts: 0 }; });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const order = []; let lost = false, converted = 0, skipped = 0;
    return {
      // Converte um quadro e começa a leitura. false = anel cheio (a placa ainda não devolveu 4 quadros): este é pulado, sem atraso.
      push(bitmap, timestamp) {
        try {
          if (lost || gl.isContextLost()) { lost = true; throw Error('a placa de vídeo reiniciou'); }
          const slot = slots.find(x => !x.fence); if (!slot || bitmap.width !== width || bitmap.height !== height) { skipped++; return false; }
          gl.bindTexture(gl.TEXTURE_2D, src); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buf); gl.readPixels(0, 0, W4, H15, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          slot.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); slot.ts = timestamp; order.push(slot); gl.flush();
          return true;
        } finally { bitmap.close(); }
      },
      // Quadros cuja leitura já terminou, na ordem em que chegaram (VideoFrame NV12; quem recebe fecha).
      poll() {
        const out = [];
        while (order.length) {
          const slot = order[0], st = gl.clientWaitSync(slot.fence, 0, 0);
          if (st === gl.TIMEOUT_EXPIRED) break;
          order.shift(); gl.deleteSync(slot.fence); slot.fence = null;
          if (st === gl.WAIT_FAILED) { lost = true; break; }
          const data = new Uint8Array(size);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          let frame; try { frame = new VideoFrame(data, { format: 'NV12', codedWidth: width, codedHeight: height, timestamp: slot.ts, colorSpace: BT709, transfer: [data.buffer] }); } catch { frame = new VideoFrame(data, { format: 'NV12', codedWidth: width, codedHeight: height, timestamp: slot.ts, colorSpace: BT709 }); }
          converted++; out.push(frame);
        }
        if (lost || gl.isContextLost()) throw Error('a placa de vídeo reiniciou durante a captura');
        return out;
      },
      stats: () => ({ converted, skipped, pending: order.length }),
      close() { for (const x of slots) { if (x.fence) gl.deleteSync(x.fence); gl.deleteBuffer(x.buf); } order.length = 0; gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    };
  }

  function createDedicated(options) {
    const outputs = options.outputs;
    let worker, ready = false, closed = false, direct = false;
    let rejectStart, resolveStart, resolveStop, abortTimer, lastStats = {}, pgmAt = performance.now(), pgmFrames = window.andromedaProgramFrames || 0;
    const received = new Map(outputs.map(o => [o.id, o]));
    const videoTracks = [];
    const frameSinks = new Set();
    // Dois jeitos de levar o PGM ao codificador:
    //  'stream' (padrão): captureStream do canvas + MediaStreamTrackProcessor, lido no Worker.
    //  'frame': a mesa tira um VideoFrame do canvas a cada desenho e o transfere ao Worker (no máximo 2 em trânsito por saída).
    //  Em vídeo integrado (Intel) a captura por fluxo pode ficar abaixo do desenho em 1080p; o teste antes da live experimenta os dois.
    //  'gpu' (0.52): Captura Andrômeda pela placa — ImageBitmap do canvas, convertido para NV12 na placa no processo de vídeo, com
    //  leitura assíncrona (até 4 quadros a caminho). O teste antes da live experimenta os três e fica com o que entrega mais quadros novos.
    const capture = ['frame', 'gpu'].includes(options.capture) ? options.capture : 'stream', inflight = new Map();
    const script = `
      importScripts(${JSON.stringify(location.origin + '/mkvmux.js')}, ${JSON.stringify(location.origin + '/engine.js')});
      let session, outstanding = 0, readers = [], reading = [], data = null, ending = false, gpu = null, gpuTimer = null;
      // Captura pela placa: um conversor NV12 por saída; a cada 4 ms entrega à sessão os quadros cuja leitura terminou.
      const stopGpu = () => { clearInterval(gpuTimer); gpuTimer = null; if (gpu) for (const r of gpu.values()) { try { r.close(); } catch {} } gpu = null; };
      const pollGpu = () => {
        if (!gpu) return;
        for (const [id, r] of gpu) {
          let frames; try { frames = r.poll(); } catch (e) { stopGpu(); postMessage({type:'error',message:'Captura pela placa ('+id+'): '+e.message}); return; }
          for (const f of frames) { if (!session) { f.close(); continue; } try { session.setFrame(id, f); } catch { try { f.close(); } catch {} } }
        }
      };
      // Canal de dados direto (0.36.1): o vídeo codificado vai daqui ao serviço sem passar pela tela da mesa. Se a tela travar
      // (vídeo integrado no limite), a live continua: o codificador repete o último quadro e o som segue. Sem o canal, usa o caminho antigo.
      const openData = d => new Promise(done => {
        let ws; try { ws = new WebSocket(d.url, d.protocol); } catch { done(null); return; }
        ws.binaryType = 'arraybuffer';
        const t = setTimeout(() => { try { ws.close(); } catch {} done(null); }, 4000);
        ws.onopen = () => ws.send(d.key);
        ws.onmessage = e => { if (e.data === 'ok') { clearTimeout(t); ws.onmessage = null; done(ws); } };
        ws.onerror = ws.onclose = () => { clearTimeout(t); done(null); };
      });
      const closeData = async wait => {
        const ws = data; data = null; if (!ws) return;
        for (let i = 0; wait && i < 40 && ws.readyState === 1 && ws.bufferedAmount > 0; i++) await new Promise(r => setTimeout(r, 50));
        try { ws.close(1000); } catch {}
      };
      // Encerramento sem quadros esquecidos: a mesa para as trilhas antes de pedir stop/abort, então cada leitura recebe o que ainda estava na fila
      // (e fecha, porque a sessão já não aceita quadros) até o fim do fluxo. Cancelar direto descartaria esses quadros sem close().
      const settle = () => Promise.race([Promise.all(reading), new Promise(r => setTimeout(r, 800))]).then(() => Promise.all(readers.map(r => r.cancel().catch(() => {}))));
      async function readVideo(id, readable) {
        const reader = readable.getReader(); readers.push(reader);
        try {
          for (;;) {
            const {value, done} = await reader.read();
            if (done) break;
            // Todo quadro lido precisa ser fechado: sem sessão (ainda iniciando ou já encerrada) ou com erro na entrega, fecha aqui.
            if (!session) { value.close(); continue; }
            try { session.setFrame(id, value); } catch (e) { try { value.close(); } catch {} throw e; }
          }
        } catch(e) { postMessage({type:'error',message:'Captura do PGM ('+id+'): '+e.message}); }
      }
      onmessage = async ({ data: m }) => {
        try {
          if (m.type === 'init') {
            if (m.data) {
              data = await openData(m.data);
              if (data) data.onclose = () => { if (!ending && data) { data = null; postMessage({type:'data-lost'}); } };
              postMessage({type:'data', direct: !!data});
            }
            if (m.gpu) { try { gpu = new Map(m.gpu.map(g => [g.id, AndromedaEngine.nv12Reader(g)])); } catch (e) { throw Error('Captura pela placa: ' + e.message); } gpuTimer = setInterval(pollGpu, 4); }
            session = AndromedaEngine.create({
              audioReadable: m.audio, dedicated: true, outputs: m.outputs.map(o => ({...o, canvas: null,
                onChunk(bytes) {
                  if (data && data.readyState === 1) {
                    if (data.bufferedAmount > m.data.limit) throw Error('o envio ao serviço local acumulou');
                    if (m.data.dual) { const out = new Uint8Array(bytes.length + 1); out[0] = o.id === 'v' ? 1 : 0; out.set(bytes, 1); data.send(out); } else data.send(bytes);
                    return;
                  }
                  outstanding += bytes.byteLength;
                  if (outstanding > 6 * 1024 * 1024) throw Error('Fila de saída excedeu 6 MB');
                  postMessage({type:'chunk',id:o.id,bytes}, [bytes.buffer]);
                }
              })),
              avSyncMs: m.avSyncMs,
              onError: e => postMessage({type:'error',message:e.message}),
              onStats: stats => postMessage({type:'stats',stats})
            });
            await session.start();
            for (const input of m.videos) reading.push(readVideo(input.id, input.readable));
            postMessage({type:'ready'});
          } else if (m.type === 'ack') outstanding = Math.max(0, outstanding - m.bytes);
          else if (m.type === 'frame') {
            // Captura por quadro: o VideoFrame chega pronto da mesa. Fecha se não for entregue e avisa que recebeu.
            if (!session) m.frame.close(); else { try { session.setFrame(m.id, m.frame); } catch (e) { try { m.frame.close(); } catch {} } }
            postMessage({type:'fack',id:m.id});
          }
          else if (m.type === 'bitmap') {
            // Captura pela placa: converte e começa a leitura; o quadro sai no próximo pollGpu. Responde na hora (a mesa limita a 3 a caminho).
            const r = gpu?.get(m.id);
            try { if (!r || !session) m.bitmap.close(); else r.push(m.bitmap, m.ts); } catch (e) { try { m.bitmap.close(); } catch {} postMessage({type:'gack',id:m.id}); throw Error('Captura pela placa ('+m.id+'): '+e.message); }
            postMessage({type:'gack',id:m.id});
          }
          else if (m.type === 'restart') session.restart(m.id);
          else if (m.type === 'key') session.requestKeyframe(m.id);
          else if (m.type === 'bitrate') session?.setBitrate(m.id, m.bps);
          else if (m.type === 'stop') { ending = true; stopGpu(); await session.stop(); await settle(); await closeData(true); postMessage({type:'stopped'}); }
          else if (m.type === 'abort') { ending = true; stopGpu(); session?.abort(); await closeData(false); await settle(); postMessage({type:'aborted'}); }
        } catch(e) { postMessage({type:'error',message:e.message}); }
      };
    `;
    function fail(error) {
      if (closed) return;
      rejectStart?.(error);
      abort();
      options.onError?.(error);
    }
    function abort() {
      closed = true; ready = false;
      rejectStart?.(Error("Saída encerrada"));
      for (const sink of frameSinks) window.andromedaFrameSinks?.delete(sink);
      frameSinks.clear();
      for (const track of videoTracks) track.stop();
      if (worker) {
        try { worker.postMessage({type:'abort'}); abortTimer = setTimeout(() => worker?.terminate(), 1500); }
        catch { worker.terminate(); }
      }
      resolveStop?.();
    }
    return {
      async start() {
        if (closed) throw Error('Saída encerrada');
        const url = URL.createObjectURL(new Blob([script], {type:'text/javascript'}));
        try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
        worker.onerror = e => fail(Error(e.message || 'Falha no processo de vídeo'));
        worker.onmessage = ({data:m}) => {
          if (m.type === 'aborted') { clearTimeout(abortTimer); worker.terminate(); return; }
          if (closed) return;
          if (m.type === 'fack' || m.type === 'gack') { inflight.set(m.id, Math.max(0, (inflight.get(m.id) || 0) - 1)); return; }
          if (m.type === 'data' || m.type === 'data-lost') { direct = m.type === 'data' && m.direct; options.onData?.(direct, m.type === 'data-lost'); return; }
          if (m.type === 'ready') { ready = true; for (const o of outputs) worker.postMessage({type:'bitrate',id:o.id,bps:Math.round(o.bitrate)}); resolveStart(); }
          else if (m.type === 'chunk') {
            try { received.get(m.id).onChunk(m.bytes); worker.postMessage({type:'ack',bytes:m.bytes.byteLength}); }
            catch(e) { fail(e); }
          } else if (m.type === 'stats') {
            const at = performance.now(), frames = window.andromedaProgramFrames || 0;
            lastStats = { ...m.stats, composedFps: (frames - pgmFrames) * 1000 / Math.max(1, at - pgmAt) };
            pgmAt = at; pgmFrames = frames; options.onStats?.(lastStats);
          }
          else if (m.type === 'error') fail(Error(m.message));
          else if (m.type === 'stopped') abort();
        };
        const started = new Promise((resolve,reject) => {resolveStart=resolve;rejectStart=reject;});
        const audio = new MediaStreamTrackProcessor({track:options.audioTrack}).readable;
        // The browser captures finished canvas frames. The transferable streams let
        // the Worker read them without a full-size VideoFrame copy on the UI thread.
        if (capture === 'gpu') {
          worker.postMessage({type:'init',audio,videos:[],gpu:outputs.map(({id,width,height})=>({id,width,height,software:options.gpuSoftware === true})),data:options.data || null,outputs:outputs.map(({id,width,height,bitrate})=>({id,width,height,bitrate})),avSyncMs:options.avSyncMs || 0},[audio]);
          for (const o of outputs) {
            inflight.set(o.id, 0);
            // A cada desenho da mesa: um ImageBitmap do canvas (fica na placa) vai ao processo de vídeo. No máximo 3 a caminho por
            // saída; com mais, este desenho é pulado (o codificador repete o anterior), sem fila crescendo e sem a mesa esperar.
            const sink = () => {
              if (closed || (inflight.get(o.id) || 0) >= 3) return;
              inflight.set(o.id, (inflight.get(o.id) || 0) + 1);
              const ts = Math.round(performance.now() * 1000), done = () => inflight.set(o.id, Math.max(0, (inflight.get(o.id) || 0) - 1));
              createImageBitmap(o.canvas).then(bitmap => {
                if (closed || !ready) { bitmap.close(); done(); return; }
                try { worker.postMessage({type:'bitmap',id:o.id,bitmap,ts}, [bitmap]); } catch { try { bitmap.close(); } catch {} done(); }
              }, done);
            };
            frameSinks.add(sink); (window.andromedaFrameSinks ||= new Set()).add(sink);
          }
          const timeout = setTimeout(() => fail(Error('Inicialização da saída excedeu 8 segundos')),8000);
          try { await started; } finally { clearTimeout(timeout); }
          return;
        }
        if (capture === 'frame') {
          worker.postMessage({type:'init',audio,videos:[],data:options.data || null,outputs:outputs.map(({id,width,height,bitrate})=>({id,width,height,bitrate})),avSyncMs:options.avSyncMs || 0},[audio]);
          for (const o of outputs) {
            inflight.set(o.id, 0);
            const sink = () => {
              if (closed || (inflight.get(o.id) || 0) >= 2) return; // o processo de vídeo ainda está com 2 quadros: este é pulado (sem acumular atraso)
              let frame; try { frame = new VideoFrame(o.canvas, { timestamp: Math.round(performance.now() * 1000) }); } catch { return; }
              inflight.set(o.id, (inflight.get(o.id) || 0) + 1);
              try { worker.postMessage({type:'frame',id:o.id,frame}, [frame]); } catch { try { frame.close(); } catch {} inflight.set(o.id, Math.max(0, inflight.get(o.id) - 1)); }
            };
            frameSinks.add(sink); (window.andromedaFrameSinks ||= new Set()).add(sink);
          }
          const timeout = setTimeout(() => fail(Error('Inicialização da saída excedeu 8 segundos')),8000);
          try { await started; } finally { clearTimeout(timeout); }
          return;
        }
        const videos = outputs.map(o => {
          const track = o.canvas.captureStream(0).getVideoTracks()[0];
          if (!track) throw Error('Captura do PGM indisponível para '+o.id);
          videoTracks.push(track);
          const sink = () => track.requestFrame();
          frameSinks.add(sink);
          (window.andromedaFrameSinks ||= new Set()).add(sink);
          sink(); // Primeiro quadro, antes do próximo desenho da mesa.
          return {id:o.id,readable:new MediaStreamTrackProcessor({track}).readable};
        });
        worker.postMessage({type:'init',audio,videos,data:options.data || null,outputs:outputs.map(({id,width,height,bitrate})=>({id,width,height,bitrate})),avSyncMs:options.avSyncMs || 0},[audio,...videos.map(v=>v.readable)]);
        const timeout = setTimeout(() => fail(Error('Inicialização da saída excedeu 8 segundos')),8000);
        try { await started; } finally { clearTimeout(timeout); }
        if (closed) return;
      },
      restart(id) { if (ready) worker.postMessage({type:'restart',id}); },
      requestKeyframe(id) { if (ready) worker.postMessage({type:'key',id}); },
      // Ainda abrindo: o Worker já nasce na taxa nova (vai no init).
      setBitrate(id, bps) { const o = received.get(id); if (!o || !(bps >= 100000) || closed) return false; o.bitrate = Math.round(bps); if (ready) worker.postMessage({type:'bitrate',id,bps:o.bitrate}); return true; },
      stats() { return lastStats; },
      get direct() { return direct; },
      abort,
      async stop() {
        if (closed) return;
        ready = false;
        for (const sink of frameSinks) window.andromedaFrameSinks?.delete(sink);
        frameSinks.clear();
        for (const track of videoTracks) track.stop();
        const stopped = new Promise(resolve => {resolveStop=resolve;});
        worker.postMessage({type:'stop'});
        const timeout = setTimeout(abort,3000);
        try { await stopped; } finally {clearTimeout(timeout);}
      }
    };
  }

  // Exercise the same dedicated path before opening the live network/disk sinks.
  // This measures current PGM production, not just encoder configuration support.
  async function qualify({ audioTrack, outputs, avSyncMs = 0, cancelled = () => false, ms = 4200, capture = 'stream' }) {
    const samples = []; let failure = null, session, track;
    try {
      track = audioTrack.clone();
      session = createDedicated({ audioTrack: track, outputs: outputs.map(o => ({ ...o, onChunk() {} })), avSyncMs, capture,
        onError: e => { failure = e; }, onStats: s => samples.push(s) });
      await session.start();
      const end = performance.now() + ms;
      while (performance.now() < end && !failure && !cancelled()) await new Promise(r => setTimeout(r, 100));
      if (cancelled()) return { ok: false, cancelled: true, capture };
      if (failure) return { ok: false, reason: failure.message, samples, capture };
      const steady = samples.slice(-3), average = key => steady.reduce((sum, s) => sum + (s[key] || 0), 0) / Math.max(1, steady.length);
      const fps = average('fps'), freshFps = average('freshFps'), composedFps = average('composedFps');
      const receivedFps = average('receivedFps'), submittedFps = average('submittedFps');
      return { ok: steady.length === 3 && fps >= 28.5 && freshFps >= 28.5, fps, freshFps, composedFps, receivedFps, submittedFps, samples,
        reason: 'Teste ' + (outputs[0]?.width === 3840 ? '4K30' : outputs[0]?.width === 1920 ? '1080p30' : outputs[0]?.width === 1280 ? '720p30' : '540p30') + ': composição ' + composedFps.toFixed(1) + ' fps; captura ' + receivedFps.toFixed(1) + ' fps; enviados ao codificador ' + submittedFps.toFixed(1) + ' fps; codificados ' + fps.toFixed(1) + ' fps; PGM novo ' + freshFps.toFixed(1) + ' fps' + (capture === 'frame' ? ' (captura por quadro)' : capture === 'gpu' ? ' (captura pela placa)' : ' (captura por fluxo)') + '.', capture };
    } catch (e) { return { ok: false, reason: e.message, samples, capture }; }
    finally { session?.abort(); track?.stop(); }
  }

  return { probe, create, createDedicated, benchmark, qualify, nv12Reader, supported: hasApi };
});

