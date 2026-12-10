# Andrômeda Live 0.51.1: a mesa entrega 1080p ou 4K, nunca menos

Pedido do dono do produto: "ele tá dando 720, mas a mesa tem que entregar 1080 e 4K. O padrão é 1080."

**O problema.** O botão "Verificar e ajustar automaticamente" (Transmissão → Avançado → Este computador) tinha uma escada
de opções que descia para 720p quando o processador, codificando sozinho (x264), passava de 30% de uso. A placa de vídeo
só entrava quando nem o 720p cabia. Num notebook como o do dono (Intel Core i5-8265U), o resultado era "720p ·
equilibrado" e o codificador travado em "Processador (x264)". Isso contrariava a regra da própria mesa: nunca abaixo de
1080p30.

**O que mudou.**
- O teste mede o computador **na resolução da transmissão**: 1920×1080 (padrão) ou 3840×2160 (4K). Nada abaixo de 1080p
  é medido nem escolhido. A resolução escolhida fica como está.
- **A placa de vídeo vem primeiro.** Se houver codificador de placa (Intel Quick Sync, NVIDIA NVENC, AMD AMF), ele é
  medido no tamanho da transmissão. Se codificar a 1,25× o tempo real ou mais, é a escolha: o processador fica livre para
  a mesa. Ex.: "Ajustado: 1080p · placa de vídeo (Intel Quick Sync)".
- Sem placa que dê conta, o x264 desce só a **velocidade** (equilibrado → rápido → máximo desempenho), nunca a resolução.
- Se nem a velocidade mais rápida cabe na folga, o cartão mostra **"No limite"** e diz o que fazer (motor de envio
  Automático/Andrômeda, driver de vídeo, fechar programas, cabo de força). A transmissão continua em 1080p ou 4K.
- O teste não trava mais o codificador em "Processador (x264)": usa a placa medida ou volta para "Automático".
- Memória livre abaixo de 1 GB agora gera aviso (no cartão e ao iniciar a live). Antes o aviso só vinha abaixo de 600 MB.
- **Aviso de upload corrigido.** Com bitrate 18 e Facebook na lista, o texto pedia 47 Mbps de upload, mas a saída 16:9 é
  ajustada ao limite da plataforma mais restrita (6 Mbps no Facebook). Agora o texto usa o bitrate que de fato sai
  (no mesmo exemplo: 16 Mbps para YouTube + Facebook saindo do computador).

**Testes.** O teste do perfil agora cobre: o notebook do dono (x264 1080p 1,5×/2,7×) fica em 1080p; com Quick Sync,
escolhe a placa; placa lenta demais fica no processador e diz por quê; a 2ª placa serve quando a 1ª falha; 4K é medido e
mantido em 3840×2160; configuração antiga com 720p vira 1080p; saída vertical divide a folga (desce a velocidade, não a
resolução). Conferido também na mesa de verdade: 1080p → "1080p · equilibrado"; 4K → "No limite: 4K · máximo
desempenho", resolução mantida em 4K.

**Depois de instalar:** abra Transmissão → Avançado → Este computador e clique de novo em "Verificar e ajustar
automaticamente". Assim a mesa troca o codificador que a versão anterior deixou em "Processador (x264)".

---

# Andrômeda Live 0.51: Fluxo Adaptativo (imagem em alta definição sem travar quando a internet de envio cai)

Pedido do dono do produto: a transmissão ainda tinha falhas. Era preciso auditar o caminho da imagem da mesa até as
plataformas, achar os pontos de falha e criar o que faltava para a live sair em alta definição sem travar.

## O que a auditoria encontrou

O caminho é: a mesa codifica a imagem (Motor Andrômeda, H.264) → o serviço local recebe e entrega → as plataformas, direto
ou pelo Distribuidor Andrômeda no servidor.

1. **O bitrate era fixo.** Se a internet de envio levava menos do que o bitrate escolhido (ex.: 4,5 Mbit/s de envio para
   uma live de 6 Mbit/s), a diferença virava fila. O atraso só crescia e nunca voltava: foi medido na plataforma
   **6,7 s de atraso aos 30 s de live e 9,4 s aos 40 s**. Na plataforma isso aparece como imagem carregando, travada ou
   caindo.
2. **O computador escondia a fila.** O sistema operacional guarda alguns segundos de vídeo no envio da conexão (a
   memória de envio do TCP cresce sozinha). O serviço achava que estava tudo em dia, com atraso zero, durante 14 s, enquanto a
   plataforma já estava 3 s atrás. Sem medir isso, nenhuma correção automática funcionaria.
3. **No envio pela nuvem**, a mesa só sabia quanto tinha mandado, não quanto o servidor tinha de fato recebido. A fila na
   internet entre a mesa e o servidor ficava invisível.

## O que foi criado: Andrômeda Fluxo Adaptativo

- **Mede o atraso de verdade, a cada meio segundo, em cada saída**: quanto da imagem ainda não chegou ao outro lado.
  - Para cada plataforma: pelo tempo da imagem que já saiu, comparado com o tempo da imagem mais nova.
  - Na nuvem: o servidor confirma a cada 250 ms quantos bytes recebeu, e a mesa converte isso em segundos de imagem.
- **Memória de envio curta nas saídas para as plataformas** (256 KB; 512 KB no Windows; 4 vezes isso em 4K). O
  computador não esconde mais segundos de vídeo, e o atraso medido é o atraso real.
- **Bitrate ajustado ao vivo, sem reabrir nada.** Quando a internet não leva a imagem:
  - o serviço pede à mesa um bitrate menor;
  - a mesa muda o codificador na hora: mesmo codificador, mesma resolução, 30 q/s, sem cortar a conexão com as
    plataformas.
- **Como decide:**
  - **Desce** quando o atraso passa de 1 s e continua subindo, ou passa de 2,5 s.
    - Desce também quando a conexão leva menos de 85% da imagem, antes mesmo de chegar a 1 s.
    - Desce para caber na internet medida (85% do que ela leva), nunca mais que pela metade de uma vez.
  - **Não desce à toa:**
    - um soluço que já está escoando não conta;
    - a fila guardada no começo da live não conta;
    - também não desce enquanto a internet já leva mais do que a imagem produz, porque a fila está esvaziando sozinha;
    - nem logo depois de uma descida, se a internet já leva o bitrate novo: a descida anterior ainda está chegando.
  - **Sobe de novo sozinho**, depois de 8 s de internet folgada:
    - 25% de cada vez enquanto está bem abaixo de onde travou, depois 15%, a cada 6 s;
    - não tenta de novo, por 60 s, o bitrate que acabou de falhar;
    - um degrau novo fica 15 s em teste: se a internet não o leva, volta logo ao anterior, com pouca fila.
  - **Direto para as plataformas**, sem o Distribuidor: a fila que passa do que a internet leva fica alguns segundos
    escondida no roteador e no sistema. Por isso a subida é rápida só até o que a internet levava no último aperto.
    Acima disso, sobe 8% de cada vez, com 20 s entre um degrau e outro.
  - **Pelo Distribuidor Andrômeda** (servidor atualizado): o servidor confirma o que recebeu, a medida é exata, e a subida
    vai no ritmo normal até o bitrate escolhido.
  - **Piso por resolução**: 2,5 Mbit/s em 1080p, 1,5 em 720p, 1 em 540p, 10 em 4K. Abaixo disso a imagem perderia a alta
    definição. Se a internet não leva nem o piso, a mesa avisa o operador.
- **Avisos na mesa:**
  - um aviso quando desce ("Fluxo Adaptativo: a internet de envio não estava levando a imagem 16:9 a tempo...");
  - outro quando volta ao bitrate escolhido.
  - Cada troca fica no registro da mesa e no Diagnóstico: `fluxo-desceu`, `fluxo-subiu`, `fluxo-no-piso`.
- **Proteção**: depois de trocar o bitrate, a mesa confere que a configuração H.264 não mudou. Se um computador mudar, o
  Fluxo Adaptativo se desliga nessa live, e a imagem segue no bitrate em que estava.

## Resultados medidos (imagem 1080p, internet de envio limitada, atraso medido na plataforma)

| Situação | Sem Fluxo Adaptativo | Com Fluxo Adaptativo |
|---|---|---|
| Envio de 4,5 Mbit/s, live de 6 Mbit/s, 40 s | atraso subindo sem parar: 9,4 s no fim | máximo 4,1 s nos primeiros segundos, **0,04 s no fim** |
| O mesmo, 100 s | (cresce sem parar) | máximo 4,1 s no começo; no fim 1,4 s, num degrau em teste acima da internet |
| Pela nuvem, internet 10 → 3,8 → 10 Mbit/s | 6,6 s de atraso | máximo 2,8 s, **0,03 s no fim**, voltou a 5,7 Mbit/s sozinho |
| Mesa de verdade (Motor Andrômeda no navegador), envio de 4 Mbit/s, 50 s | 14 s de atraso (teste anterior) | máximo 4,0 s, **0,03 s no fim**, 1080p inteiro, 0 erro de imagem |

Em todos os casos foi uma conexão só com a plataforma, sem reconexão, e o maior buraco na imagem ficou abaixo de 200 ms.

## Testes novos (rodam no CI)

- `test/abr.test.cjs`: 19 casos da decisão (desce, não desce à toa, sobe, piso, memória, fila esvaziando, degrau em
  teste, subida com e sem confirmação de quem recebe).
- `test/fluxo-adaptativo-e2e.cjs`: entrega de verdade com uma internet limitada ou oscilando, local e pela nuvem. Mede
  o atraso na plataforma.
- `test/fluxo-mesa-e2e.cjs`: a mesa de verdade no navegador. Motor Andrômeda, internet de envio de 4 Mbit/s, e a imagem
  conferida quadro a quadro na plataforma.

## Limites conhecidos

- **Plano B** (computador sem o codificador do navegador, imagem webm) não troca bitrate ao vivo.
- **Direto para as plataformas**, a internet que melhora de verdade demora mais para ser aproveitada (8% a cada 20 s acima
  do último aperto). Com o Distribuidor atualizado, a qualidade volta mais rápido.
- **Imagem 9:16 derivada** muda o bitrate reiniciando o codificador dela, com uma emenda sem buraco. Por isso ela é mais
  lenta para descer e para subir.
- **Codificador do navegador**: alguns computadores não descem até o bitrate pedido em imagens muito detalhadas. No teste,
  o codificador por software parou em cerca de 4,2 Mbit/s numa imagem cheia de detalhes. O Fluxo Adaptativo continua
  pedindo menos. Se não couber, a mesa avisa que a internet não leva nem o piso.
- **A conexão da câmera** (Andrômeda Cam até a mesa) **não foi tocada**. Ela continua travada, como pedido.

## Atualizar o servidor (para a medição pela nuvem)

O Distribuidor Andrômeda agora confirma os bytes recebidos. No console do servidor (Hostinger), digite:

```
cd /root/andromedalivecam && git pull && bash cloud/atualizar.sh
```

Um servidor ainda não atualizado continua funcionando. Nesse caso, a mesa mede a nuvem pelo que mandou, como antes.

## Também nesta versão (0.49.1 e 0.50)

Esta é a primeira versão publicada desde a 0.49.0, então traz também:

- **Andrômeda Cam com visor broadcast em tela cheia (0.50):**
  - a imagem fica livre no centro;
  - barra de status em cima (tally, nome, LENTE, FORMATO, ZOOM, WB, EXP, ESTAB, FOCO e tempo);
  - comandos na lateral, no lugar do polegar;
  - celular em pé com a faixa central livre;
  - as instruções da tela inicial podem ser dispensadas.
  - Detalhes em `ATUALIZACAO_050.md`.
- **Mesa (0.50):**
  - GC, LOGO, ARTE, JANELA e REGRESSIVA abrem o AJUSTE com dois cliques nos comandos;
  - o cabeçalho do AJUSTE está centralizado;
  - o cartão de boas-vindas tem **Não mostrar mais este aviso**.
- **Tutorial da AJUDA (0.50):**
  - **Esc** volta para a página inicial da mesa;
  - a transmissão manda abrir primeiro as páginas do YouTube e do Facebook e só depois conectar no Andrômeda;
  - **Fn+F1** no notebook.
- **Rede móvel (0.49.1):** com o servidor da empresa configurado, a caixa não mostra mais o passo a passo do roteador.
  Detalhes em `ATUALIZACAO_049.md`.

Depois de publicar, atualize o servidor (comando acima) para que o link da câmera sirva o visor novo e o Distribuidor confirme os
bytes recebidos.
