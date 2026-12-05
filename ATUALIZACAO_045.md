# Andrômeda Live 0.45 — mesa no desenho do operador

Pedido do operador, com quatro prints: o layout padrão, a barra de ajustes, os botões centralizados, a entrada de áudio USB e a página Funções.

## 0.45.7 — conexão travada, alta definição no Wi-Fi e no 5G, AJUSTE e FUNÇÕES

Pedido do operador: "ficou perfeita a conexão — bloqueie essa função para que não aconteça nenhuma alteração sem minha autorização. Agora a imagem precisa chegar em alta definição tanto no 5G quanto no Wi-Fi. Pode remover a opção posições de câmera. Toda opção fora da página inicial (corte e transições, controle de câmera, intercom) deixe em Funções. GC, logo, arte e janela num novo campo, como ajuste, com as mesmas configurações. Todos os campos da parte de cima em caixa alta."

**Conexão travada.** O caminho câmera → mesa (ponto de encontro, ligação direta, imagem pelo 5G, escolha do mensageiro, confirmação da mesa, alta definição) está travado:
- `scripts/conexao-travada.cjs` lista os trechos travados e `conexao-travada.json` guarda a impressão digital (SHA-256) de cada um.
- `test/conexao-travada.test.cjs` roda no CI: qualquer mudança nesses trechos reprova o CI e a versão não sai.
- Para mudar com autorização do dono, existe `--autorizar`, que registra quem autorizou e quando no histórico, à vista no PR.
- `CLAUDE.md` deixa a regra escrita para qualquer sessão futura.
- Conferido: uma linha a mais em `nuvem-cam.js` reprova o teste.

**Alta definição no Wi-Fi.** Antes, a ligação direta começava em ~300 kb/s e a imagem subia aos poucos: 480×270 → 640×360 → 960×540 → 1280×720 → 1920×1080 em 18 s (medido). Agora:
- A imagem já começa em alta definição: o celular parte de até 6 Mbps, com piso de 1,5 Mbps e teto no bitrate do convite.
- A rede apertada sacrifica quadros, não resolução (`maintain-resolution`).
- Medido: 1920×1080 desde o primeiro quadro.

**Alta definição no 5G.** O 1080p segura até 1,2 Mbps (antes, 2 Mbps). Só abaixo disso desce para 720p, que ainda é HD.

**Mesa:**
- A caixa "Posições de câmera" saiu da mesa. Layouts salvos com ela continuam valendo, só sem a caixa.
- **FUNÇÕES** guarda o que fica fora da tela inicial: Corte e transições, Controle de câmera e Intercom, cada um com "Voltar para a Operação".
- **AJUSTE** é uma aba nova com GC, Logotipo, Arte e Janela (e a Regressiva), com as mesmas configurações de antes. A Arte é o mesmo painel do botão ARTE dos Comandos.
- As abas e botões do topo estão em caixa alta: OPERAÇÃO, TRANSMISSÃO, CÂMERA, FUNÇÕES, AJUSTE, DIAGNÓSTICO, PERSONALIZAR.

**Testes:**
- Novo `test/cam-hd-e2e.cjs`: 1080p no Wi-Fi em até 6 s. Com o código da 0.45.6 levava 18 s.
- `barra-funcoes-e2e` confere AJUSTE, FUNÇÕES e a caixa alta.
- A imagem na mesa nos outros testes de câmera passou de 320×180 / 480×270 para 1920×1080.
- 230 testes unitários e 9 e2e passando.

**Limite honesto:** testado com câmera e rede simuladas. Num Wi-Fi ou 5G real fraco, o WebRTC ainda pode reduzir os quadros por segundo para manter a resolução.

## 0.45.6 — a imagem da câmera chega à mesa por qualquer rede

Pedido do operador, com o log da mesa: "o celular conecta pelo link do GitHub; a mesa, em qualquer rede, recebe o sinal independente da conexão do celular. Do jeito que está, o sinal não chega."

**O que o log mostrou:**
- A mesa registrou "CAM 1 conectou" e "imagem chegando pelo ponto de encontro", mas a imagem não aparecia.
- O mesmo log trazia duas vezes "Ponto de encontro das câmeras indisponível": a mesa estava sem acesso a dois dos mensageiros públicos do ponto de encontro.

**A causa:**
- A conversa (convite, conectou, recados) vai por todos os mensageiros ao mesmo tempo, então passa se a mesa alcança pelo menos um.
- A imagem vai por um mensageiro só, para não multiplicar o envio pelo 4G/5G. O celular escolhia o primeiro que ele mesmo conseguia, sem saber se a mesa alcançava aquele.
- Quando escolhia um que a mesa não alcança, a câmera aparecia conectada, mas a imagem se perdia no caminho.

**A correção:**
- O celular manda a imagem pelo mensageiro por onde ouviu a mesa mais recentemente, ou seja, um que os dois lados alcançam.
- A mesa confirma ao celular, a cada 2 s, quanto recebeu.
- Se em 6 s nada novo chegar, o celular deixa aquele mensageiro de lado por 60 s e troca sozinho por outro.

**Testes:**
- Novo `test/cam-mensageiro-e2e.cjs` reproduz o log: a mesa só alcança o mensageiro B e o celular também alcança o A.
- Com o código da 0.45.5, a imagem não chega (o mesmo defeito do log). Com a 0.45.6, chega em 1920×1080 e fica estável.
- Novo `test/mensageiro-imagem.test.cjs` confere a escolha e a troca de mensageiro.
- Todos os outros testes (228 unitários e 5 e2e de câmera) passam.

**Limite honesto:** testado com mensageiros simulados, não com os públicos reais nem com o 5G da operadora.

## 0.45.5 — 5G estável e imagem em 1080p / 4K por qualquer rede

Pedido do operador (com vídeo da tela): "em 5G o sinal está instável, a imagem chega mas não sustenta" e "prepare para que a imagem chegue em 1920x1080 e 4K, em Wi-Fi ou 5G".

**Por que caía (visto no vídeo: imagem ↔ DESLIGADA a cada poucos segundos):**
1. A cada 0,5 s a mesa conferia só a ligação direta. No 5G ela está fechada e a imagem vem pelo ponto de encontro, então a mesa marcava a câmera DESLIGADA e o quadro seguinte a ligava de novo. Agora, com a câmera no ponto de encontro, quem diz se ela está viva são os quadros que chegam por lá (4 s sem quadro = sem sinal).
2. Quando a ligação direta abria por um instante, a mesa trocava a imagem boa por uma ainda preta. Agora ela só troca quando a ligação direta está conectada de verdade. Um tropeço da ligação direta (troca de antena) tem 6 s de tolerância antes de marcar sem sinal.
3. O celular largava o ponto de encontro assim que a ligação direta abria, e ela caía logo depois. Agora ele só volta para a direta depois de 8 s estável. Se a direta cair por mais de 2 s, a imagem segue pelo ponto de encontro sem apagar na mesa.
4. O celular desistia da mesa depois de 9 s sem resposta, e a rede móvel engasga mais que isso. O limite agora é 20 s.

**1080p e 4K também no 5G.** O caminho do ponto de encontro estava limitado a 1280 px e 2,5 Mbps. Agora ele segue a resolução escolhida no convite ou no app, como o Wi-Fi:
- Escada de qualidade: 720p (0,6 a 4 Mbps), 1080p (2 a 8 Mbps) e 4K (6 a 20 Mbps), sempre limitada ao bitrate alvo.
- Começa em 1080p. Se foi pedido 4K, sobe sozinho depois de 20 s de rede folgada.
- Se a rede aperta, primeiro baixa a taxa e, abaixo do mínimo nítido, desce um degrau (4K → 1080p → 720p) sem cortar a imagem. Quando a rede folga, sobe de novo.
- A fila é medida em segundos de vídeo, então vale igual para 720p e para 4K.
- Mantém a orientação: em pé sai 1080×1920. Se o celular girar, o codificador se refaz.
- H.264 com o nível certo para cada resolução (4.0 para 1080p, 5.1 para 4K), com VP8 como reserva.
- O celular mostra, por exemplo, "1.30 Mbps · 4K · PONTO DE ENCONTRO".

No Wi-Fi (ligação direta) nada mudou: 1080p e 4K já saíam pelo WebRTC com o bitrate do convite (5 e 16 Mbps).

**Testes:**
- `test/cam-5g-e2e.cjs` agora confere que, durante 8 s, a câmera não pisca DESLIGADA nem perde o quadro, e que o convite 1080p chega em 1920×1080.
- Com `CAM_5G_4K=1`, o mesmo teste confere que o convite 4K sobe sozinho até 3840×2160 (avc1.640033). Passou 3 de 3.

**Limites honestos:**
- Testado com celular e mesa simulados (Chromium, ligação direta bloqueada), não num 5G de operadora real.
- 4K pelo ponto de encontro precisa de 6 a 20 Mbps de subida constante. Em 5G fraco a escada desce para 1080p ou 720p, e isso é o esperado.

## 0.45.4 — câmera no 5G chega na mesa igual ao Wi-Fi

### Por que o Wi-Fi chegava e o 5G não
O link do GitHub só faz o **encontro**: a mesa e o celular trocam o convite por ele. Até agora a **imagem** não passava por esse caminho; ela ia direto do celular para o computador da mesa (WebRTC).
- **No Wi-Fi da mesa**, os dois estão na mesma rede e se acham na hora.
- **No 5G**, a operadora põe o celular atrás de um endereço compartilhado com milhares de aparelhos (CGNAT), e o roteador da mesa não deixa ninguém de fora entrar. A ligação direta não abre.

Por isso o convite chegava e a imagem não. Antes, a única saída era abrir porta no roteador ou ter um servidor próprio.

### Agora: a imagem segue pelo mesmo caminho do convite
- Quando a ligação direta não abre em 10 s (ou falha), o app da câmera passa a mandar a **imagem e o som pelo mesmo ponto de encontro do link do GitHub**, sem o operador fazer nada:
  - imagem em H.264 (VP8 de reserva), até 1280 px, 30 quadros/s;
  - som em Opus, ou PCM em navegador sem codificador de áudio;
  - tudo cifrado com a chave do convite.
- O envio usa **um** servidor do ponto de encontro de cada vez, para não multiplicar o consumo do plano de dados.
- A qualidade se ajusta sozinha à rede: quando a saída acumula, descarta quadros e baixa a taxa; quando folga, sobe de novo (de 0,3 a 2,5 Mbps).
- Na mesa, essa câmera é uma câmera como as outras: monitores, AR, mosaico, Mixer (som em ON), gravação, recados.
  - O canal mostra "pelo ponto de encontro".
  - O celular mostra a taxa com "PONTO DE ENCONTRO".
  - O log registra a troca.
- Se a ligação direta abrir depois, a câmera volta para ela sozinha.

### Limites, sem rodeio
- **Atraso maior que no Wi-Fi**: algo como 0,3 a 1 s, porque passa por um servidor na internet. A ligação direta continua sendo usada sempre que abre.
- **Os servidores públicos do ponto de encontro** (HiveMQ, EMQX e Mosquitto) não foram feitos para vídeo. Podem limitar a taxa em horário de pico; o app então baixa a qualidade para não travar.
  - Para uso diário com 5G, o servidor da Rede Andrômeda da empresa (kit `cloud/`) é o caminho garantido.
  - Ele já aceita o canal de imagem.
- **Voz do intercom** (FALAR / SEGURE P/ FALAR) continua precisando da ligação direta. Os **recados escritos** funcionam pelo ponto de encontro.

### Testado
- Novo ensaio ponta a ponta (`test/cam-5g-e2e.cjs`), com a ligação direta do celular **bloqueada de propósito**, como o CGNAT faz:
  - a imagem chegou na mesa em 1280×720 a 30 quadros/s, com conteúdo (não preta);
  - o som chegou no Mixer em ON;
  - a câmera foi ao AR e o recado do DTV chegou no celular.
- Os ensaios do link do GitHub, da câmera ao vivo e do contato continuam passando. Testes automáticos: todos passando.
- **Não testado** com um celular 5G real nem nos servidores públicos reais (este ambiente não alcança esses servidores). O ensaio usou o ponto de encontro da Rede Andrômeda local.

## 0.45.3 — Andrômeda Cam em pé já sai vertical; contato direto do DTV com o operador da câmera

### Celular em pé = imagem vertical desde o primeiro quadro
- O app reconhece sozinho como o celular está ao **abrir** a câmera, não só quando o operador gira o aparelho. Ele usa a orientação da tela e, como reserva, a proporção da janela.
- Alguns navegadores entregam a primeira captura **deitada** mesmo com o celular em pé. Agora o app confere o tamanho real do quadro e endireita a imagem para 9:16 na hora: primeiro sem fechar a câmera, e reabrindo se o aparelho não girar.
- Se uma câmera não consegue entregar a imagem em pé naquele aparelho, o app avisa, em vez de dizer que está vertical.
- Na mesa, a câmera vertical aparece **inteira** no enquadramento automático, sem cortar, e com o selo VERTICAL.

### Canal de contato: DTV ↔ operador da Andrômeda Cam
Em cada Andrômeda Cam no multiview da **Operação** há dois botões, sem precisar abrir Funções:
- **FALAR** (segurar): o DTV fala só com aquele operador. A voz vai pelo intercom, separado do áudio do programa. No primeiro toque a mesa pede o microfone. No celular aparece "DTV FALANDO".
- **MSG**: recado escrito com um toque, para aquela câmera ou para todas:
  - VOCÊ ESTÁ NO AR;
  - PREPARA, É A PRÓXIMA;
  - ABRE O PLANO;
  - FECHA O PLANO;
  - SEGURA O PLANO;
  - LIBERADO, PODE MEXER.
  Também dá para escrever um texto livre.

O celular mostra o recado grande, no meio da tela, e vibra. O operador responde com um toque: **OK, PRONTO, AGUARDE ou PROBLEMA**.
- A resposta aparece em cima da câmera no multiview (em vermelho se for PROBLEMA).
- Recados e respostas ficam no histórico do painel e no log.
- Quando o operador segura "SEGURE P/ FALAR" no celular, a câmera dele mostra "OPERADOR FALANDO" na mesa.

O canal funciona por qualquer caminho da câmera: link do GitHub, rede local ou modo Internet.

### Testado
- Novo ensaio ponta a ponta, pelo mesmo caminho do link do GitHub (`test/contato-cam-e2e.cjs`), num celular simulado em pé:
  - a imagem abre em 1080×1920 e chega vertical na mesa;
  - um recado vai da mesa ao celular e a resposta PRONTO/OK volta à câmera na mesa;
  - segurar FALAR abre a voz do DTV só para a CAM 1, o celular mostra DTV FALANDO, e soltar fecha o microfone.
- Conferido à parte: com a primeira captura forçada deitada (1920×1080), o app endireita sozinho para 1080×1920.
- Não testado num celular físico. A detecção depende do que o navegador informa (Safari/Chrome atuais informam).

## 0.45.2 — a mesa entende a câmera que vem do GitHub; câmeras CAM 1 a CAM 10

### Câmera aberta pela página do GitHub chegando na mesa
- Ensaio completo novo: a página da câmera é servida exatamente como o GitHub publica (pasta `docs/`, em outro endereço, sem ligação com a mesa). Ela fala com a mesa só pelo ponto de encontro e a imagem chega na mesa. Também conferido:
  - reabrir o mesmo link;
  - **fechar e abrir a mesa** (o convite salvo continua valendo, sem gerar outro);
  - trocar o modo de conexão e voltar.
- A mesa agora volta a escutar **todos os convites salvos** sempre que entra no modo Internet ou Rede local, e não só os criados naquela hora. Um celular com um link antigo, ainda válido, não fica mais falando sozinho.

### Áudio da Andrômeda Cam chegando no programa
- **Causa:** todo canal de câmera começava em **OFF** no Mixer. O som do celular chegava à mesa, mas ficava mudo até alguém trocar o canal para ON/AFV.
- **Agora:** quando o som de uma Andrômeda Cam (ou webcam) chega, o canal vai sozinho para **ON**. Vale para o microfone do próprio aparelho (áudio ambiente) e para o microfone externo (com fio, USB ou Bluetooth), que o app escolhe automaticamente quando conectado. A mesa registra isso nos eventos. Se o operador puser o canal em AFV ou OFF, a escolha dele vale, mesmo quando a câmera reconecta.
- **Corrigido:** câmera que reconectava (reabriu o link, trocou de rede) voltava com imagem, mas o Mixer continuava ouvindo a conexão antiga, já sem som. Agora ele passa para o som novo na hora.
- Se o áudio da mesa ainda não tiver sido ativado, ele se ativa sozinho quando chega uma câmera com som.

### Volume ao lado de cada canal do Mixer
- Cada canal (câmeras, TRILHA e mesa de som USB) tem agora um **fader vertical ao lado do medidor**, como numa mesa de som, com a leitura em % e dB (ex.: "80% · −1.9 dB").
- Duplo clique no fader volta a 80%.

### Funções: GC, logotipo e janela primeiro
- A página **Funções** abre com os ajustes de **GC, Logotipo e Janela** em cima, com atalhos **GC · Logotipo · Janela · Regressiva**.
- As funções tiradas da Operação (Corte e transições, Controle de câmera, Intercom, Posições…) ficam **depois**, num bloco próprio, "Funções da Operação". Elas não se misturam mais com os ajustes de camadas.

### Nomes das câmeras
- Por padrão as câmeras são **CAM 1 … CAM 10**, sem "Palco", "Lateral", "Plateia", "Mesa de Som"… O operador dá nome em Configurações → Câmeras, se quiser.
- Quem já tinha os nomes de fábrica antigos salvos passa a ver CAM n. Nome dado pelo operador fica como está.
- O nome do convite da Andrômeda Cam acompanha o canal escolhido (ou o nome que o operador deu a ele).

## 0.45.1 — correções pedidas pelo operador

### Andrômeda Cam: tocar no link e abrir, de qualquer rede, sem instalar nada
- O convite volta a ser o **link do GitHub** (`witterveloso.github.io/andromedalivecam/#r=…`), como era antes: HTTPS válido, **sem aviso do navegador e sem certificado para instalar**. Isso substitui a página "Primeira vez neste celular" da 0.45.0 (item 5 abaixo), que deixa de aparecer nos convites.
- O celular **não precisa estar na rede da mesa**: mesmo Wi-Fi, outro Wi-Fi, 4G ou 5G.
- Como funciona: a conversa inicial entre o celular e a mesa passa por pontos de encontro públicos (MQTT), **cifrada de ponta a ponta com a chave do convite** (eles só repassam bytes que não conseguem ler). A imagem e o som vão **direto** do celular para a mesa (STUN público só descobre o endereço) ou, quando a operadora não deixa (5G com CGNAT), pela **retransmissão da própria mesa** (UPnP ligado no roteador ou porta 3478 aberta). Nenhum vídeo passa por servidor de terceiros.
- O modo "Rede local" também passa a dar o link do GitHub.
- Servidor da empresa (`ANDROMEDA_RELAY_URLS`) continua tendo prioridade sobre os públicos.
- Corrigido: trocar entre "Rede local" e "Internet" logo depois de abrir a mesa podia deixar um servidor de câmera aberto em segundo plano.

### Webcam na qualidade máxima, com o áudio dela
- **Usar webcam** abre a webcam pedindo 4K e lê a **capacidade real** dela.
- **Webcam 4K:** aparece a escolha **1080p / 4K** ao lado do botão (começa em 1080p, mais leve; a troca é na hora, sem cortar a imagem nem o som, e fica lembrada por canal).
- **Webcam que não chega a 4K:** usa o máximo que ela entrega (ex.: 1080p ou 720p). Antes abria em 640×480.
- **Áudio da webcam:** a mesa usa o microfone do próprio aparelho da webcam, sem os filtros de chamada (eco, ruído, ganho automático), e o som entra no **Mixer de áudio** no canal da câmera. Sem microfone, a imagem entra assim mesmo.
- A linha da fonte mostra o que entrou, por exemplo: "Webcam local · 1920×1080 (1080p) · 30 fps · áudio da webcam no Mixer".

### Personalizar: ajuste nos 4 cantos e caixa arrastável
- Cada painel agora muda de tamanho pelos **4 cantos** (o canto oposto fica parado).
- A caixa **Personalizando** pode ser **arrastada pelo ⠿** para sair de cima de um ajuste; a posição fica lembrada, e um duplo clique no ⠿ devolve ao lugar de sempre. Ela nunca sai da janela.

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
