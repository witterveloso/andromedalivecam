# Andrômeda Live 0.53.1: transmissão em CBR de verdade (o YouTube recebe o fluxo inteiro)

Pedido do dono do produto, com a tela do YouTube Studio mostrando saúde **Ruim** e o aviso "O YouTube não está recebendo
vídeo suficiente para manter um stream contínuo": "encontre, corrija e torne essa plataforma uma ferramenta profissional
de transmissão".

## O que estava errado

A mesa codifica a imagem uma vez só, no próprio computador (motor próprio, com a placa de vídeo), e o Distribuidor
repassa essa mesma cópia para todas as plataformas. Isso estava certo. O erro estava no tamanho do fluxo: com a imagem
parada (arte, regressiva, slide), o codificador do navegador entregava quase nada, mesmo no modo "bitrate constante".
Medido na bancada: **0,3 Mbit/s numa live configurada para 6 Mbit/s**. O YouTube vê o fluxo minguar, marca a saúde como
Ruim e avisa que não recebe vídeo suficiente. Quando a cena volta a mexer, o bitrate pula de uma vez para o máximo, numa
internet que não vinha sendo usada.

O 9:16 (Instagram/TikTok) não tinha o problema porque é feito pelo x264, que já completa o fluxo até o bitrate (CBR com
enchimento, como o OBS e os codificadores de broadcast).

## A correção

- **CBR de verdade no motor da mesa:** quando um quadro sai abaixo do orçamento, ele leva junto uma unidade de enchimento do
  próprio H.264 ("filler data"), que todo decodificador ignora. O fluxo fica constante em cerca de 90% do bitrate escolhido,
  com a cena parada ou em movimento. Medido na bancada, com as 6 plataformas pelo Distribuidor: de 0,3 para 5,4 Mbit/s
  em 6 Mbit/s, 30 q/s, sem nenhuma parada na chegada e decodificando sem erro.
- **O Fluxo Adaptativo continua mandando:** se a internet de envio cai, o bitrate desce e o enchimento desce junto.
  Os testes de internet fraca (4,5 Mbit/s) e oscilando (10 → 3,8 → 10 Mbit/s) passam.
- **Menos quadros-chave à toa:** quando o computador ficava sem fôlego e descartava um quadro, a mesa forçava um
  quadro-chave, o quadro mais pesado de todos, o que gerava mais descarte. Esse quadro-chave não era necessário e saiu.
- **Bancada nova:** o teste das 6 plataformas agora mede a chegada como a plataforma vê (ritmo da imagem contra o relógio,
  paradas e atraso) e confere que o fluxo fica perto do bitrate escolhido. Também roda com o Distribuidor preso a um
  núcleo só, como o servidor KVM 1: as 6 plataformas, com o 9:16 criado lá, chegaram em tempo real.

## Para atualizar

Instale o Andrômeda Live 0.53.1 no computador da mesa. O servidor não precisa de atualização para esta correção.

---

# Andrômeda Live 0.53: câmeras IP (RTSP) na mesa

Pedido do dono do produto: "tem uma câmera conectada na rede via IP, ou na internet, temos condições de receber? Por exemplo,
uma câmera de uma igreja que tem uma câmera conectada, se me passam o endereço ela chega na mesa?" e "crie o RTSP".

Agora chega. Com o endereço RTSP da câmera, a imagem e o som entram num canal da mesa (CAM 1 a CAM 10), como qualquer outra
câmera: PREVIEW, PGM, mosaico, mixer de áudio, gravação e transmissão.

## Como usar

1. Na página **Câmera**, painel **Câmeras IP (RTSP)** (ou em Fontes de câmera → Configurar câmeras IP).
2. Escolha o canal, cole o endereço RTSP da câmera e preencha usuário e senha, se a câmera pedir. Se o endereço vier com
   usuário e senha dentro (`rtsp://admin:senha@192.168.0.20:554/...`), a mesa separa nos campos sozinha.
3. Clique em **Conectar câmera**. O painel mostra o que está chegando, por exemplo
   `Recebendo · 1920×1080 · H.265 · 25 q/s · com som`.

Endereços comuns (confira no manual da câmera):
- Intelbras e Dahua: `rtsp://IP:554/cam/realmonitor?channel=1&subtype=0`
- Hikvision: `rtsp://IP:554/Streaming/Channels/101`
- Outras marcas: procure "RTSP" no menu de rede da câmera ou no aplicativo do fabricante.

## O que a mesa faz com a câmera

- **Imagem até 1920×1080 e 30 q/s.** Câmera maior (2K, 4K) é reduzida para 1080p; câmera menor não é ampliada; câmera em
  pé chega em pé, sem distorcer. Câmera a 25 q/s chega a 25 q/s (sem quadro repetido); a 60 q/s, chega a 30.
- **H.264 e H.265 (HEVC)**, os dois formatos das câmeras IP atuais.
- **Som da câmera** (AAC ou G.711, o som das câmeras de segurança), no canal do mixer, com atraso de imagem e som parecido.
- **Reconecta sozinha.** Se a câmera cair (rede, energia, câmera reiniciando), a mesa tenta de novo em 1 s, 2 s, 4 s, até
  10 s entre tentativas, e volta a mostrar a imagem quando a câmera voltar. Câmera que fica muda é reiniciada em 8 s.
- **Avisos em português claro:** senha recusada, caminho errado, porta fechada, câmera que não responde, nome que não
  existe na rede. Com senha errada a mesa para na primeira recusa: várias tentativas erradas bloqueiam o usuário em
  muitas câmeras.
- **Câmera que só aceita UDP**: a mesa tenta por TCP (mais firme pela internet) e, se a câmera recusar, passa para UDP.
- **A senha fica só na memória do programa.** Não é gravada no computador nem nos registros de diagnóstico; o computador
  lembra o endereço e o usuário de cada canal. Com a mesa recarregada, a câmera continua no ar.
- Câmeras IP e entradas Blackmagic somam até 8 entradas de rede ao mesmo tempo. O canal ocupado por uma câmera IP aparece
  como `CAM 2 · Câmera IP`, o botão do canal como `RTSP ●`, e o rodapé do PGM como `CÂMERA IP · 1920×1080`.

## Câmera em outro lugar, pela internet

A mesa busca o vídeo na câmera. Para uma câmera fora da rede da mesa (outra igreja, outro prédio), a câmera precisa estar
acessível pela internet: a porta RTSP aberta no roteador do local (encaminhada para a câmera) ou um endereço DDNS.
Câmera que só é vista pelo aplicativo do fabricante (número de série ou QR code) não tem endereço RTSP utilizável: ative o
RTSP no menu da câmera.

## Também nesta versão

- **Comandos só com dois cliques.** Pedido do dono do produto: "todos os comandos precisam ser ativados com duplo clique".
  Os botões do painel Comandos (GC, LOGO, ARTE, REGRESSIVA, JANELA, VINHETA, TRILHA, VT, BARRAS, BLACK, MOSAICO,
  PONTO, INTERCOM, TRACKING e MARCAÇÕES) agora só fazem efeito com dois cliques, ou dois toques na tela de toque.
  Assim, um clique sem querer não muda nada no AR. Com um clique só, o botão mostra "2 CLIQUES" por um instante e não
  dispara nada.
  - **Os ajustes de cada comando**, que antes abriam com dois cliques, agora abrem com o **botão direito do mouse**, ou
    com o toque longo na tela de toque.
  - **Os atalhos do teclado** (F1, F2, F3, A, T…) continuam disparando com uma tecla só.
  - **CUT, AUTO, os botões do Áudio master e a escolha de câmera no multiview** não mudam: continuam com um clique.
- A tela antiga de portas, em Configurações, dizia que a mesa recebia câmeras IP na porta 8554 do computador, o que não
  existia. Agora ela diz como funciona: a mesa busca o vídeo na porta RTSP da própria câmera (normalmente 554).

## Inclui a 0.52.1 (Andrômeda Cam)

- **iPhone em pé abre com a imagem em pé**, e deitado sai deitada, também ao trocar de lente (antes abria deitada e só
  ficava em pé depois de girar o celular e voltar). No Android nada muda.
- **Tally inteiro à vista**: a moldura NO AR / PREVIEW fica dentro da área segura da tela, com cantos arredondados (antes os
  cantos curvos do iPhone cortavam a moldura).
- Detalhes em `ATUALIZACAO_052.md`.

## Para atualizar

Instale o Andrômeda Live 0.53.0 no computador da mesa: as câmeras IP funcionam no programa da mesa.
Para a Andrômeda Cam (0.52.1), atualize também o servidor, porque a página da câmera sai dele:
`cd /root/andromedalivecam && git pull && bash cloud/atualizar.sh`
