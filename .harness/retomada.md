# Retomada e transferência

Vale para cada agente a partir da próxima tarefa dele depois de 2026-12-28, não no meio de uma entrega. Os oito campos do ledger são exigidos em mudança com id a partir de 2026-12-29 ([ADR 0039](../docs/architecture/decisions/0039-dev-workflow-1-4-2.md)).

## Escrita

Em feature ou remoção, inicie o ledger com o plano aprovado, antes do código, pelo [modelo](../docs/contexts/_templates/ledger.md), e ligue-o no `Registro` do arquivo da mudança. Atualize ao encerrar cada tarefa, alterar uma decisão, verificar, bloquear, transferir, antes de compactação prevista e na entrega.

Em correção ou ajuste, o pull request é o registro. Só com interrupção ou transferência escreva o bloco do modelo como checkpoint: no corpo do pull request ou, sem ele, no ledger da mudança. Sem autorização de escrita, informe o resumo e o que ficou sem registro.

## Leitura

1. Identifique ID e contexto pelo pedido e pelo registro (`node scripts/changes.mjs`). Com mais de uma opção, use a ordem vigente em `docs/changes/decisions/` ou peça decisão. Confira as citações aplicáveis, revogações, prazo e plano aprovado. O ledger nunca concede autoridade.
2. Leia `docs/changes/registro/<id>.md` e o ledger e compare a base com o estado local usando os comandos do modelo. Investigue diferenças desde a revisão anotada, inclusive arquivos novos, alterações preparadas, commits alheios e efeitos externos. Se a sessão caiu antes de salvar, reconstrua pelos artefatos e diffs, distinguindo fato de hipótese.
3. Confira a propriedade dos arquivos: um responsável por área de escrita. Ao transferir, o anterior registra a pausa, o próximo confirma a base e assume no ledger. Em disputa ou alteração desconhecida, preserve o trabalho e suspenda a parte afetada.
4. Antes de editar, resuma ID, autorização vigente, último resultado comprovado, divergências, bloqueios e próxima ação. Reexecute checks afetados por mudança de base. Se faltar prova de decisão, pare a tarefa dependente e peça confirmação. Nunca conclua um teste pela memória do agente.

## Entrega

Confira se os arquivos versionáveis estão no diff autorizado. Sem commit ou push, informe que a retomada depende do mesmo worktree. Feche o registro com evidência e pendências. Só o usuário confirma o teste funcional. Preserve o histórico sem duplicar logs. O que fica no GitHub está no [handoff](../docs/changes/pull-requests.md#handoff-entre-sessões).
