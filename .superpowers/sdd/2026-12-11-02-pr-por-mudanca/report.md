# Relatório — 2026-12-11-02, uma branch e um PR por mudança com o Actions como gate

Trilha `ajuste`, contexto `plataforma`. Decisão: [ADR 0002](../../../docs/architecture/decisions/0002-pr-por-mudanca-com-ci.md), em `proposed` até o merge. Fluxo: [`docs/changes/pull-requests.md`](../../../docs/changes/pull-requests.md).

## Resultado

| Commit | O que entrou |
| --- | --- |
| `7068c5f8` | Registro da mudança e ADR 0002. |
| `caebc3d6` | `ci.yml`: `static` e o gate `CI` só começam na rodada noturna com `CI_NIGHTLY=on` e no push na `main` com `CI_MAIN_PUSH=on`; o passo de seleção recebe `DMZ_CI_MACOS`, `off` salvo `CI_MACOS=on`. `ci-scope.mjs`: `withoutMacos` tira o job de smokes do macOS e os shards do macOS da seleção. Testes novos em `ci-scope.test.ts` e `ci-workflow.test.ts`. Seção “DmzBot's private repository” em `docs/ci.md`. |
| `f023579e` | `CI_WINDOWS`: o `ci.yml` passa `DMZ_CI_WINDOWS`, `off` salvo `CI_WINDOWS=on`, e `withoutWindows` tira os shards, o smoke CUA e os demais jobs do Windows da seleção. Com o Windows desligado, o job `static` escreve `verify Windows locally (<motivo>)` quando a mudança pode quebrar o Windows, inclusive no rascunho. |
| `43fdb0dc` | `AGENTS.md` (seções Git e Execução e verificação), guia de branch, PR, ledger e handoff, modelos de plano e relatório, registro com o link do PR e o modelo de PR em PT-BR (`.github/pull_request_template.md`). |

Regra nova do `AGENTS.md`: com o plano aprovado, o agente faz push da branch da mudança, abre o PR em rascunho, aplica `full-ci` e marca pronto uma vez; merge, push na `main` ou forçado, re-execução, labels novos e configurações do repositório só a pedido. O gate local fica com lint, typecheck e testes focados; o gate completo é o `CI` do PR pronto, só no Linux, com `full-ci` em feature e remoção.

Windows local: o usuário decidiu, depois da primeira entrega, “A verificação Windows eu prefiro que seja local”. O CI não roda Windows enquanto `CI_WINDOWS` não for `on`; quando o `static` pede `verify Windows locally`, o agente roda no Windows as checagens da tabela do guia (testes focados e `pnpm test:packaged-server`; `pnpm test:electron` se tocar `electron/`; os smokes CUA se tocar o controle do computador; em feature e remoção, a suíte dos shards do Windows com `OMB_VITEST_E2E=host`, em segundo plano) e registra no PR.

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

Instabilidade vista, fora da mudança: rodando só `ci-scope.test.ts` e `ci-workflow.test.ts` juntos, dois testes do grafo de imports estouraram os 40 s (“runs every test outside src/, scripts/ and electron/…” e “…reads a translation other than English…”) e, numa das rodadas, “runs main's checks for a version bump when the commit before it never ran” não leu a API falsa a tempo. Sozinhos, os dois primeiros passaram, e o terceiro passou 3 de 3; o caminho novo só age com `DMZ_CI_MACOS=off`. O workflow não foi executado de verdade: o Actions está desligado e disparar exige autorização.

Merge simulado (`git merge-tree`) com `dev/2026-12-09-10-retirar-servicos` e `dev/2026-12-10-08-rebranding-megadmz`: só `docs/changes/README.md` conflita, nas linhas novas do fim da tabela; `ci.yml`, `ci-scope.mjs` e os testes mesclam sozinhos com a 09-10.

## Desvios

- Não existe no repositório um “guia do handoff”; o handoff e a linha de estado do ledger foram escritos no guia novo `docs/changes/pull-requests.md`.
- O modelo de PR substitui o `.github/pull_request_template.md` herdado no mesmo caminho, em minúsculas: no Windows, renomear só a caixa para `PULL_REQUEST_TEMPLATE.md` cria um commit frágil, e o GitHub lê os dois nomes.
- A branch desta mudança é a do worktree do app, `claude/elegant-meitner-48cc65`, não `dev/2026-12-11-02-…`.
- O plano foi o pedido da sessão principal, sem aprovação do usuário nesta sessão; por isso a ADR está `proposed` e a mudança fica `em andamento`, não `entregue`, até push, PR e merge a pedido.
- As dependências foram instaladas no worktree com `pnpm install --frozen-lockfile --ignore-scripts`, sem versão nova.

## Pendências para o usuário

1. **Aprovar a regra e a ADR 0002**, ou pedir ajustes. Inclui confirmar a suíte do Windows inteira na máquina em feature e remoção, que é longa. O merge desta mudança é a aceitação.
2. **Ligar o Actions** no repositório (Settings → Actions → General). Sem isso nada roda.
3. **Criar o label** `full-ci`. O `windows` só faz diferença com `CI_WINDOWS` ligado.
4. **Variáveis.** Recomendação: deixar `CI_NIGHTLY`, `CI_MAIN_PUSH`, `CI_MACOS` e `CI_WINDOWS` sem valor (desligadas). Ligar `CI_MACOS` só quando uma mudança tocar o desktop no macOS, e desligar depois.
5. **Outros workflows que disparam sozinhos** assim que o Actions ligar, e não fazem sentido no repositório privado: `docker.yml` (em PR e no push na `main` com `server/**`, `src/**` e outros; no push publica imagem em `ghcr.io/xxxphenomxxx/dmzbot`), `docs.yml`, `release.yml` (push na `main` que muda `package.json`), `relay-image.yml`, `connector-rust.yml`, `connector-e2e.yml`, `npm-package.yml`, `browser-vendor-windows.yml`, `podman-service.yml`, `server-installer.yml`, `server-update-e2e.yml` e `windows-defender-check.yml` (label). Recomendação: desligá-los com `gh workflow disable <arquivo>` logo depois de ligar o Actions e decidir cada um numa mudança própria, depois da 09-10, que já reescreve `docker.yml` e apaga o connector e o relay.
6. **Método de merge.** Recomendado: merge commit, porque o ledger cita os commits de cada tarefa.
7. **Medir a cota.** `gh auth refresh -h github.com -s user` libera a leitura do billing para o agente; ou Settings → Billing.
8. **Alternativa estrutural.** Tornar o repositório público ou assinar o GitHub Pro libera regra de branch com o `CI` obrigatório (e, público, minutos sem cobrança).
9. **Publicar esta mudança.** Push desta branch (com o nome atual ou renomeada para `dev/2026-12-11-02-pr-por-mudanca`) e PR em rascunho, quando o usuário pedir. Ao mesclar com a 09-10 ou a 08, resolver a tabela do registro mantendo as linhas das duas.
