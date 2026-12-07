"""Run ON THE LINUX VPS: generates private runtime config, never commits secrets."""
from pathlib import Path
import secrets,re,ipaddress,os,urllib.request
root=Path(__file__).resolve().parent
if any((root/name).exists() for name in ['.env','mesa-cloud.env']): raise SystemExit('Configuração já existe. Faça backup e revise antes de recriar.')
# Sem perguntas (instalação automática pelo painel do provedor): ANDROMEDA_DOMINIO e, opcional, ANDROMEDA_IP.
auto=os.environ.get('ANDROMEDA_DOMINIO','').strip().lower()
ask=(lambda q:'') if auto else input
domain=auto or ask('Endereço do servidor, sem https:// (ex.: cam.andromedalive.com.br): ').strip().lower()
turn=ask('Endereço da retransmissão (Enter = o mesmo de cima): ').strip().lower() or domain
# IP público: sugerido automaticamente. Na Oracle/AWS o IP público não fica na placa de rede do servidor (NAT 1:1),
# e tudo bem: a retransmissão escuta em todos os endereços e anuncia o IP público.
guess=''
try: guess=urllib.request.urlopen('https://api.ipify.org',timeout=5).read().decode().strip()
except Exception: pass
ip=os.environ.get('ANDROMEDA_IP','').strip() or ask('IPv4 público do servidor'+(f' (Enter = {guess})' if guess else '')+': ').strip() or guess
for host in [domain,turn]:
 if not re.fullmatch(r'(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?',host):raise SystemExit('Domínio inválido')
if not ipaddress.IPv4Address(ip).is_global:raise SystemExit('Informe um IPv4 público')
secret=secrets.token_hex(32)
# Distribuidor Andrômeda (0.46): senha própria, separada da do TURN.
dist=secrets.token_hex(32)
files={'.env':f'CAM_DOMAIN={domain}\nTURN_HOST={turn}\nPUBLIC_IP={ip}\nTURN_SECRET={secret}\nDISTRIBUIDOR_TOKEN={dist}\n',
 'mesa-cloud.env':f'ANDROMEDA_RELAY_URLS=wss://{domain}/mqtt\nANDROMEDA_TURN_URLS=turn:{turn}:3478?transport=udp,turn:{turn}:3478?transport=tcp\nANDROMEDA_TURN_SECRET={secret}\nANDROMEDA_DISTRIBUIDOR_URL=wss://{domain}/distribuir\nANDROMEDA_DISTRIBUIDOR_TOKEN={dist}\nANDROMEDA_MESA_ID=mesa-1\n'}
for name,content in files.items():
 path=root/name;fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
 with os.fdopen(fd,'w') as out:out.write(content)
print('Configurações criadas. Cada mesa ligada a este servidor pode ter o próprio nome em ANDROMEDA_MESA_ID (contador de uso).')
print('Leve mesa-cloud.env para a pasta da mesa. Não envie esse arquivo a ninguém.')
