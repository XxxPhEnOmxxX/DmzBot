# ADR 0002 — Uma branch e um pull request por mudança, com o GitHub Actions como gate

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-11 |
| Escopo | plataforma |
| Alterada por | [ADR 0003](0003-merge-automatico-e-grilling-no-planejamento.md), nos itens 1 e 3: merge automático e sem commit de registro na `main`; [ADR 0004](0004-limpeza-automatica-de-branches.md), no item 1: apagar a branch remota; [ADR 0006](0006-merge-pelo-agente.md), item 7: a re-execução única; [ADR 0019](0019-main-verificada-e-juncao-por-sobreposicao.md), nos itens 3 e 4: o push na `main` roda por padrão e a branch só junta a `main` com sobreposição |

## Contexto e problema

Cada mudança já tem uma branch `dev/<id>-<slug>` e um worktree locais, mas o fluxo para aí: o `AGENTS.md` só permite push a pedido, nada vai ao GitHub e o gate é a suíte inteira rodada na máquina do usuário, que leva horas na cópia Linux (WSL). O usuário quer abrir um pull request por mudança e usar o GitHub Actions como gate.

Fatos levantados com `gh`, só leitura, em 2026-12-11:

- `XxxPhEnOmxxX/DmzBot` é privado, de conta pessoal, sem fork de origem no GitHub; só a branch `main` existe lá.
- O Actions está desligado no repositório (`actions/permissions` → `enabled: false`) e nunca rodou (0 execuções). Não há variáveis nem segredos de Actions; `BOAT_CI` não existe, então a Boat nunca é usada.
- Proteção de branch e rulesets respondem 403 (“Upgrade to GitHub Pro or make this repository public”): no plano Free, um repositório privado não pode exigir o check `CI` antes do merge.
- A cota do plano Free é de US$ 12 por mês em computação, debitada por minuto de cada runner: Linux 2 núcleos US$ 0,006, Windows US$ 0,010 e macOS US$ 0,062 (documentação do GitHub, “GitHub Actions billing” e “Actions runner pricing”, lida em 2026-12-11). Sem forma de pagamento, o uso é bloqueado quando a cota acaba.

Estimativa a partir das durações registradas em `docs/ci.md` (não medidas neste repositório): o rascunho custa cerca de US$ 0,05 por push; um PR pronto que toca o servidor só no Linux, cerca de US$ 0,80; o job de smokes do macOS soma cerca de US$ 1,25 por execução; um push na `main` (lane main, com Windows e macOS) cerca de US$ 3; e uma rodada noturna com os shards do macOS, cerca de US$ 12, a cota do mês inteira.

## Decisão

1. **Uma branch e um PR por mudança.** A branch é `dev/<id-da-mudança>-<slug>`, num worktree próprio. Aprovado o plano da mudança, o agente pode, sem pedir de novo, fazer push dessa branch, abrir o PR dela em rascunho e marcá-lo como pronto para revisão uma vez, quando o gate local passou. Merge, push forçado, apagar branch remota, voltar a marcar pronto, re-executar ou disparar workflow, criar label e alterar configuração do repositório exigem pedido explícito do usuário. Nenhum push vai para a `main`, salvo o commit único do item 3.
2. **Rascunho para as checagens baratas, pronto uma única vez.** Enquanto o PR é rascunho, cada push roda só o job `static`. O agente marca o PR como pronto quando o gate local passou e a branch está atualizada com a `main`; essa execução roda a suíte que o `scripts/ci-scope.mjs` escolhe para a mudança. Feature e remoção levam o label `full-ci`, que no CI roda todas as checagens no Linux. Um push num PR pronto cancela a execução anterior do mesmo PR (concurrency por número do PR).
3. **O gate passa a ser o PR.** O gate local fica com `pnpm lint`, `pnpm typecheck` e os testes focados do que foi tocado; a suíte completa (`pnpm test` e os jobs do CI) roda no Actions. Sem regra de branch no plano Free, o check `CI` verde é exigido por este contrato: o merge só acontece a pedido do usuário, com o `CI` verde na última execução do PR e a branch contendo a `main` atual. O pedido de merge autoriza também um único commit na `main`, só em `docs/changes/README.md`, que marca a linha `entregue` com o link do PR e o hash do merge; `entregue` exige `CI` verde e merge.
4. **Disparos caros desligados por padrão, por variável do repositório.** No `ci.yml`, a rodada noturna só roda com `CI_NIGHTLY` igual a `on`, o push na `main` só com `CI_MAIN_PUSH` igual a `on`, os jobs do macOS (smokes e shards) só com `CI_MACOS` igual a `on` e os do Windows (shards, smokes, identidade e driver do navegador) só com `CI_WINDOWS` igual a `on`. Sem as variáveis, essas execuções são puladas sem gastar minutos, e o `CI` continua a ser avaliado pelos jobs selecionados.

5. **Windows verificado na máquina do mantenedor.** Decisão do usuário em 2026-12-11: “A verificação Windows eu prefiro que seja local”. O agente trabalha no Windows; quando o job `static` diz `verify Windows locally (<motivo>)` (no rascunho ou no PR pronto), ele roda no Windows, antes de marcar pronto, as checagens focadas de [`docs/changes/pull-requests.md`](../../changes/pull-requests.md) e registra o resultado no PR. Também em feature e remoção, a suíte inteira do Windows só roda se for indispensável, a pedido do usuário (“Só o focado, suíte inteira apenas se for indispensável”).

## Alternativas

- **Manter o gate local e só publicar o PR para revisão.** Mantém as horas de suíte no WSL, que é o problema a resolver.
- **Tirar os gatilhos `schedule` e `push` do `ci.yml`.** Economiza o mesmo, mas exige mudar o código para religar e afasta o workflow do upstream; a variável religa pela tela de configurações.
- **Rodar o push na `main` para pegar dois PRs verdes que quebram juntos.** Custa cerca de US$ 3 por merge com Windows e macOS; com uma mudança em andamento por vez e a regra de atualizar a branch antes do merge, o PR já testou o que entra.
- **Windows no Actions quando a mudança pode quebrá-lo.** Era o comportamento herdado (cerca de US$ 0,90 por execução, e o minuto de Windows custa 1,7 vez o de Linux); o usuário preferiu a verificação local.
- **Tornar o repositório público ou assinar o GitHub Pro.** Liberaria regras de branch (e, público, minutos sem cobrança), mas é decisão do usuário fora desta mudança.

## Consequências

- O gate deixa de depender da máquina do usuário e o resultado fica no PR, ligado ao ledger da mudança.
- Sem regra de branch, nada impede tecnicamente um merge com o `CI` vermelho; o controle é este contrato e o pedido do usuário.
- Com `CI_MACOS` desligado, nenhuma execução testa o macOS; com `CI_WINDOWS` desligado, o Windows depende da verificação local, que o agente registra no PR. Com `CI_MAIN_PUSH` desligado, um problema que só aparece com a `main` mais nova depende da atualização da branch antes do merge. Com `CI_NIGHTLY` desligado, os arquivos e2e lentos que o `ci-scope` adia nos PRs só rodam com o label `full-ci`.
- O primeiro push de uma mudança publica a branch no GitHub (repositório privado). Segredos continuam fora de logs e commits; o CI roda sem segredos.

## Migração e verificação

O usuário liga o Actions no repositório, cria o label `full-ci` e decide as variáveis. Os testes `scripts/ci-scope.test.ts` e `scripts/ci-workflow.test.ts` travam os desligamentos por variável. A primeira mudança feita no fluxo novo confirma a regra: PR em rascunho com só o `static`, uma execução completa ao marcar pronto, `CI` verde antes do merge. Aceita pelo usuário em 2026-12-11; entra em vigor com o merge da mudança 2026-12-11-02 (o commit de registro pós-merge é a primeira aplicação da regra).
