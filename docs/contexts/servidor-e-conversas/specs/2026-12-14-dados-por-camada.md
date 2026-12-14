# Spec — Tabelas de dados por pessoa e por sala no modo servidor (2026-12-14-13)

Fonte das decisões: [grilling](../../../../.superpowers/sdd/2026-12-14-13-dados-por-camada/grilling.md) (Q126 a Q139). Base: o código da 2026-12-13-04 ([ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), [spec](2026-12-13-dados-por-pessoa.md)).

## Objetivo e experiência

**Problema.** No modo servidor, as tabelas de dados de um bot são um só banco DuckDB (`bots/<bot>/data.duckdb`) e uma só folha da aba Dados (`bots/<bot>/sheet.json`). Uma planilha carregada na conversa privada de uma pessoa é lida por todos que usam o bot, na aba Dados, no turno e nas páginas. Além disso, a cada mudança a folha inteira, com o SQL e os títulos dos cartões, é enviada a todos que têm acesso ao bot.

**Usuários.** Pessoas de uma empresa que usam o mesmo bot no servidor, em conversas privadas e em salas.

**Jornadas e resultado observável.**
- A pessoa A carrega uma planilha na conversa privada com o bot. A aba Dados de A mostra a tabela, e o bot consegue consultá-la nas conversas de A.
- A pessoa B, no mesmo bot, não vê essa tabela. Ela não aparece na aba Dados de B, nas consultas do bot nas conversas de B, nas páginas que B abre nem nas atualizações enviadas a B.
- Numa sala, as tabelas carregadas ali são da sala. Quem vê a sala as vê na aba Dados, e o bot as consulta nos turnos da sala. Elas não aparecem nas conversas privadas de ninguém.
- A aba Dados sempre mostra o mesmo que o bot vê na conversa aberta.

**Critério de sucesso.** O e2e de privacidade com duas pessoas e uma sala passa, e nenhum caminho da lista acima devolve dado de outra camada.

## Escopo

**Incluído:**
- No modo servidor, um banco DuckDB e uma folha por camada, pela audiência da conversa (Q126).
- A conversa passa a fazer parte do contrato da aba Dados (`DATA_ROUTES`, `DataSheet`, `DataBroadcast`) e da ação de abrir um resultado (Q127, Q130).
- As páginas leem a camada da conversa delas (Q131).
- Export e carga de arquivos só na pasta da audiência (Q138).
- A camada de dados é apagada junto com a pessoa, a sala e o bot (Q129).
- As rotas da aba Dados liberadas a quem pode ver a conversa (Q139).
- A emenda da ADR 0011 e o charter (Q135).

**Fora:**
- O teto de bancos abertos, que vai para a 2026-12-14-02 (Q134).
- A migração do banco antigo (Q128).
- Mudança visual.
- O modo local, que não muda.

**Dependências:** a 2026-12-13-04 com merge, e a 2026-12-13-05, que é executada antes desta (Q137).

## Design

**Camada de dados.** Uma função única `dataLayer(botId, threadId)`:
- No modo local, devolve `botId`, como hoje.
- No modo servidor, devolve `layerId(botId, audienceOf(threadId))`, com o `audienceOf` que a memória já usa (`server/host/cloud-team-host.ts`, sobre `serverThreadAudience`).

O servidor não tem audiência de equipe (ADR 0011, 2.1), então essa função nunca devolve o id puro do bot. Por isso o banco antigo nunca é aberto, e não é apagado (Q128). Quando uma conversa não tem pessoa, sala nem dono, a audiência é "de ninguém" (`memberAudience(nobody)`): a camada existe, mas ninguém a vê.

**Onde a camada é usada:**
- **Banco:** `dataEngine.forBot(dataLayer(...))`. A pasta é `bots/<camada>/`, fora da pasta de trabalho em que o bot escreve, como a do bot hoje. Cada camada tem a sua instância, o seu fechamento depois de 10 minutos parada e a sua pasta temporária.
- **Folha:** `DataSheetRegistry.for(camada)`, com o `sheet.json` em `bots/<camada>/`. `dropResult` recebe a camada.
- **Turno:**
  - A capacidade de dados já leva o `threadId` (`server/index.ts:2393`).
  - O endpoint interno de MCP de dados resolve a camada pela conversa da capacidade, nunca só pelo `internalSender.id`.
  - O que o turno diz ao modelo sobre as tabelas vem da mesma camada.
- **Páginas:** `dmzbot.data.query` resolve a camada por `call.threadId` (`server/routes/bot-page-rpc.ts`).
- **Rotas da aba Dados** (`server/data/routes.ts`):
  - Cada pedido traz a conversa.
  - No modo servidor, sem conversa a resposta é `400`, e com conversa que a pessoa não pode ver é `404`. A checagem é a mesma de `threadVisible`, já usada pelas páginas de app em `server/index.ts`.
  - Depois da checagem, o servidor resolve a camada.
  - A conversa precisa ser do bot da rota. Se não for, a resposta é `404`.
- **Export e carga** (Q138): no modo servidor, `dataExportRoots` devolve só a pasta de trabalho da camada (`workspaceDir(camada)`, a mesma que o turno usa). No modo local continua como hoje.

**Atualizações (`DataBroadcast`):**
- A mensagem leva `botId`, `scope` e a folha.
- `scope` é `""` no modo local, `"member"` na camada pessoal e `"room:<sala>"` na camada de uma sala.
- A camada pessoal só vai às sessões da pessoa dona dela (`broadcast` com `person`).
- A camada de uma sala só vai a quem vê a sala, pela mesma regra de visibilidade das conversas da sala.
- A camada "de ninguém" não é enviada a ninguém.
- No modo local, a entrega continua como hoje.

**Apagar** (Q129). O motor fecha a instância antes de apagar a pasta da camada (`deleteBot`, que já faz isso).
- **Pessoa que sai:** `team-member-left` apaga, em cada bot, a camada `<bot>--member-<pessoa>`, junto com a de memória.
- **Sala apagada:** quando a sala é apagada (`group.deleted`), cada bot dela perde a camada `<bot>--room-<sala>`.
- **Bot apagado:** quando o bot é apagado (`bot.deleted`), todas as camadas `<bot>--*` são apagadas.
- **Falhas:** uma falha ao apagar é registrada no log e repetida na próxima subida, como a limpeza de salas já faz (`store.ts`).

**Concorrência.** Vale a regra de hoje, agora por camada: uma instância por arquivo por processo, abrindo só depois que um fechamento em curso termina. Duas conversas da mesma pessoa com o mesmo bot usam o mesmo banco e a mesma folha.

**Desligar.** `toolsOff: data` continua valendo para o bot e todas as camadas (Q133).

## Interfaces e UX

**Contrato** (`packages/phone-protocol/src/data-surface.ts`, reexportado em `shared/data-surface.ts`):
- Todas as funções de `DATA_ROUTES` passam a receber `(botId, threadId, ...)` e acrescentam `thread=<threadId>` à query. A de histograma já tem `column`.
- `DataSheet` ganha `scope: string`.
- `DataBroadcast` ganha `scope: string`.
- `GET /api/bots/:id/data?thread=` devolve `{ sheet, tables, scope }`.
- `dataResult` no `wire.ts` não muda. O cliente sabe em que conversa está a mensagem.

**Cliente:**
- `dataSheets` passa a ser indexado por `botId` e `scope`.
- O painel guarda o `scope` que o `GET` devolveu para a conversa aberta e o usa para ler a folha e aplicar as atualizações.
- `openDataResult` passa a levar o `threadId` da mensagem.
- `DataPanel`, `DataGrid`, `DataChart` e `DataCard` passam o `threadId` que o painel já tem (`bot.threadId`).
- Nada muda na aparência. Trocar de conversa recarrega a folha da camada.

**Autorização** (Q132, Q139):
- `route-permissions.ts` declara como `base` as rotas `run`, `cancel`, `cards/:id`, `tables/:table/stats`, `tables/:table/histogram` e `export` da aba Dados. Hoje elas caem em `/api/bots/*` e só funcionam com `bots.manage`.
- Ficam liberadas para qualquer pessoa porque a checagem da conversa vem antes de tudo e cada pedido só alcança a camada da própria conversa.
- Nenhum perfil alcança a camada pessoal de outra pessoa.

**Compatibilidade:** um cliente antigo, sem `thread`, continua funcionando no modo local e recebe `400` no modo servidor. Nenhuma instalação de cliente existe ainda.

## Segurança e operação

**Invariantes de segurança:**
- Nenhuma rota, ferramenta, página ou atualização do modo servidor abre uma camada sem resolver a conversa e conferir quem pede.
- A camada "de ninguém" não é entregue a ninguém.
- O banco de cada camada fica fora da pasta em que o bot escreve.

**Operação:**
- **Logs:** falhas ao apagar uma camada e ao abrir um banco são registradas com a camada e sem conteúdo.
- **Limite operacional:** cada camada aberta ocupa até 192 MiB numa máquina pequena e fecha depois de 10 minutos parada. O risco de muitas camadas abertas ao mesmo tempo vai para o charter, e o teto fica para a 2026-12-14-02 (Q134).
- **Backup:** continua desligado no modo servidor (decisão da 2026-12-13-04).

## Verificação e mudança

**Testes que falham antes da implementação:**
- **Unidade de `dataLayer`:** no modo local devolve o bot; no servidor devolve pessoa, sala ou ninguém.
- **Rotas (`server/data/routes.test.ts`):** `400` sem conversa; `404` com a conversa de outra pessoa ou de outro bot; e cada rota lê a camada da conversa.
- **Turno:** o endpoint interno de dados lê a camada da conversa da capacidade.
- **Páginas:** `dmzbot.data.query` lê a camada da conversa da página.
- **Atualizações:** a folha de A não chega à sessão de B; a folha de uma sala chega só a quem vê a sala.
- **Export:** no modo servidor, um caminho fora da pasta da camada é recusado.
- **Apagar:** a pessoa que sai, a sala apagada e o bot apagado levam as camadas de dados correspondentes.
- **Permissões:** as rotas da Q139 respondem a uma pessoa sem `bots.manage`. O catálogo de rotas continua fechado (`route-gate.test.ts`).
- **e2e de privacidade (Q136):** pessoas sintéticas A e B e uma sala. A carrega uma planilha na conversa privada, e B não a vê na aba, no turno, na página nem na atualização. A tabela carregada na sala aparece para quem vê a sala e não aparece na conversa privada de ninguém.
- **Modo local:** os testes atuais de `server/data/` continuam passando.

**Na tela:** a fixture isolada (`verify-dmz`) em modo servidor com duas pessoas, e as fotos da aba Dados em Marinho e Marfim, larga e estreita.

**Migração:** nenhuma. O formato do `sheet.json` ganha `scope`; uma folha antiga sem `scope` é lida como `""`.

**Rollout:** junto com a próxima versão do servidor e do cliente, antes da 2026-12-12-09.

**Documentos:**
- A ADR 0011 recebe uma emenda: as tabelas de dados e a folha da aba Dados são por pessoa e por sala no modo servidor.
- O charter de Servidor e conversas tira o risco aberto da 2026-12-14-13 e acrescenta o risco de memória com muitas camadas abertas.
- `docs/verification/identity.md` recebe o roteiro da aba Dados por pessoa.
