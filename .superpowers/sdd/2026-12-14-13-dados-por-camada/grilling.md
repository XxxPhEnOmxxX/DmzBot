# Grilling — Tabelas de dados por pessoa e por sala no modo servidor (2026-12-14)

Pedido do usuário: “Feature para a 14-13 e aprovo o plano da 14-12”, depois de a investigação só de leitura do orquestrador mostrar que separar as tabelas de dados de um bot pela conversa exige mudar o contrato da aba Dados. A 2026-12-14-13 tinha sido registrada como correção na revisão da 2026-12-13-04, com a condição de virar feature se exigisse migração ou contrato novo. Mudanças relacionadas:
- 2026-12-13-04 (dados por pessoa), cujo código é a base desta;
- 2026-12-13-05 (autoridade e rede dos agentes), executada antes desta;
- 2026-12-14-02 (limites por pessoa), que recebe o teto de bancos abertos;
- 2026-12-12-09 (primeira instalação de cliente), antes da qual esta precisa estar entregue.

A numeração continua a do grilling da 05 (a última usada foi Q125). O usuário aceitou todas as recomendações das duas rodadas e da Q139, levantada ao escrever a spec.

## Fatos levantados

Leitura feita pelo orquestrador no worktree da 2026-12-13-04 (`dfde4c1d38`, PR #43); nenhum teste rodado.

- O banco `data.duckdb` e a folha `sheet.json` (consultas e resultados da aba Dados) são um por bot, em `bots/<bot>/` (`server/data/engine.ts:337-340`, `server/data/sheet.ts`).
- Usam o banco só pelo id do bot:
  - a aba Dados (`server/data/routes.ts:112`);
  - as ferramentas de dados do turno (`server/index.ts:12930`), cuja capacidade já traz a conversa (`server/index.ts:2393`);
  - as páginas do bot (`server/routes/bot-page-rpc.ts:73`), cuja chamada já traz a conversa (`call.threadId`);
  - o atalho do resultado na conversa (`src/components/DataResultChip.tsx`), que leva só o bot e o cartão.
- A cada mudança, a folha inteira vai a todos com acesso ao bot: `DataBroadcast` não passa a pessoa a `broadcast` (`server/index.ts:4677`).
- O contrato está em `packages/phone-protocol/src/data-surface.ts` (`DATA_ROUTES` e `DataBroadcast`), reexportado por `shared/data-surface.ts`; os consumidores são `src/components/data/*` e `src/state/store.tsx`.
- `layerId(bot, audiência)` e `serverThreadAudience` (`server/audience.ts`) já separam a memória em `<bot>--member-<chave>` e `<bot>--room-<sala>`. A pasta de trabalho, o git, a casa do motor e o navegador seguem a audiência (`server/host/cloud-team-host.ts`). `team-member-left` apaga as camadas de memória de quem sai.
- Cada banco aberto é uma instância DuckDB, de até 192 MiB numa máquina pequena, fechada depois de 10 minutos parada (`IDLE_CLOSE_MS`).
- Export e carga de arquivos usam `dataExportRoots` (`server/index.ts:2379`): a `~/Downloads` do servidor, o `bot.cwd` e a pasta de trabalho comum do bot.

## Decisões

| Q | Decisão |
|---|---|
| Q126 | No modo servidor, o banco DuckDB e a folha da aba Dados são um por camada, como a memória: por pessoa (`<bot>--member-<chave>`) e por sala (`<bot>--room-<sala>`), pela audiência da conversa (`serverThreadAudience`). |
| Q127 | `DATA_ROUTES` passa a levar a conversa; o servidor confere se quem pede pode vê-la (a mesma regra de `threadVisible`) e daí tira a camada. `DataBroadcast` leva a conversa e só chega a quem a pode ver. No modo local, a conversa é ignorada e nada muda. |
| Q128 | No modo servidor, o `bots/<bot>/data.duckdb` atual deixa de ser lido e não é apagado; sem migração, porque nenhuma empresa cliente instalou. |
| Q129 | A camada de dados segue a de memória: sai com a pessoa (`team-member-left`), com a sala e com o bot, que apaga todas as suas camadas. |
| Q130 | O atalho do resultado abre o cartão na camada da conversa; a rota da imagem do gráfico (celular, Slack, e-mail) exige a conversa e a mesma checagem. |
| Q131 | A consulta de uma página (`dmzbot.data.query`) lê a camada da conversa da página. |
| Q132 | Nenhum perfil vê a camada pessoal de outra pessoa, nem com `bots.manage`, `server.manage` ou sendo dono do bot (ADR 0011). A camada de uma sala é de quem vê a sala. |
| Q133 | `toolsOff: data` continua valendo para o bot inteiro, em todas as camadas. |
| Q134 | Sem teto de bancos abertos nesta mudança: o fechamento depois de 10 minutos parado continua, o risco vai para o charter de Servidor e conversas e o teto vai para a 2026-12-14-02. |
| Q135 | A decisão é uma emenda à ADR 0011, que acrescenta as tabelas de dados ao que é por pessoa; o charter tira o risco aberto da 2026-12-14-13 na mesma mudança. |
| Q136 | Verificação: e2e de privacidade com duas pessoas sintéticas e uma sala (planilha na conversa privada de A, invisível a B na aba, no turno, na página e na atualização), a fixture isolada (`verify-dmz`) em modo servidor e as fotos da aba em Marinho e Marfim; sem tela nova. |
| Q137 | Ordem: 2026-12-14-12 logo depois do merge da 2026-12-13-04; depois a 2026-12-13-05; spec e plano da 2026-12-14-13 escritos durante a 05; execução depois da 05 e antes da 2026-12-14-02, e antes da 2026-12-12-09. |
| Q138 | No modo servidor, export e carga de arquivos pela aba Dados e pelas ferramentas de dados usam só a pasta de trabalho da audiência da conversa; saem a `~/Downloads` do servidor, o `bot.cwd` e a pasta comum do bot. O modo local não muda. |
| Q139 | As rotas `run`, `cancel`, `cards/:id`, `tables/:table/stats`, `tables/:table/histogram` e `export` da aba Dados, que hoje caem em `/api/bots/*` e exigem `bots.manage`, passam a `base` no portão de rotas: cada pedido confere a conversa antes de tudo e só alcança a camada dela. Levantada ao escrever a spec. |

## Fora do escopo

- Teto de bancos DuckDB abertos ao mesmo tempo (2026-12-14-02).
- Migrar o banco antigo de um bot para alguma camada.
- Mudança visual na aba Dados.
- O modo local.

## Confirmação

2026-12-14: “Sim, aprovo a Q138 e confirmo o entendimento”.

Q139 e spec: “Sim, aprovo a Q139 e a spec” (2026-12-14).

Plano: “Sim, aprovo o plano da 14-13” (2026-12-14).

## Segunda rodada (2026-12-22)

A Q476 pôs a mudança à frente das outras do modo servidor, e o plano foi revisto contra a `main`. A prova e a lista do que continua ou foi refeito estão no [registro da mudança](../../../docs/changes/registro/2026-12-14-13.md). Tudo o que as rodadas de 14/12 dizem do modo local deixou de valer (ADR 0016).

| Q | Decisão |
|---|---|
| Q479 | O acesso do SQL dos dados aos arquivos do servidor é fechado antes, em correção própria (2026-12-22-03). Decisão do orquestrador, no nível delegado. |
| Q480 | Sem tabelas comuns do bot agora; a camada comum só de leitura é a 2026-12-22-09. |
| Q481 | O teto de memória dos bancos sai da 2026-12-14-02 e vira a 2026-12-22-06. Refaz a Q134. |
| Q482 | O resultado de uma sala abre na camada da sala, sem sair dela (2026-12-22-07); até lá, o botão fica oculto na sala. |
| Q483 | O export da aba baixa pelo navegador (2026-12-22-07); o pedido ao bot fica na pasta da conversa. |
| Q484 | Os dados de quem é desativado ficam fechados; a camada só sai com a sala ou com o bot (2026-12-22-08). Refaz a Q129. |
| Q485 | Spec e plano aprovados, com o desvio da Q138: a carga usa a pasta de trabalho da conversa, a caixa de entrada e os anexos dela; a pasta configurada pelo administrador só carrega; a pasta comum do bot e Downloads saem. |

Confirmação de Q480 a Q484, em 2026-12-22: “Prossiga com as recomendações”. Confirmação da Q485, na mesma data: “Aprovo”.
