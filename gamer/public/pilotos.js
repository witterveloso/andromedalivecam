// Os oito pilotos (modelados no Blender: gamer/arte/cena.py). pilotos.webp traz os oito lado a lado; piloto-N.webp, os nove giros de cada um.
export const PILOTOS = [['Nova', '#5cc2ff'], ['Quasar', '#b06bff'], ['Titã', '#ffab3d'], ['Vega', '#ff6fb1'], ['Órion', '#35e0ff'], ['Cometa', '#ff5a5f'], ['Pulsar', '#4dff8e'], ['Eclipse', '#ffd27a']].map(([nome, luz], i) => ({ i, nome, luz }));
export const luzDe = i => PILOTOS[i]?.luz || '#a9b0d2';
export function rosto(i, classe = '') { const e = document.createElement('i'); e.className = 'piloto ' + classe; e.style.setProperty('--n', i || 0); e.setAttribute('aria-hidden', 'true'); return e; }

const GIROS = 9;
/** Piloto grande da entrada: olha para onde o ponteiro está. */
export function criarVitrine(palco) {
  const alvo = palco.querySelector('.heroi'), parado = matchMedia('(prefers-reduced-motion: reduce)'); let atual = -1, giro = 4, meta = 4, pedido = 0;
  const pinta = () => { alvo.style.setProperty('--g', Math.round(giro)); };
  const anda = () => { const d = meta - giro; giro = Math.abs(d) < .05 ? meta : giro + d * .16; pinta(); pedido = giro === meta ? 0 : requestAnimationFrame(anda); };
  addEventListener('pointermove', e => { if (parado.matches || !palco.offsetParent) return; const r = palco.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (innerWidth * .5); meta = Math.max(0, Math.min(GIROS - 1, 4 + x * 4)); pedido ||= requestAnimationFrame(anda); }, { passive: true });
  return i => {
    if (i === atual) return; atual = i; palco.style.setProperty('--luz', luzDe(i)); alvo.style.setProperty('--n', i); alvo.classList.remove('pronto', 'troca'); void alvo.offsetWidth; alvo.classList.add('troca');
    const img = new Image(); img.onload = () => { if (atual !== i) return; alvo.style.setProperty('--tira', `url(/g/piloto-${i}.webp)`); alvo.classList.add('pronto'); }; img.src = `/g/piloto-${i}.webp`;
  };
}
