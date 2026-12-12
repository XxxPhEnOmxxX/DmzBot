# Relatório da 2026-12-12-07 (parcial: gate completo em andamento)

Branch `dev/2026-12-12-07-iam-identidade`, PR 9 em rascunho, empurrada em `7c67463b20`. Não marquei `gh pr ready`, não apliquei label e não disparei workflow.

## Commits por tarefa

| Tarefa | Commit |
| --- | --- |
| Decisões (CSP adiada, `/api/brand` pública, `identity.db` fora do backup) | `07b01c0398` |
| 11 TextField, DataList, DESIGN.md | `5f0911ac0a` |
| 12 telas públicas | `a1cfb3db51` |
| 13 Minha conta, Pessoas, Segurança, reautenticação | `af243d02da` |
| 14 galeria e conferência visual | `7253b713a2` |
| 15 charter, ASVS, guia de verificação, caminhada de aceitação | `7c67463b20` |

## Gate local (Windows)
lint 0, typecheck 0, i18n:check válido, check:contrast passa, focados por tarefa passam (ver ledger). A caminhada `server/testing/identity-acceptance.ts` passa nos 16 passos.

## Gate completo no WSL (Linux, Node 24), em andamento
Passaram: install, lint, typecheck, i18n:check, check:contrast, build, packaged-server.
Falhou: `test:electron`, 1 teste em `electron/vendor-updater.node-test.mjs:242` ("Electron relaunch waits for deferred cleanup ...", `parentAlive` true em vez de false). Não toquei esse código; falta confirmar na base `49ee117b3d`.
Vitest completo: em curso na cópia `~/dmzbot-iam`, com o progresso em `~/gate-iam/progress.txt`. Não há classificação final ainda (nova, anterior à 07, instável). Falhas vistas até agora: `server/index-16.test.ts` (fetch failed) e outras duas, por classificar.

## Não feito ainda
- Resultado e classificação do vitest completo; checagens do Windows (`pnpm test:packaged-server`, `pnpm test:electron`); marcar a 07 como `entregue` no registro.
- A etapa do ledger com os números finais do gate.

## Desvios e decisões para a orquestradora
1. Tarefa 13: o código veio antes de `identity-settings.dom.test.ts` (os testes passaram de primeira); registrado no ledger.
2. Eventos de identidade na `ActivitySection`: não feitos, porque nenhuma rota expõe a auditoria. Opções: (a) `GET /api/identity/audit` só para admin, paginada; (b) deixar para a 08 (Auditoria). Nada escolhido.
3. `shared/settings-places.ts` é gerado; o script direto falha por import sem extensão (anterior à 07), então regenerei por um teste temporário.
4. CSP completa adiada: linha `2026-12-12-15` aberta no registro.
5. Borda do TextField passou de `border-hairline/40` para `border-ink/50` (contraste de controle).
6. Depois do bloqueio, a resposta é 401 genérico, nunca 429, como a spec manda.
7. `.claude/launch.json` ficou só local (gitignorado).
8. A suíte completa também pode rodar no Actions (`full-ci` depois do `ready`); o Windows continua só local.
