"""Relatório do contador de uso do servidor Andrômeda: por mês e por mesa, quanto passou pela retransmissão.

Uso, no servidor:  sudo python3 andromedalivecam/cloud/uso.py            (todos os meses)
                   sudo python3 andromedalivecam/cloud/uso.py 2026-12    (só um mês)
Só conta as câmeras que precisaram da retransmissão (5G com CGNAT, Wi-Fi que bloqueia). As que ligam direto na mesa
não passam pelo servidor e não aparecem aqui.
"""
import json,sys
from pathlib import Path
from collections import defaultdict
arquivo=Path(__file__).resolve().parent/'uso'/'uso.jsonl'
filtro=sys.argv[1] if len(sys.argv)>1 else ''
tot=defaultdict(lambda:{'sessoes':0,'segundos':0,'bytes':0,'tcp':0})
try: linhas=arquivo.read_text().splitlines()
except FileNotFoundError: sys.exit('Ainda não há uso registrado ('+str(arquivo)+').')
for l in linhas:
 try: r=json.loads(l)
 except ValueError: continue
 mes=str(r.get('inicio',''))[:7]
 if filtro and mes!=filtro: continue
 t=tot[(mes,r.get('mesa','?'))]
 t['sessoes']+=1; t['segundos']+=int(r.get('segundos',0)); t['bytes']+=int(r.get('bytesEntrada',0))+int(r.get('bytesSaida',0))
 if r.get('via')=='tcp': t['tcp']+=1
if not tot: sys.exit('Nenhum uso no período.')
print(f"{'Mês':8} {'Mesa':20} {'Sessões':>8} {'Horas':>8} {'GB':>9} {'Pelo TCP':>9}")
for (mes,mesa),t in sorted(tot.items()):
 print(f"{mes:8} {mesa[:20]:20} {t['sessoes']:>8} {t['segundos']/3600:>8.1f} {t['bytes']/1e9:>9.2f} {t['tcp']:>9}")
gb=sum(t['bytes'] for t in tot.values())/1e9
print(f"\nTotal: {gb:.2f} GB pela retransmissão.")
