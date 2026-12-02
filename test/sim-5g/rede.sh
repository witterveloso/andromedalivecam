#!/bin/bash
# Rede Andrômeda (0.38): mesa atrás de roteador SEM UPnP + celular no 5G (CGNAT). A mesa só recebe a chave da Rede Andrômeda.
# ./rede.sh padrao: servidor padrão embutido (como o vMix Call), sem chave na mesa.
# ./rede.sh wifi: o celular no mesmo Wi-Fi da mesa (a imagem deve ir direto, sem passar pelo servidor).
# Esperado: o vídeo chega (pelo Servidor Andrômeda), sem abrir porta nenhuma no roteador.
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NO_PROXY no_proxy; D=$(cd $(dirname $0) && pwd); cd "$D/../.."
$D/net.sh >/dev/null
if [ "$1" = wifi ]; then # celular no mesmo Wi-Fi da mesa (192.168.1.20)
  ip -n phone link del p0; ip -n rdesk link add lan0 type bridge; ip -n rdesk link set lan0 up
  ip -n rdesk addr del 192.168.1.1/24 dev l0; ip -n rdesk link set l0 master lan0; ip -n rdesk addr add 192.168.1.1/24 dev lan0
  ip link add l2 netns rdesk type veth peer name p0 netns phone; ip -n rdesk link set l2 master lan0; ip -n rdesk link set l2 up
  ip -n phone addr add 192.168.1.20/24 dev p0; ip -n phone link set p0 up; ip -n phone route add default via 192.168.1.1
fi
rm -f $D/invite.txt $D/done
[ -f $D/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -keyout $D/key.pem -out $D/cert.pem -days 30 -subj "/CN=203.0.113.5" -addext "subjectAltName=IP:203.0.113.5" 2>/dev/null
export TURN_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
if [ "$1" = padrao ]; then export ANDROMEDA_REDE_URL=https://203.0.113.5:8443 # servidor padrão embutido: a mesa NÃO recebe chave nem segredo
else export ANDROMEDA_REDE_KEY=$(node -e "console.log(require('./rede-chave.cjs').encode({url:'https://203.0.113.5:8443',secret:process.env.TURN_SECRET,turn:'203.0.113.5:3478'}))"); fi
export SIM_REDE=1
ip netns exec inet node $D/inet-rede.cjs > $D/inet.log 2>&1 & I=$!; sleep 1.5
ip netns exec phone node $D/phone.cjs > $D/phone.log 2>&1 & P=$!
NODE_EXTRA_CA_CERTS=$D/cert.pem ip netns exec desk node $D/desk.cjs > $D/desk.log 2>&1; touch $D/done; wait $P; kill $I
grep -E "^\[mesa\]|ERRO|FALHOU" $D/desk.log | cut -c1-700; grep -E "^\[cam\]|ERRO|FALHOU" $D/phone.log | tail -3 | cut -c1-500
