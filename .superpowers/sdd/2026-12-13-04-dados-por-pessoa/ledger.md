# Ledger — 2026-12-13-04 Dados separados por pessoa no modo servidor

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-13-dados-por-pessoa.md) · [Grilling](grilling.md) · [ADR 0011](../../../docs/architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) · [Trilhas](../../../docs/changes/decisions.md#trilhas-da-04)

Branch: `dev/2026-12-13-04-dados-por-pessoa` (trilha A) e `dev/2026-12-13-04-dados-por-pessoa-interface` (trilha B, só local) · PR: [#43](https://github.com/XxxPhEnOmxxX/DmzBot/pull/43) · CI: resultado no PR

| Tarefa | Trilha | Commit | Teste que falhou primeiro / revisão do orquestrador |
| --- | --- | --- | --- |
| 0 | A | `7860dd8275` | Base: 37 arquivos de teste, 404 testes, 1 pulado. |
| 1 | — | este commit | Inventário por subagente só de leitura; o orquestrador releu os pontos duvidosos no código e corrigiu a classificação (ver “Correções ao inventário”). |
| 2 | A | `f8a523be91` | `person-key.test.ts` (a chave mudava com o e-mail; `personKeyOf` não existia) e `identity/sessions.test.ts` (`identityPerson` ausente nas três origens). Aprovada: lint, typecheck e 38 arquivos, 528 testes, 1 pulado, rodados de novo. `identityPerson` só nasce no portão do `identity.db`; o arquivo de sessões do modo local e a emissão de sessão não o ligam, com teste. |
| 3 | A | `22b3767a47` | `people-directory.test.ts` (módulo não existia), `workspace-requester.test.ts` (`sessionOwnsServer` não existia), `team-owners.test.ts` e `authorization.e2e.test.ts` (a lista respondia 400). Aprovada: lint, typecheck e 41 arquivos, 409 testes, 1 pulado, rodados de novo. Os importadores só de tipo ficaram com um tipo estrutural mínimo, e não com o do diretório, a pedido do orquestrador: leem `has`, `gone` e `everyone`, que só o Cloud usa. `index.ts` passou de 16 para 15 na catraca. Ponto levado à Tarefa 4: `sharedMembership()` e `workspaceTeam()` são falsos no modo servidor. |
| 11, commit 1 | B | `da0a25d7ce` | `TemplateCard`, `NewBotDialog`, `BotSettingsDialog.simple` e `AccessSection`: 4 casos. Conferida: lint, typecheck, `i18n:check` e 32 arquivos, 376 testes. Correção pedida: em `src/identity-preview.tsx` a troca deu `bots.manage` ao perfil Membro da galeria; a permissão sai da lista. Corrigida em `27d352cebd`, conferida. A junção 1 usa `27d352cebd`, que traz os dois commits. |
| 4 | A | `d9cdf8e321` | `visibility-host.test.ts`, `team-private.test.ts`, `person-cards.test.ts` e `per-person.e2e.test.ts`. Executada e conferida pela sessão que assumiu a execução quando o orquestrador anterior atingiu o limite. Revisão do orquestrador: diff conforme a spec (viewer por chave, `bots.manage` só com configuração, cartões e parada do turno por D4 e D5). Junção 1 em `df626e10bf`. O e2e de confiança usava um bot inexistente e recebia 404 antes da checagem; corrigido só no teste em `d390992364` (bot real dá 403 `bots.trust` nos 4 campos; id inexistente, 404). |
| 5 | A | `e9841368ee` | `cloud-team-host.test.ts`: 5 falhas sem a implementação (vermelho recuperado com `git stash` só da implementação, porque a sessão anterior não o observou). Correções: anexos enviados por pessoa (`21c7f740e9`, `member-uploads.test.ts`); login do provedor comum nas casas dos motores, pela decisão 8, e leitura do perfil sem gravar o e-mail (`af7179dece`; vermelhos: os dois e2e, `own-sign-ins.test.ts` e `get-side-effect-ratchet`). Aprovada: lint, typecheck e 19 arquivos, 343 testes, rodados de novo pelo orquestrador em `d390992364`. `index.ts` com 14.874 linhas. Riscos conhecidos: fora da caixa, quando o link falha, o login vira cópia por audiência, e turnos simultâneos podem gastar um refresh token já trocado (como no Codex); no Windows a casa troca `HOME` e não `USERPROFILE` (o modo servidor roda em VM Linux, 2026-12-12-09); até a T9 o nome no `profileFor` só vem do que a pessoa gravou, e `saveMemberProfile` ainda aceita `name` (decisão 13, vai à T9). Compartilhamento de conversa continua só no Cloud (06). |
| 6 | A | `8a7aa4a061`, `3984041347` | Revisada pelo orquestrador anterior. Da revisão saíram a D8 (aviso de gasto a quem tem `usage.manage`, sem a conversa) e a D9 (a tela de bot novo não oferece modelo, escopo nem seção a quem não tem `bots.manage`), decididas pelo usuário em 2026-12-14 e registradas na `main` local. A D8 é executada na trilha A depois da T7; a D9 é da trilha B (`4392c0659f`). |
| junções parciais | A | `ebdcbccf04`, `ad677ba931`, `87a35c6ee3` | Antes da T7, por decisão aprovada pelo usuário. A T7 devolve `serverError.owner.notAllowed` e `serverError.owner.inactive`, e `user-errors.test.ts` e `server-word-contracts.test.ts` exigem as frases nos catálogos, que são da trilha B: sem elas o commit ficaria com 3 testes vermelhos. Entrou o `b8693a51bb` (T11), que trouxe 4 falhas: 3 na interface, que ainda comparava a chave em minúsculas, resolvidas com o `3b7f7210bd` da trilha B; e o `Composer.tsx` com 1.002 linhas, resolvido na trilha A só agrupando nomes de um import, sem registrar o arquivo na catraca. A junção 2 traz o resto da trilha B. |
| 7 | A | `ac0921aec8` | Retomada por outra sessão a partir de trabalho sem commit; vermelho recuperado com `git stash` só dos arquivos de produto: 22 testes em 11 arquivos (lista no corpo do commit). Corrigido sobre o herdado: `createDefaultBot` passava a chave para minúsculas, e o destinatário das perguntas dependia do e-mail da sessão. Verde: lint, typecheck e 67 arquivos, 1.546 testes, 22 pulados, com as catracas. `index.ts` com 14.874 linhas e de 11 para 10 na catraca do escopo `admin`; `host/team-owners.ts` e `routes/setup-request.ts` saem dela. Em aberto com o usuário: quem tem só `audit.view` não vê na Atividade a troca de dono de um bot que não enxerga (`host/private-records.ts`, regra anterior, não alterada). Para a T8: `chief-level.ts:21` ainda passa a chave para minúsculas. Revisão: leitura independente por subagente, sem achado que bloqueie, e correções em `e2c99fa462` (linha seguinte). Aprovada. |
| 7, correções | A | `e2c99fa462` | Da revisão: quem iniciou, quem pediu e o dono só respondem um cartão se leem a conversa; o ator da Atividade nunca cai para o e-mail (`host/decision-actor.ts`); o aviso ao chefe não leva nome nem trecho de uma sala a um dono que não a lê; quem iniciou a conversa volta a preencher o cartão de segredo, ao lado do dono (decisão 11). Vermelhos: `person-cards`, `decision-actor`, `chief-notices-owners` e `secret-cards`. Aprovada. Notas sem mudança: quem passa o bot adiante continua com o nível editar (a spec não diz); bots criados por ferramenta de agente nascem sem dono até a 05 dar pessoa ao turno (`routes/share.ts:372,392`). |
| D8 | A | `7f86637ffd` | No modo servidor o aviso de gasto nasce sem conversa (`threadId` vazio) e chega a quem tem `usage.manage`, mesmo sem ver o bot. Vermelhos: `bot-visibility`, `notify` e o novo `identity/spend-warning.e2e.test.ts`. Aprovada: lint, typecheck e 10 arquivos, 114 testes, rodados de novo. Para a interface: clicar nesse aviso tenta abrir uma conversa que não existe (`NotificationsPanel.tsx:171`). |
| 8 | A | `12a002f5b7` | Vermelhos no corpo do commit; o e2e `identity/own-dmzbot.e2e.test.ts` falhou em 8 de 8 (o DmzBot era o compartilhado). Ruling: a criação na primeira requisição (decisão 7) grava durante um `GET`; `request-context.ts` ganhou a exceção nomeada `own-dmzbot`, só para arquivo e só em volta da criação, e o `identity.db` continua recusado. O executor incluiu `flushLaterSaves()` dentro dela, porque a gravação adiada do store saía depois; aceito na revisão. Ruling: com a pessoa desativada, quem tem `bots.manage` vê o DmzBot dela no nível de configuração, sem conversas (spec, “Dono do bot”). Parte dos testes nasceu depois do código; a revisão quebrou 7 regras, uma por vez: 6 foram percebidas, e a ligação de `readPersonChiefWith` no `index.ts` não (sem ela ninguém ganha os poderes). O teste que falta entra num commit próprio antes da T9. Aprovada: lint, typecheck e 52 arquivos, 509 testes. Catraca: `helper-suggestion` saiu; `helper-followup` fica em 1, só do modo local. |
| 8, teste | A | `209f5c2b81` | O teste pedido na revisão da T8: sem a ligação de `readPersonChiefWith` no `index.ts`, `own-dmzbot.e2e.test.ts` falha (`DMZ_CHIEF_OF_STAFF` e `DMZ_CHIEF` em `0` no DmzBot de quem tem `bots.manage`). Aprovado. |
| 9 | A | `e3c3a6dc1d` | Vermelhos no corpo do commit (`per-person.e2e`, `cloud-team-host`, `person-names`, `team-messages`, `today`, `team-presence-host`); a pergunta encaminhada e o `message_person` desligado só foram vistos falhar ao quebrar a regra e restaurar. Revisão do orquestrador: nomes lidos do `identity.db` a cada pergunta, sem guardar; caixa “Precisa de você” e menções pela chave; presença contada pela chave e mostrada pelo e-mail atual da conta, que é o contrato `GET /api/team/people` da trilha B; `seedFromPairing` desligado no modo servidor. Aprovada: lint, typecheck e 11 arquivos, 137 testes, com as duas catracas, rodados de novo. `index.ts` com 14.874 linhas; `person-names` muda de motivo (só o modo local) e `today` sai da catraca do escopo `admin`. |
| D9, correção | B | `3d812ac53f` | Da revisão do `4392c0659f`: a D9 esconde o modelo de bot (preset), o escopo e a seção de quem não tem `bots.manage`, e a escolha de IA continua para todos. Vermelhos: `NewBotDialog.test.ts:115` (a aba Model sumia) e `create-configured-bot.test.ts:53` (o POST perdia `modelSelection` e `requireAvailableModel`). Aprovada: lint, typecheck e 2 arquivos, 50 testes, rodados de novo. |
| 10 | A | `89be2c7d77` | Teste de comportamento já implementado: cada cenário foi visto falhar com a regra quebrada no produto e restaurada (11 quebras no corpo do commit). Limite da prova: a parte de replay do stream usa o mesmo `streamJson` e não foi vista falhar em separado. Catraca: nenhuma entrada cita a 04, contagens iguais; a linha `index.ts` (10) mantém a forma inteira do frame de stream a quem tem todas as permissões administrativas (`streamView`, `index.ts:4715`), com as conversas filtradas à parte, decidida pelo orquestrador dentro do plano. |
| 10, Sobre você | A | `fd27436839` | Achado da T10: a decisão 13 da spec não estava ligada (`/api/me` caía no ramo do modo local). Contrato fixado pelo orquestrador: só para sessão do `identity.db`, `GET` devolve `{ name, email, aboutMe }` e `PUT` aceita só `aboutMe`; qualquer outro campo dá 400 e nada é gravado. Vermelhos: `me.test.ts` e `per-person.e2e.test.ts`. Modo local sem mudança. |
| 10, corrida | A | `45b96b254e` | Só teste: o caso “starts over from a cursor taken at the change itself” (`3984041347`) falhava às vezes porque o cursor vinha de um stream aberto depois da troca. Agora vem do frame `sections`, emitido no mesmo passo síncrono; a asserção `resumed === false` continua. Prova: frame tardio forçado, o teste antigo falha e o novo passa 10 de 10; trocar `<=` por `<` em `index.ts:14356` faz o novo falhar. |
| revisão da T10 | A | — | Rodado de novo pelo orquestrador depois dos três commits: lint, typecheck e 41 arquivos (`server/identity`, `me.test` e as catracas de escopo, rotas e tamanho), 417 testes, 1 pulado. `index.ts` com 14.874 linhas. Aviso do executor, sem relação com os commits: 18 falhas em 6 arquivos de `server/host` nesta máquina Windows, por `EPERM` ao criar link simbólico, a classificar com a 2026-12-14-03. |
| 11 | B | `b8693a51bb`, `3b7f7210bd` | Vermelhos: `per-person.test.ts`, `per-person-surfaces.dom.test.ts` (22 casos), `per-person-browser.dom.test.ts` (4), `per-person-about.dom.test.ts` (6), `MemoryPage.team.test.ts`, `RoomFeedView.dom.test.ts`, `SettingsWindow.test.ts`; na correção, `per-person-keys.dom.test.ts` (4) e `ChatView.team.test.ts`. Entraram antes da T7 pelas junções parciais. Conferida na junção 2 com a suíte das tarefas. |
| 12 | B | `cf9048189e`, `9543460736`, `454198efe8`, `a1b1ed2660` | Vermelhos: `PersonAccessSection.dom.test.ts` (módulo não existia); na correção, foco do seletor, blocos no estreito, altura do carregamento e “Rendered more hooks” na troca de carregando para servidor; `Select.guard.test.ts` (select nativo em `PersonAccessSection.tsx:97`). O teclado no menu a 1440 px dependia da 2026-12-14-01, que chega à branch no merge `3e6d7660ea` e é conferido na T13. `a1b1ed2660` só acerta a lista do teste de desconto. |
| junção 2 | A | `cd258b11ef` | Merge sem conflito da trilha B. Lint, typecheck e `i18n:check` verdes; 79 arquivos de teste das tarefas, 1.135 testes: 1 falha, a catraca de tamanho (`Sidebar.tsx` com 1.618 linhas, limite 1.616, vinda do `4392c0659f`). |
| D9, catraca | A | `f240e1edca` | `useNewBotMenus` em `src/lib/use-permission.ts`, com as mesmas regras dos modos servidor e local e seis cenários em `use-permission.dom.test.ts`; `Sidebar.tsx` com 1.613 linhas. Aprovada: catraca e teste do hook rodados de novo. A trilha B já tinha terminado; a correção foi feita na A. |
| D8, clique | A | `1c70a4dc05` | Decisão do usuário de 2026-12-14 ([plano da 05](../../../docs/changes/decisions.md#plano-da-05)). Vermelho: 4 falhas em `NotificationsPanel.test.ts` (o clique abria conversa de id vazio, e `notificationThreadName` casava o id vazio com uma sala). Agora o aviso de gasto sem conversa abre o bot se ele está no estado; sem acesso ao bot, só marca como lido. Aprovada: 18 testes rodados de novo. |
| merge da `main` | A | `3e6d7660ea` | `main` local antes da T13, com a 2026-12-13-15, a 2026-12-14-01 e as decisões de 14/12. Conflitos só de documentação em `docs/changes/README.md` (linha da 04 desta branch, linha da 05 da `main`) e `decisions.md` (as duas listas de entradas mantidas). |
| 13, foco | A | `8f8fd75cf2` | Defeitos 1 e 2 da galeria e a observação b. Vermelhos em `PersonAccessSection.dom.test.ts`, `Select.dom.test.ts` e `per-person-surfaces.dom.test.ts`; o caso do seletor nativo foi escrito depois do código e provado tirando a linha. |
| 13, aviso e frase | A | `929b116410` | Defeitos 2 e 3 do app. Vermelhos: `notification-open.test.ts` (2) e `PersonAccessSection.dom.test.ts` (1). Aprovada pelo orquestrador: 43 testes rodados de novo. |
| 13, linha do papel | A | `c3bf8a8832` | Decisões do orquestrador de 2026-12-14. A linha do dono mostra “Dono” e a de quem tem `bots.manage`, “Gerencia bots”, sem controle de nível; `GET /api/team/people` manda `managesBots` só a quem gerencia bots. O seletor de dono mede a própria altura e cabe inteiro em 390 px. Vermelhos: `team-owners.test.ts` (1), `PersonAccessSection.dom.test.ts` (2) e `per-person-surfaces.dom.test.ts` (1). A troca de dono grava “editar” para o dono anterior (`handedOver`, `server/bot-owners.ts`), já provado em `team-owners.test.ts`; a spec passa a dizer isso. |
| 12b | A | `dfdc698dda` | Emenda da ADR 0011, itens 2.1 e 2.7. Vermelhos, sem o código de produto: 29 testes em 9 arquivos, `conversation-person.test.ts` sem carregar e os 3 casos de “a conversation nobody else is in” em `per-person.e2e.test.ts`. Dois achados antes do commit: a retomada do stream (“starts over instead of resuming”) falhava também com o produto, 3 de 3, porque o teste reabria o stream antes de a linha na fila da sala sair (a corrida de `45b96b254e`); corrigido só o teste, 10 de 10. A importação nova em `bot-visibility.ts` fechava um ciclo, e `check-work`, `cloud-lending-turns` e `lending-handoff-answers` não carregavam; `UNTITLED_TASK` passou para `task-record.ts`. Verde: 304 testes em 19 arquivos (tocados, e2e e catracas), 883 em 44 arquivos da raiz de `server/` que importam os módulos mudados, lint e typecheck. Em `server/{identity,host,routes}` e `server/store*`, antes do corte do ciclo, as outras 19 falhas, em 7 arquivos, vêm do `EPERM` ao criar link simbólico nesta máquina. |
| 14 | A | `a4267d05f7` | Charters de Servidor e conversas, de Identidade e acesso e de Interface e desktop, roteiro de privacidade em `docs/verification/identity.md` e itens 4.1.3 e 4.2.1 do `asvs-l2.md`, que seguem `parcial` pela 2026-12-13-05 e pela 2026-12-13-12. O `DESIGN.md` §17 ainda dizia que o dono não aparece na lista de acesso, o que mudou em `c3bf8a8832`; acertado. O limite de 50.000 conversas de `server/thread-starters.ts` foi registrado como 2026-12-14-12. A Tarefa 13 foi marcada no plano com o ok do usuário. O roteiro manual foi escrito a partir do e2e e da conferência da T13, e não foi percorrido de novo. `scripts/ci-scope.test.ts` falhava na branch porque `own-dmzbot`, `per-person` e `spend-warning` (`server/identity/*.e2e.test.ts`) não estavam em `RENDERER_TESTS_ELSEWHERE`; incluídas em commit à parte, 231 testes verdes com `verification-docs`. |
| 15, revisão | A | `edca7a66de`, `f1edd99bf9` | Diff da branch contra a spec e todas as rotas `GET` conhecidas chamadas com Carla (onze permissões administrativas), Owner e Diego, à procura de dados da Ana. Dois vazamentos corrigidos: a prévia das instruções do bot (`GET /api/bots/:id/system-prompt`) levava o “Sobre você” de quem criou o bot a quem tem `bots.manage` (vermelho em `per-person.e2e.test.ts`), e o backup do workspace levava tudo a quem tem `server.manage` ([decisão](../../../docs/changes/decisions.md#backup-e-tabelas-da-04); vermelhos em `route-gate.test.ts`, `settings-permissions.test.ts` e `per-person.e2e.test.ts`). O inventário não viu o segundo porque o filtro do backup olha `DMZ_CLOUD_ROLE`, e não `CLOUD_TEAM`. As tabelas de dados do bot, comuns a quem o usa, viraram a 2026-12-14-13, pela leitura do código. Sem correção: `GET /api/bots/:id/command-allowlist` (`bots.trust`) e `GET /api/diagnostics/performance` (`server.manage`) mostram o id de conversas privadas, nunca o conteúdo, e o id não abre a conversa (404). `POST /api/teams/export` continua: filtra pelo que quem pede lê, conferido só no código. |
| 15, merge da `main` | A | `dfde4c1d38` | `main` local, que já continha a `origin/main`. Conflito só em `src/locales/source-hashes.json`; as linhas dos dois lados ficaram. Gate local e pendências no [relatório](report.md). |
| 15, CI | A | `ae096204a9`, `335ea19734` | A primeira execução completa ([49334019494](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49334019494), em `1fb8a84af5`) falhou no shard 6/8: `EnginesSettings.ai-sign-in.dom.test.ts` simulava `useTeamPeople`, e o `AdminOnly` passou a ler `useCloudTeamPeople`. Só o teste mudou. O `Server installer` no Ubuntu 22.04 ([49333958050](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49333958050)) falhou fora da mudança: a porta 443 do runner já estava ocupada por `outbound-proxy`, nome que não existe no repositório; no 24.04, o mesmo commit passou. Depois, a `origin/main` com a 2026-12-14-06, com conflito só em `source-hashes.json`. A segunda execução completa ([49340490167](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49340490167), em `bb77514811`) falhou em dois testes, os dois por instabilidade anterior à 04, só classificada: (1) shard 1/8, `server/cloud-browser/cloud-browser.test.ts`, “never keeps a call waiting past the open deadline…”, com prazo de abertura de 150 ms: `expected the sandbox, got slow` e, na nova tentativa, `expected 2 to be 1`; (2) shard 5/8, `server/drivers/chat-mcp-tools.test.ts`, “keeps a server after a read-only call timed out…”, com prazo de chamada de 100 ms: “MCP request timed out”. Nenhum dos dois arquivos de teste, nem `server/cloud-browser/` e `server/drivers/chat-mcp-tools.ts`, foi alterado pela 04. No CI de 2026-12-13, com os mesmos arquivos e sem commit da 04, o (1) falhou igual em `610c0a8906` ([49158317910](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49158317910)) e o (2) precisou de nova tentativa em `605c614910` ([49160637362](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49160637362), sem a asserção no log). Falhas em 20 repetições no Windows, branch e `origin/main`: (1) isolado 5 e 2, sob carga 4 e 5; (2) isolado 1 e 0, sob carga 0 e 0. Limites: localmente o (1) falhou em outra asserção do mesmo teste (linha 339), e o (2) não falhou na `main` local, de modo que a prova dele é o CI. |
| 15, B1 | A | `8d67b47136`, `d2ed8b8237` | Achado B1 do Code Review ([decisão](../../../docs/changes/decisions.md#rotinas-da-04)): no modo servidor, a rotina nascida na conversa privada de uma pessoa chegava a outras pelo `GET /api/routines`, e a execução abria na conversa do dono do bot. O teste mostrou mais dois defeitos: outra pessoa alterava o prompt (`PATCH` 200), e a própria pessoa, com nível conversar no bot, recebia 403 ao editar a sua. Vermelhos, sem o código de produto: os 4 casos de “a routine made in a person's private chat on a server” em `per-person.e2e.test.ts`, 1 em `team-routines.test.ts` e 2 em `automation-destinations.test.ts`. Com só o destino do relatório desfeito, 2 dos 4 falham; com só o dono da conversa da execução desfeito, 1. Verdes: `per-person.e2e.test.ts` 40 de 40, com o caso da rotina do dono do bot sem mudar a expectativa; números no [relatório](report.md). Efeitos da mesma regra (`routineHome`): também é só da pessoa a rotina do DmzBot próprio dela, a que reporta a uma conversa privada escolhida e a que tem uma conversa “· Results” em que alguém escreveu; e a rotina cuja conversa de origem não se resolve mais some para todos e continua rodando. A autoridade, as rotinas de sala e a criada pela tela ficam na 2026-12-13-10. `d2ed8b8237` é o merge da `origin/main` em `656b3f1e5e`: conflito só em `decisions.md`, com as entradas dos dois lados. |

## Inventário do interruptor

Linhas do commit `7860dd8275`. Sem outra indicação, o arquivo é `server/index.ts`. `T4` a `T12` são as tarefas do plano que ligam o uso; `Cloud` fica com `CLOUD_TEAM` até a 06; os números de dois dígitos são outras mudanças. `D1` a `D7` são as dúvidas do fim do quadro.

Contagem: 151 linhas (219 usos) de `CLOUD_TEAM` e `CLOUD_PERSONAL` no servidor, todas em `server/index.ts`; 179 linhas em 85 arquivos no cliente. Os portões `team`/`deps.team` dos módulos seguem a classificação do ponto que os liga.

### Servidor: liga

| Linhas | O que liga | Tarefa |
| --- | --- | --- |
| 699 | nasce `PER_PERSON`, sem somar linha | T4 |
| 1146, 1147 (`createVisibilityHost`, `audiencesFor`); `host/visibility-host.ts:20,29-31,93-94` | o viewer de toda pessoa é o de membro | T4 |
| 1147 (`hideOthersSyncFolders`, `notificationListedFor`) | pastas sincronizadas e notificações por pessoa | T4 |
| 966; 967 (`createPersonBotOrder`); `host/person-bot-order.ts:56` | leituras de sala e ordem dos bots | T4 |
| 1150, 1162, 3711, 12999, 13527, 13707 | listas, busca e trabalho em conversas que a pessoa lê | T4 |
| 1030 (`openerFrom`), 13527 (`startedHere`) | audiência da conversa que um bot abre a partir de outra | T4 |
| 4716, 4703 | visão do stream | T4 |
| 8514, 8517 (`mainThreadTasks`) | conversa privada nunca é a principal do bot | T4 |
| 871 (`sharedMembership`), 6992 (`runOwners.shared`); `host/run-owner.ts:27` | quem responde um cartão e quem para um turno numa sala | T4, conforme D4 e D5 |
| 1069 | revisão da memória comum do bot | T4, conforme D4 |
| 963; `host/cloud-team-host.ts:53-235`, menos `adoptServerProfile` | camadas de memória, perfil, git e escopo da caixa | T5 |
| 2923, 5060, 5061, 8242, 8252, 11106, 11614, 11616, 11623, 11978, 11996, 11998, 12109, 12188, 13388 | `profileFor`, `learnAbout`, `ownLayer`, `memberProfile` e afins | T5 |
| 5086 (`dreamConversations`) | continua devolvendo `[]` | T5 |
| 11936; `host/member-uploads.ts:49` | anexos enviados, por pessoa | T5 |
| 2371 (`browserBox`); `cloud-team-host.ts:60,211-221` | casas dos motores e navegador por audiência | T5, conforme D1 |
| 2828 (`newBotSharing`), 1147 e 11957 (rotas de acesso), 11946, 11964, 12009, 9326 | bot novo privado e acesso por pessoa | T6 |
| 11968; `host/member-bots.ts:18` | excluir bot pergunta por `bots.manage`, como a tabela de rotas | T6 |
| 12197 (temas) | o tema é do servidor; pergunta por `server.manage` no lugar do escopo `admin` | T6 |
| 965, 1073, 1075, 3715, 3841, 11336, 11948, 12049, 12121, 12857; `host/team-owners.ts`, `routes/team-owners.ts` | dono, troca de dono e perguntas | T7 |
| 1231 (`adminActivityRecording`) | a Atividade grava no modo servidor, senão `owner.update` se perde | T7 |
| 2778 (`ensureOwnBot`), 2828 (`defaultBot`, `ensureDefaultBot`), 11935 | DmzBot próprio | T8; poderes de chefe conforme D2 |
| 830, 852, 866, 4595, 6795, 10674 (pessoas), 11906 | nomes, menções e presença | T9; presença conforme D7 |
| 2778 (`createTeamMessages`) | caixa “Precisa de você” e menções a pessoas | T9, conforme D3 |

### Servidor: não liga

| Linhas | Destino |
| --- | --- |
| 701, 703, 704, 710, 737, 741, 801, 908, 938, 953, 959, 970, 1038, 1055, 1059, 1072, 1249, 2773, 2791, 2941, 3861, 5082, 5267, 5351, 5533-5538, 7607, 8223, 8745, 9541, 10001, 11923, 12247, 12584, 12839 | Cloud (06) |
| 1147 (`conversationShares`), 1813, 2759, 2768, 2780, 2795, 2861, 4613, 5542, 8129, 9930, 11544, 11631, 11894, 11896, 11905, 11912, 12007, 12008, 12010, 12106, 12364, 12408, 12420, 12440, 12467, 12477, 12478, 12523, 14748 | Cloud (06) |
| 967 (rotinas), 8638, 8644, 8677 | 10 |
| 965, 3702 e 10674 (departamentos), 12009 (`peopleChanged`), 12029 | 11 |
| 964, 1383, 1386, 9120, 12011, 12129, 12179, 12196, 12202, 12755, 13501, 13864, 14380 | 12 |
| 3702 (conexão entre bots), 13478 | 14 |
| 1080, 9326 (chave que age como o dono) | 05 |

### Cliente

| Usos | Destino |
| --- | --- |
| `state/team-people`, `state/team-chats`, `state/team-presence`, `state/thread-navigation`, `lib/new-bot`, `TeamOwner`, `SidebarBotMenu`, `NewBotDialog`, `BotPickerList`, `TeamCanvas`, `SidebarPeople`, `SidebarInboxRow`, `inbox/*`, `ChatView`, `Composer`, `GroupView`, `RoomTextMessage`, `MentionMenu`, `TeammateChip`, `SharedQueueLine`, `HandoffPreview`, `RoomFeedView`, `use-room-work`, `ThreadPanelHeading`, `bot-panel/Conversations`, `use-memory-doc` | T11 |
| `bot-access/AccessOverview` e a seção de acesso nas configurações do bot | T12 |
| `VisibilitySection`, `ShareBotButton`, `HeaderShare`, `AskToChat`, `ShareBotDialog`, `ConversationShareDialogs`, `ShareRowItems`, itens de compartilhar em `ChatMoreMenu`, `TeamSideSwitch`, `state/team-side`, `TeamPrivateChatsLine`, `TeamSettingsDialog` | saem do modo servidor (T11) |
| `AdminOnly`, `InvitePeople`, `SidebarProfileMenu`, `SimpleHelperIntro`, `TeamWelcome`, `CloudWelcome`, `ResultsDestination`, `TriggersPage`, `AutomationsCalendar`, `StoragePage`, `PermissionsSection`, `ChatErrorBanner` | leem só `useTeamPeople()` e acenderiam sozinhos: ficam como hoje, com teste (T11) |
| `browserScope` em `BrowserPanel`, `BrowserProfilesManager`, `HandoffSuggestion`, `browser-logins` | T11, conforme D1 |
| `AboutMeSettings`, `DisplayNameSetting`, `ProfileSettings` | T11, conforme D6 |
| `TeamMapPage`, `DepartmentPeopleDialog` | 11 |
| `RoutineCalendarPage` | 10 |
| `VaultSettings`, `McpServersPanel`, `PluginsPanel`, `MemberApps`, `TeamFilesPage`, `AccessSection` (arquivos da equipe) | 12 |
| os demais (`App`, `AppNotices`, `Sidebar`, `SidebarFooterNav`, `DmzBotWelcome`, `HelperIntro`, `HelperSetup`, `SetupOffer`, `TemplateCard`, `WelcomeFlow`, dispositivos, configurações) | Cloud (06) |

### Catraca do escopo `admin`

| Entrada | Destino |
| --- | --- |
| `index` 875 | T3 |
| `index` 1069 e 4716; `person-bot-order` 56; `run-owner` 27; `visibility-host` 29 e 30 | T4 |
| `index` 9326 (`manageRefusal`), 12009 e 12197; `member-bots` 18; `skill-burger/routes` 128 | T6 |
| `index` 1073; `team-owners` 41; `setup-request` 44 | T7 |
| `helper-followup` 22; `helper-suggestion` 86 | T8 |
| `person-names` 36; `today` 24 | T9 |
| `index` 1080 e 9326 (chave); `bot-messages` 218; `threads` 312 | motivo passa à 05 |
| `index` 970, 1038, 1055, 1059, 8745, 12007; `person-key` 30; `sessions` 425, 492 e 500; `first-hour-host` 89; `conversation-share` 73 | motivo passa à 06 ou ao modo local |
| `brief` 583; `routines` 46, 81 e 90 | motivo passa à 10 |
| `index` 12010; `bot-messages` 564; `github-sign-in` 25 | motivo passa à 12 |

### Arquivos quentes e a trilha C

As tarefas 4 a 9 tocam todas `server/index.ts`; a 6 e a 7 tocam `route-permissions.ts`; só a 5 não mexe na catraca. A condição do plano para a terceira trilha não se cumpre: a 7 e a 9 ficam na trilha A.

### Correções ao inventário

- `openerFrom`, `startedHere` e `mainThreadTasks` estavam como dúvida. São a própria regra de audiência (ADR 0011, item 2): desligados, uma conversa aberta por um bot a partir de uma sala viraria privada de alguém, e a conversa privada de uma pessoa poderia virar a principal do bot. Ligam na T4.
- `adminActivityRecording` estava como Cloud. Sem ele a troca de dono não fica na Atividade, que a spec exige. Liga na T7.
- Os anexos enviados já usam `personKey`; ligam na T5.
- `memberDeleteRefusal` recusaria quem tem `bots.manage` sem as outras dez permissões, contra a tabela de rotas. Vai para a T6.
- `adoptServerProfile` não liga: não há instalação anterior de onde herdar perfil (Q79).
- Textos com o nome da equipe ganham variante neutra na tarefa que liga cada ponto (Q90), e `personKey({ id: "", email })` dá lugar a `personKeyOf` ou à chave do diretório.

### Dúvidas levadas ao usuário

| Dúvida | Recomendação | Resposta |
| --- | --- | --- |
| D1: casas dos motores e navegador por audiência | ligar na T5 | aprovada |
| D2: poderes de chefe do DmzBot próprio | só quando a pessoa tem `bots.manage` | aprovada |
| D3: bot que leva recado a um colega e assistente que responde pela pessoa | desligados (14 e 05) | aprovada |
| D4: quem responde um cartão numa sala | quem iniciou ou pediu, ou o dono do bot; memória comum, `bots.manage` | aprovada |
| D5: quem para um turno numa sala | quem pediu ou `bots.manage` | aprovada |
| D6: “Sobre você” de cada pessoa na tela | ligar na T11, com o nome vindo da conta | aprovada |
| D7: campo `here` em `GET /api/team/people` | acrescentar | aprovada |

Respostas do usuário em 2026-12-13: “Sim, todas as recomendações, pode abrir a Tarefa 3”. Fixadas na [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md), decisões 8 a 14, e em [decisões](../../../docs/changes/decisions.md#inventario-da-04).

## Conferência na tela (T13)

Feita em 2026-12-14 com o Chrome headless do repositório (`scripts/testing/headless-chrome.ts`), perfil descartável. Fotos em `docs/pr-screenshots/2026-12-13-04-dados-por-pessoa/`, com o nome `tela-skin-largura.png`; as do app real começam com `app-`.

### Galeria (`people-preview.html`)

Marinho e Marfim, 1440 e 390 px, por teclado.

- **Acesso ao bot:** carregando, vazio, erro com “Tentar de novo”, salvando, salvo, recusado e nome longo. O menu do nível recebe o foco ao abrir. A linha de estado é `role="status"` com `aria-live`.
- **Seletor de dono:** nome longo, foco, troca aceita e recusada.
- **Lista de conversas sem abas, menções e presença:** setas e Enter nas menções; iniciais, com o nome no rótulo.
- **Em 390 px:** busca, níveis e “Tentar de novo” com 44 px de altura; sem rolagem lateral em acesso e dono, as telas medidas.

### App real

Servidor descartável em modo servidor, motor falso, app servido pelo Vite de desenvolvimento. Pessoas `@acme.test`: Olívia (Owner), Gina (`bots.manage`), Ana e Beto (Membro) e Caio (só `usage.manage`).

- **Conversas privadas:** a conversa privada da Ana com o bot dela não apareceu para Beto, nem depois de receber acesso, nem como novo dono. Gina e Olívia abriram o bot sem receber conversa da Ana.
- **Conversa principal (12b):** roteiro do defeito 1 refeito depois da correção. Ana escreveu na principal do bot dela; Beto, com “Pode conversar”, abriu o bot vazio, começou a própria conversa e não achou a mensagem da Ana na busca. Gina, com `bots.manage`, e Caio, com “Pode ver”, também abrem o bot sem conversa, e o de Caio não pede uma primeira mensagem. Nenhuma das 11 fotos revistas no fechamento mostra “Conversa compartilhada”. As fotos do app foram refeitas; as duas `app-conversa-compartilhada-*` saíram, porque a tela não existe mais.
- **Acesso ao bot:** Gina deu “Pode conversar” a Beto pelo teclado; o foco voltou, visível, ao nível dele, e o bot apareceu para Beto. Ana, sem `bots.manage`, não tem a seção.
- **Troca de dono:** pelo menu do bot, por teclado. O seletor abre com o foco no dono atual, e o Esc devolve o foco ao menu do bot. Gina passou o bot a Beto, e Beto, já dono, devolveu a Ana. Beto continuou com “Pode editar”, que a spec dá ao novo dono, e Ana continuou vendo o bot enquanto não era dona.
- **Bot novo sem `bots.manage`:** Ana cria sem modelo de bot, escopo ou seção, com a escolha de IA no compositor.
- **Sobre você:** Ana e Beto salvaram textos diferentes e cada um leu o próprio depois de recarregar.
- **Aviso de gasto:** gerado com limite mensal baixo. Pelo sino, Olívia vai para o bot e Caio, sem acesso, só marca como lido.
- **Marfim e 390 px:** lista, conversa privada, dono, acesso, “Sobre você” e aviso de gasto, sem rolagem lateral. Em 390 px, o texto de ajuda do seletor de dono ficava cortado na borda de baixo (foto em `22d41cbc47`); corrigido em `c3bf8a8832`, com as fotos `app-dono-seletor-gina-*-390.png` refeitas.

### Defeitos

| Onde | Defeito | Situação |
| --- | --- | --- |
| galeria, 1 | o foco sumia ao escolher um nível de acesso | corrigido em `8f8fd75cf2` |
| galeria, 2 | o foco sumia depois de “Tentar de novo” | corrigido em `8f8fd75cf2` |
| app, 1 | Beto, com “Pode conversar”, leu na “Conversa compartilhada” (a principal do bot) a mensagem escrita por Ana, sem o nome dela | corrigido em `dfdc698dda` (Tarefa 12b, emenda da ADR 0011, itens 2.1 e 2.7) |
| app, 2 | o clique na notificação do sistema do aviso de gasto dizia “Essa conversa não está mais aqui” | corrigido em `929b116410`, conferido no app com a notificação simulada na página |
| app, 3 | quem gerencia bots e não é o dono lia “Só você usa este bot.” | corrigido em `929b116410` |

### Observações

- **a (galeria):** conforme o `DESIGN.md` §17, por decisão do orquestrador; a linha de estado já era anunciada.
- **b (galeria):** o seletor de dono aberto por Enter ou Espaço não levava o foco à opção atual. Corrigido em `8f8fd75cf2`.
- **Linha de quem olha:** “Sem acesso” para quem é dono ou gerencia bots era falso. Corrigido em `c3bf8a8832`, com as fotos de acesso refeitas na galeria e no app.
- **Anteriores à 04, sem correção aqui:** avisos de gasto e recusa por limite em inglês (`server/spend.ts`, `shared/setting-fixes.ts`); “o seu perfil não inclui {permission}” com o nome técnico da permissão, em Gastos e em Endereço.

### O que não foi visto

- **Pacote de produção:** `vite build` estourou a memória do Node nesta máquina (saída 134). O app foi visto pelo Vite de desenvolvimento.
- **Toque:** o seletor nativo de aparelho de toque e o celular de verdade. Os 390 px são só a largura da janela.
- **Notificação do sistema de verdade:** a classe `Notification` foi simulada na página; o aplicativo de computador não foi aberto.
- **Galeria de identidade:** não cobre nenhuma tela da 04.
