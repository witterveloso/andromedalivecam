'use strict';
// 0.45: canal TRILHA no Mixer de áudio. O volume é o mesmo da Trilha (música de fundo): mexer aqui ou no painel da Trilha dá no mesmo,
// e o fade in/out continua respeitando esse volume. Medidor mostra o que a Trilha manda para o master.
(() => {
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  function mount() {
    const trilha = window.andromedaTrilha, mixer = document.querySelector('.source-mixer'), source = document.getElementById('trVolume');
    if (!trilha || !mixer || !source || document.querySelector('.trilha-strip')) return !!document.querySelector('.trilha-strip');
    const strip = make('div', 'source-strip aux-strip trilha-strip'); strip.dataset.trilha = '1';
    strip.innerHTML = '<strong title="Trilha · música de fundo">TRILHA</strong><meter min="0" max="1" value="0" aria-label="Nível da trilha"></meter><output class="trilha-vol-out" aria-live="off"></output><input type="range" min="0" max="100" aria-label="Volume da trilha"><em class="strip-state"></em><small>Trilha parada</small>';
    const meter = strip.querySelector('meter'), vol = strip.querySelector('input'), out = strip.querySelector('output'), stateEl = strip.querySelector('.strip-state'), note = strip.querySelector('small');
    try { window.installVu?.(meter); } catch { /* medidor simples */ }
    const usb = mixer.querySelector('.usb-strip');
    if (usb) usb.after(strip); else mixer.prepend(strip);
    const sync = () => { vol.value = source.value; out.textContent = source.value + '%'; };
    // O controle do mixer move o volume da Trilha (mesmo caminho do painel: aplica na hora e salva).
    vol.oninput = () => { source.value = vol.value; source.dispatchEvent(new Event('input', { bubbles: true })); out.textContent = vol.value + '%'; };
    vol.onchange = () => source.dispatchEvent(new Event('change', { bubbles: true }));
    source.addEventListener('input', sync);
    sync();
    setInterval(() => {
      const info = trilha.info();
      try { window.paintVu?.(meter, trilha.analyser?.()); } catch { /* sem medidor */ }
      if (!window.paintVu) meter.value = info.level || 0;
      const state = info.on ? 'NO AR' : info.out ? 'SAINDO' : 'FORA', text = info.on || info.out ? (info.name || 'Trilha') : 'Trilha parada';
      if (stateEl.textContent !== state) stateEl.textContent = state;
      if (note.textContent !== text) note.textContent = text;
      strip.dataset.mode = info.on || info.out ? 'on' : 'off';
      if (document.activeElement !== vol && vol.value !== source.value) sync();
    }, 120);
    return true;
  }
  if (!mount()) { let tries = 0; const t = setInterval(() => { if (mount() || ++tries > 50) clearInterval(t); }, 200); }
})();
