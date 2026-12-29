'use strict';
/*
 * MODO AULA (0.59, aprovado pelo dono a partir da prévia): Gravar aula e Aula ao vivo com uma tela de operação própria.
 *
 * Ao entrar (botão AULA no topo), a Operação mostra só o que a aula precisa:
 * - o programa da aula (o mesmo monitor do painel Gravar aula: clicar mexe no slide, dá zoom ou acende o holofote);
 * - GRAVAÇÃO (Gravar aula) ou TRANSMISSÃO (Aula ao vivo, com "gravar junto");
 * - Comandos da aula: os 7 layouts, slide anterior/próximo, zoom, holofote, limpar, nome do professor, logo, capítulo,
 *   contagem antes de gravar e INTERVALO ("Já voltamos" por cima da aula, sem parar a gravação);
 * - fontes (tela do computador e professor), áudio da aula (microfone do professor e som do computador) e o arquivo
 *   (capítulos no formato do YouTube, para copiar) ou os destinos da transmissão.
 * Nada é duplicado: a imagem, a gravação e a transmissão são as do painel Gravar aula e da página Transmissão.
 * As outras funções da mesa continuam guardadas; "Sair do modo aula" volta à Operação de sempre.
 */
(() => {
  const AU = window.andromedaAula; if (!AU) return;
  const KEY = 'andromeda.modoAula.v1';
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento */ } } };
  const saved = store.get();
  const st = { open: null, kind: saved.kind === 'vivo' ? 'vivo' : 'gravar', withRec: saved.withRec !== false, chapters: [], recAt: 0 };
  const LAYOUT_LABEL = { canto: ['SLIDE + PROF.', 'professor no canto'], tela: ['SÓ A TELA', ''], professor: ['SÓ O PROF.', ''], lado: ['LADO A LADO', ''], diagonal: ['TELA 3D', 'na diagonal'], notebook: ['NOTEBOOK', 'tela no notebook'], destaque: ['DESTAQUE', 'professor grande'] };
  const make = (tag, cls, html) => { const el = document.createElement(tag); if (cls) el.className = cls; if (html != null) el.innerHTML = html; return el; };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? String(h).padStart(2, '0') + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
  const cmd = id => window.andromedaCommands?.COMMANDS?.find(c => c.id === id);
  const cmdKey = id => { try { return window.andromedaCommands?.keyOf?.(id) || ''; } catch { return ''; } };

  // ---------- tela ----------
  const bar = make('div', 'ma-bar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Modo aula');
  bar.innerHTML = '<span class="ma-tag">MODO AULA</span><div class="ma-kind" role="radiogroup" aria-label="Tipo de aula"><button type="button" data-kind="gravar" role="radio">Gravar aula</button><button type="button" data-kind="vivo" role="radio">Aula ao vivo</button></div>' +
    '<span class="ma-hint">Na tela só o que a aula precisa. As outras funções da mesa continuam guardadas.</span><span class="ma-sp"></span>' +
    '<button type="button" class="ma-ghost" data-a="ajustes">⚙ Ajustes da aula</button><button type="button" class="ma-ghost" data-a="sair">Sair do modo aula</button>';
  const view = make('section', 'ma-view'); view.setAttribute('aria-label', 'Modo aula');
  view.innerHTML =
    '<section class="ma-mon"><h3><span class="ma-live" data-o="live"></span><span>PROGRAMA DA AULA</span><span class="ma-layout" data-o="layout"></span></h3><div class="ma-screen" data-o="screen"></div>' +
    '<p class="ma-foot" data-o="foot"></p></section>' +
    '<div class="ma-side"><section class="ma-box ma-recbox"><h4 data-o="rectitle">GRAVAÇÃO</h4><div class="ma-recrow" data-o="recrow"></div><p class="ma-note" data-o="recnote"></p></section>' +
    '<section class="ma-box ma-cmds"><h4>COMANDOS DA AULA</h4><div class="ma-cmdbody" data-o="cmds"></div></section></div>' +
    '<div class="ma-bottom"><section class="ma-box"><h4>FONTES DA AULA</h4><div class="ma-src">' +
    '<button type="button" class="ma-th" data-src="tela"><canvas width="320" height="180"></canvas><span>TELA DO COMPUTADOR</span><small data-o="tela"></small></button>' +
    '<button type="button" class="ma-th" data-src="prof"><canvas width="320" height="180"></canvas><span data-o="profname">PROFESSOR</span><small data-o="prof"></small></button></div></section>' +
    '<section class="ma-box"><h4>ÁUDIO DA AULA</h4><div class="ma-aud">' +
    '<div class="ma-meter"><span>Microfone do professor</span><span class="ma-mbar"><i data-o="micbar"></i></span><output data-o="micdb">−∞</output><button type="button" class="ma-mk" data-a="mic"></button></div>' +
    '<div class="ma-meter"><span>Som do computador</span><span class="ma-mbar"><i data-o="pcbar"></i></span><output data-o="pcdb">−∞</output><button type="button" class="ma-mk" data-a="pc"></button></div></div></section>' +
    '<section class="ma-box"><h4 data-o="infotitle">ARQUIVO</h4><div class="ma-info" data-o="info"></div></section></div>';
  const $o = k => view.querySelector('[data-o="' + k + '"]');
  const recrow = $o('recrow'), cmdBody = $o('cmds');

  // ---------- comandos da aula ----------
  // Cada tecla: [id, nome, detalhe, tecla, ação, aceso?]. Um clique dispara (como os Comandos da mesa).
  const keyDefs = () => {
    const L = window.AndromedaAula?.LAYOUTS || [];
    const s = AU.settings();
    return [
      ['LAYOUT (1 a 7)', L.map((l, i) => ['lay-' + l.id, LAYOUT_LABEL[l.id]?.[0] || l.short, LAYOUT_LABEL[l.id]?.[1] || '', String(i + 1), () => AU.setLayout(l.id), () => AU.settings().layout === l.id])
        .concat([['pausa', 'INTERVALO', '"já voltamos"', 'I', () => AU.pause(), () => AU.paused(), 'dark']])],
      ['SLIDE E TELA', [
        ['prev', '◀ SLIDE', 'anterior', '8', () => AU.slide(-1)],
        ['next', 'SLIDE ▶', 'próximo', '9', () => AU.slide(1)],
        ['zoom', 'ZOOM', 'no clique', 'Z', () => AU.set('clickAction', AU.settings().clickAction === 'zoom' ? 'controlar' : 'zoom'), () => AU.settings().clickAction === 'zoom'],
        ['spot', 'HOLOFOTE', 'no clique', 'H', () => AU.set('clickAction', AU.settings().clickAction === 'holofote' ? 'controlar' : 'holofote'), () => AU.settings().clickAction === 'holofote'],
      ]],
      ['NA IMAGEM', [
        ['nome', 'NOME', s.name ? s.name : 'do professor', 'N', () => { if (!AU.settings().name && !AU.settings().subtitle) { note('Escreva o nome do professor em ⚙ Ajustes da aula → Nome na tela.'); openSettings('Nome na tela'); return; } AU.set('nameOn', !AU.settings().nameOn); }, () => AU.settings().nameOn],
        ['logo', 'LOGO', '', cmdKey('logo'), () => cmd('logo')?.run(), () => { try { return !!cmd('logo')?.on?.(); } catch { return false; } }],
        ['cap', 'CAPÍTULO', 'marca o tempo', 'C', chapter],
        ['limpar', 'LIMPAR', 'zoom e holofote', '0', () => AU.clearFx()],
      ]],
    ];
  };
  let keySig = '';
  function paintKeys() {
    const defs = keyDefs(), sig = JSON.stringify(defs.map(([t, l]) => [t, l.map(k => k.slice(0, 4))]));
    if (sig !== keySig) {
      keySig = sig; cmdBody.replaceChildren();
      for (const [title, list] of defs) {
        cmdBody.append(make('div', 'ma-lbl', esc(title)));
        const grid = make('div', 'ma-grid');
        for (const [id, label, sub, key, run, , look] of list) {
          const b = make('button', 'ma-k' + (look ? ' ma-k-' + look : ''), '<b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + (key ? '<kbd>' + esc(key) + '</kbd>' : ''));
          b.type = 'button'; b.dataset.k = id; b.title = label + (sub ? ' · ' + sub : '') + (key ? ' (tecla ' + key + ')' : '');
          b.addEventListener('click', () => { run(); paint(); }); grid.append(b);
        }
        cmdBody.append(grid);
      }
    }
    for (const [, list] of defs) for (const [id, , , , , on] of list) { const b = cmdBody.querySelector('[data-k="' + id + '"]'); if (b) b.setAttribute('aria-pressed', String(!!(on && on()))); }
  }

  // ---------- gravação / transmissão ----------
  function paintRec() {
    const vivo = st.kind === 'vivo', rec = AU.recording(), counting = AU.counting(), other = AU.busy() && !rec;
    const sig = vivo + '|' + rec + '|' + counting + '|' + other + '|' + st.withRec;
    if (recrow.dataset.sig !== sig) {
      recrow.dataset.sig = sig;
      $o('rectitle').textContent = vivo ? 'TRANSMISSÃO' : 'GRAVAÇÃO';
      const main = counting ? ['ma-big ma-big-rec', '✕ CANCELAR CONTAGEM', 'start'] : rec ? ['ma-big ma-big-rec on', vivo ? 'NO AR' : 'GRAVANDO', 'none'] : ['ma-big ma-big-rec', vivo ? '▶ IR AO VIVO' : '● GRAVAR', 'start'];
      const mid = vivo ? ['ma-big' + (st.withRec ? ' on' : ''), (st.withRec ? '☑' : '☐') + ' GRAVAR JUNTO', 'withrec'] : ['ma-big' + (AU.paused() ? ' on' : ''), AU.paused() ? '▶ VOLTAR' : 'INTERVALO', 'pausa'];
      const stop = ['ma-big', vivo ? '■ ENCERRAR' : '■ PARAR', 'stop'];
      recrow.replaceChildren(...[main, mid, stop].map(([cls, label, a]) => { const b = make('button', cls, esc(label)); b.type = 'button'; b.dataset.a = a; return b; }));
      recrow.querySelector('[data-a="stop"]').disabled = !rec && !counting;
      recrow.querySelector('[data-a="withrec"]')?.toggleAttribute('disabled', rec);
      recrow.querySelector('[data-a="none"]')?.setAttribute('aria-disabled', 'true');
    }
    $o('recnote').textContent = other ? 'A mesa já está transmitindo ou gravando por fora da aula: para parar, use o botão principal em Transmissão.'
      : counting ? 'Contagem antes de começar…' : rec ? (st.kind === 'vivo' ? (AU.mode() === 'both' ? 'No ar e gravando.' : 'No ar (sem gravar neste computador).') : 'Gravando em Só gravar: nada vai para as plataformas.')
      : st.kind === 'vivo' ? 'Os destinos são os escolhidos em Transmissão.' : 'Contagem antes de gravar: ' + (AU.settings().countdown ? AU.settings().countdown + ' s' : 'sem contagem') + ' (tecla R troca).';
  }
  function start() {
    if (AU.counting()) { AU.record(); return; }
    if (AU.recording()) return;
    if (AU.busy()) { note('A mesa já está transmitindo ou gravando por fora da aula.'); return; }
    AU.record(st.kind === 'vivo' ? (st.withRec ? 'both' : 'stream') : 'record');
  }
  function stop() { if (AU.counting() || AU.recording()) AU.record(); }
  recrow.addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a; if (!a) return;
    if (a === 'start') start(); else if (a === 'stop') stop(); else if (a === 'pausa') AU.pause();
    else if (a === 'withrec' && !AU.recording()) { st.withRec = !st.withRec; persist(); }
    paint();
  });

  // ---------- capítulos ----------
  function chapter() {
    const at = AU.startedAt(); if (!at) { note('CAPÍTULO marca o tempo da gravação: comece a gravar primeiro.'); return; }
    const t = Date.now() - at; st.chapters.push({ t, name: 'Capítulo ' + st.chapters.length }); note('Capítulo marcado em ' + clock(t) + '.'); paintInfo(true);
  }
  const chapterText = () => st.chapters.map(c => clock(c.t) + ' ' + c.name).join('\n');

  // ---------- fontes, áudio e informações ----------
  const thumbs = [...view.querySelectorAll('.ma-th canvas')];
  function drawThumb(cv, el) {
    const g = cv.getContext('2d'), w = el?.videoWidth || el?.width || 0, h = el?.videoHeight || el?.height || 0;
    g.fillStyle = '#0d1018'; g.fillRect(0, 0, cv.width, cv.height); if (!w || !h) return false;
    const k = Math.min(cv.width / w, cv.height / h), dw = w * k, dh = h * k;
    try { g.drawImage(el, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh); return true; } catch { return false; }
  }
  function paintSources() {
    const t = AU.teacher(), el = typeof media !== 'undefined' ? media[t]?.element : null, nm = (typeof sources !== 'undefined' && sources[t]) || 'CAM ' + (t + 1);
    const okScreen = drawThumb(thumbs[0], AU.screenVideo()), okProf = el && el !== AU.canvas ? drawThumb(thumbs[1], el) : drawThumb(thumbs[1], null);
    $o('tela').textContent = okScreen ? 'capturada · clique para trocar' : 'clique para capturar a tela';
    $o('profname').textContent = 'PROFESSOR · ' + nm; $o('prof').textContent = okProf ? 'clique para trocar a câmera' : 'sem imagem · clique para escolher';
    view.querySelector('[data-src="tela"]').dataset.on = String(okScreen); view.querySelector('[data-src="prof"]').dataset.on = String(!!okProf);
  }
  view.querySelector('[data-src="tela"]').onclick = () => AU.capture();
  view.querySelector('[data-src="prof"]').onclick = () => openSettings('Câmera do professor');
  const buf = new Float32Array(2048);
  function level(an) { if (!an) return -Infinity; const b = buf.length > an.fftSize ? buf.subarray(0, an.fftSize) : buf; try { an.getFloatTimeDomainData(b); } catch { return -Infinity; } let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); return m > 0 ? 20 * Math.log10(m) : -Infinity; }
  let pcAn = null, pcFor = null;
  function pcAnalyser() {
    const g = AU.screenGain(); if (!g) { pcAn = null; pcFor = null; return null; }
    if (pcFor !== g) { try { pcAn = g.context.createAnalyser(); pcAn.fftSize = 2048; g.connect(pcAn); pcFor = g; } catch { pcAn = null; } }
    return pcAn;
  }
  const pcMute = { on: false, vol: null };
  function paintAudio() {
    const t = AU.teacher(), sel = document.querySelectorAll('.source-strip:not(.aux-strip)')[t]?.querySelector('select'), micOn = !!sel && sel.value !== 'off';
    const running = window.audioMixer?.context?.state === 'running';
    const mic = running ? level(window.audioMixer?.nodes?.get?.(t)?.analyser) : -Infinity, pc = running ? level(pcAnalyser()) : -Infinity;
    const pos = db => db <= -60 ? 0 : Math.min(100, (db + 60) / 60 * 100);
    $o('micbar').style.width = pos(mic) + '%'; $o('micdb').textContent = mic > -60 ? Math.round(mic) + ' dB' : '−∞';
    $o('pcbar').style.width = pos(pc) + '%'; $o('pcdb').textContent = pc > -60 ? Math.round(pc) + ' dB' : '−∞';
    const mb = view.querySelector('[data-a="mic"]'), pb = view.querySelector('[data-a="pc"]');
    mb.textContent = !sel ? '—' : micOn ? 'LIGADO' : 'MUDO'; mb.dataset.on = String(micOn); mb.disabled = !sel;
    const hasPc = AU.hasScreenAudio(); pb.textContent = !hasPc ? 'SEM SOM' : pcMute.on ? 'MUDO' : 'LIGADO'; pb.dataset.on = String(hasPc && !pcMute.on);
    pb.title = hasPc ? 'Liga ou silencia o som do computador na aula' : 'Para trazer o som do computador: ⚙ Ajustes da aula → Som, e capture a tela de novo';
  }
  view.querySelector('[data-a="mic"]').onclick = () => {
    const sel = document.querySelectorAll('.source-strip:not(.aux-strip)')[AU.teacher()]?.querySelector('select'); if (!sel) return;
    sel.value = sel.value === 'off' ? 'on' : 'off'; sel.dispatchEvent(new Event('change', { bubbles: true })); paintAudio();
  };
  view.querySelector('[data-a="pc"]').onclick = () => {
    const g = AU.screenGain(); if (!g) { openSettings('Som'); return; }
    pcMute.on = !pcMute.on; g.gain.value = pcMute.on ? 0 : AU.settings().screenVolume / 100; paintAudio();
  };
  let infoSig = '';
  function paintInfo(force) {
    const vivo = st.kind === 'vivo', box = $o('info');
    $o('infotitle').textContent = vivo ? 'DESTINOS' : 'ARQUIVO';
    const txt = id => document.getElementById(id)?.textContent?.trim() || '';
    const rows = vivo
      ? [['Situação', txt('txHeroState') || txt('txStatus') || '—'], ['Destinos', 'os escolhidos em Transmissão'], ['Gravar junto', st.withRec ? 'sim, neste computador' : 'não']]
      : [['Situação', AU.recording() ? 'gravando há ' + clock(Date.now() - AU.startedAt()) : 'pronto para gravar'], ['Pasta', 'a escolhida em Transmissão'], ['Capítulos', st.chapters.length ? '' : 'nenhum ainda (tecla C)']];
    const sig = JSON.stringify(rows) + st.chapters.length + vivo;
    if (!force && sig === infoSig) return; infoSig = sig;
    box.replaceChildren(...rows.map(([k, v]) => make('span', '', esc(k) + ' <b>' + esc(v) + '</b>')));
    if (!vivo && st.chapters.length) {
      const pre = make('pre', 'ma-chapters', esc(chapterText())); const copy = make('button', 'ma-ghost', 'Copiar capítulos (YouTube)'); copy.type = 'button';
      copy.onclick = async () => { try { await navigator.clipboard.writeText(chapterText()); note('Capítulos copiados: cole na descrição do vídeo.'); } catch { note('Não deu para copiar: selecione o texto dos capítulos.'); } };
      box.append(pre, copy);
    }
  }

  // ---------- monitor e topo ----------
  let noteText = '', noteAt = 0;
  function note(t) { noteText = t; noteAt = Date.now(); paintFoot(); }
  function paintFoot() {
    const s = AU.settings(), click = { controlar: 'clique na imagem mexe no slide · rodinha rola', zoom: 'clique na imagem dá ZOOM naquele ponto', holofote: 'clique na imagem acende o HOLOFOTE', nada: 'clique na imagem não faz nada' }[s.clickAction] || '';
    $o('foot').textContent = noteText && Date.now() - noteAt < 6000 ? noteText : click + ' · 8 / 9 voltam e passam o slide · 0 tira o zoom';
  }
  function paintTop() {
    const s = AU.settings(), L = window.AndromedaAula?.LAYOUTS || [], i = L.findIndex(l => l.id === s.layout);
    $o('layout').textContent = 'Layout ' + (i + 1) + ' · ' + (L[i]?.name || '');
    const rec = AU.recording(), live = $o('live'), vivo = AU.mode() !== 'record';
    live.textContent = AU.counting() ? 'CONTAGEM…' : rec ? (vivo ? '● AO VIVO ' : '● GRAVANDO ') + clock(Date.now() - AU.startedAt()) : AU.paused() ? 'INTERVALO' : st.kind === 'vivo' ? 'FORA DO AR' : 'PRONTO';
    live.dataset.on = String(rec); live.dataset.pause = String(AU.paused() && !rec);
    for (const b of bar.querySelectorAll('[data-kind]')) { b.setAttribute('aria-checked', String(b.dataset.kind === st.kind)); b.disabled = (AU.recording() || AU.counting()) && b.dataset.kind !== st.kind; }
    navBtn.setAttribute('aria-pressed', String(!!st.open));
  }
  function paint() { if (!st.open) return; paintTop(); paintRec(); paintKeys(); paintFoot(); paintInfo(); }

  // ---------- ajustes completos: o painel Gravar aula numa janela ----------
  const dlg = make('dialog', 'ma-dialog'); dlg.setAttribute('aria-label', 'Ajustes da aula');
  dlg.innerHTML = '<div class="ma-dlg-head"><b>Ajustes da aula</b><button type="button" class="ma-ghost" data-a="fechar">Fechar</button></div><div class="ma-dlg-body"></div>';
  let panelHome = null;
  function openSettings(section) {
    const p = AU.panel; if (!p) return;
    if (!dlg.open) { panelHome = { parent: p.parentNode, next: p.nextSibling }; dlg.querySelector('.ma-dlg-body').append(p); dlg.showModal(); }
    if (section) for (const d of p.querySelectorAll('details.aula-group')) if (d.querySelector('summary')?.textContent.trim() === section) { d.open = true; d.scrollIntoView({ block: 'start' }); }
  }
  dlg.addEventListener('close', () => { const p = AU.panel; if (panelHome?.parent) panelHome.parent.insertBefore(p, panelHome.next && panelHome.next.parentNode === panelHome.parent ? panelHome.next : null); panelHome = null; keySig = ''; paint(); });
  dlg.querySelector('[data-a="fechar"]').onclick = () => dlg.close();

  // ---------- entrar e sair ----------
  const op = typeof operation !== 'undefined' ? operation : document.querySelector('.main');
  let monHome = null;
  function open(kind) {
    if (kind === 'gravar' || kind === 'vivo') { if (!(AU.recording() || AU.counting())) st.kind = kind; }
    if (!st.open) {
      st.open = true; document.body.dataset.modoAula = 'on';
      if (!bar.isConnected) op.before(bar); if (!view.isConnected) op.append(view);
      monHome = { parent: AU.monitor.parentNode, next: AU.monitor.nextSibling }; $o('screen').append(AU.monitor);
      try { AU.attach(); } catch (e) { console.warn('aula', e); }
      try { if (typeof openWorkspace === 'function') openWorkspace('operation'); } catch { /* segue */ }
      keySig = ''; infoSig = '';
    }
    persist(); paint(); paintSources(); paintAudio();
  }
  function close() {
    if (!st.open) return;
    if (dlg.open) dlg.close();
    st.open = null; delete document.body.dataset.modoAula; bar.remove(); view.remove();
    if (monHome?.parent) monHome.parent.insertBefore(AU.monitor, monHome.next && monHome.next.parentNode === monHome.parent ? monHome.next : monHome.parent.firstChild); monHome = null;
    persist(); navBtn.setAttribute('aria-pressed', 'false');
  }
  function persist() { store.set({ open: !!st.open, kind: st.kind, withRec: st.withRec }); }
  bar.addEventListener('click', e => {
    const k = e.target.closest('[data-kind]'); if (k) { if (!k.disabled) { st.kind = k.dataset.kind; persist(); keySig = ''; recrow.dataset.sig = ''; paint(); } return; }
    const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'sair') close(); else if (a === 'ajustes') openSettings();
  });

  // Botão AULA no topo, ao lado de PERSONALIZAR.
  const nav = document.querySelector('nav') || document.body;
  const navBtn = make('button', 'ma-nav', 'AULA'); navBtn.type = 'button'; navBtn.id = 'modoAulaNav'; navBtn.title = 'Modo aula: Gravar aula ou Aula ao vivo, com a tela só do que a aula precisa';
  navBtn.setAttribute('aria-pressed', 'false'); navBtn.onclick = () => (st.open ? close() : open());
  // Fica antes de AJUDA (AJUDA continua colada em PERSONALIZAR); a Ajuda entra depois, então o botão se reposiciona quando ela aparece.
  const placeNav = () => { const help = nav.querySelector('[data-page="ajuda"]'), pers = document.getElementById('layoutNavButton'), at = help || pers; if (at?.parentNode) at.parentNode.insertBefore(navBtn, at); else nav.append(navBtn); };
  placeNav(); new MutationObserver(() => { const help = nav.querySelector('[data-page="ajuda"]'); if (help && navBtn.nextElementSibling !== help) placeNav(); }).observe(nav, { childList: true });
  document.body.append(dlg);

  // ---------- teclas do modo (além de 1–9 e 0, que já são da aula) ----------
  const typing = t => !!t?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"]');
  addEventListener('keydown', e => {
    if (!st.open || dlg.open || e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing(e.target)) return;
    const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const map = { I: () => AU.pause(), Z: () => AU.set('clickAction', AU.settings().clickAction === 'zoom' ? 'controlar' : 'zoom'), H: () => AU.set('clickAction', AU.settings().clickAction === 'holofote' ? 'controlar' : 'holofote'),
      N: () => cmdBody.querySelector('[data-k="nome"]')?.click(), C: chapter, R: () => { if (AU.recording() || AU.counting()) return; const seq = [0, 3, 5, 10], i = seq.indexOf(AU.settings().countdown); AU.set('countdown', seq[(i + 1) % seq.length]); } };
    if (!map[k]) return;
    e.preventDefault(); e.stopImmediatePropagation(); map[k](); paint();
  }, true);

  // Quando a gravação começa, o capítulo 00:00 entra sozinho (o YouTube pede que o primeiro seja 00:00).
  let wasRec = false;
  setInterval(() => {
    const rec = AU.recording();
    if (rec && !wasRec) { st.chapters = [{ t: 0, name: 'Início' }]; infoSig = ''; }
    wasRec = rec;
    if (st.open) { bar.hidden = !!op.hidden; paint(); paintSources(); }
  }, 250);
  setInterval(() => { if (st.open) paintAudio(); }, 100);

  if (saved.open) setTimeout(() => open(), 0);

  window.andromedaModoAula = { open, close, isOpen: () => !!st.open, kind: () => st.kind, chapters: () => st.chapters.map(c => ({ ...c })), chapterText, openSettings, view, bar };
})();
