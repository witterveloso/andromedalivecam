# Andrômeda Live 0.45 — mesa no desenho do operador

Pedido do operador, com quatro prints: o layout padrão, a barra de ajustes, os botões centralizados, a entrada de áudio USB e a página Funções.

## 1. Layout padrão do Andrômeda Live
- **Operação:** PREVIEW e PGM lado a lado em cima; **Câmeras** embaixo (3 monitores); **Áudio master** e **Comandos** à direita.
- **Comandos (3 por linha):** GC · LOGO · ARTE / REGRESSIVA · JANELA · VINHETA / TRILHA · VT · BARRAS / BLACK · MOSAICO · PONTO.
- **Barra de baixo:** VT · Playlist, Trilha · Música de fundo e Mixer de áudio.
- **Em Funções:** Corte e transições (CUT e AUTO continuam no teclado: Espaço e Enter), Posições de câmera, Controle de câmera e Intercom. Os botões TRACKING, MARCAÇÕES e INTERCOM também ficam lá.
- **Quem usa um modelo pronto sem ter mexido** passa a ver este padrão. **Quem personalizou** mantém a própria arrumação, e "Restaurar padrão" leva a este layout.

## 2. Barra de ajustes: tudo no mesmo estilo, oculto até o clique
- **Na operação:** cada ajuste da barra fica oculto e entra em cena por cima da mesa com um clique; outro clique ou Esc recolhe.
- **Ajustes novos** que forem incluídos na mesa entram nessa barra.
- **No Personalizar:**
  - Segure o painel pelo título e arraste até a barra: ele vai para ela. A barra mostra onde soltar.
  - Arrastar uma aba da barra para a mesa faz ela voltar a ser painel fixo, no lugar onde foi solta.

## 3. Texto centralizado nos botões
- HABILITAR ÁUDIO / RETORNO, FADE OUT, abas da barra e seletores do mixer com o texto no centro.
- Os seletores do mixer passam a mostrar só OFF / AFV / ON, sem cortar o texto; a legenda explica cada um.
- A grade de Comandos segue a ordem, sem quebrar linha antes do VT.

## 4. Entrada de áudio via USB (mesa de som)
No **Mixer de áudio**, em **Áudio do programa**, escolha uma das opções:
- **Câmeras:** o áudio de cada câmera, pelo mixer, como antes.
- **Mesa de som (USB):** a saída da mesa de som entra pela interface USB e vai direto para o master, no canal **MESA USB**, com medidor, volume e ON/OFF.
  - As câmeras ficam em OFF para não somar o som ambiente; o modo de cada uma volta ao sair da mesa USB.
- **Os dois:** mesa de som USB e câmeras juntas.

Comportamento da entrada USB:
- O som da mesa entra sem cancelamento de eco, sem supressão de ruído e sem ganho automático: chega como saiu da mesa.
- A interface USB é reconhecida pelo nome (Behringer, Yamaha, Focusrite, Zoom e outras) e pode ser trocada na lista.
- Se for desligada, a mesa avisa e religa sozinha quando ela voltar.

## 5. Funções
- **"GC e efeitos" agora se chama Funções.**
- **Para tirar uma função da página inicial:** em Personalizar, toque no ✕ no título do painel (ou na aba da barra). Ela continua funcionando, guardada em Funções.
- **Para voltar:** em **Funções → Funções fora da Operação**, toque em **Voltar para a Operação** (o painel volta para a barra) ou em **Voltar aos Comandos** (o botão volta aos Comandos). O próprio painel em Funções também tem o botão **↩ Voltar para a Operação**.

## Ensaios
- **Testes automáticos:** todos passaram. Nos testes de interface (13), a parte do layout foi atualizada para o padrão novo.
- **Ensaio novo no navegador real** (`test/barra-funcoes-e2e.cjs`):
  - layout padrão e Comandos em 4 linhas de 3;
  - texto centralizado;
  - barra abre e recolhe;
  - arrastar com o mouse: painel Câmeras para a barra e a aba de volta para a mesa;
  - ✕ guarda em Funções e "Voltar para a Operação" devolve, inclusive o botão TRACKING; o layout fica salvo depois de recarregar;
  - mesa de som USB: câmeras em OFF, som da entrada chegando ao master (pico 0,96) e modos das câmeras restaurados ao voltar para Câmeras.
- **Também passaram no navegador real:** câmera ao vivo (Andrômeda Cam), layout Estúdio em 1366×768 e 1920×1080, PONTO, conexão rápida e os ensaios do app da câmera.
