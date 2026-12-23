# Relatório 2026-12-22-21, banco do canal

## Resultado

Fatia F3 do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md), no commit `59138254d2`. Sem rota nem tela, e nada no produto abre o banco ainda.

- **`store.ts`:** canais, revisões, segredos, um evento por transação, lotes, tetos, marca da pausa, registro, prazos e apagar.
- **`event-channels.db`:** segredos, campos em espera e o que o assunto lembra ficam cifrados; chave do assunto e id do evento, só por HMAC. O que se apaga é sobrescrito, e o diário do SQLite é esvaziado.
- **`event-channels-key`:** chave ausente, danificada ou de outra instalação pausa os canais e não impede a partida.

**Custo na VM, com 10.000 assuntos:** gravar um evento, 1 ms na mediana e 3,5 ms no p99; uma passada de 200 lotes, 57 ms; pausar com 10.000 lotes em espera, 725 ms, uma vez.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

Sem interface.

## Desvios

Os aceitos pelo orquestrador estão no [registro](../../../docs/changes/registro/2026-12-22-21.md). O PR leva também as decisões Q557 e Q558 e a fatia F5c, em commit próprio, e toca um arquivo de outro contexto, `server/doctor/checks/secret-modes.ts`.

## Pendências

- **F5:** ligar lotes à fila e à conversa, inclusive os que já tinham execução ou turno começado antes de um reinício; avisar o autor do lote segurado; apagar as conversas com o histórico; colunas de conversa e bot no assunto.
- **Usuário:** o que fazer com os assuntos marcados ao retomar.
- **F8:** prazo do registro ajustável; aqui ele é fixo em 90 dias.
- **Caixa do bot:** os dois arquivos novos não estão em `PROTECTED_SERVER_FILES` (`server/bot-box/brokered-spawn.ts`), como o `webhook-key` também não está.
