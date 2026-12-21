# ADR 0006 — O merge é do agente, autorizado pelo usuário, e não de um script

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | plataforma |
| Altera | [ADR 0003](0003-merge-automatico-e-grilling-no-planejamento.md), item 1: marcar pronto deixa de autorizar um workflow a fazer o merge. Os itens 2 a 5 da 0003 continuam, com o merge feito pelo agente; [ADR 0002](0002-pr-por-mudanca-com-ci.md), item 1 (re-executar workflow): a re-execução única do item 7 deixa de exigir pedido |
| Alterada por | [ADR 0019](0019-main-verificada-e-juncao-por-sobreposicao.md), nos itens 1 e 5: a `main` atual na branch só é exigida com sobreposição, e a `main` precisa estar verde |
| Emenda | 2026-12-14: o `branch-cleanup.yml` sai (item 3), [decisão](../../changes/decisions.md#plano-da-14-19) e [correção da premissa](../../changes/decisions.md#correcao-da-premissa-da-14-19); 2026-12-15: a aprovação do Code Review pelo diff da mudança, a fila de merge do orquestrador e a re-execução única (itens 1, 5, 6 e 7 e as alternativas), [decisão](../../changes/decisions.md#plano-da-15-01); 2026-12-15: o CI completo só na cabeça da fila (itens 4 e 6), [decisão](../../changes/decisions.md#ci-na-cabeca-da-fila); 2026-12-16: sem o Maestri, saem a aprovação do Code Review, a fila do orquestrador e o CI só na cabeça da fila (itens 1, 4, 5 e 6 e as alternativas), [decisão](../../changes/decisions.md#sem-maestri) |

## Contexto e problema

Pela ADR 0003, marcar o PR pronto autorizava o `auto-merge.yml`, que fazia o merge commit com todos os workflows verdes. O usuário pediu: “O Merge eu não quero que seja automático via Script, mas que você o agente tenha autorização minha pra mergear se o PR tiver cumprindo todos os requisitos da mudança”.

## Decisão

1. **O agente faz o merge**, com `gh pr merge <n> --merge`, sem novo pedido, quando o PR cumpre todos os requisitos:
   - o PR está pronto e a última execução de cada workflow do último commit passou (`gh pr checks`, `gh run list`);
   - a branch contém a `main` atual;
   - a linha da mudança está `entregue` na branch, com o link do PR, e o ledger e o relatório estão commitados (feature e remoção);
   - não há comentário de revisão aberto, e as falhas anteriores à mudança estão classificadas no PR;
2. **Se algum requisito falta**, ou o GitHub recusa o merge, o agente não faz o merge e diz o que falta. Com o CI vermelho, o merge continua só a pedido do usuário.
3. **Nenhum workflow faz o merge.** O `auto-merge.yml`, o `scripts/auto-merge.mjs` e o teste deles saem. Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): o `branch-cleanup.yml` também saiu, e a branch remota é apagada pelo `scripts/clean-branches.mjs`, rodado pelo agente (ADR 0004). Antes, o `branch-cleanup.yml` a apagava depois de qualquer merge, porque o merge do agente roda com o token do usuário e dispara `pull_request_target`.
4. **Marcar pronto** passa a só pedir a execução completa do CI. A regra de marcar pronto uma vez, com o gate local verde e a `main` na branch, continua.
5. **Sem aprovação de Code Review nem fila.** Emenda de 2026-12-16 ([decisão](../../changes/decisions.md#sem-maestri)): o merge não depende da aprovação de um agente de Code Review nem de uma fila mantida por um orquestrador; a revisão passa a ser pedida pelo usuário, quando quiser. Cada PR segue o item 1, um de cada vez, com a `main` trazida antes do pronto. Os itens 5 e 6 da emenda de 2026-12-15 e o CI só na cabeça da fila saem.
6. **Retirado.** Emenda de 2026-12-16: a fila de merge do orquestrador saiu junto com o item 5; o número fica para não mudar as referências ao item 7.
7. **Re-execução única.** Emenda de 2026-12-15 ([decisão](../../changes/decisions.md#plano-da-15-01)): com o CI vermelho só em testes que a mudança não toca (nem o arquivo de teste nem o módulo que ele cobre), o agente roda `gh run rerun <id> --failed` uma vez, sem pedido, e registra no PR. Se o mesmo teste falha de novo, o agente para e leva ao usuário; a entrada em `scripts/testing/ci-retry-list.json` é uma correção à parte, só de teste. Teste tocado pela mudança nunca é re-executado, e disparar workflow novo continua a pedido. Altera o item 1 da [ADR 0002](0002-pr-por-mudanca-com-ci.md), que exigia pedido explícito para re-executar workflow.

## Alternativas

- **Manter o script.** Rejeitada pelo usuário.
- **Pedir o merge ao usuário a cada PR** (ADR 0002). Rejeitada: o usuário quer a autorização permanente.
- **Fila de merge do GitHub.** Não está disponível: o GitHub só a oferece a repositórios de organização ([`docs/ci.md`](../../ci.md#merge-queue)), e o DmzBot é de uma conta pessoal. Emenda de 2026-12-16: a fila do orquestrador que a substituía saiu com o Maestri.

## Consequências

- O merge depende de uma sessão de agente aberta quando o CI fica verde. O Auto-fix acorda a sessão em falha, não em sucesso: o agente confere `gh pr checks` ao fim de cada execução que acompanha e, se a sessão já acabou, o merge espera a próxima sessão ou o pedido do usuário.
- Some o status vermelho `Merge automático` e o custo de um minuto de Linux por workflow que terminava verde.
- Um PR que altera `.github/workflows/` deixa de cair no token do Actions sem permissão: o merge é do agente.

## Migração e verificação

`scripts/clean-branches.test.ts` e `scripts/ci-workflow.test.ts` passam sem o workflow removido. A autorização vale para as mudanças já abertas.
