# Ledger 2026-12-22-17, registros, formato e validação do canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F1a](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md)

Branch: `dev/2026-12-22-17-canal-registros`, da `main` em `b81bdd9efd`.

## Estado

Implementada, à espera do PR. Executora `exec-canaldoc`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Registros, com as funções puras das listas | `registry/registry.test.ts`, `registry/lists.test.ts` |
| Validação do fluxo e compatibilidade do `format` 1 | `format.test.ts` |
| Campos nomeados | `source-fields.test.ts` |
| Vocabulário e textos nos dois idiomas | `vocabulary.test.ts`, `src/locales/event-channel-words.test.ts` |
| Limite de níveis e segredo nos argumentos | dois casos de `format.test.ts`, escritos depois de uma sondagem achar as falhas |

## Decisões de execução

- **Ligação por estágio.** O nó diz o estágio que recebe e o que entrega, e não o nome dos vizinhos. Assim um nó novo entra sem editar os outros.
- **`hmac-timestamp` é entrada própria.** Como opção de `hmac-sha256`, quatro campos só fariam sentido com um valor do quinto.
- **`separator` é `dot` ou `colon`,** e não o sinal, porque o valor também forma a chave de tradução.
- **O teste dos textos fica em `src/locales/`:** o CI exige que quem lê a tradução rode com os testes de idioma.
- **Hashes:** 11 textos de outras mudanças já estavam sem hash na `main`; não os gravei aqui.
