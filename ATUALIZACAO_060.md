# Andrômeda Live 0.60: Facebook sem oscilar, tela cheia da mesa e topo inteiro em qualquer tela

## Facebook: a imagem não oscila mais (causa medida)
- **Medido na live de 26/12:**
  - a mesa enviou 30 quadros/s a 6 Mbit/s, sem perda;
  - o servidor recebeu tudo (6,4 Mbit/s);
  - o YouTube ficou 9h45 no ar sem cair;
  - o Facebook recebia só 0,3 Mbit/s e reconectava a cada poucos minutos. Cada vez que voltava, o player acelerava para
    recuperar: era a "velocidade oscilando" da música.
- **Causa:** do servidor até o Facebook, o IPv4 responde em 2,5 ms sem perda e o IPv6 não responde. O sistema tentava
  o IPv6 primeiro.
- **Correção:** o Distribuidor Andrômeda agora prefere o IPv4 para todas as plataformas. Um destino que só tenha IPv6
  continua funcionando.
- **Para valer no servidor:** rode `sudo bash /root/andromedalivecam/cloud/atualizar.sh` no terminal da VPS, fora de live.
- **Auditoria:** passa a registrar cada queda de plataforma com o motivo, e a cada minuto quanto cada plataforma está
  recebendo (sem a chave de transmissão). A próxima exportação mostra sozinha qual plataforma falhou.


## Tela cheia
- Botão **TELA CHEIA** no canto direito do topo: a mesa ocupa a tela inteira, sem a barra do Windows nem a moldura da
  janela. No mesmo botão, **SAIR DA TELA CHEIA**.
- **F11** continua fazendo o mesmo quando não tem comando atribuído, e **Esc** sai da tela cheia. O botão acompanha os dois.
- Em telas de até 1900 px de largura o botão mostra só o ícone, para não tirar espaço dos indicadores.

## Topo inteiro em notebook
- Antes, em notebooks (1366 px) o começo do indicador PARADO / NO AR ficava cortado; com o botão AULA da 0.59 o corte
  aumentou.
- Agora as abas ficam mais justas em telas menores, e os indicadores de apoio saem do topo na ordem: CÂMERAS até 1900 px,
  DESTINOS até 1440 px e SAÍDA até 1300 px. O painel de câmeras e a Transmissão continuam mostrando esses dados.
- **NO AR** (a lâmpada de estúdio) e **REC** ficam sempre inteiros, de 1280 a 2560 px. Um teste mede o topo nessas
  larguras.

A conexão travada da câmera não foi alterada.
