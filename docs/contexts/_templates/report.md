# Guia para relatório de entrega

Grave o relatório em `.superpowers/sdd/<id-da-mudança>-<slug>/report.md` ao marcar o PR pronto, em feature ou remoção. Ele é a evidência versionada da mudança; o charter do contexto aponta para ele. O relatório não declara o estado da mudança.

## Resultado

O que foi entregue, ligado à spec e ao plano, e os commits de entrega.

## Testes e gate

Os comandos do gate local com o resultado literal (quantidade de testes e falhas) e o gate canônico do projeto: o link da execução do `CI` no pull request, com o commit testado e o resultado de cada job.

## Conferência

Conferência na tela, quando houver interface: larguras, temas e estados verificados. Smoke com roteiro, quando os testes automatizados não provam o comportamento.

## Desvios

Cada desvio do plano, com a decisão tomada e quem a aprovou. Sem desvios, registre isso como fato.

## Pendências

O que fica para o usuário: o teste funcional, atualização do ambiente funcional ou mudança nova registrada.

Em mudança visual, registre o nível, referências, aprovações e lacunas conforme o [guia de revisão](../../design/_templates/visual-review.md).

## Rastreabilidade da entrega

Uma linha por cenário aprovado. Use os mesmos IDs da spec e do plano, por exemplo R1 → A1 → T1. Cite a revisão da implementação, sem exigir o hash do próprio relatório. Sem Git, identifique a cópia verificada. Compare a lista com a spec e registre lacunas como pendências. Um teste dispensado ou indisponível não comprova aceite.

| Requisito | Aceite | Tarefa | Teste e resultado observado | Revisão | Evidência |
| --- | --- | --- | --- | --- | --- |
