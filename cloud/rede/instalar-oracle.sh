#!/usr/bin/env bash
# Servidor Andrômeda na Oracle Cloud (ou qualquer VPS Ubuntu) SEM domínio — só o IP público.
# Reserva ("stand by") das câmeras: a mesa usa o caminho direto pelo 5G e, quando ele não existe, passa por aqui sozinha.
#
# Uso (na máquina Ubuntu, como root):   sudo ./instalar-oracle.sh 123.45.67.89
#   O IP é o "Endereço IP público" mostrado no painel da Oracle (Instâncias → sua máquina).
# Antes: no painel da Oracle, libere na Security List da rede da máquina (Ingress Rules):
#   TCP 80, TCP 443, TCP 3478, UDP 3478, UDP 32768-60999   (origem 0.0.0.0/0)
set -euo pipefail
cd "$(dirname "$0")"
IP="${1:-}"; [ -n "$IP" ] || read -rp 'IP público desta máquina (painel da Oracle): ' IP
[[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "IP inválido: $IP"; exit 1; }
export DEBIAN_FRONTEND=noninteractive
echo '1/5 Docker…'
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then apt-get update -qq && apt-get install -y -qq docker.io docker-compose-v2 >/dev/null; fi
echo '2/5 Firewall interno da máquina (as imagens Ubuntu da Oracle vêm com tudo fechado)…'
if command -v iptables >/dev/null; then
  for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p tcp --dport 3478" "-p udp --dport 3478" "-p udp --dport 32768:60999"; do
    iptables -C INPUT $rule -j ACCEPT 2>/dev/null || iptables -I INPUT 1 $rule -j ACCEPT
  done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
fi
command -v ufw >/dev/null && ufw status | grep -q active && { ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 3478; ufw allow 32768:60999/udp; } >/dev/null || true
echo '3/5 Servidor Andrômeda…'
if [ -f .env ] && grep -q '^TURN_SECRET=' .env; then TURN_SECRET="$(grep '^TURN_SECRET=' .env | cut -d= -f2)"; else TURN_SECRET="$(openssl rand -hex 32)"; fi
umask 077; printf 'PUBLIC_IP=%s\nTURN_SECRET=%s\n' "$IP" "$TURN_SECRET" > .env; umask 022
mkdir -p /var/lib/andromeda-acme
docker compose -f compose-ip.yaml up -d --build
echo '4/5 Certificado HTTPS gratuito para o IP (Let'"'"'s Encrypt, renovado sozinho)…'
command -v snap >/dev/null || apt-get install -y -qq snapd >/dev/null
snap list certbot >/dev/null 2>&1 || snap install --classic certbot >/dev/null
ln -sf /snap/bin/certbot /usr/bin/certbot
sleep 3
# Instalação automática (ao ligar a máquina): as portas no painel da Oracle podem ser liberadas depois; tenta de novo a cada minuto por 3 h.
ok=''; for i in $(seq 1 180); do
  if certbot certonly --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived \
    --webroot --webroot-path /var/lib/andromeda-acme --ip-address "$IP"; then ok=1; break; fi
  echo "Certificado ainda não saiu (portas 80/443 liberadas no painel da Oracle?). Nova tentativa em 1 minuto ($i/180)…"; sleep 60
done
[ -n "$ok" ] || { echo 'Não foi possível obter o certificado: confira as regras de entrada (Security List) no painel da Oracle e rode este script de novo.'; exit 1; }
# Certificado de 6 dias: renovar 2 dias antes do fim (o padrão de 30 dias renovaria a cada rodada e esbarraria no limite do Let's Encrypt).
CONF="/etc/letsencrypt/renewal/$IP.conf"
if [ -f "$CONF" ]; then sed -i '/^renew_before_expiry/d' "$CONF"; sed -i "1i renew_before_expiry = 2 days" "$CONF"; fi
echo '5/5 Conferindo…'
for i in $(seq 1 30); do curl -fsS "https://$IP/health" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS "https://$IP/health" >/dev/null && echo "HTTPS ok: https://$IP/cam/" || echo "ATENÇÃO: https://$IP não respondeu. Confira as regras de entrada (Security List) no painel da Oracle."
echo
echo '================================================================'
echo " Servidor Andrômeda no ar (reserva das câmeras): https://$IP"
echo
echo " Endereço para gravar no programa (rede-padrao.json):"
echo "   { \"url\": \"https://$IP\" }"
echo
echo ' Saúde:  curl -s https://'"$IP"'/health'
echo '================================================================'
