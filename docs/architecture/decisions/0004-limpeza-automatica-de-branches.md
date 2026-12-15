# ADR 0004 — Limpeza automática de branches e worktrees, autorizada por validações

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | plataforma |
| Altera | [ADR 0002](0002-pr-por-mudanca-com-ci.md), item 1: apagar branch remota só a pedido. Complementa a [ADR 0003](0003-merge-automatico-e-grilling-no-planejamento.md) |
| Emenda | 2026-12-14: a branch remota deixa de ser apagada por workflow (item 2, item 5 e a primeira consequência), [decisão](../../changes/decisions.md#plano-da-14-19) e [correção da premissa](../../changes/decisions.md#correcao-da-premissa-da-14-19) |

## Contexto e problema

Cada mudança deixa uma branch remota, uma branch local e um worktree, e apagá-los exigia um pedido por vez, então eles se acumulavam. O usuário pediu: “Quero que a limpeza de branches e worktrees de mudanças entregues seja automática, autorizada por validações obrigatórias e não por mim.”

Fatos medidos em 2026-12-12, com o Git 2.53 para Windows, em repositórios temporários:

- `git worktree remove` segue uma junção e apaga os arquivos do destino, fora do worktree. `fs.rmSync`, do Node, apaga só o link.
- `git worktree remove` num worktree que um processo usa apaga os arquivos, falha no fim e tira o worktree da lista. Renomear a pasta falha antes, sem perda.
- `git worktree remove` não recusa arquivos ignorados: apaga-os sem avisar.
- `git branch -d` compara a branch com o upstream ou, sem ele, com o `HEAD`; recusa uma branch contida na `origin/main` quando a `main` local está atrasada.

## Decisão

1. **Um script autoriza e apaga.** `scripts/clean-branches.mjs` apaga sem pedido só o que passa em todas as validações, refeitas para cada item imediatamente antes. Validação que falha, dá erro ou não conclui mantém o item, com o motivo, e o script segue. Não há opção que pule validação. Qualquer outra exclusão de branch ou worktree continua a pedido.
2. **Branch remota, depois do merge.** Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): nenhum workflow apaga a branch remota. Quem a apaga é o script, rodado pelo agente (depois do merge e ao verificar a mudança) e pelo hook de início de sessão, com as mesmas validações. O `--remote <branch>` fica para uso manual. Antes da emenda, o `auto-merge.yml` chamava o script depois do merge que ele fez, e o `branch-cleanup.yml`, em `pull_request_target`, depois de um merge manual; o GitHub passou a bloquear esse gatilho em repositório público sem política de eventos.
3. **Worktree e branch local, com a mudança `verificada`.** O agente roda o script ao publicar a linha `verificada`, e um hook `SessionStart` do Claude Code (`.claude/settings.json`) o roda em segundo plano a cada sessão nova. A varredura também pega as branches remotas que sobraram.
4. **Sem força.** O script nunca usa `git branch -D` nem `git worktree remove --force`. A branch remota só é apagada se ainda estiver no commit validado (`--force-with-lease` no próprio push da exclusão). Se o Git recusa, o item fica.
5. **Restauração.** O nome e o commit de cada branch vão para `.git/clean-branches.log` antes da exclusão e, nas execuções do Actions, para o resumo da execução. Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): nenhum workflow roda mais o script, então o resumo do Actions deixa de ser usado. Como a branch está contida na `main`, o commit continua no repositório.

As validações estão em [`docs/changes/pull-requests.md`](../../changes/pull-requests.md#limpeza).

## Alternativas

- **“Automatically delete head branches”, do GitHub.** Cobre também o merge manual e não custa nada, mas não faz nenhuma das validações: apagaria branches fora do padrão de nome e as usadas por outro PR. Continua desligada.
- **Só o agente limpar.** Depende de uma sessão aberta quando o merge acontece.
- **Tarefa agendada no Windows.** Fica fora do repositório e roda sem ninguém para ler o motivo do que foi mantido.

## Consequências

- Emenda de 2026-12-14 ([decisão](../../changes/decisions.md#plano-da-14-19)): nenhum workflow roda o script, então não há custo de minutos nem permissão `contents: write` do Actions para a limpeza; o script roda com as credenciais do agente. Antes, o `auto-merge.yml` ganhava dois passos e o `branch-cleanup.yml` custava um minuto de Linux, cerca de US$ 0,006, por merge manual, com `contents: write` e o script da `main`, nunca o código do PR.
- Se o Git recusar o worktree depois das validações, ele fica sem `node_modules` e sem as saídas de build, que se recriam.
- No Windows, um processo que só trabalha na pasta não aparece na lista de processos; quem o revela é a renomeação, que a simulação não faz.
- Uma mudança `entregue` que ninguém testa guarda o worktree até virar `verificada`.

## Migração e verificação

`scripts/clean-branches.test.ts` cobre cada validação em repositórios Git temporários, com o GitHub simulado, e trava os workflows e o hook. As branches e os worktrees anteriores seguem a mesma regra: depois do merge, roda-se a simulação e, em seguida, a limpeza.
