# Andrômeda Live 0.39 — câmera automática em qualquer conexão (tecnologia Andrômeda)

O diferencial do Andrômeda: **o sinal da câmera chega e a mesa reconhece, independente da conexão.**
- A mesa pode estar no Wi-Fi ou no cabo.
- O celular pode estar no Wi-Fi, no 4G ou no 5G, na mesma rede ou em outra.
- O operador só gera o convite e aponta o QR.

## Como a mesa escolhe o caminho, sozinha

A mesa tenta os caminhos nesta ordem e usa o primeiro que funcionar. O operador não escolhe nada.

1. **Mesmo Wi-Fi:** a imagem vai direto do celular para a mesa.
2. **Roteador que abre as portas sozinho (UPnP):** o celular no 4G/5G chega direto na mesa, sem servidor nenhum. A tela fica verde: "Pronto, direto nesta mesa (sem servidor)".
3. **Servidor Andrômeda padrão (novo, igual ao vMix Call):** o endereço do servidor da marca vem dentro do programa.
   - Quando o roteador está fechado, a internet é CGNAT ou a mesa está em lugar desconhecido, a conexão passa por ele, automaticamente.
   - Mesmo assim, a imagem continua indo direto sempre que a rede deixa; o servidor só retransmite quando a rede bloqueia.

## Segurança do servidor padrão (sem segredo no instalador)

- **Credenciais temporárias:** a mesa pede ao servidor credenciais que valem 24 h (`/credenciais`), com limite de pedidos por endereço. O instalador público não leva segredo nenhum.
- **Retransmissão restrita:** o servidor só retransmite para endereços que estão conectados ao ponto de encontro dele naquele momento (mesas e câmeras da Rede Andrômeda). Ninguém consegue usá-lo como retransmissor aberto para outros destinos.
- **Servidor fora do ar:** a mesa percebe em até 1 minuto e volta para os caminhos diretos (Wi-Fi e roteador). O convite não aponta para um servidor desligado.

## O que falta para ligar o caminho 3

Hoje o endereço padrão está vazio (`rede-padrao.json`). Para ligar:
1. Pôr no ar um Servidor Andrômeda, por exemplo no Oracle Cloud gratuito, com `cloud/rede/instalar.sh`.
2. Gravar o endereço dele em `rede-padrao.json`, por exemplo `{ "url": "https://cam.suaempresa.com.br" }`.
3. Publicar a próxima versão.

A partir daí, todas as mesas instaladas usam o servidor sozinhas. A chave da Rede Andrômeda (0.38) continua disponível para quem quiser um servidor próprio.

## Ensaios (rede simulada de verdade: mesa atrás de roteador, celular no 5G atrás de CGNAT)

| Cenário | Resultado |
|---|---|
| Servidor padrão, mesa **sem chave e sem segredo**, roteador **fechado** | **vídeo chegou**; tela verde sozinha |
| Chave da Rede Andrômeda | vídeo chegou |
| Mesmo Wi-Fi | vídeo chegou direto |
| Roteador com UPnP, **sem servidor** | vídeo chegou direto na mesa |

Também foram ensaiados (testes automáticos):
- o servidor entrega credencial temporária e respeita o limite por endereço;
- a retransmissão deixa de atender quem saiu do ponto de encontro;
- a mesa liga sozinha com o servidor padrão e não guarda segredo nenhum;
- com o servidor fora do ar, o convite não aponta para ele.

Ao todo, 220 testes passaram (1 é só do Windows) e os 13 de interface também.

## 0.38.1 (incluída)
- Tela verde quando o roteador abre as portas: o 5G vai direto na mesa, sem servidor.
- Pontos de encontro antigos com `ws://` voltam a ser ignorados.
