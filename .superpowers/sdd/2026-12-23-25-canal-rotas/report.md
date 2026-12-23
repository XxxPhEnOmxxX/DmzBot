# Relatório 2026-12-23-25, rotas da pessoa no canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-25.md)

## Custo para quem não é canal

A porta da API de bots é tentada antes da do canal: um pedido dela não chega ao canal.

| Medida | Antes (p50 / p97) | Depois (p50 / p97) |
| --- | --- | --- |
| só a porta, 300.000 chamadas, quatro rodadas | 0,23 a 0,25 µs / 0,6 a 0,7 µs | 0,46 a 0,57 µs / 1,6 a 6,9 µs |
| servidor real, 8.000 pedidos recusados, rodada 1 | 650 µs / 2.825 µs | 735 µs / 3.042 µs |
| rodada 2 | 1.318 µs / 7.851 µs | 678 µs / 2.610 µs |
| rodada 3 | 851 µs / 4.760 µs | 1.129 µs / 8.427 µs |

A porta custa cerca de 0,3 µs a mais na mediana. No servidor real, com a máquina carregada, a variação entre rodadas iguais é maior que a diferença entre antes e depois, e o sinal dela muda: a medida não mostra custo, nem provaria um menor que esse ruído.

## Verificação

- Testes de rotas, banco, conferência e nomes antes do código: 30 falharam. Os de autor, log e leitura do registro, também antes: 4 falharam.
- Servidor real isolado: 15 eventos em canais em coleta, observando e pausado. Seis segundos depois, mais que a espera do fluxo, e após um reinício, as conversas, os bots e as rotinas eram os mesmos. Nenhum valor de evento nem segredo na saída do servidor.
- Sem o segredo, a resposta é igual em canal inexistente, em coleta, observando e pausado.
- Conferir e testar um rascunho: todas as linhas do banco iguais antes e depois, e nenhuma chamada de saída.
- Relacionados em até dois saltos, `scripts/testing` e `scripts/*.test.ts`, 119 arquivos: 1.689 passaram, 28 pulados, 2 falharam, os dois por esta mudança e corrigidos: faltava o teste novo na lista do CI, e uma linha da tabela de permissões sobrava. A bateria não inclui os testes de tela nem `update-runner`.
- Typecheck e lint sem erro.

## Fora desta fatia

- Acordar o bot, que é a 2026-12-23-16: a lista está no ledger.
- A tela, que é a da F8.
