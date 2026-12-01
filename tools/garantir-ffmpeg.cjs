'use strict';
// CI: garante o FFmpeg (pacote ffmpeg-static) antes dos testes de vídeo.
// O ffmpeg-static é dependência OPCIONAL: quando o download do binário falha durante o "npm ci", o npm descarta o pacote
// sem acusar erro, e o teste de transmissão parava em "FFmpeg required". Este passo confere se o pacote está instalado e se
// o binário roda; se não, instala de novo a mesma versão do package.json (até 4 vezes). Não muda nenhum teste.
const { spawnSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), version = require(path.join(root, 'package.json')).optionalDependencies['ffmpeg-static'];
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function binary() {
  try { const id = require.resolve('ffmpeg-static', { paths: [root] }); delete require.cache[id]; return require(id); } catch { return null; }
}
// A 1ª execução no Windows pode demorar (o antivírus examina o arquivo novo): espera até 2 min.
const runs = bin => !!bin && fs.existsSync(bin) && spawnSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 120000, windowsHide: true }).status === 0;
for (let attempt = 1; attempt <= 4; attempt++) {
  const bin = binary();
  if (runs(bin)) { console.log('FFmpeg pronto: ' + bin + ' (' + fs.statSync(bin).size + ' bytes)'); process.exit(0); }
  console.log((bin ? 'FFmpeg incompleto' : 'Pacote ffmpeg-static ausente (o download falhou no npm ci)') + ': instalando de novo (tentativa ' + attempt + ' de 4)…');
  // Binário incompleto: apaga o pacote inteiro (senão o npm acha que já está instalado e não baixa de novo).
  if (bin) { try { fs.rmSync(path.dirname(require.resolve('ffmpeg-static/package.json', { paths: [root] })), { recursive: true, force: true }); } catch { /* já não existe */ } }
  const r = spawnSync(npm, ['install', '--no-save', '--no-audit', '--no-fund', 'ffmpeg-static@' + version], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, ' + attempt * 5000 + ')']);
}
console.error('FFmpeg não pôde ser instalado depois de 4 tentativas.'); process.exit(1);
