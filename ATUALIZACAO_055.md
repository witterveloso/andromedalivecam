# Andrômeda Live 0.55: Gravar aula prático (mexer no slide pela mesa)

O Gravar aula ficou mais direto: o professor passa o slide e clica na tela capturada sem sair do Andrômeda, troca o layout
só com o número e escolhe a câmera dele numa lista.

## Mexer na tela ou na janela gravada, de dentro da mesa

- **Próximo slide ▶** e **◀ Slide anterior**, logo abaixo do monitor da aula (ou as teclas **9** e **8**). Mandam Page Down e
  Page Up para a janela capturada, as mesmas teclas dos passadores de slide: PowerPoint, Google Slides, PDF e navegador.
- **Clique no monitor → Controlar a tela** (novo padrão): o clique no monitor da aula vira um clique de verdade naquele ponto da
  janela capturada. A rodinha do mouse rola a página, o PDF ou a planilha.
- Com o monitor da aula selecionado (um clique nele), as **setas, Page Up/Down, Espaço, Home/End, Esc, F5, B e W** vão direto
  para o slide. Depois de cada comando o foco volta para a mesa.
- Monitor inteiro capturado: o clique vai para a janela que está naquele ponto (nunca para a própria mesa).
- Funciona no **Andrômeda Live instalado no Windows**. Nada é instalado: a mesa usa as funções do próprio Windows. Em outros
  sistemas o painel avisa, e o clique continua podendo fazer zoom suave ou holofote.

## Atalhos só com o número

- **1 a 7** trocam o layout, **8** e **9** voltam e passam o slide, **0** tira o zoom e o holofote. Sem Alt.
- Valem enquanto a aula está ligada; nesse tempo os números não mandam câmeras direto ao AR (o rodapé mostra isso). Não valem
  quando se está digitando num campo nem com o painel de marcações aberto.
- Com outro programa na frente (PowerPoint em tela cheia): **Ctrl+Alt+Shift** + o mesmo número, inclusive 8 e 9.

## Lado direito mais simples

- O modelo **Gravar aula** tirou o PREVIEW e o PGM da tela (o monitor da aula já é a imagem que vai ser gravada). Eles ficam
  na gaveta de baixo, se precisar.
- Os **Comandos** ganharam a coluna direita inteira (GC, logo, arte, regressiva, janela, vinheta, trilha, VT, barras, black,
  mosaico, ponto), e o **Áudio master** fica embaixo.
- Quem estava com o Gravar aula da 0.54 sem ter mexido no arranjo passa para o novo sozinho.

## Câmera do professor: Andrômeda Cam, webcam, USB ou placa de captura

- Uma lista só, **📷 Câmera do professor**:
  - **Andrômeda Cam (celular):** as que estão ligadas e **＋ Conectar uma Andrômeda Cam**, que gera o convite ali mesmo,
    com QR code, link, Copiar e WhatsApp. Quando o celular abre o convite, ele vira a câmera do professor.
  - **Câmeras deste computador:** cada webcam, câmera USB e placa de captura (HDMI/SDI) aparece pelo nome.
  - **Outras entradas da mesa:** câmera IP, Blackmagic e mídia.
- A câmera escolhida entra numa CAM livre (nunca derruba uma Andrômeda Cam ligada) e o áudio dela fica ON no Mixer.
- As entradas da mesa (qual CAM é o professor e qual recebe a aula) ficam em **Entradas da mesa**, para quem quiser trocar.

## O que ainda precisa ser conferido no computador

Testado na bancada: os comandos do controle (clique, rodinha, teclas, ordem, foco de volta, alvo janela e monitor), o caminho
da mesa até o serviço local (com a chave da mesa), os atalhos, o modelo novo e a escolha de câmera (com uma câmera simulada).
O programa de ajuda do Windows foi compilado e respondeu na bancada; o CI do Windows confere de novo a cada versão. **Ainda não
conferido num computador de verdade:** o clique e o passar slide chegando ao PowerPoint, com a mesa e o slide em monitores
diferentes e com escala de tela (125%, 150%).
