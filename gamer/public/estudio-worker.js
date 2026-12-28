/*
 * Estúdio: monta a cena da live em 1920×1080. Roda fora da página de propósito: com o jogo em tela cheia a página fica escondida e o
 * navegador para de desenhar nela. Aqui os quadros chegam direto da captura, então a live segue lisa.
 */
const W = 1920, H = 1080, tela = new OffscreenCanvas(W, H), c = tela.getContext('2d', { alpha: false, desynchronized: true });
const fontes = new Map(); let saida = null, cena = { layout: 'jogo' }, fps = 60, timer = null, t0 = 0, n = 0, feitos = 0, pulados = 0;
for (const f of ['exo2-latin', 'exo2-latin-ext']) { const x = new FontFace('Exo 2', `url(/g/${f}.woff2)`, { weight: '400 900', unicodeRange: f.endsWith('ext') ? 'U+0100-02BA' : 'U+0000-00FF' }); self.fonts.add(x); x.load().catch(() => {}); }

let hangar = null, folha = null; const imagem = u => fetch(u).then(r => r.blob()).then(createImageBitmap).catch(() => null);
imagem('/g/hangar.webp').then(i => { hangar = i; }); imagem('/g/pilotos.webp').then(i => { folha = i; });

async function ler(id, readable) {
  const r = readable.getReader(), f = { quadro: null, leitor: r }; fontes.set(id, f);
  try { for (;;) { const { value, done } = await r.read(); if (done) break; if (fontes.get(id) !== f) { value.close(); break; } f.quadro?.close(); f.quadro = value; } } catch { /* fonte encerrada */ }
  f.quadro?.close(); f.quadro = null; if (fontes.get(id) === f) fontes.delete(id);
}
function tira(id) { const f = fontes.get(id); if (!f) return; fontes.delete(id); f.leitor.cancel().catch(() => {}); f.quadro?.close(); f.quadro = null; }

const caixa = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
function poe(q, x, y, w, h, { cobre = false, r = 0 } = {}) {
  const qw = q.displayWidth, qh = q.displayHeight, k = cobre ? Math.max(w / qw, h / qh) : Math.min(w / qw, h / qh), dw = qw * k, dh = qh * k;
  if (!r && !cobre) { c.drawImage(q, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); return; }
  c.save(); caixa(x, y, w, h, r); c.clip(); c.drawImage(q, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); c.restore();
}
function letra(t, x, y, tam, cor = '#e6e8f2', peso = 700, lado = 'left') { c.font = `${peso} ${tam}px "Exo 2", "Segoe UI", sans-serif`; c.textAlign = lado; c.textBaseline = 'middle'; c.fillStyle = cor; c.fillText(t, x, y); }
function nome(t, x, y, fala) { c.font = '700 24px "Exo 2", "Segoe UI", sans-serif'; const w = c.measureText(t).width + 28; c.fillStyle = 'rgba(11,15,42,.86)'; caixa(x, y, w, 40, 10); c.fill(); if (fala) { c.strokeStyle = '#00a3ff'; c.lineWidth = 3; c.stroke(); } letra(t, x + 14, y + 21, 24); }
function grade(itens, x, y, w, h) {
  const col = itens.length < 2 ? 1 : itens.length < 5 ? 2 : 3, lin = Math.ceil(itens.length / col), v = 12, cw = (w - v * (col + 1)) / col, ch = (h - v * (lin + 1)) / lin;
  itens.forEach((i, k) => { const cx = x + v + (k % col) * (cw + v), cy = y + v + Math.floor(k / col) * (ch + v); c.fillStyle = '#131942'; caixa(cx, cy, cw, ch, 14); c.fill(); poe(i.q, cx, cy, cw, ch, { r: 14, cobre: i.cobre }); nome(i.nome, cx + 14, cy + ch - 54, i.fala); });
}
function cenario(escuro) { if (hangar) c.drawImage(hangar, 0, 0, W, H); c.fillStyle = `rgba(7,10,30,${escuro})`; c.fillRect(0, 0, W, H); }
function boneco(p, x, y, t) { // piloto de quem está sem câmera: sobe e acende quando fala
  const a = performance.now() / 1000, s = p.fala ? Math.abs(Math.sin(a * 9)) * t * .035 : 0; if (!folha) return; const l = folha.height;
  c.globalAlpha = p.fala ? 1 : .78; c.drawImage(folha, p.i * l, 0, l, l, x, y - s, t, t); c.globalAlpha = 1;
}
function pausa() {
  cenario(.35); letra(cena.textoPausa || 'Já volto', W / 2, 250, 150, '#fff', 800, 'center'); letra(cena.sala || '', W / 2, 365, 42, '#a9b0d2', 600, 'center');
  const l = (cena.pilotos || []).slice(0, 8), t = Math.min(330, 1720 / Math.max(1, l.length)); l.forEach((p, k) => boneco(p, W / 2 - l.length * t / 2 + k * t, 640, t));
}
function squad(cams) { // câmeras e pilotos juntos, cada um no próprio quadro
  cenario(.62); const l = [...cams.map(i => ({ ...i, cobre: true })), ...(cena.pilotos || [])].slice(0, 8), col = l.length < 2 ? 1 : l.length < 5 ? 2 : l.length < 7 ? 3 : 4, lin = Math.ceil(l.length / col), v = 28, cw = Math.min((W - v * (col + 1)) / col, ((H - v * (lin + 1)) / lin) * 16 / 9), ch = cw * 9 / 16, x0 = (W - col * cw - (col - 1) * v) / 2, y0 = (H - lin * ch - (lin - 1) * v) / 2;
  l.forEach((i, k) => {
    const f = Math.floor(k / col), sobra = f === lin - 1 ? (col - (l.length - f * col)) * (cw + v) / 2 : 0, x = x0 + sobra + (k % col) * (cw + v), y = y0 + Math.floor(k / col) * (ch + v); c.fillStyle = 'rgba(20,26,69,.82)'; caixa(x, y, cw, ch, 18); c.fill();
    if (i.q) poe(i.q, x, y, cw, ch, { r: 18, cobre: true }); else boneco(i, x + (cw - ch * .92) / 2, y + ch * .07, ch * .92);
    if (i.fala) { c.strokeStyle = i.luz || '#00a3ff'; c.lineWidth = 7; caixa(x, y, cw, ch, 18); c.stroke(); } nome(i.nome, x + 16, y + ch - 56, false);
  });
}
function conversa() { // chat no canto esquerdo de baixo, sem cobrir o jogo
  const l = (cena.chat || []).slice(-5); l.forEach((m, i) => {
    const y = H - 70 - (l.length - 1 - i) * 50; c.font = '800 24px "Exo 2", "Segoe UI", sans-serif'; const wn = c.measureText(m.nick).width; c.font = '500 24px "Exo 2", "Segoe UI", sans-serif'; let t = m.texto; while (t.length > 1 && c.measureText(t).width > 560) t = t.slice(0, -2); if (t !== m.texto) t += '…';
    const w = wn + c.measureText(t).width + 42; c.fillStyle = 'rgba(11,15,42,.78)'; caixa(30, y - 21, w, 42, 10); c.fill(); letra(m.nick, 44, y + 1, 24, '#6cc8ff', 800); letra(t, 44 + wn + 12, y + 1, 24, '#e6e8f2', 500);
  });
}
function desenha() {
  const tem = l => (l || []).map(i => ({ ...i, q: fontes.get(i.id)?.quadro })).filter(i => i.q), telas = tem(cena.telas), cams = tem(cena.cams);
  c.fillStyle = '#0b0f2a'; c.fillRect(0, 0, W, H);
  const principal = telas.find(t => t.id === cena.principal) || telas[0];
  if (cena.layout === 'pausa' || (!telas.length && !cams.length && cena.layout !== 'papo')) { pausa(); return; }
  if (cena.layout === 'squad' && telas.length) grade(telas.slice(0, 4), 0, 0, W, H);
  else if (cena.layout === 'papo' || !principal) squad(cams);
  else {
    poe(principal.q, 0, 0, W, H);
    cams.slice(0, 4).forEach((i, k) => { const w = 336, h = 189, x = W - w - 30, y = H - 30 - h - k * (h + 16); poe(i.q, x, y, w, h, { cobre: true, r: 16 }); c.strokeStyle = i.fala ? '#00a3ff' : 'rgba(230,232,242,.35)'; c.lineWidth = i.fala ? 6 : 2; caixa(x, y, w, h, 16); c.stroke(); nome(i.nome, x + 10, y + h - 48, false); });
    (cena.pilotos || []).filter(p => p.fala).slice(0, 4).forEach((p, k) => { boneco(p, 30 + k * 150, 30, 130); nome(p.nome, 30 + k * 150, 160, false); }); // quem fala sem câmera
  }
  if (cena.mostrarChat) conversa();
}
function passo() {
  const t = performance.now();
  if (saida.desiredSize > 0) { desenha(); const q = new VideoFrame(tela, { timestamp: Math.round((t - t0) * 1000) }); saida.write(q).catch(() => {}); feitos++; } else pulados++;
  n++; const alvo = t0 + n * 1000 / fps; if (alvo < t - 200) n = Math.ceil((t - t0) * fps / 1000); timer = setTimeout(passo, Math.max(0, alvo - performance.now()));
}
onmessage = ({ data: m }) => {
  if (m.t === 'inicio') { saida = m.writable.getWriter(); fps = m.fps; t0 = performance.now(); n = 0; passo(); setInterval(() => { postMessage({ fps: feitos, pulados }); feitos = pulados = 0; }, 1000); }
  else if (m.t === 'fonte') { tira(m.id); ler(m.id, m.readable); } else if (m.t === 'tira') tira(m.id); else if (m.t === 'cena') cena = m.cena;
  else if (m.t === 'fim') { clearTimeout(timer); for (const id of [...fontes.keys()]) tira(id); saida?.close().catch(() => {}).finally(() => close()); }
};
