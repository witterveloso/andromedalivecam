# Simulação de 4G/5G (rede de verdade, sem celular)

Monta, no Linux, uma internet simulada com namespaces de rede:
- a **mesa** atrás de um roteador doméstico (NAT);
- o **celular** atrás de um CGNAT de operadora (NAT simétrico, como no 4G/5G);
- na "internet", o ponto de encontro e a página do Andrômeda Cam (HTTPS).

Roda o serviço real da mesa, a mesa no Chromium e o app da câmera no Chromium. O app abre o convite gerado pela mesa, e a simulação mede se o vídeo chegou e por qual caminho.

Precisa de root, `iproute2`, `iptables` e o Playwright com Chromium.

| Comando | Cenário | Resultado esperado |
|---|---|---|
| `sudo ./scenario.sh semupnp` | 5G, roteador sem UPnP | vídeo **não** chega; a mesa e o celular explicam o motivo |
| `sudo ./scenario.sh upnp` | 5G, roteador com UPnP (abre a porta 3478) | vídeo chega pela retransmissão da mesa |
| `sudo ./wifi.sh` | celular no mesmo Wi-Fi da mesa | vídeo chega direto |
| `sudo SIM_BROKER=wss://203.0.113.5:34951/mqtt NODE_EXTRA_CA_CERTS=$PWD/cert.pem TURN_SECRET=… ANDROMEDA_TURN_SECRET=… ANDROMEDA_TURN_URLS="turn:203.0.113.5:3478?transport=udp,turn:203.0.113.5:3478?transport=tcp" ./scenario.sh empresa` | 5G, servidor da Rede Andrômeda (0.47.1: com UDP bloqueado no celular também passa, por TCP) | vídeo chega pelo servidor da empresa |

**0.46.1 — a câmera no 5G segura a conexão** (`estavel.sh`): 5G com UPnP e a **subida do celular limitada** (fila funda, como no
5G com sinal fraco). A mesa mede, durante `SEGURA_S` segundos, se a câmera continua conectada e se a imagem anda.

| Comando | Antes (0.45.7–0.46.0) | 0.46.1 |
|---|---|---|
| `sudo CAM_Y4M=ruido.y4m UPLINK=1mbit ./estavel.sh` | conecta, imagem não chega | segura, imagem fluida (~28 q/s) |
| `sudo CAM_Y4M=ruido.y4m UPLINK=2mbit ./estavel.sh` | conecta, imagem a 0,4 q/s | segura, imagem fluida (~18 q/s) |
| `sudo CAM_Y4M=ruido.y4m UPLINK=4mbit ./estavel.sh` | — | segura, ~20 q/s |

`ruido.y4m` é imagem de ruído (o pior caso para o codificador): `ffmpeg -f lavfi -i "nullsrc=s=1280x720:r=30,geq=random(1)*255:128:128" -t 4 -pix_fmt yuv420p ruido.y4m`.
