# Relatório — 2026-12-12-08

No modo servidor, cada pessoa tem um perfil com as permissões que ele marca, entre as 19 do catálogo, e um portão nega toda rota `/api` sem linha na tabela de `server/identity/route-permissions.ts` (`route_undeclared`). As rotas, os campos de `/api/config` e de bot e o stream de eventos perguntam pela permissão da área; a mudança de um perfil vale no pedido seguinte e reabre o stream. O `identity.db` passa à versão 2. A interface ganhou as páginas Perfis, Pessoas e Auditoria, esconde o que a pessoa não pode usar e, no modo servidor, tira os atalhos de pareamento e o pareamento de Dispositivos. A exportação em CSV dos eventos de acesso saiu (decisão de 2026-12-13). O modo local não muda.

## Critérios de aceite

| # | Critério | Evidência |
| --- | --- | --- |
| 1 | As 19 permissões combinam num perfil e cada uma abre só o que a tabela diz | `shared/identity/permissions.test.ts`, `server/identity/route-gate.test.ts` e `scripts/testing/route-permission-ratchet.test.ts`; `authorization.e2e.test.ts` testa uma permissão por vez |
| 2 | Ninguém além do owner concede, edita ou alcança mais do que tem | `server/identity/delegation.test.ts`, `profiles.test.ts`, `routes.e2e.test.ts` |
| 3 | Nenhuma rota `/api` responde sem regra declarada | `scripts/testing/route-permission-ratchet.test.ts` contra `clientApiPaths()`; `route_undeclared` em `authorization.e2e.test.ts` |
| 4 | Sempre sobra alguém além do owner que gerencie pessoas e perfis (exceção da 07) | `delegation.test.ts` e `profiles.test.ts` |
| 5 | A mudança de um perfil vale na requisição seguinte, inclusive no stream | percurso "Financeiro" em `authorization.e2e.test.ts`; `src/identity/identity-stream.dom.test.ts` (o stream que recomeça relê as permissões) |
| 6 | O modo local passa nos mesmos testes de antes | gate inteiro no Actions, no PR #29 |

## Verificação

- Gate local em `82f1631eb6`: `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` verdes.
- Focados no Windows: `src/identity`, `src/components/settings`, `pairing-shortcuts.server.dom`, `server/identity/{routes,server-mode,authorization}.e2e` e `scripts/testing/browser-identity.e2e`: 51 arquivos, 713 testes verdes, 2 pulados.
- Fixture isolada: `server/testing/identity-acceptance.ts`, todos os passos `PASS`. O percurso de três perfis (owner, membro e "Financeiro") é o de `authorization.e2e.test.ts`.
- Migração real: um `identity.db` da build da 07 abre na nova como schema 2 e a 07 recusa o arquivo depois (detalhes no ledger).
- Revisão da tabela: as linhas `base` são as da `CLIENT_ALLOW` (a catraca compara as duas); as `service` só passam a confiança `service` e recusam qualquer pessoa.
- Gate inteiro: no GitHub Actions, com `full-ci`, no PR #29.
- Revisão do diff inteiro por esta sessão, no lugar do Codex (decisão de 2026-12-13): um achado corrigido (`alwaysAllow` sem `bots.trust`) e três menores deixados como pendência no ledger.

## Não conferido

- O desktop no modo local não foi aberto e pareado à mão; fica coberto pelos testes do gate.
- O percurso manual de `docs/verification/identity.md` (passos 1 a 5, na interface) fica para o teste do usuário no ambiente funcional.
- Pendências para as próximas entregas: dados por pessoa (2026-12-13-04) e autoridade dos agentes (2026-12-13-05); os itens do ASVS que dependem delas estão `parcial`.
