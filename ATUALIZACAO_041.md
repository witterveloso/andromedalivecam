# Andrômeda Live 0.41 — direto pelo 5G, Oracle de reserva

Decisão do operador: **o caminho principal é direto pelo 5G até a mesa; o servidor na Oracle fica em espera (stand by)**.

## 0.41.3 — sem "Sua conexão não é particular" quando o Servidor Andrômeda está no ar

O operador mostrou o aviso "Sua conexão não é particular" ao abrir o convite.

**Por que aparece:** desde a 0.36 (sem terceiros), o link abre direto no computador da mesa, e o certificado é gerado pela própria mesa. O celular não o reconhece e mostra o aviso (Avançadas → Continuar, uma vez por celular em cada mesa). Ele volta quando o certificado da mesa muda: computador novo, ou a troca de IPv6 da 0.40, já corrigida.

**Agora:**
- **Com o Servidor Andrômeda no ar, a página da câmera abre sempre por ele.** O certificado é público e não há aviso, em qualquer rede.
- **O vídeo continua indo direto do celular para a mesa sempre que a rede deixa.** Na simulação com o celular no mesmo Wi-Fi, o vídeo foi direto, sem passar pelo servidor.
- **Sem o servidor:** o caminho direto continua e o aviso aparece na 1ª vez. A tela explica: Avançadas → Continuar.

**O aviso só some de vez com o servidor no ar:** é o único jeito de ter um certificado reconhecido pelo celular sem usar terceiros.

## 0.41.2 — convite com o IP certo do Wi-Fi; Aplicar ao lado da prévia

- **Câmera não conectava nem pelo Wi-Fi (registro do operador, 02/12):** o computador tinha, além do Wi-Fi (192.168.68.107), uma placa de rede com IP público (54.232.189.113: VPN ou adaptador virtual). O convite pegava a primeira placa da lista e apontava para 54.232…, que o celular não alcança.
  - Agora o convite usa o mesmo endereço que a mesa usa para sair para a internet: o Wi-Fi ou o cabo de verdade.
  - Na lista de endereços, os de rede local (192.168…, 10…, 172.16–31…) vêm antes de placas com IP público, e as VPNs ficam por último.
  - Ensaio novo com esse mesmo cenário: falha no código antigo e passa no novo.
- **GC e efeitos:** botão **Aplicar ajustes ao programa** também na coluna da prévia, ao lado de "Voltar à operação". Não é mais preciso subir a página para aplicar.

## 0.41.1 — correção: câmera não conectava nem pelo Wi-Fi

Relato do operador: "não está reconhecendo o Andrômeda Cam nem pelo Wi-Fi". Duas falhas da 0.40 (IPv6) corrigidas:

1. **O convite (QR) passava a apontar para o IPv6 da mesa mesmo sem o roteador confirmar a liberação.** Celular sem IPv6 no Wi-Fi não abria o link. Agora o IPv6 só vira o convite quando o roteador confirma; senão, o QR volta a ser o endereço do Wi-Fi da mesa, como antes.
2. **A mesa podia ficar trocando de endereço IPv6.** O Windows tem vários IPv6 ao mesmo tempo, e alguns são temporários e mudam sozinhos. A cada conferência (10 s), a mesa podia pegar outro, achar que a rede tinha mudado e reiniciar a conexão das câmeras e o certificado. Câmeras caíam, e o celular voltava a mostrar o aviso de certificado. Agora a mesa fica no mesmo endereço enquanto ele existir.

**Por que os testes não pegaram:** a máquina de testes não tem IPv6. Agora há um ensaio que simula vários IPv6 trocando de ordem: falha no código antigo e passa no novo.

**Firewall do Windows (computador novo):** quando ele bloqueia as câmeras, o aviso e o botão **Liberar no firewall do Windows** aparecem no quadro principal da conexão, que fica amarelo. Antes ficavam escondidos em "Opções avançadas" desde a 0.38. Na primeira abertura, quando o Windows perguntar, clique em **Permitir**.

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
