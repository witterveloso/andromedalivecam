# Andrômeda Live 0.62: o processador do computador não prejudica a transmissão

## O que a auditoria de 26/12 (tarde) mostrou
- A mesa, as cenas e o notebook eram os mesmos que transmitiram 1h30 perfeitas de manhã.
- À tarde, a tela da mesa ficou parada de 4 a 12 s a cada 15 s, e o codificador caiu de 30 para 13 quadros/s. As etapas da
  própria mesa levavam de 1 a 5 ms: **outro programa ocupava o computador**.
- Às 16:09 o processo que repassa a imagem acumulou 10 s de atraso. A mesa refez esse processo, e **o reinício derrubou o
  YouTube e o Facebook ao mesmo tempo** (os dois reconectaram). Foi o "Ruim" e o "não está recebendo vídeo suficiente".

## Referência: o que os programas profissionais fazem
- **OBS:** quando o computador não acompanha, ele pula quadros e mantém o tempo real. Também oferece "Prioridade do
  processo: Acima do normal" para um programa pesado não tirar o fôlego da live.
- **Distribuidores de nuvem (Restream, Cloudflare Stream):** quando a fonte reconecta, o servidor continua a mesma
  transmissão na mesma conexão com a plataforma. A plataforma nem percebe.

## Regra desta versão
"O processador do computador não pode prejudicar a transmissão." A transmissão passa a ser a primeira coisa do computador,
nesta ordem de proteção:
1. **Reserva da Transmissão:** a mesa larga tudo o que não vai ao ar antes do codificador sofrer.
2. **Prioridade:** os outros programas cedem o processador para a mesa.
3. **Emenda sem queda:** se mesmo assim um processo precisar ser refeito, as plataformas não caem.
4. **Raio-X:** a auditoria mostra quem ocupou o computador.

## Reserva da Transmissão
- Se o codificador perder quadros por 2 s seguidos (o que a auditoria de 26/12 mostrou: 13 quadros/s e 14 descartados), a
  mesa entra na reserva **na hora**:
  - para de desenhar PREVIEW, miniaturas das câmeras e medidores de áudio;
  - o monitor do PGM na tela atualiza menos vezes;
  - a mesa pode descer até 10 imagens novas por segundo.
- **O AR não muda:** a saída continua 1080p a 30 quadros/s constantes, com as mesmas cenas, gráficos e transições.
- O operador vê o aviso "Reserva da Transmissão" e a auditoria registra o motivo.
- A reserva fica pelo menos 30 s e só desliga quando o computador volta a acompanhar; aí PREVIEW, miniaturas e medidores
  voltam sozinhos.
- **Testado com a mesa de verdade:** live no ar, todos os núcleos do processador ocupados por outros programas durante 15 s.
  A plataforma recebeu 450 quadros em 15 s (30 por segundo), no ritmo do relógio, com no máximo 34 ms entre quadros e
  atraso máximo de 0,1 s. Uma conexão só, imagem sem erro.

## 1. Emenda sem queda
- Se o processo que repassa a imagem precisar ser refeito no meio da live, **as plataformas não reconectam mais**. O
  processo novo recomeça os tempos do zero, e o distribuidor reescreve esses tempos para continuar de onde o antigo parou,
  mais o tempo de relógio que passou. A emenda entra no próximo quadro-chave, na mesma conexão.
- O tempo em que o computador travou vira um salto para frente de alguns segundos. Antes eram vários segundos de tela preta
  e reconexão em todas as plataformas.
- Funciona com qualquer versão do FFmpeg, no Windows e no servidor.
- Testado com FFmpeg de verdade: dois trechos com 1,5 s de "travamento" no meio chegam ao destino numa conexão só, com os
  tempos sempre em frente, e o resultado decodifica sem erro. Sem a correção, o mesmo teste falha.

## 2. Prioridade acima do normal
- A janela da mesa, o processo da placa de vídeo e o processo que repassa a imagem rodam **acima do normal** no Windows.
  Quando um navegador, uma atualização ou uma prévia de live disputar o processador, quem cede é o outro programa.
- É "acima do normal", e não "alta": a "alta" pode tirar o fôlego do som e do próprio Windows (o OBS recomenda o mesmo).
- Os processos pesados de apoio (9:16 feito no computador) continuam abaixo do normal.

## 3. Raio-X do computador
- Durante a live, a cada minuto a auditoria registra o processador inteiro, quanto é da mesa e quanto é de outros
  programas, e se o notebook está na bateria. Exemplo: "Processador 92% (mesa 35%, outros programas 57%) · NA BATERIA".
- **Aviso na hora, na mesa:**
  - outros programas ocupando o processador por 30 s seguidos (no máximo um aviso a cada 5 minutos);
  - notebook na bateria durante a live.
- A próxima auditoria diz sozinha se o problema foi o computador, a internet ou a plataforma.

## Para a próxima live
- Acompanhe o YouTube Studio e o Facebook **pelo celular**, não no notebook da mesa: a prévia de uma live em 1080p disputa o
  mesmo processador e a mesma placa de vídeo.
- Carregador ligado.
- Servidor: se ainda não rodou desde a 0.60, rode `sudo bash /root/andromedalivecam/cloud/atualizar.sh` no terminal da
  VPS, fora de live (IPv4 para o Facebook).
