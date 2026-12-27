# Ledger — 2026-12-27-85

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-leitura-unica-da-estrutura.md) · aprovados pelo usuário em 2026-12-27.

## F1 — contrato

- Vermelho: `shared/studio.test.ts` falha por `./studio.ts` inexistente. Depois, 5 testes verdes.
- O id da empresa é `company`, sem parte própria: `nodeId("company")` e `parseNodeId("company")` tratam esse caso à parte dos demais, que são `tipo:id`.
- O esquema descarta campo desconhecido em vez de recusar; o teste dos canais compara a leitura inteira, então um campo a mais no exemplo o derruba.
