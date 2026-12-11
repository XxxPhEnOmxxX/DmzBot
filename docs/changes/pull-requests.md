# Branch, pull request e handoff das mudanças

Guia do fluxo de uma mudança no GitHub. As regras estão no [`AGENTS.md`](../../AGENTS.md), seção Git; a decisão e os números estão na [ADR 0002](../architecture/decisions/0002-pr-por-mudanca-com-ci.md); o que o CI roda está em [`docs/ci.md`](../ci.md).

## Ciclo

1. **Registro.** A mudança entra em [`README.md`](README.md) como `aberta`, com a trilha proposta.
2. **Branch.** Com o plano aprovado, a mudança passa a `em andamento` e ganha um worktree com a branch `dev/<id-da-mudança>-<slug>`, criada a partir da `main` atual.
3. **Rascunho.** O primeiro commit vai junto com o push da branch e o PR em rascunho, com o título no formato dos commits e o corpo do [modelo](../../.github/pull_request_template.md). Cada push no rascunho roda só o job `static` (lint, catálogos, testes do CI, guardas de fonte), cerca de US$ 0,05. Empurre no fim de cada tarefa do plano, não a cada commit. Com o PR aberto, o agente liga o acompanhamento automático que o harness oferecer (no Claude Code desktop, o Auto-fix), que o avisa de falha no CI, conflito e comentário de revisão sem ele consultar o CI.
4. **Gate local.** `pnpm lint`, `pnpm typecheck` e os testes focados do que foi tocado, mais a conferência na tela quando houver interface. Se o job `static` pediu `verify Windows locally`, também a [verificação do Windows](#verificação-do-windows). A suíte inteira não roda na máquina, salvo pedido.
5. **Branch atualizada.** Antes de marcar pronto, traga a `main` atual com `git merge main` (sem rebase, porque reescrever a branch publicada exige push forçado) e rode de novo o gate local se a `main` trouxe algo que toca a mudança.
6. **Pronto para revisão, uma vez.** `gh pr ready`. Em feature e remoção, aplique antes o label `full-ci`. Essa execução roda no Linux os jobs que o `ci-scope` escolhe para a mudança; Windows e macOS ficam de fora enquanto as variáveis estiverem desligadas. Acompanhe com `gh pr checks` e `gh run view`, que só leem.
7. **CI vermelho.** Classifique cada falha (da mudança, anterior a ela, instável) com evidência, corrija com teste e junte as correções num push só: cada push num PR pronto roda a execução inteira de novo e cancela a anterior. Uma falha anterior à mudança só é classificada no PR, com evidência, e corrigida na mudança dona dela; não se trazem outras branches para o PR.
8. **Pronto.** Com o `CI` verde na última execução, o ledger e o relatório (feature e remoção) commitados na branch e o PR atualizado, a mudança continua `em andamento` até o merge.
9. **Merge, a pedido.** Só o usuário pede o merge, e só com o `CI` verde e a branch contendo a `main` atual. Use merge commit (`gh pr merge <n> --merge`): o squash troca os commits que o ledger cita por um só, que o ledger não conhece. O repositório privado no plano Free não tem regra de branch, então nada no GitHub impede um merge com o `CI` vermelho; o controle é este fluxo. O pedido de merge autoriza também um único commit na `main`, só em `docs/changes/README.md`, que marca a linha `entregue` com o link do PR e o hash do merge, e o push dele; nada mais vai à `main`.
10. **Verificada.** Depois de `entregue`, o usuário testa no ambiente funcional e a mudança passa a `verificada`.

## Verificação do Windows

O CI não roda Windows (decisão do usuário, ADR 0002): a verificação acontece no Windows do mantenedor, onde o agente trabalha. O job `static` diz quando ela é necessária, com o motivo, no rascunho e no PR pronto:

```text
CI scope: no Windows job, because the CI_WINDOWS repository variable is not on: verify Windows locally (electron-builder.yml)
```

O motivo vem de `windowsReason` em `scripts/ci-scope.mjs`: o label `full-ci`, um caminho que nomeia o Windows ou o instalador, as dependências, o próprio CI, um arquivo e2e de `scripts/testing/host-e2e.ts` ou uma linha de código que usa o Windows. Antes de marcar pronto, rode no PowerShell, nesta ordem, só o que se aplica:

| Quando | Comando |
| --- | --- |
| sempre que o aviso aparecer | os testes focados da mudança, com os arquivos e2e que ela toca, e `pnpm test:packaged-server` |
| a mudança toca `electron/` | `pnpm test:electron` |
| a mudança toca os módulos de controle do computador (área Windows computer control de `docs/ci.md`) | `pnpm build:cua:win`, `pnpm smoke:cua-win` e `pnpm smoke:cua-win-lend` |

Vale para todas as trilhas, feature e remoção incluídas: a verificação do Windows é focada. A suíte dos shards do Windows (`$env:OMB_VITEST_E2E = "host"; pnpm exec vitest run`) só roda quando for indispensável, a pedido do usuário, com o agente mostrando por que os focados não bastam.

Registre cada comando, o commit e o resultado literal na tabela de gate local do PR. Uma falha que só acontece no Windows segue a mesma classificação do CI vermelho.

## Ledger

Em feature e remoção, o ledger (`.superpowers/sdd/<id>-<slug>/ledger.md`) abre com os links da spec, do plano e do grilling e com uma linha de estado no GitHub:

```markdown
Branch: `dev/<id>-<slug>` · PR: [#<n>](<url do PR>) · CI: [execução <id>](<url>) <verde | vermelho: jobs> em <commit>
```

A tabela segue igual: tarefa, commit e o teste que falhou primeiro. Ao fim de cada tarefa, atualize a linha de estado com a última execução. Correção e ajuste não têm ledger: o PR é o registro, e o registro de mudanças leva o link do PR e o hash do merge, gravados no commit pós-merge.

## Handoff entre sessões

Uma sessão que para no meio da mudança deixa tudo no GitHub e no repositório, não no chat:

- os commits das tarefas concluídas empurrados para a branch da mudança;
- o ledger com a última tarefa concluída, a próxima e a linha de estado do CI;
- o corpo do PR com a lista de tarefas marcada até onde chegou.

Quem retoma lê, nesta ordem: o registro de mudanças, o ledger, `gh pr view <n>` e `gh pr checks <n>`. Um worktree novo da mesma branch sai de `git fetch origin dev/<id>-<slug>`; a branch publicada é a referência, não a cópia local de outra sessão.

## Custo do Actions

O repositório é privado, no plano Free: US$ 12 por mês, debitados por minuto (Linux US$ 0,006, Windows US$ 0,010, macOS US$ 0,062), e o Actions para quando a cota acaba. Por isso três disparos caros ficam desligados até uma variável do repositório (Settings → Secrets and variables → Actions → Variables) valer `on`:

| Variável | Liga | Estimativa por execução |
| --- | --- | --- |
| `CI_NIGHTLY` | a rodada noturna, com todas as plataformas | cerca de US$ 12 com macOS; cerca de US$ 1,10 só no Linux |
| `CI_MAIN_PUSH` | a execução de cada push na `main` (lane main) | cerca de US$ 3 com macOS e Windows; cerca de US$ 0,70 só no Linux |
| `CI_MACOS` | o job de smokes do macOS e os shards do macOS | cerca de US$ 1,25 a mais em cada execução que os seleciona |
| `CI_WINDOWS` | os jobs do Windows quando a mudança pode quebrá-lo, com `full-ci`, na `main` e na noturna | cerca de US$ 0,90 a mais num PR; cerca de US$ 1,40 com `full-ci` |

As estimativas vêm das durações de `docs/ci.md`, não de execuções deste repositório; a primeira mudança no fluxo mede as reais. Um PR pronto que toca o servidor custa cerca de US$ 0,80, só no Linux.
