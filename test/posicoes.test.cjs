const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('caixa POSIÇÕES (0.37.3): 4 posições da câmera do PREVIEW, gravar e chamar, no layout Estúdio', () => {
  const marks = read('public/marks.js'), ws = read('public/workspace-custom.js');
  assert.match(ws, /\['marks','Posições de câmera'/, 'painel registrado na mesa');
  assert.match(ws, /funcoes:\['cut','marks','camctl','intercom'\]/, 'no Estúdio 0.45 (desenho do operador), fica em Funções e volta para a Operação com um toque');
  assert.match(marks, /for \(let n = 0; n < MARKS; n\+\+\)[\s\S]*?pos-btn/, 'um botão por posição (MARKS = 4)');
  assert.match(marks, /const MARKS = 4/);
  assert.match(marks, /if \(armed\) \{ if \(P\.saveFor\(slot, n\)\)/, 'GRAVAR + número guarda o enquadramento atual');
  assert.match(marks, /ensureOn\(\); if \(call\(n\)\)/, 'tocar numa posição liga o Controle de câmera e chama a posição');
  assert.match(marks, /const camInPreview = \(\) =>/, 'sempre a câmera do PREVIEW');
  assert.match(ws, /if\(PRESETS\[currentModel\]\)\{const hidden=/, 'modelo pronto sem mexer recebe a arrumação nova, mantendo itens ocultos');
});

test('regressiva (0.37.4): tamanho do texto de 40 a 200 %, na janela do comando e na página GC e efeitos, salvo e valendo no ar', () => {
  const r = read('public/rundown.js');
  assert.match(r, /scale: 100/); assert.match(r, /countdown\.scale >= 40 && countdown\.scale <= 200/);
  assert.match(r, /id="cdSizeQuick" type="range" min="40" max="200"/, 'controle na janela do comando REGRESSIVA');
  assert.match(r, /id="cdSize" type="range" min="40" max="200"/, 'controle na página GC e efeitos');
  assert.match(r, /\(c\.scale \|\| 100\) \/ 100/, 'o desenho usa o tamanho (tela cheia e canto)');
});
