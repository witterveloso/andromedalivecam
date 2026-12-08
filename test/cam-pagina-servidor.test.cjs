'use strict';
// 0.48: com o servidor da empresa no mesa-cloud.env, o convite abre a Andrômeda Cam no próprio servidor (não no GitHub),
// e o servidor entrega só os arquivos da câmera, com as regras de segurança.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');

function pageWith(env) {
  const r = spawnSync(process.execPath, ['-e', "const s=require('fs').readFileSync(process.argv[1],'utf8');const m=s.match(/function camPageFor[\\s\\S]*?\\n/);eval(m[0]);console.log(camPageFor(process.env))", path.join(root, 'server.cjs')], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  return r.stdout.trim();
}

test('página da câmera: servidor da empresa no lugar do GitHub', () => {
  assert.equal(pageWith({ ANDROMEDA_RELAY_URLS: 'wss://cam.andromedalive.com.br/mqtt' }), 'https://cam.andromedalive.com.br/');
  assert.equal(pageWith({}), 'https://witterveloso.github.io/andromedalivecam/', 'sem servidor: continua o GitHub');
  assert.equal(pageWith({ ANDROMEDA_RELAY_URLS: 'wss://broker.hivemq.com:8884/mqtt' }), 'https://witterveloso.github.io/andromedalivecam/', 'mensageiro público não vira página');
  assert.equal(pageWith({ ANDROMEDA_RELAY_URLS: 'wss://cam.empresa.com.br/mqtt', ANDROMEDA_CAM_PAGE: 'https://outra.com.br/cam/' }), 'https://outra.com.br/cam/', 'endereço escolhido à mão vale');
});

test('servidor entrega só a câmera, com câmera/microfone liberados e scripts só do próprio endereço', () => {
  const caddy = fs.readFileSync(path.join(root, 'cloud', 'Caddyfile'), 'utf8'), compose = fs.readFileSync(path.join(root, 'cloud', 'compose.yaml'), 'utf8');
  assert.match(compose, /\.\.\/docs:\/srv\/cam:ro/, 'a cópia publicada da câmera (docs/) vai somente leitura para o servidor');
  const files = caddy.match(/@cam path (.+)/)[1].trim().split(/\s+/).filter(f => f !== '/');
  for (const f of files) assert.ok(fs.existsSync(path.join(root, 'docs', f)), 'arquivo da câmera existe em docs/: ' + f);
  for (const ref of fs.readFileSync(path.join(root, 'docs', 'index.html'), 'utf8').matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.ok(files.includes('/' + ref[1]), 'servidor entrega ' + ref[1]);
  assert.ok(!files.some(f => /vendas|validation/.test(f)), 'páginas internas não ficam expostas');
  assert.match(caddy, /script-src 'self'/); assert.match(caddy, /camera=\(self\), microphone=\(self\)/);
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'config.js'), 'utf8').includes('location.origin'), false, 'página do servidor não procura a mesa no próprio endereço');
});
