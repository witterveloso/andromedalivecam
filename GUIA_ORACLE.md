# Servidor Andrômeda na Oracle Cloud (grátis) — reserva das câmeras

O caminho principal das câmeras é **direto pelo 5G** até a mesa:
- mesmo Wi-Fi;
- roteador que abre as portas sozinho;
- IPv6.

O Servidor Andrômeda na Oracle fica **de reserva**: só entra quando o caminho direto não existe. A mesa decide sozinha.

Tempo: cerca de 20 minutos, uma vez só. Não precisa comprar domínio.

## 1. Criar a conta (grátis)
1. Acesse **cloud.oracle.com** e clique em **Sign Up** (cadastrar).
2. **Home Region** (região principal): escolha **Brazil East (São Paulo)**. Não dá para trocar depois.
3. A Oracle pede um cartão de crédito **só para verificação**. O plano "Always Free" não cobra, desde que você não converta a conta para paga.

## 2. Criar a máquina
1. No painel: **Menu → Compute → Instances → Create instance**.
2. **Image (imagem):** **Canonical Ubuntu 24.04**.
3. **Shape (tamanho):** **Ampere → VM.Standard.A1.Flex**, com **2 OCPUs e 12 GB** de memória. Fica dentro do grátis.
4. **Add SSH keys (chave de acesso):** marque **Generate a key pair for me** e clique em **Save private key**. Guarde o arquivo (ex.: `ssh-key.key`).
5. Clique em **Create**. Quando ficar verde (**Running**), anote o **Public IP address** (ex.: `150.230.10.20`).

## 3. Liberar as portas no painel da Oracle
1. Na página da máquina, clique na **Subnet**, depois na **Default Security List** e em **Add Ingress Rules**.
2. Adicione estas regras, todas com **Source CIDR** `0.0.0.0/0`:

| Protocolo | Porta |
|---|---|
| TCP | 80 |
| TCP | 443 |
| TCP | 3478 |
| UDP | 3478 |
| UDP | 32768-60999 |

## 4. Instalar o Servidor Andrômeda
1. No Windows, abra o **PowerShell** na pasta onde salvou a chave e entre na máquina. Troque pelo seu IP:
   ```
   ssh -i ssh-key.key ubuntu@150.230.10.20
   ```
   Na primeira vez, responda `yes`.
2. Já dentro da máquina, rode (troque o IP no fim):
   ```
   sudo apt-get update && sudo apt-get install -y git
   git clone https://github.com/witterveloso/andromedalivecam.git
   cd andromedalivecam/cloud/rede
   sudo ./instalar-oracle.sh 150.230.10.20
   ```
3. O instalador:
   - instala o Docker;
   - libera o firewall interno da máquina (as imagens da Oracle vêm fechadas);
   - sobe o servidor;
   - pede o certificado HTTPS gratuito para o IP, renovado sozinho.

   No fim ele mostra:
   ```
   Endereço para gravar no programa (rede-padrao.json):
     { "url": "https://150.230.10.20" }
   ```
4. **Me mande esse endereço.** Eu gravo no programa e publico a versão seguinte. A partir dela, todas as mesas usam o servidor de reserva sozinhas, sem chave e sem configurar nada.

## Conferir se está no ar
- No navegador do celular: `https://SEU-IP/cam/` deve abrir a página do Andrômeda Cam, **sem aviso de segurança**.
- Na máquina: `curl -s https://SEU-IP/health`.

## Segurança
- O servidor não guarda imagem nenhuma: só repassa vídeo quando o caminho direto não existe.
- Ele só repassa para mesas e câmeras conectadas a ele. Ninguém de fora consegue usá-lo de graça.
- O segredo da retransmissão fica só no servidor (arquivo `.env`). Ele **não** vai no instalador da mesa.
