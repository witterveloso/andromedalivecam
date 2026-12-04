'use strict';
// 0.45.2: áudio das câmeras no Mixer.
// 1) A Andrômeda Cam (e a webcam) chegam com o áudio LIGADO: canal que o operador ainda não mexeu vai para ON quando o som
//    da câmera chega. Antes todo canal começava em OFF e o som do celular (ambiente ou microfone externo) ficava mudo.
// 2) Câmera que reconecta (reabriu o link, trocou de rede, caminho novo) chega num fluxo novo: o Mixer passa a ouvir o novo.
//    Antes continuava preso ao fluxo antigo, já sem som.
// 3) Fader de volume vertical AO LADO do medidor de cada canal (câmeras, TRILHA e USB), com leitura em % e dB.
(() => {
  const M = window.audioMixer;
  if (!M) return;
  const camStrips = () => [...document.querySelectorAll('.source-mixer > .source-strip:not(.aux-strip)')];
  const touched = new Set();
  // O operador escolheu o modo do canal (na faixa do Mixer ou no seletor do monitor): a escolha dele vale.
  document.addEventListener('change', e => {
    const t = e.target; if (!(t instanceof HTMLSelectElement)) return;
    const strip = t.closest('.source-strip'); let i = -1;
    if (strip && !strip.classList.contains('aux-strip')) i = camStrips().indexOf(strip);
    else if (t.classList.contains('cell-audio')) i = [...document.querySelectorAll('.cell-audio')].indexOf(t);
    if (i >= 0 && e.isTrusted) touched.add(i);
  }, true);

  const liveStream = m => { const so = m?.element?.srcObject; return so && so.getAudioTracks?.().some(t => t.readyState === 'live') ? so : null; };
  const base = M.scan;
  M.scan = function () {
    if (this.context) media.forEach((m, i) => {
      const n = this.nodes.get(i), so = m?.element?.srcObject || null;
      if (!n || n.element !== m.element || !(so || n.stream)) return;
      const track = so?.getAudioTracks?.()[0]?.id || '';
      if (n.stream !== so || n.trackId !== track) { try { n.source.disconnect(); n.gain.disconnect(); n.analyser.disconnect(); } catch { /* já solto */ } this.nodes.delete(i); }
    });
    base.call(this);
    if (!this.context) return;
    media.forEach((m, i) => {
      const n = this.nodes.get(i); if (!n || n.tagged) return;
      const so = m?.element?.srcObject || null; n.tagged = true; n.stream = so; n.trackId = so?.getAudioTracks?.()[0]?.id || '';
      if (so && (m.andromeda || m.webcam) && !touched.has(i) && this.settings[i].mode === 'off') {
        this.settings[i].mode = 'on';
        try { log(sources[i] + ': áudio da câmera ligado no Mixer (ON). Mude para AFV ou OFF se preferir.'); } catch { /* sem log */ }
      }
    });
  };
  // Câmera com som chegou e o áudio da mesa ainda não foi ativado: ativa sozinho (o operador já interagiu com a mesa).
  setInterval(() => {
    if (M.context || M._autoTried > Date.now() - 4000) return;
    if (!media.some(m => (m?.andromeda || m?.webcam) && liveStream(m))) return;
    M._autoTried = Date.now(); M.enable?.().catch(() => {});
  }, 1000);

  // Fader ao lado do medidor.
  const pct = v => Math.round(Number(v)) + '%', db = v => { const g = Number(v) / 100; return g > 0 ? (20 * Math.log10(g)).toFixed(1).replace('-', '−') + ' dB' : '−∞ dB'; };
  function fader(strip) {
    if (strip.dataset.fader) return;
    const vu = strip.querySelector(':scope > .vu-widget'), range = strip.querySelector(':scope > input[type="range"]');
    if (!vu || !range) return;
    strip.dataset.fader = '1';
    const box = document.createElement('div'); box.className = 'strip-channel';
    vu.before(box); box.append(vu, range);
    range.classList.add('strip-fader'); range.title = 'Volume do canal (arraste para cima/baixo; duplo clique volta a 80%)';
    let out = strip.querySelector(':scope > output');
    if (!out) { out = document.createElement('output'); out.className = 'strip-vol'; out.setAttribute('aria-live', 'off'); const sel = strip.querySelector(':scope > select'); if (sel) sel.before(out); else strip.append(out); }
    const paint = () => { const t = pct(range.value) + ' · ' + db(range.value); if (out.classList.contains('strip-vol') && out.textContent !== t) out.textContent = t; range.setAttribute('aria-valuetext', t); };
    range.addEventListener('input', paint);
    range.addEventListener('dblclick', () => { range.value = '80'; range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true })); });
    setInterval(paint, 500); paint();
  }
  const all = () => document.querySelectorAll('.source-mixer > .source-strip').forEach(fader);
  all();
  const mixer = document.querySelector('.source-mixer');
  if (mixer) new MutationObserver(all).observe(mixer, { childList: true });
  setTimeout(all, 1500);
  window.andromedaAudioCanais = { touched };
})();
