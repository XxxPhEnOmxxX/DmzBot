# Ledger: achados da migração dos testes do modo local (2026-12-18-07)

Aprovações: desenho da etapa 1 aceito pela Chefe (18/12); resposta "Sim" do usuário ao item 2 em [`#registro-do-bot-apagado-para-quem-criou`](../../../docs/changes/decisions.md#registro-do-bot-apagado-para-quem-criou). Critério: [`#retirada-nao-perde-funcionalidade`](../../../docs/changes/decisions.md#retirada-nao-perde-funcionalidade) e ADR 0011.

## Veredito por item

| Item | Veredito | Prova (arquivo:linha na `origin/main`) | Saída |
| --- | --- | --- | --- |
| 1 app-settings, chave da xAI | defeito | `server/app-settings/host.ts:187` recusava o cartão secreto a todos no servidor; `needs()` e `permissions.ts:13-17` já mapeiam `keys.*` para `providers.manage` | corrigido: `asker(turn)` em `server-turn.ts`; e2e Ana (com `providers.manage`) recebe, Beto (membro) e Ana em sala, não |
| 2 auditoria do bot apagado | perda decidida pelo usuário | `private-records.ts:62`, `deleted-owners.ts:68-73`, `audience.ts:125-143` | "Sim" do usuário; `threadGone` guarda a pessoa também com o bot inteiro apagado; Rui lê, Ana (admin) vê "private" |
| 3 `holdIncludedServices` | desenho, já decidido | `included-services.ts:69-72` zerava o relé antes do `ed66706f15` (o commit só trocou `CLOUD_ENV` por `process.env`, `index.ts:658`); `hostingCredential()` é sempre `null` (`:100`) | sem código. Âncoras: retirada dos serviços do OpenMausBot (2026-12-09-10, [decisão de 2026-12-10](../../../docs/changes/decisions.md) "Retirar as conexões com os serviços do OpenMausBot na mudança 10"), [`#achados-da-15-07`](../../../docs/changes/decisions.md#achados-da-15-07) e a retirada do Cloud (2026-12-13-06). Limpar o código morto e o e2e do relé é tarefa à parte |
| 4 `bulk-delete-tasks` | sem perda | o 404 da requisição inteira foi corrigido no `d436e80d74` (`bot-visibility.ts:493`); `routes/tasks.ts:255-274` devolve `refused` por id; o 404 que resta é a catraca `team-private.ts:33`, igual para id alheio e inexistente de propósito | travado por `deleted-conversations.e2e.test.ts:192-215` (Ana e Bia; `refused.body` igual a `unknown.body`; tombstone dá `not-found` por id) |
| 5 aviso de gasto do tidy | sem perda | `index.ts:1164` manda `threadId` nulo por pessoa; `notify.ts:25-34`; id fantasma do tidy em `side-jobs.ts:174-190`; o cliente trata em `notification-click.ts:31` | `notify.test.ts:218-224`; o membro sem `usage.manage` não recebe o aviso (spend-cap-api) |
| 6 "No department" | defeito (texto, nos dois modos) | `TeamDialog.tsx:35` usava `team.noDepartment`; o botão do canvas diz "General" (`TeamCanvas.tsx:514`) | corrigido: título "Move bots to General"; `NewBotDialog` fica |
| 7 Chief numa sala e thread privada | desenho (ADR 0011 §2.1 e §2.2), com defeito de texto | `index.ts:12622` respondia 404 "no such thread" | 403 com o motivo, sem título nem dono (`server/host/retry-refusal.ts`); a recusa de reenviar continua |
| 8 atribuição de uso à segunda pessoa | sem caso real hoje | o código tem a lacuna (`quota-switch.ts:208,362` e `host/quota-switch.ts:41` reenviam sem `trigger`; `index.ts:7077` só grava `turnTriggers` com `trigger`), mas nenhum caminho real a alcança: a conversa direta é de uma pessoa só (ADR 0011 §2; `audience.ts`), `readers` só dá leitura a quem não escreve (`bot-visibility.ts:30,364`); em sala quem leva a mensagem ao backup é `limit-failover.ts` (`failoverLine`), que já sai com e-mail; nada cria o card de troca na falha real nos cenários tentados, o `quota-switch.test.ts` o monta à mão | tentada a prova e2e (startIdentityServer, fake em usage-limit, duas pessoas): o teste passava com a linha do `index.ts` comentada e o `resend` do host nunca rodou, então não houve vermelho. A correção (`38497fa907`) foi revertida (`02404df8e7`). Risco residual: se um dia houver conversa direta com duas pessoas que escrevem, o `resend` precisa guardar o `trigger` da mensagem. O sign-in resume já guarda o `trigger` por espera (`sign-in-resume.ts:30`) |
| 9 rota `guarded` | desenho, já decidido | ADR 0012:49 e spec `autoridade-dos-agentes` :127 e :246 deixam `guarded`/`requests`/`interrupt` desligadas; nada no repositório chama `/messages/guarded` (`request-auth.ts:77-83`: só o worker de Slack da Cloud) | sem código. O vínculo `requestMessageId` e a idempotência por `sendId` seguem no caminho comum (`index.ts:6376,7095-7114`, `bot-messages.ts`). Perdem-se só `guarded_permissions`, `guarded_branch`, os recibos `requests/<id>`, `interrupt` e `onBehalfOf`. Âncoras: retirada do Cloud e dos serviços (2026-12-09-10, 2026-12-13-06). Os blocos locais de `full-access-workflows`, `live-call` e `main-thread` que citam esta mudança saem com o 4b |

Item 9: foi para a 2026-12-14-26, Tarefa 4b.4, com a exec-4b0 (rota `guarded`, `guarded-requests.ts` e as provas locais), para não haver duas mãos no mesmo código; não há parte 3 desta mudança.
| 10 link estável da página publicada | defeito | `route-permissions.ts:286` declara `/api/published-pages/*`, mas `route-match.ts:50-54` (`segmentsOf`) recusa a barra final, e o link estável termina em `/` (`publisher.ts:154`, `owner-links.ts:120-122`): o dono logado recebia 403 `route_undeclared`; o navegador com cookie passava porque `serve()` (`owner-links.ts:158`) responde antes do gate | corrigido: `route-match.ts` aceita a barra final só onde a linha a declara; linha nova `publish.create` para `/api/published-pages/:id/`; e2e com o dono (200), um membro sem `publish.create` (403), sem login (401) e depois de despublicar (404) |
| 11 perfil pelo bot (nome, foto, sobre você) | defeito | `registry-config.ts:79-91` e `registry-pictures.ts:55-62` gravavam em `cfg.profile` do dono como loopback; `routes/config.ts:174-177` recusava (403) e a catraca exigia `server.manage` (`permissions.ts`), então a própria pessoa nem passava; a tela já muda nome (`identity-me.ts:56`, `account.rename`, `person.renamed`), foto e sobre você (`routes/me.ts`) | corrigido na parte 2 (2cddf28716): `SELF_SETTINGS`; quem pediu na conversa privada dela (`asker`) muda o próprio perfil pelas mesmas funções da tela; sala, rotina, webhook, convidado e outra pessoa recusados; o e-mail continua só da conta. `origin` da auditoria do nome fica `unknown` (não há endereço num turno; `Client.origin` é endereço). Spec `2026-12-13-dados-por-pessoa.md` decisão 13 só trata do `/api/me`. Não coberto: foto por arquivo no e2e |

## Commits

| Passo | Commit |
| --- | --- |
| Item 6 | 4f104ffaa9 |
| Decisão e ADR do item 2 | 7706b69583 |
| Item 1 | b91270e587 |
| Item 2 | 9efb78674d (e1c69585ee ajusta o tipo no teste) |
| Item 7 | 1e96bf2fbe |
| Item 8 | 38497fa907, revertido em 02404df8e7 |
| Item 2, e2e de servidor | 091f7c571b |
| Item 10 | a2fc1c3d9d |
| Item 11 (parte 2) | 2cddf28716 |

## Lacunas
- Item 2: o teste é de módulo (`createPrivateRecords` com `VisibleSet`); falta um e2e de servidor do D5, que confirmaria que o store emite `thread.deleted` por conversa ao apagar o bot inteiro (`store.ts:1408`).
- Tela do item 6: o e2e `team-canvas-ui` não rodou na VM (o Vite dev frio não dispara o `load` em 25 s, ambiente; Chrome 159 da própria pasta, mesmo erro nas duas tentativas). Ele já esperava "General" nesta base. Conferido em `.github/workflows/ci.yml`: o arquivo NÃO está nos passos que rodam com `DMZ_UI_E2E=1` (linhas ~570 e ~622); só aparece nos pesos de shard, onde sem a variável fica pulado. O que prova o item 6 é o teste de componente `TeamDialog.dom.test.ts` (vermelho "No department", verde "General").

## Parte 3: o Undo do nome mudado pelo bot (18/12)
- Defeito do #146 achado pela exec-4b0: quem nunca escolheu um nome mudava o nome pelo bot, o cartão dizia "from not set" e o Undo dava 409. A causa é que `own-profile.ts` `read()` lia o nome do perfil de membro, que só mostra um nome escolhido (`chosenNameOf`), e não o nome da conta que `account.rename` muda.
- Correção: o valor anterior vem do nome da conta da própria pessoa (`people.byKey(key).name`). A foto e o "sobre você" já liam e gravavam pelo mesmo perfil de membro, então não tinham o erro.
- Vermelho: `server-profile.e2e`, com Carla, que nunca escolheu nome. Sem a correção falha com "Changed Your name from not set"; com ela, o Undo devolve o nome da conta.
- Sobre o `it.fails` do #143 (`app-settings.e2e`): ele passa com esta correção quando roda sozinho. Depois do caso anterior, que renomeia para "Ada", falha de novo, porque define o nome inicial por `PATCH /api/config`, e esse caminho não muda o nome da conta. O Undo devolve corretamente "Ada". O teste deve partir do nome da conta (o rename da tela), não de `PATCH /api/config`.
