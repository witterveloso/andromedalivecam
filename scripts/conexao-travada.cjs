'use strict';
/*
 * CONEXÃO TRAVADA (0.45.7) — pedido do dono do produto: "bloqueie essa função para que não aconteça nenhuma alteração nessa
 * função sem minha autorização".
 *
 * "Essa função" = o caminho que leva a câmera (Andrômeda Cam, aberta pelo link do GitHub) até a mesa, em qualquer rede:
 * ponto de encontro (mensageiros cifrados), ligação direta WebRTC, imagem pelo ponto de encontro no 5G, escolha do
 * mensageiro que a mesa alcança, confirmação da mesa e alta definição.
 *
 * Cada trecho abaixo tem a sua impressão digital (SHA-256) guardada em conexao-travada.json. O teste
 * test/conexao-travada.test.cjs roda no CI: qualquer mudança nesses trechos reprova o CI e a versão não sai.
 *
 * Para mudar com autorização do dono: faça a mudança e rode
 *   ANDROMEDA_AUTORIZADO_POR="nome · data · o que foi autorizado" node scripts/conexao-travada.cjs --autorizar
 * Isso grava as novas impressões e registra a autorização no histórico do arquivo (fica no PR, à vista).
 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const ROOT = path.join(__dirname, '..'), LOCK = path.join(ROOT, 'conexao-travada.json');

// [arquivo, início, fim] — sem início/fim = arquivo inteiro. O fim não entra no trecho.
const PARTS = [
  ['public/cam/relay.js'], ['docs/relay.js'],
  ['public/nuvem-cam.js'], ['relay.cjs'], ['camera-hub.cjs'], ['andromeda-rede.cjs'],
  ['public/cam/cam.js', '/* ---------- WebRTC ---------- */', '/* ---------- iniciar e parar ---------- */'],
  ['docs/cam.js', '/* ---------- WebRTC ---------- */', '/* ---------- iniciar e parar ---------- */'],
  ['public/cam/cam.js', '// Fluidez acima de tudo', 'const MAX_MBPS = 25;'],
  ['public/cam-desk.js', 'function opusBroadcast(sdp){', 'const camSync=sync;'],
];

function slice(file, from, to) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'); // checkout no Windows troca as quebras de linha
  if (!from) return text;
  const a = text.indexOf(from); if (a < 0) throw Error(file + ': início do trecho travado não encontrado (' + from + ')');
  const b = text.indexOf(to, a); if (b < 0) throw Error(file + ': fim do trecho travado não encontrado (' + to + ')');
  return text.slice(a, b);
}
const key = ([file, from, to]) => file + (from ? ' :: ' + from + ' … ' + to : '');
const current = () => Object.fromEntries(PARTS.map(p => [key(p), crypto.createHash('sha256').update(slice(...p)).digest('hex')]));

module.exports = { PARTS, current, LOCK };

if (require.main === module && process.argv.includes('--autorizar')) {
  const who = (process.env.ANDROMEDA_AUTORIZADO_POR || '').trim();
  if (!who) { console.error('Mudança na conexão travada exige a autorização do dono: defina ANDROMEDA_AUTORIZADO_POR.'); process.exit(1); }
  const old = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : { historico: [] };
  const hashes = current(), changed = Object.keys(hashes).filter(k => old.trechos?.[k] !== hashes[k]);
  const out = { aviso: 'Conexão da câmera travada pelo dono do produto. Não altere sem autorização dele (veja scripts/conexao-travada.cjs).', trechos: hashes, historico: [...(old.historico || []), { em: new Date().toISOString().slice(0, 10), autorizado: who, trechos: changed }] };
  fs.writeFileSync(LOCK, JSON.stringify(out, null, 2) + '\n');
  console.log('Conexão travada atualizada (' + changed.length + ' trecho(s)): ' + who);
}
