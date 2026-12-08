# Andrômeda Live 0.48 — visor limpo, câmera pelo servidor da empresa e 6 plataformas ao mesmo tempo

Pedido do dono do produto: tirar o que atrapalha a visualização na mesa e no celular, levar a Andrômeda Cam para o servidor da
empresa e sustentar a transmissão simultânea em 6 plataformas. Nenhum trecho da conexão travada (`scripts/conexao-travada.cjs`)
foi alterado.

## 1. Mesa: preview das câmeras limpo

- A tarja verde de baixo saiu de cima da imagem. O nome da câmera agora é uma etiqueta pequena no canto inferior esquerdo, que não
  recebe cliques.
- Os atalhos **FALAR** e **MSG** saíram de cada câmera do multiview. Em cada câmera fica só o seletor de áudio (ON/OFF/AFV).
- O botão de mosaico (M) aparece só quando o mouse passa por cima da câmera.
- O recado escrito para o operador está agora em **Intercom → RECADO PARA A CÂMERA**. A voz continua em **SEGURE PARA FALAR**, no mesmo
  painel.
- **O áudio das câmeras chega DESLIGADO (OFF).** Quem liga no Mixer é o operador. Se ele escolhe OFF, o canal continua OFF quando a
  câmera reconecta.

## 2. Andrômeda Cam servida pelo servidor da empresa

- Com o `mesa-cloud.env` instalado, os convites passam a abrir `https://cam.andromedalive.com.br/` em vez da página do GitHub.
- A página é a mesma (cópia de `docs/`), com HTTPS e as mesmas regras de segurança. O GitHub continua como reserva para mesas sem
  servidor.
- Atualização do servidor em um comando: `sudo bash /root/andromedalivecam/cloud/atualizar.sh`. Detalhes em `SERVIDOR_ORACLE.md`.

## 3. Andrômeda Cam repaginada

- **Visor limpo:**
  - resolução, taxa e enlace saíram da tela; um toque no relógio (00:00:00) mostra e esconde esses dados;
  - os avisos fixos somem enquanto a câmera está ativa;
  - com o celular em pé, o nome da câmera sai do topo, que fica só com o tally e os botões.
- **Deitado:** a imagem ocupa a tela inteira. O trilho de controles fica por cima, translúcido; antes a imagem encolhia ao lado dele.
  O botão PARAR cabe inteiro também em celulares pequenos.
- **Tela cheia:**
  - no Android, o botão de tela cheia e o app instalado ("Adicionar à tela inicial") abrem sem as barras do navegador;
  - no iPhone, o Safari não deixa uma página ficar em tela cheia. A câmera oferece, uma vez, "Adicionar à Tela de Início"; aberta
    pelo ícone, ela roda sem as abas e sem a barra de favoritos.
- **Orientação:**
  - celular em pé → imagem 9:16 em pé na mesa;
  - celular deitado → 16:9.
  - Conferido de ponta a ponta: em pé chega 1080×1920 na mesa.

## 4. Transmissão em 6 plataformas

**Por que não sustentava:** cada plataforma recebe uma cópia da imagem. Com 6 plataformas a 6 Mbit/s, a mesa precisa enviar cerca de
37 Mbit/s, o que a internet de envio comum não comporta. Teste novo com 20 Mbit/s de envio:

| Caminho | 6 plataformas × 6 Mbit/s |
|---|---|
| Direto do computador | **falha** (as plataformas perdem parte da live) |
| Distribuidor no servidor da empresa | **6 de 6 com a live inteira**, sem buracos nem pulos |

Com o `mesa-cloud.env` instalado, a distribuição já usa o servidor sozinha. A mesa envia **uma cópia por formato** (16:9 e, se houver,
9:16) e o servidor replica para todas as plataformas.

**Placa de vídeo:**
- O Diagnóstico do PC da mesa mostrou o Chromium fazendo tudo no processador: desenho do PGM, câmeras, prévia e codificação. A
  aceleração estava ligada, mas o driver de vídeo estava na lista de bloqueio. A 0.48 passa a usar a placa mesmo assim.
- Se a placa parar duas vezes, a mesa reabre sem aceleração, como antes.
- Cada queda da placa fica registrada no Diagnóstico. Vinte segundos depois de abrir, a mesa confere de novo se a placa está em
  uso; se não estiver, mostra um aviso para atualizar o driver de vídeo.

**Diagnóstico mais limpo:**
- O aviso do roteador/UPnP não se repete mais a cada minuto.
- Com o servidor da empresa configurado, o roteador fechado não é problema: o aviso vira informação.

## 5. Servidor: contador de uso

- Caminhos de reserva que o navegador abre e nunca usa (0 bytes) não contam mais como sessão no relatório (`cloud/uso.py`).
- Cada mesa se identifica pelo `ANDROMEDA_MESA_ID` do `mesa-cloud.env`.
