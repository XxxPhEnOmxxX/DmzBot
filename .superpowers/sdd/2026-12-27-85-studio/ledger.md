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

## F8 — ganhos e perdas

- Vermelho: `grants.losses` inexistente e `server/studio/impact.test.ts` sem `./impact.ts`. Depois, verdes. `gains` e `losses` são a mesma conta com os lados trocados.
- `impactOf` compara o antes e o depois de cada bot com uma árvore hipotética, sem gravar. Ao mover um grupo, entram os bots abaixo dele e também os de um grupo acima abertos aos subgrupos, porque o público deles muda.
- Só se nomeia o que quem move já lê: os itens de um bot, para quem tem `bots.manage`, é dono ou responde por ele; o computador, com `bots.trust`; contexto e pausa de um grupo, para quem o gerencia; a ligação, para quem a vê. O resto só acende `hidden` (P4).
- `losses` vale também para a pausa que acaba, e `gains` para a que começa: as listas dizem o que passa e o que deixa de valer, não o que é bom ou ruim.
- `impactOf` devolve ainda `stays`, a frase de que o dado ao próprio bot vai com ele (spec, "Prévia de ganhos e perdas"), que a assinatura do plano não trazia.
- Uma linha cita até cinco bots e conta os demais; a conta é só dos que quem move vê.
- Para a F10: as linhas `botGains` e `groupGains` do executor já nomeiam hoje o recurso ganho a quem move, inclusive a quem só tem `org.manage`; o impacto não as altera. As dependências (`ImpactDeps`) são ligadas lá.
