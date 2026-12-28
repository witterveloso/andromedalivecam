'use strict';
/*
 * Andrômeda Gamer — "Ir ao vivo": o navegador do streamer monta a cena (1080p60) e manda UMA cópia; daqui ela vai para a Twitch,
 * YouTube, Kick e Facebook ao mesmo tempo.
 *
 * Reaproveita o Andrômeda Live: regras de destino e codificadores (encoder.cjs) e o distribuidor de saídas (saidas.cjs), com uma
 * conexão por plataforma, reconexão própria e sem codificar de novo.
 *
 * WebSocket /aovivo:  texto {t:'comecar', sala, sessao, h264, fps, kbps, destinos:[{platform, server, key}]} · binário: Matroska/WebM · {t:'parar'}
 */
const { spawn } = require('node:child_process');
const { validateDestination, ENCODERS, PLATFORMS } = require('../encoder.cjs');
const { createOutputs } = require('../saidas.cjs');

const ACEITAS = ['twitch', 'youtube', 'kick', 'facebook'], FILA_MAX = 24 * 1024 * 1024, PARADO_MS = 20000;

// Servidor aberto na internet: só o endereço oficial de cada plataforma (nunca um endereço qualquer que o visitante escreva).
function destinos(lista, { livre = false } = {}) {
  if (!Array.isArray(lista) || !lista.length) throw Error('Escolha pelo menos uma plataforma.');
  if (lista.length > ACEITAS.length) throw Error('No máximo ' + ACEITAS.length + ' plataformas.');
  return lista.map((d, i) => {
    if (!ACEITAS.includes(d?.platform)) throw Error('Plataforma não aceita.');
    if (d.platform === 'kick' && !d.server) throw Error('Kick: cole também a URL do servidor (Kick → Creator Dashboard → Stream Key).');
    const v = validateDestination({ platform: d.platform, server: d.server || PLATFORMS[d.platform].example, key: d.key }, i);
    if (v.warning && !livre) throw Error(v.warning);
    return { ...v, id: d.platform, aspect: '16:9' };
  });
}
// Navegador com H.264: só copia (custo quase zero no servidor). Sem H.264: o servidor só codifica se converter estiver ligado (pede mais de
// um processador inteiro por live, e num servidor pequeno derrubaria as câmeras do Live).
function argumentos({ h264, fps, kbps }) {
  return ['-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin', '-thread_queue_size', '64', '-probesize', '1000000', '-analyzeduration', '1000000', '-f', 'matroska', '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0',
    ...(h264 ? ['-c:v', 'copy'] : ['-vf', 'scale=1920:1080:flags=bilinear,setsar=1', '-r', String(fps), '-fps_mode:v', 'cfr', ...ENCODERS.libx264(kbps, 'veryfast'), '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps * 2), '-sc_threshold', '0']),
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-af', 'aresample=async=1', '-flags', '+global_header', '-f', 'flv', '-flvflags', 'no_duration_filesize', '-flush_packets', '1', 'pipe:1'];
}

function createAoVivo({ salas, ffmpeg, maximo = 2, converter = false, livre = false, log = () => {}, paradoMs = PARADO_MS }) {
  const lives = new Set();
  function atender(ws) {
    let live = null; const diz = m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
    const espera = setTimeout(() => { if (!live) ws.close(4001, 'Sem pedido'); }, 8000);
    const fim = motivo => {
      clearTimeout(espera); if (!live) return; const l = live; live = null; lives.delete(l); clearInterval(l.vigia);
      try { l.ff.stdin.end(); } catch { /* já fechado */ }
      // O resto da imagem ainda sai; depois as plataformas fecham direito e o codificador é encerrado.
      setTimeout(() => { l.fechada = true; l.saidas.endGroup('h'); l.saidas.close(); l.ff.kill('SIGKILL'); }, 1500);
      salas.aoVivo(l.sala, l.pessoa, null); diz({ t: 'fim', motivo }); ws.close(1000); log('live encerrada: ' + motivo);
    };
    function comecar(m) {
      const quem = salas.daSessao(m.sala, m.sessao);
      if (!quem) throw Error('Entre na sala antes de ir ao vivo.');
      if (!ffmpeg) throw Error('Este servidor está sem o FFmpeg: não dá para transmitir.');
      if (!m.h264 && !converter) throw Error('Este navegador não grava a live em H.264. Abra a sala no Chrome ou no Edge atualizado, no computador, e tente de novo.');
      if (quem.sala.aoVivo) throw Error(quem.sala.aoVivo.nick + ' já está ao vivo nesta sala.');
      if (lives.size >= maximo) throw Error('O servidor já está com o máximo de lives. Tente mais tarde.');
      const lista = destinos(m.destinos, { livre }), fps = m.fps === 30 ? 30 : 60, kbps = Math.min(8000, Math.max(2500, Math.round(Number(m.kbps)) || 6000));
      const ff = spawn(ffmpeg, argumentos({ h264: !!m.h264, fps, kbps }), { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const saidas = createOutputs({ ffmpeg, spawnProcess: spawn, place: 'nuvem', send: x => { if (x.type === 'destination') diz({ t: 'destino', id: x.id, estado: x.state, motivo: x.reason || '' }); else if (x.type === 'notice') diz({ t: 'aviso', texto: x.message }); } });
      const l = live = { ...quem, ff, saidas, bytes: 0, em: Date.now(), vigia: null }; lives.add(l); clearTimeout(espera);
      saidas.group('h', { size: '1920:1080' }); for (const d of lista) { saidas.add(d, 'h'); saidas.start(d.id); }
      let erro = ''; ff.stderr.on('data', d => { erro = (erro + d).slice(-600); });
      ff.stdout.on('data', d => { if (!l.fechada) try { saidas.feed('h', d); } catch (e) { fim(e.message); } });
      ff.stdin.on('error', () => { /* o fim do processo decide */ });
      ff.on('error', () => { if (live === l) fim('o codificador não abriu'); });
      ff.on('exit', c => { if (live === l) { log('ffmpeg saiu ' + c + ': ' + erro); fim('o codificador parou'); } });
      l.vigia = setInterval(() => { if (Date.now() - l.em > paradoMs) fim('a imagem parou de chegar'); }, 1000);
      salas.aoVivo(l.sala, l.pessoa, lista.map(d => PLATFORMS[d.platform].name)); diz({ t: 'no-ar' }); log('live iniciada (' + (m.h264 ? 'cópia' : 'codificando') + ', ' + lista.length + ' destino(s))');
    }
    ws.on('message', (dado, binario) => {
      if (binario) {
        if (!live) return; live.em = Date.now(); live.bytes += dado.length;
        if (live.ff.stdin.writableLength > FILA_MAX) { fim('o servidor não acompanhou a imagem'); return; }
        live.ff.stdin.write(dado); return;
      }
      let m; try { m = JSON.parse(dado); } catch { return; }
      if (m?.t === 'comecar' && !live) try { comecar(m); } catch (e) { diz({ t: 'erro', texto: e.message }); ws.close(1000); }
      else if (m?.t === 'parar') fim('encerrada por você');
    });
    ws.on('close', () => fim('conexão encerrada')); ws.on('error', () => {});
    return { pessoa: () => live?.pessoa, fim };
  }
  return { atender, total: () => lives.size, close() { for (const l of lives) { clearInterval(l.vigia); l.saidas.close(); l.ff.kill('SIGKILL'); } lives.clear(); } };
}
module.exports = { createAoVivo, destinos, argumentos, ACEITAS };
