'use strict';
// 0.57: VU Meter Studio Pro — Liquid Edition (pedido do dono, aprovado a partir da prévia).
// - Todos os medidores da mesa (canais do Mixer, Áudio master L/R, PGM, envio, microfone) passam a ser cápsulas de vidro com
//   líquido luminoso. As cores ficam presas à escala em dBFS (verde até −12, amarelo até −6, vermelho até 0): o líquido só
//   sobe por elas. Linha branca = retenção de pico; traço fino = RMS; topo vermelho = clip (fica aceso até apagar).
// - Mede de verdade: pico de amostra (20·log10(máx |amostra|)) e RMS (20·log10(√média(amostra²))) das amostras PCM, em L e R.
// - Só escuta o áudio que já existe na mesa: liga-se ao mesmo ponto que o medidor antigo ouvia (registro de quem alimenta
//   cada analisador). Não pede microfone, não muda volume, não muda roteamento e não atrasa nada.
// - 0.58.1: o painel "VU Studio Pro" (modos e configurações) saiu da mesa a pedido do dono; ficou o formato dos medidores.
// - Desenho parado em painel escondido ou com a mesa minimizada; 60 q/s com poucos medidores, 30 q/s com muitos ou no modo economia.
(() => {
  const proto = window.AudioNode?.prototype, AN = window.AnalyserNode;
  if (!proto || !AN) return;

  // ---------- quem alimenta cada analisador (o medidor novo ouve o mesmo ponto) ----------
  const feeds = new WeakMap();
  if (!proto.__andromedaVuFeeds) {
    const connect = proto.connect;
    proto.connect = function (dest, ...rest) { const r = connect.call(this, dest, ...rest); if (dest instanceof AN) feeds.set(dest, this); return r; };
    Object.defineProperty(proto, '__andromedaVuFeeds', { value: true });
  }

  // ---------- configurações (salvas no navegador da mesa, como o resto do layout) ----------
  const KEY = 'andromeda-vu-studio';
  const DEF = { mode: 'vertical', src: 'master', meas: 'peak', decay: 20, hold: 1, atk: 0, yel: -12, red: -6, rip: 35, clipMode: 'latch', bub: true, refl: true, wave: true, eco: false, stripTap: 'post' };
  let S = { ...DEF };
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* sem armazenamento */ }
  const clamp = (v, a, b, d) => Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d;
  function sane() {
    S.decay = clamp(S.decay, 6, 60, 20); S.hold = clamp(S.hold, .5, 5, 1); S.atk = clamp(S.atk, 0, 80, 0); S.rip = clamp(S.rip, 0, 100, 35);
    S.yel = clamp(S.yel, -24, -6, -12); S.red = clamp(S.red, -12, -1, -6); if (S.red <= S.yel) S.red = Math.min(-1, S.yel + 1);
    if (!['vertical', 'horizontal', 'compact', 'studio'].includes(S.mode)) S.mode = 'vertical';
    if (!['peak', 'rms'].includes(S.meas)) S.meas = 'peak';
    if (!['latch', '3'].includes(S.clipMode)) S.clipMode = 'latch';
    if (!['pre', 'post'].includes(S.stripTap)) S.stripTap = 'post';
  }
  sane();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* sem armazenamento */ } };

  // ---------- escala ----------
  const MAP = [[0, 1], [-6, .87], [-12, .74], [-18, .61], [-24, .48], [-36, .32], [-48, .16], [-60, 0]];
  const pos = db => { if (!(db > -60)) return 0; if (db >= 0) return 1; for (let i = 1; i < MAP.length; i++) { const [d1, p1] = MAP[i - 1], [d2, p2] = MAP[i]; if (db >= d2) return p2 + (db - d2) / (d1 - d2) * (p1 - p2); } return 0; };
  const toDb = v => v > 0 ? 20 * Math.log10(v) : -Infinity;

  // ---------- motor de medição: uma escuta estéreo por ponto do áudio, compartilhada por todas as telas ----------
  class Tap {
    constructor(ac, input) {
      this.ac = ac; this.input = input; this.used = performance.now();
      this.up = ac.createGain(); this.up.channelCount = 2; this.up.channelCountMode = 'explicit'; this.up.channelInterpretation = 'speakers';
      this.sp = ac.createChannelSplitter(2); this.sink = ac.createGain(); this.sink.gain.value = 0;
      this.a = [0, 1].map(i => { const a = ac.createAnalyser(); a.fftSize = 1024; a.smoothingTimeConstant = 0; this.sp.connect(a, i); a.connect(this.sink); return a; });
      this.up.connect(this.sp); this.sink.connect(ac.destination);
      try { input.connect(this.up); } catch { this.dead = true; }
      this.buf = [new Float32Array(1024), new Float32Array(1024)];
      this.ch = [0, 1].map(() => ({ pk: -Infinity, rms: -Infinity, disp: -100, hold: -100, holdAt: 0, win: -Infinity, show: -Infinity }));
      this.frame = -1; this.at = 0; this.clip = false; this.clipAt = 0; this.quietSince = 0; this.mono = null; this.textAt = 0;
    }
    update(frame, now) {
      this.used = now; if (this.frame === frame) return; this.frame = frame;
      const dt = Math.min(.25, (now - (this.at || now)) / 1000); this.at = now;
      this.a.forEach((a, i) => {
        const b = this.buf[i]; a.getFloatTimeDomainData(b);
        let m = 0, s = 0; for (let j = 0; j < b.length; j++) { const v = b[j], av = v < 0 ? -v : v; if (av > m) m = av; s += v * v; }
        const c = this.ch[i]; c.pk = toDb(m); c.rms = toDb(Math.sqrt(s / b.length));
        if (m >= .99999) { this.clip = true; this.clipAt = now; }
        const v = Math.max(-100, S.meas === 'rms' ? c.rms : c.pk);
        c.disp = v > c.disp ? (S.atk > 0 ? c.disp + (v - c.disp) * Math.min(1, dt * 1000 / S.atk) : v) : Math.max(v, c.disp - S.decay * dt);
        const hp = Math.max(-100, c.pk);
        if (hp >= c.hold) { c.hold = hp; c.holdAt = now; } else if (now - c.holdAt > S.hold * 1000) c.hold = Math.max(-100, c.hold - 20 * dt);
        c.win = Math.max(c.win, S.meas === 'rms' ? c.rms : c.pk);
      });
      const [L, R] = this.buf; let diff = 0; for (let j = 0; j < L.length; j += 4) { const d = L[j] - R[j]; if (d > diff) diff = d; else if (-d > diff) diff = -d; }
      const loud = Math.max(this.ch[0].pk, this.ch[1].pk);
      if (loud < -90) { if (!this.quietSince) this.quietSince = now; } else { this.quietSince = 0; this.mono = diff < 1e-5; }
      if (S.clipMode !== 'latch' && this.clip && now - this.clipAt > 3000) this.clip = false;
      if (now - this.textAt >= 250) { this.textAt = now; this.ch.forEach(c => { c.show = c.win; c.win = -Infinity; }); }
    }
    silent(now) { return !!this.quietSince && now - this.quietSince > 1200; }
    release() { try { this.input.disconnect(this.up); } catch { /* já solto */ } try { this.sink.disconnect(); } catch { /* já solto */ } }
  }
  const taps = new Map();
  function tapOf(node) {
    const ac = window.audioMixer?.context; if (!ac || !node || node.context !== ac) return null;
    let t = taps.get(node); if (!t) { t = new Tap(ac, node); taps.set(node, t); }
    return t.dead ? null : t;
  }
  // Escutas que ninguém olha há 10 s são soltas (câmera que reconectou ganha nós novos; os antigos não ficam presos).
  setInterval(() => { const now = performance.now(), ac = window.audioMixer?.context; for (const [n, t] of taps) if (t.ac !== ac || now - t.used > 10000) { t.release(); taps.delete(n); } }, 5000);

  // ---------- pontos de medição ----------
  const mixer = () => window.audioMixer;
  const boundInput = i => { try { return !!bm.inputs[i]?.bound; } catch { return false; } };
  const camNode = i => { const M = mixer(); return boundInput(i) ? M?.remotes?.get(i) : M?.nodes?.get(i); };
  const camName = i => document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')[i]?.querySelector('strong')?.textContent?.trim() || 'CAM ' + (i + 1);
  // pré-fader: a fonte antes do volume do canal. Câmera que chega pelo ponto de encontro (pacotes de áudio) não tem um ponto
  // fixo antes do volume; nesse caso o medidor usa o pós-fader e avisa.
  function camPoint(i, tap) { const n = camNode(i); if (!n) return { node: null, real: tap }; if (tap === 'pre' && n.source) return { node: n.source, real: 'pre' }; return { node: n.gain || null, real: 'post' }; }
  function pvwIndex() { try { const i = state.prv; return Number.isInteger(i) && i >= 0 ? i : -1; } catch { return -1; } }
  function resolve(id) {
    const M = mixer();
    if (id === 'master') return { node: M?.master || null, real: 'master', name: 'Master · saída do programa' };
    if (id === 'tx') { const a = window.liveTx?.analyser; return { node: a ? feeds.get(a) || null : null, real: 'master', name: 'Saída da transmissão' }; }
    if (id === 'trilha') { const a = window.andromedaTrilha?.analyser?.(); return { node: a ? feeds.get(a) || null : null, real: 'post', name: 'Trilha · música de fundo' }; }
    if (id === 'pvw') { const i = pvwIndex(); if (i < 0) return { node: null, real: 'post', name: 'PVW · nenhuma fonte' }; const p = camPoint(i, 'post'); return { ...p, name: 'PVW · ' + camName(i) }; }
    const m = /^(pre|post)(\d+)$/.exec(id); if (m) { const i = +m[2], p = camPoint(i, m[1]); return { ...p, name: camName(i) + (p.real === 'pre' ? ' · pré-fader' : ' · pós-fader') }; }
    return { node: null, real: 'master', name: '—' };
  }

  // ---------- desenho da cápsula líquida ----------
  const gradCache = new Map();
  function zoneGrad(g, top, h) {
    const key = g.canvas.id + '|' + top + '|' + h + '|' + S.yel + '|' + S.red; let gr = gradCache.get(key);
    if (gr && gr.ctx === g) return gr.v;
    const y = pos(S.yel), r = pos(S.red), v = g.createLinearGradient(0, top + h, 0, top);
    v.addColorStop(0, '#00652c'); v.addColorStop(Math.max(0, y - .02), '#00e676'); v.addColorStop(y, '#ffd600'); v.addColorStop(Math.max(y, r - .015), '#ffd600'); v.addColorStop(r, '#ff304b'); v.addColorStop(1, '#ff304b');
    if (gradCache.size > 200) gradCache.clear(); gradCache.set(key, { ctx: g, v }); return v;
  }
  function capsule(g, x, y, w, h, c, t, dpr, clip, small) {
    const rad = Math.max(1, Math.min(w / 2, 12 * dpr));
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, rad); g.fillStyle = 'rgba(232,249,241,.05)'; g.fill(); g.clip();
    const lp = pos(c.disp), ly = y + h * (1 - lp);
    if (lp > 0) {
      const amp = small ? 0 : S.rip / 100 * (.6 + 2.6 * lp) * dpr;
      g.beginPath(); g.moveTo(x, y + h);
      if (amp > .2 && w > 10 * dpr) for (let px = 0; px <= w; px += 2 * dpr) g.lineTo(x + px, Math.max(y, ly + amp * (Math.sin(px * .22 / dpr + t * 5.2) * .6 + Math.sin(px * .09 / dpr - t * 3.1) * .4)));
      else { g.lineTo(x, ly); g.lineTo(x + w, ly); }
      g.lineTo(x + w, y + h); g.closePath(); g.fillStyle = zoneGrad(g, y, h); g.globalAlpha = .93; g.fill(); g.globalAlpha = 1;
      if (!small) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = dpr; g.stroke(); }
      if (S.bub && !small && w > 24 * dpr && h * lp > 30 * dpr) {
        g.fillStyle = 'rgba(255,255,255,.22)';
        for (let i = 0; i < 6; i++) { const ph = (t * .13 * (1 + i * .19) + i * .37) % 1, by = y + h - ph * h * lp, bx = x + w * (.18 + .64 * ((i * .618) % 1)) + Math.sin(t * 2 + i) * 2 * dpr; if (by > ly + 4 * dpr) { g.beginPath(); g.arc(bx, by, (1 + i % 3) * dpr, 0, 7); g.fill(); } }
      }
    }
    if (S.refl && w > 6 * dpr) { const rg = g.createLinearGradient(x, 0, x + w, 0); rg.addColorStop(0, 'rgba(255,255,255,.15)'); rg.addColorStop(.3, 'rgba(255,255,255,.03)'); rg.addColorStop(.7, 'rgba(255,255,255,0)'); rg.addColorStop(1, 'rgba(255,255,255,.06)'); g.fillStyle = rg; g.fillRect(x, y, w, h); }
    if (S.meas === 'peak' && c.rms > -60 && w > 6 * dpr) { const tw = Math.max(3 * dpr, w * .18), ry = y + h * (1 - pos(c.rms)); g.fillStyle = 'rgba(232,249,241,.75)'; g.fillRect(x + w - tw, ry - .75 * dpr, tw, 1.5 * dpr); }
    if (clip) { g.fillStyle = '#ff304b'; g.fillRect(x, y, w, Math.max(3 * dpr, h * .035)); }
    g.restore();
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, rad); g.strokeStyle = clip ? 'rgba(255,48,75,.9)' : 'rgba(232,249,241,.16)'; g.lineWidth = dpr; g.stroke(); g.restore();
    if (c.hold > -60) { const hy = y + h * (1 - pos(c.hold)); g.save(); if (!S.eco && !small) { g.shadowColor = 'rgba(255,255,255,.8)'; g.shadowBlur = 6 * dpr; } g.fillStyle = '#fff'; g.fillRect(x + dpr, hy - dpr, w - 2 * dpr, 2 * dpr); g.restore(); }
  }
  // horizontal = a mesma cápsula girada (−60 à esquerda, 0 à direita)
  function hcap(g, X, Y, L, T, c, t, dpr, clip, small) { g.save(); g.translate(X + L, Y); g.rotate(Math.PI / 2); capsule(g, 0, 0, T, L, c, t, dpr, clip, small); g.restore(); }
  function fit(cv) { const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (!w || !h) return 0; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return dpr; }

  // ---------- medidores que já existem na mesa: viram cápsulas líquidas ----------
  const meters = new Map(); // meter -> { box, cv, analyser }
  // Visível = na tela e num painel aberto. Conferido 4 vezes por segundo pela posição (o observador de interseção do navegador
  // perde mudanças dentro dos painéis redimensionados da mesa).
  const seen = new WeakMap();
  const vis = { has(el) { const now = performance.now(), c = seen.get(el); if (c && now - c.at < 250) return c.v; let v = false; if (el.isConnected && el.offsetParent) { const r = el.getBoundingClientRect(); v = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; } seen.set(el, { at: now, v }); return v; } };
  const io = { observe() {}, unobserve() {} };
  function decorate(box) {
    if (box.dataset.liq) return; const track = box.querySelector('.vu-track'), meter = box.previousElementSibling; if (!track || !(meter instanceof HTMLMeterElement)) return;
    box.dataset.liq = '1'; box.classList.add('vu-liq');
    const cv = document.createElement('canvas'); cv.className = 'vu-liquid'; cv.setAttribute('aria-hidden', 'true'); track.append(cv); io.observe(cv);
    box.title = 'Pico de amostra em dBFS (L e R). Linha branca: retenção de pico. Traço fino: RMS. Topo vermelho: clip (toque para apagar).';
    box.addEventListener('click', () => clearClips());
    meters.set(meter, { box, cv, analyser: null });
  }
  const scan = () => document.querySelectorAll('.vu-widget:not([data-liq])').forEach(decorate);
  scan(); setInterval(scan, 1000);
  // paintVu continua medindo e escrevendo como antes; o desenho novo usa a escuta estéreo do mesmo ponto.
  if (typeof window.paintVu === 'function') {
    const base = window.paintVu;
    window.paintVu = function (meter, analyser) {
      const r = base.apply(this, arguments);
      const m = meters.get(meter); if (m) { m.analyser = analyser || null; if (m.text) { const n = m.box.querySelector('.vu-number'); if (n && n.textContent !== m.text) n.textContent = m.text; } }
      return r;
    };
  }
  const stripIndex = meter => { const s = meter.closest('.source-mixer > .source-strip'); if (!s || s.classList.contains('aux-strip')) return -1; return [...document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')].indexOf(s); };
  function meterTap(meter, m) {
    const i = stripIndex(meter);
    if (i >= 0 && S.stripTap === 'pre') { const p = camPoint(i, 'pre'); if (p.node && p.real === 'pre') return tapOf(p.node); }
    const src = m.analyser ? feeds.get(m.analyser) : null;
    // L e R do PGM já são medidores separados (um por canal): mostram só o seu canal.
    if (!src || src instanceof ChannelSplitterNode) return null;
    return tapOf(src);
  }
  function oldState(meter) { try { return vuStates.get(meter); } catch { return null; } }
  function drawMeter(meter, m, frame, now, t) {
    const dpr = fit(m.cv); if (!dpr) return; const g = m.cv.getContext('2d'), W = m.cv.width, H = m.cv.height; g.clearRect(0, 0, W, H);
    const running = window.audioMixer?.context?.state === 'running';
    const tp = running ? meterTap(meter, m) : null; if (tp) tp.update(frame, now);
    const vertical = H > W * 1.4;
    if (tp) {
      const [a, b] = tp.ch, clip = tp.clip, max = Math.max(a.show, b.show); m.text = max > -60 ? max.toFixed(1) + ' dBFS' : '−∞ dBFS';
      if (vertical) { const gap = Math.max(2 * dpr, W * .08), bw = (W - gap) / 2; capsule(g, 0, 0, bw, H, a, t, dpr, clip, bw < 24 * dpr); capsule(g, bw + gap, 0, bw, H, b, t + .6, dpr, clip, bw < 24 * dpr); }
      else if (H >= 10 * dpr) { const gap = Math.max(1 * dpr, H * .12), bh = (H - gap) / 2; hcap(g, 0, 0, W, bh, a, t, dpr, clip, true); hcap(g, 0, bh + gap, W, bh, b, t, dpr, clip, true); }
      else { const c = a.disp >= b.disp ? a : b; hcap(g, 0, 0, W, H, c, t, dpr, clip, true); }
      return;
    }
    m.text = null;
    // canal único (L ou R do PGM) ou sem escuta: desenha com a medição que a mesa já faz
    const st = running ? oldState(meter) : null;
    const c = { disp: st?.db ?? -100, hold: st && st.held > 0 ? st.held / 100 * 60 - 60 : -100, rms: -Infinity };
    // held vem em % linear da escala antiga (−60..0): converte para dB
    const clip = !!(st && st.clipUntil > now);
    if (vertical) capsule(g, 0, 0, W, H, c, t, dpr, clip, W < 24 * dpr); else hcap(g, 0, 0, W, H, c, t, dpr, clip, true);
  }

  // 0.58.1 (a pedido do dono): o painel VU Studio Pro saiu da mesa. Era só a referência do formato de modulação: as cápsulas
  // líquidas continuam em todos os medidores (canais do Mixer, Áudio master, PGM, envio, microfone), com as mesmas configurações.
  function clearClips() { for (const t of taps.values()) t.clip = false; }
  function sync() { /* sem painel: nada a repintar */ }

  // ---------- laço de desenho ----------
  let frame = 0, last = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    let count = 0; for (const m of meters.values()) if (vis.has(m.cv)) count++;
    const fps = S.eco || count > 8 ? 30 : 60; if (now - last < 1000 / fps - 2) return; last = now; frame++;
    const t = now / 1000;
    for (const [meter, m] of meters) { if (!meter.isConnected) { meters.delete(meter); io.unobserve(m.cv); continue; } if (vis.has(m.cv) && m.cv.offsetParent) drawMeter(meter, m, frame, now, t); }
  }
  requestAnimationFrame(loop);
  window.andromedaVu = { settings: () => ({ ...S }), set: (k, v) => { if (k in DEF) { S[k] = v; sane(); save(); sync(); } }, resolve: id => { const r = resolve(id); return { real: r.real, name: r.name, ok: !!r.node }; }, taps: () => taps.size, clearClips, pos,
    // leitura do motor para testes e diagnóstico (não liga nada novo se o ponto ainda não está sendo medido)
    levels: id => { const r = resolve(id), t = r.node ? taps.get(r.node) : null; return t ? { pk: t.ch.map(c => c.pk), rms: t.ch.map(c => c.rms), hold: t.ch.map(c => c.hold), disp: t.ch.map(c => c.disp), clip: t.clip, mono: t.mono } : null; } };
})();
