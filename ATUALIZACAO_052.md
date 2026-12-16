# Andrômeda Live 0.52: 9:16 criado na nuvem, captura do PGM pela placa e correções da auditoria

## 0.52.1: Andrômeda Cam abre em pé e tally inteiro

Pedido do dono do produto: "corrija a margem do tally que está cortando. Se o celular abrir o aplicativo Andrômeda Cam na
vertical, a imagem deve ficar na vertical. Quando vira o celular para horizontal, a imagem vai para horizontal".

- **iPhone em pé abre com a imagem em pé.** O Safari do iPhone, quando a câmera pedia a imagem em pé (1080×1920), pegava o
  formato largo do sensor sem girar: com o celular em pé a câmera abria deitada e só ficava vertical depois de girar o
  celular e voltar (WebKit 323550). Agora, no iPhone e no iPad, a câmera pede sempre no sentido do sensor (deitado) e o
  próprio Safari gira a imagem com o celular: em pé sai 9:16, deitado sai 16:9, também ao trocar de lente (0,5×, 1×, Tele).
  No Android nada muda.
- Ao abrir e ao girar, a câmera espera até 1,5 s o Safari girar o quadro antes de mexer na câmera (antes ela reabria a câmera
  à toa nesse intervalo).
- **Tally inteiro à vista.** A moldura vermelha (NO AR) e verde (PREVIEW) ficava colada na borda da tela; no iPhone deitado
  os cantos curvos da tela cortavam a moldura embaixo. Agora ela fica dentro da área segura (fora da ilha da câmera e do
  indicador de início) e com cantos arredondados.
- Na mesa, uma câmera em pé (9:16) entra inteira no PGM 16:9, com as laterais preenchidas pela própria imagem desfocada e
  escurecida (nada é cortado).

Para atualizar a câmera, atualize o servidor (a página da câmera sai dele):
`cd /root/andromedalivecam && git pull && bash cloud/atualizar.sh`


Pedidos do dono do produto: "sistema de transmissão ainda tá fraco para multiplataforma. Você não ia criar uma tecnologia
para replicar sem ter que forçar vídeo? Trabalhe nisso" e "corrija todas as falhas. Esse sistema não pode conter erros".

Os dois arquivos de diagnóstico da live (notebook Intel Core i5-8265U, vídeo integrado UHD 620, versão 0.51.0) mostraram
o que derrubou a transmissão e o que deixava a imagem com menos quadros novos do que devia.

## O que estava errado e o que mudou

**1. O Instagram foi recusado pelo Distribuidor.** A chave do Instagram ao vivo traz parâmetros (`...?s_bl=1&s_sc=...&a=...`)
e o Distribuidor recusava qualquer endereço com `?`. Resultado: "Instagram: endereço recusado pelo distribuidor".
Agora a chave é aceita inteira. Continuam recusados espaços, aspas, `|`, `#`, colchetes e qualquer coisa que mude o sentido
do endereço.

**2. Ligar o Instagram no meio da live derrubou a transmissão.** O 9:16 era montado no notebook: o computador decodificava
o 16:9, desfocava, recortava e codificava um segundo vídeo. Na placa integrada (Quick Sync), isso ficou em 0,26× do tempo
real. A mesa travou por 7 a 24 segundos, os quadros novos caíram para 0 a 6 por segundo e a live caiu.
**Novo: 9:16 criado na nuvem.** A mesa manda **uma cópia só, em 16:9**. O Distribuidor Andrômeda, no servidor, cria o 9:16
(recorte, fundo desfocado ou barras, 1080×1920 ou 720×1280) e entrega ao Instagram e ao TikTok. O notebook não decodifica
nem codifica nenhum segundo vídeo, e a internet de envio leva metade.
- Mudar o enquadramento do 9:16 ao vivo continua funcionando: só o 9:16 do servidor é refeito, sem derrubar o Instagram.
- Se o servidor estiver no limite, ele alivia o próprio 9:16 (codificação mais leve, depois 720×1280; nunca menor).
- Servidor ainda não atualizado, servidor ocupado com outra live ou Distribuidor fora do ar: o 9:16 volta a ser feito no
  computador, sozinho, com aviso. Gravar o 9:16 no computador também faz o 9:16 ser criado no computador.
- Quando o 9:16 precisa ser feito no computador e a mesa já usa a placa integrada (motor Andrômeda), ele não vai mais
  para a placa integrada (foi o que travou a mesa): usa o processador com prioridade baixa, ou NVIDIA/Apple, que têm chip
  próprio.

**3. Aviso errado do Distribuidor.** O servidor mandava "A internet de envio deste computador não comporta 2 plataformas…
Use o Distribuidor Andrômeda". Quem falava era o próprio Distribuidor, e o computador manda uma cópia só. Agora o aviso
do servidor diz o que acontece lá: as plataformas estão recebendo mais devagar do que a imagem chega.

**4. "SAÍDA 10.3 Mbps" não era o envio do computador.** A barra somava a taxa de cada plataforma, inclusive as que saem
do servidor. Saíam do notebook cerca de 5,4 Mbps. Agora **SAÍDA mostra o que sai deste computador** (plataformas ligadas
daqui + a cópia para o Distribuidor), com "· nuvem ×2" quando as plataformas saem do servidor. Passe o mouse para ver
quanto o servidor manda às plataformas. A tela de Transmissão também passou a estimar uma cópia só quando o 9:16 é feito
na nuvem.

**5. Avisos mandavam "use 720p".** Contrariava a regra de 1080p ou 4K. Os avisos agora dizem a causa certa. Com o motor
Andrômeda, o serviço só copia o vídeo; "0,88×" quer dizer que a imagem chega da mesa mais devagar que o tempo real. O aviso
diz isso e o que fazer (fechar programas pesados, cabo de força). A mesa entra em modo leve sozinha.

**6. Só 12 a 15 quadros novos por segundo no PGM.** O teste antes da live mediu composição 25 fps e captura 12 fps. Por
isso a mesa foi para o modo leve (15 imagens novas por segundo). O resultado ficou guardado por 24 h e impedia testar outro
método de captura.
- **Captura Andrômeda pela placa (nova).** O PGM vai ao processo de vídeo como imagem da placa (sem cópia). Lá, a placa
  converte para NV12, o formato que o codificador H.264 usa, com 1,5 byte por pixel em vez de 4. A leitura é assíncrona,
  com até 4 quadros a caminho ao mesmo tempo, e a mesa não espera nenhuma leitura terminar. Conferido no Chromium: cores
  BT.709 exatas, imagem na orientação certa, 30 quadros novos por segundo na sessão de teste.
- **O teste antes da live experimenta os três métodos** (pela placa, por fluxo e por quadro). Ele começa pelo que venceu
  da última vez e fica com o que entrega mais quadros novos. O resultado antigo, que travava em 12 fps, foi descartado.
- Se a captura pela placa falhar no meio da live (driver ou placa reiniciada), a saída reabre na captura por fluxo, na
  mesma resolução, sem passar para o codificador padrão.
- A captura pela placa só é usada com placa de vídeo de verdade. Sem placa, ou com o driver ausente ou bloqueado (o
  desenho roda no processador), ela é recusada já no teste e a mesa fica com a captura por fluxo ou por quadro. Antes,
  nesse caso, a captura pela placa podia passar no teste curto e ficar para trás na live com gravação.
- **Cadência adaptativa no modo leve.** A mesa não fica mais presa em 15. Começa em 15 e sobe para 20, 24 e 30 imagens
  novas por segundo quando o computador acompanha por 10 s. Desce em 4 s se não acompanhar, e o degrau que falhou espera
  o dobro antes de tentar de novo. Chegando a 30 estável, a mesa sai do modo leve. A saída segue em 1080p a 30 q/s o
  tempo todo.

**7. Facebook "recusado pelo servidor (confira a chave)".** Era a chave do Facebook. Depois de trocá-la, entrou no ar.
Nada a corrigir no sistema.

## Também nesta versão (0.51.1, que não chegou a ser publicada)

- A mesa entrega 1080p ou 4K, nunca menos. "Verificar e ajustar automaticamente" mede na resolução da transmissão, põe a
  placa de vídeo primeiro e só desce a velocidade do x264, nunca a resolução.
- O aviso de upload usa o bitrate que de fato sai (16:9 ajustado ao limite da plataforma mais restrita).
- Aviso de memória livre abaixo de 1 GB.

## Testes

- Distribuidor: a chave real do Instagram é aceita e endereços com argumentos continuam recusados. Com o 9:16 na nuvem,
  a mesa não abre nenhum processo de vídeo e manda só a cópia 16:9, e o servidor cria o 9:16 com a chave completa.
  Também cobertos: enquadramento novo ao vivo, recusa do servidor ocupado, servidor antigo e Distribuidor fora do ar
  (o 9:16 volta para o computador nos três casos).
- Captura pela placa no Chromium: cores, orientação, croma por bloco, anel de 4 leituras, sessão H.264 completa.
- Seis plataformas pela nuvem com a mesa de verdade (YouTube, Facebook, Instagram, Twitch, TikTok, Kick).
- Todos os testes de antes continuam passando.

## Depois de instalar

1. **Atualize o servidor** (o 9:16 na nuvem e a chave do Instagram dependem disso). No terminal da Hostinger:
   `cd /root/andromedalivecam && git pull && bash cloud/atualizar.sh`
   Sem a atualização, tudo continua funcionando como antes: o 9:16 é feito no computador, com um aviso pedindo para
   atualizar o servidor.
2. Na primeira live, o teste antes de abrir o envio pode levar até uns 13 segundos, porque experimenta os três métodos
   de captura. Depois fica guardado por 24 h.
