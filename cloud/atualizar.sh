#!/usr/bin/env bash
# Andrômeda: atualiza o servidor das câmeras para a versão mais nova do GitHub (página da câmera, ponto de encontro,
# retransmissão e distribuidor). As senhas (.env, mesa-cloud.env) e o contador de uso ficam como estão.
# Uso, no servidor:  sudo bash /root/andromedalivecam/cloud/atualizar.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo 'Rode com sudo: sudo bash '"$0"; exit 1; }
cd "$(dirname "$0")"
git -C .. pull --ff-only
mkdir -p uso && chown 1000:1000 uso
docker compose up -d --build --remove-orphans
# O Caddyfile entra no contêiner como arquivo avulso: depois do git pull ele só vale quando o contêiner do HTTPS é recriado.
docker compose up -d --force-recreate --no-deps https
sleep 5
if curl -fsS http://127.0.0.1:8090/health >/dev/null; then echo "Servidor Andrômeda atualizado: $(git -C .. log -1 --format='%h %s')"; else echo 'Os serviços ainda estão subindo. Confira: docker compose ps'; fi
