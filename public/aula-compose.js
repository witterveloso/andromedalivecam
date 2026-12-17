/*
 * GRAVAR AULA · geometria da composição (sem DOM, testável no Node).
 *
 * A aula é uma imagem 16:9 montada pela mesa: a tela do computador (slides, navegador, programa) e a câmera do professor.
 * Este módulo só calcula onde cada coisa fica e como ela anda de um layout para outro; quem desenha é aula.js.
 *
 *   const A = AndromedaAula;
 *   const s = A.normalize({ layout: 'diagonal', shape: 'redonda' });
 *   const l = A.layout(s, 1920, 1080, 16 / 9);          // { screen: {x,y,w,h,tilt,rot,radius,laptop,alpha}, cam: {x,y,w,h,r,alpha} }
 *   const mid = A.mix(antes, depois, A.ease(0.4));      // transição suave entre dois layouts
 *   const faixas = A.tiltStrips(l.screen, 96);          // tela girada em 3D (perspectiva), desenhada em faixas verticais
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.AndromedaAula = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LAYOUTS = [
    { id: 'canto', name: 'Slide + professor no canto', short: 'Slide + canto' },
    { id: 'tela', name: 'Só a tela', short: 'Só a tela' },
    { id: 'professor', name: 'Só o professor', short: 'Só professor' },
    { id: 'lado', name: 'Lado a lado', short: 'Lado a lado' },
    { id: 'diagonal', name: 'Tela na diagonal 3D', short: 'Diagonal 3D' },
    { id: 'notebook', name: 'Tela em notebook', short: 'Notebook' },
    { id: 'destaque', name: 'Professor em destaque', short: 'Professor grande' },
  ];
  const SHAPES = [['redonda', 'Redonda'], ['quadrada', 'Quadrada'], ['retangular', 'Retangular']];
  const CORNERS = [['nw', 'Em cima à esquerda'], ['ne', 'Em cima à direita'], ['sw', 'Embaixo à esquerda'], ['se', 'Embaixo à direita']];
  const BACKGROUNDS = [['marca', 'Gradiente Andromeda'], ['desfoque', 'Tela desfocada'], ['escuro', 'Azul escuro'], ['cor', 'Cor sólida']];
  // 0.55: "Controlar a tela" — o clique no monitor vira clique de verdade no slide/programa capturado (programa instalado no Windows).
  const CLICKS = [['controlar', 'Controlar a tela'], ['zoom', 'Zoom suave'], ['holofote', 'Holofote'], ['nada', 'Nada']];

  const DEFAULTS = {
    layout: 'canto', shape: 'redonda', corner: 'se', size: 22, radius: 18, border: 6, borderColor: '#6C4CFF', ring: true,
    shadow: true, mirror: false, camZoom: 100, background: 'marca', bgColor: '#0A0F1D', angle: 24, direction: 'esquerda',
    float: true, margin: 4, screenRadius: 2, nameOn: false, name: '', subtitle: '', clickAction: 'controlar', zoom: 2,
    countdown: 3, screenAudio: false, screenVolume: 70,
  };
  const has = (list, v) => list.some(x => (Array.isArray(x) ? x[0] : x.id) === v);
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const color = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, max);

  // Ajustes salvos (ou vindos de um campo) sempre voltam dentro dos limites: nada de NaN, cor inválida ou layout que não existe.
  function normalize(raw) {
    const r = raw && typeof raw === 'object' ? raw : {}, d = DEFAULTS;
    return {
      layout: has(LAYOUTS, r.layout) ? r.layout : d.layout,
      shape: has(SHAPES, r.shape) ? r.shape : d.shape,
      corner: has(CORNERS, r.corner) ? r.corner : d.corner,
      size: num(r.size, 10, 40, d.size),
      radius: num(r.radius, 0, 50, d.radius),
      border: num(r.border, 0, 20, d.border),
      borderColor: color(r.borderColor, d.borderColor),
      ring: r.ring === undefined ? d.ring : !!r.ring,
      shadow: r.shadow === undefined ? d.shadow : !!r.shadow,
      mirror: !!r.mirror,
      camZoom: num(r.camZoom, 100, 250, d.camZoom),
      background: has(BACKGROUNDS, r.background) ? r.background : d.background,
      bgColor: color(r.bgColor, d.bgColor),
      angle: num(r.angle, 5, 40, d.angle),
      direction: r.direction === 'direita' ? 'direita' : 'esquerda',
      float: r.float === undefined ? d.float : !!r.float,
      margin: num(r.margin, 0, 10, d.margin),
      screenRadius: num(r.screenRadius, 0, 6, d.screenRadius),
      nameOn: !!r.nameOn,
      name: text(r.name, 48),
      subtitle: text(r.subtitle, 64),
      clickAction: has(CLICKS, r.clickAction) ? r.clickAction : d.clickAction,
      zoom: num(r.zoom, 1.25, 4, d.zoom),
      countdown: [0, 3, 5, 10].includes(Number(r.countdown)) ? Number(r.countdown) : d.countdown,
      screenAudio: !!r.screenAudio,
      screenVolume: num(r.screenVolume, 0, 100, d.screenVolume),
    };
  }

  // Maior retângulo com a proporção `aspect` que cabe na caixa, centralizado.
  function contain(aspect, x, y, w, h) {
    const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
    let cw = w, ch = w / a; if (ch > h) { ch = h; cw = h * a; }
    return { x: x + (w - cw) / 2, y: y + (h - ch) / 2, w: cw, h: ch };
  }

  // Câmera do professor no formato escolhido. Redonda e quadrada: 1:1; retangular: 16:9. `r` é o raio dos cantos (redonda: metade).
  function camShape(s, w) {
    const h = s.shape === 'retangular' ? w * 9 / 16 : w;
    const r = s.shape === 'redonda' ? Math.min(w, h) / 2 : Math.min(w, h) * s.radius / 100;
    return { w, h, r };
  }
  function atCorner(corner, w, h, W, H, m) {
    return { x: corner[1] === 'w' ? m : W - m - w, y: corner[0] === 'n' ? m : H - m - h };
  }

  const NONE = { tilt: 0, rot: 0, laptop: 0 };

  // Onde ficam a tela e a câmera em cada layout. `screenAspect` é a proporção da tela capturada (16:9, 16:10, ultrawide…).
  function layout(raw, W, H, screenAspect) {
    const s = normalize(raw), m = Math.round(W * s.margin / 100), radius = W * s.screenRadius / 100;
    const cw = W * s.size / 100, cam = camShape(s, cw), corner = atCorner(s.corner, cam.w, cam.h, W, H, m);
    const full = contain(screenAspect, 0, 0, W, H);
    const cornerCam = { x: corner.x, y: corner.y, w: cam.w, h: cam.h, r: cam.r, alpha: 1 };
    const side = s.direction === 'direita' ? -1 : 1; // esquerda: a tela fica à esquerda, virada para o professor, que fica à direita
    switch (s.layout) {
      case 'tela':
        return { screen: { ...full, ...NONE, radius: 0, alpha: 1 }, cam: { ...cornerCam, x: corner.x + cam.w * .2, y: corner.y + cam.h * .2, w: cam.w * .6, h: cam.h * .6, r: cam.r * .6, alpha: 0 } };
      case 'professor': {
        const small = contain(screenAspect, W * .3, H * .3, W * .4, H * .4);
        return { screen: { ...small, ...NONE, radius, alpha: 0 }, cam: { x: 0, y: 0, w: W, h: H, r: 0, alpha: 1 } };
      }
      case 'lado': {
        const gap = Math.max(m, W * .02), colW = W * .3, scrBox = { x: m, y: m, w: W - colW - gap - 2 * m, h: H - 2 * m };
        const scr = contain(screenAspect, scrBox.x, scrBox.y, scrBox.w, scrBox.h);
        const cx = scr.x + scr.w + gap, avail = W - m - cx;
        let c;
        if (s.shape === 'redonda') { const d = Math.min(avail, H - 2 * m); c = { x: cx + (avail - d) / 2, y: (H - d) / 2, w: d, h: d, r: d / 2 }; }
        else { const h = Math.min(scr.h, H - 2 * m), w = Math.min(avail, s.shape === 'quadrada' ? h : avail); c = { x: cx + (avail - w) / 2, y: scr.y + (scr.h - h) / 2, w, h, r: Math.min(w, h) * s.radius / 100 }; }
        return { screen: { ...scr, ...NONE, radius, alpha: 1 }, cam: { ...c, alpha: 1 } };
      }
      case 'diagonal': {
        const sw = W * .64, scr = contain(screenAspect, 0, 0, sw, H * .72);
        const x = side > 0 ? W * .05 : W * .95 - scr.w, y = (H - scr.h) / 2 - H * .02;
        const c = camShape(s, Math.min(W * .3, cw * 1.35)), camX = side > 0 ? W - m - c.w - W * .02 : m + W * .02;
        return { screen: { x, y, w: scr.w, h: scr.h, tilt: side * s.angle, rot: -side * 3, laptop: 0, radius: 0, alpha: 1 }, cam: { x: camX, y: H * .5 - c.h * .38, w: c.w, h: c.h, r: c.r, alpha: 1 } };
      }
      case 'notebook': {
        // A tela entra no lugar do monitor de um notebook genérico (moldura e base desenhadas pela mesa).
        const scr = contain(screenAspect, W * .2, H * .1, W * .6, H * .66);
        return { screen: { ...scr, ...NONE, laptop: 1, radius: 0, alpha: 1 }, cam: cornerCam };
      }
      case 'destaque': {
        const big = s.shape === 'redonda' ? Math.min(W * .5, H - 2 * m) : W * .56, c = camShape(s, big);
        const ch = Math.min(c.h, H - 2 * m), cwid = s.shape === 'redonda' ? ch : c.w * ch / c.h;
        const camX = side > 0 ? W - m - cwid : m, scr = contain(screenAspect, side > 0 ? m : W - m - W * .36, m, W * .36, H * .4);
        return { screen: { ...scr, ...NONE, radius, alpha: 1 }, cam: { x: camX, y: (H - ch) / 2, w: cwid, h: ch, r: s.shape === 'redonda' ? ch / 2 : Math.min(cwid, ch) * s.radius / 100, alpha: 1 } };
      }
      default:
        return { screen: { ...full, ...NONE, radius: 0, alpha: 1 }, cam: cornerCam };
    }
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => { const x = Math.min(1, Math.max(0, t)); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  function mixBox(a, b, t) { const o = {}; for (const k of Object.keys(b)) o[k] = typeof b[k] === 'number' ? lerp(a?.[k] ?? b[k], b[k], t) : b[k]; return o; }
  // Mistura dois layouts (t de 0 a 1): a tela e a câmera deslizam e mudam de tamanho e formato juntas.
  function mix(a, b, t) { return { screen: mixBox(a?.screen, b.screen, t), cam: mixBox(a?.cam, b.cam, t) }; }

  // Tela girada no eixo vertical, com perspectiva. Devolve as faixas verticais (parte da imagem → lugar na saída) e os 4 cantos,
  // usados para a sombra. Ângulo positivo: o lado direito vai para o fundo (a tela "olha" para a direita).
  function tiltStrips(rect, n, perspective) {
    const count = Math.max(2, Math.round(n || 64)), th = (rect.tilt || 0) * Math.PI / 180, d = (perspective || 1.7) * rect.w;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const at = u => { const xr = (u - .5) * rect.w, z = xr * Math.sin(th), k = d / (d + z); return { x: cx + xr * Math.cos(th) * k, h: rect.h * k }; };
    const strips = [];
    for (let i = 0; i < count; i++) {
      const u0 = i / count, u1 = (i + 1) / count, a = at(u0), b = at(u1), h = (a.h + b.h) / 2;
      strips.push({ u0, u1, x: a.x, y: cy - h / 2, w: b.x - a.x, h });
    }
    const l = at(0), r = at(1);
    return { strips, corners: [[l.x, cy - l.h / 2], [r.x, cy - r.h / 2], [r.x, cy + r.h / 2], [l.x, cy + l.h / 2]] };
  }

  // Parte da imagem da tela que aparece com zoom `z` centrado em (u, v) (0 a 1), sem sair da imagem.
  function zoomCrop(u, v, z) {
    const k = Math.max(1, Number(z) || 1), w = 1 / k, h = 1 / k;
    const x = Math.min(1 - w, Math.max(0, u - w / 2)), y = Math.min(1 - h, Math.max(0, v - h / 2));
    return { x, y, w, h };
  }
  // Ponto clicado na aula (px, py em pixels da saída) → ponto da imagem da tela (u, v), ou null fora da tela.
  function screenPoint(px, py, rect, crop) {
    if (!rect || rect.alpha < .5) return null;
    const u = (px - rect.x) / rect.w, v = (py - rect.y) / rect.h;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const c = crop || { x: 0, y: 0, w: 1, h: 1 };
    return { u: c.x + u * c.w, v: c.y + v * c.h };
  }
  // Atalho 1…7, só o número (ou Ctrl+Alt+Shift+1…7 com outro programa na frente) → layout.
  const layoutForKey = key => LAYOUTS[Number(key) - 1]?.id || null;
  // 0.55: só o número, sem Alt. 1…7 = layouts, 8 = slide anterior, 9 = próximo slide, 0 = tirar zoom e holofote.
  const keyAction = key => { const k = String(key); return k === '0' ? 'limpar' : k === '8' ? 'anterior' : k === '9' ? 'proximo' : layoutForKey(k); };

  return { LAYOUTS, SHAPES, CORNERS, BACKGROUNDS, CLICKS, DEFAULTS, normalize, contain, camShape, layout, mix, ease, lerp, tiltStrips, zoomCrop, screenPoint, layoutForKey, keyAction };
});
