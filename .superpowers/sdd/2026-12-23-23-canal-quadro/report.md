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

## F12a: a mecânica do quadro sai do mapa da equipe

- **`src/lib/node-canvas.ts`:** ponto, vista, zoom, ajustar à tela e posições guardadas.
- **`src/components/node-canvas/`:** `useCanvasView` (roda, teclas, foco, tamanho da janela), `useCanvasGesture` (um arrasto por vez, sem saber o que é arrastado) e `CanvasZoom`.
- **Fica no mapa:** departamentos, cartões, menus, computadores, linhas, ordem dos bots e o que cada arrasto grava. `TeamCanvas.tsx` passa de 592 para 496 linhas.

Prova de que o mapa não muda:

- **Teste novo, antes da extração:** 24 casos de gestos, teclas, foco e mudança de tamanho, que passam no código anterior. De 35 quebras propositais, uma por vez, o teste acusa 34. A outra não muda nada: o mapa já se ajusta de novo quando passa a ter tamanho.
- **Depois da extração:** o mesmo teste e os outros do mapa passam sem edição. As 14 quebras no código extraído são acusadas.
- **18 cenas antes e depois,** em dois temas, três larguras, com e sem computadores, menu aberto e zoom nos extremos: HTML do quadro idêntico em todas. As imagens são idênticas em 17. Na outra, até 120 pixels variam em até 8 de 255, e a mesma cena varia assim entre duas fotos do mesmo código.
- **Mouse real do Chrome:** 22 passos, com captura nativa do ponteiro também fora do quadro, iguais antes e depois.
- **Não rodou nesta máquina:** `team-canvas-ui.e2e.test.ts`, que baixaria o navegador de teste. Fica para o CI.

## F12c, parte pura

- **`shared/event-channel-edits.ts`:** aplica alterações já lidas e diz quais não couberam. Sem zod nem código do servidor: 1.286 bytes minificados, 647 com gzip. Nenhuma tela o importa ainda, então o pacote de hoje não muda.
- **`server/event-channels/edits.ts`:** lê e recusa o que chega de fora, chama a mesma função e valida o fluxo inteiro. As exportações e a assinatura não mudam, e os testes de antes passam sem edição.
- **`server/event-channels/draft.ts`:** `checkDraft` e `testDraft`. Não recebem banco, sondagem nem execuções.
- **Rascunho forjado:** com o canal num banco temporário, alterações que só caberiam num rascunho inventado, ou que trazem um fluxo pronto, são recusadas ao gravar, e o canal fica como estava.
- **10 quebras propositais** são acusadas pelos testes.

## O editor e a segunda parte da F8

- **`FlowEditor.tsx`:** lê o catálogo e o canal, guarda o rascunho com `useFlowDraft` e mostra o quadro ou a lista, com o painel do passo, as opções do canal ou o teste ao lado.
- **`NodePanel.tsx`, `OptionForm.tsx` e `controls/`:** um controle para cada tipo de campo do catálogo. Nenhum cita tipo de nó.
- **`FlowList.tsx`:** os mesmos passos do quadro, na mesma ordem.
- **`FormField.writes`, em `shared/event-channel.ts`:** o registro diz como uma escolha de lista é escrita no documento, para a tela não precisar saber de cada tipo.
- **Página:** o editor ocupa o lugar de Automações e, ao voltar, o painel do canal continua aberto.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

O editor foi conferido no Chrome, na fixture isolada, com o servidor real e motor falso: criar, testar, salvar, exportar e importar; salvar com o canal ligado, com e sem confirmação e com um bot faltando; a mudança de outra pessoa no meio da edição; e o acesso só de leitura.

A F12b não tem interface. A F12a foi conferida pelas cenas acima, na fixture isolada, com pasta de dados temporária e motor falso.

## Desvios

Nenhum.

## Pendências

- **Q587 a Q592:** aprovadas em 2026-12-23.
