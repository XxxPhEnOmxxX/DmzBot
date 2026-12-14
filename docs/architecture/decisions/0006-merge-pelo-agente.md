# ADR 0006 — O merge é do agente, autorizado pelo usuário, e não de um script

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | plataforma |
| Altera | [ADR 0003](0003-merge-automatico-e-grilling-no-planejamento.md), item 1: marcar pronto deixa de autorizar um workflow a fazer o merge. Os itens 2 a 5 da 0003 continuam, com o merge feito pelo agente |
| Emenda | 2026-12-14: o `branch-cleanup.yml` sai (item 3), [decisão](../../changes/decisions.md#plano-da-14-19) e [correção da premissa](../../changes/decisions.md#correcao-da-premissa-da-14-19) |

## Contexto e problema

Pela ADR 0003, marcar o PR pronto autorizava o `auto-merge.yml`, que fazia o merge commit com todos os workflows verdes. O usuário pediu: “O Merge eu não quero que seja automático via Script, mas que você o agente tenha autorização minha pra mergear se o PR tiver cumprindo todos os requisitos da mudança”.

## Decisão

1. **O agente faz o merge**, com `gh pr merge <n> --merge`, sem novo pedido, quando o PR cumpre todos os requisitos:
   - o PR está pronto e a última execução de cada workflow do último commit passou (`gh pr checks`, `gh run list`);
   - a branch contém a `main` atual;
   - a linha da mudança está `entregue` na branch, com o link do PR, e o ledger e o relatório estão commitados (feature e remoção);
   - não há comentário de revisão aberto, e as falhas anteriores à mudança estão classificadas no PR.
2. **Se algum requisito falta**, ou o GitHub recusa o merge, o agente não faz o merge e diz o que falta. Com o CI vermelho, o merge continua só a pedido do usuário.
3. **Nenhum workflow faz o merge.** O `auto-merge.yml`, o `scripts/auto-merge.mjs` e o teste deles saem. Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): o `branch-cleanup.yml` também saiu, e a branch remota é apagada pelo `scripts/clean-branches.mjs`, rodado pelo agente (ADR 0004). Antes, o `branch-cleanup.yml` a apagava depois de qualquer merge, porque o merge do agente roda com o token do usuário e dispara `pull_request_target`.
4. **Marcar pronto** passa a só pedir a execução completa do CI. A regra de marcar pronto uma vez, com o gate local verde e a `main` na branch, continua.

## Alternativas

- **Manter o script.** Rejeitada pelo usuário.
- **Pedir o merge ao usuário a cada PR** (ADR 0002). Rejeitada: o usuário quer a autorização permanente.

## Consequências

- O merge depende de uma sessão de agente aberta quando o CI fica verde. O Auto-fix acorda a sessão em falha, não em sucesso: o agente confere `gh pr checks` ao fim de cada execução que acompanha e, se a sessão já acabou, o merge espera a próxima sessão ou o pedido do usuário.
- Some o status vermelho `Merge automático` e o custo de um minuto de Linux por workflow que terminava verde.
- Um PR que altera `.github/workflows/` deixa de cair no token do Actions sem permissão: o merge é do agente.

## Migração e verificação

`scripts/clean-branches.test.ts` e `scripts/ci-workflow.test.ts` passam sem o workflow removido. A autorização vale para as mudanças já abertas.
