# Ledger — 2026-12-10-07, retirar a camada Enterprise do OpenMausBot

Plano: [2026-12-10-retirar-enterprise.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-10-retirar-enterprise.md). Spec: [2026-12-10-retirar-enterprise.md](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-10-retirar-enterprise.md). Grilling: [grilling.md](grilling.md). Retiradas puras sem teste novo, pela decisão “Retiradas sem teste novo na mudança 07”.

Branch: `dev/2026-12-10-07-retirar-enterprise` · PR: [#3](https://github.com/XxxPhEnOmxxX/DmzBot/pull/3) · CI: a execução completa é a do PR pronto, com `full-ci`

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, spec e plano | `f3ed7563` | — (documentação) |
| 1. Marca, orçamento, cobrança e frota sem licença | `5d8c5c04` | `server/brand.test.ts` e `server/spend.test.ts` sem `isEntitled` (4 falhas), `server/index.test.ts` esperando 404 “No fleet agent” em `/api/fleet` (recebia 403), `server/spend-cap-api.test.ts` sem a camada falsa (o teto não valia) |
| 2. Interface sem licença nem edição | `ebaeed88` | `src/components/UsageBudget.test.ts` e `WorkspacesSection.test.ts` sem `edition` (3 falhas) |
| 4. Sem login hospedado; o boot recusa o modo hospedado | `ef3b45cb` | `server/hosted-workspace-refused.test.ts`, novo: com `OMB_ADMIN_URL` ou `OMB_ADMIN_MEMBERSHIP`, código 1 e a linha que nomeia as variáveis (2 falhas) |
| 6. Connector sem licença | `f51371ce` | — (retirada pura; `connector/test/customer-run.test.ts` e `fake-admin.ts` atualizados) |
| 7. Implantação, CI e build | `758974b7` | — (retirada pura; `scripts/server-installer.test.ts` e `scripts/ci-scope.test.ts` atualizados) |
| 3 e 5. Servidor sem licença, edição e assentos; sem `enterprise/` | `7691ad7c` | — (retirada pura; `enterprise.test.ts` reduzido à configuração do modo hospedado, `request-auth`, `fleet*`, `bot-box/env`, `config`, `acp`, `cline`, `chat-mcp-tools`, `incidents.e2e`, `spend-cap-goal.e2e` e `verification-docs` atualizados) |
| 8. Documentação e charter | `8eccdf3f` | — (documentação); `verification-docs` e `analytics-docs` aprovados |
| 8 (complemento). Charter de integrações sem o Slack hospedado | `d905b5299e` | — (documentação) |
| Finalização. Evals: `coordination-world.ts` com o room na posição certa | `3d82abf9ea` | `evals/evals.test.ts`, `evals/golden/golden.test.ts`, `evals/runners/run-skill-bench.test.ts` e `evals/runners/run-learned-skill-bench.test.ts`: 4 arquivos falhando com `extraProviders.includes is not a function`, vermelhos na main `1beda5d2d4` e verdes em `daf030fa85` |
| Finalização. Guias de `docs/` sem o modo hospedado | `727034f71c` | — (documentação); `verification-docs` e `analytics-docs` aprovados |

## Desvios do plano

- **Ordem.** A Tarefa 4 veio antes da 3, e a 3 foi junto com a 5 no mesmo commit: tirar a licença de `server/enterprise.ts` quebra o typecheck de `enterprise/server/workspace-access.ts`, então a pasta saiu no mesmo commit.
- **Arquivos apagados além da lista do plano**, todos do login hospedado ou da licença: `server/hosted-slack.ts`, `server/routes/hosted-slack.ts` e seus testes (a rota dependia do login), `server/hosted-contract.ts` (o contrato do login com o portal), `server/hosted-models-api.test.ts` (todos os casos sobem o servidor em modo hospedado, que agora é recusado) e os guias `docs/verification/enterprise-license.md`, `hosted-workspaces.md` e `hosted-slack-management.md`.
- **`launchVerificationServer`** perdeu o quinto parâmetro (a camada falsa); os 151 chamadores tiveram esse argumento posicional retirado.
- **`apps/docs/content/docs/security/analytics.mdx`** perdeu a linha `edition`: `scripts/testing/analytics-docs.test.ts` exige que ela seja igual a `docs/analytics.md`.
- **Frota.** `--license-key` e a gravação de `OMB_LICENSE_KEY` nos workspaces criados saíram. Um workspace criado com `--portal` recebe `OMB_ADMIN_URL` e não sobe mais.
- **`POST /api/bots/:id/tasks`** com `approvalMode: "full"` agora é sempre recusado (antes só passava com a política de acesso total do workspace compartilhado, que dependia do login hospedado).

## Restos para mudanças futuras

- A interface ainda chama `GET /api/bots/:id/slack-management` (`src/components/bot-settings/useSlackManagement.ts`); sem a rota, a resposta é 404 e o link não aparece. Sai com o resto do modo hospedado.
- `OMB_ADMIN_*` e o código que só serve ao modo hospedado (`hosted-models`, drivers, MCPs, `workspaceMembership`) continuam, mortos em tempo de execução porque o boot recusa o modo.


## Verificação e entrega

- **Gate.** O gate completo da 2026-12-09-10 sobre `298722986a` (contém a 07): lint, typecheck, i18n e build passam; Electron 2.697/2.711 com um flake. Classificação corrigida: os 4 testes de `evals/` são da 07 (corrigidos em `3d82abf9ea`); `src/lib/social-posts-template.test.ts` é anterior à 07 (2026-12-11-05).
- **Empacotado.** `pnpm test:packaged-server` em `1beda5d2d4` (Windows): 8/8 verificações, 58,5 s, código 0.
- **Evals e docs, após a correção (WSL, árvore descartável do working tree).** Os 4 arquivos de `evals/`: 4 arquivos e 36 testes passam. `tsc -p evals/tsconfig.json`: código 0. `scripts/testing/verification-docs.test.ts` e `analytics-docs.test.ts`: 2 arquivos e 8 testes passam (o segundo precisa de um repositório Git na árvore). `oxlint --deny-warnings evals docs`: 0 avisos e 0 erros.
- **Fixture isolada (`1beda5d2d4`).** Sobe sem licença; `/api/health` 200; `GET /api/edition` e `/api/license` 404; `PUT /api/config` com `budgets` e `billing` retorna 200 e lê de volta igual; `GET /api/usage` traz o teto; o boot com cada uma das três `OMB_ADMIN_*` sai com código 1 e a mensagem que as nomeia. Não verificado: usuário não admin barrado.
- **Tela.** Configurações em Midnight e Daylight, 1440 e 390 px, sem menção a licença, edição ou Enterprise e sem chamadas a `/api/license` ou `/api/edition`. Instalações não verificada.
- **Revisão do diff.** Dos 9 commits da 07: sem bug nem permissão mais aberta.
- **Entrega.** Commits `3d82abf9ea` e `727034f71c`, mais o de documentos da entrega.
- **Correções no mesmo PR** (decisão “As correções 05, 07, 08 e 10 entram na branch da 07”): 2026-12-11-05 `25425c05d0`, 2026-12-11-07 `034de68220`, 2026-12-11-08 `8374aa918d` e 2026-12-11-10 `a1580e6071`. Na 10, o anel da busca ficou visível por 1,77 s no app real, menos que as leituras e a captura que o teste fazia antes de procurá-lo.
- **Gate local com as correções (`a1580e6071`).** WSL: `pnpm lint`, `pnpm typecheck` e `tsc -p evals/tsconfig.json` com código 0; em `8374aa918d`, testes focados com 11 arquivos aprovados e 1 pulado (`team-share-ui.e2e`, sem o navegador de teste na máquina). Windows: 8 arquivos e 58 testes aprovados, 1 pulado, e `pnpm test:packaged-server` com 8/8 verificações. Os dois e2e de interface (`team-share-ui` e `control-omb-ui`) e a verificação do pacote Linux só rodam no CI.
- **CI completo em `40f695b272`** ([execução 48921093022](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/48921093022)): vermelho em 2 de 17 jobs, por falhas anteriores à 07 que as primeiras escondiam. Pacote Linux: o verificador exigia o marcador `package-type`, que não existe sem origem de atualização; corrigido em `024e20a8d2` (2026-12-12-01), com o broker da Composio e a pasta de dados antiga do smoke, que falhariam em seguida. Vitest 8/8: `vocabulary.test.ts` estourou 40 s (39,8 s na execução anterior); 120 s em `d6e05cd938` (2026-12-12-02).
