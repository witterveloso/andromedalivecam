'use strict';
// 0.63: link curto da Andrômeda Cam (pedido do dono). A mesa gera https://<servidor>/#<chave em base64url> quando a página da
// câmera e o ponto de encontro são o mesmo servidor da empresa; a página do celular lê o link curto e usa o ponto desse servidor.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { shortInvite } = require('../server.cjs');
const KEY = 'abababababababababababababababababababababababab';

test('mesa: convite pelo servidor da empresa vira link curto (sem r= e sem &p=), com a chave inteira', () => {
  const u = shortInvite('https://cam.andromedalive.com.br/', '', KEY, 'wss://cam.andromedalive.com.br/mqtt');
  assert.equal(u, 'https://cam.andromedalive.com.br/#' + Buffer.from(KEY, 'hex').toString('base64url'));
  assert.ok(u.length <= 70, 'link curto (' + u.length + ' caracteres; o antigo tinha 137)');
  assert.equal(Buffer.from(u.split('#')[1], 'base64url').toString('hex'), KEY, 'a chave do convite não perde nenhum byte');
});

test('mesa: fora do servidor da empresa o convite continua no formato completo', () => {
  assert.equal(shortInvite('https://witterveloso.github.io/andromedalivecam/', '', KEY, 'wss://cam.andromedalive.com.br/mqtt'), null, 'página do GitHub precisa do &p=');
  assert.equal(shortInvite('https://cam.andromedalive.com.br/', '', KEY, 'wss://outro.exemplo.com/mqtt'), null, 'ponto de outro servidor precisa do &p=');
  assert.equal(shortInvite('https://cam.andromedalive.com.br/', 'ponto.html', KEY, 'wss://cam.andromedalive.com.br/mqtt'), null, 'outras páginas ficam como estão');
  assert.equal(shortInvite('http://192.168.0.2/', '', KEY, 'wss://192.168.0.2/mqtt'), null, 'sem HTTPS não encurta');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.cjs'), 'utf8');
  assert.match(src, /return shortInvite\(camPageNow,page,key,company\)\|\|camPageNow\+page\+'#r='\+key\+'&p='\+encodeURIComponent\(company\)/, 'o convite pela empresa usa o link curto');
});

test('página da câmera: lê o link curto (docs = public/cam)', () => {
  const cam = fs.readFileSync(path.join(__dirname, '..', 'public', 'cam', 'cam.js'), 'utf8');
  assert.equal(cam, fs.readFileSync(path.join(__dirname, '..', 'docs', 'cam.js'), 'utf8'));
  assert.match(cam, /const SHORT = \/\^\[A-Za-z0-9_-\]\{32\}\$\//);
  assert.match(cam, /point: 'wss:\/\/' \+ location\.host \+ '\/mqtt'/, 'o ponto de encontro é o do próprio servidor da página');
});
