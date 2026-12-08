'use strict';
// 0.45.3: canal de contato entre a mesa (DTV) e cada Andrômeda Cam, direto na Operação.
// No painel INTERCOM (0.48: saiu de cima da imagem da câmera):
//  - SEGURE PARA FALAR com a câmera escolhida em "Falar com" (voz pelo intercom, separado do áudio do programa).
//  - RECADO PARA A CÂMERA: recados escritos com um toque (VOCÊ ESTÁ NO AR, PREPARA, ABRE, FECHA…) ou texto livre, para esta câmera ou todas.
// O celular mostra o recado em destaque, vibra e o operador responde com um toque (OK, PRONTO, AGUARDE, PROBLEMA).
// A resposta volta para a câmera no multiview, para o histórico e para o log.
(() => {
  if (typeof camDesk === 'undefined' || typeof camSend !== 'function') return;
  const QUICK = ['VOCÊ ESTÁ NO AR', 'PREPARA, É A PRÓXIMA', 'ABRE O PLANO', 'FECHA O PLANO', 'SEGURA O PLANO', 'LIBERADO, PODE MEXER'];
  const history = []; // { slot, dir: 'out'|'in', text, at }
  const nameOf = slot => slot === 'all' ? 'Todas as câmeras' : (camDesk.cameras.get(slot)?.name || sources?.[slot] || 'CAM ' + (Number(slot) + 1));
  const cells = () => [...document.querySelectorAll('#mvGrid > .mv-cell')];
  const stop = e => e.stopPropagation();
  const time = at => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  /* ---------- painel de recados (um só, abre sobre a câmera escolhida) ---------- */
  const pop = document.createElement('div');
  pop.className = 'cam-contact-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Contato com o operador da câmera');
  pop.innerHTML = '<header><strong class="cc-title"></strong><button type="button" class="cc-close" aria-label="Fechar">×</button></header>'
    + '<label class="cc-to">Para <select class="cc-target"></select></label>'
    + '<div class="cc-quick"></div>'
    + '<form class="cc-form"><input class="cc-text" maxlength="120" placeholder="Escreva um recado…" aria-label="Recado para o operador"><button type="submit">ENVIAR</button></form>'
    + '<ol class="cc-log" aria-live="polite"></ol>'
    + '<p class="cc-hint">Voz: SEGURE PARA FALAR no painel Intercom. Recado aparece em destaque no celular e o operador responde com um toque.</p>';
  document.body.append(pop);
  for (const t of QUICK) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => send(t); pop.querySelector('.cc-quick').append(b); }
  pop.querySelector('.cc-close').onclick = () => close();
  pop.querySelector('.cc-form').onsubmit = e => { e.preventDefault(); const input = pop.querySelector('.cc-text'); if (send(input.value)) input.value = ''; };
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') close(); e.stopPropagation(); });
  pop.addEventListener('pointerdown', stop);
  let current = null;
  function open(slot, anchor) {
    current = slot;
    const sel = pop.querySelector('.cc-target'); sel.replaceChildren();
    for (const [s] of camDesk.cameras) sel.add(new Option(nameOf(s), String(s)));
    if (camDesk.cameras.size > 1) sel.add(new Option('Todas as câmeras', 'all'));
    sel.value = String(slot);
    pop.querySelector('.cc-title').textContent = 'Contato · ' + nameOf(slot);
    pop.hidden = false; paintLog();
    let r = anchor?.getBoundingClientRect(); if (r && !r.width && !r.height) r = null; // botão escondido: centraliza
    const w = pop.offsetWidth, h = pop.offsetHeight, fit = (v, max) => Math.max(8, Math.min(max, v));
    const left = r ? fit(r.left, innerWidth - w - 8) : (innerWidth - w) / 2;
    const top = r ? fit(r.bottom + h + 8 < innerHeight ? r.bottom + 6 : r.top - h - 6, innerHeight - h - 8) : 80;
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    pop.querySelector('.cc-text').focus();
  }
  function close() { pop.hidden = true; current = null; }
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest?.('.cam-contact, #ccOpen')) close(); });

  function send(text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) return false;
    const raw = pop.querySelector('.cc-target').value, slot = raw === 'all' ? 'all' : Number(raw);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    camSend({ type: 'note', slot, text, id });
    history.unshift({ slot, dir: 'out', text, at: Date.now() }); history.length = Math.min(history.length, 40);
    try { log('Recado para ' + nameOf(slot) + ': ' + text); } catch { /* sem log */ }
    paintLog(); return true;
  }
  function paintLog() {
    const list = pop.querySelector('.cc-log'); list.replaceChildren();
    for (const h of history.filter(h => current === null || h.slot === current || h.slot === 'all').slice(0, 8)) {
      const li = document.createElement('li'); li.dataset.dir = h.dir;
      li.textContent = time(h.at) + ' · ' + (h.dir === 'out' ? 'DTV → ' + nameOf(h.slot) : nameOf(h.slot) + ' → DTV') + ': ' + h.text;
      list.append(li);
    }
  }

  // 0.48: a câmera no multiview fica limpa (só o áudio). Falar e recado ficam no painel INTERCOM: "Falar com" escolhe a câmera
  // e o botão RECADO abre os recados rápidos para ela.
  function decorate() {
    for (const cell of cells()) cell.querySelector(':scope > .cam-contact')?.remove();
    const panel = document.querySelector('.intercom-panel'); if (!panel) return;
    let btn = panel.querySelector('#ccOpen');
    if (!btn) {
      btn = document.createElement('button'); btn.type = 'button'; btn.id = 'ccOpen'; btn.textContent = 'RECADO PARA A CÂMERA';
      btn.title = 'Recado escrito para o operador da câmera escolhida em "Falar com"';
      btn.addEventListener('click', e => {
        e.stopPropagation(); if (!pop.hidden) { close(); return; }
        const t = document.querySelector('#dtvTarget')?.value, first = [...camDesk.cameras.keys()][0];
        open(t && t !== 'all' && camDesk.cameras.has(Number(t)) ? Number(t) : first, btn);
      });
      (panel.querySelector('#dtvTalk') || panel.lastChild)?.after(btn);
    }
    btn.disabled = !camDesk.cameras.size;
  }
  function showReply(slot, text) {
    const cell = cells()[slot]; if (!cell) return;
    let tag = cell.querySelector(':scope > .cam-reply');
    if (!tag) { tag = document.createElement('div'); tag.className = 'cam-reply'; tag.setAttribute('role', 'status'); cell.append(tag); }
    tag.textContent = '↩ ' + text; tag.dataset.kind = /PROBLEMA/i.test(text) ? 'bad' : 'ok';
    clearTimeout(tag._t); tag._t = setTimeout(() => tag.remove(), 15000);
  }

  window.andromedaContato = {
    on(m) {
      if (m.type === 'reply') {
        history.unshift({ slot: m.slot, dir: 'in', text: m.text, at: Date.now() }); history.length = Math.min(history.length, 40);
        showReply(m.slot, m.text); paintLog();
        try { log((m.name || nameOf(m.slot)) + ' respondeu: ' + m.text); } catch { /* sem log */ }
      } else if (m.type === 'talk') {
        const cell = cells()[m.slot]; if (cell) { if (m.active) cell.dataset.opTalk = 'on'; else delete cell.dataset.opTalk; }
      } else if (m.type === 'camera-left') { if (current === m.slot) close(); }
      decorate();
    },
    send: (slot, text) => { const sel = pop.querySelector('.cc-target'); if (![...sel.options].some(o => o.value === String(slot))) sel.add(new Option(nameOf(slot), String(slot))); sel.value = String(slot); return send(text); },
    open, history,
  };
  decorate(); setInterval(decorate, 1000);
})();
