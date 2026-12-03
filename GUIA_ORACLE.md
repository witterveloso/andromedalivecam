# Servidor Andrômeda na Oracle Cloud (grátis) — só cliques, sem digitar comando

O servidor é a peça escondida que faz a câmera chegar na mesa em **qualquer rede**:
- a mesa pode estar em Wi-Fi, cabo ou 5G, com roteador fechado ou com dois roteadores;
- quando a rede deixa, a imagem vai direto do celular para a mesa;
- o servidor só entra quando a rede bloqueia.

O operador nunca vê nada disso.

Tempo: cerca de 15 minutos de cliques, uma vez só.

## 1. Criar a conta (grátis)
1. Acesse **cloud.oracle.com** e clique em **Sign Up** (cadastrar).
2. Em **Home Region** (região principal), escolha **Brazil East (São Paulo)**.
3. A Oracle pede um cartão de crédito **só para verificação**. O plano "Always Free" não cobra, desde que você não converta a conta para paga.

## 2. Criar a máquina (ela se instala sozinha)
1. Abra **Menu → Compute → Instances → Create instance**.
2. **Image (imagem):** clique em **Change image** e escolha **Canonical Ubuntu 24.04**.
3. **Shape (tamanho):** clique em **Change shape → Ampere → VM.Standard.A1.Flex** e ajuste para **2 OCPUs** e **12 GB**. Fica dentro do grátis.
4. **Add SSH keys (chaves de acesso):** escolha **No SSH keys**. Você não vai precisar entrar na máquina.
5. Clique em **Show advanced options → Management** e marque **Paste cloud-init script** (colar script de inicialização).
6. Abra este endereço, selecione tudo (Ctrl+A), copie e cole no quadro:
   **https://raw.githubusercontent.com/witterveloso/andromedalivecam/main/cloud/rede/oracle-inicializacao.sh**
7. Clique em **Create**. Quando ficar verde (**Running**), anote o **Public IP address** (ex.: `150.230.10.20`).

## 3. Liberar as portas (painel da Oracle)
1. Na página da máquina, clique na **Subnet** (sub-rede).
2. Clique em **Default Security List** e depois em **Add Ingress Rules** (regras de entrada).
3. Adicione estas regras, todas com **Source CIDR** `0.0.0.0/0`:

| IP Protocol | Destination Port Range |
|---|---|
| TCP | 80 |
| TCP | 443 |
| TCP | 3478 |
| UDP | 3478 |
| UDP | 32768-60999 |

A ordem não importa: se você liberar as portas depois de a máquina ligar, ela tenta de novo sozinha a cada minuto, por até 3 horas.

## 4. Conferir e me mandar o IP
1. Uns 10 minutos depois de liberar as portas, abra no celular **https://SEU-IP/cam/**.
2. Deve aparecer a página do Andrômeda Cam, **sem aviso de segurança**.
3. **Me mande o IP.** Eu gravo no programa e publico a versão seguinte. A partir dela, todas as mesas usam o servidor sozinhas, sem chave e sem configurar nada.

## Se a página não abrir em 30 minutos
- Confira as 5 regras do passo 3.
- Se estiverem certas, me mande um print da página da máquina na Oracle (com o IP e o estado "Running").

## Segurança
- O servidor não guarda imagem: só repassa vídeo quando o caminho direto não existe.
- Ele só repassa para mesas e câmeras conectadas a ele; ninguém de fora consegue usá-lo de graça.
- O segredo da retransmissão é gerado na própria máquina e **não** vai no instalador da mesa.
- O instalador consulta `checkip.amazonaws.com` uma única vez, só para saber o IP público da máquina. Esse serviço não participa do caminho das câmeras.
