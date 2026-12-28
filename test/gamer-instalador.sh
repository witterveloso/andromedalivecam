#!/usr/bin/env bash
# Instalador do Andrômeda Gamer com Docker e Caddy de verdade, numa cópia do repositório: instala, atualiza, recusa configuração
# ruim sem tocar na câmera, desfaz quando a câmera não volta e remove. Uso (Linux, root, portas 80/443 livres): bash test/gamer-instalador.sh
set -euo pipefail
RAIZ=$(cd "$(dirname "$0")/.." && pwd); T=$(mktemp -d); R="$T/repo"; S="$T/saida.log"
mkdir "$R"; (cd "$RAIZ" && git ls-files -co --exclude-standard | tar cf - -T -) | tar xf - -C "$R"
limpar() { c=$?; [ $c = 0 ] || { echo "--- saída do instalador"; tail -n 40 "$S" || true; }; bash "$R/gamer/instalar.sh" --remover >/dev/null 2>&1 || true
  (cd "$R/cloud" && docker compose down -v >/dev/null 2>&1) || true; docker volume rm andromeda-gamer_gamer_dados >/dev/null 2>&1 || true; rm -rf "$T"; exit $c; }
trap limpar EXIT
abre() { curl -ksS -m 5 --resolve "$1:443:127.0.0.1" "https://$1$2"; }
ok() { echo "ok - $1"; }

# Servidor das câmeras já instalado (nomes .localhost: o Caddy faz o certificado sozinho, sem internet).
printf '%s\n' CAM_DOMAIN=cam.localhost TURN_HOST=cam.localhost PUBLIC_IP=127.0.0.1 "TURN_SECRET=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" DISTRIBUIDOR_TOKEN=teste >"$R/cloud/.env"
sed -i '1i name: gamer-teste-nuvem' "$R/cloud/compose.yaml" # nome próprio: nunca encosta num servidor de verdade
(cd "$R/cloud" && docker compose up -d --no-deps https)
for _ in $(seq 1 30); do abre cam.localhost / >/dev/null 2>&1 && break; sleep 1; done
abre cam.localhost / >"$T/cam.html"; ORIGINAL=$(cat "$R/cloud/Caddyfile" "$R/cloud/compose.yaml" "$R/cloud/.env" | sha256sum)
instalar() { GAMER_ESPERA=2 GAMER_DOMINIO=gamer.localhost bash "$R/gamer/instalar.sh" "$@" >"$S" 2>&1 </dev/null; }
quieta() { [ ! -e "$R/cloud/compose.override.yaml" ] && abre cam.localhost / | cmp - "$T/cam.html"; }

# 1. Configuração ruim (endereço repetido): recusa antes de mexer no que está no ar.
cp "$R/gamer/Caddyfile" "$T/gamer.caddy"; printf 'cam.localhost {\n}\n' >>"$R/gamer/Caddyfile"
ID=$(cd "$R/cloud" && docker compose ps -q https)
if GAMER_CODIGO=codigo-1 instalar; then echo 'devia recusar'; exit 1; fi
grep -q 'não passou na conferência' "$S"; quieta; [ "$ID" = "$(cd "$R/cloud" && docker compose ps -q https)" ]; ok 'configuração ruim é recusada e a câmera nem reinicia'

# 2. Configuração válida que tira a câmera do ar: desfaz.
sed 's/^import .*/cam.localhost {\n\trespond 503\n}/' "$T/gamer.caddy" >"$R/gamer/Caddyfile"
if instalar; then echo 'devia desfazer'; exit 1; fi
grep -q 'Desfiz a mudança' "$S"; for _ in $(seq 1 20); do quieta && break; sleep 1; done; quieta; ok 'câmera que não volta: a mudança é desfeita'
cp "$T/gamer.caddy" "$R/gamer/Caddyfile"

# 3. Instalação.
instalar; abre cam.localhost / | cmp - "$T/cam.html"
abre gamer.localhost /health | grep -q '"ok":true'; abre gamer.localhost / | grep -q 'Andrômeda Gamer'; ok 'Gamer e câmera no ar, cada um no seu endereço'
grep -qx GAMER_CODIGO=codigo-1 "$R/gamer/.env"; [ "$(stat -c %a "$R/gamer/.env")" = 600 ]
[ "$ORIGINAL" = "$(cat "$R/cloud/Caddyfile" "$R/cloud/compose.yaml" "$R/cloud/.env" | sha256sum)" ]; ok 'nenhum arquivo do servidor das câmeras mudou'
curl -sS -m 3 http://127.0.0.1:3190/health >/dev/null 2>&1 && { echo 'porta 3190 exposta'; exit 1; }; ok 'a porta do Gamer só abre na rede interna do Docker'
(cd "$R" && docker compose -f gamer/compose.yaml --env-file gamer/.env exec -T gamer sh -c 'test -f gamer/server.cjs && ! test -e gamer/.env' </dev/null); ok 'as senhas não entram na imagem'
criar() { curl -ksS -m 5 -o "$T/sala.json" -w '%{http_code}' --resolve gamer.localhost:443:127.0.0.1 -H 'Origin: https://gamer.localhost' -d "{\"nome\":\"Teste\",\"codigo\":\"$1\"}" https://gamer.localhost/api/salas; }
[ "$(criar errado)" = 403 ]; [ "$(criar codigo-1)" = 201 ]; ok 'criar sala pede o código'
[ "$(curl -ksS -m 5 --http1.1 -o /dev/null -w '%{http_code}' --resolve gamer.localhost:443:127.0.0.1 -H 'Origin: https://gamer.localhost' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' https://gamer.localhost/ws || true)" = 101 ]; ok 'a conversa da sala passa pelo HTTPS'

# 4. Rodar de novo com outro código: atualiza sem reiniciar a câmera e sem perder salas.
ID=$(cd "$R/cloud" && docker compose ps -q https); SALA=$(sed 's/.*"id":"\([^"]*\)".*/\1/' "$T/sala.json")
GAMER_CODIGO=codigo-2 instalar; [ "$(criar codigo-1)" = 403 ]; [ "$(criar codigo-2)" = 201 ]
[ "$ID" = "$(cd "$R/cloud" && docker compose ps -q https)" ]; abre gamer.localhost "/api/salas/$SALA" | grep -q Teste; ok 'atualizar troca o código, guarda as salas e não reinicia a câmera'

# 5. Remover.
bash "$R/gamer/instalar.sh" --remover >"$S" 2>&1; for _ in $(seq 1 20); do quieta 2>/dev/null && break; sleep 1; done
quieta; if abre gamer.localhost /health >/dev/null 2>&1; then echo 'Gamer ainda responde'; exit 1; fi; ok 'remover tira o Gamer e deixa a câmera como estava'
