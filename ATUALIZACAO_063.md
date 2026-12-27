# Andrômeda Live 0.63

## 1. Andrômeda Cam em tempo real
Autorizado pelo dono nesta conversa: "AUTORIZO A MEXER NO SISTEMA DE VÍDEO PARA QUE O VÍDEO DO ANDROMEDA CAM CHEGUE FLUIDO E EM
TEMPO REAL, SEM DELAY E NEM LAG". A autorização está registrada em `conexao-travada.json`.

- **Medido, não estimado.** Um teste novo (`test/cam-tempo-real-e2e.cjs`) põe um relógio na imagem da câmera e lê esse relógio
  na mesa. A diferença é o atraso real, do quadro capturado ao quadro na mesa.
- **Antes:** 156 ms, sendo 129 ms de um buffer fixo de 150 ms que a mesa segurava de propósito.
- **Agora:** 42 ms. A mesa não segura mais o buffer fixo: o WebRTC usa o mínimo e só aumenta o buffer se a rede oscilar.
- **No celular:** a câmera passa para a imagem fluida quando a rede começa a fazer fila (ida e volta acima de 0,4 s).
  Antes, só reagia acima de 1 s, quando a imagem já chegava atrasada.
- O teste entra no CI e reprova se o atraso mediano passar de 120 ms.

## 2. Link curto da Andrômeda Cam
- **Antes (137 caracteres):** `https://cam.andromedalive.com.br/#r=abab…abab&p=wss%3A%2F%2Fcam.andromedalive.com.br%2Fmqtt`
- **Agora (66 caracteres):** `https://cam.andromedalive.com.br/#q6urq6urq6urq6urq6urq6urq6urq6ur`
- **O que mudou:**
  - O `&p=…` saiu: a página do servidor da empresa já sabe que o ponto de encontro é ela mesma.
  - A chave vai em base64url em vez de hexadecimal. É a mesma chave, inteira, e a cifra de ponta a ponta continua igual.
- **Sem cadastro no servidor:** o servidor não guarda nenhuma chave e nenhum código. Por isso o link não fica mais curto que
  isso sem enfraquecer a cifra.
- **Links antigos continuam valendo.** O formato completo continua sendo usado quando a página é a do GitHub.
- Nenhum trecho travado da conexão foi alterado para isso.

## 3. Tela do celular (Andrômeda Cam)
- **iPhone aberto pela Tela de Início:** a faixa preta embaixo saiu, em pé e deitado. O iOS informava uma altura menor que a
  tela; agora o app usa a altura real da tela do aparelho e a página não rola.
- **Deitado:** o botão "Frontal" cabe no trilho, sem passar da borda.

## 4. Mesa
- **Câmera em pé no PGM deitado:** bordas pretas nas laterais, no lugar do fundo desfocado. Imagens 4:3 continuam com o fundo
  da própria imagem.
- **ÁUDIO HABILITADO:** o ponto de luz não encosta mais no texto, em nenhum estilo de botão.

## Para atualizar
- **Mesa:** instalar a 0.63.
- **Servidor** (a página da câmera vem dele), fora de uma live:
  `sudo bash /root/andromedalivecam/cloud/atualizar.sh`
