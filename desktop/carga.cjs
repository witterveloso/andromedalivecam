'use strict';
/* Andrômeda Live — prioridade e raio-X do computador (0.61).
 *
 * Auditoria de 26/12: a mesma mesa, as mesmas cenas e o mesmo notebook que transmitiram 1h30 perfeitas de manhã ficaram travando
 * à tarde (tela parada 4 a 12 s a cada 15 s, codificador caindo para 13 q/s). As etapas da mesa levavam 1 a 5 ms: quem ocupava o
 * computador era outro programa, e a auditoria não tinha como dizer qual.
 *
 * Duas respostas, as mesmas dos programas de transmissão profissionais:
 *  1. Prioridade: os processos da mesa (janela, placa de vídeo, serviço) rodam "acima do normal" no Windows (o "Prioridade do
 *     processo" do OBS). Quando outro programa disputa o processador, quem cede é ele, não a live. Acima do normal, e não "alta":
 *     "alta" pode tirar o fôlego do som e do próprio sistema.
 *  2. Raio-X: durante a live, a cada 15 s mede o processador inteiro, quanto é da mesa e quanto é dos outros programas, e se o
 *     notebook está na bateria. Vai à auditoria a cada minuto; outros programas pesando ou a bateria viram aviso na hora.
 */
const ABOVE = 'PRIORITY_ABOVE_NORMAL';
const TYPES = new Set(['Browser', 'GPU', 'Tab', 'Utility']);

function createLoadMonitor({ os = require('node:os'), metrics = () => [], onBattery = () => false, isLive = () => false, audit = { info() {}, warn() {} }, notify = () => {}, now = () => Date.now(), logEvery = 4, warnGapMs = 5 * 60 * 1000 } = {}) {
  const boosted = new Set(); let announced = false, prev = null, ticks = 0, heavy = 0, warnedAt = -Infinity, battery = false;
  const cores = () => Math.max(1, os.cpus().length);

  function boost(list) {
    const prio = os.constants?.priority?.[ABOVE]; if (prio == null) return;
    let n = 0;
    for (const m of list) {
      if (!TYPES.has(m.type) || !m.pid || boosted.has(m.pid)) continue;
      boosted.add(m.pid);
      try { os.setPriority(m.pid, prio); n++; } catch { /* sem permissão: segue na prioridade normal */ }
    }
    if (n && !announced) { announced = true; audit.info('servico', 'prioridade', 'Mesa com prioridade acima do normal no Windows: quando outro programa disputar o processador, a live tem a preferência.', { processos: n }); }
    // Processos que terminaram (janela fechada, placa reiniciada) saem da lista: um número novo pode ser outro programa.
    const alive = new Set(list.map(m => m.pid)); for (const pid of boosted) if (!alive.has(pid)) boosted.delete(pid);
  }

  // Processador inteiro (todos os núcleos) desde a última amostra, em %.
  function cpuTotal() {
    const t = os.cpus().reduce((a, c) => { const v = c.times; a.busy += v.user + v.nice + v.sys + v.irq; a.all += v.user + v.nice + v.sys + v.irq + v.idle; return a; }, { busy: 0, all: 0 });
    const was = prev; prev = t; if (!was || t.all <= was.all) return null;
    return Math.max(0, Math.min(100, (t.busy - was.busy) / (t.all - was.all) * 100));
  }

  function tick() {
    let list = []; try { list = metrics() || []; } catch { list = []; }
    boost(list);
    const total = cpuTotal(); if (total == null) return null;
    // percentCPUUsage do Electron é em "um núcleo" (pode passar de 100): dividido pelos núcleos, vira parte do processador inteiro.
    const mesa = Math.min(total, list.reduce((a, m) => a + (Number(m.cpu?.percentCPUUsage) || 0), 0) / cores());
    const others = Math.max(0, total - mesa); let bat = false; try { bat = !!onBattery(); } catch { /* sem informação */ }
    const sample = { total: Math.round(total), mesa: Math.round(mesa), outros: Math.round(others), bateria: bat };
    if (!isLive()) { heavy = 0; ticks = 0; battery = false; return sample; }
    ticks++;
    const text = 'Processador ' + sample.total + '% (mesa ' + sample.mesa + '%, outros programas ' + sample.outros + '%)' + (bat ? ' · NA BATERIA' : ' · no carregador');
    if (ticks % logEvery === 1) audit.info('servico', 'computador-carga', text, sample);
    // Outros programas pesando: duas amostras seguidas (30 s) com o processador quase cheio e boa parte dele fora da mesa.
    heavy = total >= 85 && others >= 35 ? heavy + 1 : 0;
    if (heavy >= 2 && now() - warnedAt > warnGapMs) {
      warnedAt = now();
      audit.warn('servico', 'outros-programas', 'Outros programas estão ocupando o processador durante a live: ' + text, sample);
      notify('Processador em ' + sample.total + '%: outros programas usam ' + sample.outros + '% (a mesa usa ' + sample.mesa + '%). Feche navegadores, prévias da live (YouTube Studio, Facebook) e programas abertos neste computador; acompanhe a live pelo celular.');
    }
    if (bat && !battery) {
      audit.warn('servico', 'na-bateria', 'Notebook na bateria durante a live: o Windows reduz a velocidade do processador e da placa de vídeo.', sample);
      notify('O notebook está na BATERIA: o Windows reduz a velocidade do processador e da placa de vídeo, e a live pode travar. Ligue o carregador.');
    } else if (!bat && battery) audit.info('servico', 'no-carregador', 'Notebook de volta ao carregador.', sample);
    battery = bat;
    return sample;
  }
  return { tick, boosted };
}

module.exports = { createLoadMonitor };
