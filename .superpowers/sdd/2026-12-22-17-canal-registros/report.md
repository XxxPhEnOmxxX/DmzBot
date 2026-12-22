# Relatório 2026-12-22-17, registros, formato e validação do canal

## Resultado

Fatia F1a do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md), no commit `b7cd24016f`. Módulos puros: sem rota, banco nem tela. Nada no produto os usa ainda.

- **Contrato e catálogo:** `shared/event-channel.ts`, `server/event-channels/registry/` e `catalog.ts`.
- **Validação e leitura:** `format.ts` (`validateFlow`) e `source-fields.ts` (`readEvent`, que o plano chamava de `readFields`).
- **Seis fluxos guardados** do `format` 1, em `server/testing/fixtures/event-flows/format-1/`.

**Custo de um tipo novo (Q547),** contado em dois acréscimos pedidos depois do contrato pronto:

| Acréscimo | Por tipo | Uma vez só, para o contrato |
| --- | --- | --- |
| `hmac-timestamp` | `auth.ts`, `en.json`, `pt-br.json`, `source-hashes.json` e dois arquivos de teste | a hora atual entre os dados da prova, em `contract.ts` |
| `epoch-seconds` e `epoch-ms` | `read.ts`, os três de idioma e três arquivos de teste | “só para estes tipos de campo”, em `contract.ts` e `nodes/source.ts` |

`format.ts`, `source-fields.ts` e `catalog.ts` não citam nenhum dos três.

## Testes e gate

No commit `b7cd24016f`: `typecheck` e `lint` sem erro; `i18n:check` válido; fatia com 6 arquivos e 99 testes; com os relacionados (idiomas, webhooks, recorte do CI, registro de mudanças, tamanho de arquivo), 39 arquivos, 537 testes passaram e 3 estão como `todo`. O CI roda no PR.

## Conferência

Sem interface. Uma sondagem com entradas hostis achou duas falhas, corrigidas com teste antes: documento muito aninhado derrubava a validação, e um valor sob nome de segredo passava nos argumentos de uma chamada.

## Desvios

Os ajustes na spec estão no [registro da 2026-12-22-15](../../../docs/changes/registro/2026-12-22-15.md), com o aceite do orquestrador. A assinatura com hora virou entrada própria, como ele previu.

## Pendências

- Classificação nos cinco casos, execução dos nós e dos operadores, e memória: F1b.
- `poll` e as chamadas são só declaração até a F10.
