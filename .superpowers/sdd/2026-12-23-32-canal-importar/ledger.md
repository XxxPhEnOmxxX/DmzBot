# Ledger 2026-12-23-32, importar e exportar

[Registro](../../../docs/changes/registro/2026-12-23-32.md) · [relatório](report.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md)

Branch: `dev/2026-12-23-32-canal-importar`, da integração do canal. Sem PR próprio.

| Tarefa | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| Arquivo do fluxo, ida e volta | feita | `server/event-channels/transfer.test.ts` |
| Tabela de paridade | feita | nenhum: `parity.test.ts` passou de início, porque o núcleo já cumpre |
| Rotas `/file` | escritas e testadas; esperam a mudança da 2026-12-23-16 em `server/routes/event-channels.ts` | `server/routes/event-channel-files.test.ts` |
| Controles na tela | com a mudança da tela do canal | |
