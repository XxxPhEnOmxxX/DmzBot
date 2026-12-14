# Grilling — Dados separados por pessoa no modo servidor (2026-12-13)

Pedido do usuário: “Vamos prosseguir com o planejamento da implementação dessa mudança que você recomendou.”, sobre a 2026-12-13-04 (feature, Servidor e conversas): separar no modo servidor os dados por pessoa, identificada pelo id do `identity.db`, sem depender do `CLOUD_TEAM`, e reativar o dono do bot e a conversa privada do antigo Team. Mudanças relacionadas: 2026-12-12-08 (entregue), 2026-12-13-05, 2026-12-13-06, 2026-12-13-10, 2026-12-13-11, 2026-12-13-12 e a 2026-12-13-14, aberta por este grilling. As decisões Q1 a Q77 dos grillings da [07](../2026-12-12-07-iam-identidade/grilling.md) e da [08](../2026-12-12-08-autorizacao/grilling.md) continuam valendo; a numeração segue a delas. O usuário aceitou as recomendações, menos onde a tabela marca **Escolha do usuário**.

## Fatos levantados

Leitura do código na `main` em `e915d682c3`, por três subagentes de análise e pelo orquestrador. Nenhum teste foi executado.

- **Separação por pessoa já existe e está desligada.** A regra de audiência (`server/audience.ts`: `team`, `room:<id>`, `member:<pessoa>`), as camadas de memória (`layerId`), o lado servidor da regra (`server/host/cloud-team-host.ts`), a recusa de conversa alheia (`server/host/team-private.ts`), o dono do bot (`server/host/team-owners.ts`, `server/routes/team-owners.ts`) e o encaminhamento de perguntas (`server/ask-routing.ts`) dependem de `CLOUD_TEAM`. O servidor recusa o modo Cloud ao iniciar (`server/index.ts:693-699`), então `CLOUD_TEAM` é sempre `null`.
- **Tamanho do interruptor.** `CLOUD_TEAM` aparece em cerca de 130 linhas de `server/index.ts`, que passa `team:` a cerca de 31 pontos; 36 interfaces de dependência declaram `team`. Ele é um objeto (`id`, `name`, `language`), e textos usam `team.name`. O modo servidor não guarda nome da empresa.
- **Quem vê o quê hoje no modo servidor.** `viewerFor` (`server/host/visibility-host.ts:28-32`) dá `SEES_EVERYTHING` ao loopback e a quem tem o escopo `admin`, que a 08 só dá a quem tem as 11 permissões administrativas. Sem `audiencesFor`, um membro recebe todas as conversas dos bots que enxerga, inclusive as de outras pessoas (leitura de `visibility-host.ts` e `bot-visibility.ts:229,301-333`, sem teste).
- **Duas identidades da pessoa, nenhuma estável.** `personKey` é `p_` mais 22 caracteres do sha256 de `email:<e-mail>` (`server/person-key.ts:5-10`). Dono e acesso do bot guardam o e-mail (`createdBy`, `reportsTo`, `defaultBot.person`, `visibility.people`, `access.people`; `shared/bot-owner.ts`). O id do `identity.db` é `randomUUID()` (`server/identity/people.ts:80`), e `email-change.ts:56` troca o e-mail mantendo o id. Nada liga o id à `personKey`. Pelo menos 21 pontos validam `^p_[\w-]{22}$`.
- **Dados já gravados com a chave do e-mail no modo servidor:** `thread-starters.json` (`server/routes/tasks.ts:262-263`), `sender.id` das mensagens (`server/index.ts:833-838`) e as colunas `for_person`, `read_by` e `cleared_by` de `notification_log`.
- **Sem dono:** conexões (globais do servidor fora do Cloud: `config.json`, Composio, `mcp-oauth.json`; por pessoa só em `people-connections/`), rotinas (`routines.json`) e webhooks (`webhooks.json`).
- **Desconto da 08.** `WAITING_FOR_PER_PERSON_DATA` (`shared/identity/permissions.ts:60-68`) tira `bots.create`, `content.share`, `connections.own` e `webhooks.create` de quem não tem `bots.manage`. A catraca `scripts/testing/admin-scope-ratchet.test.ts` é de contagem exata e tem 21 entradas da 04, com mais de 30 ocorrências.
- **Interface.** O cliente liga tudo do Team por `config.team` (`server/index.ts:11546`, `src/state/team-chats.ts`), lido em cerca de 70 componentes, inclusive departamentos, mapa, arquivos da equipe e boas-vindas do Cloud. A `VisibilitySection` (`bot.visibility`) é o que aparece no modo servidor hoje e some quando `config.team` existe.
- **Sem teste próprio:** `server/host/visibility-host.ts`, `server/host/team-owners.ts` e `server/host/team-private.ts`.
- **Bots já conversam entre si** dentro do alcance de seção e de dono (`server/peer-roster.ts`, `server/runtime/`), e existe o bot chefe (`chiefOfStaff`). Não existe convite entre bots de donos diferentes.
- **Sessões do `identity.db`** não têm `teamRole` nem `membershipAuthority`, que cerca de 14 arquivos do Team exigem (`server/routes/team-owners.ts:43`, `server/host/team-presence-host.ts:44` e outros).

## Decisões

| Q | Decisão |
| --- | --- |
| Q78 | No modo servidor, a chave da pessoa é `p_` mais o hash de `person:<id do identity.db>`, no formato de hoje. Ela não muda com o e-mail e não exige mudar os validadores. O modo local continua com a chave pelo e-mail. |
| Q79 | O que já foi gravado no modo servidor com a chave do e-mail não é convertido e fica sem dono, porque não há instalação em funcionamento. Exceção registrada como na Q74. |
| Q80 | No modo servidor, `createdBy`, `reportsTo`, `defaultBot.person` e as pessoas de `access` guardam a chave da Q78. O cliente recebe a lista de pessoas com chave, nome, e-mail e foto. As entradas por domínio (`@empresa.com`) continuam. |
| Q81 | A regra de audiência vale no modo servidor sem `CLOUD_TEAM`: a conversa iniciada por uma pessoa é privada dela e a de sala é de quem está na sala. Ninguém lê a conversa privada de outra pessoa, nem quem tem todas as permissões administrativas (Q8.4). `bots.manage` vê e edita bots e configuração, nunca conversas (Q68). O loopback fica para a 05. **Escolha do usuário:** nenhum usuário compartilha o acesso ao próprio bot com outros (ver Q93). |
| Q82 | Reformulada como Q95. |
| Q83 | Cada pessoa ganha o próprio DmzBot privado na primeira entrada, e o DmzBot compartilhado deixa de ser criado no modo servidor. |
| Q84 | O acesso ao bot é guardado por pessoa (`bot.access`), com os níveis ver, conversar e editar e o bot novo privado até ser liberado. O `visibility` atual é convertido com `accessFromVisibility`, e a `VisibilitySection` sai do modo servidor. Quem libera foi decidido na Q93. |
| Q85 | Substituída pela Q94. |
| Q86 | O cliente ganha um sinal próprio de dados por pessoa no lugar de `config.team`. Voltam o dono do bot e a troca de dono, a lista das conversas da pessoa, pessoas e menções em salas, a presença e as perguntas encaminhadas ao dono do bot. Ficam fora departamentos, mapa e memória por seção (11), rotinas (10), boas-vindas e mudança para o Cloud (06), arquivos da equipe e conexões (Q98). O compartilhamento ficou de fora pela Q93 e pela Q94, e a conexão entre bots é a Q96. |
| Q87 | Reformulada como Q98. |
| Q88 | Reformulada como Q99. |
| Q89 | Troca o dono do bot o dono atual ou quem tem `bots.manage`, no lugar do escopo `admin`; o novo dono é uma pessoa ativa e ganha o nível editar. A troca é registrada na Atividade do servidor (`owner.update`). A pessoa desativada continua dona dos bots dela; as perguntas desses bots vão para quem tem `bots.manage`, que pode transferir o dono; os bots privados e o DmzBot dela somem para todos, menos para `bots.manage`, que vê só a configuração. Reativar devolve tudo (Q71). |
| Q90 | Os textos do Team que usavam o nome da equipe passam a textos neutros (“a equipe”, “todos da empresa”), sem configuração nova. |
| Q91 | Cada tarefa do plano roda num subagente Sonnet 5.5 médio, uma de cada vez, no worktree da 04. O orquestrador revisa cada commit, devolve as correções ao mesmo subagente e só então abre a tarefa seguinte; dúvidas voltam ao usuário. Registrada em `docs/changes/decisions.md`. |
| Q92 | A conversa privada de uma pessoa só é lida por ela; a de sala, por quem está na sala. |
| Q93 | **Escolha do usuário:** só quem tem `bots.manage` libera o acesso a um bot, e não há pedido de acesso. Na 11, o Lead da unidade também poderá liberar os bots da unidade. O dono não compartilha o próprio bot. |
| Q94 | **Escolha do usuário:** não há compartilhamento de conversa. A troca de informação entre pessoas passa pela conexão entre bots da Q96. |
| Q95 | A memória do bot tem uma parte comum, uma camada por pessoa (`workspaces/<bot>--member-<p>`) e uma por sala, e o “sobre você” de cada pessoa (`people/<p>/about.json`) volta. Uma conversa privada nunca grava na parte comum. A pasta de trabalho do agente e o escopo de git seguem a audiência (`cloud-team-host.ts:57-61`). A regra fica pronta para receber a unidade da 11 como quarta parte. |
| Q96 | A conexão entre bots de pessoas diferentes vira a mudança 2026-12-13-14, dependente da 05 e da 11. **Escolha do usuário:** o convite e o aceite acontecem na conversa com o agente, sem botões de pedido nem de confirmação; o aceite vem do dono do outro bot, nunca de texto posto na conversa por outro bot ou por conteúdo externo (2026-12-13-13). |
| Q97 | Reformulada como Q102. |
| Q98 | O catálogo da 12 cobre as conexões pessoais, as integrações da empresa e as de uma unidade, com três donos de credencial: a empresa (admin), a unidade (Lead, com a 11) e a pessoa, com concessão explícita e tudo negado por padrão. `connections.own` sai da 04 e vai para a 12, que passa a depender também da 11. |
| Q99 | Os webhooks entram no catálogo da 12 como gatilhos de entrada, criados pelo admin e concedidos a bots ou unidades. A autoridade de quem criou e a pausa (Q69) ficam na 05. `webhooks.create` sai da 04. |
| Q100 | `content.share` sai do catálogo de permissões, que passa a 18; o valor guardado em perfis é ignorado na leitura e preservado na gravação, como a 08 já faz. `bots.create` sai do desconto `WAITING_FOR_PER_PERSON_DATA`; `connections.own` e `webhooks.create` continuam nele até a 12. Saem da interface o botão de compartilhar do dono, o pedido de acesso e o compartilhamento de conversa; a tela de acesso ao bot aparece só para `bots.manage`. A conexão entre bots cria a permissão dela na 2026-12-13-14. |
| Q101 | A lista de conversas de um bot mostra só as conversas da pessoa, sem as abas “Só eu” e “Equipe”. Se a 10 precisar mostrar resultados de rotinas, ela decide como. |
| Q102 | A 11 passa a “Estrutura da empresa”: unidades em árvore (empresa, filiais e setores), acesso e Lead por unidade, pontes entre unidades (inclusive salas de coordenação entre bots chefes, com a memória da sala) e o mapa. O grilling da 11 começa por uma ADR do modelo da organização. A 04 não muda por isso. |

## Fora do escopo

- Conexões pessoais, integrações e gatilhos de entrada por webhook: 2026-12-13-12.
- Autoridade dos agentes, autoridade e pausa de rotinas e webhooks, loopback, confiança `service`, sandbox e limites: 2026-12-13-05.
- Estrutura da empresa, departamentos, mapa e memória por unidade: 2026-12-13-11.
- Rotinas da equipe e um eventual lado “Equipe” para os resultados delas: 2026-12-13-10.
- Conexão entre bots de pessoas diferentes: 2026-12-13-14.
- Código que só serve ao Cloud: 2026-12-13-06.
- Compartilhar bot pelo dono, pedido de acesso e compartilhar conversa: descartados pela Q93 e pela Q94.
- Nome da empresa configurável na instalação.
- Exclusão definitiva de uma pessoa e dos dados dela.

## Confirmação

2026-12-13. Às rodadas Q78 a Q102 o usuário respondeu, por rodada: “Q81 não quero que um usuário tenha autonomia de compartilha o acesso do seu bot para outros usuários”, com perguntas sobre a Q82, a Q85, a Q86, a Q87 e a Q88 e “Restante todas as recomendações”; “Q93 não precisa dessa funcionalidade de solicitar acesso a um bot essa liberação e feita com quem tem acesso a bots.manage”, “Q94 não necessariamente precisa de uma função pra isso uma vez que 2 bots de pessoas diferentes se conectaram os 2 podem compartilhar informações conforme solicitado pelo seu usuário” e “Restante as opções recomendadas”; “Q100 pra essa interação e conexão entre esses bots eu não quero botões para solicitação nem confirmação, pode ser via interação com o agente mesmo”, com perguntas sobre a Q101 e a Q102; e “Todas as recomendações”. À proposta de escopo, arquivos, decisões, validações e efeitos externos, respondeu: “Aprovo”.

À [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md), com as sete decisões além do grilling, e à [ADR 0011](../../../docs/architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), respondeu: “Aprovo”.

Ao [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-13-dados-por-pessoa.md), respondeu: “Aprovo o plano e realize uma avaliação da possibilidade de paralelismo nas tarefas sem afetar o fluxo de desenvolvimento e evitando ao máximo conflitos”.
