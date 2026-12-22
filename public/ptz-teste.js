'use strict';
/*
 * MODO TESTE DO TRACKING COM A PTZ (0.57), sem evento ao vivo e sem câmera.
 *
 * O operador escolhe um arquivo de vídeo gravado (um culto, um ensaio). O vídeo inteiro faz o papel do palco; uma PTZ
 * SIMULADA vê só um recorte dele, que gira e dá zoom conforme o tracking manda, com o atraso de imagem escolhido (como o
 * do RTSP). A detecção é a mesma do tracking de verdade, rodando neste computador. A tela mostra quantas vezes a câmera
 * perdeu a pessoa, quanto balançou (trocas de sentido do giro por minuto) e o atraso médio. Bom para testar as situações
 * de igreja: luz fraca, roupa escura, pessoa passando atrás do púlpito, duas pessoas no palco e o telão mostrando gente.
 */
(() => {
  const Core = window.andromedaTrackingCore, T = window.andromedaTracking; if (!Core || !T) return;
  const dlg = document.createElement('dialog'); dlg.className = 'ptz-test'; dlg.setAttribute('aria-label', 'Modo teste do tracking com a PTZ');
  dlg.innerHTML = '<div class="ptz-test-head"><b>Modo teste · tracking com a PTZ simulada</b><button type="button" class="ptz-test-close" aria-label="Fechar">×</button></div>' +
    '<div class="ptz-test-bar"><label>Vídeo gravado<input type="file" accept="video/*" id="ptzTestFile"></label>' +
    '<label>Seguir<select id="ptzTestTarget"><option value="face">Rosto</option><option value="person">Pessoa (corpo)</option><option value="motion">Movimento</option></select></label>' +
    '<label>Enquadramento<select id="ptzTestFrame"></select></label><label>Movimento<select id="ptzTestSpeed"></select></label>' +
    '<label>Atraso da imagem<select id="ptzTestDelay"><option value="0.3">0,3 s</option><option value="0.5" selected>0,5 s</option><option value="0.8">0,8 s</option></select></label>' +
    '<label class="ptz-test-air"><input type="checkbox" id="ptzTestAir"> Simular NO AR</label><button type="button" id="ptzTestRun" disabled>▶ Iniciar</button><button type="button" id="ptzTestReset" disabled>Recomeçar</button></div>' +
    '<div class="ptz-test-views"><figure><figcaption>Palco inteiro (vídeo) e o recorte da PTZ</figcaption><canvas id="ptzTestWide" width="640" height="360"></canvas></figure>' +
    '<figure><figcaption>O que a PTZ mostra</figcaption><canvas id="ptzTestCam" width="640" height="360"></canvas></figure></div>' +
    '<div class="ptz-test-stats" role="status"><span>Perdeu a pessoa <b id="ptzTestLoss">0</b> vez(es)</span><span>Balanço <b id="ptzTestSway">0</b> troca(s) de sentido/min</span><span>Atraso médio <b id="ptzTestLat">—</b></span><span>Estado <b id="ptzTestState">—</b></span></div>' +
    '<small class="ptz-test-note">Os ajustes de enquadramento e movimento começam iguais aos do tracking desta câmera. Nada é enviado a câmera nenhuma.</small>';
  document.body.append(dlg);
  const $ = s => dlg.querySelector(s);
  for (const [id, f] of Object.entries(Core.PTZ_FRAMES)) $('#ptzTestFrame').add(new Option(f.label, id));
  for (const [id, f] of Object.entries(Core.PTZ_SPEEDS)) $('#ptzTestSpeed').add(new Option(f.label, id));
  const video = document.createElement('video'); video.muted = true; video.loop = true; video.playsInline = true;
  const wide = $('#ptzTestWide'), wctx = wide.getContext('2d'), cam = $('#ptzTestCam'), cctx = cam.getContext('2d', { willReadFrequently: true });
  const grab = document.createElement('canvas'); grab.width = 96; grab.height = 54; const gctx = grab.getContext('2d', { willReadFrequently: true });
  let sim = null, trk = null, metrics = null, running = false, timer = null, busy = false, lastDet = 0, lastFb = 0, rects = [], dets = [], subject = null, last = null, url = null, slot = 0, motion = null, detMs = 60, prevT = null;

  function build() {
    sim = new Core.SimPtz({ worldW: 100, hfovWide: 50, zoomMax: 4, cmdDelay: 0.06 });
    trk = new Core.PtzTracker({ frame: $('#ptzTestFrame').value, speed: $('#ptzTestSpeed').value, comfort: T.config(slot).comfort || 'media', latency: Number($('#ptzTestDelay').value) + detMs / 1000, hfovWide: 50, zoomMax: 4, unitsPerDeg: sim.o.unitsPerDeg, lostPreset: null });
    metrics = new Core.PtzMetrics(); rects = []; dets = []; subject = null; last = null; motion = new Core.MotionDetector(96, 54); prevT = null; paintStats('—');
  }
  function paintStats(state) { const m = metrics?.summary() || {}; $('#ptzTestLoss').textContent = String(m.losses ?? 0); $('#ptzTestSway').textContent = String(m.swayPerMin ?? 0).replace('.', ','); $('#ptzTestLat').textContent = m.latency ? m.latency.toFixed(2).replace('.', ',') + ' s' : '—'; $('#ptzTestState').textContent = { track: 'seguindo', lost: 'perdeu a pessoa', search: 'procurando', hold: 'pausado' }[state] || state; }
  // O recorte que a PTZ mostra agora é o de "atraso" segundos atrás (a imagem chega atrasada, como no RTSP).
  const rectAt = t => { const d = Number($('#ptzTestDelay').value); let r = rects[0]?.r || sim.rect(); for (const x of rects) { if (x.t <= t - d) r = x.r; else break; } return r; };
  async function frame() {
    if (!running || video.readyState < 2) return;
    const t = performance.now() / 1000, dt = prevT === null ? 0.04 : Math.min(0.2, t - prevT); prevT = t;
    sim.step(dt, t); rects.push({ t, r: sim.rect() }); while (rects.length > 2 && t - rects[1].t > 2) rects.shift();
    const W = video.videoWidth, H = video.videoHeight, r = rectAt(t);
    cctx.drawImage(video, r.x * W, r.y * H, r.w * W, r.h * H, 0, 0, cam.width, cam.height);
    wctx.drawImage(video, 0, 0, wide.width, wide.height); const now = sim.rect();
    wctx.strokeStyle = '#ff3b6b'; wctx.lineWidth = 2; wctx.strokeRect(now.x * wide.width, now.y * wide.height, now.w * wide.width, now.h * wide.height);
    if (t - lastFb > 0.125) { lastFb = t; trk.feedback(sim.position(), t); }
    if (!busy && t - lastDet > 0.11) {
      busy = true; lastDet = t; const kind = $('#ptzTestTarget').value, t0 = performance.now();
      (async () => {
        if (kind === 'motion') { gctx.drawImage(cam, 0, 0, 96, 54); const px = gctx.getImageData(0, 0, 96, 54).data, gray = new Uint8Array(96 * 54); for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8; const d = motion.update(gray); return d ? [d] : []; }
        return T.detectOn(cam, kind, $('#ptzTestFrame').value);
      })().then(list => {
        detMs = detMs * 0.7 + (performance.now() - t0) * 0.3; trk.options.latency = Number($('#ptzTestDelay').value) + detMs / 1000;
        dets = list; subject = Core.pickSubject(dets, last); if (subject) last = { cx: subject.cx, cy: subject.cy };
        trk.observe(subject, performance.now() / 1000, Core.groupOf(dets, subject));
      }).catch(e => { $('#ptzTestState').textContent = 'erro: ' + (e?.message || e); stop(); }).finally(() => { busy = false; });
    }
    trk.options.onAir = $('#ptzTestAir').checked;
    const out = trk.tick(t); sim.command(out, t); metrics.add(t, out, trk.options.latency, null);
    cctx.lineWidth = 2; for (const d of dets) { cctx.strokeStyle = d === subject ? '#ff3b6b' : 'rgba(255,255,255,.6)'; cctx.strokeRect((d.cx - d.w / 2) * cam.width, (d.cy - d.h / 2) * cam.height, d.w * cam.width, d.h * cam.height); }
    paintStats(out.state);
  }
  function start() { if (!sim) build(); running = true; video.play().catch(() => {}); clearInterval(timer); timer = setInterval(frame, 40); $('#ptzTestRun').textContent = '❚❚ Pausar'; }
  function stop() { running = false; clearInterval(timer); video.pause(); $('#ptzTestRun').textContent = '▶ Iniciar'; }
  $('#ptzTestFile').onchange = e => { const f = e.target.files?.[0]; if (!f) return; stop(); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(f); video.src = url; video.load(); build(); $('#ptzTestRun').disabled = $('#ptzTestReset').disabled = false; video.onloadeddata = () => { wctx.drawImage(video, 0, 0, wide.width, wide.height); }; };
  $('#ptzTestRun').onclick = () => (running ? stop() : start());
  $('#ptzTestReset').onclick = () => { const was = running; stop(); video.currentTime = 0; build(); if (was) start(); };
  for (const id of ['#ptzTestFrame', '#ptzTestSpeed']) $(id).onchange = () => { if (trk) { trk.options.frame = $('#ptzTestFrame').value; trk.options.speed = $('#ptzTestSpeed').value; } };
  $('#ptzTestTarget').onchange = () => { trk?.reset(); last = null; motion?.reset(); };
  const close = () => { stop(); dlg.close(); };
  $('.ptz-test-close').onclick = close; dlg.addEventListener('close', stop);
  for (const type of ['keydown', 'pointerdown']) dlg.addEventListener(type, e => e.stopPropagation());
  window.andromedaPtzTest = {
    open(i) { slot = i ?? 0; const c = T.config(slot); $('#ptzTestTarget').value = ['face', 'person', 'motion'].includes(c.target) ? c.target : 'face'; $('#ptzTestFrame').value = c.ptzFrame || 'medio'; $('#ptzTestSpeed').value = c.speed || 'normal'; if (!dlg.open) dlg.showModal(); if (sim) build(); },
    close, state: () => ({ running, metrics: metrics?.summary() || null, rect: sim?.rect() || null }),
  };
})();
