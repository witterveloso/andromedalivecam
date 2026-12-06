# Andrômeda Live 0.47 — celular em pé chega em pé, e a câmera abre e conecta por qualquer rede

Pedido do dono do produto: "o Andrômeda Cam não chega perfeito na mesa, ele em 9:16 está desconfigurado. Celular na vertical,
imagem na vertical. Ajuste de uma vez por todas a conexão 5G… quero que o celular conecte com a mesa independente do tipo de
conexão." A mudança na conexão travada está registrada em `conexao-travada.json`.

## 1. Celular em pé → imagem em pé, sem distorção

**Causa (iPhone):** com processamento digital ligado (estabilização, zoom digital, cor ou exposição manual), a imagem passa pela
placa de vídeo do celular. O iPhone entrega o quadro da câmera para a placa **deitado**, como o sensor grava, enquanto o tamanho da
tela é em pé. Resultado: imagem espremida na mesa. O mesmo acontecia no caminho do 5G (imagem pelo ponto de encontro), onde o
quadro ia direto do vídeo para o codificador.

**Correção:** nos dois lugares, o quadro é desenhado antes numa tela 2D, que aplica a orientação de verdade. Só depois vai para a
placa de vídeo ou para o codificador.

**Teste novo** (`test/cam-retrato-e2e.cjs`): celular com tela de iPhone em pé e câmera 1080×1920 mostrando um **quadrado vermelho**.
Na mesa, o quadrado tem de continuar quadrado (sem esticar nem achatar) e inteiro, na imagem da câmera e no PGM.

| Caminho | Resultado |
|---|---|
| Wi-Fi (ligação direta) | 1080×1920 em pé, quadrado 200×200 → PGM 224×224 |
| 5G (ponto de encontro) | 1080×1920 em pé, quadrado 200×200 → PGM 224×224 |
| Wi-Fi com zoom digital | 1080×1920 em pé, quadrado 240×240 → PGM 270×270 |
| 5G com zoom digital | 1080×1920 em pé, quadrado 240×240 → PGM 270×270 |
| 5G com produção vertical 9:16 | PGM 540×960 em pé, quadrado 400×400 |

## 2. A página da câmera abre mesmo quando o GitHub não responde

No 5G apareceu "Não é possível acessar esse site" (`ERR_CONNECTION_FAILED`) no endereço do GitHub: a página nem chegava ao celular.

**Correção:** depois da primeira abertura, a Andrômeda Cam fica guardada no celular.
- Ela sempre busca a versão nova na internet.
- Se o GitHub não responder em 6 s, abre a cópia guardada, completa: botão, ponto de encontro e ajustes.
- A conexão com a mesa não depende do GitHub: só a página vem de lá.

**Teste novo** (`test/cam-offline-e2e.cjs`): com o "GitHub" fora do alcance, o link do convite abre a câmera completa.

## 3. Ligação direta pelo IPv6

A mesa (Electron) agora anuncia o **endereço real** dela nas ligações com as câmeras, não um nome `.local`, que um celular no 5G não
consegue resolver. A internet da sua mesa tem IPv6 público e o 5G no Brasil quase sempre também tem. Com os dois endereços reais,
celular e mesa abrem a ligação direta mesmo atrás do CGNAT da operadora, sem servidor.

## 4. Testes no CI

Os testes de câmera com navegador não rodavam no GitHub. Agora rodam a cada versão, no Linux:
- Wi-Fi em alta definição;
- 5G pelo ponto de encontro;
- página guardada;
- celular em pé, nos 5 cenários da tabela.

## O que garante a conexão "em qualquer rede" — e o limite honesto

A câmera tenta, nesta ordem:
1. **Ligação direta** (Wi-Fi da mesa, IPv6 ou porta aberta no roteador): melhor imagem, menor atraso.
2. **Retransmissão da própria mesa** (TURN da mesa), quando o roteador deixa entrar.
3. **Ponto de encontro**: imagem e som cifrados pelos mensageiros públicos. Funciona de qualquer rede, mas eles são gratuitos e de
   terceiros, com limite de banda e sem garantia.

Com a 0.46.1 e a 0.47, a câmera **não cai mais** quando a rede aperta: ela baixa a resolução e mantém a imagem andando.

**Limite:** quando a mesa e o celular estão os dois atrás de CGNAT **e** a rede não tem IPv6, não existe caminho direto entre
eles. Isso é física das redes, não do programa. Todo sistema profissional (LiveU, vMix Call, StreamYard) resolve com um servidor
de retransmissão na nuvem. O Andrômeda já tem esse servidor pronto (`cloud/`: ponto de encontro + retransmissão + distribuidor).
Num VPS simples, ele substitui os mensageiros públicos e garante a conexão em qualquer rede, com a qualidade da sua operadora.

## Não verificado

- Num iPhone de verdade: a correção da orientação foi feita para o comportamento conhecido do iPhone, mas o Chromium dos testes não
  reproduz esse defeito.
- Numa rede 5G real.
