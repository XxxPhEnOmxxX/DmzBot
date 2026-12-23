# Spec — Dados separados por pessoa no modo servidor

Mudança 2026-12-13-04 (feature). Grilling: [Q78 a Q102](../../../../.superpowers/sdd/2026-12-13-04-dados-por-pessoa/grilling.md), sobre os grillings da [07](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md) e da [08](../../../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md). Decisões: [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), sobre as ADRs [0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md) e [0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md).

## Objetivo e experiência

**Problema.** No modo servidor, quem tem todas as permissões administrativas lê as conversas de todos, e um membro lê as conversas de outras pessoas nos bots que enxerga. A pessoa é identificada pelo e-mail, então trocar de e-mail a desliga dos próprios dados. A separação por pessoa do código herdado só liga com o `CLOUD_TEAM`, que nunca existe.

**O que a 04 entrega:** conversas, memória e bots separados por pessoa, com uma chave que não muda com o e-mail, o DmzBot próprio de cada um e o dono do bot de volta. É a segunda das três entregas da ADR 0010.

**Pessoas:**
- **Membro:** conversa no privado com os bots que pode usar, cria bots próprios e menciona colegas nas salas.
- **Quem gerencia bots (`bots.manage`):** libera quem usa cada bot e troca o dono, sem ler conversas.
- **Dono de um bot:** recebe as perguntas do bot. (Até a [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), podia passá-lo a outra pessoa.)

**Jornadas:**
1. **Conversa privada.** A Ana conversa com o bot Financeiro. O Diego, que também usa o bot, vê só as conversas dele. A admin não vê nenhuma das duas.
2. **Bot novo.** O Diego cria o bot "Relatórios". Ele aparece só para o Diego e para quem gerencia bots. A Carla, que gerencia bots, libera o uso para a Ana.
3. **Troca de dono.** A Carla passa o "Relatórios" para a Ana. As perguntas do bot passam a ir para a Ana.
4. **Troca de e-mail.** A Ana muda o e-mail da conta. As conversas, a memória e os bots dela continuam com ela.
5. **Saída.** A Ana é desativada. Nada some do servidor. As perguntas dos bots dela vão para quem gerencia bots. Reativada, tudo volta.

**Resultado observável:**
- O e2e com duas pessoas e uma admin mostra que ninguém recebe, por rota, stream ou busca, a conversa privada de outra pessoa.
- Sem `DMZ_MODE`, o app funciona como hoje.

## Escopo

**Incluído:**
- Chave estável da pessoa (ADR 0011, item 1) em todo dado por pessoa e no dono e no acesso do bot.
- Interruptor “dados por pessoa” no servidor e no cliente, no lugar de `CLOUD_TEAM` e `config.team` para o que esta spec liga.
- Audiência, camadas de memória, pasta de trabalho e escopo de git por audiência.
- DmzBot próprio de cada pessoa.
- Acesso aos bots por pessoa, liberado só por `bots.manage`.
- Dono do bot, troca de dono e perguntas encaminhadas ao dono.
- Lista de pessoas, menções em salas e presença pela pessoa do `identity.db`.
- Rotinas por pessoa: de quem é a rotina, quem a vê e altera, a conversa de cada execução e o destino do relatório.
- Saída de `content.share` do catálogo e de `bots.create` do desconto.
- Retirada de `server/team-people.ts` e absorção de `server/workspace-people.ts` em `server/identity/` (Q77).
- Charters, `DESIGN.md` §17 e `docs/verification/identity.md`.

**Excluído:**
- **Na 2026-12-13-12:** conexões pessoais, integrações e gatilhos de entrada por webhook. `connections.own` e `webhooks.create` continuam no desconto.
- **Na 2026-12-13-05:** autoridade dos agentes, loopback e confiança `service`, que continuam vendo tudo, mais sandbox e limites.
- **Na 2026-12-13-11:** estrutura da empresa, departamentos, mapa, memória por unidade e Lead.
- **Na 2026-12-13-10:** a autoridade de quem criou a rotina e as rotinas de sala. Desde a [2026-12-17-46](../../../changes/decisions.md#rotina-so-do-autor-na-lista), a rotina criada num bot compartilhado aparece só ao autor e a quem tem `bots.manage`, que pode pausá-la ou assumi-la sem ler o texto de erro nem as execuções; as de sala não mudam.
- **Na 2026-12-13-14:** conexão entre bots de pessoas diferentes.
- **Na 2026-12-13-06:** o código que só serve ao Cloud.
- **Descartados pelo usuário:** compartilhar bot pelo dono, pedido de acesso e compartilhar conversa.

**Restrições:**
- O modo local não muda de comportamento, de arquivos nem de rotas.
- Nenhum pacote npm novo e nenhum serviço novo.
- O `identity.db` não muda de versão.

## Design

### Interruptor

- **Servidor:** `PER_PERSON` é verdadeiro quando o modo servidor está ligado. Os módulos que hoje recebem `team: Boolean(CLOUD_TEAM)` para as regras desta spec passam a receber `perPerson: PER_PERSON`. `CLOUD_TEAM` continua ligando só o que é do Cloud, que a 06 retira.
- **Cliente:** `usePerPerson()` em `src/state/per-person.ts`, verdadeiro quando `state.status === "server"`. As superfícies que esta spec liga perguntam a ele e não a `config.team`. Nenhum campo novo no fio.
- **Inventário:** o plano começa classificando cada uso de `CLOUD_TEAM` no servidor e de `config.team` no cliente em três grupos, num quadro no ledger:
  - liga com `perPerson`;
  - fica do Cloud;
  - pertence a outra mudança.

  O que liga é o que as seções abaixo descrevem; na dúvida, fica desligado.

### Chave da pessoa

- `personKey(session)` devolve, para uma sessão do `identity.db`, `p_` mais os 22 primeiros caracteres do base64url do sha256 de `person:<id>`. Para as demais sessões, continua como hoje.
- Uma função `personKeyOf(id)` dá a mesma chave a partir do id, para o servidor resolver a pessoa fora de uma requisição: dono, lista de pessoas e menções.
- O e-mail não entra em nenhum dado novo.
- **Sem conversão (Q79):** o que foi gravado com a chave do e-mail fica sem dono.

### Audiência e memória

Liga no modo servidor o que `server/host/cloud-team-host.ts` faz com `team`:
- `audiencesFor`, que faz a regra de `VisibleSet.filtersThreads` valer;
- `readableFrom` e `include`;
- as camadas `workspaces/<bot>--member-<p>` e `--room-<id>`;
- `people/<p>/about.json` (`learnAbout` e `profileFor`);
- `memberProfile`;
- as pastas de trabalho do agente por audiência, o escopo da caixa e `provideGitAudience`.

Também ligam:
- **Recusa de conversa alheia:** `server/host/team-private.ts` (`hiddenThreadRefusal`, 404 “no such conversation”) e `hideOthersSyncFolders`.
- **Notificações e leituras por pessoa:** `notificationListedFor` com a chave, e as leituras de sala por pessoa (`createRoomReads`).
- **Stream:** a pessoa entra na visão do stream (`streamView`), que deixa de mandar frames de conversas alheias.
- **Ordem dos bots na barra lateral por pessoa** (`createPersonBotOrder`).

Ficam desligados:
- **A consolidação de memória entre conversas** (`dreamConversations`), como no Team, porque juntaria conversas de pessoas diferentes na memória comum.
- **A leitura de tudo pelo escopo `admin`:** `viewerFor` deixa de dar `SEES_EVERYTHING` a ele. O viewer de toda pessoa passa a ser o de membro, por chave, com os níveis do acesso. `bots.manage` acrescenta a todos os bots o nível de configuração, sem conversas. O loopback continua com `SEES_EVERYTHING` até a 05.

### Rotinas

- **De quem é:** a rotina nascida numa conversa privada, que reporta a uma conversa privada escolhida ou que é do DmzBot próprio de alguém é só dessa pessoa (`server/routine-home.ts`). A lista, o stream e as rotas respondem às demais, inclusive ao dono do bot e a quem tem `bots.manage`, como se ela não existisse. O turno de outra pessoa também não a vê nem a altera.
- **Editar:** a pessoa altera a própria rotina com o nível conversar no bot.
- **Execução e relatório:** a conversa de cada execução nasce privada da pessoa. O relatório vai à conversa dela que a rotina escolheu, senão à principal quando o bot é dela, senão àquela em que a rotina nasceu, senão a uma nova, dela.
- **Sem conversa privada:** continua do dono do bot quando a execução começa.

### Acesso aos bots

- **Modelo:** `bot.access` (`shared/bot-access.ts`), com pessoas pela chave e os níveis ver, conversar e editar. As entradas por domínio continuam.
- **Bot novo:** `store.newBotSharing = privateUntilShared`, então ele nasce acessível só ao dono e a `bots.manage`.
- **Conversão ao carregar:**
  - quando o bot tem `visibility` e não tem `access`, recebe `accessFromVisibility`;
  - os e-mails viram a chave da pessoa do `identity.db` com esse e-mail;
  - um e-mail sem pessoa é descartado e registrado no log, sem o endereço.
- **Quem muda o acesso:** só quem tem `bots.manage`.
- **Desconto:** `bots.create` sai de `WAITING_FOR_PER_PERSON_DATA`, e o membro cria bots.
- **Catálogo:** `content.share` sai de `shared/identity/permissions.ts`, que passa a 18 permissões. O valor gravado num perfil é ignorado na leitura e preservado na gravação, como a 08 já faz com permissão desconhecida.

### Dono do bot

- **Quem é o dono:** `botOwner` (`defaultBot.person`, senão `reportsTo`, senão `createdBy`), com as três por chave no modo servidor. `createdBy` recebe a chave de quem cria, também pela importação de pacote.
- **Quem troca:** `PUT /api/bots/:id/reports-to` aceita o dono atual ou quem tem `bots.manage` (desde a 2026-12-17-41, só quem tem `bots.manage`: [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md)). O novo dono precisa ser uma pessoa ativa, e ganha o nível editar no acesso. `defaultBot.person` não muda.
- **O dono anterior:** a troca não tira o acesso de ninguém. Quem era dono continua podendo editar, com o nível gravado no acesso do bot, até que `bots.manage` o remova na tela de acesso (Q93). A conversa privada continua de quem a iniciou.
- **Registro:** a troca grava `owner.update` na Atividade do servidor, com o bot, o dono anterior e o novo.
- **Perguntas do bot** (`server/ask-routing.ts`):
  - numa conversa privada, vão para a própria pessoa;
  - nas demais, vão para o dono;
  - se o dono estiver desativado ou não houver dono, vão para quem tem `bots.manage`.
- **Pessoa desativada:** continua dona. Os bots com acesso só dela, inclusive o DmzBot, ficam visíveis só para `bots.manage`. Os bots liberados a outras pessoas continuam (Q71).

### DmzBot próprio

- O seed do modo servidor não cria o DmzBot compartilhado (`defaultBot: false`).
- Na primeira requisição autenticada de cada pessoa, o servidor cria o DmzBot dela com `ensureDefaultBot(store, { person: <chave> })` e abre a conversa (`dmzbotOwnChat.claim`). A operação é idempotente: chamá-la de novo não cria outro bot.
- O DmzBot de uma pessoa nunca é liberado a outra.

### Pessoas, menções e presença

- **Lista de pessoas:** `server/team-people.ts` sai. A lista vem das pessoas do `identity.db` em estado `active`, com chave, nome e e-mail, por uma função em `server/identity/`, que é a fronteira de Identidade e acesso para os outros contextos.
- **Nomes:** os nomes de remetente e de pessoa (`sessionPersonName`, `userNameFor`, `personNameIn`) vêm do `identity.db`.
- **Menções:** `server/team-mentions.ts` resolve a pessoa pela chave.
- **Presença:** `server/host/team-presence-host.ts` troca a exigência de `membershipAuthority === "team"` por `perPerson`.
- **`server/workspace-people.ts`:** é absorvido em `server/identity/`. `requesterOf` passa a usar a chave, e `owner` passa a ser “o perfil é Owner”.

### Desconto e permissões

Depois desta spec, `WAITING_FOR_PER_PERSON_DATA` tem só `connections.own` e `webhooks.create`, e o comentário aponta para a 2026-12-13-12. A catraca `admin-scope-ratchet` perde as entradas da 04 que esta spec converte. As que sobrarem mudam o motivo para a mudança que as resolve.

## Interfaces e UX

### HTTP

Só no modo servidor. Mudanças na tabela `server/identity/route-permissions.ts`:

| Rota | Antes | Depois |
| --- | --- | --- |
| `PUT /api/bots/:id/access` | `content.share` | `bots.manage` |
| `GET/POST /api/bots/:id/tasks/:id/share` | `content.share` | `off` |
| `POST /api/bots/:id/access-request` | `base` | `off` |
| `PUT /api/bots/:id/reports-to` | `base` | `bots.manage` (até a [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), `base`, e o handler exigia o dono atual ou `bots.manage`) |
| `PUT /api/team/reports-to` (em lote) | `server.manage` | `bots.manage` |
| `GET /api/team/people` | `base` | `base`; vem do `identity.db` |
| `GET /api/team/people/:id/picture` | `base` | `off`: o `identity.db` não guarda foto, e a interface usa as iniciais |
| `GET /api/needs-you`, `POST /api/presence/here` e `/active` | `base` | `base`, por pessoa |

**Contratos:**
- `GET /api/team/people` devolve `{ people: [{ key, name, email, here }] }`.
- `PUT /api/bots/:id/reports-to` recebe `{ person: <chave> }` no modo servidor. O modo local mantém o contrato de hoje.

**Recusas novas,** com frase e chave em `serverError.*`:
- só quem gerencia bots troca o dono (até a [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), também o dono);
- o novo dono precisa ser uma pessoa ativa.

### Eventos

- **Frames de bot e de conversa:** seguem o `VisibleSet` de cada stream. Quando o acesso a um bot muda, quem ganhou acesso recebe o frame do bot, e quem perdeu recebe a remoção.
- **Troca de dono:** publica o bot atualizado.
- **Identidade:** nenhum evento novo. A desativação já fecha sessões (07), e o encaminhamento de perguntas consulta o estado da pessoa a cada pergunta.

### Telas

Com `usePerPerson()`:

**Voltam:**
- **Dono do bot:** a escolha de dono em `TeamOwner.tsx` e o item do menu do bot (`SidebarBotMenu`), para `bots.manage` (até a [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), também para o dono atual). O seletor traz só pessoas ativas.
- **Bot novo:** não pede dono; o dono é quem cria.
- **Lista de conversas do bot:** só as conversas da pessoa, sem o seletor “Só eu” / “Equipe” (Q101).
- **Pessoas e menções em salas:** `MentionMenu`, `TeammateChip` e a faixa de pessoas da barra lateral, com iniciais no lugar da foto.
- **Presença:** `HereDot` e `ThreadPresenceFaces`.
- **Perguntas encaminhadas:** a caixa “Precisa de você”.
- **Acesso ao bot:** nas configurações do bot, só para `bots.manage`. Lista as pessoas e os níveis, com a busca de pessoas.

**Saem do modo servidor:**
- `VisibilitySection`;
- o botão de compartilhar do dono (`ShareBotButton`, `HeaderShare`);
- o pedido de acesso (`AskToChat`);
- os itens de compartilhar conversa;
- `TeamSideSwitch` e os cabeçalhos de conversa compartilhada.

**Textos (Q90):** neutros, sem o nome da equipe, em `en` e `pt-br`. As chaves novas passam em `pnpm i18n:check` e nos testes de vocabulário.

**Estados:**
- acesso: carregando, vazio (“Só você usa este bot.” para o dono, “Só o dono usa este bot.” para os demais), erro com “Tentar de novo”, salvando e salvo;
- linha da pessoa no acesso: a do dono mostra “Dono” e a de quem tem `bots.manage` mostra “Gerencia bots”, em texto e sem controle de nível, porque ali não se dá nem se tira o acesso de quem já o tem pelo papel. `GET /api/team/people` diz quem gerencia bots só a quem também gerencia;
- troca de dono: a recusa com a frase do servidor.

**Acessibilidade:** o seletor de dono e a lista de acesso funcionam por teclado. O nível de cada pessoa é um controle com nome. No estreito, cada pessoa vira um bloco com alvos de 44 px.

**Galeria:** `people-preview.html` com `src/people-preview.tsx` mostra o seletor de dono, a tela de acesso, a lista de conversas sem abas, as menções e a presença. Cobre Marinho e Marfim, larga e estreita, com nomes longos. É dela que saem os screenshots do PR.

**`DESIGN.md` §17:** a tela de acesso ao bot e a regra de que a pessoa não vê controle de compartilhamento.

## Segurança e operação

- **Privacidade por padrão:**
  - uma conversa sem audiência resolvida não é mostrada a ninguém, exceto ao loopback;
  - não há conversa de equipe: a conversa principal nasce privada de quem cria o bot, a de uma rotina nascida numa conversa privada é da pessoa dessa conversa, a de uma rotina, um webhook ou um gatilho de app nasce privada do autor dele (emenda de 2026-12-17, 2026-12-17-39), e a de equipe gravada antes é lida só pelo dono atual do bot (emenda de 2026-12-14 à ADR 0011, itens 2.1 e 2.7);
  - a conversa que um bot abre a partir de uma sala é lida por quem lê essa sala, e a aberta a partir de outra conversa, por quem lê a conversa de origem; se a origem não existe mais, ninguém a lê; a conversa sem pessoa e sem origem de um bot sem dono não é lida por ninguém até o bot ter dono;
  - um ponto que ainda leia `CLOUD_TEAM` para estas regras é falha de privacidade e tem teste ponta a ponta;
  - a recusa de conversa alheia responde 404, como no Team, para não confirmar que ela existe.
- **Admin sem leitura de conversas.** Investigar abuso passa pela Auditoria e pela Atividade do servidor.
- **Logs:**
  - a troca de dono registra bot e chaves, sem e-mail;
  - a conversão de acesso registra a quantidade de e-mails descartados, sem os endereços.
- **Riscos aceitos até a 05:** o loopback e a confiança `service` veem tudo. Nenhuma instalação vai à internet antes da 05.
- **Desempenho:** a lista de pessoas e as chaves são calculadas por consulta ao `identity.db`, sem cache entre requisições, como as permissões na 08.

## Verificação e mudança

- **TDD** em cada regra. Testes focados:
  - **Chave:** a mesma antes e depois de trocar o e-mail; diferente entre pessoas; o modo local sem mudança.
  - **Visibilidade:** `visibility-host` contra pessoa, `bots.manage`, as 11 permissões administrativas, pessoa desativada e loopback.
  - **Conversa alheia:** `team-private`, com a recusa por caminho, query, corpo e conversa selecionada.
  - **Dono:** troca pelo dono atual, por `bots.manage` e por terceiro (recusada); novo dono desativado (recusado); `owner.update`.
  - **Perguntas:** privada, de bot com dono e de dono desativado.
  - **Rotinas:** a nascida numa conversa privada não chega a outra pessoa por lista, stream ou rota, roda na conversa da pessoa e só reporta às dela; a sem conversa privada continua do dono do bot.
  - **DmzBot próprio:** criado uma vez por pessoa, idempotente, nunca visível a outra.
  - **Acesso:** conversão de `visibility` com e-mail conhecido e desconhecido; só `bots.manage` muda o acesso.
  - **Memória:** a conversa privada grava só na camada da pessoa; outra pessoa não a lê; a consolidação fica desligada.
  - **Catálogo:** 18 permissões; `content.share` gravado é preservado e ignorado; o desconto só com `connections.own` e `webhooks.create`.
  - **Tabela de rotas:** as linhas novas e a catraca de rotas.
  - **Catraca do escopo `admin`:** a contagem diminui nos arquivos convertidos.
  - **Interface:** superfícies por `usePerPerson()`, a tela de acesso só para `bots.manage` e a lista de conversas sem abas.
- **e2e no modo servidor:** duas pessoas e uma admin com as 11 permissões administrativas.
  - conversam com o mesmo bot, e ninguém recebe a conversa da outra por rota, stream ou busca;
  - `bots.manage` vê a configuração do bot e não as conversas;
  - criar bot, liberar acesso e trocar o dono;
  - trocar o e-mail mantém tudo;
  - desativar e reativar.
- **Modo local:** os testes de `request-auth`, visibilidade, pareamento e desktop passam sem alteração.
- **Conferência na tela:** a galeria e o app com a fixture isolada, em Marinho e Marfim, larga e estreita, por teclado.
- **Gate:** lint, typecheck, `pnpm i18n:check`, testes focados e catracas. O gate inteiro roda no GitHub Actions, com o label `full-ci`.
- **Rollout:** não há instalação em funcionamento. Os dados de teste gravados com a chave antiga ficam sem dono (Q79).
- **Documentos na entrega:**
  - os charters de Servidor e conversas, de Identidade e acesso (18 permissões, desconto reduzido) e de Interface e desktop;
  - a ADR 0011 como `accepted`;
  - `DESIGN.md` §17;
  - `docs/verification/identity.md`;
  - o item de controle de acesso em `docs/contexts/identidade-e-acesso/asvs-l2.md` que dependia da 04;
  - o registro.

**Critérios de aceite:**
1. Ninguém recebe a conversa privada de outra pessoa, nem com todas as permissões administrativas.
2. Trocar o e-mail não muda a chave nem o que a pessoa vê.
3. Só quem tem `bots.manage` muda o acesso a um bot. Só `bots.manage` troca o dono (até a [Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), também o dono atual), e a troca fica na Atividade.
4. Cada pessoa tem o próprio DmzBot, e o DmzBot compartilhado não existe no modo servidor.
5. O catálogo tem 18 permissões, e o membro cria bots.
6. O modo local passa nos mesmos testes de antes.

## Decisões desta spec

Vão além do grilling e são aprovadas com esta spec:
1. O interruptor do cliente é `state.status === "server"`, por `usePerPerson()`, sem campo novo no fio.
2. As rotas existentes são reaproveitadas (`/api/team/people`, `reports-to`), com contrato por chave no modo servidor, em vez de rotas novas.
3. A foto da pessoa sai do modo servidor (`/api/team/people/:id/picture` como `off`), e a interface usa iniciais.
4. A troca de dono em lote passa de `server.manage` para `bots.manage`.
5. A consolidação de memória entre conversas fica desligada no modo servidor.
6. Na conversão de acesso, o e-mail sem pessoa no `identity.db` é descartado.
7. O DmzBot próprio é criado na primeira requisição autenticada da pessoa, de forma idempotente, e não por evento de Identidade.

Acrescentadas na execução, a partir do [inventário](../../../../.superpowers/sdd/2026-12-13-04-dados-por-pessoa/ledger.md), e [aprovadas pelo usuário](../../../changes/decisions.md#inventario-da-04) em 2026-12-13:

8. As casas dos motores (`server/engine-homes/`) e o navegador do bot seguem a audiência da conversa, para os arquivos de sessão e os logins de uma pessoa não ficarem ao alcance da conversa de outra. O login do provedor continua comum.
9. O DmzBot próprio só tem os poderes de chefe (`chiefLevel`) quando a pessoa dele tem `bots.manage` efetiva. Sem pessoa ativa resolvida, não tem.
10. De `createTeamMessages` ligam a caixa “Precisa de você” e as menções a pessoas. `message_person` (o bot leva recado a um colega) fica desligado até a 2026-12-13-14, e o assistente que responde pela pessoa, até a 2026-12-13-05.
11. Um cartão de pedido do bot só é respondido por quem iniciou a conversa, por quem fez o pedido ou pelo dono do bot. Com o dono desativado ou ausente, responde quem tem `bots.manage`. Os cartões de revisão da memória comum do bot são de `bots.manage`. Nenhuma dessas respostas dá acesso a uma conversa que a pessoa não lê.
12. Numa sala, só quem pediu o turno ou quem tem `bots.manage` o para, e a mensagem de outra pessoa espera na fila.
13. “Sobre você” é editado por pessoa no modo servidor, por `GET` e `PUT /api/me` com `aboutMe`. O nome e o e-mail vêm da conta e não são editados ali.
14. `GET /api/team/people` devolve também `here: boolean`, se a pessoa está com o app aberto. Os frames de presença continuam nomeando a pessoa pelo e-mail, que é só exibição e não é gravado.
