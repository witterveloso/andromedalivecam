'use strict';
// 0.57: VU Meter Studio Pro — Liquid Edition e teclas de mesa de áudio. Conferências sem navegador:
// arquivos entregues pelo servidor e carregados na ordem certa, escala em dBFS, cores presas à escala e o medidor só escuta.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // o Windows baixa com CRLF

test('VU Studio Pro: servidor entrega os arquivos e a mesa os carrega na ordem certa', () => {
  const server = read('server.cjs'), html = read('public/index.html');
  for (const f of ['vu-studio.js', 'mixer-teclas.js', 'vu-studio.css']) assert.ok(server.includes(`'/${f}':'${f}'`), 'servidor entrega ' + f);
  const at = s => { const i = html.indexOf(s); assert.ok(i > 0, 'index carrega ' + s); return i; };
  // o motor dos medidores nasce antes do layout (workspace-custom) e depois do motor de áudio (operation.js, program-audio.js)
  assert.ok(at('src="/operation.js"') < at('src="/vu-studio.js"') && at('src="/program-audio.js"') < at('src="/vu-studio.js"') && at('src="/vu-studio.js"') < at('src="/workspace-custom.js"'));
  // as teclas entram depois dos canais (USB, TRILHA, faders)
  assert.ok(at('src="/audio-canais.js"') < at('src="/mixer-teclas.js"'));
  assert.ok(at('href="/vu-studio.css"') > at('href="/andromeda-045.css"'), 'estilo novo vem depois dos antigos');
  const ws = read('public/workspace-custom.js');
  // 0.58.1 (a pedido do dono): o painel VU Studio Pro saiu da mesa; ficou o formato líquido dos medidores.
  assert.doesNotMatch(ws, /'vu','VU Studio Pro'|vuStudioPanel/, 'sem o painel VU Studio Pro');
  assert.match(ws, /drawer:\['vt','trilha','audio'\]/, 'barra de baixo do padrão: VT, Trilha e Mixer');
  assert.match(ws, /const OPTIONAL=\['aula'\]/);
  assert.doesNotMatch(read('public/vu-studio.js'), /vuStudioPanel|vu-studio-tabs/, 'o painel não é mais montado');
});

test('VU Studio Pro: escala em dBFS, pico e RMS calculados das amostras, sem valores inventados', () => {
  const src = read('public/vu-studio.js');
  assert.match(src, /20 \* Math\.log10\(v\)/, 'dBFS = 20·log10');
  assert.match(src, /Math\.sqrt\(s \/ b\.length\)/, 'RMS = √(média dos quadrados)');
  assert.match(src, /getFloatTimeDomainData/, 'amostras PCM reais');
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /Math\.random/, 'nada de números aleatórios na versão operacional');
  // a escala: 0, −6, −12, −18, −24, −36, −48, −60 dBFS em posições fixas (as cores ficam presas a ela)
  const MAP = /const MAP = (\[\[.*?\]\]);/.exec(src)[1], pos = vm.runInNewContext(`const MAP=${MAP};(${/const pos = (db => \{.*?\});\n/s.exec(src)[1]})`);
  assert.equal(pos(0), 1); assert.equal(pos(-60), 0); assert.equal(pos(-Infinity), 0); assert.equal(pos(3), 1);
  assert.ok(Math.abs(pos(-12) - .74) < 1e-9 && Math.abs(pos(-6) - .87) < 1e-9 && Math.abs(pos(-3) - .935) < 1e-9);
  for (let d = -60; d < 0; d++) assert.ok(pos(d + 1) > pos(d), 'escala sempre sobe');
  // cores padrão de monitoramento e limites configuráveis
  for (const c of ['#00652c', '#00e676', '#ffd600', '#ff304b']) assert.ok(src.includes(c), 'cor ' + c);
  assert.match(src, /yel: -12, red: -6/);
});

test('VU Studio Pro: só escuta — não pede microfone, não muda volume nem roteamento', () => {
  const src = read('public/vu-studio.js'), keys = read('public/mixer-teclas.js');
  assert.doesNotMatch(src, /getUserMedia|enumerateDevices/, 'não pede microfone');
  assert.doesNotMatch(src, /settings\[[^\]]*\]\.(volume|mode)\s*=/, 'não mexe no volume nem no modo dos canais');
  // a escuta termina num ganho zero (não soma nada no master nem na saída)
  assert.match(src, /this\.sink\.gain\.value = 0/);
  assert.match(src, /input\.connect\(this\.up\)/);
  // a tecla só escolhe a opção do seletor original (o caminho de antes continua mandando no áudio)
  assert.match(keys, /sel\.value = v;[\s\S]*sel\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  assert.match(keys, /strip\.append\(box\)/, 'teclas no fim do canal: "o primeiro botão" do canal continua sendo o Reiniciar vídeo');
});
