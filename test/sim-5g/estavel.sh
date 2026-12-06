#!/bin/bash
# 0.46.1: a câmera no 5G CONECTA e precisa SEGURAR a conexão. Celular atrás do CGNAT com envio limitado e fila funda (como o 5G
# com sinal fraco: poucos Mbit/s de subida e até 1 s de fila na operadora), mesa com UPnP (ligação pela retransmissão da mesa).
# Uso: sudo UPLINK=2mbit FILA=1000ms SEGURA_S=60 ./estavel.sh
D=$(cd $(dirname $0) && pwd); $D/net.sh >/dev/null
ip netns exec rphone tc qdisc add dev w1 root tbf rate ${UPLINK:-2mbit} burst 32kbit latency ${FILA:-1000ms}
(unset HTTPS_PROXY HTTP_PROXY; ip netns exec rdesk node $D/igd.cjs > $D/igd.log 2>&1 &); sleep 0.5
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NO_PROXY no_proxy; cd "$D/../.."; rm -f $D/invite.txt $D/done
[ -f $D/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -keyout $D/key.pem -out $D/cert.pem -days 30 -subj "/CN=203.0.113.5" -addext "subjectAltName=IP:203.0.113.5" 2>/dev/null
ip netns exec inet node $D/inet.cjs > $D/inet.log 2>&1 & I=$!; sleep 1.5
ip netns exec phone env SEGURA=1 CAM_Y4M=$CAM_Y4M node $D/phone.cjs > $D/phone.log 2>&1 & P=$!
ip netns exec desk node $D/desk-estavel.cjs > $D/desk.log 2>&1; R=$?; touch $D/done; wait $P; kill $I; pkill -f "$D/igd.cjs" 2>/dev/null
grep -E "^\[mesa\]|ERRO|FALHOU" $D/desk.log | cut -c1-400; grep -E "^\[cam\]|ERRO|FALHOU" $D/phone.log | tail -4 | cut -c1-400
exit $R
