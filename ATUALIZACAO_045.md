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

## 5. Andrômeda Cam abre direto, sem "Sua conexão não é particular"
O celular só libera câmera e microfone em HTTPS com um certificado em que confia. Antes, a mesa usava um certificado avulso, e o celular mostrava o aviso. Agora:
- **Autoridade própria:** a mesa cria sua própria autoridade de certificado e assina com ela o certificado do endereço. Nenhum serviço de terceiros participa.
- **Instalação uma vez por celular:** o convite abre uma página da Andrômeda (não o aviso do navegador) com o passo a passo.
  - **iPhone:** Baixar certificado → Ajustes → Perfil Transferido → Instalar → Geral → Sobre → Ajustes de Confiança de Certificado → ativar "Andromeda Live …".
  - **Android:** Baixar certificado → Configurações → "certificado de CA" → Instalar.
  - Ao voltar para a página, a câmera abre sozinha.
- **Depois disso, todo convite desta mesa abre a Andrômeda Cam direto**, no Wi-Fi, no 4G e no 5G, mesmo quando o IP da mesa muda.
- **Segurança:**
  - A autoridade vale **só para endereços IP** (restrição gravada no próprio certificado). Ela não serve para nenhum site com nome, como banco, e-mail ou redes sociais.
  - A chave fica só no computador da mesa.
  - Em http passam apenas a página de entrada e o certificado público; câmera, sinal e mesa continuam só em HTTPS.
- **Para quem não quiser instalar agora:** "Abrir assim mesmo" continua levando ao aviso de antes.

## 6. Volume da Trilha no Mixer de áudio
- **Canal TRILHA no Mixer de áudio**, ao lado de MESA USB e das câmeras: medidor, estado (NO AR / SAINDO / FORA) e volume.
- É o mesmo volume do painel da Trilha: mexer em um move o outro. O fade in/out respeita esse volume.

## 7. Funções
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
- **Ensaio novo** (`test/cam-entrada-e2e.cjs`, Chromium sem ignorar certificado):
  - sem confiança: o convite mostra a página de instalação do iPhone, e não o aviso do navegador;
  - com a autoridade instalada no aparelho: abre a Andrômeda Cam direto em HTTPS (~0,2 s), com câmera e microfone liberados.
- **Testes da autoridade** (`test/autoridade.test.cjs`):
  - validade dentro do limite do iPhone;
  - o OpenSSL recusa um certificado de site com nome assinado por ela;
  - perfil do iPhone e certificado do Android corretos;
  - a chave nunca sai da mesa.
- **Também passaram no navegador real:** câmera ao vivo (Andrômeda Cam), layout Estúdio em 1366×768 e 1920×1080, PONTO, conexão rápida e os ensaios do app da câmera.
