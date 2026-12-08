# Servidor Andrômeda na Oracle Cloud (grátis) — câmera conectando no 5G, 4G e qualquer Wi-Fi

Com o servidor próprio, o celular e a mesa se encontram nele, e a imagem passa por ele quando a rede não deixa a ligação direta
(5G com CGNAT, Wi-Fi de empresa, operadora que bloqueia UDP). Testado numa rede simulada: mesa atrás de roteador sem porta
aberta e celular atrás de CGNAT simétrico, com e sem UDP bloqueado — a imagem chega em cerca de 2 s, em 1920×1080.

Você precisa de: um domínio (registro.br) e uma conta na Oracle Cloud. Tempo: cerca de 30 minutos.

## 1. Domínio (registro.br)

1. Compre `andromedalive.com.br` e escolha **"Utilizar os servidores DNS do Registro.br"**.
2. Depois de criar o servidor (passo 2), volte em **Editar zona** e crie:

   | Tipo | Nome | Valor |
   |---|---|---|
   | A | `cam` | IP público do servidor |

   O endereço do servidor fica `cam.andromedalive.com.br`.

## 2. Servidor na Oracle Cloud

1. Cadastro em cloud.oracle.com. **Home Region: Brazil East (Sao Paulo)** — não dá para trocar depois.
2. **Compute → Instances → Create instance**:
   - Image: **Ubuntu 24.04**.
   - Shape: **Ampere `VM.Standard.A1.Flex`**, 2 OCPU e 12 GB (dentro do grátis). Se der "out of capacity", tente mais tarde ou 1 OCPU / 6 GB.
   - SSH keys: **Generate a key pair** e baixe as duas chaves (guarde; não envie a ninguém).
3. Anote o **Public IP** da instância.
4. Portas no painel: **Networking → Virtual Cloud Networks → (sua rede) → Security Lists → Default Security List → Add Ingress Rules**,
   origem `0.0.0.0/0`:

   | Protocolo | Porta |
   |---|---|
   | TCP | 80 |
   | TCP | 443 |
   | TCP | 3478 |
   | UDP | 3478 |
   | UDP | 32768-60999 |

## 3. Instalar o Andrômeda no servidor

Entre no servidor pelo terminal. Jeito mais fácil, tudo pelo navegador:
1. No painel da Oracle, clique no ícone **Cloud Shell** (`>_`, no alto à direita). Ele abre um terminal.
2. No menu do Cloud Shell (engrenagem), **Upload** → envie a chave privada que você baixou (`ssh-key-....key`).
3. No Cloud Shell: `chmod 600 ssh-key-*.key` e depois `ssh -i ssh-key-*.key ubuntu@IP-DO-SERVIDOR` (responda `yes`).

(No Windows também dá pelo PowerShell: `ssh -i C:\caminho\ssh-key.key ubuntu@IP-DO-SERVIDOR`.)

Já dentro do servidor (o terminal mostra `ubuntu@...`), rode:

```sh
git clone https://github.com/witterveloso/andromedalivecam.git
sudo bash andromedalivecam/cloud/instalar-servidor.sh
```

Ele pergunta:
- **Endereço do servidor:** `cam.andromedalive.com.br`
- **Endereço da retransmissão:** Enter (o mesmo)
- **IPv4 público:** Enter (ele já sugere o IP do servidor; confira)

E instala tudo: Docker, portas do sistema, ponto de encontro, retransmissão e HTTPS (certificado automático).

## 4. Ligar a mesa ao servidor

1. No servidor: `sudo cat ~/andromedalivecam/cloud/mesa-cloud.env`
2. No computador da mesa, cole `%APPDATA%\Andromeda Live\` na barra do Explorador de Arquivos.
3. Crie ali um arquivo `mesa-cloud.env` (o Bloco de Notas pode salvar como `mesa-cloud.env.txt`, também vale) com o conteúdo mostrado.
4. Reabra o Andrômeda Live e gere um convite novo. Em Câmeras aparece **"Pronto: pelo servidor da Rede Andrômeda da empresa (Wi-Fi, 4G e 5G)"**.

**O arquivo `mesa-cloud.env` tem senhas: não envie a ninguém, nem por chat.**

## Conferir

- No servidor: `curl -s http://127.0.0.1:8090/health` → `{"ok":true,...}`
- No navegador: `https://cam.andromedalive.com.br/` abre a **Andrômeda Cam** (0.48), com o cadeado do HTTPS.

## Atualizar o servidor

Depois de uma versão nova (ex.: 0.48), no terminal do servidor:

```
sudo bash /root/andromedalivecam/cloud/atualizar.sh
```

Ele baixa a versão nova do repositório, reconstrói o que mudou e confere a saúde (`/health`). As senhas (`.env`) e o contador de
uso (`uso/`) ficam como estão. Leva 1 a 3 minutos; câmeras ligadas naquela hora reconectam sozinhas.

## Página da câmera no servidor (0.48)

Com o `mesa-cloud.env` instalado, os convites da mesa passam a apontar para `https://cam.andromedalive.com.br/` (a mesma página do
GitHub, servida pelo servidor da empresa, cópia de `docs/`). O GitHub continua como reserva para mesas sem servidor.

## Contador de uso

O servidor anota cada sessão de câmera que passou pela retransmissão: mesa, início, fim, tempo e dados.
- Relatório por mês e por mesa: `sudo python3 ~/andromedalivecam/cloud/uso.py` (ou `... uso.py 2026-12` para um mês).
- Cada mesa ligada ao servidor tem um nome em `ANDROMEDA_MESA_ID` no `mesa-cloud.env` (padrão `mesa-1`). Para um cliente novo,
  copie o arquivo e troque só esse nome (ex.: `ANDROMEDA_MESA_ID=cliente-joao`).
- Só aparecem as câmeras que precisaram da retransmissão (5G com CGNAT, Wi-Fi que bloqueia). As que ligam direto na mesa não passam
  pelo servidor e não gastam a internet dele.

## Hostinger VPS (sem cartão de crédito)

O mesmo servidor roda num VPS KVM 1 da Hostinger (pago por Pix). Diferenças: não existe "Security List" (as portas ficam abertas pelo
próprio instalador) e o terminal fica no painel: **hPanel → VPS → Terminal do navegador**. O DNS `cam` é criado na zona da
Hostinger, onde o domínio já está.

## Limites conhecidos

- A imagem passa pela porta 3478 (UDP, e TCP quando a operadora bloqueia UDP). Uma rede que bloqueie até a porta 3478 TCP ainda
  não conecta pelo servidor; nesse caso a câmera usa o ponto de encontro (imagem pela conexão segura do servidor).
- O servidor ARM da Oracle não é testado no CI do GitHub (que testa o mesmo servidor em x86).
