# Grilling — dados na sala e download do export (2026-12-24)

**Pedido:** abrir o resultado de dados de uma sala com as tabelas da sala, sem sair dela, e fazer o export da aba Dados baixar pelo navegador ([registro](../../../docs/changes/registro/2026-12-22-07.md)).

**Mudanças relacionadas:** 2026-12-14-13 (dados por camada), 2026-12-22-08 (limpeza das camadas).

**Recomendações:** todas aceitas em 2026-12-24, sem divergência. Q482 e Q483, de 2026-12-22, continuam valendo.

## Fatos levantados

Lidos no código em `5059b05d43`; nenhuma tela foi aberta e nada foi executado.

- O "Abrir em Dados" não existe na sala (`src/components/DataResultChip.tsx`, `!room`). Se existisse, `openDataResult` sairia da sala e leria a conversa do bot (`src/state/store.tsx:1364-1368`).
- A aba depende só de bot e conversa (`src/components/data/DataPanel.tsx:28-35`). A sala tem o `RoomPanel`, sem dados (`src/App.tsx:375-376`).
- As rotas `/api/bots/:id/data…?thread=` já atendem a sala em que o bot é membro (`server/data/routes.ts`, `server/index.ts`, `createDataRoutes`).
- Tabelas e folha são por bot **e** audiência (`server/data/layer.ts`): numa sala com três bots há três conjuntos.
- O export grava no servidor e a tela mostra o caminho (`server/data/tools.ts`, `exportData`; `src/components/data/DataCard.tsx`, `data.card.exported`). Não há rota que entregue o arquivo. O caminho de uma sala traz o id da camada, que não deveria chegar ao navegador (`server/data/layer.ts`).
- Quem lê a conversa também exclui e roda cartões dela: as rotas são `base` (`server/identity/route-permissions.ts:118-127`).
- O "resultado que a pessoa olha" só vai ao bot fora de sala (`src/components/Composer.tsx:590`, `shared/data-context.ts`).

## Decisões

| Q | Decisão |
| --- | --- |
| Q738 | A aba Dados abre na sala como painel lateral, no lugar do painel da sala enquanto aberta; a conversa continua visível. |
| Q739 | Entra-se pelo "Abrir em Dados" do cartão e também por uma linha "Dados" no painel da sala, que só aparece se algum bot da sala tiver dados. |
| Q740 | Um bot por vez, com o nome no topo e um seletor entre os que têm dados. |
| Q741 | O bot da sala passa a saber qual resultado dele a pessoa olha, quando a mensagem vai para ele. É fatia à parte, que não trava as outras. |

Como o download é feito (bytes na resposta do mesmo pedido) é decisão técnica, sem pergunta.

## Fora do escopo

Tabelas comuns entre os bots da sala (a 2026-12-22-09 foi descartada); mudar o `data_export` do bot; permissão nova sobre cartões.

## Confirmação

Usuário, 2026-12-24: "Prossiga com as recomendações" (transmitida pelo orquestrador).

- **2026-12-24, spec e plano aprovados.** **Citação:** “Aprovo as cinco”, do usuário, em resposta aos PRs #343 a #347, transmitida pelo Chefe.
