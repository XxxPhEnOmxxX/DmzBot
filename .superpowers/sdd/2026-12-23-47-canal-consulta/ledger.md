# Ledger 2026-12-23-47, consulta de teste da sondagem

[Registro](../../../docs/changes/registro/2026-12-23-47.md) · [Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md#amostra-e-modo-de-teste) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md)

Branch: `dev/2026-12-23-47-canal-consulta`, para a branch de integração do canal.

## Estado

Servidor, tela e junção com a 2026-12-23-45 prontos. A recusa provisória de app, script e MCP num rascunho, que durou até essa junção, saiu. O teste que bloqueava o PR do canal, “stops a draft's script as it runs”, está em `server/host/event-channel-poll.test.ts` e falha sem a trava de só leitura.

O CI completo roda uma vez, no PR da branch de integração do canal.
