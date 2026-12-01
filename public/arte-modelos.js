'use strict';
/*
 * ARTE — modelos prontos de tela de intervalo: "Iniciaremos em breve" e "Voltamos em breve".
 *
 * Na janela do botão ARTE (dois cliques), a seção "Modelos prontos" desenha a arte na hora, no tamanho do programa
 * (1920×1080, ou 1080×1920 na produção vertical 9:16), com três estilos e textos editáveis (título, linha de apoio e nome do
 * programa). Um clique num estilo cria a arte e a deixa escolhida; ela entra na biblioteca como qualquer arte carregada
 * (fica guardada neste computador e vai ao AR com o mesmo fade de 2 s).
 */
(() => {
  const A = window.andromedaArte; if (!A || typeof A.panel !== 'function') return;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const STORE = 'andromeda.arte.modelos.v1';
  const read = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null') || {}; } catch { return {}; } };
  const write = v => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

  const THEMES = {
    start: { name: 'Iniciaremos em breve', title: 'Iniciaremos em breve', sub: 'A transmissão começa em instantes', accent: '#19b6ff', accent2: '#8b5cff' },
    back: { name: 'Voltamos em breve', title: 'Voltamos em breve', sub: 'Estamos em intervalo. Fique com a gente!', accent: '#ffb020', accent2: '#ff4a5e' },
  };
  const STYLES = [
    { id: 'estudio', name: 'Estúdio' },
    { id: 'claro', name: 'Claro' },
    { id: 'faixa', name: 'Faixa' },
  ];

  /* ---------- desenho ---------- */
  // Quebra o texto em até `lines` linhas cabendo em `maxW`, diminuindo a fonte se preciso.
  function fitText(ctx, text, maxW, size, weight, lines = 2, family = 'system-ui, "Segoe UI", Roboto, Arial, sans-serif') {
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
  function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function track(ctx, px) { try { ctx.letterSpacing = px + 'px'; } catch { /* navegador sem espaçamento */ } }

  function draw(ctx, W, H, styleId, t) {
    const u = Math.min(W, H) / 1080, tall = H > W, theme = THEMES[t.theme] || THEMES.start;
    const title = t.title || theme.title, sub = t.sub ?? theme.sub, show = String(t.show || '').trim();
    ctx.save(); ctx.textBaseline = 'alphabetic'; track(ctx, 0);
    if (styleId === 'claro') {
      ctx.fillStyle = '#f4f2ed'; ctx.fillRect(0, 0, W, H);
      // Formas geométricas suaves na cor do tema.
      ctx.globalAlpha = 0.16; ctx.fillStyle = theme.accent; ctx.beginPath(); ctx.arc(W * (tall ? 0.95 : 0.88), H * 0.18, 380 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = theme.accent2; ctx.beginPath(); ctx.arc(W * (tall ? 0.1 : 0.78), H * (tall ? 0.9 : 0.95), 260 * u, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      const x = tall ? 90 * u : 150 * u, maxW = W - x * 2 - (tall ? 0 : 240 * u);
      ctx.fillStyle = theme.accent; ctx.fillRect(x, H * (tall ? 0.36 : 0.3), 14 * u, 120 * u);
      const T = fitText(ctx, title, maxW, (tall ? 120 : 132) * u, 800);
      let y = H * (tall ? 0.36 : 0.3) + T.size * 0.82;
      ctx.fillStyle = '#121418'; for (const l of T.lines) { ctx.fillText(l, x + 44 * u, y); y += T.size * 1.05; }
      if (sub) { const S = fitText(ctx, sub, maxW, 46 * u, 500, 2); ctx.fillStyle = '#4b5160'; y += 18 * u; for (const l of S.lines) { ctx.fillText(l, x + 44 * u, y); y += S.size * 1.3; } }
      if (show) { track(ctx, 6 * u); ctx.font = '700 ' + 30 * u + 'px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#121418'; ctx.fillText(show.toUpperCase(), x + 44 * u, H - (tall ? 160 : 110) * u); track(ctx, 0); }
    } else if (styleId === 'faixa') {
      ctx.fillStyle = '#0c0e13'; ctx.fillRect(0, 0, W, H);
      // Faixa diagonal com o título, como uma vinheta de esporte.
      const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, theme.accent); g.addColorStop(1, theme.accent2);
      const band = (tall ? 300 : 260) * u, cy = H * (tall ? 0.46 : 0.5);
      ctx.save(); ctx.translate(W / 2, cy); ctx.rotate(-0.07); ctx.fillStyle = g; ctx.fillRect(-W, -band / 2, W * 2, band);
      ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let i = -W; i < W; i += 46 * u) ctx.fillRect(i, -band / 2, 14 * u, band);
      const T = fitText(ctx, title.toUpperCase(), W * (tall ? 0.86 : 0.8), (tall ? 110 : 128) * u, 900, 2);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18 * u;
      let y = -((T.lines.length - 1) * T.size * 1.02) / 2 + T.size * 0.36; for (const l of T.lines) { ctx.fillText(l, 0, y); y += T.size * 1.02; }
      ctx.restore();
      ctx.textAlign = 'center';
      if (sub) { const S = fitText(ctx, sub, W * 0.8, 44 * u, 600, 2); ctx.fillStyle = '#e8ecf5'; let y = cy + band / 2 + (tall ? 120 : 110) * u; for (const l of S.lines) { ctx.fillText(l, W / 2, y); y += S.size * 1.3; } }
      if (show) { track(ctx, 8 * u); ctx.font = '800 ' + 30 * u + 'px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillStyle = theme.accent; ctx.fillText(show.toUpperCase(), W / 2, cy - band / 2 - (tall ? 120 : 90) * u); track(ctx, 0); }
    } else {
      // Estúdio: céu escuro com estrelas e órbitas na cor do tema.
      const bg = ctx.createRadialGradient(W * 0.3, H * 0.2, 0, W * 0.3, H * 0.2, Math.max(W, H)); bg.addColorStop(0, '#1d1256'); bg.addColorStop(0.55, '#0a0b1f'); bg.addColorStop(1, '#04050c');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const r = rand(1080); for (let i = 0; i < 220; i++) { ctx.globalAlpha = 0.2 + r() * 0.7; ctx.fillStyle = '#fff'; const s = (r() < 0.9 ? 1.4 : 2.6) * u; ctx.fillRect(r() * W, r() * H, s, s); }
      ctx.globalAlpha = 1;
      const og = ctx.createLinearGradient(W * 0.5, 0, W, H); og.addColorStop(0, theme.accent); og.addColorStop(1, theme.accent2);
      const cx = tall ? W * 0.5 : W * 0.86, cyo = tall ? H * 0.8 : H * 0.55;
      ctx.strokeStyle = og; for (const [rr, lw, a] of [[520, 3, 0.9], [400, 1.6, 0.55], [640, 1.2, 0.35]]) { ctx.globalAlpha = a; ctx.lineWidth = lw * u; ctx.beginPath(); ctx.ellipse(cx, cyo, rr * u, rr * 0.38 * u, -0.35, 0, Math.PI * 2); ctx.stroke(); }
      ctx.globalAlpha = 1; ctx.fillStyle = og; ctx.beginPath(); ctx.arc(cx, cyo, 110 * u, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx + 34 * u, cyo + 26 * u, 100 * u, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      const x = tall ? 90 * u : 150 * u, maxW = tall ? W - 180 * u : W * 0.6;
      let y = tall ? H * 0.22 : H * 0.34;
      if (show) { track(ctx, 8 * u); ctx.font = '700 ' + 30 * u + 'px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillStyle = theme.accent; ctx.fillText(show.toUpperCase(), x, y); track(ctx, 0); y += 40 * u; }
      const T = fitText(ctx, title, maxW, (tall ? 118 : 128) * u, 800); y += T.size * 0.86;
      ctx.fillStyle = '#ffffff'; for (const l of T.lines) { ctx.fillText(l, x, y); y += T.size * 1.04; }
      if (sub) { const S = fitText(ctx, sub, maxW, 46 * u, 500, 2); ctx.fillStyle = '#c8cffb'; y += 14 * u; for (const l of S.lines) { ctx.fillText(l, x, y); y += S.size * 1.3; } }
      // Três pontos de "aguarde" na cor do tema.
      for (let i = 0; i < 3; i++) { ctx.globalAlpha = 1 - i * 0.28; ctx.fillStyle = theme.accent; ctx.beginPath(); ctx.arc(x + 12 * u + i * 34 * u, y + 40 * u, 9 * u, 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /* ---------- seção "Modelos prontos" na janela da ARTE ---------- */
  const saved = read();
  const st = { theme: saved.theme === 'back' ? 'back' : 'start', texts: { start: { ...(saved.texts?.start || {}) }, back: { ...(saved.texts?.back || {}) } }, show: saved.show || '' };
  const box = make('details', 'arte-models'); box.open = true;
  const sum = make('summary', '', 'Modelos prontos'), tabs = make('div', 'arte-models-tabs'); tabs.setAttribute('role', 'radiogroup'); tabs.setAttribute('aria-label', 'Tema da arte');
  const titleIn = make('input'), subIn = make('input'), showIn = make('input'), grid = make('div', 'arte-models-grid'), hint = make('p', 'arte-note');
  titleIn.maxLength = 60; subIn.maxLength = 90; showIn.maxLength = 40; showIn.placeholder = 'Ex.: Jornal da Manhã'; showIn.value = st.show;
  const field = (label, input) => { const l = make('label', 'arte-models-field', label); l.append(input); return l; };
  box.append(sum, tabs, field('Título', titleIn), field('Linha de apoio', subIn), field('Nome do programa (opcional)', showIn), grid, hint);
  const tabBtns = Object.entries(THEMES).map(([id, th]) => { const b = make('button', '', th.name); b.type = 'button'; b.setAttribute('role', 'radio'); b.onclick = () => { st.theme = id; paintFields(); paintThumbs(); remember(); }; tabs.append(b); return [id, b]; });
  const current = () => ({ theme: st.theme, title: st.texts[st.theme].title ?? THEMES[st.theme].title, sub: st.texts[st.theme].sub ?? THEMES[st.theme].sub, show: st.show });
  const remember = () => write({ theme: st.theme, texts: st.texts, show: st.show });
  function paintFields() {
    for (const [id, b] of tabBtns) b.setAttribute('aria-checked', String(id === st.theme));
    const c = current(); titleIn.value = c.title; subIn.value = c.sub; titleIn.placeholder = THEMES[st.theme].title; subIn.placeholder = THEMES[st.theme].sub;
  }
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
