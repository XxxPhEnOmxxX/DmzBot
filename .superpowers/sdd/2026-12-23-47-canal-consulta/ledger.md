# Ledger 2026-12-23-47, consulta de teste da sondagem

[Registro](../../../docs/changes/registro/2026-12-23-47.md) · [Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md#amostra-e-modo-de-teste) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md)

Branch: `dev/2026-12-23-47-canal-consulta`, para a branch de integração do canal.

## Estado

O código já está na branch de integração do canal. Até a trava existir, a consulta recusa app, script e MCP de um rascunho (`not-approved`).

Servidor e tela escritos. Falta a parte da 2026-12-23-45: as chamadas de app, script e MCP receberem o conteúdo do rascunho e a trava de só leitura. Sem ela, o PR do canal não abre. O teste “stops a draft's script as it runs” está como `todo` em `poll-try.test.ts`.
