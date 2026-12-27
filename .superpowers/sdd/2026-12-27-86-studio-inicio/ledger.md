# Ledger — 2026-12-27-86

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-studio-como-pagina-inicial.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-studio-como-pagina-inicial.md) · aprovados em 2026-12-27 pelo Chefe, por [delegação do usuário](../../../docs/changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).

## S1 — árvore e disposição

- Vermelho: os três testes de `src/lib/studio/` falham por módulo inexistente. Depois, 46 testes verdes, com `pnpm typecheck` e `pnpm lint`.
- **Todo nó da leitura aparece.** Sem lugar, com pai que não veio ou preso num ciclo, ele vai para baixo da empresa; do ciclo sobe um só nó, que leva o resto. Lugar repetido sob o mesmo pai é um, com o papel que houver.
- **Recursos na árvore:** cada família vira um nó `family` e cada item um nó `item`, antes dos ramos próprios do nó. O nome da família é o código, que a tela traduz. Item de uma ligação não entra na árvore.
- **Lado mais curto** é o que tem menos coisas da estrutura, sem contar recursos, e não o de menor altura na tela: assim abrir um ramo, aproximar ou dar um recurso a um bot não troca nada de lado.
- **Abertura inicial:** um setor que não cabe nos 60 fica fechado, e o seguinte ainda pode abrir. A empresa abre sempre, mesmo que os filhos dela passem de 60: fechada, a página inicial mostraria um nó só.
- **A mais que o plano escreve:** `role` em `TreeNode`; `places` em `StudioTree` (id para os lugares, para acender em todos); `openedWith`, que junta o padrão com a escolha da pessoa; `around`, a caixa que envolve outras. Barra dentro de um id sai escapada na chave.
- **Vãos proporcionais** à altura dos nós, porque o nível 1 usa nós bem maiores para o texto ter 12 px na tela.
