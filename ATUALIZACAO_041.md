# Andrômeda Live 0.41 — direto pelo 5G, Oracle de reserva

Decisão do operador: **o caminho principal é direto pelo 5G até a mesa; o servidor na Oracle fica em espera (stand by)**.

## Ordem que a mesa usa, sozinha
1. **Direto confirmado:** roteador abriu as portas, IP público da mesa, porta informada respondendo, ou IPv6 liberado. O convite aponta para a própria mesa e a imagem vem direto do celular.
2. **Servidor Andrômeda (Oracle), se estiver no ar:** quando o direto não está confirmado (roteador fechado, CGNAT). Mesmo assim, a imagem vai direto sempre que a rede deixa; o servidor só repassa quando ela bloqueia.
3. **Direto sem confirmação:** IPv6 sem resposta do roteador.
4. **Wi-Fi da mesa.**

Com o servidor de reserva no ar e o direto confirmado, a tela mostra: "Pronto: direto nesta mesa (Wi-Fi, 4G e 5G), com o Servidor Andrômeda de reserva".

## Servidor na Oracle sem domínio
- **`cloud/rede/instalar-oracle.sh IP`:** instala o Servidor Andrômeda numa máquina Ubuntu da Oracle (ou de qualquer VPS) usando só o IP:
  - instala o Docker;
  - libera o firewall interno das imagens da Oracle, que vêm fechadas;
  - sobe o servidor;
  - pede o **certificado HTTPS gratuito do Let's Encrypt para o IP** (válido 6 dias, renovado sozinho 2 dias antes do fim). O celular abre a página sem aviso de segurança.
- **O servidor recarrega o certificado renovado sozinho, sem cair.** A porta 80 só responde ao desafio do Let's Encrypt e à verificação de saúde; o resto vai para o HTTPS.
- **Passo a passo com telas da Oracle:** `GUIA_ORACLE.md`.
- **Para ligar a reserva:** depois de instalar, o endereço `https://IP` vai em `rede-padrao.json` e entra na versão seguinte do programa.

## Ensaios
- **Testes automáticos:**
  - modo IP do servidor: desafio do Let's Encrypt respondido, nenhum arquivo fora do desafio é entregue, HTTPS sobe quando o certificado chega;
  - ordem dos caminhos: direto confirmado antes do servidor (IPv4 aberto, IPv6 liberado) e servidor quando o direto não está confirmado;
  - 225 passaram, mais 1 que só roda no Windows; os 13 testes de tela também passaram.
- **Simulação 5G:**
  - roteador aberto, sem servidor: o vídeo chegou direto;
  - roteador fechado, sem servidor: o vídeo não chegou;
  - roteador fechado, com servidor de reserva: o vídeo chegou.
- **Ainda sem ensaio real:** o instalador da Oracle precisa de uma máquina de verdade (Docker, certbot e Let's Encrypt de verdade). Será conferido na primeira instalação.
