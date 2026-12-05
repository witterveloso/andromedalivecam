'use strict';
// 0.45.6: a imagem vai por um mensageiro que a mesa também alcança; se a mesa não confirmar, troca de mensageiro.
const test = require('node:test'), assert = require('node:assert/strict');
const { Channel } = require('../public/cam/relay.js');
const fake = (url, ready = true) => ({ url, ready, backlog: () => 0 });
function channel(brokers) { const c = Object.create(Channel.prototype); c.brokers = brokers; c.media = null; return c; }

test('prefere o mensageiro por onde a mesa falou por último', () => {
  const a = fake('A'), b = fake('B'), c = channel([a, b]);
  assert.equal(c.mediaBroker().url, 'A', 'sem notícia da mesa: o primeiro conectado');
  c.media = null; b.heardAt = Date.now();
  assert.equal(c.mediaBroker().url, 'B', 'mesa ouvida só pelo B');
});
test('mesa sem confirmar: troca de mensageiro e evita o anterior por um tempo', () => {
  const a = fake('A'), b = fake('B'), c = channel([a, b]);
  a.heardAt = Date.now(); assert.equal(c.mediaBroker().url, 'A');
  assert.equal(c.rotateMedia(), 'B'); assert.equal(c.mediaBroker().url, 'B');
  assert.ok(a.skipUntil > Date.now(), 'A fica de lado');
});
test('só um mensageiro: continua nele mesmo após a troca', () => {
  const a = fake('A'), c = channel([a]);
  c.mediaBroker(); assert.equal(c.rotateMedia(), null); assert.equal(c.mediaBroker().url, 'A');
});
test('ignora mensageiro desconectado', () => {
  const a = fake('A', false), b = fake('B'), c = channel([a, b]); a.heardAt = Date.now();
  assert.equal(c.mediaBroker().url, 'B');
});
