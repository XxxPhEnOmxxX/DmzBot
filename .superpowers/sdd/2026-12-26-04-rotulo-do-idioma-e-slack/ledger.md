# Ledger — 2026-12-26-04

- 2026-12-27: plano e sim do usuário por diálogo (citações no [registro](../../../docs/changes/registro/2026-12-26-04.md)). Sem grilling, spec nem plano em arquivo: o escopo aprovado é o dos dois itens descritos na 2026-12-26-03.
- Rótulo do idioma: teste de DOM vermelho (en e pt-br sem a nota), depois verde. A nota é uma chave própria, somada ao subtítulo que já existia em cada modo. Em `source-hashes.json` entrou só a chave nova.
- Slack: teste vermelho nas duas telas (`/api/bots/scout/slack-management` pedido), depois verde com a remoção.
- Antes de apagar: `git grep` achou `SlackSection` e `useSlackManagement` usados só pelas duas telas do bot e pelos testes delas; a rota só na tabela de permissões, no e2e de visibilidade e no teste de tela; o teste de tela só nas listas do CI e nos pesos.
