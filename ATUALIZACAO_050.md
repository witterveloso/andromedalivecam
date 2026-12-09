# Andrômeda Live 0.50: Andrômeda Cam com visor broadcast em tela cheia

Pedido do dono do produto: a Andrômeda Cam estava com cara de amadora. O modelo de referência é o visor de uma câmera
profissional (monitor de câmera): a imagem no centro, livre, e tudo em volta dela.

## Novo visor (celular deitado)

- **Imagem livre.** A imagem fica numa área só dela, inteira (sem corte). Nenhum botão, texto ou véu fica por cima.
  Por cima da imagem só aparecem, por um instante, os avisos importantes (erro, rede fraca) e o ajuste que o operador abriu.
- **Barra de status em cima**, como num monitor de câmera:
  - tally (NO AR / PREVIEW / ESPERA);
  - nome da câmera;
  - parâmetros sempre à vista: LENTE, FORMATO (ex.: 1080p30), ZOOM, WB, EXP, ESTAB e FOCO;
  - contador de tempo, com o ponto vermelho piscando quando a câmera está no ar.
- **Comandos na lateral direita**, no lugar do polegar:
  - ajustes (engrenagem);
  - MIC (mudo);
  - o botão grande de ligar e desligar: disco vermelho, que vira quadrado quando a câmera está no ar;
  - FALAR (com a mesa).
- **Lateral esquerda:**
  - tela cheia;
  - lentes do aparelho;
  - grade de enquadramento.
- **Rodapé:**
  - medidor do microfone, com CLIP;
  - telemetria curta: rede, enlace em ms, bateria.
  - Os números técnicos (qualidade real, taxa de envio) aparecem quando o operador toca no contador de tempo.
- **Tally** como luz de câmera: moldura vermelha (no ar) ou verde (preview) na borda da tela, sem tingir a imagem.

## Celular em pé

- A imagem usa a largura toda.
- As barras ficam translúcidas nas bordas: status e parâmetros em cima; medidor, telemetria e comandos embaixo.
- Lentes e grade flutuam logo acima dos comandos, como na câmera do próprio celular.
- A faixa central da imagem fica sempre livre.

## Ajustes da imagem

- A aba **AJUSTES**, que escondia os parâmetros, saiu: eles ficam sempre à vista na barra de status.
- Tocar num parâmetro (ex.: ZOOM) abre o ajuste. Tocar de novo, ou **Esc**, fecha.

## Andrômeda Cam: instruções dispensáveis

- Na primeira abertura, a tela inicial mostra as instruções (fones, permissões, posição do celular).
- Embaixo delas há **Não mostrar mais estas instruções**: nas próximas aberturas, a tela inicial fica só com o título e os botões.
- Para ver de novo: **Ajustes → Aparelho → Mostrar as instruções na tela inicial**.

## Mesa: comandos abrem o AJUSTE com dois cliques

- Os comandos que também têm ajuste na página **AJUSTE** abrem lá com dois cliques, já no ajuste certo:
  **GC, LOGO, ARTE, JANELA e REGRESSIVA**.
- ARTE e REGRESSIVA abriam uma janelinha; agora abrem a página. O tempo da regressiva (−30 s / +30 s, NO AR, pausar,
  reiniciar e tamanho) passou para o ajuste **Regressiva** do AJUSTE.
- O cabeçalho do AJUSTE ficou centralizado: título, explicação, atalhos (GC, Logotipo, Arte, Janela, Regressiva) e os botões
  Aplicar e Descartar.

## Mesa: boas-vindas com "Não mostrar mais"

- Ao abrir a mesa, um cartão no canto apresenta o tutorial da AJUDA e lembra que **Esc** volta para a Operação.
- O cartão não bloqueia a mesa.
- Ele volta a cada abertura até o operador marcar **Não mostrar mais este aviso**.

## Tutorial (AJUDA): Esc e transmissão

- **Esc:** o tutorial explica que, ao abrir uma página pela barra de cima (Transmissão, Câmera, Funções, Ajuste,
  Diagnóstico), **Esc** volta para a página inicial da mesa (Operação). O lembrete aparece nas lições que usam essas páginas.
- **Transmitir para as plataformas** começa por um passo novo: **primeiro** abra as páginas de transmissão das plataformas
  (YouTube Studio → Transmitir ao vivo, Facebook → Vídeo ao vivo e as outras) e deixe cada uma esperando o sinal.
  **Depois** conecte no Andrômeda. Com a plataforma já esperando, a imagem aparece lá em poucos segundos.

## Tutorial da mesa (AJUDA): BLACK e BARRAS

- **F1** prepara o BLACK no Preview (entra no ar com o corte).
- **Shift+F1** coloca o BLACK direto no ar, com fade.
- O mesmo vale para as BARRAS: **F2** prepara e **Shift+F2** coloca direto no ar.
- No notebook, as teclas F1 a F12 podem precisar do **Fn** junto (Fn+F1). O tutorial e a lista de atalhos agora avisam isso.

## O que não mudou

- A conexão da câmera (trechos travados) não foi alterada: ponto de encontro, ligação direta, imagem pelo servidor, escolha de
  mensageiro, confirmação da mesa e alta definição continuam iguais. Só mudou a tela.
- Os mesmos comandos continuam lá, com os mesmos atalhos e comportamentos.

## Testes

- Novo `test/cam-visor-e2e.cjs`, em 5 tamanhos de celular (deitado e em pé). Ele confere que:
  - deitado, nenhuma barra cobre a imagem;
  - em pé, a faixa central fica livre;
  - todos os comandos cabem na tela;
  - a página não rola de lado.
- `ajuda-e2e` confere as boas-vindas (Não mostrar mais) e o passo novo da Transmissão.
- `cam-ajustes-e2e` e `cam-fluido-e2e` foram atualizados para os parâmetros sempre à vista e entraram no CI.

## Servidor

Depois de publicar, atualize o servidor da empresa para que o link da câmera sirva o visor novo:

    cd /root/andromedalivecam && git pull && bash cloud/atualizar.sh

