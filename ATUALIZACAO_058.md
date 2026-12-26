# Andrômeda Live 0.58: controle de câmera PTZ e tracking girando a câmera

> **0.58.1 (ajustes pedidos pelo operador):**
> - **Áudio master** no estilo Mesa de corte: ÁUDIO HABILITADO, RETORNO e FADE aceso deixam de ofuscar. Fundo escuro tingido,
>   borda e luz acesas e texto claro, legível de longe.
> - **Comandos** no estilo Mesa de corte: paradas, todas as teclas na mesma cor clara (a do INTERCOM). Continuam verde no
>   preview/ponto e vermelha no AR. BLACK continua escura e BARRAS continua com as barras de cor.
> - **Comandos com um clique** (todos os estilos, inclusive a TRILHA): um clique põe no AR ou tira do AR; dois cliques (ou o botão
>   direito) abrem os ajustes do comando. O duplo clique não liga e desliga o comando: o clique espera ~0,3 s para saber se vem o
>   segundo. Teclado e atalhos continuam na hora. Na tela de toque: um toque dispara, dois toques abrem os ajustes. Substitui a
>   regra dos dois cliques para disparar da 0.53.
> - **ESC sempre volta para a Operação**, de qualquer página (Transmissão, Câmera, Funções, Ajuste, Diagnóstico, Ajuda), mesmo
>   com o cursor num campo de texto. Também fecha a janela de ajustes que estiver aberta.
> - **Painel VU Studio Pro retirado** da barra de baixo, a pedido do dono: era só a referência do formato. Os medidores líquidos
>   continuam em toda a mesa (canais do Mixer, Áudio master, PGM, envio, microfone). Layout salvo com o painel abre normalmente.
> - **Mixer de áudio na barra de baixo** cabe inteiro no tamanho em que abre, sem rolar: canais à esquerda, origem do áudio e
>   microfone à direita, canais mais baixos e teclas ON / AFV / MUTE menores. Em notebook (1366×768) também cabe.

A mesa agora move câmeras PTZ de rede pelo **VISCA sobre IP**: joystick, zoom, foco, 4 posições guardadas na câmera e
o **tracking girando a PTZ de verdade** para manter quem fala no quadro. A imagem continua chegando pelo RTSP
(Câmeras IP) ou por outra entrada; o controle vai no mesmo canal.

## 1. Ligar a PTZ (uma vez)

Em **Câmera → Câmeras IP (RTSP)**:

1. Escolha o canal e conecte a câmera pelo endereço RTSP, como antes.
2. Em **Controle PTZ**, escolha **VISCA sobre IP (Sony, porta 52381)** ou **VISCA UDP (porta 1259)**, conforme o manual da câmera.
3. O IP vem do endereço RTSP; confira a porta e clique em **Testar movimento**: a câmera gira um pouco e volta.
   Se ela não responder, confira o IP, a porta e se o VISCA sobre IP está ligado no menu de rede da câmera.

A mesa lembra o protocolo, o IP e a porta de cada canal. O VISCA não tem senha: o serviço local só fala com o IP
configurado e só aceita comandos da mesa.

## 2. Operar pelo Controle de câmera

Com o canal da PTZ escolhido no painel **Controle de câmera** (ativo):

- **Joystick:** quanto mais longe do centro, mais rápido a câmera gira. Soltou, ela para. As setas do teclado também movem.
- **Velocidade:** limita a velocidade máxima do joystick.
- **Zoom contínuo:** a barra (ou os botões − Abrir e + Fechar, seguros) dá zoom; ao soltar, para.
- **Foco:** AUTO ou MANUAL, Perto e Longe (seguros) e **Focar agora**.
- **PARAR:** interrompe qualquer movimento das PTZ na hora e desliga o tracking delas. A tecla **Esc** faz o mesmo.
- O controle nasce desligado, como o do celular: nada é enviado à câmera até o painel ser ativado.

Segurança: se a mesa parar de mandar comandos no meio de um giro por mais de meio segundo, o serviço local manda PARAR sozinho.

## 3. Posições com nome e atalho

- **GRAVAR** guarda a posição na própria câmera; **CHAMAR** leva a câmera até ela, com a velocidade de **Chegar em**.
- **NOMEAR** dá nome à posição (Púlpito, Coral, Plano geral...).
- Pelo teclado: com a câmera no PREVIEW, a tecla **P** abre as MARCAÇÕES e as teclas **1 a 4** chamam as posições.
  A caixa **POSIÇÕES** da Operação também chama as posições da PTZ.
- **Ao pôr no PREVIEW:** se quiser, a câmera vai sozinha para uma posição quando entra no PREVIEW (nunca a câmera que está no AR).

## 4. Tracking girando a PTZ

No painel Controle de câmera, botão **Tracking** do canal da PTZ:

- **Seguir:** Rosto, Pessoa (corpo) ou Movimento. **Enquadramento:** Fechado, Médio ou Aberto (olhos perto do terço de cima, com espaço acima da cabeça).
- **Movimento** e **Zona de conforto:** quão rápido a câmera reage e quanto a pessoa pode andar antes de a câmera mexer.
- **Áreas ignoradas** (telão, TV, espelho): na PTZ elas ficam presas à posição da câmera e continuam no lugar certo quando ela gira.
- **Limites de giro:** posicione a câmera e marque até onde ela pode ir para os lados, para cima e para baixo.
- **Se perder o alvo:** manter a posição, ou esperar 2 segundos e voltar devagar para uma posição salva (por exemplo, Plano geral).
- **Duas pessoas no quadro:** a câmera mira o meio delas e abre o zoom para caber as duas.
- **Zoom:** segue o tamanho da pessoa, devagar; fecha depois de uns 10 segundos com a pessoa parada e abre quando ela anda.
- **No AR com cuidado:** com a câmera no PGM, só correções suaves. Fora do ar, corrige livre.
- **A mão do operador manda:** mexer no joystick pausa o tracking por alguns segundos.
- **Luz de status:** verde seguindo e vermelha quando perdeu a pessoa, no botão do canal e no mosaico.
- **Atraso da imagem:** automático (análise + RTSP) ou escolhido. A posição que a câmera informa entra na conta para ela não passar do ponto.
- **Ajustes da câmera (do manual):** campo de visão aberto, zoom óptico máximo e unidades de posição por grau. A velocidade real de giro é medida sozinha.

### Modo teste com vídeo gravado

**Modo teste (vídeo gravado)...** abre um arquivo de vídeo como se fosse o palco: uma PTZ simulada vê só um recorte,
que gira e dá zoom conforme o tracking manda. A tela mostra quantas vezes a câmera perdeu a pessoa, quanto balançou e o
atraso médio. Bom para testar luz fraca, roupa escura, pessoa atrás do púlpito, duas pessoas no palco e o telão mostrando
gente, sem evento ao vivo. Nada é enviado a câmera nenhuma.

## O que conferir na câmera real

A suíte automática prova os comandos contra um simulador VISCA. Na primeira câmera PTZ, confira:

- Joystick solto: a câmera para na hora, sem escorregar.
- Posição gravada e chamada 10 vezes volta ao mesmo enquadramento (Posição 1 = memória 0 do VISCA).
- Velocidade de chegada à posição ("Chegar em"): o comando muda de uma marca para outra.
- Câmera desligada e religada: a mesa reconecta a imagem e o controle.
- Duas PTZ ao mesmo tempo, cada uma no seu canal.
- Atraso entre mexer o joystick e ver o giro na mesa, medido e anotado.
- Tracking com a pessoa andando de um lado ao outro do palco.

Câmeras só com VISCA pelo cabo serial (RS-232 ou RS-485) precisam de um conversor serial para rede. Câmeras só com ONVIF
e a entrada NDI nativa ficam para uma próxima versão, se os testes mostrarem a necessidade.
