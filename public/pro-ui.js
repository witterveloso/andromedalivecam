'use strict';
/*
 * Andrômeda Live 0.37 — Central de transmissão.
 * A página Transmissão abre como nas plataformas profissionais de live: um cartão no topo com o botão TRANSMITIR,
 * o que fazer com o programa (transmitir, gravar ou os dois), o estado da live e um resumo do que vai ao ar.
 * Depois vêm os destinos; o codificador, o sincronismo e o teste do computador ficam em "Avançado" (recolhido).
 * Nada é recriado: os botões e campos existentes são só MOVIDOS (os scripts continuam achando cada um pelo id).
 */
(() => {
  const page = typeof transmission !== 'undefined' ? transmission : null;
  if (!page) return;
  const $q = s => document.querySelector(s), $all = s => [...document.querySelectorAll(s)];
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const hero = make('section', 'tx-hero'); hero.setAttribute('aria-label', 'Central de transmissão');
  const head = make('div', 'tx-hero-head'), title = make('div', 'tx-hero-title'), kicker = make('span', 'tx-hero-kicker', 'Central de transmissão'), state = make('strong', 'tx-hero-state', 'Pronto');
  state.id = 'txHeroState'; state.setAttribute('role', 'status'); state.setAttribute('aria-live', 'polite');
  title.append(kicker, state);
  const actions = make('div', 'tx-hero-actions');
  head.append(title, actions);
  const status = make('div', 'tx-hero-status'), facts = make('dl', 'tx-hero-facts');
  hero.append(head, status, facts);
  page.prepend(hero);

  const toolbar = page.querySelector('.page-toolbar'), mode = page.querySelector('.tx-mode'), txStatus = $q('#txStatus');
  if (mode) actions.append(mode);
  if (toolbar) actions.append(toolbar);
  if (txStatus) status.append(txStatus);

  // Avançado: o painel do codificador recolhe (lembrado neste computador). No modo Personalizar ele fica aberto.
  const KEY = 'andromeda.tx.advanced.v1';
  const advanced = () => $q('.dock-panel[data-tool="transport"]');
  let open = false; try { open = localStorage.getItem(KEY) === '1'; } catch { /* sem armazenamento */ }
  function paintAdvanced() {
    const shell = advanced(); if (!shell) return;
    shell.classList.add('pro-collapsible'); shell.classList.toggle('collapsed', !open);
    const handle = shell.querySelector(':scope > .dock-handle'); if (!handle) return;
    let tag = handle.querySelector('.pro-adv-tag');
    if (!tag) { tag = make('span', 'pro-adv-tag'); handle.insertBefore(tag, handle.firstChild?.nextSibling || null); handle.setAttribute('role', 'button'); handle.tabIndex = 0;
      const toggle = e => { if (document.body.classList.contains('layout-editing')) return; if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); open = !open; try { localStorage.setItem(KEY, open ? '1' : '0'); } catch { /* sem armazenamento */ } paintAdvanced(); };
      handle.addEventListener('click', toggle); handle.addEventListener('keydown', toggle); }
    tag.textContent = open ? 'Avançado · recolher ▴' : 'Avançado · codificador, sincronismo e teste do computador ▾';
    handle.setAttribute('aria-expanded', String(open));
  }

  const PHASES = { idle: 'Pronto', preparing: 'Preparando o programa…', connecting: 'Conectando às plataformas…', sending: 'NO AR', stopping: 'Encerrando…', error: 'Envio interrompido' };
  function fact(label, value, tone) { const dt = make('dt', '', label), dd = make('dd', '', value); if (tone) dd.dataset.tone = tone; return [dt, dd]; }
  function paint() {
    paintAdvanced();
    const phase = typeof liveTx !== 'undefined' ? liveTx.phase : 'idle';
    const cards = $all('.stream-panel .dest'), names = cards.map(c => c.querySelector('.dest-name')?.value || 'Destino');
    const pills = cards.map(c => (c.querySelector('.dest-state')?.textContent || '').trim().toUpperCase());
    const missing = pills.filter(p => /FALTA|INCOMPLETO/.test(p)).length, ready = cards.length - missing, onAir = pills.filter(p => /NO AR/.test(p)).length;
    const timer = $q('#liveTimer')?.textContent || '';
    state.textContent = phase === 'sending' ? 'NO AR · ' + timer : phase === 'idle' && !cards.length ? 'Adicione um destino para transmitir' : phase === 'idle' && !ready ? 'Falta servidor ou chave nos destinos' : PHASES[phase] || 'Pronto';
    hero.dataset.phase = phase;
    const fmt = ($q('.prod-format')?.textContent.match(/Agora:\s*([^\n.]+)/) || [])[1] || '';
    const recMode = $q('.tx-mode [aria-checked="true"]')?.textContent || '';
    const list = [
      ...fact('Saída', (fmt.replace(/\s+/g, ' ').trim() || '1080p · 30 fps')),
      ...fact('Destinos', !cards.length ? 'nenhum' : phase === 'sending' ? onAir + ' de ' + cards.length + ' no ar' : ready + ' de ' + cards.length + ' pronto' + (ready === 1 ? '' : 's'), !cards.length || !ready ? 'warn' : phase === 'sending' && onAir < cards.length ? 'warn' : 'ok'),
      ...fact('Programa', recMode || '—'),
      ...fact('Plataformas', names.length ? names.join(' · ') : '—'),
    ];
    facts.replaceChildren(...list);
  }
  paint(); setInterval(paint, 1000);
  window.andromedaTxHero = { paint };
})();
