# ADR 0006 — O merge é do agente, autorizado pelo usuário, e não de um script

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | plataforma |
| Altera | [ADR 0003](0003-merge-automatico-e-grilling-no-planejamento.md), item 1: marcar pronto deixa de autorizar um workflow a fazer o merge. Os itens 2 a 5 da 0003 continuam, com o merge feito pelo agente; [ADR 0002](0002-pr-por-mudanca-com-ci.md), item 1 (re-executar workflow): a re-execução única do item 7 deixa de exigir pedido |
| Emenda | 2026-12-14: o `branch-cleanup.yml` sai (item 3), [decisão](../../changes/decisions.md#plano-da-14-19) e [correção da premissa](../../changes/decisions.md#correcao-da-premissa-da-14-19); 2026-12-15: a aprovação do Code Review pelo diff da mudança, a fila de merge do orquestrador e a re-execução única (itens 1, 5, 6 e 7 e as alternativas), [decisão](../../changes/decisions.md#plano-da-15-01); 2026-12-15: o CI completo só na cabeça da fila (itens 4 e 6), [decisão](../../changes/decisions.md#ci-na-cabeca-da-fila) |

## Contexto e problema

Pela ADR 0003, marcar o PR pronto autorizava o `auto-merge.yml`, que fazia o merge commit com todos os workflows verdes. O usuário pediu: “O Merge eu não quero que seja automático via Script, mas que você o agente tenha autorização minha pra mergear se o PR tiver cumprindo todos os requisitos da mudança”.

## Decisão

1. **O agente faz o merge**, com `gh pr merge <n> --merge`, sem novo pedido, quando o PR cumpre todos os requisitos:
   - o PR está pronto e a última execução de cada workflow do último commit passou (`gh pr checks`, `gh run list`);
   - a branch contém a `main` atual;
   - a linha da mudança está `entregue` na branch, com o link do PR, e o ledger e o relatório estão commitados (feature e remoção);
   - não há comentário de revisão aberto, e as falhas anteriores à mudança estão classificadas no PR;
   - emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): há a aprovação de um agente de Code Review válida para o diff da mudança (`git diff origin/main...HEAD`), conforme o item 5.
2. **Se algum requisito falta**, ou o GitHub recusa o merge, o agente não faz o merge e diz o que falta. Com o CI vermelho, o merge continua só a pedido do usuário.
3. **Nenhum workflow faz o merge.** O `auto-merge.yml`, o `scripts/auto-merge.mjs` e o teste deles saem. Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): o `branch-cleanup.yml` também saiu, e a branch remota é apagada pelo `scripts/clean-branches.mjs`, rodado pelo agente (ADR 0004). Antes, o `branch-cleanup.yml` a apagava depois de qualquer merge, porque o merge do agente roda com o token do usuário e dispara `pull_request_target`.
4. **Marcar pronto** passa a só pedir a execução completa do CI. A regra de marcar pronto uma vez, com o gate local verde e a `main` na branch, continua. Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#ci-na-cabeca-da-fila)): o PR só é marcado pronto quando o orquestrador o chama à cabeça da fila (item 6); até lá fica em rascunho, que roda só o job `static`.
5. **A aprovação vale para o diff da mudança.** Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): a aprovação do Code Review vale para `git diff origin/main...HEAD`. Um merge da `main` sem resolução manual (`git show --remerge-diff <merge>` vazio) não muda esse diff: mantém a aprovação e só pede o CI verde de novo. Outro commit, ou um merge com resolução manual, volta ao mesmo revisor, só no que mudou. Antes da emenda, a aprovação do Code Review não era requisito desta ADR, e qualquer commit novo a invalidava.
6. **Fila de merge do orquestrador.** Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): o orquestrador mantém a fila dos PRs aprovados e faz um merge por vez. O próximo da fila traz a `main` nova e só sai com todos os requisitos do item 1 cumpridos. Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#ci-na-cabeca-da-fila)): o Code Review revisa o rascunho; com a aprovação, o PR entra na fila, e só a cabeça da fila traz a `main` nova, é marcada pronta e roda o CI completo. Com o CI vermelho pela mudança, a correção volta ao mesmo revisor, só no que mudou, e o PR volta à cabeça da fila. Uma mudança cuja evidência só o CI produz (Windows, instalador, empacotamento, o próprio CI) pode, por decisão do orquestrador, rodar o CI completo antes da revisão, com o label `full-ci` no rascunho.
7. **Re-execução única.** Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): com o CI vermelho só em testes que a mudança não toca (nem o arquivo de teste nem o módulo que ele cobre), o agente roda `gh run rerun <id> --failed` uma vez, sem pedido, e registra no PR. Se o mesmo teste falha de novo, o agente para e leva ao orquestrador; a entrada em `scripts/testing/ci-retry-list.json` é uma correção à parte, só de teste. Teste tocado pela mudança nunca é re-executado, e disparar workflow novo continua a pedido. Altera o item 1 da [ADR 0002](0002-pr-por-mudanca-com-ci.md), que exigia pedido explícito para re-executar workflow.

## Alternativas

- **Manter o script.** Rejeitada pelo usuário.
- **Pedir o merge ao usuário a cada PR** (ADR 0002). Rejeitada: o usuário quer a autorização permanente.
- **Fila de merge do GitHub.** Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): não está disponível. O GitHub só a oferece a repositórios de organização ([`docs/ci.md`](../../ci.md#merge-queue)), e o DmzBot é de uma conta pessoal; por isso a fila fica com o orquestrador (item 6).

## Consequências

- O merge depende de uma sessão de agente aberta quando o CI fica verde. O Auto-fix acorda a sessão em falha, não em sucesso: o agente confere `gh pr checks` ao fim de cada execução que acompanha e, se a sessão já acabou, o merge espera a próxima sessão ou o pedido do usuário.
- Some o status vermelho `Merge automático` e o custo de um minuto de Linux por workflow que terminava verde.
- Um PR que altera `.github/workflows/` deixa de cair no token do Actions sem permissão: o merge é do agente.

## Migração e verificação

`scripts/clean-branches.test.ts` e `scripts/ci-workflow.test.ts` passam sem o workflow removido. A autorização vale para as mudanças já abertas.
