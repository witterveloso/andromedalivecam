'use strict';
/*
 * TRACKING · núcleo (contas puras, sem DOM): a câmera segue a pessoa ou o movimento, com movimento de operador de câmera.
 *
 * O celular (Andromeda Cam) não gira; ele "anda" com um recorte digital: com zoom maior que 1× a janela visível pode ser movida
 * (pan x/y de −1 a 1) e o zoom pode ser trocado. A mesa vê a imagem já recortada, acha o alvo e manda ao celular o pan e o zoom.
 *
 * Por que o movimento é suave (as mesmas ideias das câmeras de rastreio do mercado: PTZ com auto tracking, OBSBOT, Insta360 Link):
 *  1. A detecção (3 a 10 por segundo) é uma coisa; o MOVIMENTO é outra (25 por segundo). Entre uma detecção e outra um filtro de Kalman
 *     (posição + velocidade) continua o caminho do alvo, em vez de a câmera andar aos pulos a cada detecção.
 *  2. O alvo é medido no MUNDO (quadro inteiro do sensor), não na janela: quando a câmera anda a imagem anda junto, e o filtro, se
 *     visse a imagem, confundiria o movimento da câmera com o da pessoa. As posições são devolvidas ao que a câmera mostrava no instante
 *     do quadro (compensação do atraso de rede + análise).
 *  3. Antecipação (feed-forward): a câmera mira onde o alvo ESTARÁ, pela velocidade estimada, e não onde ele estava.
 *  4. Zona de conforto com histerese: dentro dela a câmera não se mexe; ao sair, ela vai ao alvo e só para quando ele está bem
 *     centrado (sem "respirar" nem ficar corrigindo detalhes).
 *  5. O movimento é uma mola criticamente amortecida com limites de velocidade e de aceleração: parte e para suavemente (curva em S),
 *     sem solavancos, e o zoom segue o mesmo princípio, em escala logarítmica, mantendo o centro da imagem.
 *
 * Geometria (igual à do app da câmera): a janela visível tem largura 1/zoom do quadro inteiro e o pan ±1 a desloca ±(0,5 − 0,5/zoom)
 * do quadro. Aqui o estado é o CENTRO da janela (em coordenadas do quadro inteiro); o pan é derivado dele.
 */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.andromedaTrackingCore = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Enquadramentos: altura do ROSTO (ou do corpo) na imagem, em fração da altura do quadro.
  const FRAMES = {
    seguir: { label: 'Só seguir (não mexe no zoom)', h: 0, src: null },
    rosto: { label: 'Rosto (close)', h: 0.36, src: 'face' },
    busto: { label: 'Busto', h: 0.21, src: 'face' },
    meio: { label: 'Meio corpo', h: 0.12, src: 'face' },
    corpo: { label: 'Corpo inteiro', h: 0.8, src: 'person' },
  };
  // Onde o alvo deve ficar no quadro (x, y em fração): olhos na linha do terço de cima, corpo com a cabeça no terço superior.
  const AIM = { face: { x: 0.5, y: 0.42 }, person: { x: 0.5, y: 0.5 }, motion: { x: 0.5, y: 0.5 } };

  // Estilos de movimento. omega: rapidez da mola (rad/s, ~ 4/omega s para assentar) · vmax: velocidade máxima da janela (quadros inteiros/s)
  // amax: aceleração máxima · zoom*: o mesmo para o zoom (em ln) · lead: quanto da antecipação usar · ease: suavização no celular (ms).
  const SPEEDS = {
    suave: { omega: 1.5, vmax: 0.2, amax: 0.45, zOmega: 0.8, zVmax: 0.22, lead: 0.7, ease: 90, jerk: 0.14, label: 'Suave (cinema)' },
    normal: { omega: 2.6, vmax: 0.4, amax: 1.1, zOmega: 1.2, zVmax: 0.4, lead: 1, ease: 60, jerk: 0.09, label: 'Normal' },
    rapido: { omega: 4.6, vmax: 0.8, amax: 2.8, zOmega: 2, zVmax: 0.7, lead: 1.1, ease: 40, jerk: 0.055, label: 'Rápida (esporte)' },
  };
  // Zona de conforto (em larguras da imagem): fora de "out" a câmera passa a andar; dentro de "in" ela para.
  const COMFORT = { pequena: { out: 0.06, inn: 0.02, label: 'Pequena' }, media: { out: 0.12, inn: 0.04, label: 'Média' }, grande: { out: 0.2, inn: 0.07, label: 'Grande' } };
  // Atraso entre mandar um comando e ver o resultado na imagem que volta (rede + codificação + análise + suavização do celular).
  const LATENCY = { auto: { value: 0.35, label: 'Automático (mede a rede)' }, lan: { value: 0.22, label: 'Rede local (Wi-Fi)' }, normal: { value: 0.35, label: 'Internet (Wi-Fi/4G)' }, lenta: { value: 0.6, label: 'Internet lenta (4G/5G fraco)' } };

  const room = zoom => Math.max(0, 0.5 - 0.5 / Math.max(1, zoom)); // folga total do recorte, em quadros inteiros
  // Coordenadas: "vista" = o que a câmera mostra (0–1); "mundo" = o quadro inteiro do sensor (0–1). s = { cx, cy, z } é a janela.
  const viewToWorld = (s, vx, vy) => ({ x: s.cx + (vx - 0.5) / s.z, y: s.cy + (vy - 0.5) / s.z });
  const worldToView = (s, wx, wy) => ({ x: 0.5 + (wx - s.cx) * s.z, y: 0.5 + (wy - s.cy) * s.z });
  const inAreas = (areas, wx, wy) => !!areas && areas.some(a => wx >= Math.min(a.x0, a.x1) && wx <= Math.max(a.x0, a.x1) && wy >= Math.min(a.y0, a.y1) && wy <= Math.max(a.y0, a.y1));
  /**
   * Atraso do laço (segundos) entre mandar um comando e ver o efeito na imagem que volta, a partir do que a conexão informa:
   * ida do comando (rtt/2) + suavização do celular + captura/codificação + volta da imagem (rtt/2 + buffer de jitter + decodificação) + análise.
   */
  function estimateLatency({ rtt = 0.12, jitterBuffer = 0.05, decode = 0.01, detect = 0.06, ease = 0.1, capture = 0.06 } = {}) {
    const v = x => (Number.isFinite(x) && x >= 0 ? x : 0);
    return clamp(v(rtt) / 2 + v(ease) + capture + v(rtt) / 2 + v(jitterBuffer) + v(decode) + v(detect), 0.12, 1.5);
  }
  // 1 unidade de pan desloca o conteúdo (zoom − 1)/2 larguras visíveis; sem zoom não há folga para andar.
  const travel = zoom => Math.max(0, (zoom - 1) / 2);

  /** Filtro de Kalman de uma dimensão (posição e velocidade) com ruído de aceleração. */
  class Kalman1D {
    constructor(q = 0.2) { this.q = q; this.x = null; this.v = 0; this.t = 0; this.P = [[1, 0], [0, 1]]; }
    init(x, t, r) { this.x = x; this.v = 0; this.t = t; this.P = [[r, 0], [0, 4]]; }
    predict(t) {
      const dt = Math.max(0, t - this.t); if (!dt) return;
      const [[a, b], [c, d]] = this.P, q = this.q, dt2 = dt * dt;
      this.x += this.v * dt;
      // P = F P Fᵀ + Q, com F = [[1, dt], [0, 1]] e Q de aceleração constante por tramo
      const p00 = a + dt * (b + c) + dt2 * d + q * dt2 * dt2 / 4, p01 = b + dt * d + q * dt2 * dt / 2, p10 = c + dt * d + q * dt2 * dt / 2, p11 = d + q * dt2;
      this.P = [[p00, p01], [p10, p11]]; this.t = t;
    }
    update(z, r) {
      const [[p00, p01], [p10, p11]] = this.P, s = p00 + r, k0 = p00 / s, k1 = p10 / s, y = z - this.x; this.nis = y * y / s; // quão surpreendente foi a medida
      this.x += k0 * y; this.v += k1 * y;
      this.P = [[(1 - k0) * p00, (1 - k0) * p01], [p10 - k1 * p00, p11 - k1 * p01]];
    }
    at(t) { return this.x + this.v * (t - this.t); }
  }

  /** Mola criticamente amortecida com limites de velocidade e de aceleração (o que dá a curva em S). */
  function spring(s, target, dt, omega, vmax, amax) {
    // passos curtos: estável e suave mesmo com intervalos maiores entre os ciclos
    const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
    for (let i = 0; i < n; i++) {
      let a = omega * omega * (target - s.x) - 2 * omega * s.v;
      a = clamp(a, -amax, amax); s.v = clamp(s.v + a * h, -vmax, vmax); s.x += s.v * h;
    }
  }

  /**
   * Mola PD com ANTECIPAÇÃO da velocidade do alvo e aceleração filtrada (jerk limitado).
   * Seguir um alvo que anda a velocidade constante com a mola simples deixa um atraso fixo (a câmera "arrasta" atrás da pessoa);
   * somando a velocidade do alvo ao termo de amortecimento a câmera anda JUNTO com ele, sem atraso e sem trancos. A aceleração passa
   * por um filtro de 1ª ordem (constante `tauJ`): o começo e o fim do movimento viram curvas suaves (sem "tranco" no arranque).
   */
  function springFF(s, target, vTarget, dt, omega, vmax, amax, tauJ) {
    const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, kj = 1 - Math.exp(-h / Math.max(1e-3, tauJ));
    s.a = s.a || 0;
    for (let i = 0; i < n; i++) {
      let a = omega * omega * (target - s.x) + 2 * omega * (vTarget - s.v);
      a = clamp(a, -amax, amax); s.a += (a - s.a) * kj; s.v = clamp(s.v + s.a * h, -vmax, vmax); s.x += s.v * h;
    }
  }

  /**
   * Seguidor de um alvo. Duas entradas:
   *   observe(det, t, view)  quando chega uma detecção (ou null) do quadro que foi capturado há `latency` segundos;
   *   tick(view, t)          a cada ciclo de controle (~25 por segundo): devolve {pan?, zoom?, state, atEdge, ease}.
   * t em segundos. view = { zoom, pan: {x, y}, zoomMin, zoomMax } (o que o celular informou; só serve para começar e para voltar
   * a seguir depois de o operador mexer à mão).
   */
  class Tracker {
    constructor(options = {}) { this.options = { frame: 'seguir', speed: 'normal', comfort: 'media', latency: 0.35, lostHold: 2.5, lostReturn: false, followZoom: 1.4, ffGain: 0.25, vTau: 0.4, adaptiveQ: false, qBoost: 1.2, ...options }; this.reset(); }
    reset() {
      this.st = null; this.kx = new Kalman1D(0.25); this.ky = new Kalman1D(0.25); this.hw = null; this.kind = null; this.lastSeen = -Infinity; this.lastT = null;
      this.vs = { x: 0, y: 0 }; this.hist = []; this.hold = 0; this.mv = { x: false, y: false, z: false }; this.state = 'search'; this.sent = null; this.kt = 0;
    }
    holdOff(seconds) { this.hold = Math.max(this.hold, seconds); }

    _init(view) {
      const z = clamp(view.zoom, view.zoomMin ?? 1, view.zoomMax ?? 8), r = room(z);
      this.st = { cx: 0.5 + view.pan.x * r, cy: 0.5 + view.pan.y * r, z, vx: 0, vy: 0, vz: 0 }; this.hist = []; this.mv = { x: false, y: false, z: false }; this.sent = null;
    }
    // O que a câmera mostrava no instante `t` (a partir dos comandos já enviados).
    // Onde a detecção está no quadro inteiro do sensor (para áreas de pausa que ficam paradas na cena mesmo com a câmera andando).
    worldOf(det, t) { const s = this._stateAt(t - this.options.latency) || this.st; return s ? viewToWorld(s, det.cx, det.cy) : null; }
    window() { return this.st ? { cx: this.st.cx, cy: this.st.cy, z: this.st.z } : null; }
    _stateAt(t) {
      const h = this.hist; if (!h.length) return this.st;
      if (t <= h[0].t) return h[0]; if (t >= h[h.length - 1].t) return h[h.length - 1];
      let i = h.length - 1; while (i > 0 && h[i - 1].t > t) i--;
      const a = h[i - 1], b = h[i], f = (t - a.t) / Math.max(1e-6, b.t - a.t); return { cx: lerp(a.cx, b.cx, f), cy: lerp(a.cy, b.cy, f), z: Math.exp(lerp(Math.log(a.z), Math.log(b.z), f)) };
    }

    observe(det, t, view) {
      if (!det) return;
      if (!this.st && view) this._init(view); if (!this.st) return;
      const tf = t - this.options.latency, s = this._stateAt(tf) || this.st;
      const wx = s.cx + (det.cx - 0.5) / s.z, wy = s.cy + (det.cy - 0.5) / s.z, hw = det.h / s.z, rWorld = Math.pow(0.018 / s.z, 2) + 1e-6;
      const fresh = this.lastSeen === -Infinity || t - this.lastSeen > this.options.lostHold || this.kx.x === null;
      const jump = !fresh && Math.hypot(wx - this.kx.at(tf), wy - this.ky.at(tf)) > 0.3; // outro alvo: recomeça do ponto novo
      if (fresh || jump || det.kind !== this.kind) { this.kx.init(wx, tf, rWorld); this.ky.init(wy, tf, rWorld); this.hw = hw; this.mv = { x: false, y: false, z: this.mv.z }; }
      else {
        this.kx.predict(tf); this.ky.predict(tf); this.kx.update(wx, rWorld); this.ky.update(wy, rWorld);
        // o alvo mudou de rumo (a medida surpreendeu o filtro): confia mais na medida por um instante; depois volta ao normal
        const surprise = Math.max(this.kx.nis || 0, this.ky.nis || 0); if (this.options.adaptiveQ) this.kx.q = this.ky.q = surprise > 9 ? this.options.qBoost : Math.max(0.25, (this.kx.q || 0.25) * 0.8); this.hw = Math.exp(lerp(Math.log(this.hw), Math.log(hw), 0.35)); }
      this.kt = tf; this.kind = det.kind; this.lastSeen = t;
    }

    tick(view, t) {
      const o = this.options, sp = SPEEDS[o.speed] || SPEEDS.normal, cz = COMFORT[o.comfort] || COMFORT.media, frame = FRAMES[o.frame] || FRAMES.seguir;
      const dt = this.lastT === null ? 0.04 : clamp(t - this.lastT, 0.005, 0.25); this.lastT = t;
      const out = { state: this.state, atEdge: false, ease: sp.ease };
      if (this.hold > 0) { this.hold = Math.max(0, this.hold - dt); this.st = null; this.sent = null; out.state = this.state = 'hold'; return out; }
      if (!this.st) this._init(view);
      const st = this.st, zmin = view.zoomMin ?? 1, zmax = Math.max(view.zoomMax ?? 8, zmin + 0.1);
      const since = t - this.lastSeen, known = this.kx.x !== null && since < o.lostHold;
      this.state = since < 0.45 ? 'track' : known ? 'lost' : 'search';
      // alvo previsto: a velocidade estimada projeta o caminho; sem ver o alvo ela vai sumindo (para não sair andando sem rumo)
      let px = null, py = null, fx = 0, fy = 0;
      if (known) {
        const vk = since < 0.45 ? 1 : Math.exp(-(since - 0.45) / 0.3), ahead = Math.min(0.5, o.latency * sp.lead), dtk = t - this.kt; fx = this.kx.v * vk; fy = this.ky.v * vk;
        // a velocidade do filtro é ruidosa: passa por um filtro lento antes de virar antecipação (senão a câmera "treme" com cada detecção)
        const kv = 1 - Math.exp(-dt / Math.max(0.05, o.vTau)); this.vs.x += (fx - this.vs.x) * kv; this.vs.y += (fy - this.vs.y) * kv; fx = this.vs.x; fy = this.vs.y;
        px = this.kx.x + fx * (dtk + ahead); py = this.ky.x + fy * (dtk + ahead);
      } else { this.vs.x *= 0.9; this.vs.y *= 0.9; }
      const aim = AIM[this.kind] || AIM.person, r = room(st.z);
      // ---- posição: zona de conforto com histerese; dentro dela a câmera fica quieta ----
      let tx = st.cx, ty = st.cy;
      if (px !== null) {
        const ex = (px - st.cx) * st.z - (aim.x - 0.5), ey = (py - st.cy) * st.z - (aim.y - 0.5), zy = { out: cz.out * 0.8, inn: cz.inn * 0.8 };
        if (!this.mv.x && Math.abs(ex) > cz.out) this.mv.x = true; else if (this.mv.x && Math.abs(ex) < cz.inn) this.mv.x = false;
        if (!this.mv.y && Math.abs(ey) > zy.out) this.mv.y = true; else if (this.mv.y && Math.abs(ey) < zy.inn) this.mv.y = false;
        if (this.mv.x) tx = px - (aim.x - 0.5) / st.z; if (this.mv.y) ty = py - (aim.y - 0.5) / st.z;
        out.atEdge = (this.mv.x && Math.abs(tx - 0.5) > r + 1e-6) || (this.mv.y && Math.abs(ty - 0.5) > r + 1e-6);
      } else if (this.state === 'search' && o.lostReturn) { tx = 0.5; ty = 0.5; }
      tx = clamp(tx, 0.5 - r, 0.5 + r); ty = clamp(ty, 0.5 - r, 0.5 + r);
      const lostEase = px === null && o.lostReturn ? 0.4 : 1;
      const X = { x: st.cx, v: st.vx, a: st.ax || 0 }, Y = { x: st.cy, v: st.vy, a: st.ay || 0 };
      // com o alvo em movimento a câmera anda junto com ele (antecipação da velocidade); parada, só a mola
      springFF(X, tx, this.mv.x ? clamp(fx * o.ffGain, -sp.vmax, sp.vmax) : 0, dt, sp.omega * lostEase, sp.vmax, sp.amax, sp.jerk); springFF(Y, ty, this.mv.y ? clamp(fy * o.ffGain, -sp.vmax, sp.vmax) : 0, dt, sp.omega * lostEase, sp.vmax, sp.amax, sp.jerk);
      // ---- zoom: enquadramento escolhido (em ln, devagar, com histerese); o centro da imagem não se mexe com o zoom ----
      let lzT = Math.log(st.z);
      const matches = frame.h > 0 && frame.src === (this.kind === 'person' ? 'person' : 'face') && this.hw > 0.003 && known;
      if (matches) {
        const want = Math.log(clamp(frame.h / this.hw, zmin, zmax)), err = want - Math.log(st.z);
        if (!this.mv.z && Math.abs(err) > 0.12) this.mv.z = true; else if (this.mv.z && Math.abs(err) < 0.04) this.mv.z = false;
        if (this.mv.z) lzT = want;
      } else if (frame.h === 0 && st.z < 1.05) lzT = Math.log(Math.min(zmax, o.followZoom)); // sem folga não há como seguir
      const Z = { x: Math.log(st.z), v: st.vz }; spring(Z, lzT, dt, sp.zOmega, sp.zVmax, sp.zVmax * 3);
      const z2 = clamp(Math.exp(Z.x), zmin, zmax), r2 = room(z2);
      st.z = z2; st.vz = Z.x !== Math.log(z2) ? 0 : Z.v;
      st.cx = clamp(X.x, 0.5 - r2, 0.5 + r2); st.cy = clamp(Y.x, 0.5 - r2, 0.5 + r2); st.vx = st.cx === X.x ? X.v : 0; st.vy = st.cy === Y.x ? Y.v : 0; st.ax = st.cx === X.x ? X.a : 0; st.ay = st.cy === Y.x ? Y.a : 0;
      if (!this.mv.x && Math.abs(st.vx) < 5e-4 && Math.abs(st.cx - tx) < 5e-4) { st.vx = 0; st.ax = 0; }
      if (!this.mv.y && Math.abs(st.vy) < 5e-4 && Math.abs(st.cy - ty) < 5e-4) { st.vy = 0; st.ay = 0; }
      if (!this.mv.z && Math.abs(st.vz) < 5e-4) st.vz = 0;
      this.hist.push({ t, cx: st.cx, cy: st.cy, z: st.z }); while (this.hist.length > 2 && t - this.hist[0].t > 3) this.hist.shift();
      // ---- só manda o que mudou (e só quando a mudança vale a pena) ----
      const pan = { x: r2 > 1e-6 ? clamp((st.cx - 0.5) / r2, -1, 1) : 0, y: r2 > 1e-6 ? clamp((st.cy - 0.5) / r2, -1, 1) : 0 }, last = this.sent;
      const pv = { x: r2 > 1e-6 ? clamp(st.vx / r2, -4, 4) : 0, y: r2 > 1e-6 ? clamp(st.vy / r2, -4, 4) : 0 }, pvChanged = !last || !last.pv || Math.abs(pv.x - last.pv.x) > 0.02 || Math.abs(pv.y - last.pv.y) > 0.02;
      if (!last || pvChanged || Math.abs(pan.x - last.pan.x) > 4e-4 || Math.abs(pan.y - last.pan.y) > 4e-4) { out.pan = { x: Math.round(pan.x * 10000) / 10000, y: Math.round(pan.y * 10000) / 10000 }; out.pv = { x: Math.round(pv.x * 1000) / 1000, y: Math.round(pv.y * 1000) / 1000 }; }
      if (!last || Math.abs(st.z - last.z) > 1.5e-3) out.zoom = Math.round(st.z * 1000) / 1000;
      if (out.zoom && !out.pan && r2 > 1e-6) { out.pan = { x: Math.round(pan.x * 10000) / 10000, y: Math.round(pan.y * 10000) / 10000 }; out.pv = { x: Math.round(pv.x * 1000) / 1000, y: Math.round(pv.y * 1000) / 1000 }; } // o zoom muda a folga: o pan acompanha
      if (out.pan || out.zoom) this.sent = { pan: out.pan || last?.pan || pan, pv: out.pv || last?.pv || pv, z: out.zoom || last?.z || st.z };
      out.state = this.state; return out;
    }
  }

  // Escolhe quem seguir entre as detecções: o mais perto do último alvo (ou do ponto clicado); sem referência, o maior.
  function pickSubject(dets, last) {
    if (!dets?.length) return null;
    if (last) {
      let best = null, bd = Infinity; for (const d of dets) { const dist = Math.hypot(d.cx - last.cx, d.cy - last.cy); if (dist < bd) { bd = dist; best = d; } }
      if (bd < 0.35) return best;
    }
    return dets.reduce((m, d) => (d.w * d.h > m.w * m.h ? d : m));
  }

  /**
   * Movimento: compara dois quadros em cinza (w×h) e devolve o centro do que mexeu. Acumula as últimas diferenças para o centro
   * não pular quando a pessoa para um instante. Devolve null se quase nada mexeu (ruído do sensor).
   */
  class MotionDetector {
    constructor(w = 96, h = 54, options = {}) { this.w = w; this.h = h; this.prev = null; this.acc = new Float32Array(w * h); this.o = { threshold: 22, decay: 0.55, minFraction: 0.004, ...options }; }
    reset() { this.prev = null; this.acc.fill(0); }
    update(gray, mask) {
      const { w, h, acc, o } = this, n = w * h;
      if (!this.prev || this.prev.length !== n) { this.prev = Uint8Array.from(gray); acc.fill(0); return null; }
      let count = 0, sx = 0, sy = 0, sw = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let i = 0; i < n; i++) {
        const d = mask && mask[i] ? 0 : Math.abs(gray[i] - this.prev[i]); acc[i] = acc[i] * o.decay + (d > o.threshold ? 1 : 0); this.prev[i] = gray[i];
        if (acc[i] >= 0.9) { const x = i % w, y = (i / w) | 0, wt = acc[i]; count++; sx += x * wt; sy += y * wt; sw += wt; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (count < n * o.minFraction || sw === 0) return null;
      return { cx: (sx / sw + 0.5) / w, cy: (sy / sw + 0.5) / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h, kind: 'motion', score: Math.min(1, count / (n * 0.05)) };
    }
  }

  /* ================= PTZ (0.57): a câmera GIRA de verdade =================
   * No celular o tracking move um recorte (posição); na PTZ ele manda VELOCIDADE de giro, inclinação e zoom (VISCA contínuo).
   * Mesmas ideias do Tracker do celular: a detecção alimenta um filtro de Kalman no MUNDO (aqui, em graus: ângulo da câmera +
   * posição do alvo na imagem × campo de visão), a câmera mira onde o alvo ESTARÁ (antecipação), há zona morta com histerese e
   * a velocidade parte e para com aceleração limitada (arrancada suave). O atraso do RTSP entra na conta: a posição do alvo é
   * calculada com o ângulo que a câmera tinha no instante do quadro, e esse ângulo vem da própria câmera (pergunta de posição
   * do VISCA) ou, sem ela, do modelo dos comandos enviados.
   * Números da câmera que dependem do modelo (graus por unidade de posição, campo de visão aberto, zoom máximo, graus por
   * segundo na velocidade máxima) têm valores típicos e são ajustáveis; a velocidade real é aprendida com a posição informada. */
  const PTZ_FRAMES = {
    fechado: { label: 'Fechado', face: 0.2, person: 0.9 },
    medio: { label: 'Médio', face: 0.11, person: 0.62 },
    aberto: { label: 'Aberto', face: 0.065, person: 0.4 },
  };
  // Quem fala fica com os olhos perto da linha do terço de cima, com espaço acima da cabeça.
  const PTZ_AIM = { face: { x: 0.5, y: 0.36 }, person: { x: 0.5, y: 0.47 }, motion: { x: 0.5, y: 0.5 }, group: { x: 0.5, y: 0.42 } };
  // Velocidades em "quadros por segundo" (campo de visão/s): na mesma escala com zoom aberto ou fechado.
  const PTZ_SPEEDS = {
    suave: { kp: 1.1, vmax: 0.32, amax: 0.55, lead: 0.6, ff: 0.6, label: 'Suave (cinema)' },
    normal: { kp: 1.7, vmax: 0.6, amax: 1.1, lead: 0.85, ff: 0.8, label: 'Normal' },
    rapido: { kp: 2.4, vmax: 1.05, amax: 2.2, lead: 1, ff: 0.9, label: 'Rápida (esporte)' },
  };
  const PTZ_ZOOM_FULL = 0x4000; // posição do zoom no VISCA: 0 (aberto) a 0x4000 (fechado óptico), na maioria das câmeras

  class PtzTracker {
    constructor(options = {}) {
      this.options = { frame: 'medio', speed: 'normal', comfort: 'media', latency: 0.5, lostHold: 2, lostPreset: null, hfovWide: 60, zoomMax: 20, unitsPerDeg: 14.4, degPerSec: 100, zoomSeconds: 4, onAir: false, limits: null, zoomFollow: true, stillZoomIn: 10, ...options };
      this.reset();
    }
    reset() {
      const o = this.options;
      this.kx = new Kalman1D(2); this.ky = new Kalman1D(2); this.kt = 0; this.kind = null; this.lastSeen = -Infinity; this.lastT = null; this.hold = 0;
      this.cam = this.cam ? { ...this.cam, vth: 0, vph: 0 } : { th: 0, ph: 0, z: 0, vth: 0, vph: 0 };
      this.fb = null; this.gain = this.gain || { pan: o.degPerSec, tilt: o.degPerSec * 0.8 }; this.hist = [];
      this.rate = { x: 0, y: 0 }; this.cmd = { pan: 0, tilt: 0, zoom: 0 }; this.mv = { x: false, y: false, z: 0 };
      this.size = null; this.group = null; this.still = 0; this.recalled = false; this.state = 'search';
    }
    holdOff(seconds) { this.hold = Math.max(this.hold, seconds); }
    hfov(z = this.cam.z) { const o = this.options; return o.hfovWide / Math.exp(Math.log(Math.max(1, o.zoomMax)) * clamp(z / PTZ_ZOOM_FULL, 0, 1)); }
    vfov(z = this.cam.z) { return this.hfov(z) * 9 / 16; }
    // Posição informada pela câmera (unidades do VISCA). Também aprende quantos graus por segundo a câmera anda por comando.
    feedback(pos, t) {
      if (!pos) return; const o = this.options;
      const th = Number.isFinite(pos.pan) ? pos.pan / o.unitsPerDeg : null, ph = Number.isFinite(pos.tilt) ? pos.tilt / o.unitsPerDeg : null, z = Number.isFinite(pos.zoom) ? pos.zoom : null;
      const prev = this.fb;
      if (prev && th !== null && prev.th !== null) {
        const dt = t - prev.t; if (dt > 0.08 && dt < 1.5) {
          const steady = axis => Math.abs(prev.cmd[axis] - this.cmd[axis]) < 0.08 && Math.abs(prev.cmd[axis] - (prev.cmdPrev?.[axis] ?? prev.cmd[axis])) < 0.08; // só com o comando estável (sem a inércia da arrancada)
          const learn = (axis, d, c) => { if (steady(axis) && Math.abs(c) > 0.15 && Math.abs(d / dt) > 0.5) { const g = Math.abs(d / dt / c); if (g > 5 && g < 400) this.gain[axis] = this.gain[axis] * 0.8 + g * 0.2; } };
          learn('pan', th - prev.th, (prev.cmd.pan + this.cmd.pan) / 2); if (ph !== null && prev.ph !== null) learn('tilt', ph - prev.ph, (prev.cmd.tilt + this.cmd.tilt) / 2);
        }
      }
      // velocidade medida entre duas posições (para não extrapolar com o modelo quando a câmera parou num batente)
      const vel = prev && prev.th !== null && th !== null && t - prev.t > 0.04 && t - prev.t < 1 ? { th: (th - prev.th) / (t - prev.t), ph: ph !== null && prev.ph !== null ? (ph - prev.ph) / (t - prev.t) : 0 } : null;
      this.fb = { th, ph, z, t, cmd: { ...this.cmd }, cmdPrev: prev ? { ...prev.cmd } : null, vel };
    }
    _camAt(t) {
      const h = this.hist; if (!h.length) return this.cam;
      if (t <= h[0].t) return h[0]; if (t >= h[h.length - 1].t) return h[h.length - 1];
      let i = h.length - 1; while (i > 0 && h[i - 1].t > t) i--;
      const a = h[i - 1], b = h[i], f = (t - a.t) / Math.max(1e-6, b.t - a.t); return { th: lerp(a.th, b.th, f), ph: lerp(a.ph, b.ph, f), z: lerp(a.z, b.z, f) };
    }
    // Onde a detecção está no mundo (graus), com o ângulo que a câmera tinha no instante do quadro.
    worldOf(det, t) { const s = this._camAt(t - this.options.latency), hf = this.hfov(s.z), vf = hf * 9 / 16; return { x: s.th + (det.cx - 0.5) * hf, y: s.ph - (det.cy - 0.5) * vf }; }
    viewOf(wx, wy, t) { const s = t === undefined ? this.cam : this._camAt(t), hf = this.hfov(s.z), vf = hf * 9 / 16; return { x: 0.5 + (wx - s.th) / hf, y: 0.5 - (wy - s.ph) / vf }; }
    // det: a pessoa seguida (ou null) · group: caixa que junta duas pessoas no quadro (ou null).
    observe(det, t, group = null) {
      if (!det) return;
      const tf = t - this.options.latency, w = this.worldOf(det, t), s = this._camAt(tf), hf = this.hfov(s.z);
      this.kx.q = this.ky.q = 0.3 * hf * hf; // ruído de aceleração na escala do quadro (a pessoa muda de rumo)
      const r = Math.pow(0.02 * hf, 2) + 1e-6, fresh = this.lastSeen === -Infinity || t - this.lastSeen > this.options.lostHold || this.kx.x === null;
      const jump = !fresh && Math.abs(w.x - this.kx.at(tf)) > 0.45 * hf;
      if (fresh || jump || det.kind !== this.kind) { this.kx.init(w.x, tf, r); this.ky.init(w.y, tf, r); this.mv = { x: false, y: false, z: 0 }; this.size = det.h; }
      else { this.kx.predict(tf); this.ky.predict(tf); this.kx.update(w.x, r); this.ky.update(w.y, r); this.size = this.size === null ? det.h : this.size * 0.7 + det.h * 0.3; }
      // grupo: a câmera mira o meio do grupo (desvio em graus em relação à pessoa seguida) e enquadra todos
      this.group = group ? { w: group.w, h: group.h, x0: group.cx - group.w / 2, x1: group.cx + group.w / 2, off: (group.cx - det.cx) * hf, offY: -(group.cy - det.cy) * hf * 9 / 16, at: t } : null;
      this.kt = tf; this.kind = det.kind; this.lastSeen = t; this.recalled = false;
    }
    tick(t) {
      const o = this.options, sp = PTZ_SPEEDS[o.speed] || PTZ_SPEEDS.normal, cz = COMFORT[o.comfort] || COMFORT.media, air = !!o.onAir;
      const dt = this.lastT === null ? 0.05 : clamp(t - this.lastT, 0.005, 0.3); this.lastT = t;
      const out = { pan: 0, tilt: 0, zoom: 0, state: this.state };
      // 1) ângulo atual da câmera: modelo dos comandos, puxado para a posição que a câmera informa
      const cam = this.cam, lag = 1 - Math.exp(-dt / 0.15);
      cam.vth += (this.gain.pan * this.cmd.pan - cam.vth) * lag; cam.vph += (this.gain.tilt * this.cmd.tilt - cam.vph) * lag;
      cam.th += cam.vth * dt; cam.ph += cam.vph * dt; cam.z = clamp(cam.z + this.cmd.zoom * PTZ_ZOOM_FULL / o.zoomSeconds * dt, 0, PTZ_ZOOM_FULL);
      if (this.fb && t - this.fb.t < 1.5) {
        const f = this.fb, age = Math.min(0.3, t - f.t), k = 1 - Math.exp(-dt / 0.12);
        if (f.vel) { cam.vth += (f.vel.th - cam.vth) * k * 0.5; cam.vph += (f.vel.ph - cam.vph) * k * 0.5; }
        if (f.th !== null) cam.th += (f.th + cam.vth * age - cam.th) * k; if (f.ph !== null) cam.ph += (f.ph + cam.vph * age - cam.ph) * k; if (f.z !== null) cam.z += (f.z - cam.z) * k;
      }
      this.hist.push({ t, th: cam.th, ph: cam.ph, z: cam.z }); while (this.hist.length > 2 && t - this.hist[0].t > 4) this.hist.shift();
      const stopAll = () => { this.rate = { x: 0, y: 0 }; this.cmd = { pan: 0, tilt: 0, zoom: 0 }; };
      if (this.hold > 0) { this.hold = Math.max(0, this.hold - dt); stopAll(); out.state = this.state = 'hold'; return out; }
      const hf = this.hfov(), vf = this.vfov(), since = t - this.lastSeen, known = this.kx.x !== null && since < o.lostHold;
      this.state = since < 0.6 ? 'track' : known ? 'lost' : this.lastSeen === -Infinity ? 'search' : 'lost';
      // 2) giro e inclinação: erro em quadros (fração do campo de visão), com antecipação e zona morta
      // Sem a posição informada pela câmera, o ângulo vem só do modelo (que pode errar a velocidade real): movimento mais contido.
      const blind = !this.fb || t - this.fb.t > 1.5, kb = blind ? 0.55 : 1;
      const vmax = sp.vmax * (air ? 0.45 : 1) * (blind ? 0.75 : 1), kp = sp.kp * (air ? 0.7 : 1) * kb, amax = sp.amax * (air ? 0.6 : 1), dz = air ? 1.5 : 1, ff = sp.ff * kb;
      let rx = 0, ry = 0, ex = 0, ey = 0;
      if (known) {
        const fade = since < 0.6 ? 1 : Math.exp(-(since - 0.6) / 0.3), ahead = Math.min(0.8, o.latency * sp.lead), dtk = t - this.kt;
        const aim = PTZ_AIM[this.group ? 'group' : this.kind] || PTZ_AIM.person, vx = this.kx.v * fade, vy = this.ky.v * fade;
        const g0 = this.group && t - this.group.at < 1 ? this.group : null;
        const sx = this.kx.x + vx * (dtk + ahead) + (g0 ? g0.off : 0), sy = this.ky.x + vy * (dtk + ahead) + (g0 ? g0.offY : 0);
        ex = (sx - (aim.x - 0.5) * hf - cam.th) / hf; ey = (sy + (aim.y - 0.5) * vf - cam.ph) / vf;
        const out1 = cz.out * dz * (g0 ? 0.5 : 1), in1 = cz.inn * dz * (g0 ? 0.5 : 1); // com grupo, centra com mais cuidado
        if (!this.mv.x && Math.abs(ex) > out1) this.mv.x = true; else if (this.mv.x && Math.abs(ex) < in1) this.mv.x = false;
        if (!this.mv.y && Math.abs(ey) > out1 * 0.8) this.mv.y = true; else if (this.mv.y && Math.abs(ey) < in1 * 0.8) this.mv.y = false;
        if (this.mv.x) rx = clamp(kp * ex + ff * vx / hf, -vmax, vmax);
        if (this.mv.y) ry = clamp(kp * ey + ff * vy / vf, -vmax, vmax);
        if (since >= 0.6) { rx *= fade; ry *= fade; }
      } else if (this.state === 'lost' && !this.recalled && o.lostPreset !== null && o.lostPreset !== undefined && this.lastSeen !== -Infinity) { out.recall = o.lostPreset; this.recalled = true; }
      // arrancada e parada suaves (aceleração limitada; parar é mais rápido que arrancar)
      const ramp = (cur, want) => { const a = (Math.abs(want) < Math.abs(cur) || Math.sign(want) !== Math.sign(cur) ? amax * 2 : amax) * dt; return cur + clamp(want - cur, -a, a); };
      this.rate.x = ramp(this.rate.x, rx); this.rate.y = ramp(this.rate.y, ry);
      let pan = this.rate.x * hf / this.gain.pan, tilt = this.rate.y * vf / this.gain.tilt;
      // limites de giro marcados pelo operador (em graus): perto do limite desacelera, no limite não passa
      const L = o.limits; if (L) {
        const edge = (pos, v, lo, hi, span) => { if (v < 0 && lo !== null && lo !== undefined) { if (pos <= lo) return 0; if (pos - lo < span) v *= (pos - lo) / span; } if (v > 0 && hi !== null && hi !== undefined) { if (pos >= hi) return 0; if (hi - pos < span) v *= (hi - pos) / span; } return v; };
        // conta a inércia: onde a câmera pararia se o comando zerasse agora
        pan = edge(cam.th + cam.vth * 0.3, pan, L.left, L.right, 0.15 * hf); tilt = edge(cam.ph + cam.vph * 0.3, tilt, L.down, L.up, 0.15 * vf);
      }
      // 3) zoom: segue o tamanho da pessoa, devagar; fecha depois de ~10 s parada e abre quando ela anda
      let zoom = 0;
      if (known && o.zoomFollow && this.state === 'track') {
        const fr = PTZ_FRAMES[o.frame] || PTZ_FRAMES.medio, H = this.kind === 'person' ? fr.person : this.kind === 'face' ? fr.face : null;
        const speedNow = Math.hypot(this.kx.v / hf, this.ky.v / vf), walking = speedNow > 0.07 || Math.abs(ex) > 0.3 || Math.abs(ey) > 0.3;
        this.still = walking ? 0 : this.still + dt;
        const g = this.group && t - this.group.at < 1 ? this.group : null;
        if (g) { // duas pessoas: o grupo ocupa ~60% da largura; abre se passar de 70%, fecha (parados) se ficar abaixo de 45%
          if (g.w > 0.7 || g.x0 < 0.05 || g.x1 > 0.95) this.mv.z = -1; else if (this.mv.z === -1 && g.w < 0.62) this.mv.z = 0;
          const roomy = !H || !this.size || this.size < H * 0.82; // nunca mais fechado que o enquadramento de uma pessoa só
          if (!walking && this.still >= o.stillZoomIn && this.mv.z === 0 && g.w < 0.45 && roomy) this.mv.z = 1; else if (this.mv.z === 1 && (walking || g.w > 0.58 || (H && this.size >= H * 0.97))) this.mv.z = 0;
        } else if (H && this.size) {
          const size = this.size, moveWant = H * 0.72;
          if (size > H * 1.25 || (walking && size > moveWant * 1.12)) this.mv.z = -1; // apertado demais, ou andando: abre
          else if (this.mv.z === -1 && size < (walking ? moveWant : H) * 1.02) this.mv.z = 0;
          if (!walking && this.still >= o.stillZoomIn) { if (this.mv.z === 0 && size < H * 0.82) this.mv.z = 1; else if (this.mv.z === 1 && size >= H * 0.97) this.mv.z = 0; }
          else if (this.mv.z === 1) this.mv.z = 0; // só fecha com a pessoa parada
        }
        zoom = this.mv.z > 0 ? (air ? 0.1 : 0.18) : this.mv.z < 0 ? (air ? -0.15 : walking ? -0.35 : -0.2) : 0;
        if ((zoom > 0 && cam.z >= PTZ_ZOOM_FULL - 10) || (zoom < 0 && cam.z <= 10)) zoom = 0;
      } else this.mv.z = 0;
      this.cmd = { pan: clamp(Math.round(pan * 100) / 100, -1, 1), tilt: clamp(Math.round(tilt * 100) / 100, -1, 1), zoom: Math.round(zoom * 100) / 100 };
      Object.assign(out, this.cmd); out.state = this.state; out.error = { x: ex, y: ey }; return out;
    }
  }

  // Duas (ou mais) pessoas de tamanho parecido no quadro viram um grupo: a câmera abre para caber todas.
  function groupOf(dets, subject) {
    if (!subject || !dets || dets.length < 2) return null;
    const peers = dets.filter(d => d !== subject && d.kind === subject.kind && d.h > subject.h * 0.55);
    if (!peers.length) return null;
    const all = [subject, ...peers], x0 = Math.min(...all.map(d => d.cx - d.w / 2)), x1 = Math.max(...all.map(d => d.cx + d.w / 2)), y0 = Math.min(...all.map(d => d.cy - d.h / 2)), y1 = Math.max(...all.map(d => d.cy + d.h / 2));
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, kind: subject.kind, n: all.length };
  }

  /**
   * PTZ SIMULADA (modo teste e suíte): uma "câmera" que gira e dá zoom dentro de uma imagem larga (o vídeo gravado ou um palco
   * de teste). O mundo vai de −worldW/2 a +worldW/2 graus; a câmera vê um recorte de hfov graus. Tem atraso para o comando chegar,
   * motor com inércia e posição informada como a de uma câmera real (unidades VISCA).
   */
  class SimPtz {
    constructor(options = {}) {
      this.o = { worldW: 100, hfovWide: 50, zoomMax: 4, degPerSec: 80, cmdDelay: 0.06, motorTau: 0.12, zoomSeconds: 4, unitsPerDeg: 14.4, ...options };
      this.th = this.o.th || 0; this.ph = this.o.ph || 0; this.z = this.o.z || 0; this.v = { th: 0, ph: 0 }; this.q = []; this.cmd = { pan: 0, tilt: 0, zoom: 0 };
    }
    get worldH() { return this.o.worldW * 9 / 16; }
    hfov() { return this.o.hfovWide / Math.exp(Math.log(Math.max(1, this.o.zoomMax)) * clamp(this.z / PTZ_ZOOM_FULL, 0, 1)); }
    vfov() { return this.hfov() * 9 / 16; }
    command(cmd, t) { this.q.push({ t: t + this.o.cmdDelay, cmd: { pan: cmd.pan || 0, tilt: cmd.tilt || 0, zoom: cmd.zoom || 0 } }); }
    step(dt, t) {
      while (this.q.length && this.q[0].t <= t) this.cmd = this.q.shift().cmd;
      const k = 1 - Math.exp(-dt / this.o.motorTau), o = this.o;
      this.v.th += (this.cmd.pan * o.degPerSec - this.v.th) * k; this.v.ph += (this.cmd.tilt * o.degPerSec * 0.8 - this.v.ph) * k;
      this.th += this.v.th * dt; this.ph += this.v.ph * dt; this.z = clamp(this.z + this.cmd.zoom * PTZ_ZOOM_FULL / o.zoomSeconds * dt, 0, PTZ_ZOOM_FULL);
      const mx = Math.max(0, (o.worldW - this.hfov()) / 2), my = Math.max(0, (this.worldH - this.vfov()) / 2); // batente mecânico: a vista não sai do mundo
      if (Math.abs(this.th) > mx) { this.th = clamp(this.th, -mx, mx); this.v.th = 0; } if (Math.abs(this.ph) > my) { this.ph = clamp(this.ph, -my, my); this.v.ph = 0; }
    }
    // Recorte no mundo, em fração da imagem larga (para desenhar o vídeo recortado).
    rect() { const w = this.hfov() / this.o.worldW, h = this.vfov() / this.worldH; return { x: 0.5 + this.th / this.o.worldW - w / 2, y: 0.5 - this.ph / this.worldH - h / 2, w, h }; }
    // Ponto da imagem larga (u, v de 0 a 1) visto pela câmera agora (0 a 1 dentro do recorte; fora disso, fora do quadro).
    project(u, v) { const r = this.rect(); return { x: (u - r.x) / r.w, y: (v - r.y) / r.h }; }
    position() { return { pan: Math.round(this.th * this.o.unitsPerDeg), tilt: Math.round(this.ph * this.o.unitsPerDeg), zoom: Math.round(this.z) }; }
  }

  // Métricas do modo teste: quantas vezes perdeu a pessoa, quanto balançou (trocas de sentido do giro por minuto) e o atraso médio.
  class PtzMetrics {
    constructor() { this.reset(); }
    reset() { this.losses = 0; this.reversals = 0; this.t0 = null; this.t = 0; this.lastState = null; this.lastSign = 0; this.latSum = 0; this.latN = 0; this.inFrame = 0; this.samples = 0; }
    add(t, out, latency, subjectView) {
      if (this.t0 === null) this.t0 = t; this.t = t;
      if (this.lastState === 'track' && out.state === 'lost') this.losses++; this.lastState = out.state;
      const s = Math.abs(out.pan) > 0.04 ? Math.sign(out.pan) : 0; if (s && this.lastSign && s !== this.lastSign) this.reversals++; if (s) this.lastSign = s;
      if (Number.isFinite(latency)) { this.latSum += latency; this.latN++; }
      if (subjectView) { this.samples++; if (subjectView.x > 0.05 && subjectView.x < 0.95 && subjectView.y > 0 && subjectView.y < 1) this.inFrame++; }
    }
    summary() { const min = Math.max(1 / 60, (this.t - (this.t0 ?? this.t)) / 60); return { losses: this.losses, swayPerMin: Math.round(this.reversals / min * 10) / 10, latency: this.latN ? Math.round(this.latSum / this.latN * 100) / 100 : null, inFrame: this.samples ? Math.round(this.inFrame / this.samples * 1000) / 10 : null }; }
  }

  return { Tracker, Kalman1D, MotionDetector, pickSubject, spring, springFF, room, travel, viewToWorld, worldToView, inAreas, estimateLatency, FRAMES, AIM, SPEEDS, COMFORT, LATENCY, clamp, PtzTracker, SimPtz, PtzMetrics, groupOf, PTZ_FRAMES, PTZ_AIM, PTZ_SPEEDS, PTZ_ZOOM_FULL };
});
