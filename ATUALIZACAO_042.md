# Andrômeda Live 0.42 — recepção de câmeras de celular removida

A pedido do operador, a mesa **não recebe mais câmeras de celular (Andrômeda Cam)**.

## O que saiu
- **Convites e QR de câmera:** o painel "Convites Andromeda Cam" e a "Conexão das câmeras" (Rede Andrômeda, roteador, IPv6, chave).
- **Recepção de vídeo do celular:** o receptor de vídeo do celular e o **Intercom** com os operadores de câmera.
- **Controle de câmera, TRACKING e Posições de câmera (MARCAÇÕES):** comandavam o zoom e o enquadramento do celular.
- **Botões de comando** TRACKING, MARCAÇÕES e INTERCOM, e os respectivos atalhos.
- **App da câmera:** a página que o celular abria, tanto na mesa quanto no GitHub Pages.
- **No serviço da mesa:** os pedidos de convite de câmera são recusados, a sinalização de câmera fica fechada e os convites de câmera antigos são apagados ao abrir.

## O que continua igual
- **Transmissão multiplataforma e gravação** (16:9 e 9:16).
- **Entradas de câmera Blackmagic/RTMP e USB**, os 10 canais, o mosaico, PREVIEW e PGM, corte e transições.
- **GC, logotipo, arte, regressiva, janela, vinheta, VT, trilha, slides, barras.**
- **PONTO** (direção falando com apresentador e repórter) e **mesa remota** (retorno do PGM e mesa de áudio por link), pela mesma rede da mesa.
- Os layouts prontos foram ajustados: o espaço dos painéis de câmera foi para os painéis vizinhos.

## Ensaios
- **Testes automáticos:** 172 passaram (1 é só do Windows); os 13 de interface também.
- **No navegador real:** layout Estúdio, PONTO de ponta a ponta, conexão rápida, tela travada com a live no ar e 7 plataformas juntas.
- **Mesa aberta no navegador:** sem erros e sem nenhum painel ou botão da câmera de celular.
