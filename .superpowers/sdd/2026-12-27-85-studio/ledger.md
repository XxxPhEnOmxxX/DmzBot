# Ledger — 2026-12-27-85

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-leitura-unica-da-estrutura.md) · aprovados pelo usuário em 2026-12-27.

## F1 — contrato

- Vermelho: `shared/studio.test.ts` falha por `./studio.ts` inexistente. Depois, 5 testes verdes.
- O id da empresa é `company`, sem parte própria: `nodeId("company")` e `parseNodeId("company")` tratam esse caso à parte dos demais, que são `tipo:id`.
- O esquema descarta campo desconhecido em vez de recusar; o teste dos canais compara a leitura inteira, então um campo a mais no exemplo o derruba.

## F7 — executor extraído

- Antes de mover: `server/org-setup-requests.test.ts`, `server/routes/internal-org.test.ts` e `server/host/org-setup-move.test.ts` com 36 testes verdes. Depois, os mesmos 36 verdes, sem alteração nos arquivos de teste.
- Vermelho: `server/studio/operations.test.ts` falha por `./operations.ts` inexistente. Depois, 6 testes verdes: ensaio que não grava (estrutura, bots, contexto, padrões, auditoria), segunda operação recusada, desfazer e caminho recusado.
- `run` e `rehearse` recebem o caminho (`"screen"` ou `"bot"`) como terceiro argumento obrigatório, além do que o plano escreve: quem chama não pode esquecer de dizer por onde veio. Operação sem caminho declarado é recusada por todos.
- A recusa `wrong-path` é um `OrgSetupError` com `code` e estado 403. A classe e a marca do texto mostrado (`seenMark`) foram junto para o executor; `server/org-setup-requests.ts` reexporta a classe, e quem a importava não muda.
