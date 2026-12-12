# Relatório — 2026-12-11-02, uma branch e um PR por mudança com o Actions como gate

Trilha `ajuste`, contexto `plataforma`. Decisão: [ADR 0002](../../../docs/architecture/decisions/0002-pr-por-mudanca-com-ci.md), `accepted` em 2026-12-11. Fluxo: [`docs/changes/pull-requests.md`](../../../docs/changes/pull-requests.md).

## Resultado

| Commit | O que entrou |
| --- | --- |
| `7068c5f8` | Registro da mudança e ADR 0002. |
| `caebc3d6` | `ci.yml`: `static` e o gate `CI` só começam na rodada noturna com `CI_NIGHTLY=on` e no push na `main` com `CI_MAIN_PUSH=on`; o passo de seleção recebe `DMZ_CI_MACOS`, `off` salvo `CI_MACOS=on`. `ci-scope.mjs`: `withoutMacos` tira o job de smokes do macOS e os shards do macOS da seleção. Testes novos em `ci-scope.test.ts` e `ci-workflow.test.ts`. Seção “DmzBot's private repository” em `docs/ci.md`. |
| `f023579e` | `CI_WINDOWS`: o `ci.yml` passa `DMZ_CI_WINDOWS`, `off` salvo `CI_WINDOWS=on`, e `withoutWindows` tira os shards, o smoke CUA e os demais jobs do Windows da seleção. Com o Windows desligado, o job `static` escreve `verify Windows locally (<motivo>)` quando a mudança pode quebrar o Windows, inclusive no rascunho. |
| `43fdb0dc` | `AGENTS.md` (seções Git e Execução e verificação), guia de branch, PR, ledger e handoff, modelos de plano e relatório, registro com o link do PR e o modelo de PR em PT-BR (`.github/pull_request_template.md`). |

Regra nova do `AGENTS.md`: com o plano aprovado, o agente faz push da branch da mudança, abre o PR em rascunho, aplica `full-ci` e marca pronto uma vez; merge, push na `main` ou forçado, re-execução, labels novos e configurações do repositório só a pedido. O gate local fica com lint, typecheck e testes focados; o gate completo é o `CI` do PR pronto, só no Linux, com `full-ci` em feature e remoção.

Windows local: o usuário decidiu, depois da primeira entrega, “A verificação Windows eu prefiro que seja local”. O CI não roda Windows enquanto `CI_WINDOWS` não for `on`; quando o `static` pede `verify Windows locally`, o agente roda no Windows as checagens da tabela do guia (testes focados e `pnpm test:packaged-server`; `pnpm test:electron` se tocar `electron/`; os smokes CUA se tocar o controle do computador) e registra no PR. A suíte inteira do Windows só roda se for indispensável, a pedido do usuário, também em feature e remoção (“Só o focado, suíte inteira apenas se for indispensável”).

## O que foi medido no GitHub (`gh`, só leitura, 2026-12-11)

- `XxxPhEnOmxxX/DmzBot`: privado, conta pessoal, não é fork no GitHub, só a branch `main`.
- **Actions desligado** (`enabled: false`) e 0 execuções no histórico, então não há duração real para medir.
- Nenhuma variável e nenhum segredo de Actions: `BOAT_CI` não existe (a Boat nunca roda) e nenhum job do `ci.yml` precisa de segredo; o deploy do broker avisa e pula sem `CLOUDFLARE_API_TOKEN`.
- Proteção de branch e rulesets: 403, exigem GitHub Pro num repositório privado. O `CI` não pode ser obrigatório no GitHub.
- Labels `full-ci` e `windows`: não existem.
- Consumo da cota: a API de billing pede o escopo `user`, que o token do `gh` não tem (`gist, read:org, repo, workflow`); não pedi a ampliação.
- Cota pela documentação do GitHub: US$ 12 por mês no Free, por minuto (Linux US$ 0,006, Windows US$ 0,010, macOS US$ 0,062), bloqueio quando acaba sem forma de pagamento.

Estimativas por execução, a partir das durações de `docs/ci.md`: rascunho cerca de US$ 0,05; PR pronto que toca o servidor, só Linux, cerca de US$ 0,80; Windows, se `CI_WINDOWS` for ligado, mais cerca de US$ 0,90; smokes do macOS, mais cerca de US$ 1,25; push na `main` cerca de US$ 3; rodada noturna com macOS cerca de US$ 12. Sem os desligamentos, o primeiro merge seguido de uma noite gastaria a cota do mês.

## Testes e gate

Teste primeiro: com o `ci-scope.mjs` e o `ci.yml` antigos, os testes novos e ajustados falharam pelo motivo esperado (`MACOS_CHECKS` indefinido, `withoutMacos is not a function`, `static.if` indefinido, `gate.if` e `env` antigos): 8 falhas da mudança.

Depois da implementação, no Windows desta sessão:

- `pnpm exec vitest run scripts/ci-scope.test.ts scripts/ci-linux-lanes.test.ts scripts/ci-workflow.test.ts scripts/testing/verification-docs.test.ts` (o passo do `static`): 4 arquivos, 293 aprovados, 1 pulado; depois do `CI_WINDOWS`, 303 aprovados, 1 pulado. Os 10 testes do Windows falharam antes da implementação (`withoutWindows is not a function`, Windows ainda selecionado, aviso ausente, `DMZ_CI_WINDOWS` indefinido).
- Guardas de fonte do `static` mais `scripts/pre-push-check.test.ts`: 28 arquivos, 111 aprovados, 2 pulados, 3 todo.
- Testes de docs (`analytics-docs`, `model-providers-docs`, `vocabulary`): 3 arquivos, 19 aprovados.
- `pnpm lint`: saída 0.

Instabilidade vista, fora da mudança: rodando só `ci-scope.test.ts` e `ci-workflow.test.ts` juntos, dois testes do grafo de imports estouraram os 40 s (“runs every test outside src/, scripts/ and electron/…” e “…reads a translation other than English…”) e, numa das rodadas, “runs main's checks for a version bump when the commit before it never ran” não leu a API falsa a tempo. Sozinhos, os dois primeiros passaram, e o terceiro passou 3 de 3; o caminho novo só age com `DMZ_CI_MACOS=off`.

Merge simulado (`git merge-tree`) com `dev/2026-12-09-10-retirar-servicos` e `dev/2026-12-10-08-rebranding-megadmz`: só `docs/changes/README.md` conflita, nas linhas novas do fim da tabela; `ci.yml`, `ci-scope.mjs` e os testes mesclam sozinhos com a 09-10.

Gate local no commit `d39ec4321d` (Windows), antes de marcar o PR pronto:

| Comando | Resultado |
| --- | --- |
| `pnpm lint` | saída 0 (3,4 s) |
| `pnpm typecheck` | saída 0 (39,0 s) |
| `pnpm exec vitest run scripts/ci-scope.test.ts scripts/ci-linux-lanes.test.ts scripts/ci-workflow.test.ts scripts/testing/verification-docs.test.ts` | `Test Files 4 passed (4)`, `Tests 293 passed \| 1 skipped (294)` (132 s) |
| `pnpm test:packaged-server` | 8 de 8 aprovados, saída 0 (48,9 s); pedido pelo aviso do `static` “verify Windows locally (.gitattributes)” |

Falhas conhecidas do PR #1 em rascunho:

- **Server installer:** anterior à 02, corrigida pela 2026-12-11-03 (PR #2); as mudanças não se misturam.
- **Podman service** (execução 48889228974): anterior, do rebranding 2026-12-09-09 (`c5c8547548`): `deploy/e2e/podman.sh` chama `dmzbot` sobre a imagem publicada `ghcr.io/milind-soni/openmausbot:v0.1.165`, que não tem o comando (“crun: executable file `dmzbot` not found in $PATH”). O workflow está desligado manualmente; a correção é a 2026-12-11-06.
- **`CI` de rascunho:** só o job `static` roda e o gate `CI` avisa que é rascunho.

A classificação do `CI` do PR pronto fica no corpo do PR.

Execução 48901395464 (head `4904cc921a`): `typecheck + build` e `package + smoke (Ubuntu 24.04 x64)` falharam com `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` (cerca de 2004 MB) no `vite build` (no pacote, via `pnpm package:linux:offline`). Classificação: **da 02**, que fez do CI do repositório privado o gate; o `ci.yml` não define `NODE_OPTIONS` e o `release.yml` define `--max-old-space-size=4096`. Teste novo em `scripts/ci-workflow.test.ts` (“gives the build and the Linux package the 4 GB Node heap…”), vermelho antes (`build: expected undefined to be '--max-old-space-size=4096'`) e verde depois; correção: `env.NODE_OPTIONS` nos jobs `build` e `package-linux`, em `docs/ci.md` uma frase sobre o heap.

Classificação das demais falhas da execução 48901395464: renderer smoke (`team-share-ui.e2e.test.ts:58`, “Upload on GitHub”, tirado pela 2026-12-10-03) é anterior, correção 2026-12-11-07 (aberta); vitest `social-posts-template` (ENOENT do NOTICE) é anterior, 2026-12-11-05; behavior evals (TS2353 em `coordination-world.ts:22`) é anterior, 2026-12-10-07; Server installer é anterior, 2026-12-11-03. `typecheck + build` e `package + smoke` (heap) são da 02 e a correção é o commit `5046d9c4a6`.

## Desvios

- Não existe no repositório um “guia do handoff”; o handoff e a linha de estado do ledger foram escritos no guia novo `docs/changes/pull-requests.md`.
- O modelo de PR substitui o `.github/pull_request_template.md` herdado no mesmo caminho, em minúsculas: no Windows, renomear só a caixa para `PULL_REQUEST_TEMPLATE.md` cria um commit frágil, e o GitHub lê os dois nomes.
- A branch desta mudança é a do worktree do app, `claude/elegant-meitner-48cc65`, não `dev/2026-12-11-02-…`.
- Plano e ADR aprovados pelo usuário em 2026-12-11 (ver [`docs/changes/decisions.md`](../../../docs/changes/decisions.md)). A mudança fica `em andamento` até o `CI` verde e o merge a pedido; só então `entregue`.
- As dependências foram instaladas no worktree com `pnpm install --frozen-lockfile --ignore-scripts`, sem versão nova.
- A correção do heap do CI (Q15) entra na branch da 02 num único push, depois que a execução atual terminar, e não no commit do gate local.

## Pendências para o usuário

1. **Merge a pedido do PR #1**, por merge commit, com o `CI` verde na última execução ou, só desta vez, com todas as falhas comprovadamente anteriores à 02 (decisão de 2026-12-11 em `docs/changes/decisions.md`). Depois, o commit único de registro na `main` (linha `entregue` com o link do PR e o hash do merge).
2. **Repositório (estado em 2026-12-11).** Actions ligado; o label `full-ci` existe; nenhuma variável `CI_*` existe, então todos os disparos caros estão desligados. Desligados manualmente: `docker.yml`, `docs.yml`, `npm-package.yml`, `podman-service.yml` e `release.yml`. `connector-e2e`, `connector-release`, `connector-rust` e `relay-image` saem com o PR. `release.yml` (desligado) ainda chama `connector-release.yml` e `relay-image.yml`, que deixam de existir; ajuste numa mudança própria antes de religá-lo.
3. **O que o merge dispara.** Só o `ci-stop-closed` (cerca de 1 minuto) e o `ci.yml` com todos os jobs pulados. Os 15 commits da 2026-12-09-10 entram com este merge.
4. **Medir a cota.** `gh auth refresh -h github.com -s user` libera a leitura do billing para o agente; ou Settings → Billing.
5. **Alternativa estrutural.** Tornar o repositório público ou assinar o GitHub Pro libera regra de branch com o `CI` obrigatório (e, público, minutos sem cobrança).
6. **Falha do Podman.** Mudança 2026-12-11-06, aberta no registro.
