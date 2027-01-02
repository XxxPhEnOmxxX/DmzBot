# 2027-01-01-02 — Plano: o e-mail das pessoas vai só a quem as administra

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-email-das-pessoas.md). Fase 4 do [roadmap](../../../changes/decisions/2027-01-02-roadmap-de-execucao.md), antes da 2027-01-02-14 A. Sem dependência, migração ou exclusão de dados.

## Regras

TDD; só testes focados, guardas e catracas. Uma entrega, um PR: servidor e web mudam juntos, porque a web usa o e-mail como identidade. Antes de começar, refazer o levantamento de `.email` em `src/` e `server/`, já que as fases 3 e 4 mexem nas mesmas telas.

## Servidor

- **T1** `server/identity/account.ts`: `person.key` em `/api/identity/me`. Teste: “one's own profile names its key”.
- **T2** `server/routes/team-owners.ts`: `email` só com `people.manage` ou na própria linha. Teste: `team-owners.test.ts`, “an address goes to who manages people, and to its person”.
- **T3** `packages/phone-protocol/src/team-presence.ts` e `server/host/team-presence-host.ts`: `team.presence { person: string; here }`, `thread.presence { threadId; people: string[] }`, com chaves; sai `shownAs`. Teste: `team-presence-host.test.ts`, “no frame carries an address”.
- **T4** `server/routes/channels.ts`, `server/host/team-owners.ts`: escolhas `{ key, name }`; `resolveThreadOwner({ id })` pela chave. Teste: `team-owners.test.ts`, “the choices are keys, and a key is kept”.
- **T5** `server/host/org-host.ts`, `shared/org.ts` (`email?`), `server/routes/internal-org.ts`: e-mail só com `people.manage`. Testes: `org-host.test.ts` e `internal-org.test.ts`, “a group's responsible reads names and ids”.
- **T6** `server/host/person-inbox.ts`, `team-messages.ts`, `shared/today.ts`, `packages/phone-protocol/src/{inbox,wire}.ts`: `person?: string` no lugar de `fromEmail`, `from.email` e `relay.email`; item antigo é lido e sai sem o endereço. Teste: `person-inbox.test.ts`, “an old line goes out without its address”.
- **T7** `server/host/connection-health-host.ts` e `server/identity/messenger-people.ts` (os dois pontos com `maker.email`). Testes: nos arquivos vizinhos, “a nameless inviter goes by the directory's name”.

## Web

- **T8** `src/state/team-people.ts` e `team-presence.ts`: `key` obrigatória, `email?`, “você” pela chave de `/api/identity/me`, recarga limitada. Testes: `team-people.test.ts`, “a list without addresses keeps everyone apart”; `team-presence.dom.test.ts`, “ten unknown frames reload once”.
- **T9** quem usa a pessoa: `SidebarPeople`, `TeamPresence`, `MentionMenu`, `TeamOwner`, `TeammateChip`, `InboxLine`, `room-feed/ThreadPanelHeading`, `bot-settings/PersonAccessSection`, `bot-access/OperatorsSection` (`.tsx`), `src/identity/GroupPeople.tsx` e `src/lib/new-bot.ts` (`reportsToFor` devolve `personId`). Testes: os de cada arquivo, sem `email` nos dados.

## Prova

- **T10** `server/identity/people-address.e2e.test.ts`: quatro perfis (membro, responsável de setor, só `bots.manage`, `people.manage`) leem as rotas e quadros da spec, e o corpo é procurado pelo e-mail alheio.
- Telas em Marinho e Marfim, larga e estreita, com dados de teste. Charter de Identidade e acesso. Revisão de segurança.

## Ordem e cobertura

T1 a T7 em paralelo, menos T2 com T4 (`team-owners`); depois T8, T9 e T10. R1→A1→T2–T7, T10; R2→A2→T1, T2, T10; R3→A3→T8, T9; R4→A4→T5; R5→A5→T8.
