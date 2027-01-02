# 2027-01-02-21 — Plano: bot pessoal configurável e uso só pelo canal

**Situação:** aguarda aprovação do usuário. Não autoriza código.

[Spec](../specs/2027-01-02-bot-pessoal-e-uso-pelo-canal.md). TDD, drivers falsos, migração só aditiva, sem dependência nova, sem subagentes. Fase 5. Cinco entregas, um PR cada, com testes focados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, charters e ledger.

## Entrega A — nó Humano e responsável (depois da 05 e da 14 E)

1. **Padrão para pessoas** (R1, R2). Novo `server/identity/person-defaults.ts`; `server/host/own-dmzbot.ts`, `default-bot.ts`, `studio/connection-operations.ts`, `person-resources.ts`. `grantsOf(person): { item: ConnectionId | ResourceKey; from: "company" | "unit" | "person"; unit?: string }[]`. Testes: `person-defaults.test.ts` “a unit's default reaches its people, an exception only its person”; `structure.test.ts` “who configures a person never reads what they do”.
2. **Autonomia** (R3). `server/identity/org.ts`, novo `server/host/responsible-autonomy.ts`; ferramentas `group_setup`, `studio`, `mcp_server`, `app_settings`. `type Act = "instructions" | "tools" | "skills" | "folders" | "automations" | "people" | "bots"`; `type Level = "no" | "confirm" | "direct"`; `levelFor(person, unit, act, { outside }): Level`. Teste: `responsible-autonomy.test.ts` “access, removal and archive always confirm”.
3. **Pedidos** (R4). Novos `server/change-requests.ts` (`runtime.db`), `server/host/change-requests-host.ts`; ferramenta `request_change` e goldens; caixa de entrada. Teste: `change-requests.test.ts` “the yes runs as who gave it, checked again”.
4. **Tela.** Painel da pessoa, “Padrão para pessoas” no setor e na empresa, níveis na ligação do responsável. Testes `.dom`; capturas.

## Entrega B — modo de acesso e cadastro (depois da 20)

5. **Conta** (R5, R7). `server/identity/db.ts` (`access`, `badge`), `people.ts`, `sign-in.ts`, `sessions.ts`, `mail.ts`. `hasEmail(person): boolean`; `createChannelPerson({ name, badge?, email?, phone? }, actor)`. O envio recusa `.invalid` em `mail.ts`, a única saída. Um teste guarda falha em tela ou resposta que devolva endereço `.invalid`. Teste: `people.test.ts` “a person without an address never signs in nor is mailed”.
6. **Código da administração** (R6, R8). `messenger-people.ts`: `inviteByHand(actor, person, channel, { phone?, emailToo })`, `accept(...)` com `{ is: "waits"; why: "phone" | "email" }`, `cutOff(actor, person)`. Testes: `messenger-people.test.ts` “the phone on file links, another one waits for the administrator”, “cutting off ends links, devices and open requests”.
7. **Tela.** Cadastro, modo por perfil e por pessoa, corte, confirmação do número. Testes `.dom`; capturas.

## Entrega C — links seguros (depois de B)

8. **Link, PIN e aparelho** (R9, R10). Novos `server/identity/secure-links.ts`, `server/identity/pins.ts` (mesmo hash das senhas), `server/routes/secure-links.ts`; `route-permissions.ts` (`POST /api/identity/secure/{check,pin,complete}`, públicas, com limite de tentativas). `issue({ person, kind: "pin" | "secret" | "account", item, bot, reason }): { url; expiresAt }`; `open(token, device?)`; `complete(token, proof, value)`. Testes: `secure-links.test.ts` “opening spends nothing”, “the fifth wrong PIN ends it and the third ended link pauses them”, “the device cookie opens no other route”.
9. **Ligação com o cofre, as contas e o canal.** `host/secret-cards.ts`, `vault-store.ts`, `routes/team-connections.ts`, `mcp-oauth.ts` (o retorno fecha pelo link, sem sessão), `host/messenger-asks.ts`. Teste e2e: `server/secure-link.e2e.test.ts` “the value reaches the vault and nothing else”, com busca do valor em logs, conversa e Auditoria.
10. **Página** `/seguro`, fora do aplicativo principal, para celular; `src/locales/*`. Testes `.dom`; capturas.

## Entrega D — aprovar conversando (com a 14 C)

11. **Leitura** (R11). Novo `server/host/consent-reader.ts`: `readConsent({ action, said }): Promise<"yes" | "no" | "unclear">`, a lista fechada primeiro, depois uma chamada sem ferramentas; erro, demora acima de 10 s ou formato errado dão `unclear`. Novo `server/host/consent-gate.ts`, com as condições do item 2 da spec. Teste: `consent-reader.test.ts`, com ao menos 60 frases em português e inglês, “nothing that refuses, doubts or adds a condition is a yes”.
12. **Canal e web** (R12). `host/messenger-asks.ts`, `demands/calls.ts`, `person-links.ts` (`approveVia` de fábrica pelo modo da pessoa), envio de mensagem na conversa do bot pessoal. Teste e2e: `server/consent.e2e.test.ts`, nos dois lugares, com “dois pedidos” e “só R$ 1.000”.

## Entrega E — prova

13. Frases da tarefa 11 com o Claude real, na verba já aprovada: um sim errado reprova. Cadastro, link e aprovação com o QA, no site de testes, com contas de teste.

## Ordem e disputas

B pode andar junto da 14 B. A depois da 14 E. C depois de B. D com a 14 C, no lugar do código curto. Disputas: `identity/db.ts` e `route-permissions.ts` (05, 06, 09, 14, 20); `messenger-asks.ts` e `demands/calls.ts` (14); `structure.ts` (03, 04, 05, 14).

## Efeitos

Migrações aditivas. Ninguém muda de modo ao atualizar. Três rotas públicas novas: pedem `/security-review` antes do merge da entrega C. Desfazer: reverter o PR; vínculos feitos ficam e podem ser cortados.
