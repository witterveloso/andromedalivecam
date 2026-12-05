'use strict';
// 0.45.7: a conexão câmera → mesa está travada pelo dono do produto. Qualquer mudança nela reprova aqui até ele autorizar.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { current, LOCK } = require('../scripts/conexao-travada.cjs');

test('conexão da câmera travada: nenhum trecho mudou sem autorização do dono', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8')), now = current();
  assert.deepEqual(Object.keys(now).sort(), Object.keys(lock.trechos).sort(), 'lista de trechos travados');
  const changed = Object.keys(now).filter(k => now[k] !== lock.trechos[k]);
  assert.deepEqual(changed, [], 'CONEXÃO TRAVADA: estes trechos mudaram sem autorização do dono do produto: ' + changed.join(' | ') + '. Desfaça a mudança ou peça a autorização dele (scripts/conexao-travada.cjs --autorizar).');
});
test('cada autorização fica registrada no histórico', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  assert.ok(Array.isArray(lock.historico) && lock.historico.length >= 1);
  for (const h of lock.historico) assert.ok(h.autorizado && h.em, 'quem autorizou e quando');
});
