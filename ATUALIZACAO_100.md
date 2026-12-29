# Andrômeda Live 1.0

Auditoria de todo o sistema: mesa, serviço local, servidor (ponto de encontro, retransmissão e distribuidor) e Andrômeda Cam.
Esta versão não traz função nova; ela corrige o que podia derrubar uma live.

## 1. Erros que podiam fechar o serviço no meio da live (corrigidos)
Quase todos têm um teste que falhava na versão anterior (`test/robustez.test.cjs`).

- **Mesa:** um pedido com endereço malformado; um comando vazio no canal de envio; um arquivo bloqueado pelo disco ou pelo
  antivírus; a ajudante do controle da tela fechando no meio de um comando.
- **Distribuidor (servidor que envia às plataformas):** endereço malformado, conexão derrubada no meio do pedido e comando vazio.
- **Retransmissão 4G/5G:** celular que desistia no meio da ligação TCP e envio para uma porta impossível.
- **Ponto de encontro das câmeras:** um pacote malformado, de qualquer pessoa na internet, derrubava o serviço. Agora encerra só
  aquela ligação. Corrigido com autorização do dono, registrada em `conexao-travada.json`.
- **Sinalização das câmeras:** mensagem vazia de uma câmera convidada. Mesma autorização.
- **PONTO:** mensagem vazia vinda do celular.
- **Trilha/rádio pela internet:** site que redireciona para um endereço malformado. O bloqueio de endereços da rede interna
  agora vale também para o IPv4 escrito em hexadecimal.

## 2. Câmeras no 4G/5G em lives longas
A mesa pede ao roteador a abertura da porta por 1 hora e não renovava o pedido. Num roteador que cumpre esse prazo, a ligação
direta pelo 4G/5G podia parar de aceitar câmeras depois de uma hora. Agora a mesa renova a cada 25 minutos, tenta de novo se
falhar e, se o IP público mudar, avisa as câmeras.

## 3. Dados salvos
- **Nomes com acento** não saem mais trocados ("Jo��o") quando chegam em dois pacotes.
- **Preferências estragadas** (queda de energia, versão antiga) não atrapalham mais a Aula, o Modo Aula, as posições do
  Controlar câmera e os modelos de GC. Um teste novo abre a mesa com todas as preferências estragadas (`test/dados-salvos-e2e.cjs`).

## 4. Proteções
- **Guarda do serviço:** um erro inesperado fica registrado na auditoria e a mesa continua, sem caixa de erro sobre a tela.
- **Segunda abertura do programa:** só traz a primeira janela para a frente; não abre outro serviço.
- **Atualização do servidor:** o script agora aplica também as mudanças da configuração do HTTPS.
- **Ferramentas de montagem do instalador** atualizadas (terser e tar).

## 5. Testes
- 13 testes novos de robustez.
- 17 testes de ponta a ponta passam a rodar no CI: 16 já existiam e não rodavam lá. O instalador só é gerado se todos passarem.

## Para atualizar
- **Mesa:** instalar a 1.0.
- **Servidor**, fora de uma live: `sudo bash /root/andromedalivecam/cloud/atualizar.sh`
