# Andrômeda Live 0.43 — app Andrômeda Cam de volta, conexão da câmera apagada

Pedido do operador: apagar tudo o que foi construído para conectar a câmera de celular à mesa e manter o **app Andrômeda Cam intacto**.

## App Andrômeda Cam: restaurado intacto
A 0.42 tinha removido também o próprio app da câmera, a página que o celular abre: `index.html`, `cam.js`, `optics.js`, `cam.css` e `manifest.json`, no site (GitHub Pages) e na cópia da mesa. **Foi um erro e está desfeito.**
- **Os arquivos do app voltaram exatamente como eram antes da 0.42**, nas duas cópias, que são iguais entre si.
- **A publicação do app no site voltou ao normal:** os arquivos dele são compactados na publicação, como antes.
- **Os testes do próprio app também voltaram:** lentes, ajustes, fluidez, exposição e modo de teste.

## Conexão da câmera com a mesa: apagada
- **Servidor Andrômeda tudo-em-um:** página da câmera no servidor, modo IP com certificado do Let's Encrypt e credenciais temporárias para as mesas.
- **Chave da Rede Andrômeda** (`rede-chave.cjs`, `/api/rede`) e **servidor padrão embutido** (`rede-padrao.json`).
- **Instaladores e guias da Oracle** (`cloud/rede/`, `GUIA_ORACLE.md`) e o guia de câmeras no 5G (`GUIA_5G.html`, `REDE_ANDROMEDA.md`).
- **Gateway "mesa na nuvem" das câmeras** (`cloud-server.cjs`, `cloud-client.cjs`) e o **módulo de câmeras do serviço** (`camera-hub.cjs`: convites, sinalização e tally).
  - No lugar do módulo, um entregador simples (`gateway-ponto.cjs`) só com os arquivos comuns que o PONTO e a mesa remota usam.
- **Kit do servidor da empresa (`cloud/`):** agora sobe só o ponto de encontro do PONTO (sem o gateway das câmeras).

## Continua igual
- A mesa sem recepção de câmera de celular (como na 0.42): transmissão, gravação, Blackmagic/USB, GC e efeitos, VT, trilha, slides.
- **PONTO** e **mesa remota**, com a conexão deles: Wi-Fi da mesa, roteador, IPv6 e servidor da empresa.

## Ensaios
- **Testes automáticos:** 177 passaram (1 é só do Windows). O teste do ponto de encontro pela internet agora usa o PONTO.
- **Interface:** os 13 testes passaram.
- **No navegador real:** PONTO de ponta a ponta, layout Estúdio, conexão rápida e os dois ensaios do app Andrômeda Cam (ajustes e fluidez).
