'use strict';
// 0.57: canais do Mixer com teclas de mesa de áudio (pedido do dono, aprovado a partir da prévia).
// - No lugar do seletor OFF/AFV/ON, teclas iluminadas: ON (verde, sempre no ar), AFV (âmbar, segue a imagem; borda vermelha
//   quando a câmera está no AR) e MUTE (vermelho; é o antigo OFF). As funções são exatamente as de antes: a tecla só escolhe a
//   opção do seletor original, que continua na página (escondido) e segue mandando no áudio.
// - Fader com capa metálica de mesa e escala em dB que bate com o volume do canal (80% = −1,9 dB, 100% = 0 dB).
(() => {
  const KEYS = { on: ['ON', 'Sempre no ar'], afv: ['AFV', 'Segue a imagem no AR'], off: ['MUTE', 'Sem áudio (OFF)'] };
  const ORDER = ['on', 'afv', 'off'];
  const TICKS = [0, -3, -6, -10, -20, -Infinity];
  const camStrips = () => [...document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')];
  const onAir = () => { try { return Number.isInteger(state.pgm) ? state.pgm : -1; } catch { return -1; } };

  function keys(strip) {
    const sel = strip.querySelector(':scope > select'); if (!sel || strip.dataset.keys) return;
    strip.dataset.keys = '1'; sel.classList.add('strip-mode-hidden'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    const box = document.createElement('div'); box.className = 'strip-keys'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Modo do canal');
    for (const v of ORDER) {
      if (![...sel.options].some(o => o.value === v)) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'mix-key mix-key-' + v; b.dataset.v = v; b.textContent = KEYS[v][0]; b.title = KEYS[v][1];
      b.addEventListener('click', e => {
        e.stopPropagation(); if (sel.value === v) return;
        sel.value = v;
        const i = camStrips().indexOf(strip); if (i >= 0) window.andromedaAudioCanais?.touched?.add(i);
        sel.dispatchEvent(new Event('change', { bubbles: true })); paint(strip);
      });
      box.append(b);
    }
    // no fim do canal: outros scripts procuram "o primeiro botão" do canal (Reiniciar vídeo); a posição na tela vem do CSS.
    strip.append(box); paint(strip);
  }
  function paint(strip) {
    const sel = strip.querySelector(':scope > select'), box = strip.querySelector(':scope > .strip-keys'); if (!sel || !box) return;
    const i = camStrips().indexOf(strip), air = i >= 0 && onAir() === i;
    for (const b of box.children) { const on = b.dataset.v === sel.value; if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-live', b.dataset.v === 'afv' && on && air); }
  }
  function ticks(strip) {
    const ch = strip.querySelector(':scope > .strip-channel'), fader = ch?.querySelector('.strip-fader'); if (!ch || !fader || ch.querySelector('.fader-ticks')) return;
    const t = document.createElement('div'); t.className = 'fader-ticks'; t.setAttribute('aria-hidden', 'true');
    t.innerHTML = TICKS.map(d => `<span style="--f:${d > -Infinity ? Math.pow(10, d / 20).toFixed(3) : 0}">${d === 0 ? '0' : d > -Infinity ? String(d).replace('-', '−') : '−∞'}</span>`).join('');
    fader.after(t); strip.classList.add('console-strip');
  }
  // Legenda do Mixer: o antigo OFF agora é a tecla MUTE.
  function legend() { const chip = document.querySelector('.mixer-legend .mx-chip[data-mode="off"]'); if (chip && chip.textContent !== 'MUTE') { chip.textContent = 'MUTE'; const s = chip.nextElementSibling; if (s) s.textContent = 'sem áudio (OFF)'; } }
  // Na barra de baixo a explicação fixa do microfone fica escondida (para o Mixer caber): passa para o título do campo.
  function micTitle() { const box = document.querySelector('.operation-audio .real-audio'), note = box?.querySelector(':scope > small'), lab = box?.querySelector('label'); if (note && lab && !lab.title) lab.title = note.textContent.trim(); }
  const all = () => { legend(); micTitle(); document.querySelectorAll('.source-mixer > .source-strip').forEach(s => { keys(s); ticks(s); paint(s); }); };
  all();
  const mixer = document.querySelector('.source-mixer');
  if (mixer) new MutationObserver(all).observe(mixer, { childList: true });
  setInterval(all, 300);
})();
