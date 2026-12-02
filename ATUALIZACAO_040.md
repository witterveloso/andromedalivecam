# Andrômeda Live 0.40 — IPv6 direto: câmera no 4G/5G chega na mesa sem servidor

Pedido do operador: "a mesa reconhece a conexão, sem passar por servidor".

**Por que o IPv4 precisa de ajuda:** no 4G/5G a operadora esconde o celular atrás de um endereço compartilhado (CGNAT), e o roteador do estúdio esconde a mesa. Sem o roteador abrir as portas, os dois não se acham.

**O que muda no IPv6:** não existe endereço compartilhado. A mesa tem endereço próprio na internet, e as operadoras do Brasil já entregam IPv6 no 4G/5G e em boa parte da internet fixa.

## Como a mesa escolhe o caminho, sozinha

1. **Mesmo Wi-Fi:** direto.
2. **IPv4 com roteador abrindo as portas (UPnP):** direto, sem servidor.
3. **Novo: IPv6 direto, sem servidor.** Quando o IPv4 está fechado (roteador sem UPnP ou internet da mesa em CGNAT) e a mesa tem IPv6:
   - a mesa pede ao roteador a liberação da entrada no IPv6 (UPnP IGDv2, controle do firewall IPv6), muitas vezes aceita até por roteadores que não abrem portas no IPv4;
   - o convite (QR) aponta para o endereço IPv6 da mesa, e a imagem vem direto do celular;
   - se o roteador confirmar ou estiver sem firewall IPv6, a tela fica verde: "Pronto, direto nesta mesa (sem servidor)… pelo IPv6";
   - se não confirmar, a tela avisa para testar uma vez com o celular no 4G/5G.
4. **Servidor Andrômeda padrão (0.39):** reserva para o que sobrar, quando estiver no ar.

## Limites (honestos)

O caminho IPv6 precisa de três coisas:
- a internet da mesa entregar IPv6;
- o celular estar com IPv6 (a maioria dos chips 4G/5G no Brasil);
- o roteador da mesa deixar entrar: estar sem firewall IPv6 ou aceitar a liberação pedida.

Quando algum desses falta, sem servidor não há caminho. Nenhum sistema consegue nesse caso; o vMix Call usa os servidores da própria vMix.

**Não foi possível provar o IPv6 de ponta a ponta aqui:** a máquina de testes não tem IPv6 no sistema. Foram testadas as peças:
- liberação no roteador: aceita, sem firewall, recusada e roteador sem suporte;
- escolha do IPv6 quando o IPv4 está fechado, e IPv4 aberto continuando em primeiro;
- certificado da mesa cobrindo o IPv6;
- HTTPS da mesa em IPv4 e IPv6 ao mesmo tempo, voltando para só IPv4 quando o sistema não tem IPv6.

O primeiro teste real precisa ser com um celular no 4G/5G.

## Ensaios
- **Testes automáticos:** 224 passaram e 1 é só do Windows. Os 13 de interface também passaram.
- **No navegador real:** a câmera ao vivo e o PONTO funcionaram.
- **Simulação 5G no IPv4, repetida:**
  - roteador aberto: o vídeo chegou;
  - roteador fechado, sem servidor: o vídeo não chegou, como esperado;
  - servidor padrão: o vídeo chegou.
