# Ledger — 2026-12-12-07, Identidade: contas, senha, verificação por e-mail e sessões no modo servidor

Spec: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/specs/2026-12-12-identidade.md). Plano: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/plans/2026-12-12-identidade.md). Grilling: [grilling.md](grilling.md).

Branch: `dev/2026-12-12-07-iam-identidade` · PR: [#9](https://github.com/XxxPhEnOmxxX/DmzBot/pull/9) · CI: rascunho, só o job `static`

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, merge da `origin/main`, grafia MegaDmz | merge `a8a80ef24a` + o commit desta linha | — (documentação) |
| 1. Contratos e banco | `435cbea306` + `9afbf061bc` (fix) | `db.test.ts`, `audit.test.ts` e `shared/identity/types.test.ts`: `Cannot find module` de `db.ts`, `audit.ts` e dos contratos (3 arquivos) |
| 2. Modo servidor e partida | o commit desta linha | `request-auth.test.ts`: `expected 'owner' to be 'service'`; `server-mode.test.ts`: `Cannot find module './server-mode.ts'`; no e2e, as rotas de pareamento respondiam 200/400/401/403 e o servidor subia com `DMZ_MODE=xyz` |

## Execução

- Sessão executora separada (Sonnet 5.5), revisada pela orquestradora, no lugar do “Execução inline, nesta sessão” do plano, por decisão do usuário (“Primeira onda em três equipes”, `docs/changes/decisions.md`).
- Base para classificar falhas como anteriores à 07: `49ee117b3d` (`origin/main` trazida na Tarefa 0), no lugar de `e84745cf10`.
- Catálogo em português: `src/locales/pt-br.json` (o plano escreve `pt-BR.json`).
- Sem subagentes: a revisão final do diff é feita pelo próprio executor e revista pela orquestradora.
- O ledger versionado é este `ledger.md`; o `progress.md` que a skill de execução prevê não é usado, porque o contrato só versiona `grilling.md`, `ledger.md` e `report.md`.

## Decisões de detalhe

### Antes da Tarefa 1: interfaces compartilhadas entre tarefas

- 1 → 2 a 10: `openIdentityDb(dataDir)`, `withTransaction(db, fn)` e `appendAudit(db, entry, now)`; as tabelas do schema 1 são o contrato das tarefas 3 a 9. Sem conflito.
- 3 → 6 a 9: `hashPassword`, `verifyPassword`, `passwordRefusal`. 4 → 7 e 8: `checkThrottle`, `recordFailure`, `recordSuccess`, `clientAddress`. Sem conflito.
- 5 → 6 a 8: fila de e-mail e modelos. 6 → 7 e 8: `links.ts` e `people.ts`. 7 → 8, 9 e 10: sessões e `request-auth`. Sem conflito.
- 9 → 10 e 12 a 14: rotas e `shared/identity/types.ts`. Sem conflito.

### Tarefa 1

- `appendAudit` recusa ser chamado fora de uma transação; `withTransaction` entra na transação já aberta em vez de aninhar outra.
- `person.reset-link` entra no catálogo de ações sensíveis: a tabela HTTP da spec marca `…/reset-link` como sensível, e a lista em prosa não o cita.
- O bloqueio de 24 h fica em `people.sensitive_blocked_until` e é copiado para a sessão que nasce (`sessions.sensitive_blocked_until`), porque a redefinição encerra todas as sessões antes de o bloqueio valer.
- Colunas além da tabela da spec: `people.last_sign_in_at` (“último acesso” em Pessoas), `devices.ip_prefix` (“local aproximado”), `links.new_email` (troca de e-mail), `challenges.sent_at` (60 s entre envios), `device_hash` e `session_id`.
- O teste do modo 0600 é pulado no Windows (o sistema não tem o bit); roda no gate Linux.

### Revisão da orquestradora sobre a Tarefa 1

- `verifyAudit` passa a comparar o fim da cadeia com `sqlite_sequence` (`9afbf061bc`; 4 testes vermelhos antes, com `{ ok: true }`). Detalhe além do pedido: a poda guarda também `audit_anchor_seq`, para que uma tabela esvaziada à mão depois de uma poda parcial não passe por tabela podada.
- Os cinco arquivos `2026-12-12-identidade$page-*.png` (nome quebrado) saíram de `docs/contexts/identidade-e-acesso/specs/mockups/`, com autorização do usuário repassada pela orquestradora. A pasta `2026-12-12-identidade/` fica intacta.

### Rota pública de confirmação do e-mail novo

- A spec ganha `POST /api/identity/email/confirm` (pública, com o token) e a confirmação entra nos limites de tentativas. A tabela HTTP não tinha a rota que consome o link enviado ao endereço novo.
- Aprovação do usuário, dada na sessão da orquestradora e repassada por ela: à pergunta “Posso acrescentar a rota pública `POST /api/identity/email/confirm` à spec da 07?”, respondeu “Sim, acrescente”. Vale só para essa rota.
- Código nas Tarefas 8 (`email-change.ts`) e 9 (`identity-public.ts`, `public-routes.ts`), com teste vermelho primeiro; a tela do link na Tarefa 12. Token `email-confirm` de uso único, 30 min, por `POST` a partir do fragmento; corpo de até 8 KB; `Origin` e `Sec-Fetch-Site` conferidos; o endereço muda na mesma transação da auditoria; token inválido, expirado ou usado dá a resposta genérica de link inválido; endereço já de outra conta recusa sem revelá-la; não cria sessão.

### Tarefa 2

- `DMZ_MODE` vazio vale como ausente (um Compose costuma passar `DMZ_MODE=${DMZ_MODE:-}`); espaços nas pontas são ignorados; `Server` é recusado.
- Ruling: o 404 das rotas de entrada do modo local é uma guarda só em `server/index.ts`, antes de qualquer rota, em vez de editar `routes/email-sign-in.ts` e `routes/pairing-code.ts` — cobre também o `GET` e o `DELETE` de `/api/auth/pairing`, que vivem no `index.ts`. Custo se errado: nenhum comportamento observável muda.
- A guarda cobre todas as entradas do modo local, não só as três que a spec nomeia: `/api/pair`, `/pair/extension`, `/api/auth/member-code` e `/api/auth/cli-login` também emitiriam sessão do registro antigo. Um teste compara a lista com `remoteAccessPaths(false)`.
- A resposta é 404 com `code: "server_mode"`, que o `dmzbot pair` traduz numa frase; o `dmzbot serve` deixa de sugerir `access add` no modo servidor.
- `server/sign-in-code.e2e.test.ts` é pulado no Windows; roda no gate Linux.
