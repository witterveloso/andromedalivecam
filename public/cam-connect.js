'use strict';
/*
 * Andrômeda Live — como os celulares chegam à mesa (passo 1 dos convites).
 * Internet: Wi-Fi, 4G ou 5G de qualquer lugar pela conexão direta Andrômeda (o celular fala direto com o IP público desta mesa).
 * Rede local: mesmo Wi-Fi pelo IP do computador, funciona sem internet.
 * Endereço próprio: servidor da Rede Andrômeda da empresa, com domínio próprio.
 * 100% tecnologia Andrômeda: nenhum serviço de terceiros no caminho.
 */
(() => {
  const flow = $('.invite-flow'), step = flow?.querySelector('.step');
  if (!flow || !step) return;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const MODES = [
    ['internet', 'Internet · conexão direta', 'Wi-Fi, 4G ou 5G, de qualquer lugar, direto nesta mesa. Recomendado.'],
    ['lan', 'Rede local (IP)', 'Celular no mesmo Wi-Fi do computador. Funciona sem internet.'],
    ['gateway', 'Endereço próprio', 'Servidor da Rede Andrômeda da empresa, com domínio próprio.'],
  ];

  const title = step.querySelector('h4'); title.lastChild.textContent = 'Conexão das câmeras';
  const intro = flow.querySelector('.invite-head p');
  if (intro) intro.textContent = 'Escolha a câmera, toque em Gerar convite e aponte o celular para o QR code. Pronto: a imagem chega na mesa.';
  const urlField = $('#camPublicURL').closest('label'), save = $('#camSaveURL');

  const choices = make('div', 'link-modes'); choices.setAttribute('role', 'radiogroup'); choices.setAttribute('aria-label', 'Como os celulares se conectam');
  const radios = MODES.map(([id, name, text]) => {
    const label = make('label', 'link-mode'), input = make('input'), body = make('span');
    input.type = 'radio'; input.name = 'camLinkMode'; input.value = id;
    body.append(make('strong', '', name), make('small', '', text)); label.append(input, body); choices.append(label);
    // Rede local só abre a escolha do IP; a ativação é no botão. Os outros modos valem na hora.
    input.onchange = () => { if (!input.checked) return; pending = id; paint(); if (id !== 'lan') choose(id); };
    return input;
  });
  const detail = make('div', 'link-detail');
  const internet = make('p', 'link-note');
  const lanBox = make('div', 'link-lan'), ipLabel = make('label', '', 'IP deste computador na rede'), ip = make('select'), activate = make('button', '', 'Ativar rede local'), lanNote = make('p', 'link-note');
  ip.id = 'camLanAddress'; activate.type = 'button'; activate.id = 'camLanActivate'; ipLabel.append(ip); lanBox.append(ipLabel, activate, lanNote);
  const gatewayBox = make('div', 'link-gateway'); gatewayBox.append(urlField, save);
  detail.append(internet, lanBox, gatewayBox);
  // Rede Andrômeda: o caminho simples. Com a chave, a câmera chega de qualquer rede (Wi-Fi, 4G, 5G, mesma rede ou não), sem roteador.
  const simple = make('div', 'net-simple'); simple.id = 'redeAndromeda';
  const simpleState = make('p', 'net-simple-state'), keyRow = make('div', 'net-key'), keyInput = make('input'), keySave = make('button', '', 'Ligar'), keyNote = make('p', 'link-note'), keyToggle = make('button', 'net-key-toggle', 'Trocar a chave');
  keyInput.id = 'redeKey'; keyInput.type = 'password'; keyInput.autocomplete = 'off'; keyInput.spellcheck = false; keyInput.placeholder = 'Cole aqui a chave da Rede Andrômeda (começa com AR1.)';
  keySave.type = 'button'; keySave.id = 'redeKeySave'; keyToggle.type = 'button';
  keyRow.append(keyInput, keySave); simple.append(simpleState, keyRow, keyNote, keyToggle);
  const advanced = make('details', 'net-advanced'), advSummary = make('summary', '', 'Opções avançadas de rede');
  advanced.append(advSummary, choices, detail);
  step.replaceChildren(title, simple, advanced);
  let rede = null, keyOpen = false;
  function paintRede() {
    const v6 = state?.turn?.v6 && state.direct?.public?.includes('[') ? state.turn.v6 : null; // endereço público da mesa é o IPv6
    // IPv6 sem confirmação do roteador não vira o convite (o link do Wi-Fi continua valendo): a tela mostra "Pronto no Wi-Fi".
    const on = !!rede?.configured, direct = !on && !!state?.direct?.public && state?.mode === 'internet' && !(v6 && !v6.open);
    simple.dataset.tone = (on || direct) && simple.dataset.fw !== 'blocked' ? 'ok' : 'warn';
    // Sem servidor nenhum: o roteador abriu as portas (UPnP) e o celular no 4G/5G chega direto nesta mesa.
    const both = on && !!state?.direct?.public && state?.direct?.confirmed && state?.mode === 'internet';
    simpleState.textContent = both ? 'Pronto: Wi-Fi, 4G e 5G, sem aviso no celular. A imagem vai direto para esta mesa; o Servidor Andrômeda só apresenta o celular à mesa.'
      : on ? 'Pronto. As câmeras conectam de qualquer lugar: Wi-Fi, 4G ou 5G, na mesma rede ou não. Nada para configurar.'
      : direct ? 'Pronto, direto nesta mesa (sem servidor): Wi-Fi, 4G e 5G' + (v6 ? ' pelo IPv6' : '') + '. Na 1ª vez, o celular mostra "Sua conexão não é particular": toque em Avançadas → Continuar. Com o Servidor Andrômeda no ar, esse aviso some.'
      : 'Pronto no Wi-Fi desta mesa. Na 1ª vez, o celular mostra "Sua conexão não é particular": toque em Avançadas → Continuar. Para o 4G/5G: ligue o UPnP no roteador (ou no modem, se houver dois) ou use o Servidor Andrômeda.';
    if (simple.dataset.fw === 'blocked') simpleState.textContent = 'O firewall do Windows está bloqueando as câmeras neste computador. Toque em "Liberar no firewall do Windows" abaixo (uma vez só).';
    keyRow.hidden = (on || direct) && !keyOpen; keyToggle.hidden = !(on || direct) || keyOpen; keyToggle.textContent = on ? (rede.source === 'padrao' ? 'Usar outro servidor (chave)' : 'Trocar a chave') : 'Usar a Rede Andrômeda (chave)';
    keyNote.textContent = rede?.error ? rede.error : on ? 'Servidor Andrômeda ' + rede.origin.replace(/^https?:\/\//, '') + (rede.source === 'padrao' ? ' (automático)' : rede.source === 'operador' ? '' : ' (configurado pela empresa)') : direct ? 'Endereço da mesa: ' + state.direct.public.replace(/^https:\/\//, '') : 'A chave vem do responsável técnico da empresa (Servidor Andrômeda).';
    keyNote.dataset.tone = rede?.error ? 'warn' : '';
  }
  keyToggle.onclick = () => { keyOpen = true; paintRede(); keyInput.focus(); };
  simple.addEventListener('fw', () => paintRede());
  keySave.onclick = async () => {
    keySave.disabled = true;
    try {
      const s = await (await fetch('/api/session')).json();
      const r = await fetch('/api/rede', { method: 'POST', headers: { 'X-Andromeda-Token': s.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ key: keyInput.value }) });
      const out = await r.json(); if (!r.ok || out.error) throw Error(out.error || 'Não foi possível ligar a Rede Andrômeda.');
      rede = out; keyOpen = false; keyInput.value = ''; setupMessage(out.configured ? 'Rede Andrômeda ligada. Gere os convites: as câmeras conectam de qualquer rede.' : 'Rede Andrômeda desligada.');
    } catch (e) { rede = { ...(rede || {}), error: e.message }; }
    finally { keySave.disabled = false; paintRede(); }
  };
  keyInput.onkeydown = e => { if (e.key === 'Enter') keySave.click(); };

  let state = null, busy = false, pending = null;
  function paint() {
    if (!state) return;
    const cloud = state.mode === 'cloud', shown = pending || state.mode;
    choices.hidden = cloud;
    for (const r of radios) { r.checked = r.value === shown; r.disabled = busy; }
    internet.hidden = shown !== 'internet' && !cloud; lanBox.hidden = shown !== 'lan'; gatewayBox.hidden = shown !== 'gateway';
    if (cloud) internet.textContent = 'Gateway público configurado (mesa-cloud.env). Os convites usam esse endereço.';
    else if (state.mode === 'internet') {
      const t = state.turn || {}, d = state.direct || {}, mobile = t.provider === 'env' || !!d.public || !!state.company;
      const checking = !mobile && !!(t.own || t).ready && !(t.own || t).router;
      // Uma frase só: o que o operador precisa saber para mandar o link.
      internet.textContent = d.public ? 'Pronto: conexão direta Andrômeda em ' + d.public + ' (Wi-Fi, 4G e 5G). Na 1ª vez, o celular avisa que o certificado é da própria mesa: toque em Avançado → Continuar (iPhone: Mostrar detalhes → visitar este site).'
        : state.company ? 'Pronto: pelo servidor da Rede Andrômeda da empresa (Wi-Fi, 4G e 5G).'
        : checking ? 'Pronto no Wi-Fi da mesa. Abrindo as portas no roteador para o 4G/5G…'
        : 'Conexão direta: pronta no Wi-Fi da mesa. Para o 4G/5G sem a Rede Andrômeda, o roteador precisa abrir as portas (Rede móvel, abaixo).';
      internet.dataset.tone = mobile || checking ? 'ok' : 'warn';
      // Sem a Rede Andrômeda, o roteador fica nas opções avançadas: só quem quiser a conexão direta mexe nisso.
    }
    const current = ip.value;
    ip.replaceChildren(...(state.lanAddresses || []).map(a => new Option(a.address + ' · ' + a.name + (a.vpn ? ' (VPN)' : ''), a.address)));
    ip.value = state.lan ? state.lan.origin.replace(/^https:\/\/|:\d+$/g, '') : current || ip.value;
    if (!ip.options.length) { ip.add(new Option('Nenhuma rede encontrada', '')); ip.disabled = true; } else ip.disabled = busy;
    activate.disabled = busy || !ip.value;
    activate.textContent = state.lan ? 'Trocar IP' : 'Ativar rede local';
    lanNote.textContent = state.lan
      ? 'Ativo em ' + state.lan.origin + '. No primeiro acesso o celular avisa que a conexão não é particular: no Android toque em Avançado → Continuar; no iPhone, Mostrar detalhes → visitar este site. Se o Windows perguntar, permita o Andrômeda Live em redes privadas.'
      : 'Escolha o IP do Wi-Fi ou do cabo e ative. O celular precisa estar na mesma rede.';
    lanNote.dataset.tone = state.lan ? 'ok' : '';
  }
  async function choose(mode, address) {
    busy = true; paint();
    try { state = await camAPI('mode', { mode, address }); setupMessage(mode === 'internet' ? 'Modo internet ativo. Gere um convite para cada câmera.' : mode === 'lan' ? 'Rede local ativa em ' + state.lan.origin + '. Gere os convites.' : 'Informe o endereço HTTPS do gateway e salve.'); }
    catch (e) { setupMessage(e.message); await refresh(); }
    finally { busy = false; pending = null; paint(); }
  }
  activate.onclick = () => choose('lan', ip.value);
  async function refresh() {
    try { const r = await fetch('/api/cam/status', { cache: 'no-store' }); if (r.ok) { const s = await r.json(); state = s.mode ? s : { ...s, mode: 'cloud' }; if (s.rede) rede = { ...s.rede, error: rede?.error && !s.rede.configured ? rede.error : s.rede.error }; paint(); paintRede(); } } catch { /* serviço fechado */ }
  }
  setInterval(() => { if (!document.hidden && !flow.closest('[hidden]')) refresh(); }, 5000);
  refresh();
})();

/*
 * Rede móvel (4G/5G): conexão direta Andrômeda. 100% tecnologia Andrômeda, sem terceiros.
 * O celular no 4G/5G chega ao IP público desta mesa: o roteador abre sozinho (UPnP/NAT-PMP) a porta do app da câmera
 * (HTTPS) e a da retransmissão Andrômeda (STUN/TURN). Esta caixa mostra se deu certo e, se não, o que fazer no roteador.
 */
(() => {
  const flow = $('.invite-flow'), step = flow?.querySelector('.step'); if (!step) return;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const box = make('details', 'turn-box'); box.id = 'turnBox';
  box.innerHTML = '<summary><strong>Rede móvel (4G/5G)</strong><span id="turnState" class="turn-state">verificando…</span></summary>' +
    '<p class="link-note turn-paths" id="turnPaths" role="status"></p>' +
    '<div class="turn-andromeda"><p class="link-note" id="turnOwnInfo"></p></div>' +
    '<div class="turn-fw" hidden><p class="link-note" id="turnFirewall" role="status"></p><button type="button" id="fwFix">Liberar no firewall do Windows</button></div>' +
    '<div class="turn-manual" id="turnManual"><strong>Roteador sem UPnP? Faça em 3 passos (uma vez só)</strong>' +
    '<ol class="turn-steps"><li>No painel do roteador (em geral 192.168.0.1 ou 192.168.1.1), abra <b>Redirecionamento de portas</b> (Port Forwarding) e encaminhe para o IP <b id="turnLanIp">deste computador</b>: <b id="turnPortList">as portas</b>.</li>' +
    '<li>Descubra o <b>IP público</b> da sua internet (aparece no painel do roteador, na tela de status/WAN) ou use o nome fixo do seu endereço, se tiver. IP começando em 100.64 a 100.127 é de operadora (CGNAT) e não serve.</li>' +
    '<li>Digite abaixo e toque em <b>Salvar e verificar</b>. Os convites passam a apontar para esse endereço, no 4G, no 5G e no Wi-Fi.</li></ol>' +
    '<div class="turn-manual-row"><input id="turnHost" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="IP público ou nome fixo (ex.: 189.12.34.56)" aria-label="Endereço público da mesa"><button type="button" id="turnHostSave">Salvar e verificar</button><button type="button" id="turnHostClear" hidden>Remover</button></div>' +
    '<p class="link-note" id="turnHostNote" role="status"></p></div>' +
    '<div class="turn-actions"><button type="button" id="turnSave">Testar o roteador de novo</button><span id="turnMessage" class="link-note" role="status"></span></div>';
  (step.querySelector('.net-advanced') || step).append(box);
  const q = s => box.querySelector(s);
  function paint(s) {
    const state = q('#turnState');
    if (s.provider === 'env') { state.textContent = 'endereço próprio'; state.dataset.tone = 'ok'; box.hidden = true; return; }
    const o = s.own || s, r = o.router, paths = s.paths || [], mobile = !!s.mobile;
    const ports = (o.port || 3478) + ' UDP e TCP' + (o.directPort ? ' e ' + o.directPort + ' TCP' : '');
    state.textContent = mobile ? '4G/5G pronto' : !o.ready ? 'com problema' : !r ? 'conferindo…' : 'roteador fechado';
    state.dataset.tone = mobile ? 'ok' : !o.ready ? 'error' : 'warn';
    q('#turnPaths').textContent = mobile ? 'Ligado: ' + paths.join(' + ') + '. A imagem vai do celular direto para esta mesa, sem servidores de terceiros.'
      : 'O 4G/5G ainda não chega nesta mesa. No Wi-Fi da mesa já funciona.';
    q('#turnPaths').dataset.tone = mobile ? 'ok' : 'warn';
    q('#turnOwnInfo').textContent = !o.ready ? 'A Rede Andrômeda desta mesa não iniciou: ' + (o.error || 'porta ocupada') + '.'
      : r?.reachable ? (r.direct ? 'Computador ligado direto na internet: IP público ' + r.externalIP + '.' : 'Portas ' + ports + ' abertas no roteador' + (r.via ? ' (' + r.via + ')' : '') + '. IP público ' + r.externalIP + '.')
      : !r ? 'Pedindo ao roteador para abrir as portas…'
      : r.direct || /CGNAT/i.test(r.error || '') || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(r.externalIP || '') ? 'A internet desta mesa usa endereço compartilhado da operadora (CGNAT): de fora não há caminho até ela. Peça à operadora um IP público (IP fixo/IP real) ou use o servidor da Rede Andrômeda da empresa.'
      : r.levels === 2 || /dois roteadores/.test(r.error || '') ? 'Há dois roteadores (Mesh + modem): ative o UPnP no modem ou ponha o Mesh em modo ponte. A mesa tenta de novo sozinha a cada minuto.'
      : 'O roteador não abriu as portas (UPnP/NAT-PMP desligado). Ligue o UPnP no roteador, ou encaminhe as portas ' + ports + ' para ' + (o.lan || 'este computador') + '. A mesa tenta de novo sozinha a cada minuto.';
    // Passo a passo manual: só aparece quando o roteador não abriu as portas sozinho (e o computador está atrás de um roteador).
    const man = o.manual, needsManual = !!o.ready && !(r?.reachable && !man?.active) && !(r?.direct), manualWrap = q('#turnManual');
    manualWrap.hidden = !(needsManual || man);
    q('#turnLanIp').textContent = o.lan || 'deste computador'; q('#turnPortList').textContent = ports;
    if (document.activeElement !== q('#turnHost')) q('#turnHost').value = man?.host || ''; q('#turnHostClear').hidden = !man;
    q('#turnHostNote').textContent = !man ? '' : man.check?.ok ? 'Pronto: a porta responde em ' + man.host + '. Gere os convites e teste com o celular no 4G/5G.'
      : 'Salvo: ' + man.host + '. A porta ainda não foi confirmada: alguns roteadores não deixam a própria rede testar o endereço público. Teste com o celular no 4G/5G; se não abrir, confira o redirecionamento das portas ' + ports + '.';
    q('#turnHostNote').dataset.tone = man?.check?.ok ? 'ok' : 'warn';
    if (!mobile && r && !box.dataset.opened) { box.open = true; box.dataset.opened = '1'; }
  }
  async function refresh() { try { const r = await fetch('/api/turn', { cache: 'no-store' }); if (r.ok) paint(await r.json()); else box.hidden = true; } catch { box.hidden = true; } paintFirewall(); }
  // Firewall do Windows: em computador novo (ou rede nova marcada como "Pública"), ele pode bloquear as câmeras sem aviso.
  async function paintFirewall(st) {
    try { st = st || await (await fetch('/api/firewall', { cache: 'no-store' })).json(); } catch { return; }
    const wrap = q('.turn-fw'), note = q('#turnFirewall'), btn = q('#fwFix');
    if (!st.supported) { wrap.hidden = true; return; }
    // Só aparece quando o firewall atrapalha; liberado, não há nada a dizer.
    wrap.hidden = !!st.allowed || st.unknown; note.textContent = st.allowed ? '' : 'O firewall do Windows está bloqueando as câmeras.'; note.dataset.tone = 'warn'; btn.hidden = !!st.allowed;
    // Firewall bloqueando é a causa nº 1 de "a câmera não chega nem pelo Wi-Fi" num computador novo: o aviso e o botão sobem para o
    // quadro principal da conexão (fora das opções avançadas).
    const main = document.querySelector('#redeAndromeda'), blocked = !st.allowed && !st.unknown;
    if (main) { if (blocked && wrap.parentElement !== main) main.append(wrap); main.dataset.fw = blocked ? 'blocked' : ''; main.dispatchEvent(new Event('fw')); }
  }
  q('#fwFix').onclick = async () => {
    const btn = q('#fwFix'), note = q('#turnFirewall'); btn.disabled = true; note.textContent = 'Confirme no aviso do Windows (pede permissão de administrador uma vez)…';
    try {
      const session = liveTx.session || await (await fetch('/api/session')).json();
      const out = await (await fetch('/api/firewall/fix', { method: 'POST', headers: { 'X-Andromeda-Token': session.token } })).json();
      if (out.status) paintFirewall(out.status); if (!out.ok) note.textContent = out.error || 'Não foi possível liberar.'; else note.textContent = 'Liberado: as câmeras chegam à mesa em qualquer rede (Wi-Fi, cabo, pública ou privada).';
      note.dataset.tone = out.ok ? 'ok' : 'warn';
    } catch (e) { note.textContent = e.message; } finally { btn.disabled = false; }
  };
  // Testar de novo: a mesa pede outra vez ao roteador para abrir as portas (ex.: o UPnP acabou de ser ligado).
  q('#turnSave').onclick = async () => {
    const button = q('#turnSave'); button.disabled = true; q('#turnMessage').textContent = 'Pedindo ao roteador…';
    try {
      const session = liveTx.session || await (await fetch('/api/session')).json();
      const r = await fetch('/api/turn', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': session.token }, body: JSON.stringify({ provider: 'andromeda' }) });
      const out = await r.json(); if (!r.ok) throw Error(out.error || 'Não foi possível testar.'); paint(out);
      q('#turnMessage').textContent = out.mobile ? 'Pronto: o 4G/5G chega nesta mesa. Gere os convites (os de antes continuam valendo).' : 'O roteador ainda não abriu as portas. Veja a orientação acima.';
    } catch (e) { q('#turnMessage').textContent = e.message; }
    finally { button.disabled = false; }
  };
  async function saveHost(value) {
    const btn = q('#turnHostSave'); btn.disabled = true; q('#turnHostNote').textContent = 'Verificando…';
    try {
      const session = liveTx.session || await (await fetch('/api/session')).json();
      const r = await fetch('/api/turn', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Andromeda-Token': session.token }, body: JSON.stringify({ provider: 'andromeda', publicHost: value }) });
      const out = await r.json(); if (!r.ok) throw Error(out.error || 'Não foi possível salvar.'); paint(out);
    } catch (e) { q('#turnHostNote').textContent = e.message; q('#turnHostNote').dataset.tone = 'warn'; } finally { btn.disabled = false; }
  }
  q('#turnHostSave').onclick = () => saveHost(q('#turnHost').value);
  q('#turnHostClear').onclick = () => { q('#turnHost').value = ''; saveHost(''); };
  q('#turnHost').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') saveHost(q('#turnHost').value); });
  setInterval(() => { if (!document.hidden && !flow.closest('[hidden]')) refresh(); }, 15000);
  refresh();
})();
