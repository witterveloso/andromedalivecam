# Andrômeda Live 0.57: VU Meter Studio Pro — Liquid Edition

Novo medidor de áudio para monitoramento profissional. Cápsulas de vidro com o nível subindo como líquido: L e R
separados, escala em dBFS no centro, pico de amostra, RMS, retenção de pico, clip que fica aceso e headroom.
Os canais do Mixer ganham **teclas de mesa de áudio** (ON / AFV / MUTE) e fader de metal com escala em dB.

## Onde fica

- **Painel VU Studio Pro**: no layout padrão fica na barra de baixo, ao lado de VT, Trilha e Mixer. Nos outros
  layouts fica em **Funções**, pronto para arrastar para a mesa.
- **Todos os medidores da mesa** viram cápsulas líquidas: os canais do Mixer, o L/R do PGM no Áudio master, a
  saída da transmissão e o microfone.
- Um clique num medidor apaga o clip e a retenção de pico.

## Modos do painel

- **Vertical**: duas cápsulas grandes com a escala no meio (como na referência).
- **Horizontal**: duas barras deitadas, para a barra de baixo.
- **Compacto**: L e R finos, para pouco espaço.
- **Studio Pro**: cápsulas e forma de onda de L e R, com pico, RMS, retenção, headroom, canal (mono/estéreo) e
  ponto de leitura.

## O que o painel mostra

- **Pico de amostra** (o maior valor das amostras PCM) e **RMS** (energia média), em dBFS.
- **Retenção de pico**: a linha branca fica no ponto mais alto pelo tempo escolhido e depois desce.
- **Clip**: acende em 0 dBFS e fica aceso até o operador apagar (ou se apaga sozinho em 3 s, se preferir).
- **Headroom**: quanto falta até 0 dBFS.
- **SEM SINAL** com silêncio digital; **MONO** quando L e R são iguais.
- Cores fixas na escala: verde até −12, amarelo de −12 a −6 e vermelho de −6 a 0 dBFS (limites ajustáveis).

## Ponto de leitura

- **Master**: a saída do programa (o que vai para o ar).
- **Transmissão**: o que sai para as plataformas.
- **Trilha**: a trilha sonora.
- **PVW**: o canal da fonte que está no preview.
- **Canais**: cada câmera, **pré-fader** (o que chega, mesmo em MUTE) ou **pós-fader** (com o volume do canal).
- Nos canais do Mixer, a escolha pré/pós fica nos ajustes do painel.

## Ajustes (ficam salvos)

Modo de medida (pico, RMS ou os dois), queda da barra (dB/s), tempo de retenção, ataque, limites do amarelo e do
vermelho, clip preso ou automático, bolhas, reflexo, ondulação da superfície, forma de onda e **modo econômico**
(30 quadros por segundo). Botões para apagar picos, apagar clip e voltar ao padrão.

## Teclas de mesa no Mixer

- Cada canal de câmera tem **ON** (verde), **AFV** (âmbar) e **MUTE** (vermelho), teclas iluminadas como numa mesa de
  som. AFV ganha contorno vermelho quando a câmera está no AR.
- A tecla faz exatamente o que a lista OFF / AFV / ON fazia (MUTE = OFF). A escolha do operador continua valendo.
- O canal USB tem ON e MUTE.
- Fader com capa de metal e escala 0, −3, −6, −10, −20 e −∞ dB na posição certa do volume.

## Desempenho e segurança do áudio

- O medidor **só escuta**: não abre microfone novo, não muda volume, não muda roteamento e não acrescenta atraso.
- 60 quadros por segundo; cai para 30 no modo econômico ou com muitos medidores na tela; para quando a janela está
  escondida e quando o medidor está fora da tela.

## Limites

- **PVW**: a mesa não tem um barramento de áudio separado para o preview; o painel mede o canal da fonte que está
  no preview.
- **Pré-fader** não existe para as câmeras que chegam pelo ponto de encontro (o áudio chega em pedaços já no canal);
  nelas o painel mede pós-fader.
- Entradas RTMP/SRT só aparecem quando o áudio delas chega decodificado à mesa.
