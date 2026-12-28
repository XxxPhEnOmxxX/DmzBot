# Relatório — 2026-12-27-86

O que mudou e o que foi decidido está no [registro](../../../docs/changes/registro/2026-12-27-86.md); os passos, no [ledger](ledger.md).

- O Studio é a página inicial: a organização em árvore, com o chat ao lado, a coluna de ícones, a barra de mensagem para vários bots e mover com prévia e desfazer. O mapa antigo saiu, com 18 arquivos.
- **Medição, CPU do Chrome por quadro ao arrastar, tudo aberto:** 49 ms com 30 nós, 45 com 300 e 48 com 1.200. Antes do conserto das linhas eram 47, 63 e 133.
- **Pendente:** os alvos de 50 quadros por segundo com 300 nós e 45 com 1.200. Com a VM em carga de 38 a 48 deram 46 e 41; falta medir com a máquina livre, antes do gate.
- **Abrir ramo com 300 nós:** 60 a 109 ms de mediana, contra o alvo de 200, medido antes do conserto.
- **Não coberto:** toque em aparelho real, outros navegadores, leitor de tela real, gate completo e ambiente funcional.
- **Fora desta entrega:** ligar a linha única, último passo do roadmap.
- **Limites conhecidos:** o site em que o bot navega (linha 13 da paridade) e o aviso do desfazer foram vistos só com resposta trocada ou em teste de componente; o motivo do repasse não chega à tela, porque o servidor não o manda.
