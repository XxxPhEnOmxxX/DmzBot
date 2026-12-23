# Ledger 2026-12-23-43, segredo de saída e foco do teclado na tela do canal

[spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md) · [registro](../../../docs/changes/registro/2026-12-23-43.md) · [relatório](report.md)

Branch: `dev/2026-12-23-43-segredo-de-saida`, sobre a integração do canal.

## Estado

Implementada, à espera do marco. Executora `exec-quadro`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Segredo de saída e motivos de falha (`1386e85f49`) | `src/components/event-channels/call-secret.dom.test.ts`, `src/lib/event-channels.test.ts` |
| Foco nos campos do teste, do arquivo e do segredo (`eea4ec02e5`) | medição no Chrome |
| Foco no editor inteiro, segredo no painel e motivo no último evento (`1da177f76c`) | `src/components/event-channels/field.test.ts`, `src/components/event-channels/channels.dom.test.ts`, `src/lib/event-channels.test.ts` |
| Listas do editor com o `<Select>` do projeto (`dc9639582a`) | `src/components/Select.guard.test.ts`, no CI |
