const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('caixa POSIÇÕES (0.37.3): 4 posições da câmera do PREVIEW, gravar e chamar, no layout Estúdio', () => {
  const marks = read('public/marks.js'), ws = read('public/workspace-custom.js');
  assert.match(ws, /\['marks','Posições de câmera'/, 'painel registrado na mesa');
  assert.match(ws, /marks:\[34,17,14,10\]/, 'no Estúdio, entre o áudio master e os Comandos');
  assert.match(marks, /for \(let n = 0; n < MARKS; n\+\+\)[\s\S]*?pos-btn/, 'um botão por posição (MARKS = 4)');
  assert.match(marks, /const MARKS = 4/);
  assert.match(marks, /if \(armed\) \{ if \(P\.saveFor\(slot, n\)\)/, 'GRAVAR + número guarda o enquadramento atual');
  assert.match(marks, /ensureOn\(\); if \(call\(n\)\)/, 'tocar numa posição liga o Controle de câmera e chama a posição');
  assert.match(marks, /const camInPreview = \(\) =>/, 'sempre a câmera do PREVIEW');
  assert.match(ws, /if\(PRESETS\[currentModel\]\)\{const hidden=/, 'modelo pronto sem mexer recebe a arrumação nova, mantendo itens ocultos');
});
