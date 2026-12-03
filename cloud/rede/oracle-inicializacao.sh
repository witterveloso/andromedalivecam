#!/bin/bash
# Servidor Andrômeda na Oracle SEM DIGITAR COMANDO: ao criar a máquina, cole este arquivo inteiro em
#   "Show advanced options" → "Management" → "Initialization script" (Paste cloud-init script).
# A máquina se instala sozinha ao ligar (uns 10 minutos). Andamento: /var/log/andromeda-instalacao.log
exec >> /var/log/andromeda-instalacao.log 2>&1
set -eu
echo "== Andrômeda: instalação automática $(date -u)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq git curl openssl >/dev/null
# IP público desta máquina (a Oracle entrega a máquina atrás de NAT 1:1; consulta feita só nesta instalação, fora do caminho das câmeras).
IP=''; for i in $(seq 1 30); do IP="$(curl -fsS --max-time 5 https://checkip.amazonaws.com | tr -d '[:space:]' || true)"; [[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && break; sleep 10; done
[ -n "$IP" ] || { echo 'IP público não encontrado'; exit 1; }
rm -rf /opt/andromeda && git clone --depth 1 https://github.com/witterveloso/andromedalivecam.git /opt/andromeda
cd /opt/andromeda/cloud/rede && ./instalar-oracle.sh "$IP"
echo "== Pronto: https://$IP/cam/"
