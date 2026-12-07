#!/usr/bin/env bash
# Andrômeda: instala o servidor das câmeras (ponto de encontro + retransmissão + HTTPS) num servidor Ubuntu na nuvem.
# Feito para a Oracle Cloud (grátis, São Paulo), funciona também em Vultr, Hostinger VPS, Magalu Cloud, AWS etc.
# Uso, no servidor:
#   git clone https://github.com/witterveloso/andromedalivecam.git
#   sudo bash andromedalivecam/cloud/instalar-servidor.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo 'Rode com sudo: sudo bash andromedalivecam/cloud/instalar-servidor.sh'; exit 1; }
cd "$(dirname "$0")"
export DEBIAN_FRONTEND=noninteractive

echo '== 1/4 Instalando Docker'
apt-get update -y -q
apt-get install -y -q docker.io python3 curl iptables >/dev/null
apt-get install -y -q docker-compose-v2 >/dev/null 2>&1 || apt-get install -y -q docker-compose-plugin >/dev/null
systemctl enable --now docker >/dev/null

echo '== 2/4 Liberando as portas no sistema'
# A Oracle bloqueia tudo no próprio Ubuntu (além do painel). Abre só o que o Andrômeda usa:
# 80/443 TCP (HTTPS e certificado), 3478 UDP/TCP (retransmissão) e 32768-60999 UDP (caminho da imagem).
abrir() { iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p "$1" --dport "$2" -j ACCEPT; }
abrir tcp 80; abrir tcp 443; abrir tcp 3478; abrir udp 3478; abrir udp 32768:60999
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q 'Status: active'; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 3478 >/dev/null; ufw allow 32768:60999/udp >/dev/null
fi
if ! command -v netfilter-persistent >/dev/null; then
  echo 'iptables-persistent iptables-persistent/autosave_v4 boolean true' | debconf-set-selections
  echo 'iptables-persistent iptables-persistent/autosave_v6 boolean true' | debconf-set-selections
  apt-get install -y -q iptables-persistent >/dev/null
fi
netfilter-persistent save >/dev/null 2>&1 || true

echo '== 3/4 Configuração (domínio e IP)'
if [[ ! -f .env ]]; then python3 configure.py; fi
DOM=$(grep '^CAM_DOMAIN=' .env | cut -d= -f2); IP=$(grep '^PUBLIC_IP=' .env | cut -d= -f2)
VISTO=$(getent ahostsv4 "$DOM" 2>/dev/null | awk 'NR==1{print $1}')
if [[ "$VISTO" != "$IP" ]]; then
  echo "ATENÇÃO: o domínio $DOM ainda não aponta para $IP (aponta para: ${VISTO:-nada})."
  echo "No registro.br, crie o registro A '$DOM' -> $IP. O HTTPS só fica pronto depois disso (pode levar alguns minutos)."
fi

echo '== 4/4 Subindo os serviços'
# Pasta do contador de uso (o serviço roda como o usuário 1000 dentro do contêiner).
mkdir -p uso && chown 1000:1000 uso && chmod 750 uso
docker compose up -d --build
sleep 5
if curl -fsS http://127.0.0.1:8090/health >/dev/null; then echo 'Servidor Andrômeda no ar.'; else echo 'Os serviços ainda estão subindo. Confira: sudo docker compose -f '"$PWD"'/compose.yaml ps'; fi
cat <<EOF

PRONTO. Falta levar a configuração para a mesa:
  1) Aqui no servidor, mostre o arquivo:   sudo cat $PWD/mesa-cloud.env
  2) No computador da mesa, abra a pasta  %APPDATA%\\Andromeda Live\\  (cole na barra do Explorador de Arquivos)
  3) Crie ali um arquivo chamado  mesa-cloud.env  com exatamente o conteúdo mostrado e reabra o Andrômeda Live.
Esse arquivo tem senhas: não envie a ninguém, nem por chat.

Uso por mesa (sessões, horas e GB pela retransmissão), por mês:  sudo python3 $PWD/uso.py

No painel da Oracle (Networking > Virtual Cloud Networks > sua rede > Security Lists > Default), adicione as regras de entrada:
  TCP 80, TCP 443, TCP 3478, UDP 3478 e UDP 32768-60999, origem 0.0.0.0/0.
EOF
