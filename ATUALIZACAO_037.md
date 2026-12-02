# Andrômeda Live 0.37 — visual profissional: mesa inteira numa tela, Central de transmissão e estado da live sempre à vista

## 0.37.3 — Posições de câmera, áudio master prático e áudio em alta qualidade
- **Caixa nova na Operação: Posições de câmera (1 a 4).** Feita para câmeras paradas, sem operador:
  - **programar antes:** ponha a câmera no PREVIEW, enquadre, toque em **GRAVAR** e no número (1 a 4);
  - **durante o programa:** ponha a câmera no PREVIEW e toque na posição; a câmera vai para aquele enquadramento antes de entrar no ar;
  - cada botão mostra a miniatura do enquadramento gravado e o zoom;
  - se o Controle de câmera estiver desligado, ele liga sozinho ao tocar numa posição;
  - se a câmera já estiver no AR, a mesa avisa que o movimento aparece ao vivo.
- **Controle de câmera com 4 posições** (antes 6): são as mesmas 1 a 4 da caixa Posições e das MARCAÇÕES.
- **Áudio master mais prático e compacto:**
  - estado e Remoto numa linha;
  - ÁUDIO e RETORNO lado a lado;
  - medidores L/R em neon gel;
  - volume, FADE OUT e o tempo do fade numa linha só.
- **Áudio do programa em alta qualidade:**
  - plataformas e gravação: AAC-LC **256 kb/s** (antes 160), 48 kHz, estéreo, dentro do limite de todas as plataformas;
  - trecho entre a mesa e o serviço: Opus 256 kb/s (antes 160), para o AAC final não herdar perdas;
  - **limitador de pico no master** em −1 dBFS: somar várias fontes nunca estoura nem distorce; abaixo disso, o som passa intacto;
  - conferido numa live de teste: a plataforma recebeu AAC-LC 48 kHz estéreo a 256 kb/s.
- **Modelo pronto sem mexer acompanha a versão nova:** quem usa o Estúdio sem ter mudado nada recebe a caixa Posições no lugar certo. Os itens ocultos são mantidos.

## 0.37.2 — acabamento pedido pelo operador
- **Câmeras:** a moldura é sempre linha contínua, também sem sinal. Antes era tracejada.
- **Comandos:** só o nome no botão, sem a linha de subtítulo. Os nomes aparecem inteiros: REGRESSIVA, MARCAÇÕES.
- **Áudio master:** o botão FONES passa a se chamar **RETORNO**. Ele faz o mesmo: ouvir o PGM nos fones deste computador.
- **Medidores de áudio finos, em neon gel:**
  - barra fina, contínua, em degradê neon (verde → amarelo → rosa);
  - brilho e reflexo de gel por cima;
  - vale no áudio master (L/R) e nos canais do mixer;
  - em 0 dBFS, o brilho fica vermelho.
- **Controle de câmera reorganizado:**
  - preview à esquerda;
  - ajustes em três cartões lado a lado: **óptica** (lentes, zoom, enquadramento), **imagem** (exposição e balanço de branco) e **posições** (as 6 marcações);
  - cabe na gaveta sem rolar para achar os controles; em telas estreitas, as colunas se reorganizam.

## 0.37.1 — Andrômeda Cam: ajustes escondidos atrás de uma seta discreta
- Os ajustes da câmera (lente, formato, zoom, WB, exposição, estabilização e foco) **começam escondidos**, e o visor fica livre.
- **Seta discreta no canto superior esquerdo:** transparente, colada na borda da tela. Um toque na seta (›) abre os ajustes; outro toque (‹) fecha, e fecha também o ajuste que estava aberto (por exemplo, a barra de zoom).
- **Em pé e deitado:** deitado, os ajustes abrem na coluna da esquerda, embaixo da aba; em pé, abrem em grade, embaixo da aba.
- **A mesa continua controlando a câmera** (zoom, lente, enquadramento, exposição) com os ajustes escondidos.
- **Ensaio novo** (`test/cam-ajustes-e2e.cjs`), em pé e deitado: escondido ao ligar, a seta abre, a seta fecha tudo.

A mesa ganhou o acabamento das mesas de corte e dos programas de transmissão profissionais. As funções não mudaram de lugar no código: atalhos, botões, layouts salvos e a segunda tela continuam funcionando.

## Operação: a mesa de corte inteira numa tela (layout Estúdio)
- **Sem rolagem, mesmo num notebook de 1366×768.** Na mesma tela ficam:
  - PREVIEW e PGM;
  - o áudio master;
  - as câmeras;
  - os Comandos;
  - CUT/AUTO/T-bar.

  Antes, o corte ficava cortado embaixo, e o mixer, o VT e a trilha exigiam rolar a página.
- **Gaveta de abas embaixo da tela:** VT · Playlist, Controle de câmera, Trilha, Intercom e Mixer de áudio.
  - Um clique abre o painel por cima da mesa; outro clique (ou **Esc**) recolhe.
  - A mesa lembra qual aba estava aberta.
- **Quem usava um modelo pronto** (Broadcast ou Padrão) passa ao Estúdio uma única vez. Um layout personalizado ou salvo com nome fica como está.
- Os outros modelos continuam em **Personalizar → Modelo**, e a coluna Página tem a opção **Gaveta**.

## Barra do topo: o estado da live sempre à vista
- **NO AR** vira a lâmpada vermelha de estúdio, com o tempo no ar.
- **SAÍDA** mostra a taxa real medida pelo serviço em cada destino, somada.
- **DESTINOS** mostra quantos estão no ar: verde com todos, âmbar com algum reconectando, vermelho se nenhum.
- Saiu o "LATÊNCIA 3ms": era um valor fixo, que nunca mediu nada.

## Transmissão: Central de transmissão
- **No topo da página:** TRANSMITIR/PARAR, o modo (transmitir e gravar, só transmitir, só gravar) e o estado da live em letras grandes:
  - Pronto;
  - Falta servidor ou chave;
  - Conectando;
  - NO AR · 00:12:34.
- **Resumo do que vai ao ar:** saída, destinos prontos ou no ar, programa e plataformas.
- **Ordem da página:** destinos primeiro. O **Avançado** (codificador, sincronismo de som e imagem, teste do computador) fica recolhido; um clique abre.

## Acabamento
- **Superfícies grafite neutras e cor só para estado:** vermelho = no ar, verde = preview, âmbar = transição/atenção, azul = foco.
- **Tipografia Inter**, com números alinhados, embutida no programa (licença livre SIL OFL).
- **Câmeras com moldura de tally:** nome na faixa de baixo, tecla de corte e mosaico discretos.
- Áudio master, monitores e corte mais compactos, sem textos cortados ("HABILITAR ÁUDIO", "FADE OUT").

## Testes
- **Ensaio novo** (`test/estudio-layout-e2e.cjs`), em 1366×768 e 1920×1080:
  - rolagem 0;
  - nenhum painel ou controle passa da tela;
  - a gaveta abre e recolhe (clique e Esc);
  - a Central de transmissão aparece na ordem certa, com o Avançado recolhido.
- **Ensaio da tela travada** (`test/tela-travada-e2e.cjs`), rodado em 1366×768 com o visual novo: live no ar sem buraco, 1080p a 30 q/s.
