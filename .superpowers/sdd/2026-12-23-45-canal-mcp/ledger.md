# Ledger 2026-12-23-45, sondagem do canal por servidor MCP

[Registro](../../../docs/changes/registro/2026-12-23-45.md) · [relatório](report.md)

| Passo | Estado | Evidência |
| --- | --- | --- |
| Prova de MCP fora de um turno | feito | por comando e por endereço; levada ao orquestrador antes do código |
| Lista de arquivos e desenho | feito | aceitos pelo orquestrador em 2026-12-23 |
| Testes vermelhos | feito | 14 falhas pelo motivo esperado, 617 passam |
| Chamada, conferência, fila, cartão e registro | feito | `server/host/event-channel-mcp.ts` e os módulos do canal |
| Servidor real com motor falso | feito | `server/event-channel-wake.e2e.test.ts` |
