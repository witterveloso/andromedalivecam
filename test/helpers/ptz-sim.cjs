'use strict';
// PTZ simulada para o tracking (0.58): a câmera gira e dá zoom (SimPtz do núcleo), a imagem chega com o atraso do RTSP, a detecção
// leva o seu tempo e erra um pouco, a câmera informa a posição algumas vezes por segundo. O alvo anda no mundo, em graus.
const { PtzTracker, SimPtz, PtzMetrics, groupOf } = require('../../public/tracking-core.js');

function simulatePtz({ subject, others = () => [], seconds = 30, tracker = {}, cam = {}, dVid = 0.35, tDet = 0.06, detHz = 8, fbHz = 8, tickHz = 20, noise = 0.006, miss = 0, step = 0.005, seed = 11, onAir = () => false, feedback = true }) {
  let rs = seed; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647 - 0.5;
  const sim = new SimPtz(cam), trk = new PtzTracker({ latency: dVid + tDet, hfovWide: sim.o.hfovWide, zoomMax: sim.o.zoomMax, unitsPerDeg: sim.o.unitsPerDeg, degPerSec: 100, ...tracker });
  const metrics = new PtzMetrics(), frames = [], trace = [], recalls = [], cmds = [];
  let nextFrame = 0, nextDet = 0, nextFb = 0, nextTick = 0, pendingDet = null;
  const viewOf = s => { const hf = sim.hfov(), vf = sim.vfov(); return { x: 0.5 + (s.x - sim.th) / hf, y: 0.5 - (s.y - sim.ph) / vf, h: s.h / vf, w: s.h * 0.75 / hf }; };
  for (let t = 0; t <= seconds; t += step) {
    sim.step(step, t);
    if (t >= nextFrame) { nextFrame += 1 / 30; const people = [subject(t), ...others(t)].filter(Boolean).map(viewOf); frames.push({ arrive: t + dVid, people }); }
    while (frames.length > 1 && frames[1].arrive <= t) frames.shift();
    if (pendingDet && t >= pendingDet.at) { const d = pendingDet; pendingDet = null; const sub = d.dets[0] || null; trk.observe(sub, t, groupOf(d.dets, sub)); }
    if (t >= nextDet && !pendingDet && frames.length && frames[0].arrive <= t) {
      nextDet += 1 / detHz;
      const dets = frames[0].people.filter(p => p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98 && rnd() + 0.5 >= miss).map(p => ({ cx: p.x + rnd() * noise, cy: p.y + rnd() * noise, w: p.w, h: p.h * (1 + rnd() * 0.05), kind: 'face' }));
      pendingDet = { at: t + tDet, dets };
    }
    if (feedback && t >= nextFb) { nextFb += 1 / fbHz; trk.feedback(sim.position(), t); }
    if (t >= nextTick) {
      nextTick += 1 / tickHz; trk.options.onAir = onAir(t);
      const out = trk.tick(t); sim.command(out, t); cmds.push({ t, ...out });
      if (out.recall !== undefined) recalls.push({ t, n: out.recall });
      const s = subject(t), v = s ? viewOf(s) : null; metrics.add(t, out, trk.options.latency, v);
      trace.push({ t, view: v, th: sim.th, ph: sim.ph, z: sim.z, state: out.state, cmd: { pan: out.pan, tilt: out.tilt, zoom: out.zoom } });
    }
  }
  return { sim, trk, trace, metrics: metrics.summary(), recalls, cmds };
}

module.exports = { simulatePtz };
