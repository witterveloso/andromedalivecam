# Andrômeda Gamer

Sala da squad no navegador: voz, tela a 60 quadros, câmera, chat, interações e live para Twitch, YouTube, Kick e Facebook. Sem instalar nada e sem criar conta: quem tem o link entra.

## Experimentar no computador

```sh
npm ci
npm run gamer        # abre em http://localhost:3190
```

Use Chrome ou Edge. Para testar com amigos em outros computadores é preciso HTTPS (o navegador só libera microfone e tela em `https://` ou `localhost`): veja "Publicar".

## O que faz

| Recurso | Referência | Como funciona aqui |
| --- | --- | --- |
| Voz da squad (até 8) | Discord, TeamSpeak | Direta entre os jogadores, com redução de ruído, abertura por voz ou por tecla, volume por pessoa |
| Mostrar a tela | Discord Go Live | Até 1440p a 60 quadros, com o som do jogo. Só vai para quem toca em Assistir. Mostra quadros e atraso reais |
| Janela flutuante | Overlay do Discord | A tela do amigo fica por cima do jogo (jogo em janela ou sem bordas) |
| Ir ao vivo | Twitch Stream Together, OBS | Quatro cenas (jogo e câmeras, telas da squad, só câmeras, já volto) em 1080p60, para até 4 plataformas ao mesmo tempo |
| Chat da Twitch na sala | Extensões de chat | Lê o chat do canal sem login e mostra na sala e na live |
| Replay | Discord Clips, Steam | Guarda os últimos 30 a 60 s em memória; Salvar jogada baixa o vídeo |
| Pilotos 3D e lobby | Lobbies de jogos | Cada jogador escolhe um de oito pilotos. Ele aparece no lobby, no chat e na live, no lugar de quem está sem câmera, e reage à voz |
| Atalhos | Jogos | M microfone, D ouvir, T tela, C câmera, S sons, R replay, J salvar jogada (com a página em foco) |
| Prontos?, fila, enquete, reações, sons | Lobby de jogos, Twitch | Confirmação de 30 s, fila para jogar, votação, seis sons próprios |
| Moderação | Discord | O dono (quem criou a sala, naquele navegador) tranca a sala e tira jogadores |

## O que veio do Andrômeda Live

| Peça | Uso |
| --- | --- |
| `andromeda-turn.cjs` | Retransmissão própria para quem não consegue ligação direta (4G/5G, redes fechadas) |
| `encoder.cjs` | Regras de destino e codificadores |
| `saidas.cjs` | Uma conexão por plataforma, com reconexão própria e sem codificar de novo |
| `public/fonts`, `public/brand` | Identidade visual |

Nada do Live foi alterado. A conexão travada da câmera (`scripts/conexao-travada.cjs`) não é usada nem tocada.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `server.cjs` | Página, `/ws` (salas) e `/aovivo` (live) |
| `salas.cjs` | Jogadores, permissões, sinalização, chat e interações |
| `aovivo.cjs` | Navegador → FFmpeg → plataformas |
| `public/malha.js` | WebRTC entre os jogadores |
| `public/audio.js`, `porta-voz.js` | Microfone, abertura por voz, sons, mixagens da live e do replay |
| `public/estudio.js`, `estudio-worker.js` | Cena da live, montada fora da página para não parar com o jogo em tela cheia |
| `public/replay.js`, `twitch-chat.js`, `app.js` | Replay, chat da Twitch, interface |
| `public/pilotos.js` | Os oito pilotos e a vitrine da entrada |

### Arte 3D (Blender)

Tudo é modelado por código e montado em `.webp` por `arte/montar.py`: os oito pilotos em `arte/elenco.py` (uma função por personagem), as ferramentas de escultura e os materiais em `arte/escultura.py`, e o hangar, a base com o anel e o controle em `arte/cena.py`. Para ver um rascunho de um piloto, use `cena.py /tmp/arte teste 3`. Para gerar tudo de novo:

```sh
pip install bpy pillow scikit-image
for x in base hangar controle pilotos; do python gamer/arte/cena.py /tmp/arte $x; done
python gamer/arte/montar.py /tmp/arte gamer/public
```

Testes: `node --test test/gamer.test.cjs` e `node test/gamer-e2e.cjs` (precisa do Playwright).

## Publicar no servidor da empresa

O endereço (ex.: `gamer.andromedalive.com.br`) precisa apontar para o servidor que já roda a Andrômeda Cam. No terminal dele, fora do horário de live:

```sh
sudo git -C /root/andromedalivecam pull --ff-only
sudo bash /root/andromedalivecam/gamer/instalar.sh
```

O instalador pergunta o endereço e o código para criar salas, aproveita as senhas de `cloud/.env`, sobe o Gamer e liga o HTTPS. Rode os mesmos dois comandos para atualizar (derruba salas e lives do Gamer por alguns segundos). Para tirar do ar: `instalar.sh --remover`.

Nenhum arquivo de `cloud/` é alterado: o endereço entra por `cloud/compose.override.yaml`, criado no servidor e fora do git. Na primeira vez o HTTPS reinicia e as câmeras reconectam. Se a página da câmera não voltar, o instalador desfaz a mudança.

`GAMER_CODIGO` é pedido só para criar sala; convidados entram pelo link. `GAMER_LIVES` limita as lives simultâneas do servidor. Se o navegador não gravar em H.264, a live é recusada com o aviso de usar o Chrome ou o Edge: converter 1080p60 no servidor pede cerca de 1,5 processador por live. Num servidor com folga, `GAMER_CONVERTER=1` no processo liga a conversão (o instalador não liga).

## Limites de hoje

- **8 jogadores por sala.** Cada jogador envia direto aos outros. Quem mostra a tela envia uma cópia por pessoa assistindo (1080p60 usa até 9 Mbit/s por cópia, divididos pelo limite de envio escolhido em Ajustes). Público grande assiste pela Twitch, YouTube, Kick ou Facebook.
- **A tecla de falar só funciona com a página em foco.** É limite do navegador. Um programa para Windows resolve.
- **Mostrar a tela exige computador.** Celular entra com voz, câmera e chat, e assiste.
- **Sem contas, amigos nem histórico.** O chat some quando a sala esvazia.
- **Encerrar a aba encerra a live.**
