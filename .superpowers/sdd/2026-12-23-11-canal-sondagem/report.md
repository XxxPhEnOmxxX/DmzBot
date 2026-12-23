# Relatório 2026-12-23-11, execução da sondagem

## Resultado

Fatia F10a do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md). Sem rota nem tela, e o servidor não a usa ainda.

- **`poll.ts`:** roda o que venceu, até 4 canais ao mesmo tempo e uma rodada por canal. Quem tem o relógio o chama.
- **`poll-run.ts`:** a chamada `http`, por `server/safe-fetch.ts`, com 30 s e 1 MB. As outras falham com motivo.
- **`poll-diff.ts`:** a lista, a chave de cada item, o que se compara e o cursor.
- **`store.ts` e `poll-rows.ts`:** eventos, comparação e cursor numa transação só; recuo e pausa por falhas; segredo de saída selado e preso à origem.

**Critério 12:** sem mudança, nenhum turno e nenhuma linha no registro, em 12 rodadas e com um reinício no meio. A primeira leitura não gera evento, e uma falha não avança o cursor.

## Medida

Canal com 10.000 itens lembrados, 500 por rodada, nesta VM, uma execução: 0,11 s sem mudança e cerca de 0,3 s com os 500 mudados. É tempo que ocupa o processo do servidor.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR. Os testes usam um servidor falso em loopback; nenhum endereço real foi chamado.

## Conferência

Sem interface.

## Desvios

Os aceitos pelo orquestrador estão no [registro](../../../docs/changes/registro/2026-12-23-11.md).

## Pendências

- **F5:** ligar o relógio, cancelar execuções e avisar o autor da pausa por falhas.
- **F8:** os avisos de pausa, de leitura de base e de falhas.
- **F10b:** `app`, `script`, conferência ao ligar, tela, modo de teste e amostra para a sondagem.
