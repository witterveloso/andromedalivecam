"""Run ON THE LINUX VPS: generates private runtime config, never commits secrets."""
from pathlib import Path
import secrets,re,ipaddress,os
from urllib.parse import urlsplit
root=Path(__file__).resolve().parent
if any((root/name).exists() for name in ['.env','mesa-cloud.env']): raise SystemExit('Configuração já existe. Faça backup e revise antes de recriar.')
domain=input('Domínio do servidor (ponto de encontro do PONTO), sem https://: ').strip()
turn=input('Domínio TURN, sem protocolo: ').strip()
ip=input('IPv4 público do VPS (diretamente atribuído à interface): ').strip()
for host in [domain,turn]:
 if not re.fullmatch(r'(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?',host):raise SystemExit('Domínio inválido')
if not ipaddress.IPv4Address(ip).is_global:raise SystemExit('Informe um IPv4 público')
secret=secrets.token_hex(32)
# Distribuidor Andrômeda (0.46): senha própria, separada da do TURN.
dist=secrets.token_hex(32)
files={'.env':f'CAM_DOMAIN={domain}\nTURN_HOST={turn}\nPUBLIC_IP={ip}\nTURN_SECRET={secret}\nDISTRIBUIDOR_TOKEN={dist}\n',
 'mesa-cloud.env':f'ANDROMEDA_RELAY_URLS=wss://{domain}/mqtt\nANDROMEDA_TURN_URLS=turn:{turn}:3478?transport=udp,turn:{turn}:3478?transport=tcp\nANDROMEDA_TURN_SECRET={secret}\nANDROMEDA_DISTRIBUIDOR_URL=wss://{domain}/distribuir\nANDROMEDA_DISTRIBUIDOR_TOKEN={dist}\n'}
for name,content in files.items():
 path=root/name;fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
 with os.fdopen(fd,'w') as out:out.write(content)
print('Configurações criadas. Transfira mesa-cloud.env com segurança para a pasta da mesa. Não envie esse arquivo a ninguém.')
