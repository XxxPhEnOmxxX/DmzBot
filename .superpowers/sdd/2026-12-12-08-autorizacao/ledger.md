# Ledger — 2026-12-12-08 Autorização

[Spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-13-autorizacao.md) · [Plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-13-autorizacao.md) · [Grilling](grilling.md)

Branch: `dev/2026-12-12-08-autorizacao` · PR: [#29](https://github.com/XxxPhEnOmxxX/DmzBot/pull/29) · CI: ainda não rodou

| Tarefa | Commit | Teste que falhou primeiro / observações |
| --- | --- | --- |
| 0 | merge `origin/main` (conflito só no registro, resolvido mantendo as linhas 02, 03, 04, 05, 06, 07; 04, 05 e 06 seguem livres) | — |
| 1 | catálogo de permissões | `permissions.test.ts` escrito antes; a implementação foi escrita antes de rodá-lo, então o vermelho não foi observado (só as chaves de idioma faltavam). Registrado como desvio de processo. Também: `nav.js` do mockup tinha `no-unused-vars` que quebrava `pnpm lint`; passou a `globalThis.nav`. |

## Decisões

- Correção do lint em `docs/.../mockups/.../nav.js` (anterior à tarefa 1, vinda dos commits de spec da 08): o `pnpm lint` falhava na branch.

| 2 | perfis no identity.db e delegação | Testes de `profiles`, `delegation` e a migração escritos antes dos módulos; a falha inicial foi a de módulo ausente. Desvios do plano: `SCHEMA_V1` é exportado de `db.ts` e a fixture `identityDbV1()` o usa, em vez de copiar o SQL; perfis de fábrica mantêm o nome vazio (editar só vale em perfil da empresa); até a tarefa 3, `createPerson`/`changePerson`/`setPendingOwner` gravam `profile_id = role` como ponte. |
