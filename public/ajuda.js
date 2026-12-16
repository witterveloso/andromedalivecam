'use strict';
/*
 * AJUDA — aba da barra de cima da mesa.
 *
 *  - Aprender: lições curtas com TOUR GUIADO sobre a mesa de verdade. Cada passo abre a página certa, destaca a peça
 *    (refletor com o resto da tela escurecido) e explica. Nos passos práticos o tour espera o operador fazer
 *    (ex.: "aperte ESPAÇO para cortar") e avança sozinho quando a mesa muda.
 *    Regra de segurança: o tour NUNCA aciona nada na mesa por conta própria. Com a mesa NO AR, os passos práticos
 *    viram só explicação (nada de pedir corte durante a live).
 *  - Atalhos: lidos da própria mesa (inclusive os personalizados), com busca.
 *  - Perguntas frequentes, Sobre o sistema (versão, licença, componentes) e Termos de uso (ajuda-termos.js).
 *
 * Progresso das lições fica neste computador (localStorage).
 */
(() => {
  if (typeof pages === 'undefined' || typeof openWorkspace !== 'function') return;
  const $ = (s, root = document) => root.querySelector(s);
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nav = $('.workspace-tabs');
  if (!nav) return;

  /* ---------- progresso ---------- */
  const STORE = 'andromeda.ajuda.v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
  const progress = Object.assign({ done: {}, seen: false }, load());
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch { /* sem armazenamento */ } };

  /* ---------- teclas (as da própria mesa, inclusive personalizadas) ---------- */
  const pretty = k => String(k || '').replace(/Space/g, 'Espaço').replace(/ArrowUp/g, '↑').replace(/ArrowDown/g, '↓').replace(/ArrowLeft/g, '←').replace(/ArrowRight/g, '→').replace(/PageDown/g, 'PgDn').replace(/PageUp/g, 'PgUp');
  const keyOf = id => { try { return window.andromedaCommands?.keyOf(id) || ''; } catch { return ''; } };
  const kbd = id => { const k = keyOf(id); return k ? k.split('+').map(p => '<kbd>' + esc(pretty(p)) + '</kbd>').join('<span class="kplus">+</span>') : '<em>sem atalho</em>'; };
  // 0.50: no notebook, F1…F12 costumam ser teclas de brilho e volume; para a mesa receber F1, segura-se Fn junto (Fn + F1).
  const FN = '<span class="help-fn">No notebook, as teclas F1 a F12 podem precisar do <kbd>Fn</kbd> junto: <kbd>Fn</kbd><span class="kplus">+</span><kbd>F1</kbd> e, para o direto no ar, <kbd>Shift</kbd><span class="kplus">+</span><kbd>Fn</kbd><span class="kplus">+</span><kbd>F1</kbd>.</span>';
  const onAir = () => /^(on|starting)$/.test(document.body.dataset.onair || '');
  const st = () => (typeof state !== 'undefined' ? state : {});

  /* ---------- lições ----------
     Passo: { el: seletor ou função, title, text (HTML), page?: página quando não há peça, wait?: { label, start(), test(s) } } */
  const tool = t => () => $('.dock-panel[data-tool="' + t + '"]');
  const tab = p => () => $('.workspace-tabs [data-page="' + p + '"]');
  const near = (sel, up) => () => $(sel)?.closest(up) || $(sel);
  const LESSONS = [
    { id: 'tour', area: 'Primeiros passos', color: 'accent', min: 2, title: 'Conheça a mesa', text: 'Um passeio pelas peças da tela de Operação: onde preparar, o que está no ar e onde ficam os comandos.', steps: [
      { el: '.workspace-tabs', title: 'As áreas da mesa', text: 'Cada aba é uma área: <b>Operação</b> (o dia a dia da live), <b>Transmissão</b> (plataformas e gravação), <b>Câmera</b> (convidar celulares), <b>Funções</b>, <b>Ajuste</b> (GC, logotipo, arte) e <b>Diagnóstico</b>. Abriu uma dessas páginas pela barra de cima? Aperte <kbd>Esc</kbd> e a mesa volta para a página inicial (<b>Operação</b>).' },
      { el: () => $('#liveTimer')?.closest('.topbar-center'), title: 'Situação da live', text: 'Aqui você acompanha, sem sair da Operação: tempo no ar, gravação, câmeras conectadas, formato de saída e quantos destinos estão recebendo.' },
      { el: tool('preview'), title: 'PREVIEW: o que vai entrar', text: 'O <b>Preview</b> (verde) é a sua área de preparo. O que está aqui <b>não</b> está no ar: escolha a próxima câmera, confira o enquadramento e só então corte.' },
      { el: tool('program'), title: 'PGM / AR: o que o público vê', text: 'O <b>Programa</b> (vermelho) é exatamente o que sai para as plataformas e para a gravação. Uma borda vermelha sempre indica algo no ar.' },
      { el: tool('cameras'), title: 'Câmeras', text: 'Todas as fontes ao vivo. Um clique coloca a câmera no <b>Preview</b>. A borda verde marca a do Preview e a vermelha, a que está no ar. O seletor ON/OFF/AFV de cada câmera liga o som dela.' },
      { el: tool('bus'), title: 'Comandos', text: 'Botões de produção: GC, logotipo, arte, regressiva, janela, vinheta, VT, trilha, barras, black e mosaico. Dois cliques ativam o comando (um clique só não faz nada, para evitar acidente no ar); o botão direito do mouse abre os ajustes dele. A letra no canto de cada botão é o atalho do teclado.' },
      { el: near('.master-panel', '.dock-panel'), title: 'Áudio master', text: 'O som que vai para o ar: medidor L/R, volume geral, <b>Retorno</b> (ouvir nos fones) e <b>Fade out</b>. O aviso amarelo avisa quando o programa está sem som.' },
      { el: () => $('.op-drawer-tab') && $('.op-drawer-tab').parentElement, page: 'operation', title: 'Gavetas', text: 'VT (vídeos), Trilha (música de fundo) e o <b>Mixer de áudio</b> abrem aqui embaixo sem tirar você da Operação.' },
      { el: tab('ajuda'), title: 'Sempre por perto', text: 'Volte à <b>AJUDA</b> quando quiser: as lições ficam marcadas como concluídas e podem ser refeitas.' },
    ] },
    { id: 'corte', area: 'Operação', color: 'pvw', min: 3, title: 'Seu primeiro corte', text: 'Prepare no Preview e corte para o ar. Prática na mesa: o tour espera você fazer cada ação.', steps: [
      { el: tool('preview'), title: 'Regra de ouro', text: 'Na TV ao vivo nada entra no ar sem passar pelo <b>Preview</b>. Você prepara, confere e corta: assim o público nunca vê a troca sendo feita.' },
      { el: tool('cameras'), title: 'Escolha a próxima câmera', text: 'Clique em uma câmera diferente da que está no ar. Ela aparece no Preview com borda verde.', wait: { label: 'Clique em uma câmera no quadro CÂMERAS', start: s => ({ prv: s.prv }), test: (s, a) => s.prv !== a.prv } },
      { el: tool('program'), title: 'Corte (CUT)', text: () => 'Aperte ' + kbd('cut') + ' para trocar Preview e Programa na hora. A câmera que estava no ar volta para o Preview, pronta para o próximo corte.', wait: { label: () => 'Aperte ' + pretty(keyOf('cut') || 'Espaço') + ' para cortar', start: s => ({ pgm: s.pgm }), test: (s, a) => s.pgm !== a.pgm } },
      { el: () => $('.dock-panel[data-tool="cut"]') || tool('program')(), title: 'Transição suave (AUTO)', text: () => kbd('auto') + ' faz a passagem suave (MIX, DIP, WIPE ou STINGER), com a duração escolhida em <b>Funções → Corte e transições</b>. Use o CUT para ritmo e o AUTO para mudanças de assunto.' },
      { el: tool('cameras'), title: 'Direto no ar (com cuidado)', text: () => 'As teclas ' + kbd('cam0') + ' a ' + kbd('cam8') + ' colocam a câmera <b>direto no ar</b>, sem Preview. São rápidas para quem já domina a mesa.' },
      { el: tool('bus'), title: 'Emergência', text: () => kbd('black') + ' prepara o <b>black</b> no Preview (entra no ar com o corte) e ' + kbd('blackNow') + ' faz o black <b>direto no ar</b>, com fade. Do mesmo jeito, ' + kbd('bars') + ' prepara as <b>barras</b> e ' + kbd('barsNow') + ' coloca direto no ar.' + FN },
    ] },
    { id: 'celular', area: 'Câmera', color: 'accent', min: 3, title: 'Ligar um celular como câmera', text: 'Gere o convite, aponte o celular para o QR e a imagem chega na mesa por Wi-Fi, 4G ou 5G.', steps: [
      { el: '#camSlot', up: '.step', title: '1 · Canal e qualidade', text: 'Escolha em qual canal (CAM 1, CAM 2…) o celular vai entrar, dê um nome (ex.: <i>Plano aberto</i>) e a qualidade. 1080p30 é o ideal para a maioria das lives.' },
      { el: '#camInvite', title: '2 · Gerar convite', text: 'O convite é um link privado que vale 12 horas. Gerar outro para o mesmo canal invalida o anterior, o que é útil se o link vazar.' },
      { el: '.qr-box', up: '.step', title: '3 · Enviar ao celular', text: 'Aponte a câmera do celular para o QR, ou envie o link por WhatsApp ou cópia. No celular, toque no botão vermelho para ligar a câmera.' },
      { el: '#redeAndromeda', up: '.step', title: 'Qualquer rede', text: 'Com o servidor da empresa configurado, o celular conecta por Wi-Fi, 4G ou 5G, sem abrir portas no roteador. Convite enviado? <kbd>Esc</kbd> volta para a Operação.' },
      { el: tool('cameras'), title: 'Chegou!', text: 'A imagem aparece no quadro de câmeras. Celular <b>em pé</b> chega vertical (9:16); <b>deitado</b>, horizontal (16:9). O som da câmera chega <b>desligado</b>: ligue no seletor ON da câmera ou no Mixer quando quiser usá-lo.' },
    ] },
    { id: 'transmitir', area: 'Transmissão', color: 'pgm', min: 4, title: 'Transmitir para as plataformas', text: 'Primeiro abra a live no YouTube e no Facebook; depois formato, destinos e o botão TRANSMITIR. Inclui as 6 plataformas ao mesmo tempo.', steps: [
      { el: '.tx-hero', title: 'Antes de tudo: abra as lives nas plataformas', text: 'Para a conexão ser mais rápida, <b>primeiro</b> abra as páginas de transmissão das plataformas: <b>YouTube Studio → Transmitir ao vivo</b>, <b>Facebook → Vídeo ao vivo</b> (Live Producer) e as outras que for usar. Deixe cada uma pronta, esperando o sinal. <b>Depois</b> conecte no Andrômeda: com a plataforma já esperando, a imagem aparece lá em poucos segundos.' },
      { el: '.tx-hero', title: 'Central de transmissão', text: 'O título diz se está tudo pronto ou o que falta. Os quadros abaixo resumem a saída, os destinos prontos, o modo (transmitir e/ou gravar) e as plataformas.' },
      { el: '.prod-format', title: 'Formato da produção', text: '<b>Horizontal 16:9</b> para YouTube e Facebook; <b>Vertical 9:16</b> para Reels, Shorts e TikTok. Em <b>Automático</b> a mesa monta os dois ao mesmo tempo quando há destinos dos dois tipos.' },
      { el: '.dest-list', title: 'Destinos', text: 'Cada plataforma recebe um servidor (RTMP) e uma <b>chave de transmissão</b>, copiada do painel da plataforma. O selo mostra se falta algo. A chave é uma senha: não compartilhe.' },
      { el: '#destAdd', up: '.dest-add', title: 'Mais plataformas', text: 'Adicione quantos destinos precisar. Com o servidor da empresa, a mesa envia <b>uma cópia só</b> e o servidor replica para todas, até 6 ao mesmo tempo sem pesar na sua internet.' },
      { el: '#txDistribution', up: 'label', title: 'Distribuição', text: '<b>Automático</b> usa o servidor da empresa quando ele está configurado; senão, envia deste computador. Para várias plataformas, prefira sempre o servidor.' },
      { el: '.record-panel', title: 'Gravação de segurança', text: 'Grave sempre que puder: se uma plataforma falhar, você ainda tem o programa inteiro no computador.' },
      { el: '#transmitYouTube', title: 'TRANSMITIR', text: 'Com as páginas das plataformas já abertas e esperando o sinal, e os destinos prontos, é aqui que a live começa. Confira nas plataformas se a imagem chegou e, se for o caso, clique em <b>Ir ao vivo</b> nelas. A mesa avisa antes de encerrar uma transmissão em andamento, para você não parar sem querer. <kbd>Esc</kbd> volta para a Operação.' },
    ] },
    { id: 'audio', area: 'Áudio', color: 'amber', min: 2, title: 'Áudio sem susto', text: 'Ligar o som das câmeras, ouvir o retorno e fazer fade.', steps: [
      { el: near('.master-panel', '.dock-panel'), title: 'O que vai para o ar', text: 'O medidor mostra o som do programa em dBFS. Fique perto de <b>-18</b> e longe do <b>0</b> (distorce). O aviso amarelo aparece quando falta som há alguns segundos.' },
      { el: () => $('.op-drawer-tab[data-tool="audio"]'), page: 'operation', title: 'Mixer de áudio', text: 'Abra o Mixer para ver cada fonte. As câmeras chegam em <b>OFF</b> de propósito: só o operador decide quem tem som. <b>ON</b> fica sempre aberto; <b>AFV</b> abre o som só quando a câmera está no ar.' },
      { el: near('.master-panel', '.dock-panel'), title: 'Retorno e fade', text: '<b>Retorno</b> manda o programa para os seus fones, para conferir sem eco. <b>Fade out</b> abaixa o master suavemente no tempo escolhido, ideal para encerrar a live.' },
    ] },
    { id: 'graficos', area: 'Ajuste', color: 'accent', min: 3, title: 'GC, logotipo e arte', text: 'Prepare os elementos gráficos no AJUSTE e coloque no ar com um toque na Operação.', steps: [
      { el: '.dock-panel[data-tool="fx-editor"]', title: 'Prepare no AJUSTE', text: 'Escolha um modelo de GC (nome e cargo), carregue o logotipo, a arte ou a janela (imagem dentro da imagem). Nada disso vai ao ar enquanto você edita.' },
      { el: '.dock-panel[data-tool="fx-preview"]', title: 'Confira na prévia', text: 'A prévia mostra o elemento sobre a imagem atual do ar, para conferir posição e leitura.' },
      { el: '#fxApply', title: 'Aplicar', text: 'Aplicar grava os ajustes no programa. Só depois disso o botão da Operação usa a versão nova. Pronto? <kbd>Esc</kbd> volta para a Operação. Dica: o botão direito do mouse no botão do comando (GC, LOGO, ARTE, JANELA, REGRESSIVA) abre o ajuste dele aqui.' },
      { el: tool('bus'), title: 'No ar com um toque', text: () => 'Na Operação, os botões de comando colocam e tiram cada elemento: GC ' + kbd('gc0') + ', logotipo ' + kbd('logo') + ', arte ' + kbd('arte') + '. Botão aceso = no ar.' },
    ] },
    { id: 'equipe', area: 'Funções', color: 'pvw', min: 2, title: 'Falar com a equipe', text: 'Intercom com os operadores de câmera e recados escritos no celular.', steps: [
      { el: '.dock-panel[data-tool="intercom"]', title: 'Intercom', text: 'Habilite fone e microfone, escolha com quem falar (todas as câmeras ou uma) e segure <b>SEGURE PARA FALAR</b>. O operador ouve nos fones e o microfone do programa fica protegido.' },
      { el: '#ccOpen', title: 'Recado escrito', text: 'Mensagens rápidas como <i>VOCÊ ESTÁ NO AR</i> e <i>ABRA O PLANO</i> aparecem na tela do celular, e o operador responde com um toque.' },
    ] },
    { id: 'problemas', area: 'Diagnóstico', color: 'pgm', min: 2, title: 'Quando algo dá errado', text: 'Onde olhar, o que fazer na hora e como pedir ajuda ao suporte.', steps: [
      { el: tab('diagnostics'), title: 'Diagnóstico', text: 'A mesa registra tudo o tempo todo: conexão das câmeras, envio para cada plataforma, desempenho do computador. Avisos e erros ficam destacados.' },
      { el: '#diagExport', title: 'Enviar ao suporte', text: '<b>Exportar auditoria</b> gera um arquivo com o histórico da sessão. Mande esse arquivo ao suporte. Ele não leva suas chaves de transmissão. <kbd>Esc</kbd> volta para a Operação.' },
      { el: tool('bus'), title: 'Na hora do aperto', text: () => kbd('blackNow') + ' (black direto no ar) ou ' + kbd('barsNow') + ' (barras direto no ar) seguram o ar enquanto você resolve. Câmera caiu? Ela reconecta sozinha; enquanto isso, corte para outra.' + FN },
    ] },
  ];

  /* ---------- página ---------- */
  const page = make('section', 'workspace-page help-page'); page.hidden = true;
  const last = [...document.querySelectorAll('.workspace-page')].at(-1); (last || $('.main')).after(page);
  pages.ajuda = page;
  const helpTab = make('button', '', 'AJUDA'); helpTab.dataset.page = 'ajuda'; helpTab.type = 'button';
  helpTab.setAttribute('aria-label', 'Ajuda: tutorial, atalhos, sobre o sistema e termos de uso');
  nav.insertBefore(helpTab, [...nav.children].find(b => !b.dataset.page) || null);
  const markNew = () => { helpTab.dataset.new = Object.keys(progress.done).length || progress.seen ? '' : 'on'; };
  markNew();

  const SECTIONS = [
    ['aprender', 'Aprender', '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M7 9v5c0 1.5 2.5 3 5 3s5-1.5 5-3V9"/>'],
    ['atalhos', 'Atalhos do teclado', '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10"/>'],
    ['perguntas', 'Perguntas frequentes', '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.8M12 17.2h.01"/>'],
    ['sobre', 'Sobre o sistema', '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'],
    ['termos', 'Termos de uso', '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'],
  ];
  page.innerHTML = '<aside class="help-side"><p class="help-kicker">Central de ajuda</p><nav class="help-nav" aria-label="Seções da ajuda">'
    + SECTIONS.map(([id, label, icon]) => '<button type="button" data-help="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg><span>' + label + '</span></button>').join('')
    + '</nav><p class="help-version" id="helpVersion">Andrômeda Live</p></aside><div class="help-main" id="helpMain"></div>';
  const main = $('#helpMain', page);
  let section = 'aprender';
  const show = id => {
    section = id;
    page.querySelectorAll('[data-help]').forEach(b => b.setAttribute('aria-current', String(b.dataset.help === id)));
    main.replaceChildren(RENDER[id]()); main.scrollTop = 0;
  };
  page.querySelectorAll('[data-help]').forEach(b => { b.onclick = () => show(b.dataset.help); });
  helpTab.onclick = () => { openWorkspace('ajuda'); progress.seen = true; save(); markNew(); show(section); };
  const openHelp = id => { openWorkspace('ajuda'); show(id); };

  /* Aprender */
  const doneCount = () => LESSONS.filter(l => progress.done[l.id]).length;
  function renderLearn() {
    const box = make('div', 'help-learn');
    const done = doneCount(), next = LESSONS.find(l => !progress.done[l.id]), pct = done / LESSONS.length;
    const C = 2 * Math.PI * 26;
    const hero = make('section', 'help-hero');
    hero.innerHTML = '<div class="help-hero-text"><p class="help-kicker">Tutorial interativo</p><h2>Aprenda a operar a mesa em poucos minutos</h2>'
      + '<p>Cada lição é um tour guiado sobre a mesa de verdade: a peça é destacada na tela e explicada passo a passo. Nas lições práticas, você faz e a mesa confere.</p>'
      + '<p class="help-safe"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>O tutorial nunca coloca nada no ar sozinho. Durante uma live, ele só explica.</p></div>'
      + '<div class="help-hero-progress"><svg viewBox="0 0 64 64" class="help-ring"' + (done ? '' : ' data-zero') + ' aria-hidden="true"><circle cx="32" cy="32" r="26"/><circle cx="32" cy="32" r="26" class="on" style="stroke-dasharray:' + (C * pct).toFixed(1) + ' ' + C.toFixed(1) + '"/></svg>'
      + '<p><b>' + done + ' de ' + LESSONS.length + '</b> lições concluídas</p></div>';
    const go = make('button', 'help-primary', next ? (done ? 'Continuar: ' + next.title : 'Começar pelo tour da mesa') : 'Rever o tour da mesa');
    go.type = 'button'; go.onclick = () => startLesson((next || LESSONS[0]).id);
    $('.help-hero-progress', hero).append(go);
    const grid = make('div', 'help-lessons');
    LESSONS.forEach((l, i) => {
      const card = make('article', 'help-lesson'); card.dataset.color = l.color; card.dataset.done = progress.done[l.id] ? 'on' : '';
      card.innerHTML = '<header><span class="help-num">' + (progress.done[l.id] ? '✓' : i + 1) + '</span><span class="help-area">' + esc(l.area) + '</span><span class="help-min">' + l.min + ' min · ' + l.steps.length + ' passos</span></header>'
        + '<h3>' + esc(l.title) + '</h3><p>' + esc(l.text) + '</p>';
      const b = make('button', progress.done[l.id] ? 'help-ghost' : 'help-start', progress.done[l.id] ? 'Rever lição' : 'Começar'); b.type = 'button';
      b.onclick = () => startLesson(l.id);
      if (l.steps.some(s => s.wait)) card.querySelector('header').append(make('span', 'help-tag', 'prática'));
      card.append(b); grid.append(card);
    });
    const foot = make('p', 'help-note');
    foot.innerHTML = 'No tour: <b>Próximo</b> e <b>Voltar</b> navegam e <kbd>Esc</kbd> sai a qualquer momento. ';
    if (done) { const reset = make('button', 'help-link', 'Recomeçar o progresso'); reset.type = 'button'; reset.onclick = () => { progress.done = {}; save(); markNew(); show('aprender'); }; foot.append(reset); }
    box.append(hero, grid, foot); return box;
  }

  /* Atalhos (lidos da mesa) */
  const GROUPS = [
    ['Corte e câmeras', id => /^(cut|auto|cam\d|prv\d|prvBlack|mosaic)$/.test(id)],
    ['Emergência', id => /^(blackNow|barsNow|black|bars)$/.test(id)],
    ['Gráficos', id => /^(gc|logo|countdown|pip|arte|marks)/.test(id)],
    ['VT, vinheta e trilha', id => /^(vt|vinheta|trilha|fade)/.test(id)],
    ['Equipe', id => /^(intercom|ponto)/.test(id)],
  ];
  function renderKeys() {
    const box = make('div', 'help-keys');
    box.innerHTML = '<header class="help-head"><div><p class="help-kicker">Atalhos do teclado</p><h2>Opere sem tirar os olhos do programa</h2><p>Lista lida da sua mesa, inclusive os atalhos que você personalizou. <kbd>F1</kbd> a <kbd>F12</kbd> funcionam em qualquer página, até com um campo de texto selecionado. No notebook, segure <kbd>Fn</kbd> junto com a tecla F (ex.: <kbd>Fn</kbd><span class="kplus">+</span><kbd>F1</kbd>).</p></div></header>';
    const tools = make('div', 'help-tools');
    const find = make('input'); find.type = 'search'; find.placeholder = 'Buscar atalho (ex.: black, GC, trilha)'; find.setAttribute('aria-label', 'Buscar atalho');
    const custom = make('button', 'help-ghost', 'Trocar atalhos'); custom.type = 'button';
    custom.onclick = () => { openWorkspace('operation'); $('#layoutNavButton')?.click(); };
    tools.append(find, custom);
    const list = make('div', 'help-keylist');
    const actions = (window.andromedaCommands?.ACTIONS || []).filter(a => a.label);
    const paint = () => {
      const qy = find.value.trim().toLowerCase();
      list.replaceChildren();
      const used = new Set();
      for (const [name, match] of [...GROUPS, ['Outros', () => true]]) {
        const rows = actions.filter(a => !used.has(a.id) && match(a.id));
        rows.forEach(a => used.add(a.id));
        // Câmeras 1 a 10 (direto no AR e no PREVIEW) viram uma linha cada, com as teclas lado a lado.
        const lines = [];
        for (const [prefix, label] of [['cam', 'Câmeras 1 a 10 direto no AR'], ['prv', 'Câmeras 1 a 10 no PREVIEW']]) {
          const cams = rows.filter(a => new RegExp('^' + prefix + '\\d$').test(a.id) && keyOf(a.id));
          if (cams.length) lines.push({ label, keys: cams.map(a => a.id), find: label + ' câmera ' + cams.map(a => keyOf(a.id)).join(' ') });
        }
        for (const a of rows) if (!/^(cam|prv)\d$/.test(a.id)) lines.push({ label: a.label, keys: [a.id], find: a.label + ' ' + keyOf(a.id) });
        const shown = lines.filter(l => !qy || l.find.toLowerCase().includes(qy));
        if (!shown.length) continue;
        const group = make('section', 'help-keygroup'); group.append(make('h3', '', name));
        const dl = make('dl');
        for (const l of shown) { const dt = make('dt', '', l.label), dd = make('dd'); dd.innerHTML = l.keys.map(kbd).join(' '); dl.append(dt, dd); }
        group.append(dl); list.append(group);
      }
      if (!list.children.length) list.append(make('p', 'help-empty', actions.length ? 'Nenhum atalho com esse nome.' : 'Os atalhos aparecem aqui quando a mesa termina de carregar.'));
    };
    find.oninput = paint; paint();
    box.append(tools, list); return box;
  }

  /* Perguntas frequentes */
  const FAQ = [
    ['A câmera do celular não aparece na mesa', 'Confira se o convite ainda vale (12 horas) e se o celular tocou no botão vermelho para ligar a câmera. Em <b>Câmera</b>, o quadro do passo 1 diz se a mesa está pronta para Wi-Fi, 4G e 5G. Se o link vazou ou expirou, gere um convite novo para o mesmo canal.'],
    ['A câmera chegou, mas sem som', 'É de propósito: o som das câmeras chega <b>desligado</b>. Ligue no seletor ON da câmera (multiview) ou no Mixer de áudio. Em <b>AFV</b>, o som abre só quando a câmera está no ar.'],
    ['A live trava ou cai em algumas plataformas', 'Cada plataforma recebe uma cópia do sinal; com várias, a internet de envio do computador não dá conta. Com o servidor da empresa configurado, a mesa envia uma cópia só e o servidor replica para todas. Confira em <b>Transmissão → Distribuição</b>. O Diagnóstico mostra o envio de cada destino.'],
    ['O computador fica lento durante a live', 'Veja em <b>Diagnóstico</b> o evento "Computador": ele diz se a placa de vídeo está em uso. Se aparecer o aviso de placa de vídeo, atualize o driver (na Intel, pelo "Intel Driver & Support Assistant"). Feche outros programas e, no Codificador, deixe "Automático · priorizar GPU".'],
    ['No iPhone, a câmera não fica em tela cheia', 'O Safari não deixa páginas ocuparem a tela toda. Na Andrômeda Cam, aceite "Adicionar à Tela de Início" e abra sempre pelo ícone: ela roda sem abas nem barra de favoritos.'],
    ['Como deixar a imagem vertical (9:16)?', 'Para câmeras, basta o celular em pé. Para a saída, em <b>Transmissão → Formato da produção</b> escolha Vertical 9:16 ou Automático (os dois formatos juntos).'],
    ['Apertei uma tecla e algo foi ao ar sem querer', 'As teclas de 1 a 9 colocam a câmera direto no ar. Para trabalhar só pelo Preview, troque ou limpe esses atalhos em <b>Personalizar</b>. Em emergência, use o black direto no ar.'],
    ['Como mandar um diagnóstico para o suporte?', 'Em <b>Diagnóstico</b>, clique em <b>Exportar auditoria (.jsonl)</b> e envie o arquivo. Se o problema acontece durante a live, exporte com a live ainda no ar ou logo depois. Ele não leva suas chaves de transmissão.'],
  ];
  function renderFaq() {
    const box = make('div', 'help-faq');
    box.innerHTML = '<header class="help-head"><div><p class="help-kicker">Perguntas frequentes</p><h2>Respostas rápidas para o dia de live</h2></div></header>';
    for (const [q, a] of FAQ) { const d = make('details'); d.innerHTML = '<summary>' + esc(q) + '</summary><p>' + a + '</p>'; box.append(d); }
    const more = make('p', 'help-note'); more.innerHTML = 'Não achou? ';
    const diag = make('button', 'help-link', 'Abrir o Diagnóstico'); diag.type = 'button'; diag.onclick = () => $('.workspace-tabs [data-page="diagnostics"]')?.click();
    more.append(diag, document.createTextNode(' e exporte a auditoria para o suporte.'));
    box.append(more); return box;
  }

  /* Sobre o sistema */
  let session = null;
  const loadSession = async () => { try { session = await (await fetch('/api/session')).json(); } catch { session = null; } paintVersion(); return session; };
  const version = () => session?.version || ($('.logo-ver')?.textContent.match(/\d+\.\d+\.\d+/) || [''])[0];
  const paintVersion = () => { const v = version(); const el = $('#helpVersion', page); if (el) el.textContent = 'Andrômeda Live' + (v ? ' · versão ' + v : ''); };
  const electron = () => (navigator.userAgent.match(/Electron\/([\d.]+)/) || [])[1];
  const chrome = () => (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1];
  const fmtDate = iso => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
  function systemFacts() {
    const lic = session?.license;
    return [
      ['Versão', version() || '—'],
      ['Licença', lic ? (lic.planName ? 'Plano ' + lic.planName : lic.message || '—') + (lic.customer ? ' · ' + lic.customer : '') + (lic.expires ? ' · vence em ' + fmtDate(lic.expires) : '') : '—'],
      ['Aplicativo', electron() ? 'Desktop (Electron ' + electron() + ')' : 'Navegador'],
      ['Motor de vídeo', chrome() ? 'Chromium ' + chrome() : '—'],
      ['Codificação', session ? (session.ffmpegReady ? 'FFmpeg pronto' : 'FFmpeg ausente') + (session.encoders?.length ? ' · ' + session.encoders.join(', ') : '') : '—'],
      ['Servidor da empresa', session ? (session.distribuidor ? 'Configurado: câmeras por qualquer rede e distribuição na nuvem' : 'Não configurado (tudo sai deste computador)') : '—'],
      ['Sistema', (navigator.userAgentData?.platform || navigator.platform || '—')],
    ];
  }
  function renderAbout() {
    const box = make('div', 'help-about');
    const card = make('section', 'help-about-card');
    card.innerHTML = '<div class="help-brand"><img src="/brand/andromeda-icon.png" alt="" width="56" height="56"><div><h2>Andrômeda Live</h2><p>Mesa de produção e transmissão ao vivo, com câmeras de celular por qualquer rede e envio simultâneo para várias plataformas.</p></div></div>';
    const dl = make('dl', 'help-facts');
    const fill = () => { dl.replaceChildren(); for (const [k, v] of systemFacts()) dl.append(make('dt', '', k), make('dd', '', v)); };
    fill(); if (!session) loadSession().then(() => { if (section === 'sobre') fill(); });
    const actions = make('div', 'help-actions');
    const v = version();
    const notes = make('a', 'help-ghost', 'Novidades desta versão'); notes.href = 'https://github.com/witterveloso/andromedalivecam/releases/tag/v' + v; notes.target = '_blank'; notes.rel = 'noopener';
    const updates = make('a', 'help-ghost', 'Procurar atualização'); updates.href = 'https://github.com/witterveloso/andromedalivecam/releases/latest'; updates.target = '_blank'; updates.rel = 'noopener';
    const copy = make('button', 'help-ghost', 'Copiar dados para o suporte'); copy.type = 'button';
    copy.onclick = async () => {
      const text = systemFacts().map(([k, val]) => k + ': ' + val).join('\n');
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copiado ✓'; } catch { copy.textContent = 'Não foi possível copiar'; }
      setTimeout(() => { copy.textContent = 'Copiar dados para o suporte'; }, 2000);
    };
    const terms = make('button', 'help-ghost', 'Termos de uso'); terms.type = 'button'; terms.onclick = () => show('termos');
    actions.append(notes, updates, copy, terms);
    card.append(dl, actions);
    const third = make('section', 'help-third');
    third.innerHTML = '<h3>Componentes de terceiros</h3><p>O Andrômeda Live usa software livre e de código aberto, cada um sob a sua licença:</p><ul>'
      + '<li><b>Electron</b> e <b>Chromium</b>: licenças MIT e BSD</li><li><b>FFmpeg</b>: codificação e envio de vídeo, LGPL/GPL</li>'
      + '<li><b>Inter</b>, <b>JetBrains Mono</b> e <b>Exo 2</b>: fontes sob a SIL Open Font License</li><li>Gerador de QR code: licença MIT</li></ul>'
      + '<p class="help-copy">© ' + new Date().getFullYear() + ' Andrômeda Live. Todos os direitos reservados.</p>';
    box.append(card, third); return box;
  }

  /* Termos de uso */
  function renderTerms() {
    const T = window.andromedaTermos;
    const box = make('article', 'help-terms');
    if (!T) { box.append(make('p', 'help-empty', 'Termos indisponíveis nesta instalação.')); return box; }
    box.innerHTML = '<header class="help-head"><div><p class="help-kicker">Termos de uso</p><h2>Termos de Uso do Andrômeda Live</h2><p>Versão ' + esc(T.versao) + ' · vigente desde ' + esc(T.vigencia) + '</p></div></header>';
    const toc = make('nav', 'help-toc'); toc.setAttribute('aria-label', 'Índice dos termos');
    const body = make('div', 'help-terms-body');
    T.secoes.forEach(([title, paras], i) => {
      const id = 'termo-' + (i + 1), a = make('button', '', (i + 1) + '. ' + title); a.type = 'button';
      a.onclick = () => body.querySelector('#' + id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      toc.append(a);
      const sec = make('section'); sec.id = id; sec.append(make('h3', '', (i + 1) + '. ' + title));
      for (const p of paras) sec.append(make('p', '', p));
      body.append(sec);
    });
    box.append(toc, body); return box;
  }
  const RENDER = { aprender: renderLearn, atalhos: renderKeys, perguntas: renderFaq, sobre: renderAbout, termos: renderTerms };
  loadSession();

  /* ---------- tour guiado ---------- */
  const spot = make('div', 'help-spot'); spot.hidden = true; spot.setAttribute('aria-hidden', 'true');
  const pop = make('div', 'help-pop'); pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-live', 'polite'); pop.setAttribute('aria-label', 'Tutorial da mesa');
  document.body.append(spot, pop);
  const tour = { lesson: null, i: 0, target: null, baseline: null, passed: false, timer: 0, raf: 0 };

  function resolve(step) {
    let el = null;
    try { el = typeof step.el === 'function' ? step.el() : $(step.el); } catch { el = null; }
    if (el && step.up) el = el.closest(step.up) || el;
    return el;
  }
  const pageOf = el => Object.entries(pages).find(([, p]) => p && p.contains(el))?.[0];
  const visible = el => !!el && el.getClientRects().length > 0 && !el.closest('[hidden]');

  function startLesson(id) {
    const lesson = LESSONS.find(l => l.id === id); if (!lesson) return;
    tour.lesson = lesson; tour.i = 0; progress.seen = true; save(); markNew();
    addEventListener('keydown', onKey, true); addEventListener('resize', place); addEventListener('scroll', place, true);
    go(0);
  }
  function stop(finished) {
    const lesson = tour.lesson;
    clearInterval(tour.timer); cancelAnimationFrame(tour.raf);
    removeEventListener('keydown', onKey, true); removeEventListener('resize', place); removeEventListener('scroll', place, true);
    spot.hidden = pop.hidden = true; tour.lesson = null; tour.target = null;
    if (finished && lesson) { progress.done[lesson.id] = true; save(); markNew(); openHelp('aprender'); }
  }
  function go(i) {
    const lesson = tour.lesson; if (!lesson) return;
    tour.i = Math.max(0, Math.min(lesson.steps.length - 1, i));
    const step = lesson.steps[tour.i];
    clearInterval(tour.timer); tour.passed = false;
    let el = resolve(step);
    const where = (el && pageOf(el)) || step.page;
    if (where && pages[where]?.hidden) openWorkspace(where);
    el = resolve(step); tour.target = visible(el) ? el : null;
    if (tour.target) {
      const r = tour.target.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight - 20) tour.target.scrollIntoView({ block: r.height > innerHeight * .7 ? 'start' : 'center', inline: 'nearest' });
    }
    paintPop(step);
    // Peças que aparecem com atraso depois de trocar de página (ex.: gavetas da Operação): tenta de novo por ~1,5 s.
    if (!tour.target) {
      let tries = 0;
      const retry = () => {
        if (!tour.lesson || tour.lesson.steps[tour.i] !== step || tour.target) return;
        const again = resolve(step);
        if (visible(again)) { tour.target = again; paintPop(step); place(); return; }
        if (++tries < 6) setTimeout(retry, 250);
      };
      setTimeout(retry, 250);
    }
    // Passo prático: grava o estado de partida e confere a mesa até o operador fazer a ação.
    const practice = step.wait && !onAir();
    if (practice) {
      tour.baseline = step.wait.start(st());
      tour.timer = setInterval(() => {
        if (!tour.lesson || tour.passed) return;
        if (onAir()) { paintPop(step); return; }
        if (step.wait.test(st(), tour.baseline)) {
          tour.passed = true; clearInterval(tour.timer);
          const box = $('.help-try', pop); if (box) { box.dataset.ok = 'on'; $('.help-try-state', box).textContent = 'Muito bem! Feito.'; }
          setTimeout(() => { if (tour.lesson === lesson && tour.i === lesson.steps.indexOf(step)) next(); }, 1100);
        }
      }, 150);
    }
    requestAnimationFrame(() => setTimeout(place, 60));
  }
  const next = () => { if (!tour.lesson) return; if (tour.i >= tour.lesson.steps.length - 1) stop(true); else go(tour.i + 1); };
  const back = () => go(tour.i - 1);

  function paintPop(step) {
    const lesson = tour.lesson, n = lesson.steps.length, i = tour.i;
    const text = typeof step.text === 'function' ? step.text() : step.text;
    const practice = !!step.wait, live = practice && onAir();
    const label = step.wait ? (typeof step.wait.label === 'function' ? step.wait.label() : step.wait.label) : '';
    pop.dataset.practice = practice && !live ? 'on' : '';
    pop.innerHTML = '<header><span class="help-pop-lesson">' + esc(lesson.title) + '</span><span class="help-pop-count">' + (i + 1) + ' / ' + n + '</span></header>'
      + '<div class="help-pop-bar"><i style="width:' + ((i + 1) / n * 100).toFixed(1) + '%"></i></div>'
      + '<h3>' + esc(step.title) + '</h3><p>' + text + '</p>'
      + (practice ? (live ? '<p class="help-try" data-live="on"><span class="help-try-state">Mesa no ar: este passo só explica. Faça a prática depois da live.</span></p>'
        : '<p class="help-try"><b>Sua vez</b><span class="help-try-label">' + esc(label) + '</span><span class="help-try-state">Esperando você…</span></p>') : '')
      + (tour.target ? '' : '<p class="help-pop-missing">Esta peça não está à vista na sua mesa (pode ter sido ocultada ou movida em Personalizar).</p>')
      + '<footer><button type="button" class="help-pop-exit">Sair</button><span></span>'
      + (i ? '<button type="button" class="help-pop-back">Voltar</button>' : '')
      + '<button type="button" class="help-pop-next">' + (i === n - 1 ? 'Concluir lição' : practice && !live ? 'Pular' : 'Próximo') + '</button></footer>';
    pop.hidden = false;
    // Sem foco nos botões do tour: ESPAÇO e ENTER continuam sendo da mesa (CUT e AUTO), como na operação normal.
    const blur = () => { if (pop.contains(document.activeElement)) document.activeElement.blur(); };
    $('.help-pop-exit', pop).onclick = () => stop(false);
    $('.help-pop-next', pop).onclick = () => { blur(); next(); };
    const b = $('.help-pop-back', pop); if (b) b.onclick = () => { blur(); back(); };
    pop.querySelectorAll('button').forEach(x => x.addEventListener('pointerup', () => setTimeout(blur, 0)));
  }

  function place() {
    if (!tour.lesson) return;
    cancelAnimationFrame(tour.raf);
    tour.raf = requestAnimationFrame(() => {
      const t = tour.target && visible(tour.target) ? tour.target : null;
      const pw = pop.offsetWidth || 360, ph = pop.offsetHeight || 220, m = 14, W = innerWidth, H = innerHeight;
      if (!t) {
        spot.hidden = true;
        pop.style.left = Math.round((W - pw) / 2) + 'px'; pop.style.top = Math.round(Math.max(70, (H - ph) / 2)) + 'px'; pop.dataset.side = 'center';
        return;
      }
      const r = t.getBoundingClientRect(), pad = 6;
      const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad), w = Math.min(W - 8, r.right + pad) - x, h = Math.min(H - 8, r.bottom + pad) - y;
      Object.assign(spot.style, { left: x + 'px', top: y + 'px', width: Math.max(0, w) + 'px', height: Math.max(0, h) + 'px' });
      spot.dataset.practice = pop.dataset.practice; spot.hidden = false;
      const fits = { right: W - (x + w) - m >= pw, left: x - m >= pw, bottom: H - (y + h) - m >= ph, top: y - m >= ph };
      const side = ['right', 'left', 'bottom', 'top'].find(s => fits[s]) || 'inside';
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      let left, top;
      if (side === 'right') { left = x + w + m; top = clamp(y, 64, H - ph - 12); }
      else if (side === 'left') { left = x - m - pw; top = clamp(y, 64, H - ph - 12); }
      else if (side === 'bottom') { left = clamp(x, 12, W - pw - 12); top = y + h + m; }
      else if (side === 'top') { left = clamp(x, 12, W - pw - 12); top = y - m - ph; }
      else { left = clamp(x + w - pw - 16, 12, W - pw - 12); top = clamp(y + h - ph - 16, 64, H - ph - 12); }
      pop.style.left = Math.round(left) + 'px'; pop.style.top = Math.round(top) + 'px'; pop.dataset.side = side;
    });
  }
  // Só Esc é do tour (sai). As setas e as demais teclas continuam sendo da mesa.
  function onKey(e) { if (e.key === 'Escape' && tour.lesson) { stop(false); } }

  /* ---------- boas-vindas (0.50) ---------- */
  // Ao abrir a mesa aparece um cartão no canto (a mesa continua operável) apontando o tutorial. Ele volta a cada abertura
  // até o operador marcar "Não mostrar mais este aviso". Em testes automatizados (navegador controlado) só aparece com #boasvindas no endereço.
  const WELCOME = 'andromeda.boasvindas.v1';
  const welcomeOff = () => { try { return localStorage.getItem(WELCOME) === 'off'; } catch { return false; } };
  function showWelcome() {
    if (document.querySelector('.welcome-card')) return;
    const card = make('aside', 'welcome-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'welcomeTitle');
    card.innerHTML = '<strong id="welcomeTitle">Bem-vindo à Andrômeda Live</strong>' +
      '<p>Primeira vez por aqui? A <b>AJUDA</b>, na barra de cima, tem um tutorial interativo: lições curtas, de 2 a 4 minutos, feitas na própria mesa.</p>' +
      '<p>Abriu uma página pela barra de cima? <kbd>Esc</kbd> volta para a Operação.</p>' +
      '<label class="welcome-never"><input type="checkbox" id="welcomeNever"> Não mostrar mais este aviso</label>' +
      '<div class="welcome-actions"><button type="button" class="help-primary" id="welcomeLearn">Abrir o tutorial</button><button type="button" id="welcomeClose">Fechar</button></div>';
    const close = () => { if (card.querySelector('#welcomeNever').checked) { try { localStorage.setItem(WELCOME, 'off'); } catch { /* sem armazenamento */ } } card.remove(); };
    card.querySelector('#welcomeClose').onclick = close;
    card.querySelector('#welcomeLearn').onclick = () => { close(); helpTab.click(); openHelp('aprender'); };
    document.body.append(card);
  }
  if ((location.hash === '#boasvindas' || !navigator.webdriver) && !welcomeOff()) setTimeout(showWelcome, 1200);

  window.andromedaAjuda = { lessons: LESSONS, start: startLesson, stop: () => stop(false), next, back, open: openHelp, welcome: showWelcome, state: () => ({ lesson: tour.lesson?.id || null, step: tour.i, target: !!tour.target, done: { ...progress.done } }) };
})();
