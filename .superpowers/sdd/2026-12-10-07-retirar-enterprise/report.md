# Relatório — 2026-12-10-07, retirar a camada Enterprise do OpenMausBot

## Resultado

Remoção concluída na branch `dev/2026-12-10-07-retirar-enterprise` (PR #3). Spec: [2026-12-10-retirar-enterprise](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-10-retirar-enterprise.md). Plano: [2026-12-10-retirar-enterprise](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-10-retirar-enterprise.md). Ledger: [ledger.md](ledger.md).

- A pasta `enterprise/` saiu, com a licença, a edição e o limite de assentos. `admin`, `billing`, `budgets` e `whitelabel` ficam ativos pela própria configuração.
- Sai o login no workspace hospedado: com `OMB_ADMIN_URL`, `OMB_ADMIN_WORKSPACE` ou `OMB_ADMIN_MEMBERSHIP`, o servidor recusa a inicialização.
- Commits da implementação: `f3ed7563`, `5d8c5c04`, `ebaeed88`, `ef3b45cb`, `f51371ce`, `758974b7`, `7691ad7c`, `8eccdf3f` e `d905b5299e`.
- Commits da finalização: `3d82abf9ea` (evals) e `727034f71c` (guias de `docs/`), mais o commit dos documentos da entrega.
- No mesmo PR, com decisão registrada: correções 2026-12-11-05, 07, 08 e 10, só de teste e verificação, para a `main` ficar verde.

## Testes e gate

- Gate completo da 2026-12-09-10 no WSL sobre `298722986a`, que contém a 07 (ver o [relatório da 10](../2026-12-09-10-retirar-servicos/report.md)): lint, typecheck, i18n e build passam; Electron 2.697/2.711 com um flake; vitest reclassificado.
- Correção da classificação dos 5 testes "anteriores": os 4 de `evals/` são da 07. Falham em `1beda5d2d4` e passam em `daf030fa85`; a causa é `7691ad7c6d`, que tirou um parâmetro de `launchVerificationServer` e não ajustou `evals/runners/coordination-world.ts:22`. Corrigidos em `3d82abf9ea`. `src/lib/social-posts-template.test.ts` é anterior à 07: falha com ENOENT do `NOTICE` da raiz, movido pela 2026-12-10-06 em `6987897bfa`, nas duas bases. Vira a correção 2026-12-11-05.
- `pnpm test:packaged-server` em `1beda5d2d4` (Windows): 8/8 verificações, 58,5 s, código 0.
- Depois da correção, em árvore descartável no WSL (Node 22): os 4 arquivos de `evals/` passam (4 arquivos, 36 testes); `tsc -p evals/tsconfig.json` sai com 0; `verification-docs` e `analytics-docs` passam (2 arquivos, 8 testes); `oxlint --deny-warnings evals docs` sem avisos nem erros.
- Gate local com as correções: ver o [ledger](ledger.md).
- Agregador `CI` com `full-ci`: roda com o PR pronto; a execução está no [PR #3](https://github.com/XxxPhEnOmxxX/DmzBot/pull/3).

## Conferência

- Fixture isolada (`scripts/control-omb.ts launch`, `1beda5d2d4`): o servidor sobe sem licença e `/api/health` responde 200. `GET /api/edition` e `GET /api/license` respondem 404 ("no route"). `PUT /api/config` com `budgets` (`monthlyUsd` 12,5 e `warnAtPercent` 60) e `billing` com preços responde 200 e lê de volta igual; `GET /api/usage` traz o teto. O boot com `OMB_ADMIN_URL`, `OMB_ADMIN_MEMBERSHIP` e `OMB_ADMIN_WORKSPACE`, cada uma sozinha, sai com código 1 e "DmzBot startup failed: hosted workspaces are not available in DmzBot. Remove OMB_ADMIN_URL, OMB_ADMIN_WORKSPACE and OMB_ADMIN_MEMBERSHIP from the server's environment, then start it again." Não verificado: usuário não admin barrado; a fixture não cria um, e a revisão do código confirma que essas rotas ficam fora de `CLIENT_ALLOW`.
- Tela (fixture de `docs/verification/chat-polish.md`): Configurações em Midnight e Daylight, 1440 e 390 px, na visão geral, em People e em Spending (uso, limite mensal salvo e mostrado como "Within the limit", preços de venda). Nenhuma menção a licença, edição ou Enterprise, nenhuma chamada a `/api/license` ou `/api/edition` e nenhum overflow em 390 px. Instalações não verificada: só aparece com agente de frota.
- Revisão do diff dos 9 commits da 07, contíguos: nenhum bug nem permissão mais aberta; o boot recusa as três variáveis, inclusive vazias.

## Desvios

- Os desvios do [ledger](ledger.md): ordem das tarefas, arquivos apagados além da lista, `launchVerificationServer` sem o quinto parâmetro, linha `edition` de `apps/docs`, frota sem `--license-key` e `approvalMode: "full"` sempre recusado.
- `d905b5299e` ficou fora da tabela do ledger até a finalização.
- O CODEOWNERS perdeu também `/server/enterprise.ts` e `/server/enterprise.test.ts`, que ainda existem. Só registrado.
- Regressão dos evals: corrigida na finalização, com TDD (`3d82abf9ea`), e a classificação do gate da 10 corrigida acima.
- Guias de `docs/` que descreviam o modo hospedado como disponível corrigidos na finalização (`727034f71c`), preservando resultados históricos de verificação.

## Pendências

- Sem mudança planejada: código morto do modo hospedado, chamada a `slack-management`, comentários de entitlement em `server/brand.ts:1` e `server/config.ts:303,310`, caso de `OMB_ADMIN_WORKSPACE` sozinho em `server/hosted-workspace-refused.test.ts` e recusa depois da reserva da pasta de dados em `server/index.ts:~660`.
- `apps/docs/` (`server-plan.mdx`, `connected-servers.mdx`) segue com a 2026-12-10-04.
- `evals/` fica fora do `pnpm typecheck`: só o job `behavior-evals` do CI roda `tsc -p evals/tsconfig.json`, e não em rascunho. Sem mudança aberta; decisão do usuário.
- Erro de hidratação do React em "Your account" (`<div>` dentro de `<p>`, `ScopeLine`/`YouAvatar`), sem relação com a 07.
- O original não rastreado do ledger no checkout principal.
