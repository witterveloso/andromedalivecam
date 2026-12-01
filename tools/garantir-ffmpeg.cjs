'use strict';
// CI: garante o FFmpeg do pacote ffmpeg-static antes dos testes de vídeo. Na máquina Windows do CI, o download feito pelo
// "npm ci" às vezes fica ausente ou incompleto sem o npm acusar erro, e o teste de transmissão parava em "FFmpeg required".
// Confere se o binário roda; se não, apaga e baixa de novo (até 4 vezes). Não muda nenhum teste.
const { spawnSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
const bin = require('ffmpeg-static'), install = path.join(path.dirname(require.resolve('ffmpeg-static/package.json')), 'install.js');
// A 1ª execução no Windows pode demorar (o antivírus examina o arquivo novo): espera até 2 min.
const runs = () => fs.existsSync(bin) && spawnSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 120000, windowsHide: true }).status === 0;
for (let attempt = 1; attempt <= 4; attempt++) {
  if (runs()) { console.log('FFmpeg pronto: ' + bin + ' (' + fs.statSync(bin).size + ' bytes)'); process.exit(0); }
  console.log('FFmpeg ausente ou incompleto (tentativa ' + attempt + ' de 4): baixando de novo…');
  try { fs.rmSync(bin, { force: true }); } catch { /* já não existe */ }
  spawnSync(process.execPath, [install], { stdio: 'inherit' });
  spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, ' + attempt * 5000 + ')']);
}
console.error('FFmpeg não pôde ser instalado depois de 4 tentativas.'); process.exit(1);
