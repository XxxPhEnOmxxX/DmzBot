# Ledger 2026-12-23-47, consulta de teste da sondagem

[Registro](../../../docs/changes/registro/2026-12-23-47.md) · [Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md#amostra-e-modo-de-teste) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md)

Branch: `dev/2026-12-23-47-canal-consulta`, para a branch de integração do canal.

## Estado

Servidor e tela escritos e testados, com uma passada no navegador em servidor isolado: ler, consultar cedo demais, lista em outro lugar, script com comando recusado, canal igual antes e depois, tela estreita em português.

**Não entregue.** Falta, na 2026-12-23-45, que as chamadas de app, script e MCP recebam o conteúdo do rascunho e a trava de só leitura (`content` e `readOnly`). Sem isso, um script do rascunho não é barrado enquanto roda. Depois de juntar:

1. testes de app, script e MCP com o conteúdo do rascunho e a trava;
2. gate curto e outra passada no navegador;
3. relatório.
