# Andrômeda Live 0.46.1 — a câmera no 5G segura a conexão

Pedido do dono do produto: "O 5G conecta mas não segura conexão, cai na sequência" — e, com o registro da mesa,
"AUTORIZO atualizar a conexão 5G". A mudança na conexão travada está registrada em `conexao-travada.json`.

## O que o registro mostrou

- 23:12:06 — a câmera conectou e abriu a ligação pela retransmissão da mesa (4 × "Câmera usando a retransmissão Andrômeda").
- 23:12:30 — "Câmera parou de responder pela internet": a mesa ficou 15 s sem ouvir o celular e desligou a câmera.
- A imagem nunca passou para o ponto de encontro: era a ligação WebRTC pela retransmissão, com o celular na rede móvel.

## A causa

A 0.45.7 passou a mandar a imagem em **alta definição a qualquer custo**:
- a resolução ficava travada;
- a taxa nunca baixava de 1,5 Mbit/s;
- começava em 6 Mbit/s.

No 5G com sinal fraco, a subida do celular é menor que isso. A fila da operadora enche e a imagem quase para. As mensagens de
controle, que mantêm a câmera ligada na mesa, chegam atrasadas ou não chegam, e a mesa desligava a câmera.

Reproduzido numa rede 5G simulada (CGNAT de verdade, `test/sim-5g/estavel.sh`), com a subida do celular limitada e imagem pesada:

| Subida do celular | 0.45.7 / 0.46.0 | 0.46.1 |
|---|---|---|
| 1 Mbit/s | conecta e a imagem não chega | segura 50 s, imagem fluida (~28 q/s) |
| 2 Mbit/s | conecta, imagem a 0,4 quadro/s | segura 50 s, imagem fluida (~18 q/s) |
| 4 Mbit/s | — | segura 50 s, ~20 q/s |

(Imagem de ruído, o pior caso possível para o codificador. Uma câmera de verdade comprime bem melhor e fica em resolução maior.)

## O que mudou

- **O celular vigia o caminho a cada 2 s.** Ele entra em **imagem fluida** quando a rede aperta:
  - quadros saindo abaixo de 70% do que a câmera entrega;
  - atraso acima de 1 s;
  - ou a mesa sem responder às mensagens de controle.

  Na imagem fluida, a resolução é menor, os quadros ficam em 30 q/s e a taxa fica abaixo do que a rede aguenta. O operador vê o
  aviso no celular. Quando a rede folga por 20 s, a imagem volta sozinha para a alta definição pedida.
- **O controle tem prioridade.** A mesa agora responde cada sinal de vida do celular. Se as respostas param de chegar, o celular
  corta a taxa da imagem pela metade até o controle voltar a passar.
- **Piso de 300 kbit/s** em vez de 1,5 Mbit/s: a rede decide quanto cabe.
- **Tolerância de 30 s** (antes 15 s na mesa e 20 s no celular) para a rede móvel engasgar sem derrubar a câmera.
- **Aviso falso corrigido:** ao trocar ou revogar um convite, a mesa registrava "Ponto de encontro das câmeras indisponível".
  Era só o canal do convite antigo fechando, não falta de internet.

**No Wi-Fi nada muda:** a rede sobra e a câmera continua chegando em 1920×1080 na hora (`test/cam-hd-e2e.cjs`).

## Testes

**Passaram:**
- `test/sim-5g/estavel.sh` com 1, 2 e 4 Mbit/s de subida.
- `test/relay.test.cjs`: a mesa responde o controle; revogar convite não gera aviso de "sem internet".
- `cam-hd-e2e` (Wi-Fi em 1080p).
- `cam-5g-e2e` (imagem pelo ponto de encontro).
- `cam-mensageiro-e2e`.
- `github-cam-e2e`.

**Não verificado:** não foi testado num celular de verdade numa rede 5G real. A simulação reproduz o CGNAT e a subida limitada,
mas não cada operadora.
