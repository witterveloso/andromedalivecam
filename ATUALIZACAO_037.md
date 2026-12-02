# Andrômeda Live 0.37 — visual profissional: mesa inteira numa tela, Central de transmissão e estado da live sempre à vista

## 0.37.7 — auditoria geral: a live só sai do ar quando o operador manda

Revisão de todos os processos: serviço local, envio às plataformas, gravação, câmeras (Wi-Fi/4G/5G), PONTO, mesa remota, programa Windows, licença e dependências.

**O que foi verificado e está em ordem**
- **Serviço local:** só atende o próprio computador (127.0.0.1), confere a origem de cada pedido e exige o token da sessão em tudo que muda algo. Proteção contra sites maliciosos abertos no mesmo computador.
- **Câmeras pela internet:** convites com chave de 192 bits, que expiram após 7 dias sem uso. Limite de mensagens por câmera, conteúdo filtrado, e a mesa só entra com o token da sessão.
- **Gravação:** grava em MKV durante a live (resiste a queda de energia ou travamento) e converte para MP4 no fim. Falha do disco retoma sozinha numa parte nova, juntada no fim.
- **Programa Windows:** janela isolada (contextIsolation + sandbox), sem console de desenvolvedor no instalado, e câmera/microfone só para a própria mesa.
- **Licença:** assinatura Ed25519 presa ao código do computador. Observação: a chave pública ainda não está no instalador, então o licenciamento segue desligado (fase de testes). Antes de vender, incluir `license-public.pem`.
- **Ensaios ponta a ponta (navegador real):** todos passaram, inclusive tela travada, 7 plataformas juntas, saídas leves, câmera ao vivo, conexão rápida, PONTO e layout Estúdio. Também passaram os 216 testes automáticos e os de interface.

**Falhas encontradas e corrigidas**
1. **Segurança (alta):** a biblioteca de conexões `ws` 8.22.1 permitia esgotar a memória da mesa pela rede. Atualizada para 8.23.0.
2. **Segurança:** o ponto de encontro da mesa remota (`/mqtt`), exposto à internet pela conexão direta, contava conexões pelo cabeçalho `X-Forwarded-For`. Quem conecta pode inventar esse cabeçalho, burlar o limite de 120 conexões por minuto e encher a memória com endereços falsos. Agora a mesa usa o endereço real; só o servidor da empresa (atrás do proxy) confia no cabeçalho. A tabela de endereços também é limpa.
3. **Segurança (baixa):** a trava de navegação do programa comparava o endereço só pelo começo do texto (`localhost:31801` passava por `localhost:3180`). Agora compara a origem exata.
4. **A live caía se o microfone adicional desconectasse** (cabo, USB, Bluetooth). Agora a live continua com as outras fontes e a mesa pega o microfone de volta sozinha.
5. **A live caía com acúmulo de vídeo no motor reserva** (computador sem codificador no navegador). Agora a mesa para de capturar, esvazia o envio, pede codificador novo e retoma, com o modo leve ligado. As plataformas reconectam por cerca de 1 s e a live segue.
6. **A live caía quando o codificador do serviço atrasava e a fila enchia.** Agora ele é reiniciado com fila limpa, sem limite de vezes.
7. Registros de erro de cada destino com tamanho limitado (evita crescer sem fim em lives muito longas). Aviso de "codificador reiniciado" com texto correto (antes dizia "resolução reduzida").
8. Ensaio do PONTO instável (media a voz do apresentador por pouco tempo e às vezes pegava silêncio). Janela de medição ampliada.

**Pendências conscientes**
- Ferramentas de montagem do instalador (não vão para o computador do cliente) têm avisos: `tar` (alto), `cross-spawn` (crítico), `minimatch` e `terser` (moderados). As versões corrigidas saíram há menos de 2 semanas, e a `cross-spawn` lançou 3 versões em 9 horas. Por segurança contra pacotes adulterados, atualizo depois de 2 semanas de uso público.
- O instalador sai **sem assinatura digital** porque o certificado não está configurado no GitHub (`WIN_CSC_LINK`). Por isso o Windows mostra o aviso do SmartScreen. Para remover, é preciso comprar um certificado de assinatura de código.

**Novos ensaios:** `test/live-resiliente-e2e.cjs` (microfone cai e volta; acúmulo de vídeo retomado), codificador congelado em `test/selfheal.test.cjs` e `test/rede-limite.test.cjs` (limite por endereço). Cada um falha no código antigo e passa no novo.

## 0.37.6 — câmera no 4G/5G, live sem limite de tempo e gravação 16:9 + 9:16 juntas

**Câmera no 4G/5G (roteador sem UPnP)**
- Até aqui, a mesa só ficava alcançável pelo 4G/5G quando o roteador abria as portas sozinho (UPnP). Sem isso, o convite do celular saía sem endereço público e a imagem não chegava.
- **Novo em Câmeras → conexão: "Roteador sem UPnP? Faça em 3 passos".** A mesa mostra o IP dela na rede e as portas a liberar (3443 TCP e 3478 UDP/TCP). O operador libera no roteador e informa o endereço público (IP fixo ou nome DDNS).
- A mesa **testa a porta** e diz se respondeu. O endereço fica salvo, entra nos convites e na retransmissão Andrômeda. O certificado da mesa passa a cobrir o nome DDNS.
- Continua 100% Andrômeda: nenhum serviço de terceiros no caminho. **Limite honesto:** internet com CGNAT (sem IP público) exige pedir IP público ao provedor ou usar o servidor da Rede Andrômeda da empresa.

**Live no ar por tempo indeterminado**
- **A live só termina quando o operador para.** Se a mesa ficar sem mandar imagem (tela travada, computador ocupado), o serviço avisa ("a live continua no ar"), pede imagem nova de 10 em 10 s e registra no log quando ela volta. Antes, 10 s de silêncio encerravam a transmissão.
- Reinícios do codificador sem limite de quantidade, com espera crescente se repetirem. O motor dedicado se reinicia sozinho em vez de encerrar a transmissão.
- **A mesa não trava ao conectar:** enquanto conecta com as plataformas, a mesa compõe a imagem em modo leve. Quando a imagem começa a ir para o ar, volta às 30 composições por segundo.

**Motor multiplataforma reforçado**
- Os destinos entram um a um, a cada 150 ms, em vez de todos de uma vez (menos pico de CPU e de rede na largada).
- **Aviso de envio no limite:** se dois ou mais destinos atrasam juntos, o problema é a internet de subida, e a mesa avisa isso em vez de culpar uma plataforma.
- **Correção de defeito da 0.37.4:** o degrau automático do 9:16 usava um nome que já existia para a fila cheia. Com a fila cheia, isso podia derrubar o processo do 9:16. Corrigido.

**Gravação 16:9 e 9:16 simultâneas**
- O padrão da gravação era **"Só 16:9"**, por isso só um arquivo saía. **Agora o padrão é "16:9 e 9:16 · dois arquivos"**, e quem estava no padrão antigo passa para os dois. Quem escolheu "Só 9:16" continua.
- Ensaio real: YouTube no ar, gravação com dois arquivos: 16:9 1920×1080 e 9:16 720×1280, ambos a 30 q/s, com o mesmo tempo e áudio AAC. Também com YouTube + Instagram juntos.

**Ensaios:** live que fica 13 s sem imagem da mesa e não cai; reinícios sem limite (selfheal); endereço público manual (aceita IP e DDNS, recusa IP local e CGNAT, salva, testa a porta); gravação com dois arquivos.

## 0.37.5 — Andrômeda Cam rodando liso
- **Causa encontrada:** a estabilização digital vinha **ligada por padrão**. Em celulares sem estabilização própria (a maioria dos iPhones no Safari e muitos Androids), toda a imagem passava pelo processador gráfico do celular antes de ir ao codificador: cópia de cada quadro, análise de movimento e redesenho. Isso tirava quadros e deixava o vídeo travando.
- **Agora a imagem vai direto da câmera ao codificador** (caminho mais curto possível). A estabilização continua no menu de ajustes; só vale se o operador escolher.
- **Quem já usava o app com o padrão antigo** passa ao caminho direto sozinho. Só a escolha explícita de estabilização é mantida.
- **Guarda de fluidez:** se o operador ligou a estabilização e o aparelho não segura 25 quadros por segundo por 4 s seguidos, ela é desligada sozinha, com aviso na tela, e a imagem volta ao caminho direto. Zoom, brilho e cor manuais continuam: são leves.
- **Mesa recebendo com buffer curto e estável (150 ms):** absorve as oscilações da rede móvel sem os pequenos engasgos da imagem.
- **O que já protegia a fluidez e continua:** prioridade de quadros sobre nitidez (se a rede apertar, reduz a nitidez e mantém os 30 quadros), codificador H.264 do próprio chip do celular, 30 quadros fixos e dica de conteúdo de movimento.
- **Ensaios:** `test/cam-fluido-e2e.cjs` (por padrão, sem processamento digital) e a verificação de que a mesa recebe com o buffer certo. O ensaio `test/camera-live-e2e.cjs` voltou a passar: ele não abria a gaveta do intercom do layout Estúdio.

## 0.37.4 — várias plataformas em computadores fracos (YouTube + Instagram sem travar)
Relato do operador: com o YouTube no ar, ligar mais um destino como o Instagram derrubava o rendimento e o vídeo do Instagram travava demais.

**Causa:** os destinos 16:9 (YouTube, Facebook, Twitch…) só recebem uma cópia da mesma imagem, o que custa quase nada. Mas o 9:16 (Instagram, TikTok) é uma imagem **nova**: o serviço decodifica o 1080p, recorta e codifica um segundo H.264 de **1080×1920** (mais pixels que o próprio 1080p). Num notebook sem placa de vídeo forte, esse processo disputava o processador com a mesa e com a codificação principal, e o YouTube passava a receber pouco vídeo.

**Tecnologia nova de saídas leves:**
- **9:16 em 720×1280 a 4 Mbps por padrão** (é o que o Instagram e o TikTok recomendam). 1080×1920 e 540×960 continuam como opções em Transmissão → Saída vertical. Antes, o ao vivo sempre forçava 1080×1920.
- **Custo medido do processo do 9:16** (um núcleo = 100%):

  | Configuração | Antes | Agora |
  |---|---|---|
  | Fundo desfocado | 65% | 42% |
  | Recorte | 52% | 33% |
  | Recorte no degrau leve | — | 24% |
  | 540×960 | — | 21% |

- **O 9:16 cede a vez:** roda com prioridade abaixo do normal e com no máximo 2 fios de processamento. Se o computador apertar, quem cede é ele; o 16:9 e a mesa continuam fluidos.
- **Degraus automáticos:** se o 9:16 não acompanha o tempo real (menos de 0,92x por 6 s), o serviço desce sozinho, sem derrubar nada:
  1. codificação mais leve;
  2. um tamanho menor (1080 → 720 → 540).

  A mesa avisa o que foi feito.
- **Computador de até 4 núcleos já começa no degrau leve.**
- **Placa de vídeo quando houver:** o 9:16 usa NVIDIA, Intel Quick Sync, AMD ou o **codificador do Windows (Media Foundation)**, que usa a placa que o Windows tiver. A decodificação também vai para a placa no Windows. Só entra se um teste de codificação passar; se a placa falhar durante a live, o serviço volta para o processador em modo leve.
- **Quantos destinos você liga continua não pesando:** 5 plataformas 16:9 custam o mesmo que 1; o custo extra é só o formato 9:16, uma vez, para todas as plataformas verticais.

**Medições:** `test/saidas-leves-e2e.cjs` (YouTube + Instagram juntos, com a opção de limitar os núcleos do computador). Neste ambiente de teste, que é bem mais rápido que um notebook comum, o código antigo também passava mesmo limitado a 1 núcleo. O ganho real está na medição de custo acima; a confirmação definitiva é uma live no seu notebook.


## 0.37.4 — conexão mais rápida com as plataformas, artes modernas e tamanho da Regressiva
- **Conexão com as plataformas mais rápida** (YouTube, Facebook, Instagram, TikTok, Twitch, Kick, SRT…):
  - **Teste do computador lembrado por 24 h.** Antes de cada live, a mesa gastava ~4 s testando se o computador sustenta 1080p a 30 fps. Agora, se o mesmo tamanho já passou no teste, a mesa pula essa espera. O teste volta a rodar quando muda a resolução, o formato ou a captura.
  - **Pré-voo em paralelo:** a checagem de DNS e conexão com cada plataforma roda junto com a preparação do programa, em vez de antes dela.
  - **Detecção do sinal mais curta** nos processos que enviam a cada plataforma e na gravação: começam a enviar sem esperar 1 s de sinal.
  - **Reconexão mais ágil:** primeira nova tentativa em 0,5 s (antes 1 s) e conexão presa detectada em 12 s (antes 20 s).
  - **Medido** com uma plataforma de teste, do clique em TRANSMITIR até aparecer NO AR: 7,0 s antes, em toda live. Agora **6,3 s** na primeira live e **1,9 s** da segunda em diante.
  - O tempo real na internet depende da própria plataforma; o que a mesa controlava foi encurtado.
- **Artes-modelo modernas e genéricas:**
  - **Quatro estilos:** Aurora (luzes difusas), Vidro (cartão fosco), Minimal (tipografia grande e anel de cor) e Neon (brilho e linhas de luz).
  - **Quatro avisos prontos:** Iniciaremos em breve, Voltamos em breve, Já voltamos (instabilidade) e Obrigado por assistir.
  - Título, linha de apoio e **etiqueta opcional** (ex.: AO VIVO, INTERVALO, sua marca) editáveis. Saiu o campo "nome do programa" com exemplo de jornal.
  - 16:9 e 9:16.
- **Regressiva: tamanho do texto de 40 a 200 %.** Há um controle na janela do comando REGRESSIVA (duplo clique) e outro na página GC e efeitos. Vale na hora, inclusive com a regressiva no AR, e vale na tela cheia e no canto. A mesa lembra o tamanho escolhido.
- **Ensaio novo** (`test/conexao-rapida-e2e.cjs`): mede a 1ª e a 2ª live e confere que a plataforma recebe imagem H.264 e som AAC.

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
