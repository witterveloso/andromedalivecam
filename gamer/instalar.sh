#!/usr/bin/env bash
# Andrômeda Gamer: instala (ou atualiza) o Gamer no servidor que já roda a Andrômeda Cam. Pode rodar de novo sem perder nada.
# Uso, no servidor:
#   sudo git -C /root/andromedalivecam pull --ff-only
#   sudo bash /root/andromedalivecam/gamer/instalar.sh
# Para tirar o Gamer do ar:  sudo bash /root/andromedalivecam/gamer/instalar.sh --remover
#
# Não altera nenhum arquivo do servidor das câmeras: o endereço do Gamer entra por cloud/compose.override.yaml (criado aqui, fora
# do git), que o Docker Compose soma sozinho ao cloud/compose.yaml. Se a página da câmera não voltar, tudo é desfeito.
# Sem perguntas: GAMER_DOMINIO=... GAMER_CODIGO=... antes do comando.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode com sudo: sudo bash $0"; exit 1; }
AQUI=$(cd "$(dirname "$0")" && pwd); NUVEM=$(cd "$AQUI/../cloud" && pwd)
AMB="$AQUI/.env"; EXTRA="$NUVEM/compose.override.yaml"; MARCA='# Criado por gamer/instalar.sh'
parar() { echo "ERRO: $*" >&2; exit 1; }
ler() { [ -f "$1" ] && sed -n "s/^$2=//p" "$1" | head -n1 | tr -d '\r' || true; }
nuvem() { (cd "$NUVEM" && docker compose "$@"); }
jogo() { docker compose -f "$AQUI/compose.yaml" --env-file "$AMB" "$@"; }

command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || parar 'o Docker não está instalado. Instale antes o servidor das câmeras: cloud/instalar-servidor.sh'
[ -f "$NUVEM/.env" ] || parar 'não achei cloud/.env. Instale antes o servidor das câmeras: cloud/instalar-servidor.sh'
if [ -f "$EXTRA" ] && ! head -n1 "$EXTRA" | grep -qF "$MARCA"; then parar "$EXTRA já existe e não foi criado por este instalador. Nada foi alterado."; fi

CAM=$(ler "$NUVEM/.env" CAM_DOMAIN); IP=$(ler "$NUVEM/.env" PUBLIC_IP); TURN=$(ler "$NUVEM/.env" TURN_HOST); SEGREDO=$(ler "$NUVEM/.env" TURN_SECRET)
[ -n "$CAM" ] && [ -n "$TURN" ] && [ "${#SEGREDO}" -ge 32 ] || parar 'cloud/.env está incompleto (CAM_DOMAIN, TURN_HOST ou TURN_SECRET).'

# O endereço responde neste servidor? (a própria máquina; o certificado é conferido à parte, no fim)
responde() { curl -ksS -m 5 -o /dev/null -w '%{http_code}' --resolve "$1:443:127.0.0.1" "https://$1$2" 2>/dev/null | grep -qx 200; }
esperar() { local n=$1; shift; for _ in $(seq 1 "$n"); do if "$@"; then return 0; fi; sleep 1; done; return 1; }

if [ "${1:-}" = --remover ]; then
  if [ -f "$EXTRA" ]; then rm -f "$EXTRA"; nuvem up -d --no-deps https; fi
  if [ -f "$AMB" ]; then jogo down; fi
  echo 'Andrômeda Gamer fora do ar. As salas e o gamer/.env ficaram guardados; rode o instalador para voltar.'; exit 0
fi

echo '== 1/4 Configuração'
perguntar() { local r=''; if [ -r /dev/tty ] && { : >/dev/tty; } 2>/dev/null; then read -r -p "$1" r </dev/tty || true; fi; printf '%s' "$r"; }
DOM=${GAMER_DOMINIO:-$(ler "$AMB" GAMER_DOMINIO)}
if [ -z "$DOM" ]; then SUG="gamer.${CAM#cam.}"; DOM=$(perguntar "Endereço do Gamer (Enter = $SUG): "); DOM=${DOM:-$SUG}; fi
DOM=${DOM,,}
[[ "$DOM" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] && [ "$DOM" != "$CAM" ] || parar "endereço inválido: $DOM"
CODIGO=${GAMER_CODIGO:-$(ler "$AMB" GAMER_CODIGO)}
if [ -z "$CODIGO" ]; then
  CODIGO=$(perguntar 'Código para criar salas (6 ou mais letras e números; Enter = criar um para você): ')
  CODIGO=${CODIGO:-$(od -An -N5 -tx1 /dev/urandom | tr -d ' \n')}
fi
[[ "$CODIGO" =~ ^[A-Za-z0-9_-]{6,64}$ ]] || parar 'o código aceita de 6 a 64 letras (sem acento), números, - e _.'
LIVES=${GAMER_LIVES:-$(ler "$AMB" GAMER_LIVES)}; LIVES=${LIVES:-2}
[[ "$LIVES" =~ ^[0-9]{1,2}$ ]] || parar 'GAMER_LIVES deve ser um número.'
# Só a rede interna do Docker alcança o Gamer; de fora, apenas pelo HTTPS.
PONTE=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
[ -n "$PONTE" ] || parar 'não achei o endereço da rede do Docker.'
(umask 077; printf '%s\n' "GAMER_DOMINIO=$DOM" "GAMER_CODIGO=$CODIGO" "GAMER_LIVES=$LIVES" "GAMER_HOST=$PONTE" "TURN_HOST=$TURN" "TURN_SECRET=$SEGREDO" >"$AMB.novo"); mv "$AMB.novo" "$AMB"
VISTO=$(getent ahostsv4 "$DOM" 2>/dev/null | awk 'NR==1{print $1}' || true)
if [ "$VISTO" != "$IP" ]; then echo "ATENÇÃO: $DOM ainda não aponta para $IP (aponta para: ${VISTO:-nada}). O HTTPS só fica pronto depois disso."; fi

echo '== 2/4 Construindo e subindo o Gamer (alguns minutos na primeira vez)'
jogo up -d --build
esperar 40 curl -fsS -m 3 -o /dev/null "http://$PONTE:3190/health" 2>/dev/null || { jogo logs --tail=20; parar 'o Gamer não respondeu. O servidor das câmeras não foi alterado.'; }

echo '== 3/4 Ligando o endereço (a câmera pisca por alguns segundos na primeira vez)'
ANTES=nao; if responde "$CAM" /; then ANTES=sim; fi
COPIA=''; if [ -f "$EXTRA" ]; then COPIA=$(mktemp); cp "$EXTRA" "$COPIA"; fi
desfazer() {
  if [ -n "$COPIA" ]; then cp "$COPIA" "$EXTRA"; else rm -f "$EXTRA"; fi
  nuvem up -d --no-deps https || true
}
cat >"$EXTRA" <<YAML
$MARCA. Não edite; para desfazer: sudo bash gamer/instalar.sh --remover
services:
  https:
    environment:
      GAMER_DOMAIN: "$DOM"
    volumes:
      - ../gamer/Caddyfile:/etc/caddy/Caddyfile:ro
      - ./Caddyfile:/etc/caddy/cam.caddyfile:ro
YAML
# Confere a configuração antes de mexer no que está no ar.
if ! nuvem run --rm --no-deps -T https caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/andromeda-caddy.log 2>&1 </dev/null; then
  tail -n 5 /tmp/andromeda-caddy.log; if [ -n "$COPIA" ]; then cp "$COPIA" "$EXTRA"; else rm -f "$EXTRA"; fi
  parar 'a configuração do endereço não passou na conferência. O servidor das câmeras não foi alterado.'
fi
nuvem up -d --no-deps https || { desfazer; parar 'o HTTPS não subiu. Voltei à configuração anterior.'; }
if [ "$ANTES" = sim ] && ! esperar 40 responde "$CAM" /; then desfazer; parar 'a página da câmera não voltou. Desfiz a mudança; o Gamer não ficou no ar.'; fi

echo '== 4/4 Conferindo'
interno() { nuvem exec -T https wget -q -T 3 -O /dev/null http://host.docker.internal:3190/health </dev/null 2>/dev/null; }
if ! esperar 5 interno; then
  # A Oracle bloqueia no próprio Ubuntu: libera a porta só para as redes internas do Docker.
  iptables -C INPUT -s 172.16.0.0/12 -p tcp --dport 3190 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -s 172.16.0.0/12 -p tcp --dport 3190 -j ACCEPT
  netfilter-persistent save >/dev/null 2>&1 || true
  esperar 5 interno || parar 'o HTTPS não alcança o Gamer (firewall do servidor). A câmera continua no ar.'
fi
if esperar "${GAMER_ESPERA:-60}" curl -fsS -m 5 -o /dev/null --resolve "$DOM:443:127.0.0.1" "https://$DOM/health" 2>/dev/null; then echo 'Andrômeda Gamer no ar, com HTTPS.'
else echo "O Gamer está rodando, mas o certificado HTTPS de $DOM ainda não ficou pronto. Confira o DNS e abra o endereço em alguns minutos."; fi
cat <<FIM

  Endereço:                https://$DOM
  Código para criar salas: $CODIGO   (convidados entram só pelo link)
  Trocar o código:         sudo GAMER_CODIGO=novo-codigo bash $AQUI/instalar.sh
  Tirar do ar:             sudo bash $AQUI/instalar.sh --remover
FIM
