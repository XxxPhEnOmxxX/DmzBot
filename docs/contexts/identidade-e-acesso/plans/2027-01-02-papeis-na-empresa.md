# 2027-01-02-20 — Plano: papéis na empresa

**Situação:** aguarda aprovação do usuário. Não autoriza código.

[Spec](../specs/2027-01-02-papeis-na-empresa.md). TDD, drivers falsos, migração só aditiva no esquema, sem dependência nova, sem subagentes. Fase 3, depois da 2027-01-02-19 e **antes da 02**. Três entregas, um PR cada, com testes focados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, charters e ledger.

## Entrega A — perfil e criação de bot

1. **Perfil Membro** (R1). `shared/identity/permissions.ts`: `MEMBER_PERMISSIONS`, `NEVER_FOR_MEMBER: ReadonlySet<Permission>`. `server/identity/db.ts`: próxima versão livre, tira as três e o gatilho `profiles_own_agent`. `server/identity/profiles.ts`: `ProfileError("never-member")`. Testes: `db.test.ts` “the member profile loses bots, tokens and acting alone; a company profile keeps its own”; `profiles.test.ts` “a member profile never gets engines, keys or security”.
2. **Criar bot** (R3, R5). `server/routes/bots-create.ts`, `server/host/internal-body-needs.ts`, `server/identity/internal-route-permissions.ts`, `route-permissions.ts`, `server/request-auth.ts`. `mayCreateBot(person, unitId: string | null): boolean`. `OWNER_BOT_PATCH_FIELDS` passa ao que a spec lista para o bot pessoal; quem responde pelo bot ou tem `bots.manage` mantém os campos de hoje. Testes: `bots-create.test.ts` “a responsible makes a bot in their unit alone”; `request-auth.test.ts` “the owner of a bot changes only what is theirs”.

## Entrega B — IA

3. **Liberadas por setor** (R2). Novo `server/identity/unit-models.ts`, tabela `unit_models(unit_id, instance_id, model)`; `modelsFor(unitId): { instanceId: string; model: string }[]`, interseção com os de cima que tenham lista. Operação `set_unit_models` no Studio, com prévia. Teste: `unit-models.test.ts` “a subunit only narrows”.
4. **Porta única** (R2). Novo `server/host/model-choice.ts`: `mayChooseModel({ person, bot, unit, selection }): true | "not-yours" | "not-released"`. Chamadores: `routes/bot-patch.ts`, `routes/tasks.ts`, `routes/bots-create.ts`, `app-settings/registry-bots.ts`, `host/own-threads.ts`, `host/org-setup-host.ts` e a rota que resolve `propose_model`. Um teste guarda lista os arquivos que gravam `modelSelection`, `fallback` ou `helperModel` e falha com um novo sem a porta. Teste: `model-choice.test.ts` “a member is refused on every path”.

## Entrega C — apps e tela

5. **Apps liberados** (R4). `server/config.ts` (`personalApps?: string[]`, semeada uma vez), `server/host/team-connections-host.ts`, `server/email/people.ts`, `server/routes/team-connections.ts`. Teste: `team-connections.test.ts` “an app not released neither connects nor runs; what was connected stays kept”.
6. **Tela** (R6). `workspaceRole` na resposta da sessão, `src/lib/use-workspace-role.ts`, `ChatView.tsx`, `SimpleModelMenu.tsx`, `ModelPicker.tsx`, `bot-settings/ModelSection.tsx`, `StudioPage.tsx`, `App.tsx`, tela de perfis e de conexões, `src/locales/*`. Testes `.dom` ao lado; capturas.

## Ordem e disputas

A → B → C; 3 e 5 podem ir em paralelo. Disputa `ChatView.tsx`, `ModelPicker.tsx` e `StudioPage.tsx` com a 02 e a 03: por isso vem antes. `identity/db.ts` com a 05, a 06, a 14 e a 21.

## Efeitos

O único membro do site de testes deixa de criar bots. Nenhum dado apagado. Desfazer: reverter o PR e devolver as três permissões na tela de perfis.
