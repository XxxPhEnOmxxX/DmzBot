# Relatório 2026-12-23-11, execução da sondagem

## Resultado

Fatia F10a do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md). Sem rota nem tela, e o servidor não a usa ainda.

- **`poll.ts`:** roda o que venceu, até 4 canais ao mesmo tempo e uma rodada por canal. Quem tem o relógio o chama.
- **`poll-run.ts`:** a chamada `http`, por `server/safe-fetch.ts`, com 30 s e 1 MB. As outras falham com motivo.
- **`poll-diff.ts`:** a lista, a chave de cada item, o que se compara e o cursor.
- **`store.ts` e `poll-rows.ts`:** eventos e comparação na mesma transação, em partes, com o cursor na última; recuo e pausa por falhas; segredo de saída selado e preso à origem.

**Critério 12:** sem mudança, nenhum turno e nenhuma linha no registro, em 12 rodadas e com um reinício no meio. A primeira leitura não gera evento, e uma falha não avança o cursor.

## Medida

Tempo em que o processo do servidor fica ocupado, com 500 itens por rodada e 10.000 lembrados. Nesta VM, em disco, com carga de 7 a 15 de outras sessões.

| Rodada | Primeira versão | Agora |
| --- | --- | --- |
| Sem mudança | 42 a 57 ms, de uma vez | mediana de 6 a 7 ms; 95% até 10 a 19 ms |
| 500 mudados | 310 a 417 ms, de uma vez | mediana de 6 ms por parte, 95% até 9 ms, com cerca de 60 a 80 partes |
| 500 mudados, soma | igual ao acima | 0,65 a 0,71 s, espalhados |
| Quatro canais juntos, sem mudança | não medido | maior espera de outro trabalho: 17 ms |
| Quatro canais juntos, todos mudados | não medido | maior espera de 44 a 58 ms; acima de 20 ms em 0,3% das vezes |

A primeira versão foi medida em memória (`tmpfs`), cinco vezes; o primeiro número informado, 0,11 s, era de uma execução só. A primeira leitura depois que o servidor inicia é mais lenta, enquanto o código aquece: 6 a 23 ms sem mudança.

**De onde vinha o tempo sem mudança:** ler os campos dos itens, cerca de 20 ms, quase metade em datas; mil referências HMAC, cerca de 14 ms; o resto, 500 consultas e a gravação. Nenhum valor lembrado era decifrado.

**O que mudou:** um resumo da lista inteira decide se há algo a comparar; só os campos usados são lidos; a gravação sai em partes de até 5 ms ou 50 itens; o diário do SQLite é esvaziado num passo próprio.

**Picos:** separando por passo, nenhuma das 3.454 partes nem dos 874 esvaziamentos passou de 20 ms (máximos de 14,3 e 13,5 ms). Em outras execuções, partes isoladas chegaram a 27 a 39 ms. Uma conta sem disco, na mesma VM, também passa de 20 ms de vez em quando (13 de 4.000), então parte disso é da máquina.

**Gravação sem esperar o disco:** a sondagem não espera o disco a cada parte. Uma queda do servidor não perde nada. Uma queda de energia pode desfazer as últimas partes, junto com tudo o que veio depois delas, e a consulta seguinte as traz de novo. Antes de acordar um bot, a gravação do canal volta a esperar o disco e leva junto o que veio antes. A queda de energia não foi testada; segue o que o SQLite documenta.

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
