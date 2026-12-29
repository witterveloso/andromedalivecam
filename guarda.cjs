'use strict';
/*
 * Guarda do serviço (1.0): um erro inesperado não tira a live do ar.
 *
 * Por padrão, um erro que ninguém tratou fecha o serviço (Node) ou abre uma caixa de erro sobre a mesa (Electron). Numa transmissão
 * ao vivo, o certo é continuar e deixar o erro registrado na auditoria, com o ponto do código, para ser corrigido depois.
 * Isto é a última rede de segurança: cada erro conhecido continua sendo tratado no seu lugar.
 */
function installGuard({ report, target = process, gapMs = 10000, now = Date.now }) {
  const seen = new Map(); // mesma falha repetida: registra uma vez a cada 10 s, com a contagem
  const handle = kind => reason => {
    const e = reason instanceof Error ? reason : Error(String(reason)), where = String(e.stack || '').split('\n').slice(1, 4).map(l => l.trim()).join(' < ');
    const key = e.message + where, rec = seen.get(key) || { at: -Infinity, n: 0 }; rec.n++;
    if (now() - rec.at < gapMs) { seen.set(key, rec); return; }
    const times = rec.n; rec.at = now(); rec.n = 0; if (seen.size > 200) seen.clear(); seen.set(key, rec);
    try { report(kind, e.message, { onde: where, codigo: e.code || null, vezes: times }); } catch { /* sem onde registrar */ }
  };
  const onError = handle('erro-inesperado'), onReject = handle('promessa-sem-tratamento');
  target.on('uncaughtException', onError); target.on('unhandledRejection', onReject);
  return () => { target.off('uncaughtException', onError); target.off('unhandledRejection', onReject); };
}

module.exports = { installGuard };
