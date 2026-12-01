# Andrômeda Live 0.36 — câmeras no 4G/5G direto na mesa (100% Andrômeda), transmissão multiplataforma auditada e artes de intervalo

## 0.36.1 — a live não cai mais quando a mesa trava
Registro de 01/12 (notebook i5-8265U com vídeo integrado Intel UHD 620, 1080p30 para o YouTube): 10 a 25 s depois de entrar no ar, a tela da mesa ficou **14 a 20 s sem responder**. O vídeo passava por ela antes de ir ao serviço; sem pacotes por 10 s, o serviço encerrava a live.

- **O vídeo não passa mais pela tela da mesa.** O processo de vídeo (onde o H.264 é codificado) abre a própria conexão com o serviço e manda o vídeo direto. Se a tela travar, a live continua no ar: o codificador repete a última imagem e o som segue normal. Quando a tela volta, a imagem volta junto.
- **Modo leve de verdade.** A mesa já avisava "mesa em modo leve", mas o modo não mudava nada. Agora, com o computador no limite:
  - a mesa monta 15 imagens novas por segundo (metade do trabalho da placa de vídeo);
  - a saída continua em **1080p a 30 quadros/s**, porque o codificador repete cada imagem;
  - o PREVIEW e as miniaturas ficam mais lentos durante a live.
- **Fim do desenho forçado.** Com a placa de vídeo atrasada, a mesa forçava mais desenhos e empilhava trabalho até a tela travar. Agora só força o desenho com a janela minimizada.
- **Diagnóstico:**
  - a ficha do computador mostra se a placa de vídeo acelera o desenho da mesa;
  - o registro diz se o vídeo está indo pelo canal direto.
- **Ensaio que reproduz o problema** (`test/tela-travada-e2e.cjs`): tela da mesa travada por 15 s com a live no ar.
  - **Na 0.36.0:** a live caiu.
  - **Na 0.36.1:** a live seguiu no ar. O YouTube de teste recebeu 1920×1080 a 30 q/s, com áudio e sem buraco na imagem (maior intervalo: 33 ms).


## Câmeras no Wi-Fi, 4G e 5G: conexão direta Andrômeda, sem terceiros
A mesa recebe as câmeras do Andrômeda Cam em qualquer conexão: Wi-Fi, 4G ou 5G. A imagem vai do celular **direto para a mesa**. Nada passa por serviços de terceiros: sem Cloudflare, sem Google, sem Tailscale, sem servidores MQTT públicos.

- **A mesa abre as portas sozinha.** Ela pede ao roteador (UPnP ou NAT-PMP) para abrir duas portas:
  - **3443 TCP**: o app da câmera, o tally, o intercom, o PONTO e a mesa remota;
  - **3478 UDP/TCP**: a imagem e o som, pela retransmissão Andrômeda.
- **O convite aponta para o IP público da própria mesa.** O celular abre o link e fala direto com ela, de qualquer rede.
- **Primeira vez em cada celular:** o aparelho avisa que o certificado é da própria mesa.
  - Android: **Avançado → Continuar**.
  - iPhone: **Mostrar detalhes → visitar este site**.
- **Mesmo Wi-Fi da mesa:** junto com o convite, a mesa mostra o link pelo IP da rede local, para o caso de o roteador não deixar o celular voltar pelo IP público.
- **PONTO e mesa remota** (retorno do PGM, controle e mesa de áudio por link) usam a mesma conexão direta.
- **A mesa remota** tem agora um ponto de encontro Andrômeda dentro da própria mesa.
- **"Rede móvel (4G/5G)" só com Andrômeda:**
  - mostra se o 4G/5G já chega na mesa (IP público e portas abertas);
  - se não chegar, explica o que fazer no roteador: ligar o UPnP, encaminhar as portas, ou o caso de dois roteadores;
  - tem o botão **Testar o roteador de novo**.
- **Configurações antigas apagadas.** Chaves da Cloudflare ou de TURN avulso, se existirem, são apagadas do computador na primeira abertura.
- **Internet com CGNAT** (a operadora divide o IP entre vários clientes): de fora não há caminho até a mesa. Peça à operadora um IP público, ou use o servidor da Rede Andrômeda da empresa (`REDE_ANDROMEDA.md`).
- **Ordem do convite:** IP público da mesa; depois o servidor Andrômeda da empresa, se houver; e, por fim, o Wi-Fi da mesa.
- **Testado com a live no ar** (ensaios reais):
  - pela conexão direta, a câmera conectou, a imagem chegou e a câmera voltou pelo mesmo link;
  - a câmera trocou de rede sem cair, e o retorno do DTV funcionou;
  - o PONTO teve a voz da direção nos dois sentidos;
  - a mesa remota mostrou o retorno do PGM.

## Transmissão multiplataforma auditada (como os programas profissionais)
- **Até 12 destinos ao mesmo tempo** (antes, 6). Cada destino recebe uma cópia da mesma codificação: o processador não pesa mais com mais destinos. O limite real é a internet de envio, que a mesa mostra antes de entrar no ar.
- **Novas plataformas prontas:** X (Twitter) e Vimeo, além de YouTube, Facebook, Instagram, Twitch, Kick, TikTok, LinkedIn, RTMP próprio, SRT e WebRTC (WHIP).
- **Corrigido: Instagram e TikTok com buraco a cada ~20 s.**
  - O que acontecia: o processo que cria a versão 9:16 era reiniciado à toa pelo vigia de travamento a cada ~20 s, abrindo um buraco de ~1,5 s nas plataformas 9:16. Numa live longa, isso se repetia o tempo todo.
  - Agora a 9:16 segue contínua, a 30 quadros/s.
- **Ensaio real de 7 plataformas ao mesmo tempo**, cada uma recebendo do jeito da real:

  | Plataforma | Conexão | Formato |
  |---|---|---|
  | YouTube, Facebook, Twitch | RTMPS | 1920×1080 |
  | Instagram | RTMPS | 1080×1920 (9:16) |
  | TikTok | RTMP | 1080×1920 (9:16) |
  | Kick | RTMP | 1920×1080 |
  | Servidor SRT | SRT | 1920×1080 |

  - As seis primeiras entraram no ar juntas em 8 s.
  - O Facebook caiu e **voltou sozinho em ~5 s**, sem as outras sentirem.
  - O Kick **entrou** e a Twitch **saiu** no meio da live.
  - A gravação foi feita junto.
  - Todas chegaram com H.264 na resolução certa, **30 quadros/s** e áudio AAC.
  - O teste fica no projeto: `test/multiplataforma-e2e.cjs`.

## Artes prontas: "Iniciaremos em breve" e "Voltamos em breve"
- Na janela do botão **ARTE** (dois cliques), a seção **Modelos prontos** cria a arte na hora.
- **Três estilos:** Estúdio (céu escuro com órbita), Claro e Faixa (faixa diagonal).
- **Textos editáveis:** título, linha de apoio e nome do programa.
- **Tamanho do programa:** 1920×1080, ou 1080×1920 na produção vertical 9:16.
- Um clique cria a arte e deixa ela escolhida. Ela fica guardada no computador e vai ao AR com o fade de 2 s, como qualquer arte.

## Testes
- Bateria completa do serviço: 202 testes, nenhuma falha (1 pulado, por depender de hardware).
- Testes de interface: todos passaram.
- Ensaios reais com a mesa no navegador:
  - câmera pela conexão direta, com a live no ar;
  - PONTO;
  - mesa remota;
  - transmissão para 7 plataformas.
