// Chat da Twitch na sala: leitura anônima (sem login) pelo endereço público do chat. Só lê, nunca escreve.
export function lerLinha(linha) {
  const m = /^(?:@(\S+) )?:([^!\s]+)![^\s]+ PRIVMSG #\S+ :(.*)$/.exec(linha); if (!m) return null;
  const nome = /(?:^|;)display-name=([^;]+)/.exec(m[1] || '')?.[1] || m[2];
  return { nick: nome.slice(0, 25), texto: m[3].replace(/^\u0001ACTION (.*)\u0001$/, '$1').slice(0, 300) };
}
export function lerTwitch(canal, { aoMensagem, aoEstado }) {
  let ws = null, vivo = true, espera = 1000;
  const abrir = () => {
    ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws.onopen = () => { ws.send('CAP REQ :twitch.tv/tags'); ws.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000))); ws.send('JOIN #' + canal); };
    ws.onmessage = e => { for (const l of String(e.data).split('\r\n')) { if (l.startsWith('PING')) ws.send('PONG :tmi.twitch.tv'); else if (/ 366 /.test(l)) { espera = 1000; aoEstado(true); } else { const m = lerLinha(l); if (m) aoMensagem(m); } } };
    ws.onclose = () => { if (!vivo) return; aoEstado(false); setTimeout(() => vivo && abrir(), espera = Math.min(30000, espera * 2)); };
  };
  abrir(); return () => { vivo = false; ws.close(); };
}
