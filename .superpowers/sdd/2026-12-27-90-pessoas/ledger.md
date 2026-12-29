# Ledger — 2026-12-27-90, pessoas como nós no Studio

```text
Mudança: 2026-12-27-90
Responsável: exec-85b; server/identity/arrivals.ts, server/studio/people.ts e person-channels.ts, server/host/arrival-host.ts, src/components/studio/people/
Base: 2026-12-29, branch dev/2026-12-29-90-pedido-no-convite, a partir da main cdab7bf584
Autorização: spec e plano aprovados pelo Chefe em 2026-12-28 por delegação do usuário; ordem, níveis D e emenda da leitura por ramo aprovados pelo Chefe em 2026-12-29; U1, U2 e U3 esperam o usuário, com o padrão de cada uma valendo
Progresso: T5 implementada, com testes de unidade e de rota verdes
Evidência: vermelho lido antes do código; arrivals 18 de 18, db 66 de 66, routes.e2e 44 de 44; cada conferência de permissão retirada derruba ao menos um teste; gate completo não executado
Bloqueios: T4 espera a 96 na main; T6 espera a T4 da 88; T10 espera a T20 da 87; T4b só com sim à U3
Próxima ação: conferir a ponta da T5 e entregar; depois T1, avisando a exec-88 por causa de org.ts e org-host.ts
```

[Spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-27-pessoas-como-nos-e-seus-canais.md), [plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-27-pessoas-como-nos-e-seus-canais.md) e [ADR 0014](../../../docs/architecture/decisions/0014-modelo-da-organizacao.md).

GitHub: branch local; push, pull request e merge são do Chefe.

## Marcos

- **2026-12-29, T5.** O convite aceita setor, papel e canais, guardados no `identity.db` 16. Diferenças do plano:
  - `check` devolve também qual parte foi recusada (`unit`, `role` ou `channels`), porque a T9 mostra a recusa no campo que a causou;
  - canal da organização que quem convida nem vê é "não existe", como o canal pessoal; o que ele vê e não administra é "não pode";
  - o teste de rota achou as duas frases de recusa fora de `server/user-errors.ts`, que davam erro 500.
