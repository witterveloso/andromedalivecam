# Andrômeda Live 0.44 — câmera direto na mesa, sem servidor

Pedido do operador: reconstruir a recepção da câmera para que a imagem do **Andrômeda Cam** venha **direto para a mesa**, em alta definição, **sem servidor e sem nada de terceiros**, com a mesa ligada em qualquer rede (Wi-Fi ou cabo).

## Como a câmera chega na mesa (tudo direto, celular → mesa)
1. **Mesma rede (Wi-Fi ou cabo da mesa):** funciona sempre. O link e o QR Code levam o celular direto ao endereço da mesa na rede.
2. **4G/5G ou outra rede:** a mesa abre sozinha as portas no roteador (UPnP/NAT-PMP, inclusive com **dois roteadores**, como modem da operadora + Mesh) e, quando há, usa o **IPv6** do provedor. Quando o caminho é confirmado, o convite já sai pela internet e o celular chega direto na mesa.
3. **Porta aberta à mão:** quem preferir pode informar o endereço público e redirecionar as portas 3443 (TCP) e 3478 (UDP/TCP); a mesa testa e confirma.
- **Sem servidor e sem chave:** a caixa "Rede Andrômeda" com campo de chave saiu. A tela mostra só o estado: *Pronto, direto nesta mesa* (Wi-Fi, 4G e 5G) ou *Pronto no Wi-Fi/rede desta mesa*, com a instrução para o 4G/5G (ligar o UPnP no roteador e no modem, ou modo bridge).
- **Firewall do Windows:** se ele bloquear as câmeras, a caixa fica amarela com o botão **Liberar no firewall do Windows**.
- **Na 1ª vez em cada celular,** o navegador avisa que o certificado é da própria mesa: toque em **Avançadas → Continuar**.

## O que voltou
- Recepção das câmeras na mesa: convites com chave própria, sinalização direta, tally, retorno do DTV, controle de câmera, tracking e marcações.
- O app Andrômeda Cam continua intacto.

## Limite físico (honesto)
Sem nenhum servidor no meio, um celular no 4G/5G só alcança a mesa se a rede da mesa aceitar a entrada (UPnP ligado, IPv6, IP público ou porta redirecionada). Com o roteador fechado, a câmera funciona no Wi-Fi da mesa.

## Ensaios
- **Testes automáticos:** todos passaram (1 é só do Windows); interface: 13 testes passaram.
- **No navegador real:** câmera ao vivo (convite direto, troca de rede sem cair, retorno do DTV), layout Estúdio, conexão rápida, PONTO, e os ensaios do app (ajustes e fluidez).
- **Simulação de rede:** celular no 4G/5G com UPnP no roteador → **vídeo chegou direto**; roteador fechado → não chega (esperado, a tela orienta); Wi-Fi da mesa → **vídeo chegou**.

## 0.44.1 — câmera em pé reconhecida sozinha, convite em primeiro
- **Câmera que vira para 9:16 é reconhecida automaticamente.** O enquadramento escolhido à mão (Preencher / Imagem inteira) passa a valer só para o formato em que foi escolhido. Quando o celular vira (16:9 ↔ 9:16), a mesa volta sozinha ao automático: em pé, a imagem aparece inteira no PREVIEW e no PGM, sem cortar a cabeça; deitada, preenche a tela. O registro de eventos avisa a troca.
  - Escolhas de versões anteriores (feitas com câmera deitada) também se ajustam na primeira vez que a câmera chegar em pé.
- **Página Câmera:** o **Convite Andrômeda Cam** fica sempre em primeiro e as **Entradas Blackmagic** logo abaixo, mesmo com layout salvo de versão antiga.
