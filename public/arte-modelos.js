'use strict';
/*
 * ARTE — modelos prontos de telas de aviso (genéricas e editáveis): "Iniciaremos em breve", "Voltamos em breve", "Já voltamos" (instabilidade) e "Obrigado por assistir".
 *
 * Na janela do botão ARTE (botão direito), a seção "Modelos prontos" desenha a arte na hora, no tamanho do programa
 * (1920×1080, ou 1080×1920 na produção vertical 9:16), com quatro estilos modernos (Aurora, Vidro, Minimal e Neon) e textos editáveis (título, linha de apoio e etiqueta
 * opcional). Um clique num estilo cria a arte e a deixa escolhida; ela entra na biblioteca como qualquer arte carregada
 * (fica guardada neste computador e vai ao AR com o mesmo fade de 2 s).
 */
(() => {
  const A = window.andromedaArte; if (!A || typeof A.panel !== 'function') return;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const STORE = 'andromeda.arte.modelos.v1';
  const read = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null') || {}; } catch { return {}; } };
  const write = v => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

  // Avisos genéricos (editáveis): título, linha de apoio e uma etiqueta opcional.
  const THEMES = {
    start: { name: 'Iniciaremos em breve', title: 'Iniciaremos em breve', sub: 'A transmissão começa em instantes', accent: '#22d3ee', accent2: '#8b5cf6' },
    back: { name: 'Voltamos em breve', title: 'Voltamos em breve', sub: 'Estamos em intervalo. Fique com a gente!', accent: '#fbbf24', accent2: '#f43f5e' },
    tech: { name: 'Instabilidade', title: 'Já voltamos', sub: 'Estamos resolvendo uma instabilidade. Obrigado pela paciência.', accent: '#fb7185', accent2: '#f97316' },
    thanks: { name: 'Encerramento', title: 'Obrigado por assistir', sub: 'Até a próxima transmissão!', accent: '#34d399', accent2: '#06b6d4' },
  };
  const STYLES = [
    { id: 'aurora', name: 'Aurora' },
    { id: 'vidro', name: 'Vidro' },
    { id: 'minimal', name: 'Minimal' },
    { id: 'neon', name: 'Neon' },
  ];
  const FONT = 'Inter, "Segoe UI", system-ui, Roboto, Arial, sans-serif';

  /* ---------- desenho ---------- */
  // Quebra o texto em até `lines` linhas cabendo em `maxW`, diminuindo a fonte se preciso.
  function fitText(ctx, text, maxW, size, weight, lines = 2, family = FONT) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    for (let s = size; s >= size * 0.4; s -= Math.max(1, size * 0.04)) {
      ctx.font = weight + ' ' + s + 'px ' + family;
      const out = []; let cur = '';
      for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; } }
      if (cur) out.push(cur);
      if (out.length <= lines && out.every(l => ctx.measureText(l).width <= maxW)) return { size: s, lines: out };
    }
    ctx.font = weight + ' ' + size * 0.4 + 'px ' + family; return { size: size * 0.4, lines: [words.join(' ')] };
  }
  function track(ctx, px) { try { ctx.letterSpacing = px + 'px'; } catch { /* navegador sem espaçamento */ } }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); } }
  function orb(ctx, x, y, r, color, alpha) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }
  // Bloco de texto: etiqueta (opcional) · título · linha de apoio. Devolve o y final.
  function textBlock(ctx, o) {
    let { x, y, maxW, u, tall, align = 'left', title, sub, label, color = '#fff', subColor = 'rgba(255,255,255,.72)', tag = '#fff', glow = null, size = 128 } = o;
    ctx.textAlign = align;
    if (label) { track(ctx, 7 * u); ctx.font = '700 ' + 28 * u + 'px ' + FONT; ctx.fillStyle = tag; ctx.fillText(String(label).toUpperCase(), x, y); track(ctx, 0); y += 34 * u; }
    const T = fitText(ctx, title, maxW, size * u * (tall ? 0.92 : 1), 800); y += T.size * 0.9;
    ctx.fillStyle = color; if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 34 * u; }
    for (const l of T.lines) { ctx.fillText(l, x, y); y += T.size * 1.04; }
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    if (sub) { const S = fitText(ctx, sub, maxW, 44 * u, 500, 2); ctx.fillStyle = subColor; y += 10 * u; for (const l of S.lines) { ctx.fillText(l, x, y); y += S.size * 1.32; } }
    return y;
  }

  function draw(ctx, W, H, styleId, t) {
    const u = Math.min(W, H) / 1080, tall = H > W, theme = THEMES[t.theme] || THEMES.start;
    const title = t.title || theme.title, sub = t.sub ?? theme.sub, label = String(t.show || '').trim();
    const mx = (tall ? 90 : 150) * u;
    ctx.save(); ctx.textBaseline = 'alphabetic'; track(ctx, 0); ctx.shadowBlur = 0;
    if (styleId === 'vidro') {
      // Vidro fosco: fundo em degradê vivo e um cartão translúcido com cantos arredondados.
      const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, theme.accent2); g.addColorStop(1, theme.accent); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      orb(ctx, W * 0.12, H * 0.1, Math.max(W, H) * 0.55, '#ffffff', 0.32); orb(ctx, W * 0.92, H * 0.95, Math.max(W, H) * 0.6, '#000000', 0.35);
      const cw = tall ? W - 120 * u : Math.min(W - 240 * u, 1380 * u), ch = tall ? 760 * u : 560 * u, cx = (W - cw) / 2, cy = (H - ch) / 2;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 80 * u; ctx.shadowOffsetY = 30 * u; rr(ctx, cx, cy, cw, ch, 64 * u); ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fill(); ctx.restore();
      const hl = ctx.createLinearGradient(0, cy, 0, cy + ch); hl.addColorStop(0, 'rgba(255,255,255,.34)'); hl.addColorStop(0.5, 'rgba(255,255,255,.04)'); hl.addColorStop(1, 'rgba(255,255,255,.12)');
      rr(ctx, cx, cy, cw, ch, 64 * u); ctx.fillStyle = hl; ctx.fill(); ctx.lineWidth = 2.5 * u; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke();
      const pad = 90 * u; textBlock(ctx, { x: cx + pad, y: cy + pad + (label ? 0 : 18 * u), maxW: cw - pad * 2, u, tall, title, sub, label, subColor: 'rgba(255,255,255,.9)', size: 120 });
      // Três pontos de "aguarde".
      for (let i = 0; i < 3; i++) { ctx.globalAlpha = 1 - i * 0.3; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + pad + 10 * u + i * 34 * u, cy + ch - pad * 0.7, 9 * u, 0, Math.PI * 2); ctx.fill(); } ctx.globalAlpha = 1;
    } else if (styleId === 'minimal') {
      // Minimal: fundo quase preto, tipografia grande, um anel de cor e marcas de canto.
      ctx.fillStyle = '#0a0b0f'; ctx.fillRect(0, 0, W, H);
      const ring = (tall ? 520 : 560) * u, rx = tall ? W * 0.8 : W * 0.9, ry = tall ? H * 0.88 : H * 0.52;
      const og = ctx.createLinearGradient(rx - ring, ry - ring, rx + ring, ry + ring); og.addColorStop(0, theme.accent); og.addColorStop(1, theme.accent2);
      ctx.strokeStyle = og; ctx.lineWidth = 3 * u; for (const [k, a] of [[1, 0.9], [0.78, 0.45], [0.56, 0.22]]) { ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(rx, ry, ring * k, 0, Math.PI * 2); ctx.stroke(); }
      ctx.globalAlpha = 0.9; ctx.lineWidth = 16 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(rx, ry, ring, -1.9, -0.7); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2 * u; const m = 54 * u, L = 40 * u;
      for (const [x0, y0, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x0 + dx * L, y0); ctx.lineTo(x0, y0); ctx.lineTo(x0, y0 + dy * L); ctx.stroke(); }
      const y0 = tall ? H * 0.2 : H * 0.3;
      ctx.fillStyle = og; ctx.fillRect(mx, y0 - 44 * u, 120 * u, 10 * u);
      const yEnd = textBlock(ctx, { x: mx, y: y0 + (label ? 0 : -10 * u), maxW: tall ? W - mx * 2 : W * 0.5, u, tall, title, sub, label, tag: theme.accent, size: 136 });
      ctx.fillStyle = 'rgba(255,255,255,.14)'; rr(ctx, mx, yEnd + 36 * u, 420 * u, 8 * u, 4 * u); ctx.fill();
      const pg = ctx.createLinearGradient(mx, 0, mx + 420 * u, 0); pg.addColorStop(0, theme.accent); pg.addColorStop(1, theme.accent2); ctx.fillStyle = pg; rr(ctx, mx, yEnd + 36 * u, 160 * u, 8 * u, 4 * u); ctx.fill();
    } else if (styleId === 'neon') {
      // Neon: fundo escuro, texto com brilho e linhas de luz.
      ctx.fillStyle = '#06030d'; ctx.fillRect(0, 0, W, H);
      orb(ctx, W * 0.5, H * 0.5, Math.max(W, H) * 0.6, theme.accent2, 0.22); orb(ctx, W * 0.5, H * (tall ? 0.28 : 0.1), Math.max(W, H) * 0.5, theme.accent, 0.16);
      const lg = ctx.createLinearGradient(0, 0, W, 0); lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(0.25, theme.accent); lg.addColorStop(0.75, theme.accent2); lg.addColorStop(1, 'rgba(0,0,0,0)');
      for (const yy of [H * (tall ? 0.16 : 0.2), H * (tall ? 0.84 : 0.8)]) { ctx.save(); ctx.shadowColor = theme.accent; ctx.shadowBlur = 26 * u; ctx.fillStyle = lg; ctx.fillRect(0, yy - 2 * u, W, 4 * u); ctx.restore(); }
      const cxm = W / 2, bw = tall ? W - 160 * u : Math.min(W - 300 * u, 1320 * u), bh = tall ? 640 * u : 520 * u, bx = cxm - bw / 2, by = H / 2 - bh / 2;
      ctx.save(); ctx.shadowColor = theme.accent; ctx.shadowBlur = 36 * u; ctx.lineWidth = 5 * u; const bg2 = ctx.createLinearGradient(bx, by, bx + bw, by + bh); bg2.addColorStop(0, theme.accent); bg2.addColorStop(1, theme.accent2); ctx.strokeStyle = bg2; rr(ctx, bx, by, bw, bh, 48 * u); ctx.stroke(); ctx.restore();
      textBlock(ctx, { x: cxm, y: by + (label ? 76 : 96) * u, maxW: bw - 120 * u, u, tall, align: 'center', title, sub, label, tag: theme.accent, glow: theme.accent, subColor: 'rgba(255,255,255,.78)', size: 118 });
    } else {
      // Aurora (padrão): fundo escuro com luzes difusas na cor do tema, pontos finos e barra de carregamento.
      ctx.fillStyle = '#05060f'; ctx.fillRect(0, 0, W, H);
      const R = Math.max(W, H);
      orb(ctx, W * 0.16, H * 0.12, R * 0.62, theme.accent2, 0.7); orb(ctx, W * 0.86, H * 0.86, R * 0.66, theme.accent, 0.55); orb(ctx, W * 0.74, H * 0.2, R * 0.34, theme.accent2, 0.3);
      ctx.fillStyle = 'rgba(255,255,255,.07)'; for (let gx = 40 * u; gx < W; gx += 54 * u) for (let gy = 40 * u; gy < H; gy += 54 * u) ctx.fillRect(gx, gy, 2.2 * u, 2.2 * u);
      const vg = ctx.createRadialGradient(W / 2, H / 2, R * 0.25, W / 2, H / 2, R * 0.85); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      const y0 = tall ? H * 0.3 : H * 0.34;
      const yEnd = textBlock(ctx, { x: mx, y: y0, maxW: tall ? W - mx * 2 : W * 0.66, u, tall, title, sub, label, tag: theme.accent, glow: theme.accent2, size: 132 });
      ctx.fillStyle = 'rgba(255,255,255,.14)'; rr(ctx, mx, yEnd + 44 * u, 460 * u, 8 * u, 4 * u); ctx.fill();
      const pg = ctx.createLinearGradient(mx, 0, mx + 460 * u, 0); pg.addColorStop(0, theme.accent); pg.addColorStop(1, theme.accent2); ctx.save(); ctx.shadowColor = theme.accent; ctx.shadowBlur = 16 * u; ctx.fillStyle = pg; rr(ctx, mx, yEnd + 44 * u, 190 * u, 8 * u, 4 * u); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- seção "Modelos prontos" na janela da ARTE ---------- */
  const saved = read();
  const st = { theme: THEMES[saved.theme] ? saved.theme : 'start', texts: Object.fromEntries(Object.keys(THEMES).map(k => [k, { ...(saved.texts?.[k] || {}) }])), show: saved.show || '' };
  const box = make('details', 'arte-models'); box.open = true;
  const sum = make('summary', '', 'Modelos prontos'), tabs = make('div', 'arte-models-tabs'); tabs.setAttribute('role', 'radiogroup'); tabs.setAttribute('aria-label', 'Tema da arte');
  const titleIn = make('input'), subIn = make('input'), showIn = make('input'), grid = make('div', 'arte-models-grid'), hint = make('p', 'arte-note');
  titleIn.maxLength = 60; subIn.maxLength = 90; showIn.maxLength = 40; showIn.placeholder = 'Ex.: AO VIVO, INTERVALO, SUA MARCA'; showIn.value = st.show;
  const field = (label, input) => { const l = make('label', 'arte-models-field', label); l.append(input); return l; };
  box.append(sum, tabs, field('Título', titleIn), field('Linha de apoio', subIn), field('Etiqueta (opcional)', showIn), grid, hint);
  const tabBtns = Object.entries(THEMES).map(([id, th]) => { const b = make('button', '', th.name); b.type = 'button'; b.setAttribute('role', 'radio'); b.onclick = () => { st.theme = id; paintFields(); paintThumbs(); remember(); }; tabs.append(b); return [id, b]; });
  const current = () => ({ theme: st.theme, title: st.texts[st.theme].title ?? THEMES[st.theme].title, sub: st.texts[st.theme].sub ?? THEMES[st.theme].sub, show: st.show });
  const remember = () => write({ theme: st.theme, texts: st.texts, show: st.show });
  function paintFields() {
    for (const [id, b] of tabBtns) b.setAttribute('aria-checked', String(id === st.theme));
    const c = current(); titleIn.value = c.title; subIn.value = c.sub; titleIn.placeholder = THEMES[st.theme].title; subIn.placeholder = THEMES[st.theme].sub;
  }
  document.fonts?.load?.('800 48px Inter').then(() => document.fonts.load('500 48px Inter')).then(() => paintThumbs()).catch(() => {});
  const size = () => window.andromedaFormat?.vertical ? [1080, 1920] : [1920, 1080];
  const thumbs = STYLES.map(s => {
    const b = make('button', 'arte-model'); b.type = 'button'; b.title = 'Criar a arte no estilo ' + s.name;
    const c = make('canvas'); c.setAttribute('aria-hidden', 'true'); b.append(c, make('span', '', s.name));
    b.onclick = () => create(s); grid.append(b); return { s, c };
  });
  let pending = 0;
  function paintThumbs() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      const [W, H] = size(), k = 320 / Math.max(W, H);
      for (const t of thumbs) { t.c.width = Math.round(W * k); t.c.height = Math.round(H * k); const ctx = t.c.getContext('2d'); ctx.setTransform(k, 0, 0, k, 0, 0); draw(ctx, W, H, t.s.id, current()); }
      grid.dataset.tall = String(H > W);
      hint.textContent = 'Um clique num estilo cria a arte em ' + W + '×' + H + (H > W ? ' (produção vertical 9:16)' : '') + ' e deixa ela escolhida. Depois é só colocar no AR.';
    });
  }
  async function create(style) {
    try { await document.fonts?.load?.('800 48px Inter'); await document.fonts?.load?.('500 48px Inter'); } catch { /* sem fontes */ }
    const [W, H] = size(), c = document.createElement('canvas'); c.width = W; c.height = H;
    const t = current(); draw(c.getContext('2d'), W, H, style.id, t);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    if (!blob) return;
    const name = t.title + ' · ' + style.name + (H > W ? ' · 9:16' : '');
    const before = new Set(A.state().arts.map(a => a.id));
    await A.addFiles([new File([blob], name + '.png', { type: 'image/png' })]);
    const fresh = A.state().arts.find(a => !before.has(a.id));
    if (fresh) A.choose(fresh.id);
    try { window.andromedaAudit?.('info', 'arte-modelo', 'Arte-modelo criada: ' + name); } catch { /* informativo */ }
  }
  for (const [input, key] of [[titleIn, 'title'], [subIn, 'sub']]) input.addEventListener('input', () => { st.texts[st.theme][key] = input.value; paintThumbs(); remember(); });
  showIn.addEventListener('input', () => { st.show = showIn.value; paintThumbs(); remember(); });

  // Entra na janela da ARTE na primeira vez que ela abre (e redesenha no formato da produção a cada abertura).
  const basePanel = A.panel;
  A.panel = function () { const p = basePanel(); if (!p.contains(box)) p.append(box); paintFields(); paintThumbs(); return p; };
  window.andromedaArteModelos = { themes: THEMES, styles: STYLES, draw, create: (theme, styleId, texts = {}) => { st.theme = THEMES[theme] ? theme : 'start'; Object.assign(st.texts[st.theme], texts); paintFields(); return create(STYLES.find(s => s.id === styleId) || STYLES[0]); } };
})();
