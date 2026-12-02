'use strict';
/*
 * Chave da Rede Andrômeda: uma linha só que liga a mesa ao Servidor Andrômeda da empresa.
 *
 *   AR1.<base64url de {"u":"https://cam.empresa.com.br","s":"<segredo>","t":"cam.empresa.com.br:3478"}>
 *
 * u: endereço HTTPS do servidor (página da câmera em /cam/ e ponto de encontro em /mqtt).
 * s: segredo da retransmissão (o mesmo TURN_SECRET do servidor); a mesa assina credenciais temporárias com ele.
 * t: retransmissão (host:porta), opcional; o padrão é o mesmo host de u na porta 3478.
 * Com a chave, a mesa recebe câmeras de qualquer rede (Wi-Fi, 4G, 5G) sem abrir portas no roteador.
 */
function encode({ url, secret, turn = '' }) {
  const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') throw Error('O endereço do servidor deve começar com https://');
  if (String(secret || '').length < 32) throw Error('Segredo curto demais (mínimo 32 caracteres).');
  return 'AR1.' + Buffer.from(JSON.stringify({ u: u.origin, s: secret, ...(turn ? { t: turn } : {}) })).toString('base64url');
}

function decode(key) {
  const text = String(key || '').trim().replace(/\s+/g, '');
  if (!text) return null;
  const m = /^AR1\.([A-Za-z0-9_-]+)$/.exec(text); if (!m) throw Error('Chave da Rede Andrômeda inválida: ela começa com AR1.');
  let data; try { data = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { throw Error('Chave da Rede Andrômeda incompleta: copie a linha inteira.'); }
  let u; try { u = new URL(data.u); } catch { throw Error('Chave da Rede Andrômeda sem endereço do servidor.'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw Error('Endereço do servidor inválido na chave.');
  if (String(data.s || '').length < 32) throw Error('Chave da Rede Andrômeda sem o segredo da retransmissão.');
  const turnHost = String(data.t || (u.hostname.includes(':') ? '[' + u.hostname + ']' : u.hostname) + ':3478');
  if (!/^[A-Za-z0-9.\-[\]:]+:\d{2,5}$/.test(turnHost)) throw Error('Retransmissão inválida na chave.');
  const ws = (u.protocol === 'https:' ? 'wss://' : 'ws://') + u.host + '/mqtt';
  return {
    origin: u.origin, host: u.hostname, secret: String(data.s), turnHost,
    broker: ws, camPage: u.origin + '/cam/',
    turnUrls: ['turn:' + turnHost + '?transport=udp', 'turn:' + turnHost + '?transport=tcp'],
  };
}

module.exports = { encode, decode };
