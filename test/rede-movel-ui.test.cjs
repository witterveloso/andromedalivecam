'use strict';
// 0.49.1: com o servidor da empresa configurado, o 4G/5G chega por ele e a caixa "Rede móvel" não mostra o passo a passo do roteador
// (portas, IP público). Sem o servidor da empresa, o passo a passo continua aparecendo quando o roteador não abriu as portas.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '../public');
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };

async function desk(status) {
  const dom = new JSDOM(fs.readFileSync(root + '/index.html', 'utf8'), { url: 'http://localhost:3180', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, ctx = dom.getInternalVMContext();
  const reply = body => Promise.resolve({ ok: true, json: async () => body });
  w.setInterval = () => 1; w.setTimeout = () => 1; w.requestAnimationFrame = () => 1; w.structuredClone = structuredClone;
  w.fetch = url => String(url) === '/api/turn' ? reply(status) : String(url) === '/api/firewall' ? reply({ supported: false }) : new Promise(() => {});
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  w.HTMLCanvasElement.prototype.getContext = function () { return new Proxy({ canvas: this, measureText: () => ({ width: 20 }), createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }) }, { get: (t, k) => k in t ? t[k] : () => {} }); };
  w.HTMLMediaElement.prototype.play = () => Promise.resolve(); w.HTMLMediaElement.prototype.pause = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  for (const el of [...w.document.scripts]) vm.runInContext(el.src ? fs.readFileSync(root + '/' + el.getAttribute('src').slice(1), 'utf8') : el.textContent, ctx, { filename: el.src || 'inline.js' });
  await flush();
  const q = s => w.document.querySelector('#turnBox ' + s);
  return { manual: q('#turnManual').hidden, retry: q('.turn-actions').hidden, info: q('#turnOwnInfo').textContent, paths: q('#turnPaths').textContent, state: q('#turnState').textContent };
}

const base = { provider: 'andromeda', ready: true, port: 3478, directPort: 3443, lan: '192.168.1.226', lans: [], v6: null, manual: null,
  router: { ok: false, reachable: false, direct: false, via: '', levels: 0, externalIP: '189.12.34.56', error: 'UPnP desligado', mapped: [] } };
const status = extra => { const own = { ...base, ...extra }; delete own.paths; delete own.mobile; return { ...base, ...extra, own }; };

test('servidor da empresa configurado: sem passo a passo do roteador', async () => {
  const s = await desk(status({ network: ['turns:cam.andromedalive.com.br:443?transport=tcp'], paths: ['servidor da Rede Andrômeda da empresa'], mobile: true }));
  assert.equal(s.manual, true, 'passo a passo do roteador escondido');
  assert.equal(s.retry, true, '"Testar o roteador de novo" escondido');
  assert.match(s.info, /servidor da empresa/);
  assert.match(s.paths, /servidor da Rede Andrômeda da empresa/);
  assert.equal(s.state, '4G/5G pronto');
});

test('servidor da empresa com endereço salvo à mão: o passo a passo continua, para poder remover', async () => {
  const s = await desk(status({ network: ['turns:cam.andromedalive.com.br:443?transport=tcp'], manual: { host: '189.12.34.56', active: true, check: null }, paths: ['Endereço público informado (portas liberadas no roteador à mão)', 'servidor da Rede Andrômeda da empresa'], mobile: true }));
  assert.equal(s.manual, false);
});

test('sem servidor da empresa e roteador fechado: mostra o passo a passo', async () => {
  const s = await desk(status({ network: null, paths: [], mobile: false }));
  assert.equal(s.manual, false, 'passo a passo do roteador visível');
  assert.equal(s.retry, false);
  assert.match(s.info, /roteador não abriu as portas/);
});
