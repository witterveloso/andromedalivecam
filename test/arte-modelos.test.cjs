'use strict';
// ARTE: modelos prontos "Iniciaremos em breve" e "Voltamos em breve" (três estilos, textos editáveis, 16:9 e 9:16).
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('modelos prontos ligados à ARTE: temas, estilos, tamanho do programa e criação na biblioteca', () => {
  const js = read('public/arte-modelos.js'), html = read('public/index.html'), server = read('server.cjs');
  assert(html.indexOf('/arte.js') < html.indexOf('/arte-modelos.js'), 'carrega depois da ARTE');
  assert.match(server, /'\/arte-modelos\.js':'arte-modelos\.js'/, 'servido pela mesa');
  assert.match(js, /title: 'Iniciaremos em breve'/); assert.match(js, /title: 'Voltamos em breve'/); assert.match(js, /title: 'Já voltamos'/); assert.match(js, /title: 'Obrigado por assistir'/); assert.doesNotMatch(js, /[Jj]ornal/, 'sem nome de programa de jornal nos modelos');
  for (const s of ['aurora', 'vidro', 'minimal', 'neon']) assert.match(js, new RegExp("id: '" + s + "'"));
  assert.match(js, /andromedaFormat\?\.vertical \? \[1080, 1920\] : \[1920, 1080\]/, 'no tamanho da produção (9:16 na vertical)');
  assert.match(js, /A\.addFiles\(\[new File\(\[blob\]/, 'entra na biblioteca como uma arte carregada (guardada e com fade)');
});
