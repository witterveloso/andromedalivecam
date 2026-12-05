'use strict';
// 0.45.3: canal de contato entre a mesa (DTV) e cada Andrômeda Cam, direto na Operação.
// Em cada câmera do multiview que é uma Andrômeda Cam aparecem dois botões:
//  - FALAR: segure para falar só com aquele operador (voz pelo intercom, separado do áudio do programa). Na 1ª vez pede o microfone.
//  - MSG: recados escritos com um toque (VOCÊ ESTÁ NO AR, PREPARA, ABRE, FECHA…) ou texto livre, para esta câmera ou todas.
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
    + '<p class="cc-hint">Voz: segure FALAR na câmera. Recado aparece em destaque no celular e o operador responde com um toque.</p>';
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
    const r = anchor?.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const left = r ? Math.min(innerWidth - w - 8, Math.max(8, r.left)) : (innerWidth - w) / 2;
    const top = r ? (r.bottom + h + 8 < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) : 80;
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    pop.querySelector('.cc-text').focus();
  }
  function close() { pop.hidden = true; current = null; }
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest?.('.cam-contact')) close(); });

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

  /* ---------- botões em cada câmera do multiview ---------- */
  function hold(btn, slot) {
    let down = false, prev = null;
    const start = async e => {
      e.preventDefault(); e.stopPropagation(); down = true; btn.setPointerCapture?.(e.pointerId);
      if (!camDesk.mic) {
        btn.classList.add('arming'); btn.querySelector('span').textContent = 'ATIVANDO…';
        try { await $('#dtvEnable')?.onclick?.(); } catch { /* o intercom mostra o erro */ }
        btn.classList.remove('arming'); btn.querySelector('span').textContent = 'FALAR';
        if (!camDesk.mic) { btn.title = 'Microfone da mesa não liberado. Libere o microfone no navegador e tente de novo.'; return; }
      }
      if (!down) return;
      const target = $('#dtvTarget'); prev = target.value;
      if (![...target.options].some(o => o.value === String(slot))) target.add(new Option(nameOf(slot), String(slot)));
      target.value = String(slot); setDtvTalk(true);
      btn.classList.toggle('active', !!camDesk.talking); btn.setAttribute('aria-pressed', String(!!camDesk.talking));
    };
    const end = () => {
      if (!down) return; down = false;
      if (camDesk.talking) setDtvTalk(false);
      const target = $('#dtvTarget'); if (prev !== null && [...target.options].some(o => o.value === prev)) target.value = prev; prev = null;
      btn.classList.remove('active'); btn.setAttribute('aria-pressed', 'false');
    };
    btn.addEventListener('pointerdown', start);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(t, end);
    btn.addEventListener('keydown', e => { e.stopPropagation(); if ([' ', 'Enter'].includes(e.key) && !e.repeat) start(e); });
    btn.addEventListener('keyup', e => { e.stopPropagation(); if ([' ', 'Enter'].includes(e.key)) end(); });
    btn.addEventListener('click', stop);
  }
  function decorate() {
    cells().forEach((cell, slot) => {
      const has = camDesk.cameras.has(slot);
      let box = cell.querySelector(':scope > .cam-contact');
      if (!has) { box?.remove(); cell.querySelector(':scope > .cam-reply')?.remove(); delete cell.dataset.opTalk; return; }
      if (box) return;
      box = document.createElement('div'); box.className = 'cam-contact';
      box.innerHTML = '<button type="button" class="cc-talk" aria-pressed="false" title="Segure para falar com o operador desta câmera"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg><span>FALAR</span></button>'
        + '<button type="button" class="cc-msg" title="Mandar recado escrito para o operador desta câmera"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg><span>MSG</span></button>';
      const talk = box.querySelector('.cc-talk'), msg = box.querySelector('.cc-msg');
      talk.setAttribute('aria-label', 'Segure para falar com ' + nameOf(slot)); msg.setAttribute('aria-label', 'Recado para ' + nameOf(slot));
      hold(talk, slot);
      msg.addEventListener('pointerdown', stop);
      msg.addEventListener('keydown', stop);
      msg.addEventListener('click', e => { e.stopPropagation(); if (!pop.hidden && current === slot) close(); else open(slot, msg); });
      box.addEventListener('click', stop);
      cell.append(box);
    });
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
