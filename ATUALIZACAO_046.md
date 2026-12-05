# Andrômeda Live 0.46 — 6 plataformas ao mesmo tempo, em nível broadcast

Pedido do operador: "reforce agora a tecnologia para transmitir para várias plataformas. Até duas está segurando bem; quando conecta a terceira começa a dar problema. Eu quero ter tecnologia suficiente para transmitir para 6 plataformas simultâneas, no nível broadcast."

## O que causava o problema na 3ª plataforma

Medido, não suposto (`test/saidas-envio-e2e.cjs`, imagem 1080p com muito detalhe a 6 Mbit/s, como uma câmera de verdade):

| Envio do computador | Plataformas | O que acontece |
|---|---|---|
| sem limite | 6 | todas perfeitas (30 q/s, sem buraco) — o computador dá conta |
| 15 Mbit/s | 2 | perfeitas (precisam de 12,3 Mbit/s) |
| 15 Mbit/s | 3 | **as três ficam para trás juntas** (precisam de 18,5 Mbit/s): a live atrasa segundos e as plataformas reclamam de "vídeo insuficiente" |

A mesa já codificava uma vez só, mas mandava uma **cópia inteira para cada plataforma**. A internet de envio precisa carregar todas: 6 plataformas em 1080p pedem ~37 Mbit/s (mais margem, ~50). Não é processador nem programa: é a conta da internet. É exatamente o "2 seguram, a 3ª derruba".

## A solução: Distribuidor Andrômeda (nuvem)

É como os serviços profissionais fazem (Restream, LiveU, StreamYard): a mesa manda **uma cópia** de cada formato para um servidor em data center, e é ele quem abre uma conexão para cada plataforma.

```
mesa ──(1 cópia 16:9 + 1 cópia 9:16, WSS criptografado)──► Distribuidor ──► YouTube · Facebook · Twitch · Kick
                                                                         └─► Instagram · TikTok
```

- **Upload do computador para 6 plataformas:** 16:9 (6 Mbit/s) + 9:16 (4 Mbit/s) = **10 Mbit/s**, em vez de ~37. Reserve ~13 Mbit/s estáveis.
- **Até 12 plataformas** por live (RTMP, RTMPS e SRT), cada uma com conexão, fila e reconexão próprias, como já era na mesa.
- **Gravação e o 9:16 continuam no computador.** Só a entrega às plataformas sai da nuvem.
- **A internet da mesa piscou:** as plataformas continuam conectadas no distribuidor por até 20 s, e a imagem volta do quadro-chave seguinte, na mesma conexão. O público vê uma pausa (medido: 0,5 s), não uma live nova.
- **Plano B:** se o distribuidor não responder em 10 s no começo da live, as plataformas passam a sair do computador (como antes), com aviso na mesa.
- **Liga e desliga plataforma no meio da live**, queda e volta sozinha de uma plataforma: tudo igual ao modo local.

**Segurança:**
- A mesa entra por `wss://SEU-DOMÍNIO/distribuir` com senha própria (64 caracteres, gerada por `cloud/configure.py`, separada da senha do TURN). Sem a senha, o servidor recusa (401).
- As chaves de transmissão vão criptografadas (TLS) e não aparecem nos registros.
- O distribuidor só aceita endereços `rtmp://`, `rtmps://` e `srt://`; nunca arquivos nem parâmetros do FFmpeg.

## Na mesa

- **Transmissão → Distribuição das plataformas:**
  - "Distribuidor Andrômeda (nuvem) · 1 cópia sai daqui" é o padrão quando configurado.
  - "Deste computador · 1 cópia por plataforma" é a outra opção.
  - Sem servidor configurado, a opção da nuvem aparece como "não configurado" e tudo funciona como antes.
- **O envio necessário é calculado na hora:**
  - Na nuvem, por exemplo: "daqui sai 1 cópia por formato (10 Mbps) e a nuvem envia para 6 plataformas. Reserve 13 Mbps".
  - Saindo do computador com 3 ou mais plataformas, a mesa sugere o distribuidor.
- **Aviso de internet no limite:**
  - Antes, o aviso só vinha depois de a fila de 16 MB encher (~20 s de atraso).
  - Agora a mesa compara o que cada plataforma realmente envia com a taxa da imagem e avisa com os números: "elas pedem cerca de 18,5 Mbit/s e estão saindo 15,0 Mbit/s. Use o Distribuidor Andrômeda (nuvem)… ou desligue um destino".

## Como ligar o distribuidor (uma vez)

O distribuidor faz parte do mesmo servidor da Rede Andrômeda (`cloud/`), que é um VPS Linux com Docker:

1. No VPS, rode `cloud/deploy.sh`. Na primeira vez, `configure.py` pergunta o domínio e gera as senhas.
   - Isso sobe o HTTPS (Caddy), a Rede Andrômeda e agora o **distribuidor**.
2. Copie o arquivo gerado `mesa-cloud.env` para a pasta de dados do Andrômeda Live, no computador da mesa.
   - Ele já traz `ANDROMEDA_DISTRIBUIDOR_URL` e `ANDROMEDA_DISTRIBUIDOR_TOKEN`.
   - Não envie esse arquivo a ninguém.
3. Abra a mesa. Em Transmissão, a distribuição pela nuvem aparece disponível.

O VPS precisa de internet de saída para todas as plataformas: 6 × 6 Mbit/s ≈ 40 Mbit/s, o que qualquer VPS comum oferece. A porta 8091 do distribuidor **não** deve ser aberta no firewall; a mesa entra pelo HTTPS (443).

## Testes

**Novos:**
- `test/saidas-envio-e2e.cjs` é o distribuidor com internet limitada.
  - Variáveis: `N`, `UPLINK_MBPS`, `BITRATE`, `MODO=nuvem`, `DROP_AT`.
  - Saindo do computador a 15 Mbit/s: 2 plataformas passam; com 3, as três atrasam e a mesa avisa com os números.
  - Distribuidor a 15 Mbit/s: **6 plataformas, 44 s cada, 30 q/s, maior buraco 33 ms, conexão única.**
  - Queda da internet da mesa no meio da live: as 6 seguem na mesma conexão, com buraco de 533 ms.
- `test/seis-plataformas-e2e.cjs` é a mesa de verdade (navegador): YouTube, Facebook, Twitch, Kick (16:9) + Instagram, TikTok (9:16).
  - Sem limite, as 6 passam.
  - Pela nuvem com 15 Mbit/s de envio, as 6 passam e a tela mostra o envio de 10 Mbps.
- `test/multiplataforma-e2e.cjs` ganhou `MODO=nuvem`: 7 plataformas (RTMPS, RTMP, SRT), queda e volta do Facebook, Kick entrando e Twitch saindo no meio da live e gravação junto. Passa nos dois modos.
- `test/distribuidor.test.cjs` tem 5 testes:
  - senha errada é recusada;
  - só endereços de transmissão são aceitos;
  - o plano B (distribuidor fora do ar) funciona;
  - a configuração vem do `mesa-cloud.env`;
  - sem distribuidor, tudo funciona como antes.
- `test/configure_test.py`: a senha do distribuidor é gerada separada da do TURN e vai para o `mesa-cloud.env`.

**Não verificado aqui:**
- A imagem Docker do distribuidor (`cloud/Dockerfile.distribuidor`) não foi construída: não há Docker neste ambiente. O serviço foi rodado sozinho, só com os arquivos que vão para a imagem: subiu, respondeu `/health` e recusou conexão sem senha.
- Nada foi testado com YouTube, Facebook etc. reais nem num VPS real; tudo foi testado com plataformas de teste locais.
