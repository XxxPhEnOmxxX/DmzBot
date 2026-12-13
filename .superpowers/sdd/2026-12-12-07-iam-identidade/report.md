# Relatório da 2026-12-12-07

Branch `dev/2026-12-12-07-iam-identidade`, PR #9, entregue pelo agente conforme a ADR 0006 (merge com `gh pr merge 9 --merge`).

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

## Rota de auditoria, tarefas 11 a 15 e correções
Depois da Tarefa 15: merge da `main`, traduções das chaves da Segurança em 17 idiomas (`709e628c65`), a linha da CSP completa na `2026-12-12-20` (`8d1def56d2`), `GET /api/identity/audit` com os eventos na página de atividade (`3751a96b93`, `06b9d4294d`) e a verificação do Windows com a mudança `2026-12-12-21` aberta.

## Gate final
- Local: lint, typecheck e `i18n:check` sem erro; focados (`server/identity`, `src/identity`, `src/locales`, `src/components/settings`, `verification-docs`, catracas) passam.
- CI completo com `full-ci` (Linux) no head `06b9d4294d`: verde, 8 shards de vitest incluídos. "Server installer" vermelho aceito como falha anterior só para este PR (decisão registrada; corrige a `2026-12-12-21`).
- Windows: `pnpm test:packaged-server` passou; `pnpm test:electron` 2626 de 2693, 4 falhas `EPERM` de link simbólico, do ambiente, em arquivos que a 07 não mudou.

## Desvios e decisões para a orquestradora
1. Tarefa 13: o código veio antes de `identity-settings.dom.test.ts` (os testes passaram de primeira); registrado no ledger.
2. Eventos de identidade na `ActivitySection`: feitos, com a opção (a) escolhida pelo usuário (“Sim, siga as duas recomendações”): `GET /api/identity/audit` só para admin, paginada, só leitura, sem hashes nem IP completo, e `IdentityAudit` na página Dados das Configurações (modo servidor).
3. `shared/settings-places.ts` é gerado; o script direto falha por import sem extensão (anterior à 07), então regenerei por um teste temporário.
4. CSP completa adiada: linha `2026-12-12-20` aberta no registro.
5. Borda do TextField passou de `border-hairline/40` para `border-ink/50` (contraste de controle).
6. Depois do bloqueio, a resposta é 401 genérico, nunca 429, como a spec manda.
7. `.claude/launch.json` ficou só local (gitignorado).
8. A suíte completa também pode rodar no Actions (`full-ci` depois do `ready`); o Windows continua só local.

### Rota de auditoria e eventos na página de atividade

- Decisão do usuário (via orquestradora): “Sim, siga as duas recomendações”; registrada em `docs/changes/decisions.md`. A spec ganhou a rota como desvio aprovado.
- Teste vermelho primeiro: `readAudit` em `audit.test.ts` (paginação por cursor, teto de 100, sem hashes, não escreve), a rota em `routes.e2e.test.ts` (também na lista `ADMIN_ONLY`: 403 para membro e para token de script) e `IdentityAudit.dom.test.ts`.
- `server/identity/audit.ts` `readAudit`, `administration.audit` (nomes de quem agiu e do alvo), `GET /api/identity/audit` em `identity-admin.ts`, contrato em `shared/identity/types.ts`, `src/identity/IdentityAudit.tsx` montado em `DataPage` só para admin no modo servidor, galeria `?view=audit` conferida em Midnight e Daylight, larga e estreita (com `long=1`).
- Chaves `identity.audit.*` (4) em todos os 19 catálogos; `src/locales` inteiro, `src/identity` e `src/components/settings` passam (54 arquivos, 576 testes); lint, typecheck e `i18n:check` limpos.
