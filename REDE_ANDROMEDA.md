# Rede Andrômeda — câmeras pela internet (Wi-Fi, 4G e 5G) sem serviços de terceiros

O Andrômeda Cam (app da câmera no celular) envia a imagem pelo 4G/5G do mesmo jeito que pelo Wi-Fi. Tudo passa por **código próprio da Andrômeda**. Não depende de Cloudflare, Google, Twilio, Tailscale nem de servidores MQTT públicos.

## O jeito simples (0.38): Servidor Andrômeda + chave da rede

Com o **Servidor Andrômeda** no ar e a **chave da Rede Andrômeda** colada na mesa, a câmera conecta de qualquer rede:
- a mesa pode estar no Wi-Fi ou no cabo;
- o celular pode estar no Wi-Fi, no 4G ou no 5G, na mesma rede ou não.

Não é preciso roteador com UPnP, abrir portas nem aceitar aviso de certificado.
- **Servidor:** `cd cloud/rede && sudo ./instalar.sh cam.suaempresa.com.br`. O script mostra a chave no fim.
- **Mesa:** em Convites → Conexão das câmeras, cole a chave e toque em **Ligar**, uma vez só.
- **Caminho da imagem:** vai direto do celular à mesa sempre que a rede deixa. A retransmissão do servidor só entra quando a rede bloqueia.

Detalhes em `ATUALIZACAO_038.md`. As seções abaixo descrevem a conexão direta, que continua disponível em **Opções avançadas de rede**.

## Por que o 5G falhava

- **A operadora esconde o celular.** No 4G/5G, o celular fica atrás de um endereço compartilhado (CGNAT). O caminho direto entre o celular e a mesa não existe: a câmera "conecta", mas a imagem não chega.
- **Falta de retransmissor.** Para a imagem chegar, é preciso um **retransmissor (TURN)**. Até a 0.28, ele vinha desligado por padrão, ou dependia de uma conta Cloudflare.
- **Ponto de encontro de terceiros.** A conversa inicial entre celular e mesa passava por servidores MQTT públicos (HiveMQ, EMQX, Mosquitto). Essa conversa é o "ponto de encontro".

## Como funciona agora (0.36): conexão direta Andrômeda

A **própria mesa** é o ponto que o celular alcança pela internet. Nada passa por servidores de terceiros: sem Cloudflare, sem Google, sem Tailscale, sem MQTT público.

### 1. A mesa recebe as câmeras direto (padrão, não precisa configurar)

- **Duas portas abertas sozinhas.** A mesa pede ao roteador (UPnP, NAT-PMP, até dois roteadores em cascata) para encaminhar:
  - **3443 TCP**: o app da câmera, o tally, o intercom, o PONTO e a mesa remota, em HTTPS com o certificado da própria mesa;
  - **3478 UDP/TCP**: a retransmissão Andrômeda (`andromeda-turn.cjs`: STUN e TURN), por onde passam a imagem e o som.
- **IP público.** Em seguida a mesa descobre o IP público dela.
- **Convite direto.** O convite aponta para `https://IP-PÚBLICO-DA-MESA:3443/cam/#chave`. O celular abre o link e fala direto com a mesa no Wi-Fi, no 4G e no 5G.
  - Na primeira vez, o celular avisa que o certificado é da própria mesa: no Android, **Avançado → Continuar**; no iPhone, **Mostrar detalhes → visitar este site**.
- **Mesmo Wi-Fi.** O convite também traz o link pelo IP da rede local, para o celular no Wi-Fi da mesa quando o roteador não deixa sair e voltar pelo IP público.
- **Credencial temporária.** Cada convite entrega ao celular uma credencial válida por 24 h, assinada com um segredo que nunca sai do computador.
- **Segurança:** o retransmissor da mesa só entrega mídia para a própria mesa. Ele nunca vira um retransmissor aberto para a internet.
- **PONTO e mesa remota** usam o mesmo endereço. A mesa remota tem um ponto de encontro Andrômeda dentro da própria mesa (`/mqtt`).

**O que o operador faz:** na primeira vez, o Windows pergunta se o Andrômeda Live pode receber conexões. Clique em **Permitir**.

**Quando não funciona sozinho:** a tela *Rede móvel (4G/5G)* mostra o motivo e a solução, e o botão **Testar o roteador de novo**.
- **Roteador com UPnP desligado:** ligue o UPnP, ou encaminhe as portas 3443 TCP e 3478 UDP/TCP para o IP mostrado.
- **Internet da mesa com CGNAT** (o IP público começa com 100.64 a 100.127): peça à operadora um IP público, ou use o servidor da Rede Andrômeda da empresa (item 2).
- **Configurações antigas:** chaves da Cloudflare ou de TURN avulso, se existirem, são apagadas do computador na primeira abertura da 0.36.

### 2. Servidor da Rede Andrômeda (empresa)

Para mesas atrás de CGNAT, e para não depender de mais ninguém, a empresa roda **um servidor próprio** (`andromeda-rede.cjs`). Ele tem duas partes:
- **Ponto de encontro** (`/mqtt`): celular e mesa trocam a conversa inicial. As mensagens chegam cifradas de ponta a ponta com a chave do convite (AES-GCM); o servidor só repassa bytes e não consegue ler nada.
- **Retransmissão** (porta 3478 UDP/TCP): a mesma do item 1, com IP público. Não tem teto de bitrate por câmera: o coturn antigo limitava a 2 Mbps, o que estragava o 1080p.

**Instalação** (um VPS Linux com Docker, um domínio apontado para ele):
1. `cd cloud && python3 configure.py`. Informe o domínio, o domínio da retransmissão e o IP público. O script gera `.env` e `mesa-cloud.env` com segredos aleatórios.
2. `./deploy.sh`. Sobem três serviços: HTTPS (Caddy), gateway e **rede** (o servidor da Rede Andrômeda).
3. No firewall do servidor, abra: 80 e 443 TCP, 3478 UDP e TCP, e as portas UDP altas da retransmissão.
4. Copie `mesa-cloud.env` para a pasta de dados de cada mesa. A mesa passa a:
   - usar o ponto de encontro da empresa (`ANDROMEDA_RELAY_URLS`). O convite leva esse endereço ao celular (`#r=…&p=wss://…/mqtt`), então nenhum servidor MQTT público é usado;
   - somar a retransmissão da empresa à da própria mesa (`ANDROMEDA_TURN_URLS` e `ANDROMEDA_TURN_SECRET`): a da mesa vem primeiro, a da empresa fica de reserva.

**Saúde do servidor:** `curl -s http://127.0.0.1:8090/health` mostra conexões, mensagens e retransmissões ativas.

## Quando a imagem não chega pelo convite

| Onde está o celular | O que precisa | O que a mesa mostra |
|---|---|---|
| Mesmo Wi-Fi da mesa | nada | "O link abre a câmera…" |
| 4G/5G ou outro Wi-Fi | porta 3478 UDP/TCP aberta no roteador (UPnP ligado ou encaminhamento manual) **ou** o servidor da Rede Andrômeda da empresa | se faltar: "o convite só funciona no mesmo Wi-Fi desta mesa", com o motivo em *Rede móvel (4G/5G)* |

- **Por que não existe outro jeito.** No 4G/5G o celular fica atrás de um CGNAT que muda de porta para cada destino (NAT simétrico). Nenhuma técnica de "furar" NAT funciona entre ele e uma mesa atrás de roteador. Alguém com endereço público precisa receber a imagem: a própria mesa, com a porta aberta, ou o servidor da empresa.
- **Firewall do Windows.** Se a mesa mostra "4G/5G pronto" e a imagem mesmo assim não chega, confira o firewall do Windows: o Andrômeda Live precisa estar em *Permitir*.
- **Sinal da falha.** Quando a imagem não acha caminho, o celular avisa a mesa e o Diagnóstico registra `camera-sem-caminho`, com o motivo.
- **Simulação.** `test/sim-5g/` reproduz cada caso com rede de verdade (instruções no README da pasta).

## Prova técnica (testes automáticos)

- **STUN próprio** responde com o endereço visto; o FINGERPRINT confere.
- **Autenticação.** Sem credencial: 401 com REALM e NONCE. Credencial vencida ou de outro segredo: recusada. Credencial certa: aloca.
- **UPnP**, contra um roteador simulado: abre UDP e TCP, lê o IP público e reconhece CGNAT.
- **Mesa:**
  - retransmissão própria por padrão;
  - IP público quando o roteador abre a porta;
  - credencial temporária de 24 h;
  - o segredo nunca aparece na tela;
  - nenhum servidor de terceiros.
- **Ponto de encontro**, com o cliente real do app: celular e mesa conversam, e outro convite não escuta a conversa.
- **Mesa e empresa juntas:** a retransmissão da mesa vem primeiro e a da empresa de reserva, com credencial válida.
- **Navegador real** (Chromium), com o celular **sem caminho direto** (só retransmissão, como no 5G): o vídeo chega à mesa a 30 fps, por UDP e por TCP, subindo de resolução normalmente.

## Pendências fora do código

- **Servidor da empresa.** Colocar o servidor da Rede Andrômeda no ar exige um VPS e um domínio da empresa (passo 2). É só necessário para mesas atrás de CGNAT, ou para eliminar também o ponto de encontro público.
- **Teste real.** Falta um teste com um celular em 5G de verdade, na mesa de verdade. Nos testes automáticos, a falta de caminho direto é simulada forçando só retransmissão.
