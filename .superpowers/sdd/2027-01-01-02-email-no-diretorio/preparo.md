# Preparo — o e-mail das pessoas vai só a quem as administra (2027-01-01-02)

> Levantamento de 2026-12-31, por leitura, sobre `cc5086d737`. As linhas citadas podem ter mudado: confira na `main` do dia. “Chefe”, “exec-…” e `donas.md` são da orquestração daquela frente, já encerrada.

Base lida: `origin/mudanca/2026-12-29-correcoes` = cc5086d737. Nenhum teste rodado, nenhuma branch. Tudo por `git grep` e leitura; "não conferi" marca o que não li até o fim.

Já decidido (Chefe, 31/12): o e-mail vai só a quem tem `people.manage` e à própria pessoa; a identidade na web passa a ser a chave; mudança própria logo depois do gate, junto com a do isolamento da caixa do turno.

## Três achados que mudam o plano

1. **Na web o e-mail é identidade, não texto.** Tirar o campo sem trocar a identidade quebra o carregamento das pessoas (`src/state/team-people.ts:149`, `person.email.toLowerCase()`).
2. **São mais de três saídas.** Além das três que o Chefe nomeou, `GET /api/org` manda `candidates[].email` a quem gerencia qualquer grupo, e há mais quatro (tabela B).
3. **O nome de quem não escolheu nome é o começo do e-mail** (`server/identity/people-directory.ts:25`, `nameFromEmail`). Tirar o campo não esconde essa parte.

## 1. Saídas do e-mail

### A. As três nomeadas (no escopo)

| saída | onde | quem recebe hoje | contrato novo |
| --- | --- | --- | --- |
| `GET /api/team/people` | `server/routes/team-owners.ts:98` | toda pessoa conectada, de todos os ativos | `email` só com `people.manage` e na linha da própria pessoa; `key` passa a ser o nome de cada um. A regra da rota não muda (`route-permissions.ts:334`) |
| quadros `team.presence` e `thread.presence` | `server/host/team-presence-host.ts:49,74-78` (`shownAs` troca chave por e-mail) | `team.presence`: todos; `thread.presence`: quem vê a conversa | os quadros levam a chave (`shared/team-presence.ts`), sem o `shownAs` por e-mail |
| `GET /api/groups/:id/tasks/:thread/owners` e o `PATCH` do responsável | `server/routes/channels.ts:248,308`; `server/host/team-owners.ts:45,47-51` | quem abre o menu da conversa | a lista leva `{key,name}`; a gravação manda `{id: chave}`. `resolveThreadOwner` já aceita chave e guarda só `{id,name}` |

### B. Outras que achei (decidir se entram)

| saída | onde | quem recebe | observação |
| --- | --- | --- | --- |
| `GET /api/org`, `candidates[]` | `server/host/org-host.ts:106-107` | quem tem `org.manage` ou gerencia algum grupo | não achei uso do `email` na web (`git grep candidates -- src` só acha outra coisa): dá para tirar para quem não tem `people.manage` |
| catálogo de grupos do bot | `server/routes/internal-org.ts:48-55` | o turno do bot, com os membros dos grupos que a pessoa gerencia | vai ao modelo; não conferi se alguma ferramenta usa o e-mail para agir (`org-host.ts:124` aceita id ou e-mail) |
| caixa pessoal, `fromEmail` | `server/host/person-inbox.ts:328,503`; `team-messages.ts:146,385` | quem recebe a mensagem de outra pessoa | a web usa em `TeamOwner.tsx:165`, `TeammateChip.tsx:15`, `InboxLine.tsx:13-18` |
| quem pôs a conexão, `addedBy.email` | `server/host/connection-health-host.ts:117-119` | quem vê as conexões da equipe (não conferi a permissão) | |
| códigos de mensageiro, `by: maker.name \|\| maker.email` | `server/identity/messenger-people.ts:562` (e o convite, `:435`) | a pessoa convidada | só quando quem convidou não tem nome |
| `GET /api/identity/people` | `route-permissions.ts:144` | só `people.manage` | fica como está; alimenta `studio/people/PersonOpen.tsx:76` |

`withGroupPeople` (`server/group-mention-people.ts`) usa e-mail só dentro do servidor. Perfil próprio (`/api/identity/me`, `routes/me.ts`) é o da própria pessoa.

## 2. Usos na web (modo servidor)

| arquivo:linha | hoje | passa a |
| --- | --- | --- |
| `src/state/team-people.ts:16` | `email: string` obrigatório | `email?`; `key` obrigatório no modo servidor |
| `team-people.ts:23` | `personId` = chave, senão e-mail | mantém; o ramo do e-mail só sem chave |
| `team-people.ts:61` | menções deduplicadas por `person.email` (sem o campo, sobra um colega só) | `personId` |
| `team-people.ts:68-69` | `pictureOf` acha por e-mail | `personId`; a rota não manda foto no modo servidor |
| `team-people.ts:148-149` | marca "você" comparando e-mail; quebra sem o campo | comparar a chave; `/api/identity/me` precisa mandar a chave (não conferi se já manda), ou a lista manda `you` |
| `src/state/team-presence.ts:28-29,47-54` | casa quadro e pessoa por e-mail | por chave |
| `src/lib/room-thread-owner.ts:7-17` | conjunto de e-mails | conjunto de chaves |
| `src/components/room-feed/ThreadPanelHeading.tsx:37,71-73` | filtra, marca e grava por e-mail | por chave; `task.owner.id` já é a chave |
| `src/components/SidebarPeople.tsx:104-105` | `key` e `data-person` = e-mail | chave (e2e que procure `data-person` precisa olhar) |
| `src/components/TeamPresence.tsx:29` | `key` = e-mail | chave |
| `src/components/MentionMenu.tsx:43` | id `person:<e-mail>` | `person:<chave>`; conferir quem lê o id no `Composer` |
| `src/components/studio/StudioPage.tsx:212-213` | acha a pessoa pelo e-mail digitado | pode ficar: só `NewPersonModal.tsx:81` chama, e quem cria convite administra pessoas (confirmar a permissão de `new_person`) |
| `src/components/TeamOwner.tsx:42,54` | cor pela letra do e-mail | chave ou nome (não conferi: no modo servidor o fundo é neutro) |
| `TeamOwner.tsx:127,133,233` | `key`, linha do e-mail, `data-asking` | chave; a linha só quando houver e-mail |
| `src/components/bot-settings/PersonAccessSection.tsx:82,130,134,136` | busca por e-mail, `ownLevel(..., email)`, linha do e-mail | busca por nome (e e-mail se houver); linha só quando houver |
| `src/components/bot-access/OperatorsSection.tsx:92` | `detail: one.email` | opcional |
| `src/lib/new-bot.ts:37` | o dono do bot novo é `.email` | `personId(...)`: sem o campo, o "todos respondem a X" cai calado na própria pessoa |
| `InboxLine.tsx:13-18`, `TeammateChip.tsx:15`, `TeamOwner.tsx:165` | rosto a partir de `fromEmail` | só se `fromEmail` (tabela B) entrar |
| `src/lib/team-work-queue.ts:39-66` | reconhece "você" pelo próprio e-mail | fica: é o da própria pessoa; conferir `owner.email` de outros (o dono de sala não tem e-mail) |

Fora: `AccessOverview.tsx`, `ShareBotDialog.tsx` e `bot-access/access.ts` usam `useCloudTeamPeople`, nulo no modo servidor. `*-preview.tsx` são amostras, mas precisam dos tipos.

## 3. Contrato do servidor

- `GET /api/team/people`: `{ key, name, email?, here, managesBots? }`.
- Presença: `team.presence { person: chave, here }`, `thread.presence { people: chaves }`. Muda o tipo em `shared/`; página antiga aberta recarrega a lista ao não reconhecer (`team-presence.ts:28`), então conferir o laço.
- `/owners`: `{ people: [{ key, name }] }`; `PATCH` com `{ owner: { id: chave } }`.
- Sem migração: o responsável já é guardado por chave.

## 5. Testes vermelhos e retiradas

| teste | vermelho | retirada que o derruba |
| --- | --- | --- |
| e2e: quem não tem `people.manage` lê `/api/team/people` | nenhum e-mail alheio no corpo (busca por texto); o próprio vem; quem só tem `bots.manage` também não vê | devolver `email` sempre |
| e2e: com `people.manage` | vê todos | filtrar para todos |
| `team-presence-host.test.ts` | quadros sem `@` | voltar o `shownAs` por e-mail |
| e2e ou rota: `/owners` | só chave e nome; gravar pela chave funciona | devolver `email` |
| `GET /api/org` (se B entrar) | responsável de grupo sem `people.manage` não vê e-mail | devolver `email` |
| `team-people.test.ts` | lista sem e-mail: "você" marcado, duas menções, dono do bot novo certo | cada troca de `.email` por `personId` |
| `team-presence.dom.test.ts` | "está aqui" e quem vê casam por chave | casar por e-mail |
| `ThreadPanelHeading` (DOM) | opções aparecem e gravam a chave | filtrar por e-mail |

Passa pela revisora (dado de terceiro). Telas: conferir Midnight e Daylight, larga e estreita.

## 6. O que muda à vista

- Para quem não tem `people.manage`: some a linha do e-mail em "Reports to", no acesso por pessoa e nos operadores; a busca passa a ser por nome.
- Homônimos ficam iguais nessas listas.
- Quem não escolheu nome aparece com o começo do e-mail, como hoje.
- Nenhum texto novo. Classe visual: proposta D1; não conferi no DESIGN.md.

## 7. Decisões em aberto

| nº | pergunta | alternativas | recomendação |
| --- | --- | --- | --- |
| E1 | As saídas da tabela B entram? | (a) `/api/org`, caixa pessoal e conexões junto; (b) só `/api/org`; (c) nenhuma | (a): senão o e-mail continua saindo e a mudança promete mais do que faz |
| E2 | Catálogo de grupos que vai ao modelo | (a) sem e-mail para quem não tem `people.manage`; (b) como está | (a), depois de conferir se alguma ferramenta depende dele |
| E3 | Homônimos | (a) aceitar; (b) mostrar um segundo dado (perfil ou grupo) | (a) agora |
| E4 | Nome derivado do e-mail | (a) deixar; (b) pedir nome a quem não tem | (a), anotado no relatório |
| E5 | Quem convida no mensageiro sem nome (`messenger-people.ts:562`) | (a) usar o nome derivado; (b) deixar o e-mail | (a) |
