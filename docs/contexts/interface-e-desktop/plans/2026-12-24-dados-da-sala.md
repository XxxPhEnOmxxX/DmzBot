# Plano — Dados na sala e download do export (2026-12-22-07)

[Spec](../specs/2026-12-24-dados-da-sala.md). Aprovado pelo usuário em 2026-12-24. TDD em cada fatia; sem migração, dependência, serviço real ou subagente. Linhas citadas são de `5059b05d43`; a `main` anda, confira antes de editar.

## Fatias

| Fatia | Depende | `server/index.ts` | `route-permissions.ts` | `src/locales` |
| --- | --- | --- | --- | --- |
| D1 download no servidor | o que estiver em curso em `server/data/` | sim, sem crescer | não | não |
| D2 download na tela | D1 (mesma branch ou depois) | não | não | sim |
| D3 bots com dados da sala | D1 (mesmo `server/data/`) | sim, ligação, sem crescer | **sim** | não |
| D4 painel na sala | D3 | não | não | sim |
| D5 resultado olhado, na sala | D4; **fatia à parte, não trava as outras** (Q741) | a conferir, sem crescer | a conferir | não |

`server/data/` está sendo mexido pela correção da 2026-12-23-06 (exec-2306) e, no lote de correções, por outras mudanças: D1 e D3 começam depois de elas entrarem. `src/locales`: um por vez (D2, depois D4).

### D1 — download no servidor

- **Arquivos:** `server/data/routes.ts` e `routes.test.ts`; `server/data/tools.ts` (separar o destino de `exportData` do `data_export` do agente); `server/data/data.e2e.test.ts`; `server/index.ts` (tira `exportRoots` de `createDataRoutes`).
- **Teste vermelho:** `POST …/data/export` responde os bytes com `content-disposition: attachment`, a pasta temporária fica vazia e nenhuma resposta ou erro traz caminho.
- **Agente:** `data_export` igual, com teste que continua verde.
- **Sem ninguém olhando:** não muda.

### D2 — download na tela

- **Arquivos:** `shared/data-surface.ts`; `src/components/data/DataCard.tsx` e teste; um auxiliar em `src/lib/` para baixar o `blob` com os mesmos cabeçalhos de `api()`; `src/locales` (`data.card.exported` deixa de citar caminho).
- **Teste vermelho:** escolher um formato dispara o download com o nome recebido; falha mostra o motivo.
- **Tela:** menu de export; conferir Midnight e Daylight, largo e estreito.

### D3 — quais bots da sala têm dados

- **Arquivos:** `server/data/routes.ts` (ou módulo vizinho) e teste; `server/data/sheet.ts` (saber se há folha sem abrir o banco); `server/identity/route-permissions.ts` (`GET /api/groups/:id/data`, `base`) e a catraca; `server/index.ts` (ligação).
- **Teste vermelho:** só membros com folha na camada da sala; quem não lê a sala é recusado; nenhum banco é aberto.
- **Agente:** nenhuma ferramenta. **Sem ninguém olhando:** não se aplica.

### D4 — painel na sala

- **Arquivos:** `src/App.tsx`; novo `src/components/room-panel/RoomDataPanel.tsx` e teste; `src/components/room-panel/RoomPanel.tsx` (linha "Dados"); `src/lib/room-panel.ts`; `src/state/store.tsx` (abrir na sala, sem sair dela); `src/components/DataResultChip.tsx`; `src/components/GroupView.tsx`; `src/locales`. `DataPanel` é reusado recebendo o bot com a conversa da sala.
- **Teste vermelho:** clicar no cartão de uma sala abre o painel no resultado sem trocar a seleção; a linha só aparece com dados; o seletor troca de bot.
- **Tela:** skill `verify-dmz`, instância isolada, motor falso; 1440 e 390 px, dois temas.

### D5 — resultado olhado na sala

- **Arquivos:** `shared/data-context.ts` (a dica passa a levar o bot, para a sala); `src/components/Composer.tsx`; a rota de mensagem da sala e a montagem do turno de sala (a localizar; se for no `server/index.ts`, regra em módulo próprio); testes ao lado.
- **Teste vermelho:** numa sala com dois bots, só o dono do resultado recebe a dica.
- **Sem ninguém olhando:** turno sem pessoa nunca tem dica.

## Entrega

Testes focados dos arquivos tocados e dos que os importam, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`; e2e de sala em servidor isolado. Charters de Interface e desktop e de Servidor e conversas, ledger e relatório. Push, PR e merge são do orquestrador.
