# Ledger — 2026-12-12-07, Identidade: contas, senha, verificação por e-mail e sessões no modo servidor

Spec: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/specs/2026-12-12-identidade.md). Plano: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/plans/2026-12-12-identidade.md). Grilling: [grilling.md](grilling.md).

Branch: `dev/2026-12-12-07-iam-identidade` · PR: a abrir · CI: ainda sem execução

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, merge da `origin/main`, grafia MegaDmz | merge `a8a80ef24a` + o commit desta linha | — (documentação) |

## Execução

- Sessão executora separada (Sonnet 5.5), revisada pela orquestradora, no lugar do “Execução inline, nesta sessão” do plano, por decisão do usuário (“Primeira onda em três equipes”, `docs/changes/decisions.md`).
- Base para classificar falhas como anteriores à 07: `49ee117b3d` (`origin/main` trazida na Tarefa 0), no lugar de `e84745cf10`.
- Catálogo em português: `src/locales/pt-br.json` (o plano escreve `pt-BR.json`).
- Sem subagentes: a revisão final do diff é feita pelo próprio executor e revista pela orquestradora.
- O ledger versionado é este `ledger.md`; o `progress.md` que a skill de execução prevê não é usado, porque o contrato só versiona `grilling.md`, `ledger.md` e `report.md`.

## Decisões de detalhe
