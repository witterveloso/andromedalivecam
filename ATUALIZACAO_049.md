# Andrômeda Live 0.49.1: caixa "Rede móvel" mais limpa

Pedido do dono do produto: esconder as instruções do roteador quando elas não servem para nada.

- Com o **servidor da empresa** configurado (cam.andromedalive.com.br), o 4G/5G chega pelo servidor. Na caixa **Rede móvel (4G/5G)**
  não aparecem mais o passo a passo "Roteador sem UPnP? Faça em 3 passos" (portas, IP público) nem o botão **Testar o roteador de
  novo**. A caixa só diz: "O 4G/5G chega pelo servidor da empresa. Não é preciso configurar o roteador desta mesa."
- Se o operador já tinha salvo um endereço público à mão, o campo continua visível, para que ele possa removê-lo.
- **Sem** o servidor da empresa, nada muda: o passo a passo aparece quando o roteador não abriu as portas sozinho.
- A conexão das câmeras (trechos travados) não foi alterada. Só mudou o que a tela mostra.

# Andrômeda Live 0.49: AJUDA na barra, com tutorial interativo, sobre o sistema e termos de uso

Pedido do dono do produto: um item **AJUDA** na barra de cima da mesa. Ele traz um tutorial interativo que ensina a usar a mesa e
mostra informações sobre o sistema, os termos de uso e a versão.

## AJUDA (nova aba, ao lado de PERSONALIZAR)

Enquanto o operador não abre a aba pela primeira vez, um ponto azul aparece nela.

### Aprender: tutorial interativo

São 8 lições curtas, de 2 a 4 minutos cada:
1. Conheça a mesa
2. Seu primeiro corte
3. Ligar um celular como câmera
4. Transmitir para as plataformas
5. Áudio sem susto
6. GC, logotipo e arte
7. Falar com a equipe
8. Quando algo dá errado

Como o tour funciona:
- Cada lição é um **tour guiado sobre a mesa de verdade**. O tour abre a página certa e destaca a peça explicada (o resto da tela
  escurece). Um cartão mostra o passo atual, uma barra de progresso e os botões **Voltar** e **Próximo**. **Esc** sai do tour.
- **Lições práticas:** o tour pede uma ação, como "clique numa câmera" ou "aperte ESPAÇO para cortar", e avança sozinho quando a
  mesa muda. Os botões do cartão não ficam com o foco, então ESPAÇO e ENTER continuam sendo CUT e AUTO.
- **Segurança:** o tutorial **nunca coloca nada no ar sozinho**. Com a mesa no ar, os passos práticos só explicam.
- **Teclas:** as teclas citadas nas lições são as configuradas na mesa. Se o operador trocou um atalho, o tutorial mostra o novo.
- **Progresso:** cada lição concluída fica marcada (✓) neste computador. O anel de progresso sugere a próxima lição.

### Atalhos do teclado

A lista é lida da própria mesa, com os atalhos personalizados, e fica agrupada em: Corte e câmeras, Emergência, Gráficos,
VT/vinheta/trilha, Equipe e Outros. Há busca por nome ou tecla e um botão para trocar os atalhos.

### Perguntas frequentes

Respostas rápidas para os problemas mais comuns em dia de live:
- câmera que não aparece;
- câmera sem som (chega em OFF de propósito);
- live travando em várias plataformas;
- computador lento (placa de vídeo);
- tela cheia no iPhone;
- formato vertical;
- tecla que mandou algo ao ar;
- como enviar o diagnóstico ao suporte.

### Sobre o sistema

- Dados do sistema: versão, licença (plano, cliente e vencimento), aplicativo (Electron), motor de vídeo (Chromium), FFmpeg e
  codificadores, servidor da empresa (configurado ou não) e sistema operacional.
- Botões: **Novidades desta versão**, **Procurar atualização**, **Copiar dados para o suporte** e **Termos de uso**.
- Lista dos componentes de terceiros e das licenças de cada um.

### Termos de uso

Os termos são numerados em 12 seções, com índice: aceitação, licença, assinatura e cancelamento (inclui os 7 dias de desistência do CDC),
responsabilidades, conteúdo transmitido, plataformas de terceiros, serviços em nuvem (o servidor não grava conteúdo; registra só
dados técnicos de uso), privacidade (LGPD), atualizações, garantia, suspensão, e lei e foro.

O texto fica em `public/ajuda-termos.js`, separado do código, para a revisão jurídica. Ao mudar o texto, suba a versão e a data de
vigência no próprio arquivo.

## Testes

`test/ajuda-e2e.cjs` (no CI) abre a mesa no navegador e confere:
- a aba no lugar certo;
- que todos os passos das 8 lições encontram a peça que explicam;
- que a lição de corte espera o operador (clique numa câmera e depois ESPAÇO, a tecla da própria mesa) sem acionar nada sozinha;
- o aviso de mesa no ar e o Esc;
- o progresso salvo;
- os atalhos com busca, a versão em "Sobre", os termos e as perguntas.
