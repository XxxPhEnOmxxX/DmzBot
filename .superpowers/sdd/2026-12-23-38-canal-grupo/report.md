# Relatório 2026-12-23-38, destino em grupo

Critério 13 da spec cumprido, com servidor real, receptor do canal e motor falso (`server/event-channel-group.e2e.test.ts`): cada assunto com um só bot, espera com todos ocupados, mesma conversa no aviso seguinte e troca de bot quando o dele é apagado.

- **Onde está:** a escolha em `server/event-channels/assign.ts`, dentro da transação de `due()` e antes de contar o aviso no limite; `distribute.ts`, `groups.ts` e `member-rows.ts` ao lado.
- **Banco:** colunas novas em `subjects` e `batches` e a tabela `members`, no esquema 1, que ainda não saiu da integração. Um `event-channels.db` criado por uma versão anterior da integração não serve e precisa ser apagado.
- **Bytes do primeiro aviso:** 35.651 com um bot e com três, no mesmo servidor. O grupo não acrescenta nada ao prompt.
- **`server/index.ts`:** mesmo número de linhas.

**Não medido:** o cache perdido entre conversas do mesmo bot, que a spec já dava como fora desta fatia.
