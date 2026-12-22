# Relatório 2026-12-22-19, motor e comparação de revisões do canal

## Resultado

Fatia F1b do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md), no commit `557261d2eb`. Módulos puros: sem rota, banco nem tela, e o relógio entra por parâmetro. Nada no produto os usa ainda.

- **`engine.ts`:** recebe o fluxo, a requisição e os assuntos guardados; devolve, por evento, o efeito, o que gravar do assunto e o caminho percorrido.
- **`diff.ts`:** diz quais mudanças de um canal ligado pedem o cartão.
- **`notice-fields.ts`:** os campos do aviso e os omitidos, com o motivo.
- **Registros:** cada entrada ganhou a sua parte no motor e a classificação de cada opção.

**Critério 16.** `registry-growth.test.ts` registra, só nele, um operador com memória e um nó com duas saídas. Os dois passam no validador, no catálogo, no motor e na comparação. Tela, `guide` e modo de teste vêm em fatias próprias e completam o critério.

**Custo:** 0,13 ms por evento e 6 ms para uma lista de 100, na VM; o primeiro evento de um fluxo custa cerca de 7 ms.

## Testes e gate

No commit `557261d2eb`: `typecheck` e `lint` sem erro; `i18n:check` válido; fatia com 9 arquivos e 185 testes; com os relacionados, 42 arquivos, 604 passaram e 3 estão como `todo`. O CI roda no PR.

## Conferência

Sem interface.

## Desvios

Os ajustes na spec, com o aceite do orquestrador, estão no [registro](../../../docs/changes/registro/2026-12-22-19.md).

## Pendências

- **F3:** repetidos, tetos, pausa, nova conferência do silêncio ao fim da espera, e o registro dos itens omitidos com a contagem e o motivo.
- **Para decidir:** encurtar `idleHours` é mudança livre, mas faz um assunto silenciado ser esquecido mais cedo.
