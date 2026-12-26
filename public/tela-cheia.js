'use strict';
/*
 * Modo tela cheia da mesa (0.60, a pedido do dono): botão no topo, ao lado de PERSONALIZAR, que põe a mesa na tela inteira
 * (sem a barra do Windows nem a moldura da janela) e volta. F11 continua fazendo o mesmo quando não tem comando atribuído;
 * Esc também sai da tela cheia (regra do próprio sistema). O botão mostra o estado atual e acompanha F11 e Esc.
 */
(() => {
  const nav = document.querySelector('nav'); if (!nav) return;
  const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'telaCheiaNav'; btn.className = 'tc-nav';
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>TELA CHEIA</span>';
  const on = () => !!document.fullscreenElement;
  function paint() {
    const full = on(); btn.setAttribute('aria-pressed', String(full));
    btn.querySelector('span').textContent = full ? 'SAIR DA TELA CHEIA' : 'TELA CHEIA';
    btn.title = full ? 'Sair da tela cheia (Esc ou F11)' : 'Mesa na tela inteira, sem a barra do Windows (F11)';
    document.body.dataset.telaCheia = full ? 'on' : '';
  }
  btn.onclick = async () => {
    try { if (on()) await document.exitFullscreen(); else await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); }
    catch (e) { console.warn('tela cheia', e); }
    paint();
  };
  document.addEventListener('fullscreenchange', paint);
  // Depois de PERSONALIZAR, a ponta direita do menu (AULA e AJUDA continuam antes dele).
  const pers = document.getElementById('layoutNavButton');
  if (pers?.parentNode) pers.after(btn); else nav.append(btn);
  paint();
  window.andromedaTelaCheia = { toggle: () => btn.click(), isOn: on };
})();
