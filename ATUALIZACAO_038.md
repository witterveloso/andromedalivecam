# Andrômeda Live 0.38 — câmera de qualquer rede, sem configurar nada

O caminho da imagem do Andrômeda Cam até a mesa ficou simples. **A mesa pode estar no Wi-Fi ou no cabo; o celular pode estar no Wi-Fi, no 4G ou no 5G, na mesma rede ou em outra.** Basta ter internet.

## Para o operador: três toques

1. **Escolha a câmera** (CAM 1, CAM 2…) e toque em **Gerar convite**.
2. **Aponte o celular para o QR code** (ou mande o link pelo WhatsApp).
3. **Toque em Ativar câmera** no celular. A imagem chega na mesa.

Não existe mais escolha de modo, nem roteador, nem porta, nem aviso de certificado no celular. Essas opções continuam em **Opções avançadas de rede**, fechadas, para quem precisar.

## Tecnologia Andrômeda: Rede Andrômeda

- **Servidor Andrômeda (próprio, sem terceiros):** um único programa entrega:
  - a **página do Andrômeda Cam**, com certificado público (o celular não reclama);
  - o **ponto de encontro**, onde celular e mesa se acham pela internet, com conversa cifrada de ponta a ponta;
  - a **retransmissão** de imagem e som, para quando as redes não deixam a ligação direta.
- **Qualidade máxima, sempre pelo caminho mais curto:**
  - se o celular e a mesa conseguem se falar direto (mesmo Wi-Fi, ou internet que deixa), **a imagem vai direto**, sem passar pelo servidor;
  - só quando a rede bloqueia (CGNAT da operadora, roteador fechado) a imagem passa pela retransmissão Andrômeda;
  - a retransmissão não tem teto de bitrate: o perfil escolhido (1080p ou 4K) é mantido.
- **Uma chave por mesa, uma vez só:** em Convites → Conexão das câmeras, cole a **chave da Rede Andrômeda** (uma linha que começa com `AR1.`) e toque em **Ligar**.
  - A chave fica salva no computador e vale em todas as aberturas.
  - Ela pode ser trocada ou removida com o programa aberto.
  - Sem a chave, a mesa continua recebendo câmeras no Wi-Fi dela e pela conexão direta (roteador com UPnP), como antes.
- **Por que a chave não vem dentro do instalador:** o instalador é público no GitHub. Quem o baixasse levaria junto o segredo do servidor e poderia usar a retransmissão da empresa. A chave fica com a empresa e entra só nas mesas dela.

## Para o responsável técnico: o Servidor Andrômeda em um comando

Precisa de um servidor Linux com IP público (qualquer VPS ou nuvem) e de um domínio apontado para ele, por exemplo `cam.suaempresa.com.br`.

```
git clone https://github.com/witterveloso/andromedalivecam.git
cd andromedalivecam/cloud/rede
sudo ./instalar.sh cam.suaempresa.com.br
```

O script:
- instala o Docker, se faltar;
- gera o segredo e sobe o HTTPS com certificado automático;
- sobe o servidor da Rede Andrômeda;
- mostra no fim a **chave da Rede Andrômeda** para colar nas mesas.

Na nuvem (AWS, Azure, Google…), libere no painel: **80 e 443 TCP**, **3478 TCP e UDP**, e **32768–60999 UDP** (mídia da retransmissão).

## Correção importante no Andrômeda Cam

O app da câmera, ao abrir um convite pelo servidor da empresa, **esquecia o endereço do ponto de encontro** e mostrava "Convite antigo". Por isso o caminho pelo servidor nunca funcionava na primeira abertura. Corrigido.

## Ensaios (rede de verdade, simulada no Linux)

| Cenário | Resultado |
|---|---|
| Mesa atrás de roteador **sem UPnP** + celular no **5G com CGNAT** (o caso mais difícil) | vídeo chegou pelo Servidor Andrômeda, sem abrir porta nenhuma |
| Mesa e celular no **mesmo Wi-Fi**, com a chave ligada | vídeo chegou **direto**, sem passar pelo servidor |

Também foram ensaiados:
- **testes automáticos:** chave (aceita a linha colada com espaços e quebras, recusa chave quebrada); servidor entregando só os arquivos do app (bloqueia qualquer outro arquivo); mesa com a chave gerando o convite pelo servidor; ligar, trocar e desligar com o programa aberto. 218 testes passaram e 1 é só do Windows;
- **ensaios no navegador real:** câmera ao vivo, PONTO e ajustes do app.

Ainda não testado com aparelhos reais: um celular de verdade no 4G/5G, um servidor de verdade na internet e um certificado público. Para isso, falta o servidor da empresa estar no ar.
