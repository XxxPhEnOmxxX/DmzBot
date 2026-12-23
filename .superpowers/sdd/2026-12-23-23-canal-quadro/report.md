# Relatório 2026-12-23-23, quadro por nós

## Resultado

Fatia F12b do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md). Sem tela.

- **`links.ways`** toma o lugar da função `ports`: nomes fixos, ou uma saída para cada item de uma opção. O validador, a comparação de revisões e a tela leem o mesmo dado, com `waysOut`.
- **`icon`** em cada nó, de uma lista fechada. Um teste confere que cada nome existe no Lucide.
- **Catálogo:** cada nó diz onde um fluxo começa, o que recebe e entrega, as saídas e o ícone.

## Prova de um tipo novo

`registry-growth.test.ts` registra um nó e um operador só no teste. Sem mudar validador, motor, catálogo, modo de teste nem regras de aprovação:

- o catálogo traz tudo o que a tela precisa para desenhar o nó;
- os próximos passos tirados só do catálogo são os mesmos que o validador aceita, no fluxo com o nó novo e nos cinco fluxos de exemplo.

A prova de que o quadro não cita nenhum tipo pelo nome é da F12d, quando ele existir.

## F12c, parte pura

- **`shared/event-channel-edits.ts`:** aplica alterações já lidas e diz quais não couberam. Sem zod nem código do servidor: 1.286 bytes minificados, 647 com gzip. Nenhuma tela o importa ainda, então o pacote de hoje não muda.
- **`server/event-channels/edits.ts`:** lê e recusa o que chega de fora, chama a mesma função e valida o fluxo inteiro. As exportações e a assinatura não mudam, e os testes de antes passam sem edição.
- **`server/event-channels/draft.ts`:** `checkDraft` e `testDraft`. Não recebem banco, sondagem nem execuções.
- **Rascunho forjado:** com o canal num banco temporário, alterações que só caberiam num rascunho inventado, ou que trazem um fluxo pronto, são recusadas ao gravar, e o canal fica como estava.
- **10 quebras propositais** são acusadas pelos testes.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

Sem interface.

## Desvios

Nenhum.

## Pendências

- **Usuário:** Q587 a Q592.
- **F12a:** aprovação do orquestrador.
