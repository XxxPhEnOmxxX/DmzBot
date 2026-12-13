# Plano — Autorização: perfis, permissões e portão das rotas

> Execução inline, numa sessão só, conforme o [contrato](../../../../AGENTS.md). Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, o owner e quem ele autorizar montam perfis com 19 permissões, e cada rota do servidor responde só a quem tem a permissão dela. O modo local fica como está.

**Arquitetura aprovada** ([ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md)):
- **Dados:** perfis em `identity.db` versão 2, com o código em `server/identity/`.
- **Contratos:** o catálogo de permissões fica em `shared/identity/`, lido pelo servidor e pela interface.
- **Portão:** uma tabela central liga método e caminho a uma regra e nega o que não está nela. `resolveRequestAuth` a consulta no modo servidor.
- **Pergunta única:** o código que decide por permissão chama `may(auth, permission)`.

**Stack:** Node 24, TypeScript, `node:sqlite`, zod, React, Tailwind, Vitest e Oxlint. Nenhuma dependência nova.

**Spec:** [2026-12-13-autorizacao.md](../specs/2026-12-13-autorizacao.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md).

## Início e ordem

- **Começa só** com a 2026-12-12-19 na `main` e a autorização do usuário.
- **Parte A (tarefas 1 a 6)** não toca nenhum dos seis arquivos que a 19 altera e que a 08 também usa: `server/index.ts`, `server/request-auth.ts`, `server/config.ts`, `server/routes/config.ts`, `server/routes/status.ts` e `src/state/store.tsx`.
- **Parte B (tarefas 7 a 15)** toca `index.ts`, `request-auth.ts`, `routes/config.ts` e `store.tsx`, sempre sobre a `main` com a 19. `server/config.ts` e `routes/status.ts` não precisam mudar: o mapa de campos fica num arquivo novo, e as rotas de `status.ts` são cobertas pela tabela.
- `server/routes/bot-patch.ts`, `server/routes/bots-create.ts`, `BotSettingsDialog`, `NewBotDialog`, `Sidebar` e os catálogos também mudam na 19 e também ficam na Parte B, salvo as chaves novas dos catálogos.

**Por que não dividir mais a 08.** A divisão em três entregas (08, 2026-12-13-04 e 2026-12-13-05) já foi decidida na Q73. Uma quarta separaria os perfis do portão, e a `main` teria um editor cujas permissões não valem. As duas partes ficam num PR só. A Parte A nega a mais, e nunca a menos, enquanto a Parte B não entra: até a tarefa 7, quem não tem todas as permissões administrativas continua fora de toda rota de admin.

## Restrições globais

- **Escopo:** só o da spec. Dados por pessoa ficam com a 2026-12-13-04. Agentes, confiança `service`, sandbox, limites e rede, com a 2026-12-13-05. Retirada do Cloud, com a 2026-12-13-06.
- **Modo local intacto:** sem `DMZ_MODE`, nenhum comportamento, arquivo ou rota muda. Os testes que existem passam sem edição, salvo os da identidade, que é só do modo servidor, e as catracas.
- **TDD em toda tarefa de produto:** teste vermelho escrito e rodado antes da implementação.
- **Após cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes da tarefa>`. Cada commit compila e passa.
- **Segredos:** nenhum teste, log, fixture ou commit tem senha, código, token ou e-mail real.
- **Catálogos:** chaves novas em `src/locales/en.json` e `src/locales/pt-br.json`. Depois, `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- **Catracas de tamanho e de guardas:** `server/index.ts` não ganha guarda de caminho nem passa do número escrito em `file-size-ratchet.test.ts`.
- **Commits:** locais, ao fim de cada tarefa, `tipo(contexto): resumo (2026-12-12-08)`, com autoria de Isaque Gonsalves e sem coautoria.

## Detalhes que o plano fixa

Cumprem a spec sem mudá-la. Se algum não se sustentar, a execução para e volta à spec.

1. **Ids dos perfis de fábrica:** `owner`, `admin` e `member`. Os da empresa usam `randomUUID()`. Assim, os papéis da versão 1 viram perfis sem tradução.
2. **Uma linha por par:** os caminhos da tabela são padrões como `/api/bots/:id/memory`. Na mesma posição, o segmento literal vence o parâmetro, então cada método e caminho tem uma linha só. Duas linhas com a mesma forma reprovam na catraca.
3. **O que espera a 2026-12-13-04:** `effectivePermissions()` desconta `bots.create`, `content.share`, `connections.own` e `webhooks.create` de quem não tem `bots.manage`. É o único lugar dessa regra, usado pelo portão e pela interface, e a 2026-12-13-04 o apaga. As regras de delegação comparam o perfil como foi gravado, sem o desconto.
4. **Acesso total fora do cadastro do bot** também exige `bots.trust`: abrir ou mudar uma conversa para Total ou Personalizada, escolher a pasta dela, e pôr qualquer desses valores nos padrões de bot novo.
5. **Nomes reservados:** um perfil da empresa não pode se chamar Owner, Administrador, Administrator, Membro ou Member, sem diferenciar maiúsculas, porque a tela mostra os de fábrica com esses nomes.

## Entradas que a spec não detalha

Cada uma tem teste na tarefa indicada.

1. **Duas pessoas salvam ao mesmo tempo** mudanças que, juntas, deixariam ninguém gerenciando pessoas e perfis: só a primeira passa (tarefa 2).
2. **Caminho fora da forma canônica** (barra no fim, barra dupla, `%2F`, maiúsculas): o portão nega, e nunca usa a regra de outra rota (tarefa 6).
3. **Perda da permissão com a página aberta** ou com uma edição por salvar: aviso de acesso, sem tela vazia nem repetição sem fim (tarefa 12).
4. **Nome de pessoa que começa com `=`, `+`, `-` ou `@` no CSV** da auditoria: a planilha não o executa (tarefa 5).
5. **Perfil com uma permissão que esta versão não conhece:** abre, salva e mantém a permissão (tarefa 2).

## Tarefas

### Tarefa 0: registro e base

- [x] Com o plano aprovado: `docs/changes/README.md` com a 08 `em andamento` e o link do plano. Commit `docs(identidade): 08 em andamento, com o plano (2026-12-12-08)`.
- [ ] Ao começar a implementação: conferir que a 19 está em `origin/main`, rodar `git merge origin/main` na branch e conferir que as linhas 2026-12-13-04, -05 e -06 do registro continuam livres. Rodar `pnpm vitest run server/identity scripts/testing server/request-auth.test.ts`. Esperado: PASS.

---

## Parte A: sem os arquivos da 2026-12-12-19

### Tarefa 1: catálogo de permissões

**Arquivos:** novos `shared/identity/permissions.ts` e `shared/identity/permissions.test.ts`; chaves `permission.<id>.name` e `permission.<id>.help` e as dos quatro grupos nos dois catálogos, com os textos da spec e dos mockups.

**Produz:**
- `ADMINISTRATIVE_PERMISSIONS` (11) e `EVERYDAY_PERMISSIONS` (8), na ordem da spec; `PERMISSIONS`; `type Permission`; `permissionSchema`;
- `PERMISSION_GROUPS: readonly { id: "people" | "server" | "bots" | "everyday"; permissions: readonly Permission[] }[]`;
- `TOKEN_PERMISSIONS`: as de uso, menos `tokens.create`;
- `isAdministrative(p: Permission): boolean`;
- `holdsAll(held: ReadonlySet<Permission>, needed: Iterable<Permission>): boolean`;
- `effectivePermissions(held: ReadonlySet<Permission>): ReadonlySet<Permission>`.

- [ ] Testes vermelhos:
  - 19 identificadores únicos, 11 e 8; os quatro grupos cobrem todos, uma vez cada;
  - `TOKEN_PERMISSIONS` não tem `tokens.create` nem nenhuma administrativa;
  - `effectivePermissions` tira as quatro sem `bots.manage` e devolve tudo com ele;
  - cada permissão tem nome e explicação em `en.json` e `pt-br.json`.

  Rodar `pnpm vitest run shared/identity/permissions.test.ts`. Esperado: FAIL.
- [ ] Implementar. Esperado: PASS, mais `pnpm i18n:check`.
- [ ] Commit `feat(identidade): catálogo de permissões (2026-12-12-08)`.

### Tarefa 2: versão 2 do banco e perfis

**Arquivos:**
- `server/identity/db.ts`: `IDENTITY_SCHEMA_VERSION = 2` e a migração 1 → 2, na transação da abertura; um arquivo novo nasce na 2;
- novos `server/identity/profiles.ts` e `server/identity/delegation.ts`;
- testes `db.test.ts`, `profiles.test.ts` e `delegation.test.ts`, com a fixture nova `identityDbV1()` em `test-fixtures.ts`, que guarda o SQL da versão 1 como está hoje.

**Produz:**

```ts
// profiles.ts
export type ProfileKind = "owner" | "admin" | "member" | "custom";
export interface Profile { id: string; kind: ProfileKind; name: string; requiresCode: boolean; permissions: ReadonlySet<Permission>; updatedAt: number }
export interface ProfileInput { name: string; requiresCode: boolean; permissions: readonly Permission[] }
export class ProfileError extends Error { readonly code: "missing" | "fixed" | "name" | "too-many" | "in-use" | "grant" | "changed" | "last-manager" }
export function getProfile(db, id: string): Profile | null;
export function listProfiles(db): (Profile & { people: number })[];
export function createProfile(db, actor: string, input: ProfileInput, now?: number, ipPrefix?: string): Profile;
export function changeProfile(db, actor: string, id: string, input: ProfileInput & { updatedAt: number }, now?: number, ipPrefix?: string): Profile;
export function deleteProfile(db, actor: string, id: string, now?: number, ipPrefix?: string): void;

// delegation.ts
export interface Authority { id: string; unlimited: boolean; permissions: ReadonlySet<Permission> }
export function authorityOf(db, actor: string): Authority;              // "cli", "system" e o owner ativo são unlimited; pessoa inativa ou sem perfil não tem nada
export function mayAssign(by: Authority, profile: Profile): boolean;    // nunca o perfil owner
export function mayActOn(by: Authority, personId: string, profile: Profile | null): boolean; // nunca o owner nem a si mesma
export function mayEdit(by: Authority, profile: Profile, next: Iterable<Permission>): boolean;
export function keepingAManager<T>(db, change: () => T): T;             // lança "last-manager"
export function peopleWith(db, permission: Permission, except?: string): Person[]; // ativas, com o owner
```

- **Migração:** cria `profiles` e `profile_permissions`, grava os três perfis de fábrica e as permissões deles, acrescenta `people.profile_id` e `script_tokens.permissions TEXT NOT NULL DEFAULT ''`, preenche `profile_id` com o papel e leva `settings.mfa_for_members` para `requires_code` do Membro.
- **`keepingAManager`** conta, dentro da transação e antes e depois de `change`, as pessoas ativas além do owner com `people.manage` e `profiles.manage`. Recusa quando havia alguma e não sobra nenhuma, salvo se o owner ativo é a única pessoa ativa.
- **`changeProfile`:**
  - grava `requires_code = 1` quando sobra alguma permissão administrativa;
  - apaga e regrava só as permissões que esta versão conhece;
  - encerra, com `session_revoked`, as sessões sem código de quem passou a precisar de um;
  - grava `profile.changed` com `added` e `removed` em texto separado por vírgula.

- [ ] Testes vermelhos:
  - um banco da versão 1 com os três papéis, sessões, um token e um owner pendente abre na 2 com tudo preservado, e `mfa_for_members = 1` vira `requires_code` do Membro;
  - uma migração que falha no meio deixa o arquivo na versão 1 e diz o motivo;
  - o Administrador nasce com as 19, o Membro com 6 das 8 de uso, e o Owner tem todas sem depender das linhas gravadas;
  - nome: 1 a 40 caracteres, repetido com outra caixa ou reservado recusa com `name`; o 51º perfil da empresa recusa com `too-many`;
  - Owner não edita nem exclui; os de fábrica não se excluem; perfil em uso por pessoa convidada ou desativada não se exclui;
  - `updatedAt` antigo recusa com `changed` e nada é gravado;
  - cada regra de delegação da spec, por pessoa com `people.manage` só, com `profiles.manage` só, com as duas e pelo owner;
  - editar um perfil que já tem algo que falta a quem edita recusa com `grant`, mesmo que a mudança só retire;
  - "sobra alguém" por edição do perfil, com a exceção do owner sozinho; duas conexões que salvam juntas não passam as duas;
  - uma permissão desconhecida gravada à mão não aparece na leitura e continua no banco depois de salvar;
  - ganhar a primeira permissão administrativa encerra a sessão sem código, inclusive a de quem tem a exceção "Nunca pedir"; ligar só "Pedir código" poupa essa pessoa;
  - cada mudança grava um evento na mesma transação, e `verifyAudit` confere.

  Rodar `pnpm vitest run server/identity/db.test.ts server/identity/profiles.test.ts server/identity/delegation.test.ts`. Esperado: FAIL.
- [ ] Implementar. Esperado: PASS.
- [ ] Commit `feat(identidade): perfis no identity.db e regras de delegação (2026-12-12-08)`.

### Tarefa 3: pessoas, convites, links e código pelo perfil

**Arquivos:** `server/identity/` (`people.ts`, `mfa-policy.ts`, `sessions.ts`, `onboarding.ts`, `recovery.ts`, `unlock.ts`, `administration.ts`, `account.ts`, `import.ts`, `cli.ts`, `replies.ts`, `test-fixtures.ts`) e os testes de cada um; `shared/identity/types.ts`; `server/user-errors.ts` e as chaves `serverError.identity.*`.

**Consome:** tudo da tarefa 2.

**Produz:**
- `Person` ganha `profileId: string | null` e perde `role`; `isOwner(person)`; `createPerson(db, { email, profileId, state, name?, language? }, actor, now?)`;
- `PeopleRefusal` ganha `grant`, `above` e `self`, e `last-manager` no lugar de `last-admin`;
- `scopesForPermissions(p: ReadonlySet<Permission>): IdentityScope[]`, com `admin` só para quem tem as 11 administrativas, no lugar de `scopesForRole`;
- `mfaRequirement(db, person)` com `MfaReason = "permissions" | "profile" | "exception"`;
- `activePerson(db, email, profileId, hash?)` na fixture, que aceita `"owner" | "admin" | "member"` como hoje.

**Regras:**
- `people.role` só é lido e gravado para marcar o owner. Para os outros, grava `member`.
- As respostas e os pedidos HTTP ainda usam `role` até a tarefa 5. Como `admin` e `member` são ids de perfil, `administration.ts` faz a ponte sem tabela de conversão.
- Um convite vale enquanto quem o fez está ativo, tem `people.manage` e ainda pode atribuir o perfil. Um link de redefinição de administrador vale enquanto quem o fez ainda pode agir sobre a pessoa. Os dois são conferidos no uso.
- Um link pedido por e-mail só existe e só vale para quem não tem permissão administrativa.
- Os avisos de conta vão para `peopleWith(db, "people.manage")`, e os de SMTP, para `peopleWith(db, "security.manage")`.
- `owner_previous_role` já guarda `admin` ou `member`, que são ids de perfil. A chave passa a guardar qualquer id. Se o perfil não existe mais, a pessoa volta como Membro.

- [x] Testes vermelhos:
  - cada caminho de concessão recusa o que passa do próprio perfil: convite, reenvio, novo convite para o mesmo e-mail e troca de perfil;
  - cada ação sobre alguém com mais permissões recusa com `above`: desativar, desbloquear, encerrar sessões, exigir troca de senha, link de redefinição e cancelar convite;
  - ninguém muda o próprio perfil, exceção ou estado;
  - o convite e o link de redefinição deixam de valer quando quem os fez perde a permissão, é desativado, ou o perfil da pessoa ganha algo que quem fez não tem;
  - trocar o perfil encerra sessões, tokens, códigos e links de redefinição, e mantém o convite pendente;
  - quem tem só `audit.view` precisa de código e não recebe link de redefinição por e-mail;
  - `scopesForPermissions` devolve `admin` com as 11 e `client` com 10;
  - o import e `dmzbot owner create` gravam o perfil, e trocar o owner pendente devolve o perfil da empresa que a pessoa tinha.

  Rodar `pnpm vitest run server/identity`. Esperado: FAIL nos novos.
- [x] Implementar. Esperado: PASS em toda a pasta, com os e2e.
- [x] Commit `feat(identidade): convites, recuperação e código seguem o perfil (2026-12-12-08)`.

### Tarefa 4: tokens de script com permissões

**Arquivos:** `server/identity/script-tokens.ts`, `server/identity/sessions.ts`, `shared/identity/types.ts`, `script-tokens.test.ts` e `sessions.test.ts`.

**Produz:**
- `createTokenRequestSchema` ganha `permissions: z.array(z.enum(TOKEN_PERMISSIONS))`, sem repetição e padrão vazio; `ScriptTokenInfo.permissions: Permission[]`;
- `interface Principal { personId: string; profile: { id: string; kind: ProfileKind }; permissions: ReadonlySet<Permission>; credential: "browser" | "token" }`, em `sessions.ts`, já com `effectivePermissions`;
- `createIdentityGate` devolve `principal` ao lado de `record` em `session`, `scriptToken` e `ticket`, lido na mesma consulta da sessão.

- [x] Testes vermelhos:
  - o token nasce vazio, e criar com permissão que a pessoa não tem recusa com `grant`;
  - a permissão efetiva é a interseção com o perfil de agora: tirar do perfil tira do token na chamada seguinte, e devolver devolve;
  - um token da versão 1 fica sem permissão;
  - o principal de um ticket é o da sessão dele;
  - pessoa com `profile_id` nulo ou inexistente tem o conjunto vazio.

  Esperado: FAIL.
- [x] Implementar. `IdentityGate` em `request-auth.ts` não muda aqui: `service.ts` entrega a ele só o que pede hoje. Esperado: PASS.
- [x] Commit `feat(identidade): permissões nos tokens de script (2026-12-12-08)`.

### Tarefa 5: rotas de perfis, filtros e exportação da auditoria

> **Nota de 2026-12-13:** a exportação em CSV dos eventos de acesso e contas, descrita nesta tarefa, saiu depois de pronta por decisão do usuário ([decisions.md](../../../changes/decisions.md)). O texto abaixo fica como registro do que foi feito.

**Arquivos:**
- novos `server/identity/audit-export.ts`, `shared/identity/audit-events.ts` e seus testes;
- `server/identity/audit.ts`, `administration.ts`, `account.ts` e `service.ts`; `server/routes/identity-admin.ts` e `identity-me.ts`; `shared/identity/types.ts` e `sensitive-actions.ts`;
- `server/identity/routes.e2e.test.ts`.

**Produz:**
- **Tipos:** `profileInputSchema`, `profilePatchSchema` (com `updatedAt`), `ProfileInfo` (`id`, `kind`, `name`, `requiresCode`, `permissions`, `people`, `updatedAt`, `editable`, `assignable`); `PersonInfo` com `profile: { id, kind, name }` e `manageable: boolean`; `MeResponse.person.profile` e `MeResponse.permissions`, como gravadas; `GET /api/auth/session` com `profile` no lugar de `role`; `inviteRequestSchema` e `personPatchSchema` com `profileId`.
- **Auditoria:** `AUDIT_EVENTS: Record<AuditGroup, readonly string[]>`, com os grupos `sessions`, `people`, `profiles`, `security`, `tokens` e `cli`; `appendAudit` só aceita evento dessa lista; `readAudit(db, { before?, limit?, person?, type?, from?, to? })`; `exportAudit(db, filters): string`, com até 10.000 linhas e `csvCell` de `server/usage-ledger.ts`.
- **Rotas** da tabela HTTP da spec. `identity-admin.ts` pergunta a permissão de cada rota em vez do papel, sobre `authorityOf`.
- **Aviso:** `changed("profiles")` depois de criar, mudar ou excluir um perfil, e `onPermissionsChanged(listener: (personIds: string[]) => void)` no serviço, chamado quando um perfil muda.
- **Recusas** em `replies.ts`: `permission` (403, com `permission` no corpo), `grant`, `above` e `self` (403), `in-use` (409, com `count`), `name` (409), `too-many` (409), `fixed` (403), `changed` (409, `code: "profile_changed"`) e `last-manager` (409).

- [x] Testes vermelhos, na fixture isolada:
  - quem tem as 11 administrativas cria, edita, duplica por `POST` e exclui; sem reautenticação recente, recebe `reauth_required`;
  - `DELETE` de perfil em uso diz quantas pessoas são;
  - os filtros combinam, e a paginação continua certa com filtro;
  - o CSV respeita os filtros, para em 10.000 linhas, não traz os hashes, protege nome que começa com `=`, `+`, `-` ou `@` e grava `audit.exported`;
  - `GET /api/identity/audit/people` devolve só id e nome;
  - `GET /api/identity/me` traz o perfil e as permissões, e `PATCH /api/identity/policy` recusa `mfaForMembers`.

  Esperado: FAIL.
- [x] Implementar. A interface que lê `role` e `mfaForMembers` (`src/identity/*`, `SecurityPage.tsx`) recebe só o ajuste para compilar e continuar funcionando com os dois perfis de fábrica. As telas novas vêm na Parte B. Esperado: PASS, com `pnpm vitest run server/identity src/identity`.
- [x] Commit `feat(identidade): rotas de perfis, filtros e exportação da auditoria (2026-12-12-08)`.

### Tarefa 6: a tabela de rotas e a catraca

**Arquivos:** novos `server/identity/route-permissions.ts`, `server/identity/route-gate.ts`, `route-gate.test.ts`, `server/testing/api-routes.ts` e `scripts/testing/route-permission-ratchet.test.ts`. Sai `server/identity/public-routes.ts`, com as listas públicas na tabela; mudam os imports de `service.ts`, `identity-public.ts` e `identity-public-route-ratchet.test.ts`.

**Produz:**

```ts
// route-permissions.ts
export type RouteRule = "public" | "account" | "base" | "service" | "off" | Permission | readonly Permission[]; // lista: qualquer uma destas
export interface RouteEntry { methods: readonly Method[]; path: string; rule: RouteRule; service?: true; why?: string }
export const ROUTE_PERMISSIONS: readonly RouteEntry[];
// route-gate.ts
export type Caller = { kind: "person"; permissions: ReadonlySet<Permission>; credential: "browser" | "token" } | { kind: "service" } | { kind: "stranger" };
export type Verdict =
  | { allow: true; entry: RouteEntry }
  | { allow: false; status: 401 | 403 | 404; code?: "server_mode" | "route_undeclared" | "permission"; permission?: Permission };
export function findRoute(method: string, path: string): RouteEntry | null;
export function judgeRoute(method: string, path: string, caller: Caller): Verdict;
export function routeIsAdministrative(method: string, path: string): boolean; // para a atividade de administração
// server/testing/api-routes.ts
export function serverApiRoutes(): { path: string; from: string }[]; // um caminho de exemplo por literal "/api/…" e por regex /^\/api\/…/ do servidor
export const NOT_SERVER_ROUTES: Readonly<Record<string, string>>;    // caminhos de outros serviços, com o motivo
```

- **`serverApiRoutes`** lê `server/**/*.ts`, menos testes e `server/testing/`, e abre as alternativas de cada regex. Uma sintaxe que ele não conhece reprova o teste, para ninguém escapar em silêncio.
- **A tabela** segue "Como as rotas de hoje se distribuem", da spec, área por área. Cada linha que sai do que `CLIENT_ALLOW` dava a um membro traz `why`.
- **Desempenho:** a tabela é compilada uma vez, na carga do módulo.
- **Caminho:** comparação exata, sem decodificar e sem ignorar barra no fim. `:nome` casa um segmento não vazio; `*` só existe no fim, para `internal/*` e os prefixos `off`.

- [x] Testes vermelhos:
  - `judgeRoute` com cada regra contra owner, Administrador, Membro, só `audit.view`, sem perfil, token com e sem a permissão, `service` e visitante, com o status e o código da spec;
  - rota ausente nega até o owner com `route_undeclared`; `off` responde 404 a todos; `HEAD` vale como `GET`; método não listado nega;
  - `/api/bots/`, `/api//bots`, `/api/bots%2Fx`, `/API/bots` e `/api/identity/people/../audit` depois de normalizado nunca recebem a regra de outra rota;
  - catraca: todo caminho de `serverApiRoutes()` e de `clientApiPaths()` tem linha; nenhuma forma se repete; toda linha casa com alguma rota do código;
  - catraca: nenhum par que `requiredScope` dá como `admin` tem regra `base`; as linhas marcadas `service` são as de `SERVICE_ALLOW`, e só elas.

  Rodar `pnpm vitest run server/identity/route-gate.test.ts scripts/testing/route-permission-ratchet.test.ts`. Esperado: FAIL, com a lista do que falta.
- [x] Preencher a tabela até a catraca passar. Nada a usa ainda. Esperado: PASS.
- [x] Commit `feat(identidade): tabela de permissões por rota, com catraca (2026-12-12-08)`.

---

## Parte B: sobre a `main` com a 2026-12-12-19

### Tarefa 7: o portão no pedido

**Arquivos:** `server/request-auth.ts`, `server/identity/service.ts`, `server/identity/server-mode.ts`, `server/admin-audit-plan.ts`, `server/index.ts`, `server/testing/identity-server.ts`; testes `request-auth.test.ts`, `request-auth-identity.test.ts`, o novo `admin-audit-plan.test.ts`, as catracas públicas e de `GET`, e o novo `server/identity/authorization.e2e.test.ts`.

**Produz:**
- `RequestAuth`, quando vem de sessão do modo servidor, com `personId`, `profile`, `permissions` e `credential`;
- `may(auth: RequestAuth, permission: Permission): boolean`: com `permissions`, responde por elas; sem elas, responde `ownerOrAdmin(auth)`;
- `IdentityGate.session`, `scriptToken` e `ticket` com `principal`;
- no modo servidor, `judgeRoute` no lugar de `requiredScope`, e a marca `service` da tabela no lugar de `serviceAllowed`. A exigência de mesma origem e a de trocar a senha vêm antes, como hoje;
- a recusa com `error`, `errorKey`, `code` e `permission`, e uma linha de log com método, padrão e regra;
- `serverModePairingRoute(path)` passa a responder pela regra `off`, com o mesmo 404 de hoje para qualquer pessoa;
- `adminAuditPlan(method, path, sharedComputers, serverMode)`, com `config: routeIsAdministrative(...)` no modo servidor;
- `workspaceBackupAccess.authorized` pergunta `may(current, "server.manage")`;
- `startIdentityServer().cookieFor(permissions: readonly Permission[]): string`.

- [x] Testes vermelhos:
  - `may` nos dois modos;
  - com o servidor real, para cada permissão, uma pessoa só com ela: passa do portão numa rota da área e recebe 403 com `permission` numa de outra área;
  - o owner não recebe `route_undeclared` em nenhum caminho de `clientApiPaths()`;
  - token de script nunca entra em rota `account`;
  - um upgrade de WebSocket sem a permissão é recusado antes do handshake;
  - a atividade de administração registra a mudança de quem tem só `usage.manage`;
  - todos os testes de `request-auth` do modo local, sem edição.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS. Rodar também `server/request-auth.e2e.test.ts`, `server/sign-in-code.e2e.test.ts`, `server/cli-service-trust.e2e.test.ts` e `server/admin-activity.e2e.test.ts`.
- [x] Commit `feat(identidade): o portão do modo servidor decide pela tabela (2026-12-12-08)`.

### Tarefa 8: checagens dentro das rotas

**Arquivos:** os da tabela; novos `server/identity/trust-fields.ts`, `trust-fields.test.ts` e `scripts/testing/admin-scope-ratchet.test.ts`.

| Permissão | Onde `ownerOrAdmin` ou o escopo `admin` vira `may()` |
| --- | --- |
| `providers.manage` | `routes/instances.ts`, `live-access.ts` |
| `connectors.manage` | `routes/connectors.ts`, `routes/network-connectors.ts`, `routes/email.ts`, `routes/postiz.ts`, `routes/secret-cards.ts`, `host/mcp-sign-in-cards.ts`, `host/vault-readers.ts` |
| `usage.manage` | `routes/usage-caps.ts` |
| `bots.manage` | `routes/bot-patch.ts`, `routes/bots-create.ts`, `routes/channels.ts`, `routes/team-files.ts`, `department-access.ts`, e o padrão do bot em `routes/tasks.ts` |
| `bots.trust` | `routes/computers.ts`, `routes/desktop-viewer.ts`, `desktop-viewer-targets.ts`, e a pasta em `routes/tasks.ts` |
| `server.manage` | `routes/share.ts`, `routes/app-settings.ts`, `routes/update-check.ts`, `routes/notifications.ts`, `routes/browser-sign-in-backups.ts` |
| `publish.create` | `routes/published-pages.ts` |

**Produz:**
- `botFieldsNeedTrust(fields: Record<string, unknown>): string | null`, com o primeiro campo que exige `bots.trust`: `approvalMode` `full` ou `custom`, `computer`, `cwd`, `localVm`, `cloudBackend`, `vpsAlias`, `autoStartVps` e `acknowledgeLocalAuto`. Usado em `bot-patch.ts`, `bots-create.ts`, `tasks.ts`, `teams.ts` e `share.ts`;
- `may(auth, "bots.trust")` também para gravar ou testar o executável de um provedor (`instances.ts`) e criar ou mudar um servidor MCP por comando (`mcp-servers.ts`);
- a catraca do escopo: o mapa de arquivo para quantidade das checagens que sobram em `server/`, fora dos testes, cada um com o motivo. O número só diminui.

- [x] Testes vermelhos:
  - com `bots.manage` só: muda nome e modelo de qualquer bot; recusa cada campo de confiança, também por pacote e por time importado, sem gravar nada;
  - campo de aparência continua aberto a quem é `base`;
  - com `connectors.manage` só: cria um MCP por endereço e recusa um por comando; com `providers.manage` só: salva uma chave e recusa um executável;
  - conversa: abrir em Total, mudar para Total ou Personalizada e escolher a pasta exigem `bots.trust`;
  - quem tem `bots.create` sem `bots.manage` é recusado;
  - modo local: os testes de cada arquivo, sem edição.

  Esperado: FAIL.
- [x] Implementar arquivo a arquivo. Esperado: PASS.
- [x] Commit `refactor(servidor): as rotas perguntam pela permissão da área (2026-12-12-08)`.

### Tarefa 9: configurações por campo

**Arquivos:** novos `server/config-permissions.ts` e seu teste; `server/routes/config.ts`; em `server/index.ts`, `configForAccess`.

**Produz:**
- `CONFIG_PERMISSIONS: Record<keyof ConfigPatch, Permission>`, exaustivo pelo tipo, para que um campo novo não compile sem dono:
  - `providers.manage`: chaves e endereços de provedores, `defaultModelSelection`, `automaticRecovery`, `cacheKeepWarm`, `tts`, `decider`, `live`, `imageGen`, `videoGen` e `threadTitles`;
  - `connectors.manage`: `composio` e `mcp`;
  - `usage.manage`: `budgets` e `billing`;
  - `server.manage`: todo o resto;
- `configPatchPermissions(patch: ConfigPatch): Permission[]`, com `bots.trust` quando `newBotDefaults.profile` tem um campo de `botFieldsNeedTrust`;
- `configForAccess(status, can: (p: Permission) => boolean, session?)`: parte do que um membro vê e acrescenta as seções das permissões da pessoa. Com as quatro, é igual ao que o admin vê hoje.

- [x] Testes vermelhos: um campo de cada área com e sem a permissão; um pedido com duas áreas sem uma delas recusa inteiro e nada é salvo; padrão de bot novo em Total sem `bots.trust` recusa; a leitura de quem tem só `usage.manage` não traz a dica de nenhuma chave, o alias de SSH nem a lista de entrada; o modo local devolve o mesmo de antes. Esperado: FAIL.
- [x] Implementar. A checagem vem logo depois de `parseConfigPatchForPerson`, antes de qualquer efeito. Esperado: PASS, com `pnpm vitest run server/routes/config server/config`.
- [x] Commit `feat(servidor): permissão por campo em /api/config (2026-12-12-08)`.

### Tarefa 10: stream de eventos

**Arquivos:** `server/index.ts` (`broadcast`, `streamJson`, `streamView`, abertura do stream), `server/routes/app-settings.ts`, `server/identity/service.ts`, `server/identity/authorization.e2e.test.ts`.

**Produz:**
- `broadcast(payload, { permission?: Permission, ... })` no lugar de `adminOnly`: avisos de gasto, `usage.manage`; catálogo de apps, `connectors.manage`; chamadas ao vivo, `providers.manage`; os demais, `server.manage`;
- `StreamView.may(permission)` no lugar de `admin`: `config` por seção, `bot` inteiro para `bots.manage`, e o restante na forma de membro para quem não tem o escopo `admin`;
- `identity.onPermissionsChanged` fecha, com `closeSessionStreams`, os streams das sessões dessas pessoas. A reconexão recebe `resumed: false`, para o cliente buscar de novo o que antes não via.

- [x] Testes vermelhos, no servidor real:
  - duas pessoas com permissões diferentes recebem, do mesmo evento de configuração, só a parte delas;
  - editar o perfil fecha o stream de quem está nele e não o de outra pessoa; a sessão continua válida, e o stream novo já segue o perfil novo;
  - o aviso de gasto chega a quem tem `usage.manage` e não a quem tem só `audit.view`;
  - no modo local, o dono recebe todos como hoje.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS, com `index-route-ratchet`, `file-size-ratchet` e `server/bot-wire-privacy.e2e.test.ts`.
- [x] Commit `feat(servidor): eventos seguem a permissão e o stream reabre quando o perfil muda (2026-12-12-08)`.

### Tarefa 11: permissões na interface

**Arquivos:**
- novo `src/lib/use-permission.ts`, com teste;
- `src/identity/use-identity.ts`; `src/state/store.tsx` (páginas `profiles` e `audit` em `SettingsPageId`, e o evento `identity`); `src/components/AdminOnly.tsx`;
- `src/components/settings/`: `settings-context.ts`, `settings-index.ts`, `SettingsPageBody.tsx`, `settings-places.ts` e seus testes;
- os componentes da tabela.

**Produz:**
- `useCan(permission: Permission): boolean | null`: no modo servidor, por `effectivePermissions(me.permissions)`; no modo local, `useOwnerOrAdmin()`;
- `SettingsContext.can(permission: Permission): boolean`;
- `<AdminOnly permission="…">`: no modo servidor, esconde; no local, fica como hoje;
- o evento `identity` chama `reloadIdentity()`, uma vez por rajada.

| Permissão | Páginas e controles |
| --- | --- |
| `people.manage`, `profiles.manage`, `security.manage`, `audit.view` | Pessoas, Perfis, Segurança e Auditoria |
| `providers.manage` | página IA, `EnginesSettings`, `ModelPicker`, `VoiceSection`, `MemoryModelSetting`, `CliLoginCard`, `SignInAccessCard` |
| `connectors.manage` | `VaultSettings`, `browser-logins`, `OfficeNetworkSection`, `AppGrantPrompt` |
| `usage.manage` | página Consumo, `use-usage-snapshot` |
| `server.manage` | Importar e exportar, Armazenamento, Dados, Recursos, `StorageNotice`, `PlaceLookCard`, `PrivacyRows`, `ServerPairingCard`, `PairCodePanel` |
| `bots.manage` | `BotSettingsDialog` e suas seções, `SidebarBotMenu`, `TeamMapPage`, `InterDepartmentDialog`, `TeammateSkillsSettings` |
| `bots.trust` | página Computadores, `PermissionsSection` (Total, Personalizada, computador e pasta), `BrowserSettingsRows`, `ShareComputer` |
| `bots.create`, `content.share` | `NewBotDialog`, `new-bot.ts`, `bot-duplicate.ts`, `TemplateCard`; `VisibilitySection`, `AccessSection` |

Os outros arquivos que hoje perguntam por admin ficam como estão e só aparecem para quem tem o escopo inteiro.

- [x] Testes vermelhos:
  - cada página por permissão, no Simple e no Advanced, e o modo local com as mesmas páginas de antes;
  - um link direto para página sem permissão mostra "Você não tem acesso a esta página." e a volta para Visão geral;
  - `AdminOnly` some no modo servidor e mantém a frase no local;
  - um evento `identity` acrescenta e retira páginas sem recarregar o app.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(interface): páginas e controles seguem a permissão (2026-12-12-08)`.

### Tarefa 12: Perfis e Pessoas

**Arquivos:** novos `src/identity/ProfilesPage.tsx`, `ProfileEditor.tsx`, `profile-draft.ts` e os testes; `src/identity/IdentityPeople.tsx`, `src/components/settings/pages/DataPages.tsx` e os catálogos.

**Produz:**
- `profileName(profile: Pick<ProfileInfo, "kind" | "name">): string`, com o nome traduzido quando o de fábrica está vazio;
- `useProfileDraft(profile: ProfileInfo | null)`, com `{ draft, changed, togglePermission, setName, setRequiresCode, discard }`, que guarda o rascunho enquanto a janela de Configurações está aberta.

Antes de editar a interface, carregar o Impeccable e reler o `DESIGN.md`. A referência são os [mockups](../specs/mockups/2026-12-13-autorizacao/README.md) aprovados.

- [x] Testes vermelhos:
  - lista de perfis: "Todas as permissões" ou a quantidade, pessoas e código; Owner sem ação;
  - editor: marcar a primeira permissão administrativa liga e trava "Pedir código ao entrar", com o motivo; desmarcar a última destrava;
  - o rodapé aparece só com mudança e diz quantas pessoas têm o perfil; Cancelar volta ao salvo;
  - a permissão que falta a quem edita fica desabilitada com o motivo em texto visível; se o perfil já a tem, tudo fica só para leitura;
  - Duplicar abre o editor preenchido, sem salvar; Excluir em uso fica desabilitado com a quantidade;
  - conflito mantém o rascunho e mostra "Outra pessoa mudou este perfil. Recarregue para ver."; `reauth_required` pede a senha e repete;
  - perder `profiles.manage` com uma edição aberta troca a página pelo aviso, e nenhum pedido se repete;
  - Pessoas: o seletor traz só perfis atribuíveis; "Salvar perfil" mostra o efeito antes; pessoa não alterável abre só para leitura, com o motivo; a busca aparece a partir de 10 pessoas.

  Esperado: FAIL.
- [x] Implementar com `DataList`, `SettingsGroup`, `SettingRow`, `Switch`, `Select` e `TextField`. Esperado: PASS, mais `pnpm i18n:check`.
- [x] Commit `feat(interface): páginas Perfis e Pessoas (2026-12-12-08)`.

### Tarefa 13: Auditoria, Segurança e Minha conta

> **Nota de 2026-12-13:** a exportação em CSV dos eventos de acesso e contas, descrita nesta tarefa, saiu depois de pronta por decisão do usuário ([decisions.md](../../../changes/decisions.md)). O texto abaixo fica como registro do que foi feito.

**Arquivos:** novo `src/identity/audit-text.ts`, com teste; `src/identity/IdentityAudit.tsx`, `IdentityAccount.tsx`; `src/components/settings/pages/SecurityPage.tsx` e `DataPages.tsx`; catálogos.

**Produz:** `auditSentence(event: AuditEvent): string`, com uma chave `audit.event.<evento>` para cada evento de `AUDIT_EVENTS`.

- [x] Testes vermelhos:
  - todo evento de `AUDIT_EVENTS` tem frase nos dois idiomas, e um evento desconhecido mostra o código;
  - os filtros de Pessoa, Tipo e Período mudam o pedido e reiniciam a lista; "Exportar CSV" envia os mesmos filtros;
  - Atividade do servidor fica na página Auditoria e sai de Dados no modo servidor; no modo local, continua em Dados;
  - Segurança não tem mais o interruptor de código para membros;
  - Minha conta mostra o perfil; criar token lista só as permissões de uso da pessoa, todas desmarcadas.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS, mais `pnpm i18n:check`.
- [x] Commit `feat(interface): página Auditoria e permissões no token (2026-12-12-08)`.

### Tarefa 14: galeria e conferência visual

**Arquivos:** `src/identity-preview.tsx`, `DESIGN.md` §17.

- [x] Acrescentar à galeria as telas novas, com os componentes reais e dados falsos: cada estado da spec (carregando, vazio, erro, salvando, salvo, conflito, só leitura, bloqueado e sem acesso), nome de 40 caracteres, e-mail de 60 e 50 perfis.
- [x] Conferir contra os mockups, em Marinho e Marfim, larga e estreita, por teclado. Corrigir num lote e conferir mais uma vez.
- [x] `DESIGN.md` §17: páginas Perfis e Auditoria, editor dentro da página, controle bloqueado com o motivo visível e a regra de esconder o que a pessoa não pode usar.
- [x] Capturas para o PR em `.superpowers/sdd/2026-12-12-08-autorizacao/capturas/`.
- [x] Commit `feat(interface): galeria de perfis, pessoas e auditoria (2026-12-12-08)`.

### Tarefa 15: percurso completo e documentos

**Arquivos:** `server/identity/authorization.e2e.test.ts`; `docs/contexts/identidade-e-acesso/context.md` e `asvs-l2.md`; `docs/contexts/servidor-e-conversas/context.md`; `docs/verification/identity.md`; `server/routes/README.md`; `docs/changes/README.md`.

- [x] e2e: o owner cria o perfil "Financeiro" com `audit.view` e `usage.manage`, convida, a pessoa entra com código, abre Consumo, é recusada em provedores, o owner acrescenta `providers.manage`, e a mesma sessão passa na chamada seguinte. Esperado: PASS.
- [x] Charters: a autorização do modo servidor, o `identity.db` versão 2, o destino dos módulos da spec e a fronteira com Servidor e conversas.
- [x] `asvs-l2.md`: o resto da V4, com teste ou evidência por item. O que depende das entregas 2026-12-13-04 e -05 fica `parcial`, com o id.
- [x] `identity.md`: roteiro de perfis. `server/routes/README.md`: rota nova exige uma linha na tabela.
- [x] `pnpm vitest run scripts/testing`. Esperado: PASS.
- [x] Commit `docs(identidade): charters, ASVS e roteiro de verificação da autorização (2026-12-12-08)`.

## Efeitos e segurança

- **Dados:** só `identity.db`, que passa à versão 2 na primeira partida do modo servidor. A migração é aditiva e atômica. A versão anterior não abre o arquivo novo, exceção registrada em [decisions.md](../../../changes/decisions.md).
- **Sem efeito externo** até o PR: nenhum serviço, segredo, e-mail real, dependência nova, plugin ou subagente.
- **Exclusões:** só o arquivo `server/identity/public-routes.ts`, com o conteúdo levado para a tabela.
- **Riscos temporários da spec** até a 2026-12-13-04 (quem tem todas as permissões administrativas vê as conversas) e a 2026-12-13-05 (`bots.trust` e o shell dos bots). Nenhuma instalação vai à internet antes das três entregas e da 09.
- **Desvio:** mudança de contrato, de fronteira ou de comportamento do modo local interrompe a execução e volta à spec ou à ADR.
- **Git:** commits locais na branch `dev/2026-12-12-08-autorizacao`, no worktree próprio. Push e PR só com autorização do usuário, conforme [`pull-requests.md`](../../../changes/pull-requests.md).

## Verificação e entrega

- [ ] **Gate inteiro** na cópia Linux do WSL, sobre o último commit: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:contrast`, `pnpm check:layers`, `pnpm test` (com Electron e servidor empacotado) e `pnpm build`. Cada falha é classificada como vinda da 08 (corrigida com teste), anterior (comprovada na base) ou instável (comprovada sozinha).
- [ ] **Critérios de aceite** 1 a 6 da spec, cada um com o teste ou a evidência no relatório.
- [ ] **Fixture isolada no modo servidor**, pelo roteiro de `docs/verification/identity.md`, com três pessoas de perfis diferentes.
- [ ] **Migração real:** um `identity.db` criado pela build da 07 abre na nova, e a build da 07 recusa o arquivo depois.
- [ ] **Modo local:** a suíte passa, e o desktop abre e pareia como hoje.
- [ ] **Revisão do diff inteiro**, com atenção às linhas `base` e `service` da tabela.
- [ ] **Registro:** `ledger.md` e `report.md` em `.superpowers/sdd/2026-12-12-08-autorizacao/` e a 08 `entregue`, na branch, antes de marcar o PR pronto.
- [ ] **PR:** com a autorização do usuário, pelo fluxo de `pull-requests.md`.
- A saída é o teste do usuário no ambiente funcional, com o modo servidor na fixture isolada.
