#!/usr/bin/env bash
# Servidor Andrômeda em UM comando. Recebe as câmeras (Andrômeda Cam) de qualquer rede — Wi-Fi, 4G, 5G — e entrega às mesas,
# sem abrir portas no roteador do estúdio. 100% Andrômeda: página da câmera, ponto de encontro e retransmissão próprios.
#
# Precisa de: um servidor Linux (Ubuntu/Debian) com IP público e um domínio apontado para ele (ex.: cam.suaempresa.com.br).
# Uso:  sudo ./instalar.sh cam.suaempresa.com.br
# No fim aparece a CHAVE DA REDE ANDRÔMEDA: cole na mesa (Convites → Conexão das câmeras) uma vez só.
set -euo pipefail
cd "$(dirname "$0")"
DOMINIO="${1:-}"; [ -n "$DOMINIO" ] || read -rp 'Domínio do servidor (ex.: cam.suaempresa.com.br): ' DOMINIO
[[ "$DOMINIO" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Domínio inválido: $DOMINIO"; exit 1; }
PUBLIC_IP="$(getent ahostsv4 "$DOMINIO" | awk 'NR==1{print $1}')"
[ -n "$PUBLIC_IP" ] || { echo "O domínio $DOMINIO ainda não aponta para nenhum IP. Crie o registro A no DNS e rode de novo."; exit 1; }
echo "Domínio $DOMINIO → $PUBLIC_IP"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  echo 'Instalando Docker…'; apt-get update -qq && apt-get install -y -qq docker.io docker-compose-v2 >/dev/null
fi
# Segredo da retransmissão: gerado uma vez e mantido (as mesas já configuradas continuam valendo).
if [ -f .env ] && grep -q '^TURN_SECRET=' .env; then TURN_SECRET="$(grep '^TURN_SECRET=' .env | cut -d= -f2)"; else TURN_SECRET="$(openssl rand -hex 32)"; fi
umask 077; printf 'DOMINIO=%s\nPUBLIC_IP=%s\nTURN_SECRET=%s\n' "$DOMINIO" "$PUBLIC_IP" "$TURN_SECRET" > .env
if command -v ufw >/dev/null && ufw status | grep -q active; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 3478 >/dev/null; ufw allow 32768:60999/udp >/dev/null
fi
docker compose up -d --build
echo 'Aguardando o servidor…'
KEY=''; for i in $(seq 1 60); do KEY="$(docker compose logs rede 2>/dev/null | grep -o 'AR1\.[A-Za-z0-9_-]*' | tail -1 || true)"; [ -n "$KEY" ] && break; sleep 2; done
echo
echo '================================================================'
echo ' Servidor Andrômeda no ar:  https://'"$DOMINIO"'/cam/'
echo
echo ' CHAVE DA REDE ANDRÔMEDA (cole em cada mesa, uma vez só):'
echo
echo " $KEY"
echo
echo ' Guarde como senha: quem tem a chave usa a retransmissão deste servidor.'
echo ' Na nuvem (AWS, Azure, Google…), libere também no painel da nuvem:'
echo '   80 e 443 TCP · 3478 TCP e UDP · 32768-60999 UDP (mídia da retransmissão)'
echo '================================================================'
