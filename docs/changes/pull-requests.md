# Branch, pull request e handoff das mudanças

Guia do fluxo de uma mudança no GitHub. As regras estão no [`AGENTS.md`](../../AGENTS.md), seção Git; as decisões estão nas ADRs [0002](../architecture/decisions/0002-pr-por-mudanca-com-ci.md) (PR por mudança, custos), [0003](../architecture/decisions/0003-merge-automatico-e-grilling-no-planejamento.md) (Auto-fix, grilling) e [0006](../architecture/decisions/0006-merge-pelo-agente.md) (merge pelo agente), [0019](../architecture/decisions/0019-main-verificada-e-juncao-por-sobreposicao.md) (quando juntar a `main`, registro por arquivo) e [0004](../architecture/decisions/0004-limpeza-automatica-de-branches.md) (limpeza); o que o CI roda está em [`docs/ci.md`](../ci.md).

## Ciclo

1. **Registro.** A mudança ganha o arquivo `registro/<id>.md`, no formato [abaixo](#registro-de-uma-mudança), como `aberta`, com a trilha proposta. `node scripts/changes.mjs` lista o que está aberto.
2. **Branch.** Com o plano aprovado, a mudança passa a `em andamento` e ganha um worktree com a branch `dev/<id-da-mudança>-<slug>`, criada a partir da `main` atual.
3. **Rascunho.** O primeiro commit vai junto com o push da branch e o PR em rascunho, com o título no formato dos commits e o corpo do [modelo](../../.github/pull_request_template.md). Cada push no rascunho roda só o job `static` (lint, catálogos, testes do CI, guardas de fonte). Empurre no fim de cada tarefa do plano, não a cada commit. Logo depois de abrir o PR, o agente liga o Auto-fix, sem perguntar: é obrigatório, e acorda a sessão em falha no CI, conflito e comentário de revisão. O GitHub não o exige e ele vale só para a sessão que o ligou. Num agente sem Auto-fix, o equivalente é acompanhar o CI até o merge.
4. **Gate local.** `pnpm lint`, `pnpm typecheck` e os testes focados do que foi tocado, mais a conferência na tela quando houver interface. Se o job `static` pediu `verify Windows locally`, também a [verificação do Windows](#verificação-do-windows). A suíte inteira não roda na máquina, salvo pedido.
5. **Branch atualizada.** Antes de marcar pronto (o rascunho só roda o `static`, então não custa uma execução), traga a `main` atual com `git merge main` (sem rebase, porque reescrever a branch publicada exige push forçado) e rode de novo o gate local se a `main` trouxe algo que toca a mudança.
6. **Pronto, uma vez.** Com o gate local verde e a `main` na branch e com o Auto-fix ligado, commite o ledger e o relatório (feature e remoção) e a mudança como `entregue`, com o link do PR. Depois, `gh pr ready`, que pede a execução completa do CI e não faz o merge. Para segurar a mudança, deixe-a em rascunho. Em feature e remoção, aplique antes o label `full-ci`. Essa execução roda no Linux os jobs que o `ci-scope` escolhe para a mudança; Windows e macOS ficam de fora enquanto as variáveis estiverem desligadas. Acompanhe com `gh pr checks` e `gh run view`, que só leem.
7. **CI vermelho, conflito ou revisão.** O agente resolve sem novo pedido, até ficar verde. Classifique cada falha (da mudança, anterior a ela, instável) com evidência, corrija com teste e junte as correções num push só: cada push num PR pronto roda a execução inteira de novo e cancela a anterior. Uma falha anterior à mudança só é classificada no PR, com evidência, e corrigida na mudança dona dela; não se trazem outras branches para o PR. **Re-execução única:** se o vermelho está só em testes que a mudança não toca (nem o arquivo de teste nem o módulo que ele cobre), o agente roda `gh run rerun <id> --failed` uma vez, sem pedido, e registra no PR a execução, os testes e o motivo. Se o mesmo teste falha de novo, o agente para e leva ao usuário; a entrada em `scripts/testing/ci-retry-list.json` é uma correção à parte, só de teste. Um teste tocado pela mudança nunca é re-executado: a falha se corrige. Disparar um workflow novo continua a pedido do usuário ([ADR 0006](../architecture/decisions/0006-merge-pelo-agente.md), item 7).
8. **Merge pelo agente.** Com o PR pronto, o agente acompanha o CI (`gh pr checks`, `gh run list`). Quando a última execução de cada workflow do último commit passou, o [`pr-needs-main.mjs`](#juntar-a-main-de-novo) saiu com o código 0, o estado `entregue` está na branch com o link do PR, o ledger e o relatório estão commitados e não há revisão aberta, ele faz o merge commit com `gh pr merge <n> --merge`, sem novo pedido: a autorização é do usuário e vale para toda mudança (ADR 0006). O squash troca os commits que o ledger cita por um só, que o ledger não conhece. Se a `main` avançou, só volte ao passo 5 quando o script responder SIM. Nenhum workflow faz o merge, e nada no GitHub o impede com o CI vermelho: o plano Free não tem regra de branch, então a conferência é do agente. Depois do merge, o agente roda o `scripts/clean-branches.mjs`, que apaga a branch remota se ela passar nas validações da [limpeza](#limpeza).
9. **Requisito faltando ou CI vermelho.** O agente não faz o merge e diz o que falta. Com o CI vermelho, o merge só sai a pedido do usuário, com a classificação da falha no PR.
10. **Verificada.** Depois de `entregue`, o usuário testa no ambiente funcional e a mudança passa a `verificada`. Publicado esse estado na `main`, o agente roda `node scripts/clean-branches.mjs`, que remove o worktree e a branch local.

## Juntar a main de novo

Com o PR verde, antes do merge:

```sh
node scripts/pr-needs-main.mjs dev/<id>-<slug>
```

O script só lê. Compara a branch publicada com a `main` desde a base comum e responde numa linha, para colar no PR, com o motivo e os arquivos:

| Código | Resposta | O que fazer |
| --- | --- | --- |
| 0 | não precisa da `main`, e a `main` está verde | merge |
| 1 | precisa da `main`, ou o script ficou em dúvida | passo 5, empurrar e esperar o CI |
| 2 | a `main` está vermelha, ou não deu para ler o CI dela | não fazer o merge |

A resposta é SIM quando há conflito de texto; o mesmo arquivo dos dois lados; a mesma pasta imediata; um arquivo que vale para tudo (dependências, configuração de build e de teste, CI, fixtures comuns, catracas) de um dos lados; ou uma base com mais de 10 merges ou 24 horas de atraso. Em documentos (`docs/`, `.superpowers/` e o Markdown da raiz) só conta o conflito de texto.

**Main vermelha.** O CI roda na `main` depois de cada merge, e é ele que pega o PR que quebra outro sem tocar os mesmos arquivos. Uma execução em curso não segura os merges; a última concluída com falha segura todos. Quem fez o merge que a quebrou classifica a falha: instável, a re-execução única; real, um PR de correção ou de reversão (`git revert -m 1 <merge>`), o que ficar pronto antes. Só esse PR entra com a `main` vermelha, com o próprio CI verde.

## Registro de uma mudança

`docs/changes/registro/<id>.md`:

```markdown
# AAAA-MM-DD-NN — título curto

| Campo | Valor |
| --- | --- |
| Trilha | correção, ajuste, feature ou remoção |
| Contexto | contexto principal, ou plataforma |
| Estado | aberta |
| Registro | |

O resumo, numa frase.

## Decisões

- **Citação:** “palavras literais do usuário”.
```

O `Registro` leva o link do PR e, em feature e remoção, os da spec e do plano. O plano curto e as decisões da mudança ficam no mesmo arquivo. O id vai sem slug no nome para que dois PRs com o mesmo id conflitem em vez de passar. O job `static` confere campos, estados, links, âncoras, roadmap e ledgers (`scripts/changes.test.ts`); na máquina, `bash .harness/check-context.sh`. Mudança que toca a interface diz também o nível de [impacto visual](../../.harness/design/classification.md) e o padrão que a cobre.

**Transição.** As mudanças com id até 2026-12-21 que já tinham linha na tabela do [`README.md`](README.md) e entrada no [`decisions.md`](decisions.md) podem terminar no formato antigo; entre elas ainda pode haver conflito de texto. Mudança com id a partir de 2026-12-22 e decisão com essa data ou posterior só entram no formato novo, e o `static` recusa o contrário.

## Limpeza

`scripts/clean-branches.mjs` apaga sem pedido, e só ele: a branch remota depois do merge, e o worktree com a branch local quando a mudança está `verificada` no registro da `origin/main`. Roda nos passos 8 e 10 e a cada sessão nova do Claude Code, em segundo plano (`.claude/settings.json`). Precisa do `gh` autenticado.

```powershell
node scripts/clean-branches.mjs --dry-run
```

Essa é a simulação, que só lista; sem `--dry-run`, o script apaga. A saída é uma tabela com cada branch, o commit, o resultado e o motivo. Validações, refeitas para cada item antes de apagar:

| Item | Validação |
| --- | --- |
| toda branch | o nome é `dev/<id>-<slug>`; há um PR dela com merge na `main`; nenhum PR aberto a usa como origem ou base; depois de `git fetch`, o commit dela está na `origin/main`; a mudança tem o arquivo dela ou uma linha só na tabela do registro e não está `descartada` |
| worktree e branch local | a mudança está `verificada`; não há alteração sem commit ou escondida do Git, stash da branch, nem merge, rebase, cherry-pick, revert ou bisect em curso |
| worktree | não é o principal, o atual nem um bloqueado; nenhum processo o usa; fora do commit, só há itens recriáveis: `node_modules`, `dist`, `dist-server`, `dist-native`, `dist-electron`, `dist-companion` e `*.tsbuildinfo` |

O que falha, dá erro ou não conclui fica, com o motivo. Não apague à mão o que o script manteve: resolva o motivo ou leve-o ao usuário. Um arquivo só local, por exemplo, vai para a `main` por uma mudança ou sai a pedido.

Para restaurar, pegue o commit em `.git/clean-branches.log`, no resumo da execução do Actions ou no PR, e rode `git branch <nome> <commit>`.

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

Enquanto valer [decisions.md#windows-fora-do-ci](decisions.md#windows-fora-do-ci), esta verificação está dispensada: o PR registra "Windows não verificado" com o motivo do aviso.

## Ledger

Em feature e remoção, o ledger (`.superpowers/sdd/<id>-<slug>/ledger.md`) abre com os oito campos do [modelo](../contexts/_templates/ledger.md), obrigatórios em mudança com id a partir de 2026-12-29 ([ADR 0039](../architecture/decisions/0039-dev-workflow-1-4-2.md)), com os links da spec, do plano e do grilling e com uma linha de estado no GitHub:

```markdown
Branch: `dev/<id>-<slug>` · PR: [#<n>](<url do PR>) · CI: [execução <id>](<url>) <verde | vermelho: jobs> em <commit>
```

A tabela segue igual: tarefa, commit e o teste que falhou primeiro. Ao fim de cada tarefa, atualize a linha de estado com a última execução. Correção e ajuste não têm ledger: o PR é o registro, e o registro de mudanças leva o link do PR. Se param ou mudam de mãos no meio, levam o bloco dos oito campos como checkpoint, conforme a [retomada](../../.harness/retomada.md).

## Handoff entre sessões

Uma sessão que para no meio da mudança deixa tudo no GitHub e no repositório, não no chat:

- os commits das tarefas concluídas empurrados para a branch da mudança;
- o ledger com a última tarefa concluída, a próxima e a linha de estado do CI;
- o corpo do PR com a lista de tarefas marcada até onde chegou.

Quem retoma segue a [retomada](../../.harness/retomada.md) e lê, nesta ordem: o registro de mudanças, o ledger, `gh pr view <n>` e `gh pr checks <n>`. Com o PR aberto, liga o Auto-fix na sessão nova. Um worktree novo da mesma branch sai de `git fetch origin dev/<id>-<slug>`; a branch publicada é a referência, não a cópia local de outra sessão.

## Custo do Actions

O repositório é público e os runners padrão do GitHub são gratuitos nele, então o Actions não cobra por minuto. Quatro variáveis do repositório (Settings → Secrets and variables → Actions → Variables) controlam os disparos pesados. O push na `main` roda, a não ser que `CI_MAIN_PUSH` valha `off`; os outros ficam desligados até a variável deles valer `on`:

| Variável | Controla |
| --- | --- |
| `CI_NIGHTLY` | a rodada noturna, com todas as plataformas |
| `CI_MAIN_PUSH` | a execução de cada push na `main` (lane main); ligada por padrão, e sem ela nenhum merge passa pelo `pr-needs-main.mjs` |
| `CI_MACOS` | o job de smokes do macOS e os shards do macOS |
| `CI_WINDOWS` | os jobs do Windows quando a mudança pode quebrá-lo, com `full-ci`, na `main` e na noturna; desligada por [decisions.md#windows-fora-do-ci](decisions.md#windows-fora-do-ci) |
