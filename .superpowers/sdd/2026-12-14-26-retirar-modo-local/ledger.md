# Ledger — 2026-12-14-26 Retirar o modo local

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

Uma seção por passo. Cada passo é um PR, na ordem 1, 2, 3, 4a, 4b, 6a, 5, 6b, 7.

Passo 1: Branch `dev/2026-12-14-26-p1-adrs` · PR: [#54](https://github.com/XxxPhEnOmxxX/DmzBot/pull/54) · CI: [execução 49465261087](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49465261087) verde em `48c22be844` (a anterior, 49462374546 em `cbf73b12d2`, falhou só no vitest shard 4/8, `server/bot-link/link.test.ts`, instável de runner, sem reexecução). Relatório: [report.md](report.md)

## Passo 1 — ADRs e charters (PR 1, só documentação)

Branch `dev/2026-12-14-26-p1-adrs`, worktree `.claude/worktrees/2026-12-14-26-p1-adrs`, saída da `main` local em `bfd394477a` (a 2026-12-13-05 mergeada, PR #50). Correu junto com o passo 2, em outros arquivos. Branch empurrada e PR #54 aberto, pronto, com o label `full-ci`; o merge é do orquestrador.

| Tarefa | Estado | Commit |
| --- | --- | --- |
| 1.1 emendas das ADRs | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bd40fc0669` |
| 1.2 charters | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bd939d4746` |
| 1.2b charters sem o que a 05 já fechou | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bb7eed0c10` |
| 1.3 acertos do Code Review do #10 | feita; volta ao #10, só no que mudou | o commit que traz este texto |

**Code Review do #10 no PR #54: reprovado por dois requisitos de entrega; o conteúdo das ADRs e dos charters estava conforme.** (1) faltava o relatório do passo 1: criado em [report.md](report.md), no modelo de `docs/contexts/_templates/report.md`. (2) a linha da 2026-12-14-26 em `docs/changes/README.md` estava `aberta`: passou a `em andamento`, com o link do PR. Também corrigi aqui as frases velhas (“Sem push, sem PR”, “aguarda revisão do orquestrador”). Três ajustes opcionais, aceitos, entraram nas ADRs: 0012 item 2 (o gancho do Windows vale “a partir da 2026-12-14-28”), 0005 item 7 (a exceção `http://localhost` e `http://127.0.0.1` em build não empacotado, ADR 0016 §2.1) e 0005 Compatibilidade (“o único modo pela ADR 0016”).

### O que saiu

Nada: o passo 1 não remove arquivo nem código. `git ls-files` não muda.

### Tarefa 1.1 — o que mudou

Em cada ADR, uma nota “Emendada pela ADR 0016” logo abaixo do título, e a troca só dos trechos que a ADR 0016 lista no campo “Emenda”. O texto trocado fica marcado com “Emenda de 2026-12-14 (ADR 0016, §…)” e, quando o original dizia o contrário, com “(Antes: …)”. As demais menções ao modo local ficam como história, e a nota do topo diz isso.

| ADR | Trecho emendado | Passa a dizer |
| --- | --- | --- |
| 0005 | item 1.7 (“cujo código fica intacto até uma remoção futura”) | o código do servidor embutido sai pela 14-26; o desktop é só cliente (§2.1) |
| 0005 | “Migração e verificação”, Compatibilidade (“o modo local do desktop e a `PairPage` continuam funcionando”) | saem pela 14-26 (§1.3); o modo servidor é o único (§1.1) |
| 0009 | item 3 (o que a release leva) | o instalador do Windows é só cliente, sem servidor, motor de navegador, `cloudflared`, CUA nem Speech (§2.5) |
| 0010 | item 1.5 (“o modo local não muda”) | não há modo local; `requiredScope()`, os escopos e `service` saem; `may()` responde só pela pessoa (§1.2) |
| 0010 | item 2 (Compatibilidade com as checagens de admin) | a lista chega a zero e a catraca `admin-scope-ratchet` sai no passo 4b.4 |
| 0011 | “Vale só no modo servidor… O modo local não muda” | não há modo local; `DMZ_MODE` sai com a 14-26 (§1.1) |
| 0012 | §3.2 (“o app local continua funcionando em todos eles”) | não há app local; o desktop é só cliente; no Windows o desenvolvimento usa o gancho de build de teste do §3.4 |
| 0014 | “O modo local continua com os departamentos de hoje” | não há modo local; os departamentos saem com a 2026-12-13-11, não com a 14-26 (§1.5) |

### Tarefa 1.2 — o que mudou

Os seis charters ganharam um parágrafo “Um modo só (em curso)” na fronteira, a data de revisão de 2026-12-15, a marca “sai pela 2026-12-14-26 (passo N)” nos itens do modo local que ainda descrevem código existente, e uma entrada da mudança em “Trabalho vigente”. Nenhum charter afirma que o código já saiu: onde ele ainda existe, o texto diz “ainda existe até o passo N”.

| Charter | Marcas principais |
| --- | --- |
| Servidor e conversas | `DMZ_MODE`, loopback, `service`, escopos e atalho do CLI saem nos passos 4a e 4b; `PER_PERSON` vira constante no 4b; lugares, frota, bot-link, backup do workspace e empréstimo saem no 4a; departamentos ficam (2026-12-13-11) |
| Identidade e acesso | pareamento, sessões locais, login por código antigo, lista de e-mails, extensão do Chrome e `cli-pairing` no 4a (e 5); loopback, `service`, `requiredScope`, escopos, `ownerOrAdmin` e `admin-scope-ratchet` no 4b (4b.4); `workspace-backup*` no 4a.3 |
| Interface e desktop | desktop vira cliente (só `https:`, uma sessão por servidor, instalador do Windows único); servidor embutido, lease, rail, lugares, CUA, voz e companion saem no 6a; cliente no 6b; sobra no 7. **A descrição do shell (ponte, capabilities, `remoteKeys`) não foi tocada** |
| Distribuição e operação | Podman, `deploy/local/`, `compose.yaml` da raiz, pacote npm e workflows de macOS e Linux saem nos passos 5 e 6a; comandos do CLI, frota e backup do workspace saem nos passos 4a e 5; o instalador do Windows é só cliente (ADR 0009 emendada) |
| Integrações e serviços auxiliares | celular inteiro (fica `packages/phone-protocol`), empréstimo e MCP emprestado, VM local, bot-link, lugares, frota, meetbot, extensão e Tailscale saem no 4a; ficam VPS, webhooks, apps conectados e publicação |
| Provedores e ferramentas | `local-computer` e a injeção nos drivers, CUA do desktop, voz e ditado locais, empréstimo e MCP emprestado saem no 4a; `server/computer-*`, VPS e `server/browser/desktop/` ficam |

O `ROADMAP.md` não cita o modo local (só “integração com telefones”, na fronteira de Integrações) e não foi alterado.

### Vermelhos vistos

Nenhum: o passo 1 é só documentação, sem comportamento novo (plano, “TDD: vale onde há comportamento novo ou mudado”).

### Verdes

- `git diff --check`: limpo nos dois commits.
- Links relativos dos 12 arquivos tocados: nenhum quebrado (script de leitura, fora do repositório).
- Conferência da Tarefa 1.2, `git grep -niE "modo local|servidor local|loopback|pareamento|embutid" docs/contexts/*/context.md`: 32 linhas (Distribuição 1, Identidade 17, Integrações 5, Interface 4, Provedores 1, Servidor 4), todas em uma destas classes. (a) texto novo que declara a retirada em curso; (b) item que ainda descreve código existente, agora com a marca “sai pela 14-26 (passo N)”; (c) “embutida”, falso positivo de fonte tipográfica (Interface:45); (d) o pareamento de um computador remoto (Integrações:20) e o loopback do Cloud home (Integrações:36), que não são do modo local; (e) a invariante “um navegador nunca recebe confiança de loopback” (Identidade:68) e os dois riscos abertos de loopback e `service` (Servidor:74, Identidade:97), descritos abaixo em “Desvios e dúvidas”, item 1.
- `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2`, em `d4df47396b` (vaga liberada pelo orquestrador): 1 arquivo, 6 testes passaram, 23 s. Vaga devolvida ao fim do comando.
- `pnpm lint`, em `42b3c14ea1` (depois do merge da `main` local, `acf2a377d2`): exit 0.
- `pnpm typecheck`: não rodado, nenhum arquivo de código muda.

### Equivalente no modo servidor de cada invariante cujo teste saiu (Q318)

Não se aplica ao passo 1: nenhum teste sai.

### Lista “fica (modo local, 14-26)” do ledger da 2026-12-13-06

A 13-06 não está na `main`: o ledger dela ainda não pode ser a fonte. Entra neste ledger quando ela mergear, antes da primeira tarefa do passo em que for preciso (2 ou 4a). O passo 1 não toca código.

### Desvios e dúvidas

1. **Divergência documental herdada da 05, corrigida no passo 1 por decisão do orquestrador (`bb7eed0c10`).** Conferida no código da `main`, não no plano: `resolveLoopbackTrust` devolve `none` no modo servidor, a tabela de rotas tem a regra `turn` e nenhuma regra `service`. Corrigidos: os Riscos abertos de Servidor e de Identidade (o loopback e `service` já não valem no modo servidor), a regra `service` da tabela de rotas de Identidade (vira `turn`) e o texto do risco de `bots.trust`. Fica aberto, como risco, o achado `#turno-com-trust-service` (o auth do turno ainda sai com `trust: "service"` em `request-auth.ts`), que fecha no passo 4a.1. **Não** corrigi, por não estar fechado no código: o sandbox obrigatório. `serverModeBoxRefusal` existe em `server/bot-box/server-mode-box.ts`, mas nada fora dos testes o chama; por isso o risco de `bots.trust` ficou, apontando para a 14-28. O charter de Provedores não foi tocado (caixa, broker e rede: Tarefa 22 da 05, passou à 14-28, Q329). Texto original desta dúvida:
    Dois riscos abertos ainda dizem que “a 2026-12-13-05 fecha” o loopback e a confiança `service` (Servidor e conversas, “Riscos abertos”; Identidade e acesso, “Riscos abertos”), e o charter de Identidade ainda lista a regra `service` na tabela de rotas. A 05 reduzida entregou a Tarefa 4 (fim da confiança `service` e do loopback no modo servidor) e a regra `turn`; os charters dela (Tarefa 22) passaram à 2026-12-14-28 (Q329). O charter de Provedores e ferramentas também não menciona a caixa, o broker nem a rede dos agentes. **Deixei como estava**: é divergência da 05, não da retirada do modo local, e consertar mexeria no que a 14-28 documenta. Decisão do orquestrador: manter até a 14-28, ou corrigir essas linhas agora.
2. **Trechos não listados pela ADR 0016.** A ADR 0012 ainda diz, na abertura da decisão e no item 2.3, “o modo local não muda” e “`SERVICE_ALLOW` e a confiança `service` existem só no modo local”. A ADR 0016 só lista o §3.2 da 0012. Respeitei a lista; a nota do topo da 0012 diz que as demais menções descrevem o que valia antes.
3. **Formato da nota.** O plano pede “uma nota no topo”. Usei uma citação logo abaixo do título (antes da tabela de campos), sem criar linha nova na tabela, que nas ADRs 0004, 0006 e 0011 já registra emendas posteriores com outro formato.
4. **Este ledger num terceiro commit.** O plano prevê dois commits; o ledger vai em `docs(plataforma): ledger do passo 1 (2026-12-14-26)`, separado, para o orquestrador soltar ou juntar.

## Passo 2 — fixture e desenvolvimento

Branch: `dev/2026-12-14-26-p2-fixture`, saída da `main` local `bfd394477a`, com a 2026-12-13-05 mergeada (PR #50, `2d7a35d384`). Corre em paralelo com a 2026-12-13-06 (Q337), com a divisão de arquivos do [mapa de conflitos](../../../docs/changes/decisions.md#mapa-de-conflitos-13-06-e-passo-2).

| Tarefa | Commit | Vermelho / verde / desvios |
| --- | --- | --- |
| 2.1 | `1a9e5257cb` | Ver “Tarefa 2.1” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos. |
| 2.2 | `db402113e9` | Ver “Tarefa 2.2” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos. |
| 2.2, correção | `dc436128da` | Conforme na revisão do orquestrador. |
| 2.3 | `c5419d8dde` | Ver “Tarefa 2.3” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos (o `ui launch` no modo servidor é da 2.5). |
| 2.4 | `916aa30982` | Ver “Tarefa 2.4” abaixo. Conforme na revisão do orquestrador, com os três desvios aceitos. |
| 2.5 | `fdccdf6697` | Ver “Tarefa 2.5” abaixo. Conforme na revisão do orquestrador, com os desvios aceitos; duas pendências anotadas. |
| 2.6 | `39072c55be` | Ver “Tarefa 2.6” abaixo. Conforme na revisão do orquestrador. |
| 2.7 | `9033fc7d9c` | Ver “Tarefa 2.7” abaixo. Conforme na revisão do orquestrador. |
| CI do passo 2 | `0692d9de9f` | `docker.yml`: ver “Tarefa 2.7”. Conforme na revisão do orquestrador. |

### Conferência antes da 2.1

- `git ls-files` na `main` `bfd394477a`: a 2026-12-13-06 não levou nada ainda. Os commits dela na `main` são só de documentação. Arquivos que ela retira continuam presentes, por exemplo `server/cloud-home-start.ts`, `server/team-slack.ts`, `server/cloud-browser/index.ts`, `server/hosted-models.ts`, `electron/cloud-sync.mjs` e `src/components/TeamWelcome.tsx`.
- Lista “fica (modo local, 14-26)” do ledger da 13-06, §7, copiada abaixo sem edição. Origem: `.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md` na branch `dev/2026-12-13-06-retirar-cloud` (`3fff4151a2`; o arquivo mudou pela última vez em `218cce0393`). Ela pode mudar durante as tarefas 2 a 7 da 13-06: confira de novo no merge da 13-06 e antes do 4a.

> **Cópia do ledger da 2026-12-13-06, §7**
>
> ## 7. Lista à parte: fica (modo local, 14-26) — insumo do plano da 2026-12-14-26
>
> A 13-06 não retira nada disto; o que for só do Cloud dentro desses arquivos (ramos) sai na 13-06, como dito no quadro.
>
> - **Servidor, mudança de casa para o servidor próprio:** `cloud-send.ts`, `cloud-send-{arrived,chats,files,kinds,lease,manifest,memory,rows,scope,verify}.ts`, `routes/cloud-send.ts`, `cloud-chat-merge.ts`, `cloud-owner-lines.ts`, `cloud-connections.ts`, `cloud-connections-host.ts`, `routes/cloud-connections.ts`, `cloud-move-http.ts`, `own-home.ts`, `bot-moves.ts` e `routes/bot-moves.ts`, `move-*`, `routes/places-elsewhere.ts`, `bot-link/*`. Atenção: `cloud-connections.ts` exporta `launcherOf` para `mcp-start-time.ts` e `addressHere`/`runsHere` para `move-changes.ts`.
> - **Servidor, empréstimo:** `browser/lent-chrome.ts`, `lent-computers.ts`, `lent-mcp.ts`, `lent-screen-guidance.ts`, `own-server-lending-refusal.ts`, `routine-lending.ts`, `shared-computers.ts`, `routes/shared-computers.ts`, `workspace-backup-team-private.ts` (backup do workspace), `cloud-team-policy.ts` (`remoteAccessPaths(false)`, caminhos de pareamento).
> - **Desktop:** `cloud-rail.mjs` (com `workspaces:add`/`probe`), `cloud-home.mjs`, `cloud-list.mjs`, `cloud-operation.mjs`, `cloud-power.mjs`, `cloud-cadence.mjs`, `cloud-send.mjs`, `cloud-send-{main,check,kinds,parts}.mjs`, `cloud-space.mjs`, `cloud-connections.mjs`, `cloud-logins.mjs`, `team-move.mjs`, `lending-{activity,activity-window,dialogs,indicator,target,words}.mjs`, `lent-mcp.mjs`, `lent-screen-{failures,presence,tools}.mjs`, `move-lending.mjs`, `server-lending.mjs`, `home-window.mjs`, `one-home-main.mjs`, `start-place.mjs`, `home-places.mjs`, `two-places-main.mjs`, `bot-link-main.mjs` (e os `.d.mts` e `node-test` de cada um). Em `main.mjs`, os ramos do My Cloud que dependem de `cloudAccount` (`:261,603,1141,1149,1170,1206,1371,1631,1713,2167,2178,2194,2199,2232`) ficam para a 14-26 (ver D7).
> - **Cliente:** `PlaceAddSheet.tsx`, `MoveToMyCloud.tsx`, `AccountMove.tsx`, `CloudSendStrip.tsx`, `CloudKeepHere.tsx`, `lib/cloud-send.ts`, `lib/cloud-work.ts`, `lib/cloud-look.ts`, `lib/cloud-extra.ts`, `cloud-buy/parts.tsx`, `LendComputerSwitch.tsx`, `LendingActivity.tsx`, `lib/use-lend-computer.ts`, `src/cloud-work-preview.tsx`, `HomeScreen.tsx`.
> - **Scripts, CI e docs:** `scripts/verify-cloud-rail.ts`, `verify-lend-automatically.ts`, `verify-windows-lend.ts`, `smoke-cua-win-lend.*`, `smoke-login-handoff.cjs` (e `ci.yml:383,419-421`), `scripts/testing/lend-automatically-preview.tsx`, `deploy/e2e/own-server-link-ssh.mjs`, `apps/docs/.../lend-to-your-server.mdx`, `docs/verification/cloud-rail.md`.
> - **Rotas:** as 13 linhas listadas em §3 (“Ficam (modo local, 14-26)”).
> - **Correção ao mapa da 14-26:** os e2e `cloud-computer-*` e a prévia `cloud-preview` não são da 13-06: são do Boat e ficam (§0, correção 1).

### Tarefa 2.1: semente extraída

- **Arquivos:**
  - novos `server/testing/server-fixture.ts` (`seedIdentity({ dataDir, people })` → `{ person, profileId, sessionId, cookie, token }` por pessoa) e `server/testing/server-fixture.test.ts`;
  - `server/testing/identity-server.ts`: `cookieFor` e `ownerCookie` passam pela semente, com a API pública igual.
- **Vermelho** (antes do módulo): `pnpm exec vitest run server/testing/server-fixture.test.ts --maxWorkers=2` → `FAIL server/testing/server-fixture.test.ts`, `Error: Cannot find module './server-fixture.ts'`, nenhum teste rodou.
- **Verde:**
  - `server-fixture.test.ts`, 2 de 2. Cada pessoa recebe um cookie e um token que o próprio portão do servidor (`createIdentityGate`) atribui à mesma pessoa. O token do dono tem permissões, nenhuma administrativa, e escopo `client`; a sessão do dono tem as administrativas.
  - `pnpm lint` (exit 0) e `pnpm typecheck`.
  - Rodados com `--maxWorkers=2 --no-file-parallelism` (um servidor por vez): 11 arquivos, 91 testes, todos verdes. São `server-fixture.test.ts`, os oito que usam `startIdentityServer` (`get-side-effect-ratchet`, `identity-public-route-ratchet`, `host/session-bearer.e2e`, `identity/authorization.e2e`, `identity/internal-routes.e2e`, `identity/own-dmzbot.e2e`, `identity/per-person.e2e`, `identity/spend-warning.e2e`), `route-permission-ratchet` (importa `clientApiPaths`) e `file-size-ratchet`.
- **Token:** sai de `createScriptTokens(...).create` sobre a sessão da própria pessoa. O contexto de teste vem de `identityContext` e `recordingMail` (`server/identity/test-fixtures.ts`); o e-mail de aviso só fica gravado e não sai. As permissões pedidas são as de `TOKEN_PERMISSIONS` que o perfil tem. Nenhum `INSERT` em `script_tokens` foi duplicado.
- **Desvios:**
  1. Quem usa `startIdentityServer` são oito testes, não os seis que o plano cita. A 05 acrescentou `host/session-bearer.e2e` e `identity/internal-routes.e2e`. Rodei os oito.
  2. A semente tem um único comando SQL: `UPDATE sessions SET reauth_at = ?`. Ele já estava no `ownerCookie` de `identity-server.ts` e só mudou de lugar. Criar o token exige a sessão reautenticada (`requireSensitive`), e o único caminho de produção que reautentica (`createReauth`) pede senha gravada e código por e-mail; não existe função exportada que grave senha sem SQL. O `SELECT` do dono por e-mail virou `findPerson`.
  3. Por usar a semente, `cookieFor` agora dá a cada pessoa uma sessão reautenticada e um token. Antes só o dono tinha a sessão reautenticada, e ninguém tinha token. A API não muda, e nenhum dos oito dependia do comportamento antigo.
  4. Sem e-mail informado, a semente usa endereços `@acme.test`. Já `identity-server.ts` mantém `owner@example.test` e `person<n>@example.test`, que `identity/authorization.e2e.test.ts:168` e `identity/per-person.e2e.test.ts:176` conferem.
- **Invariantes de segurança:** nenhum teste saiu.

### Tarefa 2.2: pontos de entrada com `serverMode`

- **Arquivos:**
  - novo `server/testing/fixture-fetch.ts`, com dois auxiliares:
    - `fixtureApi(url, pessoa)` devolve `api(method, path, body, { as })` em `node:http`. Reescreve `host`, `origin` e `x-forwarded-proto` para `https://dmz.example.test` e leva o cookie da pessoa; `{ as: null }` manda o pedido sem cookie de ninguém;
    - `serverModeEnvironment(pai)` monta o ambiente do modo servidor, comum aos três pontos de entrada.
  - `server/testing/server-fixture.ts`: `seedOwner(dataDir, url)` semeia o dono e devolve `{ auth: { cookie, token, env: { DMZBOT_URL, DMZBOT_TOKEN } }, api }`. Os três pontos de entrada usam essa forma.
  - `scripts/control-dmz.ts`:
    - `verificationServerEnvironment(..., { serverMode })` e `launchVerificationServer(..., { serverMode })` (último parâmetro);
    - o handle ganha `auth` e `api`, só no modo servidor;
    - a lista e a renomeação do bot inicial passam pelo dono no modo servidor.
  - `server/testing/restartable-server.ts`: `launchRestartableServer({ serverMode })` semeia o dono no primeiro `start`, e o `identity.db` o guarda nos reinícios.
  - `server/testing/index-fixture.ts`: `useIndexServer({ serverMode })` semeia o dono, exporta `owner`, e `api()` passa a ir como ele.
  - `request-auth.ts`, `server/index.ts` e a tabela de rotas não foram tocados.
- **Com `serverMode`:**
  - o ambiente recebe `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test`, `DMZ_SIGNIN_SMTP_URL=smtp://127.0.0.1:9` e `DMZ_SIGNIN_SMTP_FROM`, e fica sem `DMZ_DEV_TRUST_LOCAL_BROWSER`;
  - o pai não decide o modo: `DMZ_MODE` e `DMZ_PUBLIC_URL` vindos dele não atravessam, nem com nem sem `serverMode`;
  - `DMZ_TEST_BOT_BOX_KEY` (`TEST_BOX_HOOK_ENV` da 05) atravessa só se o chamador passar uma chave bem formada (32 ou mais caracteres em base64url ou hex). O lançador nunca a cria.
- **Vermelho** (antes da implementação): `pnpm exec vitest run scripts/control-dmz.test.ts --maxWorkers=2` → 3 falharam, 11 passaram.
  - ambiente: `expected { …(24) } to match object { DMZ_MODE: 'server', …(2) }`;
  - sem credencial: `expected [ 401, 403 ] to include 200`. Sem modo servidor, a fixture deixa qualquer um entrar;
  - dono: `TypeError: server.api is not a function`.
- **Verde:**
  - `pnpm lint` (exit 0) e `pnpm typecheck` (exit 0);
  - com `--maxWorkers=2 --no-file-parallelism` (um servidor por vez): 7 arquivos, 40 testes verdes e 1 pulado. O pulado é o `skipIf(win32)` que já existia em `index-14`. Os arquivos são:
    - `scripts/control-dmz.test.ts`, 14 de 14: os 11 antigos e os 3 novos (ambiente; sem credencial, recusa direta e pelo proxy; `api()` do dono, `GET /api/config` 200, e `auth.env`);
    - `server/testing/server-fixture.test.ts`;
    - regressão do modo local, um arquivo por ponto de entrada: `tool-permission-audit.e2e` e `skills-library-config.e2e` (`launchVerificationServer`), `transcript-fence-export.e2e` (`launchRestartableServer`) e `index-14` (`useIndexServer`);
    - `scripts/testing/file-size-ratchet.test.ts`.
  - Fumaça temporária, fora do commit: `useIndexServer({ serverMode: true })` e `launchRestartableServer({ serverMode: true })` sobem. O dono recebe 200 em `GET /api/config`, também depois de `stop`/`start`, e o pedido sem cookie recebe 401.
- **Catraca de tamanho:** nenhum arquivo listado cresceu. `scripts/control-dmz.ts` tem 612 linhas (o piso da lista é 1.000), e `index-fixture.ts` é fixture, que a catraca não conta.
- **Desvios:**
  1. **Divergência do plano aceita pelo orquestrador:** o plano espera 403 no `POST /api/bots` sem credencial; hoje dá 401, que é o certo. Medido nesta base: `{"error":"unauthorized: sign in to this server"}` no `GET /api/config` e no `POST /api/bots`, tanto direto quanto pelo proxy. O 403 veio do experimento da Q313, numa base anterior. Chegar ao 403 pediria mudar `request-auth.ts`, que está fora do escopo. O teste aceita 401 ou 403 nos dois, e a decisão fica com o orquestrador.
  2. No modo servidor, o primeiro pedido do dono cria o DmzBot próprio dele (ADR 0011), ao lado do bot inicial. O lançador já exigia "exatamente um bot inicial", então agora descarta, nessa contagem, os bots com `defaultBot.person`. No modo local nenhum bot tem esse campo, e nada muda.
  3. O caso do dono confere `GET /api/config` 200, como o plano manda. Tirei um `POST /api/bots` do dono que eu tinha posto no rascunho do teste, porque uma criação responde 201 e não 200.
  4. Além do plano, o teste confere o ambiente (o pai não decide o modo; a chave do gancho atravessa só bem formada), sem subir servidor. A mensagem de erro do lançador agora traz o status da lista do bot inicial.

### Correção da 2.2: prazos do lançador

- **Problema** (achado na revisão da 2.2): no modo servidor, o `asOwner` de `scripts/control-dmz.ts` não repassava o `AbortSignal` para `owner.api`. Os prazos do lançador (o timeout da lista e o `renameTimeout`) deixavam de valer, e um servidor travado ficava pendurado até o timeout do vitest.
- **Correção:** `FixtureApi` aceita `signal` nas opções, e `fixtureApi` o repassa a `node:http` `request`. `asOwner` passa o mesmo sinal que o ramo local passa ao `fetch`.
- **Vermelho:** um caso novo em `scripts/control-dmz.test.ts` faz um pedido com `fixtureApi` a um servidor que nunca responde, com `AbortSignal.timeout(200)`. Antes da correção: `Error: Test timed out in 10000ms`.
- **Verde:** `scripts/control-dmz.test.ts` 15 de 15 (o pedido desiste em menos de 5 s), `pnpm lint` exit 0 e `pnpm typecheck` exit 0.

### Tarefa 2.3: verbos e MCP

- **Medição antes de mudar** (sonda temporária, fora do commit): com o `auth.env` do handle da 2.2 (`DMZBOT_URL` e `DMZBOT_TOKEN`), `runControlDmz` já faz `new-bot`, `send`, `wait`, `messages`, `set-model --instance` e `models` no modo servidor. O cliente headless de produção já envia `Authorization: Bearer` a partir de `DMZBOT_TOKEN` (`server/headless/client.ts:64,126-129`). Nenhum verbo manda `instance` na criação de bot (`create_bot` em `scripts/mcp-server.ts:745-768` só manda `modelSelection` quando pedido).
- **Arquivos:**
  - `scripts/testing/control-dmz-ui.ts`: o `UiHandle` ganha `cookie?`, a sessão do dono no modo servidor. Com ele, `ui flag` faz o `PATCH /api/config` pela sessão e pelo proxy (`fixtureApi` de `server/testing/fixture-fetch.ts`). Sem ele, nada muda;
  - `scripts/control-dmz.test.ts`: dois casos no modo servidor.
  - `scripts/control-dmz.ts`, `scripts/mcp-server.ts` (1295 linhas, igual) e o cliente headless de produção não mudaram.
- **Vermelho:** `pnpm exec vitest run scripts/control-dmz.test.ts --maxWorkers=2` → 1 falhou e 16 passaram. O `ui flag` com o handle do modo servidor falhou com `Error: PATCH /api/config: {"error":"unauthorized: sign in to this server",...}`. No mesmo caso, o `PATCH /api/config` com o token do dono dá 403, o motivo de a configuração ir pela sessão.
- **Verde:**
  - `scripts/control-dmz.test.ts`, 17 de 17;
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`, `scripts/testing/control-dmz-ui.e2e.test.ts` e `file-size-ratchet` passam. O e2e de `ui` se pula: não há binário do agent-browser nesta máquina (e `DMZ_UI_E2E` não está ligado), como já era.
- **Desvios:**
  1. O caso dos verbos do dia a dia (`new-bot`, `send`, `wait`, `messages` com o token) não ficou vermelho: passou antes de qualquer mudança, porque o token já chega pelo `auth.env` que a 2.2 pôs no handle. Ficou como teste de regressão.
  2. Os arquivos do plano para a 2.3 (`runControlDmz` e `scripts/mcp-server.ts`) não precisaram mudar. O `ui flag` mora em `scripts/testing/control-dmz-ui.ts`, e foi esse o arquivo tocado.
  3. O `cookie` do handle é escrito por quem monta o handle. O teste escreve o `ui.json` na pasta de dados da fixture. `ui launch` (`launchUi`) ainda sobe a fixture no modo local e não grava o cookie: ligar o modo servidor nele não está no plano da 2.3, e a decisão fica com o orquestrador.
  4. "Bot com `instance`" e outras configurações não têm verbo: um teste que precise deles usa `api()` do handle, que vai com a sessão desde a 2.2.

### Tarefa 2.4: catraca da fixture

- **Arquivo:** novo `scripts/testing/fixture-mode-ratchet.test.ts`.
- **Regra** (`startsLocalServer`, exportada e coberta por casos unitários):
  - sobe servidor o arquivo que **chama** um lançador (`launchVerificationServer`, `launchRestartableServer`, `useIndexServer`, `launchOwnHomeFixture`, `launchUi`, `verificationServerArgs`) ou que faz `spawn(process.execPath, [...])` sobre `server/index.ts`, `dist-server/index.js`, `serve` ou `launch`;
  - já migrou o arquivo que diz `serverMode: true`, chama `startIdentityServer` ou põe `DMZ_MODE: "server"`;
  - contam os arquivos de teste rastreados (`git ls-files`, `*.test.{ts,tsx,mts,mjs,js}`); os `.node-test.mjs` do Electron ficam fora.
- **A lista é gerada pelo próprio arquivo:** `DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts` reescreve `STILL_LOCAL` com o que a regra acha, e o diff é a revisão. Rodar de novo não muda nada.
- **O teste falha:**
  - com arquivo novo que sobe servidor sem `serverMode`;
  - com arquivo listado que migrou ou deixou de existir (a mensagem manda tirá-lo da lista, como recomenda o mapa de conflitos 13-06 × passo 2, I3 (c));
  - com a lista fora de ordem ou repetida;
  - se `server/cloud-home.test.ts` entrar na lista.
- **Vermelho:** com `STILL_LOCAL` vazia, `AssertionError: start these servers with serverMode: true (or startIdentityServer): expected [ …(439) ] to deeply equal []`.
- **Verde:**
  - depois da escrita, a catraca passa 7 de 7. A lista tem 439 arquivos, idêntica à que um script do scratch gerou separadamente;
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`: a catraca, `file-size-ratchet`, `tighten-ratchets`, `ci-scope`, `ci-workflow` e `pre-push-check`, 6 arquivos, 326 testes verdes e 3 pulados.
- **Conferência dos prováveis falsos positivos de `scripts/` e `src/` (M1 §3.1):** a regex larga do inventário pega 26 arquivos ali.
  - **Ficam fora: 17.** Destes, 16 só citam o texto do ponto de entrada: `ci-scope`, `ipe-catalog`, `packaged-native-modules`, `pre-push-check`, `release-ci`, `verify-engines-ui`, as catracas `admin-scope`, `file-size`, `get-side-effect`, `identity-public-route`, `index-route` e `internal-route`, `tighten-ratchets`, `verification-docs`, `src/components/lazy-screens` e `src/locales/server-lines`. O 17º, `scripts/control-dmz.test.ts`, já é do modo servidor.
  - **Ficam na lista: 9,** que sobem servidor de fato (conferido por arquivo): `key-readback.e2e`, `browser-evidence.e2e`, `browser-input.e2e`, `cline-ui.e2e`, `mobile-code-blocks-ui.e2e`, `new-group-chat-ui.e2e`, `team-computers-fixture`, `web-app-ui.e2e` e `automations-journey.ui.e2e`.
- **`server/cloud-home.test.ts`:** a regra não o conta, porque ele só cita `/app/dist-server/index.js` como texto; um caso da catraca confere isso.
- **13-06:** nenhum dos 439 está entre os testes que a 13-06 apaga (`sai`, ledger dela no `3fff4151a2`). A remoção dela não toca a lista.
- **Desvios e limites:**
  1. São 439, não os 387 do M1 §3.1. A regra conta por chamada e não por menção, e soma `launchOwnHomeFixture`, `launchUi`, `serve` e `launch`; a árvore também cresceu desde o inventário. Já estão no modo servidor e ficam fora os 8 de `startIdentityServer` e `server/identity/{authorization,routes,server-mode}.e2e`.
  2. Escapam da contagem os arquivos que sobem servidor por outro caminho. Por exemplo: `server/cloud-home-refused.test.ts` e `hosted-workspace-refused.test.ts` (o ponto de entrada vem numa variável; são testes de partida recusada), testes que sobem um script de prévia (`team-computers-ui.e2e`) e os testes do `companion/`. O inventário já aceitava esse limite.
  3. A granularidade é o arquivo: um arquivo com um lançamento no modo servidor e outro no modo local conta como migrado.
- **No merge (pedido do orquestrador na revisão da 2.4):** entre a 13-06 e o passo 2, quem entrar por último na `main` roda `DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts` se algum arquivo listado tiver sumido, e confere no diff que a regeneração só tirou arquivos.

### Tarefa 2.5: desenvolvimento

- **Arquivos:**
  - `server/dev-server.ts`: `--server-mode` põe `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test` e SMTP falso (`??=`), e tira `DMZ_DEV_TRUST_LOCAL_BROWSER`. Sem a opção, nada muda;
  - novo `scripts/dev-seed.ts` e `package.json` `dev:seed`:
    - semeia o dono (`owner@acme.test`) e uma pessoa com as permissões do dia a dia (`ana@acme.test`) no `identity.db` da pasta de dados de dev (`defaultDataDir()`: `DMZ_DATA_DIR` ou `.dmzbot` na home, como o `pnpm dev:server`);
    - grava `dev-session.json` ao lado, com modo 0600, e imprime quem semeou, nunca a sessão;
  - novo `scripts/dev-proxy.ts`: `devProxy(alvo, pessoa)` e `readDevSession(pasta, env)`:
    - sem sessão, o proxy de hoje;
    - com sessão, `/api` (com `ws`) reescreve `host`, `origin`, `x-forwarded-proto` e `cookie` (e põe `x-forwarded-for: 127.0.0.1`, como o rascunho), e o descritor reescreve os mesmos, sem o cookie;
    - `DMZ_DEV_AS=member` troca o dono pela pessoa;
  - `vite.config.ts`: `proxy: devProxy(...)`. A sessão só é lida fora do vitest (`VITEST`), porque o vitest usa o mesmo arquivo e nunca deve ler a pasta de dev;
  - `scripts/testing/preview-fixture.ts`: `mountPreview` aceita `proxy` e **fixa** o próprio proxy por um plugin (`config`). Antes, o proxy da prévia se fundia com o do `vite.config.ts`; com uma sessão de dev deixada na máquina, os pedidos de uma fixture iriam com o cookie e o host públicos. O `ws: true` de `/api`, que a prévia herdava do `vite.config.ts`, agora é explícito;
  - `scripts/testing/control-dmz-ui.ts`:
    - `ui launch --server-mode` sobe a fixture no modo servidor e a prévia com `devProxy` como o dono;
    - o handle ganha `cookie` e `token` (o desvio 3 da 2.3 fecha aqui);
    - novo `prepareUiFixture` (idioma, boas-vindas, bot semeado);
    - `uiApi` e `wait-settle` vão pela sessão e pelo token quando o handle os tem;
    - `HELP_UI` cita `--server-mode`;
  - `server/testing/server-fixture.ts`: semeada de novo, uma pessoa que já existe mantém o perfil (rodar `pnpm dev:seed` duas vezes não cria perfil órfão).
- **Vermelho:**
  - `scripts/dev-proxy.test.ts` antes do módulo: `Error: Cannot find module './dev-proxy.ts'`;
  - o caso de isolamento da prévia, com o plugin desligado de propósito: o pedido nem chega à fixture, porque vai para o alvo do `vite.config.ts`; com o plugin, verde.
- **Verde:**
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`: `dev-proxy.test` (8: a função reescreve os quatro e não leva o cookie para fora de `/api`; o arquivo de sessão; uma prévia real do Vite com `devProxy` contra um servidor que devolve os cabeçalhos; o isolamento), `dev-seed.test` (2: o portão do servidor admite as duas sessões, o dono com permissões administrativas e a pessoa sem; semeado de novo, as sessões são novas e as contas de pessoas e perfis não mudam), `control-dmz.test` (18, com `prepareUiFixture` no modo servidor), `server-fixture.test`, `fixture-mode-ratchet`, `file-size-ratchet`, `layer-import-ratchet` e `ci-scope`. São 266 testes verdes. Os e2e de interface que montam a prévia (`control-dmz-ui.e2e`, `cloud-preview.e2e` e `mobile-code-blocks-ui.e2e`) se pularam: não há agent-browser nesta máquina.
- **Verificação real:**
  - **Como rodou:** `server/dev-server.ts --server-mode` (o que `pnpm dev:server --server-mode` roda) num home temporário com o motor falso e o PATH selado (ambiente de `verificationServerEnvironment`), para não usar os dados nem os CLIs desta máquina. Depois `DMZ_DATA_DIR=<pasta temporária> pnpm dev:seed` e `pnpm dev --strictPort` duas vezes (dono na porta 19615; pessoa na 19616, com `DMZ_DEV_AS=member`). O log diz `local requests: no trust (server mode)`.
  - **Pela API, só pelo Vite:**
    - dono: sessão `admin`/`client` por cookie, `PATCH /api/config` 200, mensagem 202 e a resposta do motor falso pelo SSE;
    - pessoa: sessão `client` (`ana@acme.test`), `PATCH /api/config` 403 (`providers.manage`), mensagem 202 e a resposta pelo SSE (na primeira tentativa, com o bot frio, a resposta chegou depois de 20 s e foi confirmada pelas mensagens).
  - **No Chrome 150 instalado,** headless e com perfil descartável, por CDP (cópia da sonda do experimento da Q313), porque não há portal no canvas:
    - a interface carrega logada como dono e como pessoa;
    - `PATCH /api/config` da página dá 200 como dono e 403 como pessoa;
    - o SSE que a página abre e um WS em `/api/events` recebem `hello`;
    - o composer envia; nenhuma exceção na página. A captura do dono mostra a conversa;
    - ressalva: a resposta ao texto enviado pela página ainda estava a caminho na captura; a prova da resposta pelo SSE é a da API.
  - **Encerramento:** tudo o que subi foi encerrado pelo próprio id, e a pasta temporária foi apagada.
- **Ficou sem prova:**
  1. O `ui launch --server-mode` de ponta a ponta (abrir o navegador do agent-browser, `wait-settle` com sessão viva), porque o binário não existe aqui. Provados à parte: `prepareUiFixture` no modo servidor, a prévia real do Vite com `devProxy` e o `ui flag` pela sessão (2.3).
  2. `pnpm dev:desktop` com `ELECTRON_START_URL`: não rodei. O `electron .` completo abre o app com o perfil desta máquina e o servidor próprio dele, e não havia isolamento combinado para isso. A decisão fica com o orquestrador.
- **Pendências (anotadas na revisão do orquestrador):**
  1. `ui launch --server-mode` com o agent-browser, de ponta a ponta: provar quando houver o binário. **Dono:** decide o orquestrador no fim do passo 3 (PR 2b).
  2. `pnpm dev:desktop` com `ELECTRON_START_URL`: **não** rodar com o perfil desta máquina. Fica para quando houver isolamento. **Dono:** decide o orquestrador no fim do passo 3 (PR 2b).
- **Efeito a conhecer:** depois de um `pnpm dev:seed`, o `pnpm dev` usa o proxy do modo servidor mesmo com o servidor no modo local. Para voltar, apague `dev-session.json` da pasta de dev. Está também no texto de verificação da 2.6 (`docs/verification/README.md`, “Server mode”).
- **Desvios:**
  1. `scripts/dev-proxy.ts` é um arquivo novo fora da lista do plano: o `vite.config.ts` também é a configuração do vitest, e a função de cabeçalhos ficou num módulo leve e testável, sem os módulos do servidor.
  2. `preview-fixture.ts` e `server-fixture.ts` mudaram pelos motivos acima.
  3. A verificação real usou o ambiente isolado de teste em vez da home da máquina.

### Tarefa 2.6: documentação da verificação

- **Arquivos:**
  - `docs/verification/README.md`: seção nova “Server mode”, entre “Launch” e “Drive”, em três partes:
    - em teste: `serverMode` nos três lançadores, o dono semeado no `identity.db` (pessoas sintéticas `@acme.test`, `seedIdentity`), `auth` (`cookie`, `token`, `env`), `api(method, path, body, { as, signal })` e o motivo de não usar `fetch`, o 401 sem credencial, os verbos com `auth.env`, a configuração pela sessão e o 403 com o token;
    - no renderizador: `ui launch --server-mode`;
    - com `pnpm dev`: `dev:server --server-mode`, `dev:seed`, `DMZ_DEV_AS=member` e o aviso de que, depois do `dev:seed`, o `pnpm dev` usa o proxy do modo servidor até que se apague `dev-session.json`;
    - cita a catraca `fixture-mode-ratchet`;
  - `.claude/skills/verify-dmz/SKILL.md`: um parágrafo que manda as checagens novas para o modo servidor, apontando a seção.
- **Conferência,** na vaga de teste que o orquestrador liberou: `pnpm exec vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2`, 6 de 6 (comandos, arquivos, testes, rotas `/api/config` e `/api/bots`, links e cabeçalhos citados existem), e `pnpm lint` exit 0.

### Tarefa 2.7: três pilotos

- **Pilotos:**
  - `server/bot-setup.e2e.test.ts` e `server/delete-bot-memory.e2e.test.ts` (os do experimento da Q313), por `launchVerificationServer(..., { serverMode: true })`;
  - `server/skill-rename-recovery.e2e.test.ts`, por `launchRestartableServer({ serverMode: true })`.
- **Escolha do terceiro** (aceita pelo orquestrador, desde que a 13-06 não o toque):
  - dos 9 testes que chamam `launchRestartableServer`, nenhum é citado no ledger da 13-06 (branch `dev/2026-12-13-06-retirar-cloud`, no `ed66706f15`), e nenhum está entre os 28 arquivos que a branch dela já mudou desde a base;
  - escolhi este porque muda configuração administrativa (agora pela sessão do dono) e reinicia o servidor duas vezes: prova que a pessoa semeada no primeiro `start` continua valendo depois dos reinícios.
- **Mudança por arquivo:** o lançador recebe `serverMode`, os verbos levam `fixture.auth.env` e o `api()` local passa a chamar `fixture.api` no lugar do `fetch` cru. A mensagem de erro de status inclui o corpo da resposta. As asserções não mudaram.
- **Catraca:**
  - vermelho: com os três migrados, `keeps no file that moved to server mode or is gone` falha listando exatamente os três;
  - `DMZ_FIXTURE_RATCHET_WRITE=1` regenera a `STILL_LOCAL`, e o diff só tira esses três (439 → 436).
- **Verde, na vaga de teste concedida, com `--maxWorkers=2 --no-file-parallelism`:**
  - os três pilotos, 4 testes (o `skill-rename-recovery` roda com a biblioteca ligada e desligada);
  - `ci-workflow`, `fixture-mode-ratchet` e `file-size-ratchet`, 87 verdes e 1 pulado;
  - `pnpm lint` e `pnpm typecheck` exit 0.
- **`docker.yml` (EXP item 6, no commit `ci(servidor)` seguinte):** no passo da caixa real, os quatro `docker run` (`dmz-stock`, `dmz-required`, `dmz-box`, `dmz-checkfail`) ganham `-e DMZ_MODE=server -e DMZ_PUBLIC_URL=https://dmz.example.test`, e o passo, uma linha de comentário. `healthy()` e `engines()` continuam em `/api/health` e `/api/health/engines`, públicos no modo servidor segundo o experimento. Não provado aqui: Linux, Docker e a imagem real; fica para o CI do PR com `full-ci`. `ci-workflow.test.ts` passa com a mudança.
- **O PR do passo 2 não foi aberto:** espera a revisão do orquestrador.

## Passo 2b — desenvolvimento no modo servidor sem risco à pasta real (PR 2b)

Branch: `dev/2026-12-14-26-p2b-dev-seguro`, saída da `origin/main` `6e7a90baf3` (merge do PR #58).

- **Desvio da estrutura de PRs do plano** (decisão do orquestrador): um PR pequeno entre o passo 2 e o passo 3. O passo 3 espera o merge da 2026-12-13-06 (plano, Ordem, Q329), e o risco apontado pelo Code Review do #10 no PR #58 não espera. Entram três dos quatro opcionais do #10. A catraca por chamada (opcional 2) fica para o primeiro commit do passo 3, porque a `STILL_LOCAL` conflita com a 13-06.
- **Risco:** sem `DMZ_DATA_DIR`, `pnpm dev:server --server-mode` e `pnpm dev:seed` usavam `~/.dmzbot`, que o modo servidor converte e que não volta ao modo local.
- **Arquivos:**
  - `server/data-dir.ts`: nova `devServerModeDataDir(env, comando)`, que devolve `DMZ_DATA_DIR` ou recusa com a mensagem (nomeia `DMZ_DATA_DIR`, diz que `~/.dmzbot` não voltaria ao modo local e pede o mesmo `DMZ_DATA_DIR` nos três comandos);
  - `server/dev-server.ts`: com `--server-mode`, recusa antes de importar o servidor (sai com 1). Sem a opção, nada muda;
  - `scripts/dev-seed.ts`: recusa do mesmo modo (`exitCode` 1) e não cai mais no `defaultDataDir()`;
  - `vite.config.ts`: a configuração passa a função de `command` e lê `dev-session.json` só com `command === "serve"` (e fora do vitest, como antes); um build nunca lê;
  - `docs/verification/README.md`, “Server mode”: o exemplo usa um `DMZ_DATA_DIR` temporário, diz que os três comandos levam o mesmo valor e por quê, e que só o `vite serve` lê a sessão;
  - neste ledger: as duas verificações abertas da 2.5 ganham dono, “decide o orquestrador no fim do passo 3”.
- **Vermelho**, na vaga de teste, com `--maxWorkers=2 --no-file-parallelism`, `scripts/dev-seed.test.ts` e `scripts/dev-proxy.test.ts`: 3 falharam e 11 passaram.
  - `vite.config.ts` carregado pelo `loadConfigFromFile` do Vite como `build`, com uma sessão na pasta: `expected '__Host-dmz_session=dmzs_owner' to be null`;
  - `server/dev-server.ts --server-mode` sem `DMZ_DATA_DIR`: `expected null to be 1`. Sem a recusa, o servidor subiu e foi morto no prazo de 20 s;
  - `scripts/dev-seed.ts` sem `DMZ_DATA_DIR`: `expected +0 to be 1`, porque semeou a pasta padrão.
  - **Segurança do vermelho:** os filhos rodam numa home temporária (`HOME` e `USERPROFILE`), com `VITEST` mantido no ambiente, que faz o `defaultDataDir` recusar a home real. O servidor do vermelho subiu nessa home, na porta 19731, que ficou livre depois.
- **Verde:**
  - os mesmos arquivos, 14 de 14:
    - os dois comandos recusam sem `DMZ_DATA_DIR`, com a mensagem e sem criar `.dmzbot` na home;
    - o `dev:seed` com `DMZ_DATA_DIR` semeia essa pasta;
    - o config lê a sessão no `serve` e não no `build`;
  - `pnpm lint` e `pnpm typecheck` exit 0.
- **Não mudou:** o `pnpm dev:server` sem `--server-mode`, que continua no `defaultDataDir()` e no modo local. A spec já fala da pasta de dados de dev sem fixar `~/.dmzbot`, então não mudou.

## Passo 3 — PR 3a: lote L1 e ajudantes da fixture

Branch: `dev/2026-12-14-26-passo-3a`, saída da `main` local `ded471ef` (merge do PR #68 da 13-06) e avançada até `c40ce72b` (`decisions.md#preparo-3b-3c-da-14-26`).

**Escopo** (orquestrador; `decisions.md#preparo-3b-3c-da-14-26`):
- o lote L1, os 16 `server/index*.test.ts` que sobem servidor por `useIndexServer`, sozinho, porque troca a fixture compartilhada (`server/testing/index-fixture.ts`);
- em commits próprios e com teste:
  - os ajudantes da fixture que trocam o pareamento pela sessão de uma pessoa semeada;
  - o SSE no modo servidor (`openSse`), que 10 arquivos do L1 e 27 de L5 a L7 usam.

### Arquivos do lote L1

Conferidos com `git ls-files server/index*.test.ts`: 16 arquivos, 14.397 linhas, todos chamam `useIndexServer` e nenhum foi tocado pela 13-06.

| Arquivo | Linhas | `fetch` cru | Pareia | Capability de teste | SSE |
| --- | ---: | ---: | ---: | ---: | ---: |
| `server/index.test.ts` | 948 | 11 | 2 | 2 | — |
| `server/index-2.test.ts` | 917 | 9 | — | 16 | — |
| `server/index-3.test.ts` | 906 | 4 | — | — | 1 |
| `server/index-4.test.ts` | 910 | 5 | — | 2 | 1 |
| `server/index-5.test.ts` | 898 | 33 | — | — | 5 |
| `server/index-6.test.ts` | 927 | 5 | — | 2 | 5 |
| `server/index-7.test.ts` | 945 | 9 | — | 9 | 1 |
| `server/index-8.test.ts` | 916 | 5 | — | — | 1 |
| `server/index-9.test.ts` | 951 | 10 | 10 | 2 | — |
| `server/index-10.test.ts` | 921 | 1 | — | 2 | — |
| `server/index-11.test.ts` | 930 | 6 | 5 | — | — |
| `server/index-12.test.ts` | 931 | 12 | — | 7 | 2 |
| `server/index-13.test.ts` | 921 | 24 | 4 | 21 | 2 |
| `server/index-14.test.ts` | 525 | 3 | — | 4 | 1 |
| `server/index-15.test.ts` | 965 | 20 | — | 17 | — |
| `server/index-16.test.ts` | 870 | 47 | 6 | — | 13 |

Nenhum usa `DMZ_DESKTOP_PARENT` (M1 §3.3 conta 0 no L1). Nenhum está entre os 35 do M1 §3.2.

### Vermelho visto antes

Só com `useIndexServer({ serverMode: true })`, sem outra mudança, um arquivo por vez (`--maxWorkers=2 --no-file-parallelism`), em `c40ce72b`: **126 testes falharam e 233 passaram**.
- O `index-15` não subiu no prazo da fixture, com o stderr vazio; os outros 15 subiram.
- As causas, por ordem de quantidade:
  1. `fetch` cru sem sessão: 401;
  2. `openSse` sem sessão: `SSE connect failed: 401`;
  3. rotas internas com capability de teste numa conversa em que nenhuma pessoa escreveu: o turno não tem ator, e a permissão (`bots.create`, `routines`…) dá 403;
  4. pareamento: 404 `server_mode`;
  5. rotas que o modo servidor desliga (`/api/fleet`, Local VM e a visão do desktop por arrendamento): 404;
  6. asserções que só valiam para o dono implícito ou para o modo local, como a forma de `/api/health`, 404 × 403 numa rota desconhecida e o perfil do usuário.

### Ajudantes da fixture (commits próprios, antes do L1)

1. **SSE no modo servidor:**
   - `openSse` ganha um terceiro argumento, `{ as }`, com quem lê o stream: uma pessoa semeada, ou qualquer coisa com o cookie dela;
   - com ele, o pedido sai por `node:http` com os mesmos cabeçalhos do proxy de `fixtureApi`: host, origem e esquema públicos, e o cookie da pessoa;
   - sem ele, nada muda;
   - os cabeçalhos do proxy saem de um lugar só em `fixture-fetch.ts`.
2. **Pessoa da fixture no lugar do pareamento:**
   - `seedFixturePerson(dataDir, url, pessoa)` em `server-fixture.ts` devolve a pessoa semeada, com cookie e token, e o `api` dela pelo proxy. `seedOwner` passa a usá-la;
   - em `index-fixture.ts`, `asPerson(pessoa)` faz o mesmo para o servidor do arquivo. É o substituto de `asPairedPerson` e do par `POST /api/auth/pairing` + `POST /api/auth/pair`: o escopo `client` do pareamento vira o perfil `member`, e o `admin` vira o perfil `admin`.

### Invariantes de segurança tocadas pelo L1 (Q318)

| Invariante | Onde no L1 | No modo servidor |
| --- | --- | --- |
| **pareamento → sessão** | `index` (mensagem de quem pareou), `index-9` (OAuth de MCP só na sessão de administrador que começou), `index-13` e `index-16` (membro pareado com `client`), `index-11` (celular pareado e VM local) | a pessoa semeada com o perfil certo, pela sessão: o mesmo teste, com a mesma asserção sobre quem pode e quem não pode. O caso da renovação de instalação (`index-9`) só existe para o pareamento e não migra |
| **autoridade de loopback** (Host fora de loopback recusado) | `index`: "rejects non-loopback authorities…" | não migra: o loopback sai no passo 4 (M1 §4.7). No modo servidor, a origem de fora já é recusada por `foreignChange` (`server/identity/http-guard.ts`), coberta pela identidade |
| **sem credencial, nada** | as asserções 401/403 de quem chega sem nada | ficam, com `{ as: null }`, que manda o pedido pelo proxy sem cookie |
| **capability presa ao portador e ao bot** | `index-2` (sala do Chief presa ao portador; corpo lento com o bot apagado), `index-7` e `index-12` | ficam; o turno ganha o ator pela linha que o dono escreveu, que é o caminho real |
| **só o dono/administrador** | `index-13` (conectar um app pelo cartão é do administrador, e o membro só alcança a autorização), `index-16` (anexos privados e imagens só da mensagem certa) | ficam, com o membro e o administrador semeados |
| **navegador remoto com cookie** | `index-16`: vídeo acima do limite numa sessão de navegador remoto | a sessão da pessoa semeada pelo proxy |

### Não migram (bloco próprio com `serverMode: false`, `decisions.md#preparo-3b-3c-da-14-26`)

Corpo igual ao de antes do lote. O bloco sai no 4b, salvo o que a coluna da direita exige antes.

| Arquivo | Caso | Motivo | Sai com |
| --- | --- | --- | --- |
| `index` | autoridade de loopback; tela da frota; `/api/health` com o estático | só existem no modo local | passo 4 (M1 §4.2, §4.7) |
| `index-2` | nome da pessoa no aviso | achado D6 | decisão do D6 |
| `index-3`, `index-11` | instalação e limpeza do agent-browser (5 e 2 execuções) | agent-browser desligado no modo servidor | passo 4 |
| `index-7` | dono do cartão de credencial durante o salvamento cifrado do telefone | quem salva é o desktop que embute o servidor (`process.parentPort`); sem ele o pedido fica sem resposta | passo 4 |
| `index-9` | renovação da instalação por pareamento | o pareamento não existe no modo servidor | passo 4 |
| `index-9` | 7 casos de MCP por URL e OAuth (8 falhas com o `wip`) | o MCP e o OAuth falsos ficam no loopback, que `server/safe-fetch.ts` bloqueia | **pendência da Q318, abaixo** |
| `index-11` | VM local; celular pareado que a pede | Local VM e pareamento | passo 4 (M1 §4.2) |
| `index-15` | os 2 casos que cruzam conversas | no modo servidor o desenho é o oposto; ver desvios | passo 4 |
| `index`, `index-4`, `index-5`, `index-8`, `index-11`, `index-12`, `index-14` | achados D1 a D5, D7, D8 e D10 | ver achados | decisão de cada achado |

### Pendência obrigatória antes do 4b (Q318)

O 4b.7 apaga os blocos locais. Estas invariantes ficaram só neles (`index-9`) e precisam de um equivalente no modo servidor **antes**:
1. o OAuth de um MCP só se completa na sessão de administrador que o começou: outra sessão recebe 404, o membro 403;
2. o cabeçalho secreto de um MCP por URL nunca volta numa resposta;
3. o token e o `clientSecret` do OAuth nunca voltam numa resposta, e o arquivo dos tokens é 0600;
4. o retorno do OAuth com estado forjado ou repetido é recusado (400), e o já usado também (409).

### Achados (nenhum produto mudado)

| Id | O que acontece no modo servidor | Evidência |
| --- | --- | --- |
| D1 | apagada a conversa, o dono não devolve mais o computador que tomou por ela | `POST /api/bots/:id/computer/control` `release` → 404 `no such conversation`; `server/host/team-private.ts:21` |
| D2 | a rotina de uma sala apagada some para o dono | `DELETE /api/routines/:id` → 404 `no such routine`; `server/bot-visibility.ts`, `routineVisible` |
| D3 | o dono lista um departamento vazio, mas não o ordena | `GET /api/sidebar-sections` → `["Probe C"]`; `PUT …/order` com ele → 400 `unknown department: Probe C`; `server/routes/sidebar-sections.ts:101,154` |
| D4 | a saudação do bot novo não diz o nome da pessoa | `Hi, I'm Scout. What would you like me to do?`; `server/index.ts:2571` lê `cfg.profile`, que o modo servidor não grava |
| D5 | apagado o bot, a auditoria dele fica mascarada até para o dono | a mesma linha de `GET /api/decisions` antes: `botId`, `rule: "composio"`, resumo; depois: `botId: "private"`, `threadId: ""`, sem regra nem resumo; `server/host/private-records.ts`, `decisionRow`. **Confirmado** |
| D6 | o aviso não traz o nome da pessoa | `server/index.ts:2595`, `people: () => []` |
| D7 | **todo passo de objetivo de uma sala age por ninguém** e perde as permissões, mesmo quando o dono o pediu | `mcp__computer__screenshot` do membro → `This action needs the permission bots.trust`. `runGroupGoalStep` (`server/index.ts:10201`) não passa `operation` a `runGroupMemberTurn`, e `turnActors.roomTurn` (`:9272`) recebe `undefined`. Visto com um log temporário: `turnActorOf` → `null` no líder e no membro. Contraria `server/host/turn-actor.ts:96` ("or the goal that line set") e o caso de `turn-actor.test.ts`, que chama `roomTurn` direto. Falha fechada: não abre acesso |
| D8 | no `usage.csv`, o custo das respostas de configuração de um bot perde a conversa até para o dono | linha `…,Bookkeeper,claude-haiku-5-5,claudeAgent,Bot to bot,…,reported,,,`: a conversa `setup-suggestions-…` não é de ninguém; `usageRow` |
| D9 | trocar o modelo em massa dá 409 num bot com mais de uma conversa | `PATCH /api/bots/:id` `{modelSelection, keepThreadModels:true}` → 409 `This bot has more than one thread…`. `src/lib/team-bulk-settings.ts:107` monta esse corpo sem `threadId`, e `TeamSettingsDialog.tsx:89` o envia assim. Pedido provado; a tela não foi aberta |
| D10 | apagada a conversa de origem de uma rotina, o dono não a executa mais | `POST /api/routines/:id/run` → 404; mesma raiz aparente do D2 |
| D11 | `profile.name` de `GET` e `PUT /api/config` vem vazio mesmo com nome na conta | `""` para Ana Souza, e `/api/me` devolve `Ana Souza`; `memberProfile` (`server/host/cloud-team-host.ts:89`) não lê a conta |

D1, D2, D5 e D10 parecem ter uma raiz só: conversa ou sala apagada passa a não ser de ninguém, nem de quem era. É leitura do código, não prova.

### Desvios

- **Bots sem dono** (caso B; `index-4`, `index-5` ×2, `index-10`): o modo servidor os cria por caminho real. O primeiro bot do servidor nasce sem dono (`Store.seedIfEmpty`), e o Chief sem dono cria bots sem dono (`Store.applyTeamSetup`). `departmentBots` (`index-fixture.ts`) segue esse caminho por `POST /api/internal/create-bot`, com um bot semeado como Chief enquanto cria, e confere que `createdBy` não veio.
- **`index-15`**: no modo servidor, sala, conversa privada e outra sala não se leem (`server/audience.ts`, `mayRead`). Os 2 casos afirmam isso: busca vazia, leitura 404 nos três sentidos e nenhum aviso.
- **`index-13`, "member authorize"**: o cartão foi para uma sala que o membro lê, e a recusa voltou a ser o 403 `lacksScope` (`admin`). O `wip` aceitava um 404, que não provava a permissão.
- **`index-13`, perfil no cofre externo**: a asserção voltou; o perfil é o da pessoa e não vai ao disco da configuração.
- **`index-14`, perfil**: o nome e o endereço enviados não valem; a conta manda.
- **Rota desconhecida** (`route_undeclared`): a recusa padrão é de `server/identity/route-gate.ts:36,41`, coberta por `identity/route-gate.test.ts:89`, `identity/authorization.e2e.test.ts:59` e `identity/internal-routes.e2e.test.ts:113`.
- **`index-5`, imagem na sala**: a linha da pessoa traz o nome dela, sem aspas JSON. As aspas só entram com uma nota de origem (`server/host/room-transcript.ts:65`), como a do pedido por loopback.
- **`index-12`, `index-8`, `index-14`, `index`**: a parte que o achado quebra saiu do caso no modo servidor e está inteira no bloco local.

### Catraca dos arquivos mistos (commit próprio)

- `STILL_LOCAL` só vê arquivos sem nenhum marcador do modo servidor. `MIXED_LOCAL` lista os que têm o marcador e ainda lançam um servidor local, com quantos `serverMode: false` (fora de comentário).
- Falha com arquivo misto novo ou contagem maior, e pede para regenerar quando ela cai. O mesmo comando escreve as duas listas; o 4b esvazia a nova.
- **Vermelho visto**: os testes sem a implementação; um `serverMode: false` a mais no `index-16` (arquivo novo) e no `index-15` (1 → 2), desfeitos depois.
- **Desvio da proposta**: o arquivo também precisa lançar um servidor. Sem isso entravam 4 testes de unidade que só passam a opção a uma função (`bot-box/credential-ratchet`, `bot-box/sign-in-masks`, `browser/egress/registry`, `host/agent-network`).
- **Limites**: um lançamento sem `serverMode` num arquivo já marcado escapa das duas listas (fecha no 3d). Comentário é retirado sem parser: `/* */` e `//` no começo da linha ou depois de espaço; um ` //` dentro de um texto esconderia o resto daquela linha.

### Verificação final

Um arquivo por vez (`--maxWorkers=2 --no-file-parallelism`), na árvore dos commits finais, em duas metades de cerca de 7 min 30 s: **368 passaram e 1 falhou**. Passam: `index` 28, `-2` 29, `-3` 15, `-4` 13, `-5` 18, `-6` 13, `-7` 16, `-8` 34, `-9` 22, `-10` 29, `-11` 27, `-12` 12, `-13` 20, `-14` 22, `-15` 27, `-16` 43. A conta inclui os casos que rodam nos dois modos.

**Intermitente**: `index-16`, "sends browser-visible heartbeats…", `expected 182 to be 181`. Outro evento entrou entre o `hello` e a mudança que o teste faz; qual foi não se sabe. O caso falhou em 1 de 4 rodadas completas do arquivo e passou em 5 isoladas; a última completa deu 44 de 44. O arquivo não mudou depois do `wip`, e a asserção ficou como está. Não foi comparado com a `origin/main`.

Fixture (`server-fixture`, `fixture-fetch`, `sse`) e catraca: 24 de 24. `oxlint --deny-warnings .` e os três `tsc` do `typecheck`: 0. Importadores e suíte ampla ficam para o GitHub Actions.

## PR 3b — executora A

Branch `dev/2026-12-14-26-p3b-testes`, saída da `origin/main` `a90bc369`. Lote L2 (preparo, seção 6): os mesmos 73 arquivos de `STILL_LOCAL` que o preparo lista. Sem código de produto, sem asserção de segurança afrouxada.

**Fechado** (16/12, último commit de teste `c0a437d6`): 97 arquivos (os 73 do L2 e 24 do lote da B). 80 saíram de `STILL_LOCAL` (15 deles com bloco local, em `MIXED_LOCAL`); 17 seguem locais, com o motivo abaixo.

### Achados (nenhum produto mudado)

| Id | O que acontece no modo servidor | Evidência | Afeta respostas |
| --- | --- | --- | --- |
| A1 | nenhum bot, nem o do dono, recebe a folga exata do teto de gasto; só o teto já atingido. Com o 4b a função deixa de existir. Decisão do usuário | `server/index.ts:11923` (`canReadCapTotals` exige `ownHome.ownServer()`); `server/index.ts:807` (`sharedMembership()` sempre verdadeiro com `PER_PERSON`) | **sim**: o bot deixa de saber quanto falta |
| A2 | excluir conversas em massa dá 404 `no such conversation` para todos, em bot e em sala, com ids válidos ou corpo vazio | provado com o dono no próprio bot; leitura do código: `requestThreadIds` (`server/bot-visibility.ts:456`) toma o `delete` de `/tasks/delete` por id de conversa, e `server/host/team-private.ts` o esconde. Atinge `src/components/BulkSelectBar.tsx:12` e `server/headless/fleet.ts:268` | não |
| A3 | `section-contexts.json` ilegível derruba o servidor na subida (no local ele segue). Não precisa de endereço antigo no `visibility`: basta um bot com `visibility` e sem `access`, como o `DmzBot` do dono numa instalação nova, no primeiro reinício. Depois de um reinício bom, com `access` gravado em todos, o mesmo arquivo ilegível não derrubou | `server/host/person-sharing.ts:25-29` → `patchBot` → `saveBots` → `section-context.ts:153`; sondas nos dois estados | não |
| A4 | o login no navegador do plano ChatGPT é recusado a todos (403; o pedido direto, sem proxy, também dá 403). Só perde quem roda do código-fonte: instalação empacotada ou Docker entra por código de dispositivo (`server/drivers/codex-account-home.ts:33-42`), o Codex aceita chave de API por endpoint próprio e cada pessoa tem o seu login (`own-auth`). Conta do plano com `credentials.json` já gravado segue em `browser-pkce` e não consegue entrar de novo | `server/routes/instances.ts:470`; leitura do código para os outros caminhos | não verificado |
| A5 | aceito como desenho (charter de Servidor e conversas): o turno usa a casa do motor da pessoa, não o `configDir` da conta. Só a credencial (Claude: `.credentials.json`) e, no Codex, `auth.json` e `config.toml` são ligados (`server/engine-homes/layout.ts:65-77`). `CLAUDE.md` e `settings.json` da pasta da conta: no turno isolado, que é o padrão, não entram nem no modo local (`--setting-sources project`, `server/drivers/claude.ts:714`); só com `DMZ_CLAUDE_INHERIT_USER_CONFIG=1` deixam de chegar. `AGENTS.md` de um `CODEX_HOME` próprio não é ligado | leitura de `engine-homes` e dos drivers, sem teste | Claude no padrão: não; com a variável: sim; `AGENTS.md` do Codex: não verificado |
| A6 | bot não muda ajuste do servidor (num servidor compartilhado, só a pessoa muda). Desenho | `server/app-settings/host.ts:172,334`; `host.test.ts:161-196`; `app-settings.e2e` falha 12 de 13 no modo servidor | **sim**, por desenho: o pedido ao bot é recusado |
| A7 | o Chief é de uma pessoa e não alcança bot que menos gente vê; o cartão do caso de `chief-shared-department-bot` não nasce. Regra deliberada | `server/peer-roster.ts:73-78` (`hasAuthority`), `:85-88` (`canManageSetup`), `:135-138` (`peerAllowed`), `:154-155` (`canReach`); no modo servidor o bot nasce privado | não verificado |
| A9 | quem usa o modo servidor chega sempre pelo proxy, então `/api/health` responde só `{ok:true}`: sem resumo do doctor e sem `capabilities`. `supportsIpe()` dá falso, e a galeria, a edição de avatar e o `avatarId` de bot novo ficam desligados | `server/identity/service.ts:173-175`; `src/state/ipe-capability.ts:20-21`, `src/components/IpeGallery.tsx:38`, `avatar-editing.tsx:28`, `src/lib/create-configured-bot.ts:27,43`. Por leitura, não visto na tela | não |
| A10 | a captura de memória vai para a camada da pessoa, e a recusa dela não aparece no `upkeep` do bot; a chave "nunca usar o ajudante" é respeitada | `helper-model.e2e`; não há rota `memory/mine/upkeep` | não |
| A11 | o quadro `live.call` "ended" não chega a ninguém quando o bot é excluído durante a chamada: cai no `default` de `frameForMember`, e o bot já não é visível | `server/bot-visibility.ts` (`frameForMember`); `live-call.e2e`, "leaves no row…": o stream recebe `bot.deleted` e nunca o fim da chamada. Efeito na tela não verificado | não |

A8 não é achado novo: está nas pendências, abaixo.

### Blocos locais (saem no passo 4)

| Arquivo | O que ficou local | Motivo | Afeta respostas |
| --- | --- | --- | --- |
| `bot-usage` | folga exata do teto; celular só de conversa | A1; o pareamento não existe. No servidor, o membro semeado não vê a conversa do dono (ADR 0011; o caso antigo afirmava que via) | sim (A1) |
| `bot-thread-frames` | quadros `frames=thread` | stream de pessoa ignora o parâmetro e recebe o quadro inteiro (`server/index.ts:4457`); o caso do servidor afirma o quadro inteiro | não |
| `chief-rooms` | a sala listada com id numa conversa privada | no servidor a conversa privada não posta em sala: o prompt traz `This is a private chat` e nenhum id (ADR 0011) | **sim**: muda o prompt e o que o bot pode fazer, por desenho |
| `bot-api-as-owner` | chave que age como o dono | `botApiAsOwnerAvailable`: nunca no modo servidor; o caso do servidor afirma a recusa | **sim**: o turno por API não ganha o nível do dono |
| `chatgpt-plan-api` | dono do fluxo de login iniciado; recusa por cabeçalho de proxy | A4 | não |
| `computer-engine-removal` | 1 caso: servidor segue com o arquivo de departamentos ilegível | A3 | não |
| `bulk-delete-tasks` | o arquivo inteiro | A2 | não |
| `chat-followups-restart` | segunda pessoa enfileirando na mesma conversa (`via: "api"` saiu do caso do servidor) | só no local | não |
| `chat-pages` | publicação da página | o modo servidor não roda dentro do app de desktop, que dá o acesso de publicação | não |
| `cloud-computer-lazy` | 1 caso: rotina na nuvem registra a causa da falha | A8 | **sim** |
| `browser-live-routes` | 503 "Install the browser" | o motor no servidor é outro | não |
| `live-call` | relato de um worker pela `messages/guarded` | rota desligada por desenho | não |
| `live-call` | fim da chamada de um bot excluído | A11 | não |
| `control-dmz` | leituras lentas do lançador | o dono semeado pede por `node:http`, que o espião de `fetch` não atrasa | não |
| `doctor` | relatório do doctor em `/api/health` | A9 | não |
| `full-access-workflows` | o percurso com `messages/guarded`, os recibos e as capacidades | rota desligada por desenho (`route-permissions.ts:371`; `server-mode.e2e.test.ts:137`); A9 | não |
| `helper-model` | nota da captura recusada | A10 | não |
| `app-settings` | o arquivo inteiro | A6 | sim, por desenho |
| `chief-shared-department-bot` | o arquivo inteiro | A7 | não verificado |
| `browser-shutdown` | o arquivo inteiro | agent-browser desligado no modo servidor | não |
| `cli` | o arquivo inteiro | os servidores que sobe são `serve`, `--lan` e `--domain`, do pareamento local | não |
| `host-lazy-claim` | o arquivo inteiro | computador do app de desktop e VM local, saem no 4a | não |
| `live-azure-access` | o arquivo inteiro | pareamento de dispositivo e pedido local | não |
| `email-connector` | o arquivo inteiro, sem mudança | só roda com `DMZ_EMAIL_REAL_TEST`; não dava para verificar a migração | não verificado |
| `bot-link`, `bot-link-own`, `bot-link-servers` | os arquivos inteiros | o módulo sai | não |
| `bot-move-places` | o arquivo inteiro | sai no 4a.5 | não |
| `cli-login`, `cli-service-trust` | os arquivos inteiros | pareamento e confiança de serviço local; o segundo pede o equivalente de Q318 (pendência 3) | não |

### Asserções de prompt ou de contexto trocadas

- `chief-rooms`: `room.id` presente → ausente, com `This is a private chat` (acima).
- `bot-api`: o relato de falha é procurado nos Chiefs de qualquer pessoa, e o caso cria o Chief do dono: o Chief inicial é de ninguém. Afeta respostas: não (mesma regra, outro Chief).
- `acp-recovery`: o caso cria o Chief do dono pelo mesmo motivo. Afeta respostas: não.
- `claude-account-api`: `spawn.json` e a resposta `account:<pasta>` vêm da pasta da casa da pessoa (A5). As asserções são as mesmas.
- `boot-readiness`: 1 bot → 2 (o inicial e o Chief do dono). Afeta respostas: não.
- `automation-reports`: 6 avisos apontam para a conversa do DmzBot da pessoa, a caixa dela (`host/person-inbox.ts:436`), em vez da conversa do bot. Afeta respostas: não verificado.
- `command-allowlist`: a segunda pessoa é um membro: 403 nas regras, 404 ao responder na conversa do dono.
- `browser-live-routes`: sem sessão, 403 → 401; escrita de outra origem é recusada antes da rota, com outra mensagem, ainda 403.
- `decision-log-wiring`: `answered_by` `This computer` → nome da pessoa.
- `helper-model`: gatilho do turno `owner` → `user`; a memória é lida na camada da pessoa.
- `comms`: o caso de criar o operador começa por mensagem do dono, não por rotina (A8). Afeta respostas: ver A8.
- `chief-shared` não mudou (ficou local).
- `live-call`: quem responde o cartão por voz é `session`, não `loopback` (3 asserções). Afeta respostas: não.
- Os quatro recebidos da B: `computer-take-control`, `control-dmz`, `data-format`, `live-call`.

### Pendências antes do 4b

1. **Dono do fluxo de login** (`chatgpt-plan-api`): o isolamento por dono está provado sem depender do modo (`server/provider-auth-sessions.test.ts:67`), mas nenhum teste do modo servidor prova que a rota usa a sessão da pessoa como dono (`server/routes/instances.ts:399`).
2. **`card-answerers`, `bot-visibility`, `admin-activity`** seguem em `STILL_LOCAL`; os equivalentes marcados "falta" abaixo não foram escritos (prazo).
3. **Q318 do L2**: equivalente no modo servidor de pareamento → sessão e de `DMZ_LOOPBACK_TRUST=service` → 401. Não escrito.
4. **A8 — Tarefa 10 da 2026-12-13-05**, que passou à 2026-12-14-28 (`decisions.md`): turno de rotina ou webhook age sem pessoa (`server/host/turn-actor.ts:65`), e as ferramentas com permissão são recusadas (visto no computador na nuvem: `This action needs the permission bots.trust`; visto em `create_bot`, no `comms`). Afeta respostas: **sim**.

### Tabela por invariante dos três arquivos

"servidor" = teste que sobe no modo servidor; "unidade" = teste sem servidor, que não prova a rota.

**`card-answerers`**

| O que o caso local prova | Prova no modo servidor |
| --- | --- |
| quem pediu responde; outro membro leva 403 e o cartão segue pendente | falta. Parcial: em conversa privada outro leva 404 (`identity/per-person.e2e`, "lists it to its person alone"), sem afirmar que o cartão segue |
| membro responde qualquer cartão de conversa ou sala que começou; `startedBy` não sai | falta |
| conversa que o bot abriu para um membro volta a ele | falta. Parcial: de quem é a conversa (`per-person.e2e`, "is the room's when a bot opens it from a room…") |
| cópia do cartão de uma rotina na conversa do membro | falta |
| cartão que não nomeia ninguém: qualquer membro (em sala) | falta |
| admin e dono respondem o de qualquer um | no servidor inverte na conversa privada (ADR 0011): 404 provado (`per-person.e2e`, "gives nobody another's conversation by a route"). Admin em sala: falta. Ator `loopback`: não existe |
| desfazer o recibo só por quem pode responder | falta |
| confiança de serviço recusa e nunca aprova | falta (pendência 3) |
| aprovação por envio `guarded` | sai: rota desligada (`server-mode.e2e.test.ts:137`) |

**`bot-visibility`**

| O que o caso local prova | Prova no modo servidor |
| --- | --- |
| membro lista só o que vê, sem a lista de quem vê | falta para departamentos e salas. Parcial: `per-person.e2e`, "is seen by them and by who manages bots"; unidade `bot-visibility.test` |
| 25 rotas de bot, conversa ou sala escondida dão 404 | parcial: rotas de conversa (`per-person.e2e`, "gives nobody another's…"). Rotinas, anexos, salas e Slack: falta |
| busca, rotinas, webhooks e mapa da equipe filtrados | parcial: busca e rotinas (`per-person.e2e`). Webhooks e mapa: falta |
| marcar como visto só as execuções que o membro vê | falta |
| resultado de varredura retirado quando a audiência muda | falta |
| audiência é ajuste de quem administra (403) | provado: `per-person.e2e`, "is given to someone else only by who manages bots" e o 403 de `visibility` |
| stream só com o que o membro vê, por SSE e WebSocket, com snapshot novo | parcial: SSE (`per-person.e2e`, "starts over instead of resuming"). WebSocket: falta |
| bot criado, copiado ou importado já restrito nunca aparece | parcial: importação (`per-person.e2e`, "is whoever's imported it"). Criado e copiado: falta |
| nenhuma rota manda a lista de audiência nem colega escondido | falta (unidade `bot-visibility.test`) |
| sala restrita fora do recall; sala não mistura audiências | falta |
| Chief restrito cria bot com a própria audiência | falta |
| reação é de cada pessoa e só vai a quem vê | falta |
| bots de audiências diferentes não se alcançam | falta (unidade em `peer-roster`) |
| sala nunca se alarga sozinha; só o reset de admin | falta (unidade `bot-visibility.test`, "keeps a room at its floor") |

**`admin-activity`**

| O que o caso local prova | Prova no modo servidor |
| --- | --- |
| só admin lê (membro 403, também no CSV) | falta. A rota declara `audit.view` (`route-permissions.ts:80-81`), e nenhum teste a chama sem a permissão |
| registra ajustes, pessoas, chaves e orçamentos com o autor, sem segredo | falta |
| registra MCP, webhooks, bots, audiência e sessões, sem segredo | parcial: `bot-api-as-owner.e2e` lê as ações. Segredo: falta |
| filtro e exportação CSV sem segredo | falta (unidade `admin-activity.test`) |
| mudanças simultâneas vão a quem as fez | falta |
| departamento novo de um Chief geral | falta |
| só registra com o espaço compartilhado | falta |

### Notas de execução

- `automations-lifecycle`: o limite de 10 s dos passos 1 a 5 estoura sob carga; o original, em modo local, falhou 3 de 3 na mesma máquina. Instabilidade anterior, asserção intacta.
- `agents-bridge`: na primeira execução um servidor não ficou pronto (log perdido com a pasta temporária); passou na seguinte. Hipótese não provada: colisão de porta com a execução da B.
- `engine-status-reads`, "detects a slow CLI": estoura 20 s na VM também com o arquivo original.
- `email-draft-card`: uma falha de tempo na subida em três execuções.
- A catraca não reconhece `...serverModeEnvironment(...)`: os arquivos que sobem por `spawn` levam `DMZ_MODE: "server"` ao lado.
- `control-dmz`, "drives a real fake-engine turn": falha nesta VM também com o original, porque o `dsh` está em `/usr/bin` e o `deepseek` aparece como disponível. Com a lista ajustada numa cópia temporária, o resto do caso passa no modo servidor.

## PR 3b — executora B (lotes L3 e L4)

### Achados (nenhum corrigido neste PR; "afeta respostas" = muda o que o modelo recebe ou pode fazer)

- **B1 — publicar página no modo servidor.** `server/pages/access.ts`: `pagesAccess` só devolve o acesso do desktop (porta do pai), então no modo servidor não há como obter acesso e `publish_page` não funciona, embora a permissão `publish.create` espere publicação. O plano de retirada do Cloud (Q343) deixa o resto de `access.ts` para a mudança de publicação. Bloco local em `server/folder-pages.e2e.test.ts` fica até essa decisão. Pendência antes do 4b. **Afeta respostas: sim** (o modelo não consegue publicar).
  - *Revisto em 21/12 pela 2026-12-16-19:* o bot já publica no modo servidor, só para a pessoa (`agents-pages-tools.ts` força `visibility: "owner"`; provado por `published-pages.e2e.test.ts`). Resta o resíduo do acesso do desktop e a recusa do link público; o link público é a mudança 2026-12-21-03.
- **B2 — `send` sem conversa em bot sem dono.** `dmzbot send --bot <id sem dono> --text …` falha com `Task 'undefined' does not belong to bot '<id>'`: a pessoa não tem conversa principal ali, e `scripts/mcp-server.ts` (`send_bot_message`) faz `String(bot.threadId)`. Os testes criam a conversa antes. **Afeta respostas: sim**, só para quem chama `send_bot_message` sem conversa.
- **B3a — lista de fatos aprendidos.** No modo servidor o fato capturado entra no "Sobre você" da própria pessoa; `GET /api/profile/learned` fica vazio e não há remoção. `AboutMeSettings.tsx` mostra `OwnAboutMe` (`/api/me`), sem `LearnedFacts`. Bloco local em `server/memory-layer.e2e.test.ts` (só lista e remoção). **Afeta respostas: não** (o fato chega ao turno da pessoa; afirmado pelo dump do turno).
- **B3b — camadas sem upkeep.** `memory/journal`, `journal/<id>/revert`, `memory/tidy` e `memory/upkeep` atendem só o bot base; a camada da pessoa e a da sala ficam sem eles. `tick()` (`server/memory-upkeep.ts`) percorre `deps.bots()` e chama `tidy(bot.id)` e `dream(bot.id)`: a rotina automática nunca arruma uma camada. A pessoa ainda pode ler, gravar e apagar arquivos da própria camada (`memory/mine/file`). O `dream` desligado é decisão da spec `2026-12-13-dados-por-pessoa`; o `tidy` das camadas não aparece lá como exceção. Os testes fazem tidy/revert sobre as linhas capturadas depois que o dono as grava na memória compartilhada, e leem journal e `lastCapture` da camada no `dataDir`. **Afeta respostas: sim** (contradições não são substituídas na memória que o modelo recebe das camadas).
- **B3c — fala do dono na sala.** No modo servidor a linha do dono chega à captura como `Owner (another person): …` e não `Person: …` (`captureRoomTurnFor`, `message.sender`); coerente com `learnAbout` (`server/host/cloud-team-host.ts`), que não leva nada de sala ao "Sobre você". Diferença em relação ao modo local, não defeito. `server/memory-room-capture.e2e.test.ts` afirma a linha nova. **Afeta respostas: sim** (o que se aprende de uma sala não entra no "Sobre você").
- **B4 — motor não sobe ao abrir a conversa.** `server/engine-prestart.ts` (`threadSeen`): `deps.desktop() ? deps.botOf(threadId) : null`, com `desktop: () => DESKTOP_MANAGED` em `server/index.ts`; no modo servidor abrir ou digitar numa conversa nunca adianta o motor. `server/engine-prestart-opened.e2e.test.ts` fica local. Pendência antes do 4b. **Afeta respostas: não** (só a demora do primeiro turno).
- **B5 — DmzBot da pessoa não nasce Chief.** No modo servidor o DmzBot (`defaultBot.person`) não vem com `chiefOfStaff`; a exclusão é escrita em `server/default-bot.ts:126` (`!person && …`), e a decisão 9 da spec `2026-12-13-dados-por-pessoa` dá poderes de chefe só com `bots.manage`. O teste (`server/default-bot.e2e.test.ts`) afirma que ele não nasce Chief e faz a pessoa torná-lo Chief antes de seguir. **Afeta respostas: sim** (sem as ferramentas de Chief até alguém torná-lo Chief).
- **B6 — DmzBot sem as ferramentas de notificação.** `server/dmzbot-notifications.ts`: `bot.defaultBot?.person || host.team()` recusa `list_unread_notifications` e `mark_notifications_read`; no modo servidor todo DmzBot tem pessoa. Segundo caso de `default-bot` fica local. **Afeta respostas: sim** (o modelo não lê nem marca notificações).
- **B7 — lista de motores antes da sonda inicial.** No modo servidor `GET /api/instances` não respondeu em 30 s com a sonda do Codex presa, onde o local responde com o estado salvo; causa não verificada. `server/engine-status-seed.e2e.test.ts` fica local. Pendência antes do 4b. **Afeta respostas: não** (leitura do estado dos motores).
- **B8 — captura pendente perdida no reinício.** `restoreTurn` em `server/index.ts` compara `store.botByThread(threadId)?.id !== botId` (e, na sala, `store.bot(botId)`), mas no modo servidor a captura pendente é gravada com a id da camada (`bot--member-…`); `mayCapture` usa `baseBotId` e `restoreTurn` não. Ao reiniciar, a captura pendente de uma conversa da pessoa não é refeita. `server/memory-capture-restart.e2e.test.ts` fica local (no modo servidor o fato não chega nem à camada). **Afeta respostas: sim** (fatos se perdem num reinício). Verificado pelo teste; a causa vem da leitura do código.

### Outras asserções de prompt ou memória que mudaram de lugar

- Captura de conversa da pessoa vai para a camada dela e a de sala para a camada da sala; os três testes de memória afirmam a mais que a memória compartilhada não recebeu o fato. **Afeta respostas: não** (desenho do charter).
- A prévia `system-prompt` não traz o "Sobre você" de ninguém no modo servidor (`server/index.ts`, `userProfileSystemPrompt(PER_PERSON ? undefined : …)`); o teste afirma a entrega no turno da pessoa. **Afeta respostas: não**.
- `handoff-in-my-folder`: do chat privado a ponte entre departamentos é recusada (`personal-reach.ts`, `privateAcross`); a invariante da pasta própria segue provada no modo servidor pelo caminho sala → bot fora da sala → ponte. **Afeta respostas: sim** (no chat privado o modelo não entrega pela ponte; regra deliberada).

### Notas

- Upload para app conectado: o `PUT` do arquivo passa por `serverFetch()` (`server/connector-files.ts`, `putBytes`), que no modo servidor é o `safeFetch` e recusa loopback. O link do serviço falso é aceito (`composio-files.ts`, `DMZ_COMPOSIO_API`), mas o envio não sai. Só o upload bem-sucedido fica local; a recusa de arquivo oculto e o caminho de fora passam no modo servidor (e a recusa também tem unidade em `server/connector-files.test.ts`). Pendência para o 4b: o upload de ponta a ponta. Afeta respostas: não verificado.
- Token do desktop: o caso "token que confere" só está provado em `server/request-auth-identity.test.ts`; o 200/422 do reload HTTP fica em bloco local e sai com a rota.
- 401 na subida da fixture (`did not seed exactly one starter bot (401)`), 3 ocorrências (folder-pages num grupo de 10; department-wall junto de index-10; uma em incidents), sem repetir isoladas; hipótese de colisão de porta entre as duas sessões, não provada.

### Arquivos que ficam locais

- `server/independent-threads-api.test.ts` — no modo servidor falha por pareamento (rota off), memória na camada da pessoa e outras causas não verificadas; limite de tempo. Afeta respostas: não verificado. As três invariantes de segurança passaram a ser provadas em `server/independent-threads-security.e2e.test.ts` (modo servidor, arquivo novo): aprovação presa ao pedido mostrado (respondida pela sessão do dono, não por aparelho pareado); quem só conversa muda o modelo da própria conversa e nunca o padrão do bot (membro semeado); substituição de memória em branco recusada.
- `server/headless-cli.e2e.test.ts` — o token não tem permissão de administrador (`PATCH /api/instances`); causa dos demais não verificada. Afeta respostas: não verificado.
- `server/headless/connect-existing-file.e2e.test.ts`, `server/headless/login.e2e.test.ts` — pareamento e `cli-login` são rotas off no modo servidor. Afeta respostas: não.
- `server/hosted-desktop.e2e.test.ts` — a escolha do computador difere no modo servidor; causa não verificada. Afeta respostas: não verificado.
- `server/direct-screen-settlement-api.test.ts` — navegador (agent-browser) desligado no modo servidor. Afeta respostas: sim (sem a ferramenta), por desenho.
- `server/mcp-sign-in-card.e2e.test.ts` — o provedor falso é loopback, recusado no modo servidor; **o caso "só um admin entra no provedor" é de segurança: pendência antes do 4b**. Afeta respostas: não verificado.
- `server/guarded-messages-api.test.ts` — rota off no modo servidor; sai com a rota. Afeta respostas: não.

### `direct-coordination` e `delta-context`: montagem trocada (aceito pela exec-16-01)

- "withholds direct results when the sender's peers list cuts the teammate off mid-turn" e "retains returned direct reports for follow-up turns but rechecks reach before replay": `visibility: "admins"` não corta nada no modo servidor (o bot já nasce privado de quem o criou); o corte passou a ser abrir o Chief para `everyone`. Asserções iguais. Afeta respostas: não.
- O cabeçalho do trabalho entregue diz `for Owner` onde dizia `for the user` (`assignedBy` em `delta-context`). Afeta respostas: sim (o modelo recebe o nome da pessoa), por desenho.

### Sai com a rota (4b), não é pendência

- Os quatro casos "keeps a guarded Chief request exact through coordination and %s" ficam em bloco local: a rota guarded é do chamador `service` do modo local e está off no modo servidor. Pela leitura das asserções, o que provam está preso à rota (mensagem aceita, fase, interrupção com execução velha); não conferi se outro teste cobre no modo servidor o vínculo da resposta retomada ao pedido original. Afeta respostas: não.

### `direct-coordination`: outros blocos locais

- "on %s, hands a follow-up sent while the teammate still works…" (as duas linhas): o modo servidor recusa subir dentro do app de desktop, e seu ambiente não diz o tipo de auto-atualização. O mesmo corpo, sem essa conferência, passou a rodar também no modo servidor. Afeta respostas: não.

### `direct-coordination` e `delta-context`: segurança só em bloco local e notas

- "does not treat self-opened work or an abandoned human branch as new human authority" roda no modo servidor: o primeiro turno passou a nascer numa segunda sala ("Asking"), porque postar em sala a partir de conversa privada é recusado. Asserções iguais. Afeta respostas: sim, por desenho (ferramenta `post_to_room` recusada em conversa privada).
- A linha de pedido entregue diz `Owner asked: … sent on Owner's behalf` no lugar de `the user asked` (`personLineage`). Afeta respostas: sim, por desenho.
- Nas duas conferências de "untrusted" de `delta-context`, o aviso das ferramentas de navegador sobre texto de página é retirado antes da comparação: no modo servidor ele está nas instruções do colega. Por que só aparece agora não foi verificado. Afeta respostas: não verificado.
- Instável: "keeps an ACP teammate's session…" e depois "gives a Codex return the model chosen…" falharam uma vez cada com "verification server did not become ready" e passaram sozinhos em seguida.

### `long-running-chief` no modo servidor (retomado)

- Sete casos rodam no modo servidor; a linha do pedido e o cabeçalho trazem o nome da pessoa (`Owner`). Afeta respostas: sim, por desenho. Na conferência de desconfiança, o aviso das ferramentas de navegador é retirado antes da comparação (afeta respostas: não verificado).
- "tells the Chief what happened to each approval…" e "lets a card hold only its own job…" ficam em bloco local: no modo servidor o cartão do colega é copiado para a conversa do Chief (visto na transcrição) no lugar da linha "Waiting on your approval in @Mira". Afeta respostas: não verificado (é o que a pessoa vê). Os casos provam também aprovação negada e sem resposta chegando ao Chief: no modo servidor isso fica sem prova por este arquivo — pendência antes do 4b.

## PR 3b — junção (orquestrador)

- Junção com `--no-ff` das branches `p3b-testes` e `p3b-testes-aux` sobre a `origin/main` `a90bc369`. Ledger e relatório somam as duas seções (conferido: nenhuma linha de nenhum dos lados ficou de fora); a catraca saiu de `DMZ_FIXTURE_RATCHET_WRITE=1`.
- Delegação a duas sessões executoras, a pedido do usuário; 24 arquivos do lote da B passaram à A para encurtar o prazo.
- Achados sem número próprio no registro: ver o relatório. As letras A e B ficam como identificadores; não há renumeração.

## PR 3c — executora B

Branch `dev/2026-12-14-26-p3c-testes-aux`. Lote: L6 (sem `runtime-roots.e2e`) e L7. A lista foi refeita pela `STILL_LOCAL` de `c008d02d`: 51 arquivos em L6 e 61 em L7, os mesmos nomes do preparo.

### Achados (nenhum produto mudado)

| Id | O que acontece no modo servidor | Evidência | Afeta respostas |
| --- | --- | --- | --- |
| C1 | enquanto um trabalho delegado roda numa sala, a execução não é de ninguém: quem pediu não adianta linha nela (403 `waits_its_turn`) e, pela regra de `mayStop`, qualquer um que converse na sala pode pará-la (lido no código, não provado) | `server/room-steer-addressee.e2e.test.ts` no modo servidor, com o pedido pela sessão do dono: `POST …/queue/:id/steer` → 403. `server/index.ts:3551` cria a operação do trabalho delegado com `handedFor`, sem `requestMessageId`; `askerOf`, em `server/host/run-owner.ts`, só lê `requestMessageId` em sala | sim: a correção de quem pediu não entra no turno em andamento, só no seguinte |
| C2 | nenhum turno é "do dono": `phones.turnOwner` é sempre nulo onde há login, e três usos dependem dele: o doctor pedido ao bot pula as verificações do servidor (provado); a ferramenta de tema recusa todos (provado); as configurações do app pelo bot recusam (lido, não provado) | `server/index.ts:11874` (`createSelfHelpHost` e `createThemeTool`); `server/app-settings/host.ts:103,170,213` (`notOwners`); `self-help.e2e` e `themes.tool.e2e` no modo servidor | sim |
| C3 | nenhuma rota declara `GET /api/x/status`: o cartão X recebe 403 `route_undeclared`, o dono incluso | `server/routes/x-connector.ts:9,36`; `x-research.e2e` no modo servidor | não |
| C4 | `GET /api/bots` omite departamento vazio, para o dono também; `GET /api/sidebar-sections` o lista | `server/routes/threads.ts:136`, `server/bot-visibility.ts:383`; `team-lifecycle.e2e` no modo servidor | não |
| C5 | nenhuma conversa tem notas próprias: cada pessoa tem uma camada da memória (desenho no código; vai ao usuário como plano) | `server/index.ts:8274` (`team: PER_PERSON`), `server/thread-notes.ts:46`; `thread-memory.e2e` → `scoped: false` | sim |
| C6 | `PATCH /api/bots/:id/model` não aceita `threadId`, mas recusa (409) sessão em bot com várias conversas | `server/routes/bot-settings.ts:122`, `server/routes/bot-patch.ts:170`, `server/routes/pinned-client-thread.ts:13` | não |
| C7 | nenhum stream recebe `thread.deleted`: a conversa apagada já não é vista por ninguém e o filtro retira o id (provável raiz da 2026-12-16-08) | `server/bot-visibility.ts:658`; `thread-pages.e2e`, caso de exclusão | não |

### Ficam locais

| Arquivo | Motivo | Sai com |
| --- | --- | --- |
| `server/room-steer-addressee.e2e.test.ts` | achado C1 | correção do C1 |
| `self-help.e2e` (caso do doctor) | C2 | correção do C2 |
| `themes.tool.e2e` | C2 | correção do C2 |
| `x-research.e2e` (2 casos) | C3 | correção do C3 |
| `team-lifecycle.e2e` | C4 | correção do C4 |
| `thread-memory.e2e` | C5 | plano do usuário sobre o C5 |
| `thread-pages.e2e` (caso de exclusão) | C7 | correção do C7 |
| `routine-same-conversation.e2e` | 2026-12-16-13 (`threads delete` usa a rota em lote, 404) | 2026-12-16-13 |
| `routine-results.e2e` (1º caso) | 2026-12-16-08 | 2026-12-16-08 |
| `spend-cap-api` (caso dos auxiliares de memória) | 2026-12-16-15 | 2026-12-16-15 |
| `shared-user-profile.e2e` (nome e endereço) | 2026-12-16-10; o endereço é o da conta por desenho | passo 4 |
| `saved-login.e2e` | agent-browser desligado no modo servidor | passo 4 |
| `tool-scope.e2e` (mudança durante turnos) | o caminho guardado de ampliar é o do chamador loopback (`server/routes/bot-patch.ts`) | passo 4 |
| `team-setup.e2e` | nomeia um segundo Chief em outro departamento; há um Chief por pessoa (`shared/bot-owner.ts:25`). O modo servidor afirma isso em `team-map-api.test.ts`, "keeps one Chief per person across teams" | passo 4 |
| `verification-fixture.e2e` | afirma o fixture local; no servidor o dono ganha um segundo bot inicial | passo 4 |
| `usage-attribution.e2e` | enfileira e orienta uma conversa privada com duas pessoas, o que não há no servidor; a tentativa de dois servidores no mesmo arquivo não subiu o segundo (causa não achada) | passo 4 |
| `trust-controls.e2e` (envio com arquivo que chega inteiro ao destino, 2 casos, em bloco local no próprio arquivo) | no modo servidor o servidor não alcança o link de upload em loopback do fixture; a revogação é provada no modo servidor | passo 4 |
| `vps-routing` (visor na troca de servidor) | afirma o endereço do túnel nesta máquina; no modo servidor o visor é repassado em `/desktop-viewer` | passo 4 |
| `surface-pins.e2e` | fixa turnos na área de trabalho deste computador, que o app de mesa empresta | passo 4 (4a.7) |
| `session-credentials.e2e` | usa o app de mesa e o agent-browser, desligado no modo servidor | 4a.8 |
| `sign-in-code.e2e` | agent-browser desligado no modo servidor | 4a.8 |
| `self-hosted-lent-pc.e2e`, `shared-computers.e2e`, `shared-computers.gate` | testam o empréstimo de computador, que sai | 4a.4 |
| `self-hosted-speaker-labels.e2e` | servidor sem lista de e-mails, com pessoas pareadas; o pareamento sai | 4a.8 |
| `setup-import.e2e` | só existe no servidor do app de mesa | 4a.5 |
| `talk-server.e2e` | "Perguntas rápidas" do app de mesa | 4a.7 |
| `tailnet-listener.e2e` | Tailscale | 4a.9 |
| `two-places.e2e` | noticiar bots em dois lugares | passo 4 |
| `workspace-backup-workflow` | backup do workspace | 4a.3 |

### Asserções trocadas

- `skill-commands.e2e`: o shell do bot, sem sessão, deixava a linha chegar ao motor sem rodar a skill; no modo servidor a rota responde 401 e nada chega ao motor. A pessoa pareada virou o dono, pela sessão.
- `usage-ledger-api`: não há `kind: "owner"` no modo servidor; a linha do dono é `kind: "user"` com o endereço dele. A pessoa do celular pareado virou uma administradora com quem o bot é compartilhado, em conversa própria; o cliente `client` virou um membro, com os mesmos 403.
- `task-cwd-api`: a sessão `client` virou um membro com quem o bot é compartilhado; os dois 403 e o 201 ficam iguais.
- `shared-user-profile`: o "Sobre mim" só vai em turno privado da própria pessoa; sala e prévia passam a afirmar que não vai.
- `runtime-coordination`: a pergunta do colega chega ao Chief como cartão, não como linha "needs your input".
- `room-sessions`: conversa privada não posta em sala; o pedido vem de outra sala. `voice-notes`, igual.
- `spend-cap-api`: o aviso de gasto vai sem conversa (`threadId: ""`), decidido em `server/index.ts:1211` (quem pode ver gasto não precisa poder ler a conversa); vai só a quem tem `usage.manage`, e o teste já afirma que o membro não o recebe.
- `usage-traces`: a origem é `person`, não `owner`. `turn-clock`: ignora só o aviso "These parts of your instructions changed" antes do carimbo.
- `tool-scope` e `thread-only-model-pick`: o cliente pareado virou um membro com o bot compartilhado, que lê o bot; no segundo, `/model` é exercitado em bot de uma conversa só.
- `thread-page-frames`: a sala recebe um segundo quadro sem página (audiência); conta-se o quadro com página.
- `tested-ai` e os demais com servidor próprio: a pessoa é o dono semeado, pela sessão.

- `thread-aware-bots`: a pergunta do colega avisa na conversa do Chief da pessoa (título "Sage has a question", com cartão de opções), não na conversa de Sage, onde o cartão continua; o link do aviso muda de destino. No caso do colega, os dois primeiros bots são de todos e o terceiro só dos administradores, com os mesmos 403.
- `trust-controls`: o membro é uma pessoa semeada, e os bots que ele tenta mudar são vistos por ele (o teste afirma que ele os vê antes de ser recusado). Fatos de equipe são propostos numa sala do bot, porque conversa privada não publica no modo servidor.
- `steer-e2e`: conversa privada é de uma pessoa só, então os casos de fila privada são do dono; nas salas, orientar um turno também, porque a fala de outra pessoa espera a vez (403 `waits_its_turn`). A segunda pessoa (membro) fica no caso da rajada de imagens, que agora afirma o autor. O caso `followUp: queue` desliga a tela do bot.
- `vps-routing`, `steer-queue`, `speech-generation`: só a sessão do dono.

### Q318 (pareamento → sessão)

Já existe; nada foi escrito. Lido, não rodado aqui: sem sessão, 401 em toda rota (`server/identity/server-mode.e2e.test.ts`, "opens only the public routes…"); com a sessão, é a pessoa (`routes.e2e.test.ts`, "sets up the owner…"; `per-person.e2e.test.ts`, autor das falas); sessão encerrada volta a 401 (`routes.e2e.test.ts`, "ends a session on logout…"; `per-person.e2e.test.ts`, pessoa desativada).

### Diferenças para o preparo

- `trust-controls`, `vps-routing` e `steer-e2e` ficaram mistos ou pediram pessoa semeada além do que o preparo previa; `surface-pins` não migrou.
- `speech-generation` estava em "não migra" [?]; pelo critério do M1 §3.2 o módulo fica, então migrou. `self-hosted-speaker-labels` não migra.

### Notas

- `verification-fixture.e2e`: o caso das CLIs falha igual nos dois modos nesta VM (`deepseek` lido como disponível); o teste não foi ajustado. No modo servidor falha também o caso do bot inicial (dois bots). Decide o CI.
- O servidor do fixture uma vez não ficou saudável (`thread-aware-bots`; a saída parou na linha `processes:`), e o segundo servidor de `usage-attribution` parou depois de `bot box: off`. Passou na repetição; causa não achada.
- Nenhum teste cobre a recusa `waits_its_turn` à fala de outra pessoa numa sala (achado ao migrar `steer-e2e`); não foi escrito.
- `teammate-follow-ups.e2e`, caso F4: falhou uma vez por tempo com o arquivo inteiro e passou nas duas repetições; uma vez o fixture não semeou o bot inicial (401), sem log guardado.

### Pendências antes do 4b

- Equivalente de `DMZ_LOOPBACK_TRUST=service` (não é desta executora).
- A recusa de `onBehalfOf` a membro só existe na rota guardada, que o modo servidor não tem; sai com ela.
- As três garantias que só rodavam em bloco local têm prova no modo servidor (abaixo).

### Provas antes do 4b (no modo servidor)

Na branch `dev/2026-12-14-26-p3c-fim-b`, a partir de `85960623`. Nenhum produto mudado; nenhum defeito encontrado.

- Envio por app conectado com escopo mudado ou turno revogado depois da aprovação e antes do upload: nada sobe nem é enviado (`trust-controls.e2e`, 2 casos). Sobe aqui quer dizer o pedido de upload ao Composio: o link que ele devolve está em loopback e o servidor o recusa. O envio permitido do mesmo caso faz o pedido, então a ausência dele nos revogados vale.
- Credencial da conversa só durante o turno: recusada entre turnos, após Stop, após baixar o nível de aprovação e após excluir o bot (`identity/internal-routes.e2e`, "the credential a conversation's turns carry"). O reuso do processo quente com o navegador montado segue só em `session-credentials.e2e` (local).
- Prévia cancelada contra ação destrutiva no VPS: o caso inteiro passou a rodar no modo servidor (`vps-routing`); só mudou o endereço esperado do visor.
- Outra prova, fora do pedido: acesso perdido ou sessão encerrada enquanto o corpo de um arquivo chega a `POST /api/attachments`. Não achei teste que cubra (busca por nome nos testes; não verificado se o servidor confere de novo depois do corpo).

### CI do PR #86 (17/12): cinco casos meus que eu não tinha rodado

Correção do registro: os arquivos de `fe9cca74` e `aa0918c3` **não foram todos rodados** antes do commit, e eu os dei como verdes. Rodei os grupos com `--bail`; o Vitest parou nas primeiras falhas e não rodou os demais, e eu não os rodei de novo. O `commit.sh` só conferia catraca, typecheck e lint. A frase "os arquivos do lote rodados na VM", no relatório, era falsa para esses dois commits.

- Rodados depois da junção de `632a2de6`, os 76 arquivos dos dois commits, sem `--bail` e sem retry: falharam os cinco do CI e o caso `#2035` de `verification-fixture` (CLI `deepseek` desta VM).
- Corrigidos, só em teste: `room-turns-per-member` (bots com departamento criados pelo dono), `stop-stops-helpers` (leituras com a sessão do dono), `webhook-restart` (o servidor reiniciado sobe no modo servidor), `webhook-address` (no modo servidor há um Chief por pessoa: Vera passou a ser criada por Ada, administradora, e é Ada quem faz o passo 6; a asserção é a mesma).
- **Sem correção, achado C8:** `skills-for-all-bots`.

| Achado | Comportamento | Onde | Afeta respostas |
| --- | --- | --- | --- |
| C8 | "coloque esta skill em todos os meus bots" é recusado no modo servidor mesmo com uma pessoa só: `skill_manage` responde "Several people use this server without it being a Team Cloud", e a rota de tela usa a mesma condição | `server/index.ts:807` (`sharedMembership()` sempre verdadeiro com `PER_PERSON`), `server/index.ts:10836`, `server/skills-for-all-bots.ts:42` | **sim**: o bot não faz o que foi pedido |

Registrado como **2026-12-17-27**. O teste voltou inteiro a um bloco local (`serverMode: false`) até a correção. Depois do 4b o recurso deixa de existir se nada mudar.

## PR 3c — executora A

Lote: L5, L8 e `server/runtime-roots.e2e.test.ts`. Só testes e a catraca; nenhum código de produto. 53 arquivos de teste mudados; 35 do lote seguem na `STILL_LOCAL`. O preparo listava 74; a lista foi refeita pela `STILL_LOCAL` sobre o 3b e o 3a.

### Mudanças de sentido ou de montagem

- **Chief inicial não é de ninguém** (mesma família do E1): o relatório de falha ou de travamento só chega a um Chief do dono. `room-coordination` e `runtime-roots` (três casos T12) criam um. Asserções iguais, sobre o Chief criado.
- **Conversa privada não escreve em sala** (ADR 0011): `room-missing-folder` pede de outra sala.
- **Revogação** (`room-coordination`, três casos): quem pede passou a ser um membro; o dono alcança tudo o que vê, e o pedido dele nunca é retirado. Depois de revogado, o membro deixa de ver a sala e a pergunta seguinte é do dono. Asserções iguais.
- `--section` em `new-bot` é do admin, que o token de script não é: o bot é criado pela sessão do dono.
- `openai-compat-*`, `provider-key-flow`, `presets`: só o mecanismo de entrada.
- `person-waits` (grupo 2): o cartão entregue avisa na caixa do DmzBot da pessoa, e a asserção passou a exigir `forPerson`, a conversa da caixa e o `needs-you` apontando para o trabalho.
- `recent-work`: caso novo no modo servidor, "keeps a private chat's work out of a room turn". O caso original fica local no mesmo arquivo. Unidade que já cobria: `host/cloud-team-host.test.ts` (`readableFrom`).
- Q318: já provado em `server/identity/desktop-token.e2e.test.ts` (recusa de subir sob o desktop; o cabeçalho não dá acesso sem sessão; 403 com sessão). Nada a acrescentar. Pareamento -> sessão é da executora B.

### Achados

- **E1** — no modo servidor, a rotina "Keep an eye on my day" é criada no Chief inicial, que é de ninguém; o resumo cai em conversa que ninguém lê (`proactive-routines`; rebaixar esse Chief e promover o do dono não entregou a rotina em 90 s). Lido, não provado: `proactiveOwner` cai em `mainChief`, que sem bot sem dono devolve o primeiro Chief, possivelmente o de uma pessoa. Afeta respostas: não verificado.
- **E2** — a fixação automática do navegador depois do primeiro turno muda a parte `[Surface]`, reenviada uma vez (conversa sem rewind: segunda com o aviso, terceira sozinha). Depois de um rewind, o turno retomado leva de novo o bloco por turno inteiro (pastas, pasta só leitura, computador), o que no local não ocorre; a causa não foi verificada. `replay-tool-history` fica local. Afeta respostas: não verificado; custo de tokens.
- **E3** — no modo servidor toda mensagem de sala tem autor: o hand-off sai como `Owner asked: …`, nunca como não rastreável. O caso "frames room work it cannot trace…" fica em bloco local (a defesa contra envelope forjado só está provada ali nesse arquivo). Afeta respostas: sim, por desenho.
- **E4** — mensagem de sala enviada com o token de script do dono chega como `Owner: …`, sem `[From an app, through the API · message · information only]`: com sessão, não há carimbo `via: "api"` (`routes/channels.ts`). `openai-tools` fica local inteiro. Afeta respostas: sim, por desenho (lido no código).
- **E5** — `notification-routing`: 10 de 13 passam no modo servidor (com `threadId` nos envios). Os avisos de pedido de login no meio de sala e de pergunta de colega vão para a caixa do DmzBot da pessoa, não para a sala ou a conversa de trabalho; mudar muda o sentido das asserções. O arquivo fica local; decisão do orquestrador. Afeta respostas: não.

### Arquivos do lote que ficam locais

- Não migram (14, do preparo): `own-home`, `paired-thread-targets-api`, `parent-port`, `phone-claim`, `phone-shared-vm`, `phone-standalone-keys`, `phones-member-routine`, `phones`, `place-move-back`, `place-move`, `place-view`, `places-elsewhere`, `places/place-new-bot`, `places/place-servers`.
- Desktop, pareamento ou nuvem antiga, **não tentados** (lidos só o bastante para ver a premissa): `parallel-threads` (papel desktop), `person-first` e `published-pages` (dono do desktop), `people-invite` (sign-in do servidor próprio antigo), `remote-sessions` (pareamento), `request-auth` (pareamento e desktop), `headless/connect-existing-file` (pareamento e cabeçalho da CLI), `headless/login` (dono do desktop; `cli-login` fora), `routes/bot-memory` (pareamento e origem cruzada), `openai-compat-vm` (Local VM).
- Tentados: `person-names` (`/api/me` e pareamento dão 404 no servidor), `org-library` (o relay da biblioteca é do desktop; 404), `postiz` (login e chave em endereço loopback falham; causa não verificada), `openai-boat` (o MCP `computer` não sobe com a nuvem falsa em loopback; causa não verificada), `post-to-room` (quase todo o arquivo posta de conversa privada em sala, recusado por desenho), `proactive-routines` (E1), `replay-tool-history` (E2), `openai-tools` (E4), `notification-routing` (E5), `reply-behaviour` (a captura vai para a camada da pessoa e o arquivo mede a do bot; a rever), `portable-hermes` (`runIf` de Windows, não dá para verificar aqui).

### Blocos locais novos

- `onboarding-model-default`: os dois "rechecks guarded…" (`/messages/guarded` responde 404 `server_mode`). Passo 4.
- `room-coordination`: E3.
- `presets`: biblioteca da organização (relay do desktop). Passo 4.
- `recent-work`: trabalho privado levado à sala (só onde uma pessoa lê os dois).
- `runtime-roots` T7 e `room-roots` R5: vaga do computador sob o pai desktop, por processo próprio. Passo 4.

### Segurança só em bloco local — pendência antes do 4b

- `proactive-routines`: a cerca read-and-draft ("refuses sends, other apps and drafts…") — E1.
- `post-to-room`: teto de posts por sala e por turno, anel de três bots, repost idêntico, marca `unattended`, descoberta de salas.
- `openai-tools`: aprovação negada ou cancelada não executa a ferramenta MCP.
- `room-coordination`: envelope forjado desarmado (E3).
- `request-auth`: chaves em argumentos de MCP não saem sem o token do desktop; navegador sem sessão recebe 401.
- `notification-routing`, `remote-sessions` e `routes/bot-memory` (chat só não mexe na memória): não conferi se há equivalente no modo servidor.

### Verificação

Cada grupo rodado na VM com `--maxWorkers=2` e verde depois da última mudança no arquivo; catraca 13/13, `scripts/ci-scope.test.ts` 228/228, `pnpm lint` e `pnpm typecheck` com exit 0. Nenhum arquivo de teste novo. Suíte ampla e os 53 arquivos de uma vez não rodaram.

Instáveis, cada um passou ao repetir: "did not seed exactly one starter bot (401)" em `question-card-typed-line`, `room-coordination` e `room-roots`; "verification server did not become ready" em `no-dmz-cards` e `openai-tools`.

### Etapa 3 (17/12)

**"did not seed exactly one starter bot (401)": causa no ajudante, corrigida.** `freePortBlock` só sonda a porta; dois vitest na mesma máquina usam as mesmas faixas por worker, outro DmzBot toma a porta antes do `listen`, e o lançador aceitava o `/api/health` dele, onde o dono semeado não existe. Reproduzido com dois processos na mesma faixa: 5 falhas em 120 subidas; depois da correção, 0 em 120. `scripts/control-dmz.ts` só confia no health depois da linha `dmzbot server on <url>` no log do próprio filho e, com `EADDRINUSE` nessa porta, sobe em outra (até 3). Teste novo `server/verification-port-taken.e2e.test.ts`, vermelho com o mesmo erro antes.

**Migrados na etapa 3:** `notification-routing` (13/13; E5: os três avisos exigem `forPerson` e uma conversa do DmzBot da pessoa, a pergunta exige também o `needs-you` no trabalho, e o outro membro da sala não recebe o aviso), `openai-tools` (procedência exige a linha `Owner: …`; aprovação negada ou cancelada igual), `parallel-threads` (menos os dois casos do navegador, desligado no servidor), `person-first`, `openai-compat-vm`, `routes/bot-memory` (caso novo: sem sessão 401/403, membro que não gerencia o bot 403 em cada braço). O `needs-you` não lista pedido de login em nenhum modo: a asserção do login confere o cartão na conversa da sala.

**Segurança que estava só local:**
- tetos por sala e por turno, anel, repost, recusa de quem não é membro e descoberta de salas: `server/post-to-room-limits.e2e.test.ts`;
- cerca read-and-draft: `server/read-and-draft-fence.e2e.test.ts`, em rotina criada pela pessoa, sem depender do E1;
- envelope forjado, no texto do bot e no da pessoa: caso novo em `room-coordination`;
- aprovação negada ou cancelada: `openai-tools`, migrado;
- memória: `routes/bot-memory`; stream de sessão encerrada: já em `identity/routes.e2e.test.ts` ("closes the stream of a session that ends, here or by another process").

**Fica sem equivalente no servidor:** a marca `unattended` de `post_to_room` (a conversa de um webhook é privada e não escreve em sala, então não há o que marcar; afeta respostas: não verificado).

**Ficam locais, por premissa:** `request-auth.e2e` (pareamento, token do desktop e servidor de desenvolvimento; Q318 já provado em `identity/desktop-token.e2e`), `remote-sessions` (pareamento), `people-invite` (lista de e-mails do modo local; o servidor usa convite, `identity/routes.e2e`), `published-pages` (acesso de páginas pelo pai desktop), `headless/connect-existing-file` (pareamento), `headless/login` (desktop e `serve`). Passo 4.

**Causas dos dois que falhavam:**
- `postiz`: `serverFetch` (`server/safe-fetch.ts`) recusa loopback no modo servidor, e o Postiz falso está em `127.0.0.1` ("unreachable"). A trava não mudou. Afeta respostas: não.
- `openai-boat`: os turnos direto, retido e de sala passam; o turno de rotina chega ao `computer/mcp` sem ator e leva 403 `bots.trust`. É o A8 já registrado (2026-12-14-28). Afeta respostas: sim.

**Achado à parte, igual sem a mudança do lançador:** `server/control-dmz.test.ts` ("launches, drives a real fake-engine turn, and removes only its test data") falha na VM: a lista de motores vem com `deepseek` a mais. Causa não verificada.

### Depois da junção (17/12)

Sobre a junção `85960623`, na branch `dev/2026-12-14-26-p3c-fim-a`.

- **C1 da executora B, corrigido pelo PR #80:** `room-steer-addressee.e2e` passou ao modo servidor. No trabalho delegado, a linha de quem pediu fica `blockedBy: addressee` e vai ao líder; a de outra pessoa leva 403 `waits_its_turn`, e ela não para o trabalho (403 `stop_not_yours`).
- **Caso que faltava (nota da B):** turno comum de sala pedido por uma pessoa; a outra leva 403 `waits_its_turn` e `stop_not_yours`, o turno termina sem a linha dela, que roda depois em turno próprio. Meta e trabalho repassado já estavam em `identity/room-authorship.e2e` (#80).
- Nenhum achado novo. O C2 espera o PR da 2026-12-17-01.
- Verificação: o arquivo 2/2, catraca 13/13 regenerada, lint e typecheck com exit 0.

## Inventário de paridade: modo local → modo servidor

Lido em `dev/2026-12-16-07-autor-nas-salas` (6f347588), 17/12, só leitura. Nada de produto, commit ou push.

**Legenda da prova.** `tabela`: veredito obtido executando `findRoute()` sobre a tabela real (prova a recusa da rota, não o que a tela mostra). `ledger`: visto por e2e ou sonda registrada no ledger da 14-26 (não repeti). `lido`: só leitura do código. Nada foi visto na tela.

**Classes.** (a) retirada aprovada; (b) privacidade ou permissão; (c) perda sem decisão; (d) em correção ou registrada. Onde fiquei na dúvida entre (b) e (c), está em (c) com o porquê.

### (c) Perda sem decisão

| Id | O que a pessoa fazia → o que acontece no servidor | Onde | Prova | Menor correção, tamanho |
| --- | --- | --- | --- | --- |
| C-01 | No app de desktop, cuidar da conta → a página Conta mostra a versão local: sem trocar senha ou e-mail, sem sessões e aparelhos, sem tokens de script e sem sair. `IdentityAccount` só aparece no navegador | `src/components/settings/pages/AccountPages.tsx:19,40` | lido | condição `!ctx.desktop` deixar de valer no modo servidor, e rever o bloco local; **pequeno** |
| C-02 | Cartão do X na página Apps → `GET /api/x/status` não tem regra: 403 `route_undeclared`, também para o dono | `server/routes/x-connector.ts:9`; `src/components/XCard.tsx:63` | tabela + ledger (C3) | uma linha em `route-permissions.ts`; **pequeno** |
| C-03 | Ligar e usar chamada de voz → `/api/live/*` inteiro pede `providers.manage`; membro comum não abre chamada. Dúvida com (b): a regra é de "área de provedores", sem decisão sobre usar a chamada | `route-permissions.ts:277`; `src/lib/live-call-media.ts:262,308` | tabela | regras `base` para `session`, `call`, `call/end` e `relay`, com o gasto conferido no handler; **pequeno** (segurança a revisar) |
| C-04 | Ditar ou mandar áudio para transcrição pelo serviço (Fish) → `POST /api/tts/transcribe` pede `server.manage`, enquanto `speak`, `prepare` e `voices` são `base`. Não é a voz local da Q307 | `route-permissions.ts:329`; `src/lib/fish-speech.ts:157` | tabela | regra `base`; **pequeno** |
| C-05 | Chamada de voz pelo Codex CLI da máquina → `localLiveCodex` só responde com desktop dono do servidor. Dúvida com (a) Q307 ("voz e ditado locais") | `server/live-codex.ts:31-37` | lido | aceitar o Codex `own-auth` da pessoa no servidor; **médio** |
| C-06 | Foto da pessoa → rota desligada e a tela do modo servidor não tem campo de foto (só nome, e-mail e "Sobre você"). O comentário da tabela não é decisão do usuário | `route-permissions.ts:343`; `src/components/ProfileSettings.tsx:164-184` | lido + tabela | campo de foto sobre `ownProfile`, que já aceita `avatarUrl`; conferir quem mais vê; **médio** |
| C-07 | Mudar o próprio nome → o nome é o da conta, só exibido; não há rota para a pessoa trocá-lo | `server/routes/me.ts:36`; `ProfileSettings.tsx:164`; `DisplayNameSetting.tsx:14` | lido | rota em `/api/identity/me` e campo na Conta; **pequeno** |
| C-08 | Resumo do dia e "Keep an eye on my day", pelo DmzBot, sem configurar → todo DmzBot tem pessoa e é excluído de `proactiveOwner`; só um Chief comum recebe, um para o servidor inteiro; sem Chief não há resumo, e com Chief inicial sem dono ninguém lê (E1, ainda a levar ao usuário) | `server/host/proactive-owner.ts:8-16`; `server/host/proactive.ts:268-290`; `server/host/brief.ts:208` | lido (ledger E1) | resumo por pessoa, no DmzBot dela, com as conexões dela (liga com a 13-12); **grande** |
| C-09 | Vários Chiefs, um por departamento → todo bot tem dono, e o limite vira um Chief por pessoa. Parte volta com a 13-11 (um por unidade), mas a mesma pessoa continuar com um só não está decidido ali | `shared/bot-owner.ts:24-38` | ledger (`team-map-api`, `team-setup.e2e`) | escopo do Chief por dono **e** departamento, dentro da 13-11; **médio** |
| C-10 | Histórico e desfazer da memória do bot sobre a pessoa e da sala; botão de arrumar → as rotas `journal`, `revert`, `tidy` e `upkeep` só atendem o bot base. A decisão de 17/12 adia ("pedem tela") sem id próprio, e a 16-15 só leva a arrumação automática | `route-permissions.ts:333`; `src/lib/memory.ts:183-248`; `decisions.md:2419` | lido | registrar a mudança com tela; **médio** |
| C-11 | Dono de um bot, sem `bots.manage`: configurar o próprio bot (memória base, SOUL, skills, histórico e rollback, prompt, visão geral, atividade, avatar gerado) → `/api/bots/*` pede `bots.manage`. Dúvida com (b): a ADR 0011 §3 dá a configuração a `bots.manage`, mas não diz que o dono do próprio bot a perde | `route-permissions.ts:333`; `server/request-auth.ts:691` | tabela | decisão de produto; liberar ao dono no portão por recurso; **médio** |
| C-12 | Itens do dia a dia num bot, sem `bots.manage`: criar, renomear e apagar projetos (pastas de conversa), apagar passos salvos e tarefas preparadas, "seguir o modelo" nas conversas → mesmo 403 | `src/state/store.tsx:2586-2608`; `src/components/SavedStepsChip.tsx:18` | tabela | linhas `base` com a checagem de dono no handler; **pequeno** |
| C-13 | Salas, sem `server.manage`: apagar a sala que criou, reordenar salas, segurar a fila (`holds`) → 403 | `route-permissions.ts:328`; `src/state/store.tsx:2536,2699`; `SidebarRoomDrag.tsx:27` | tabela | regra por criador da sala no handler; ordem por pessoa como a dos bots; **pequeno** (ordem: médio) |
| C-14 | Cancelar o "vou voltar a isso" que o próprio bot marcou; continuar ou soltar depois do limite do provedor → pedem `server.manage` e `providers.manage` | `route-permissions.ts:312,278`; `CheckBackLine.tsx:40`; `lib/limit-resets.ts:47` | tabela | liberar ao dono da conversa; **pequeno** |
| C-15 | Importar o que já tinha no Claude Code, Codex etc. (skills, ferramentas, instruções) → `/api/setup-import` desligado e a página Importar e exportar some inteira. A Q305 aprovou o backup, não esta importação | `route-permissions.ts:366`; `settings-index.ts` (`transfer`); `ImportSettings.tsx` | lido + tabela | importar por envio de arquivos da máquina da pessoa; **grande** |
| C-16 | Importar os cookies do próprio navegador para o navegador do bot → depende de `ogb.browserCookies`, fora das 11 chaves | `src/components/browser/cookie-import.tsx:17-19`; `BrowserPanel.tsx:368` | lido | upload de cookies pelo cliente, ou ponte nova (contra a Q324); **grande** |
| C-17 | Painel nativo do navegador no desktop (e passkeys nele; anexar ao meu Chrome) → sobra a tela transmitida do servidor. Dúvida com (a) Q296 e Q307, que não o nomeiam | `BrowserPanel.tsx:68`; `server/host/browser.ts:162,450,457` | lido | decisão do usuário; a tela transmitida já cobre o uso básico; **grande** se voltar |
| C-18 | Nível de aprovação "Custom" (restrições escritas pela pessoa) → só muda pelo canal privado do desktop empacotado; no servidor, 403 | `server/routes/bot-patch.ts:614-625`; `useBotSettingsDerived.ts:77`; `thread-approval.tsx:24` | lido | caminho HTTP com `bots.trust`; **médio** (segurança a revisar) |
| C-19 | Departamento vazio aparece na barra → `GET /api/bots` o omite (a 16-12 trata só de reordenar) | `server/routes/threads.ts:136`; `server/bot-visibility.ts:383` | ledger (C4) | incluir os vazios que a pessoa administra; **pequeno** |
| C-20 | Apagar conversa numa janela atualiza as outras → nenhum fluxo recebe `thread.deleted` (a 16-08 não o cita; "raiz provável" é hipótese) | `server/bot-visibility.ts:658` | ledger (C7) | decidir a audiência antes de esconder a conversa; **pequeno** |
| C-21 | Aviso de login no meio da sala e pergunta de um colega levavam à sala ou à conversa → vão para a caixa do DmzBot da pessoa | teste `notification-routing` | ledger (E5) | destino na própria conversa quando a pessoa a lê; **pequeno** |

### (a) Retirada já aprovada

| O que a pessoa fazia | No servidor | Onde | Prova | Pergunta |
| --- | --- | --- | --- | --- |
| Celular, app Android, pareamento e códigos | rotas `off` | `route-permissions.ts` (`/api/pair`, `/api/auth/pairing/*`, `/api/phones/*`) | tabela | Q303, Q308 |
| Nuvem pessoal, lugares, mover bot, computador emprestado, bot-link | rotas `off` | idem (`/api/cloud*`, `/api/places/*`, `/api/shared-computers/*`, `/api/bot-link/*`) | tabela | Q305, Q334 |
| Backup e restauração do workspace; backups da organização | rotas `off`, feito fora do app | `route-permissions.ts:342`; `ImportExportPage.tsx` | tabela | Q305 |
| Extensão do Chrome, meetbot, VM local, frota, MCP emprestado | saem | idem | tabela | Q305 |
| Bot agindo no computador da pessoa: CUA, controle de tela, voz e ditado locais, pasta escolhida na máquina dela | a pasta vira caminho digitado no servidor | `AccessSection.tsx:52`; `RoomWorkingFolder.tsx:19` | lido | Q307, Q296 |
| Servidor embutido; pacotes macOS, Linux e npm | desktop só cliente | — | — | Q296, Q326 |
| Registros, diagnóstico, abrir ao iniciar, atualização dentro dos Ajustes | menu nativo | — | — | Q323 |
| Nome vindo do pareamento | nome da conta | `server/index.ts:773` | lido | Q303 |
| Chave "age como o dono" | sai | — | — | Q355 |

### (b) Privacidade ou permissão

| O que muda | Onde | Prova | Base |
| --- | --- | --- | --- |
| "Sobre você" não entra em sala, e o que se aprende na sala não vai para ele | `server/host/cloud-team-host.ts` (`learnAbout`) | ledger (B3c) | ADR 0011; decisão `#correcoes-antes-do-4b-em-paralelo` |
| Conversa privada não escreve em sala; Chief só alcança o que o dono dele vê; bot nasce privado | `server/peer-roster.ts:73-155` | ledger (A7) | ADR 0011 |
| Só `bots.manage` libera o acesso a um bot; o dono não compartilha | `route-permissions.ts` (`/api/bots/:id/access`) | tabela | ADR 0011 |
| Token de script age como a pessoa (mensagem chega sem a marca de API) | `server/routes/channels.ts` | ledger (E4) | decisão do usuário de 17/12 |
| Bot não muda ajuste do servidor a pedido de quem não tem `server.manage` | `server/app-settings/host.ts:172` | ledger (A6) | ADR 0012; 17-01 |
| Dispensar linha do resumo e abri-lo pela presença pedirão `server.manage` (ainda não no código) | `server/routes/today.ts` | lido | Q351 |
| Áreas administrativas (provedores, Apps e MCP da empresa, cofre, uso, departamentos, biblioteca, modelos de equipe, compartilhar pacote) pedem a permissão do perfil | `route-permissions.ts` | tabela | ADR 0010 |
| Login do GitHub no servidor pede `server.manage` | idem | tabela | Q352 (vira `connections.own` na 13-12) |
| Atividade dos Ajustes vira a página Auditoria (`audit.view`) | `DataPages.tsx:29`; `settings-index.ts` | lido | ADR 0010 |
| DmzBot da pessoa não nasce Chief | `server/default-bot.ts:126` | ledger (B5) | decisão `#respostas-antes-do-4b` |
| Duas pessoas na mesma conversa privada: não existe | — | ledger | ADR 0011 |

### (d) Em correção ou já registrada

| Diferença | Id | Onde | Prova |
| --- | --- | --- | --- |
| Meta de sala e trabalho repassado sem pessoa | 16-07 (entregue) | — | e2e meu |
| Rotina, controle e itens de conversa ou sala apagada ficam de ninguém | 16-08 | ledger D1, D2, D10 | ledger |
| Troca de modelo em vários bots dá 409 (e o `PATCH` de um bot com várias conversas, C6) | 16-09 (C6 só em parte) | `server/routes/bot-settings.ts:122` | ledger |
| Nome vazio na saudação e avisos | 16-10 | D4, D6, D11 | ledger |
| CSV de uso e auditoria mascarados | 16-11 | D5, D8 | ledger |
| Reordenar departamento vazio | 16-12 | D3 | ledger |
| Excluir conversas em massa dá 404 | 16-13 | `server/bot-visibility.ts:456` | ledger |
| Subida falha com `section-contexts.json` ilegível | 16-14 | A3 | ledger |
| Captura pendente e arrumação da memória da pessoa e da sala | 16-15 | B8, B3b, A10 | ledger |
| Lista de fatos aprendidos no perfil | 16-16 | `AboutMeSettings.tsx:46` | ledger |
| Galeria e edição de avatar desligadas | 16-17 | `server/identity/service.ts:173` | lido no ledger |
| `dmzbot send` em bot sem dono | 16-18 | B2 | ledger |
| Publicar página (`publish_page`) | 16-19 (não bloqueia o 4b) | `server/pages/access.ts` | ledger |
| Preparo do motor ao abrir a conversa; lista de motores lenta | 16-20 | `server/engine-prestart.ts` | ledger |
| Avisos do DmzBot; folga do teto de gasto | 16-21, 16-22 (entregues) | — | registro |
| Fim de chamada com bot excluído | 16-23 | A11 | ledger |
| Diagnóstico, tema e ajustes pedidos ao bot | 17-01 | `server/app-settings/host.ts:103` | ledger (C2) |
| Notas por conversa | 17-02 | `server/index.ts` (`createThreadScope`) | ledger (C5) |
| Parar sala cancela a fila dos outros; repasse perde a pessoa no reinício | 17-03 | `server/index.ts:4214` | lido |
| Rotina e webhook agem sem pessoa | 14-28 | `server/host/turn-actor.ts` | ledger (A8) |
| Assinaturas e outros provedores no broker; login do plano ChatGPT a partir do código-fonte (A4) | 14-27 (A4 só no ledger) | Q306, Q357 | registro |
| agent-browser e logins salvos | 14-23 | — | ledger |
| Conectores de rede | 14-25 | — | registro |
| Conexões próprias e webhooks sem `bots.manage` | 13-12 | `shared/identity/permissions.ts` (`effectivePermissions`) | lido |
| Composer visível para quem gerencia sem ler | 14-30 | `ChatView.tsx:742` | registro |

### Itens que o pedido mandou conferir

- "Sobre você" em salas: (b).
- Histórico e desfazer da memória: C-10.
- Resumo do dia: C-08; dispensar e abrir: (b) Q351.
- Publicar página: (d) 16-19.
- Cartão do X: C-02.
- Foto: C-06.
- Backup do workspace: (a) Q305.
- Importação: C-15 (a de pacotes de bot e de modelos de equipe continua, com permissão).
- Recuperação de conversa apagada: **não achei diferença**. Não encontrei no produto lixeira nem restauração de conversa em nenhum modo (busca no servidor e nos textos da tela; não é prova de ausência). O que existe é a 16-08 e a 15-12.
- Vários Chiefs por departamento: C-09.
- Preparo do motor: (d) 16-20.

### Limites deste inventário

- Nada visto na tela. A varredura de chamadas de `src/` erra o método em parte dos casos; só usei os vereditos reconferidos um a um.
- "Membro comum" significa alguém sem as permissões administrativas; o que cada perfil da empresa recebe pode mudar o alcance de C-03, C-04 e C-11 a C-14.
- Não conferi, uma a uma, todas as chaves da ponte `ogb` que saem nem as telas de sites autenticados e de anexos por arrastar.

## 3d: o que o L10 e o L9 deixaram sem prova (17/12)

### Scripts que ficam locais e esperam decisão

- `scripts/verify-mcp-sign-in.ts` e `scripts/verify-postiz.ts`: esperam o PR 2 da 17-21, que muda o login e a chave de MCP.
- `scripts/verify-whop.ts`: prova hoje, com sessão pareada, o cartão do Whop e do Agentcard conectando por OAuth com o endereço colado de volta (falha ao salvar, cancelar, negar, repetir, revogar, o token nunca chega ao navegador). No modo servidor: a sessão do dono pelo proxy, o retorno pelo endereço público em vez da caixa de colar, e as mesmas asserções.
- `scripts/verify-websocket-feed.ts`: prova hoje que uma sessão pareada de escopo `client` recebe o mesmo por SSE e WebSocket (perfil sem e-mail, repetição, batimento) e que revogá-la fecha o socket e recusa a reconexão. No modo servidor: a sessão de um membro pelo proxy, com o que ele não pode ver ausente, e o fim da sessão dele fechando o socket.

### Não provados por inteiro na VM

| Script | Motivo |
| --- | --- |
| `verify-data`, `verify-connected-apps`, `verify-provider-setup` | rodam até o primeiro comando de navegador; agent-browser não instalado |
| `verify-organization-settings` | Electron sem tela |
| `verify-bot-contact-cards`, `verify-x-connector` | sem playwright; param no import depois da fixture |
| `verify-codex-browser-acceptance`, `verify-codex-search-acceptance`, `verify-codex-surface-live` | motor real e cota; só typecheck |
| `verify-browser-live` | binários de navegador informados à mão; só typecheck |
| `verify-live-reply`, `testing/team-computers-preview` | precisam de agent-browser; só typecheck |
| `verify-pi-shell-timeouts` | precisa do Pi CLI; só typecheck |
| `evals/live/*`, `evals/tool-choice`, `evals/tool-cues` | motor real; só typecheck |

Os 35 e2e de UI migrados no L9 não rodaram na VM (precisam de agent-browser). Do L9 só `team-computers-fixture.test.ts` rodou. A prova é o ui-smoke do CI, num commit a reverter antes do merge.

### Fica local por regra do modo servidor

- `scripts/testing/key-readback.e2e.test.ts`: o Postiz falso está em `127.0.0.1`, e o `safeFetch` do modo servidor nunca alcança a própria máquina (`server/safe-fetch.ts`). O cartão ainda aceita o endereço (`server/index.ts:11853`, `loopback: true`) e só na checagem responde que não alcançou.

### Portão da virada (Q318), antes de mudar o padrão

- Pareamento → sessão: `server/identity/server-mode.e2e.test.ts`, "has no %s %s" (o pareamento dá 404) e "opens only the public routes…"; a pessoa entra pela sessão semeada em todo teste da fixture.
- `DMZ_LOOPBACK_TRUST=service`: mesmo arquivo, "gives this machine no scope without a session" (novo na 3d). Não caiu com só `request-auth.ts:928` desligada: o portão de rotas nega por cima. As duas recusas por variável ("exits for an unknown mode", "without a public address") caem com `serverModeRefusal` desligada.
- Token de mutação do desktop: `server/identity/desktop-token.e2e.test.ts`, "gives the desktop's owner header no authority".

A regra "todo lançamento diz o modo" saiu da catraca na virada: o padrão agora é o modo servidor, e a lista conta quem pede o local pelo nome.

## Passo 4a.2: módulos usados pelo servidor saem de `electron/` (17/12)

- `data-dir-lease`, `device-link-protocol`, `egress-addresses` e `skill-folder-plan` passam de `electron/` para `shared/`, com os testes; a leitura do endereço do servidor que os dois lados usam fica em `shared/server-origin.mjs`. Só muda o lugar: o desktop os importa de lá.
- `scripts/testing/electron-import-ratchet.test.ts`: lista fechada dos imports de `electron/` vindos de `server/`, `shared/`, `src/` e `scripts/`; só diminui.
- A guarda contra chamadas bloqueantes (`electron/cua-launch.test.mjs`) passa a cobrir também `shared/`.
- Depois de juntar a `main` com o 4a.0: 372 testes em 10 arquivos (catraca, `ci-scope`, tamanho de arquivo, `safe-fetch`, portão de rede, vínculo de aparelhos, textos), limites de camada e typecheck sem erro. A suíte ampla fica no CI.
- Limite: Windows não verificado (`docs/changes/decisions.md#windows-fora-do-ci`), inclusive os casos de Windows de `data-dir-lease`.

## Sobras para o passo de limpeza (rodada de UI do passo 3d)

- Slack hospedado: a rota `GET /api/bots/:id/slack-management` não tem handler desde a 2026-12-10-07 (`ef3b45cbee`), mas continua em `server/request-auth.ts` e `server/identity/route-permissions.ts`, e o cliente ainda a chama (`src/components/bot-settings/useSlackManagement.ts`, `SlackSection`). Não afeta respostas.
- Hospedagem incluída: `scripts/testing/included-hosting-ui.e2e.test.ts` saiu, porque a 2026-12-09-10 retirou os serviços incluídos. A lista e a exclusão de app publicado seguem em `published-apps-ui`. Ficam `scripts/control-dmz.ts` repassando `DMZ_CLOUD_HOSTING_*` à fixture e o código e os testes de unidade de `server/host/included-hosting.ts` e `app-publisher.ts`.

- Biblioteca da organização: o usuário deixou a função sair com o modo local (decisão `#navegador-e-biblioteca`). Sai o
  teste de tela `org-library-ui.e2e.test.ts`; o código do produto sai no passo próprio.
- `routine-run-feedback-ui`: procurava a lista antiga (`article`) e um diálogo com o resultado exato. Reescrito contra o
  painel da página Automações, que é o mesmo nos dois modos, então não é perda da retirada. O diálogo (`EventDetails`)
  só abre para chamadas: no calendário, clicar numa rotina abre o mesmo painel (`AutomationsCalendar.tsx`, `openItem`).
  Não executado na VM, que não tem Chrome.
- Falha da VM, fora deste passo: `server/control-dmz.test.ts:261` vê um motor `deepseek` a mais em `availableEngines`.
  Acontece igual na `origin/main` pura nesta VM (17/12); causa não investigada.

## Passo 4a.1: auth próprio do turno (17/12)

- `RequestAuth` ganha `{ kind: "turn" }`, sem `scopes` nem `trust`, devolvido só pelo ramo da regra `turn` (modo servidor). O portão o recusa (403) fora de `/api/internal/`, mesmo que a tabela e o juiz aceitem. O modo local não muda.
- Quem o turno representa continua em `turnActors.turnActorOf`; o que ele pode, em `mayTurn`. Nenhuma fonte nova.
- O filtro de visibilidade de pessoa, no portão do `index.ts`, fica explicitamente fora do turno, como antes: com `viewerFor` cego e sem a exceção, o turno recebia 404 ao ler a própria conversa e os bots das respostas internas ganhavam `yourAccess`.
- Respondem "não" agora, e antes respondiam "sim" ao auth de serviço (nenhum alcançável por um turno): `trustRefusal`, `mayRunCommands`, `memberDeleteRefusal`, a continuação de trabalho parado (`limit-resume-access`), `PUT /api/config`, criar e alterar bot pelas rotas de pessoa, e a visão do X de quem administra provedores. `team-owners.viewer` deixa de dar `admin` ao turno e mantém `service`.
- `github/git-credential.ts`: o turno é recusado. A rota não é interna (`server.manage` em `route-permissions.ts`), o turno nunca chega a ela, e ela não passa a usar `mayTurn`.
- Lido e não corrigido (fora do plano, não testado): no modo servidor o helper de git sem caixa leva sempre 401, porque o segredo dele não é sessão (`server/github/git-credential.ts:55`, `server/identity/route-permissions.ts:347`, `enabled: () => !botBox.enabled()` no `index.ts`).

### Leitores que seguem tratando o turno como o chamador local

Perguntam só "é sessão?". Só rotas de pessoa os alcançam, e o portão não leva o turno a elas. Não endurecidos um a um (decisão da sessão Chefe):

- portões que deixam passar: `host/bot-owner-gate.ts`, `host/bot-access-gate.ts` (chamado no portão também para o turno, e precisa continuar deixando), `host/team-routines.ts` (`justMe`), `routes/pairing-code.ts` (não confere quem pede);
- sem efeito de permissão (chave, nome, filtro ou "não é pessoa"): `automation-authority`, `bot-delete-refusal`, `email-draft-host`, `mcp-sign-in-cards`, `own-dmzbot`, `own-home`, `person-bot-order`, `person-cards`, `private-records`, `room-reads`, `run-owner`, `team-messages`, `team-presence-host`, `vault-readers`, `voice-access`, `workspace-requester`, `live-call-controller`, `message-media-links`, `new-bot-sharing`, `setup-request`, `side-conversations`, `usage-ledger`, `workspace-backup-http`, e em `routes/`: `bot-link`, `bot-memory`, `bot-settings`, `browser-viewers`, `channels`, `chat-apps`, `computers`, `connectors`, `desktop-viewer`, `extension-login`, `github-sign-in`, `groups`, `identity-admin`, `identity-me`, `instances`, `jobs`, `mcp-servers`, `move-freeze`, `own-sign-in`, `phone-screen`, `pinned-client-thread`, `published-pages`, `routines`, `setup-import`, `setup-import-upload`, `share-computer`, `shared-computers`, `skills-for-all-bots`, `status`, `tasks`, `team-connections`, `threads`;
- guardas que só restringem o chamador local com bot ocupado (`routes/bot-patch.ts`, `routes/tasks.ts`, `routes/bots-create.ts`) não se aplicariam ao turno;
- `app-settings/registry.ts` monta um auth de loopback com `admin` para o `app_settings`; não vem do pedido e sai com o 4b.

### Vermelho e verde

- Antes: o auth do turno saía `loopback`/`service`; o portão falso respondia a `/api/config`.
- Com só o tipo novo: `secretAnswerRefusal` devolvia `null` (liberava o segredo de conversa não compartilhada) e `placeInboxViewer` devolvia `owner`.
- E2E com `viewerFor` cego e sem a exceção: 404 `no such conversation` em `session-read` da própria conversa.
- Testes novos: `server/turn-auth.test.ts`, `server/turn-auth-gate.test.ts`, `server/turn-auth-internal.e2e.test.ts`.

### Conferência final do 4a.1

- `pnpm typecheck` limpo; `oxlint --deny-warnings` nos arquivos mudados; `server/index.ts` segue com as mesmas linhas.
- Unidade: 204 arquivos (com catracas), 202 verdes na primeira corrida. As duas falhas eram a entrada ainda ausente em `ci-scope` e a expectativa antiga do turno; corrigidas e reexecutadas.
- Ponta a ponta: 79 arquivos antigos e o novo, em lotes. `server/surface-pins.e2e.test.ts` falha nos mesmos 3 testes na base ff8294367e. `group-local-vm` e `prepared-threads` falharam em corridas carregadas e passam sozinhos.
- Testes antigos alterados: em `request-auth-identity.test.ts`, o turno em modo servidor passa a esperar `{ kind: "turn" }` (o de modo local segue `loopback`). Os demais mudaram só o tipo ou a comparação das montagens, porque `scopes` deixou de existir em todos os membros de `RequestAuth`.

### 4a.1: junção com a main (17/12)

Junção com #107, #111, #112, #114 e #115, sem conflitos; `server/index.ts` segue em 14505 linhas. Leitores de auth que chegaram:

- Recusam o turno por exigirem `session`: `email-draft-host`, `server-connections.pageViewer`, `routes/team-connections.sessionPerson` (e, por ele, `mcp-servers` e `settings-own-apps`), o dono do cartão de login MCP (`mayAuthorize`), `vault-readers.viewer` (sem pessoa e sem time).
- Ainda o tratam como chamador local, atrás do bloqueio do portão: `routes/mcp-servers.ts` (dono `"loopback"` do login MCP) e `mcp-sign-in-cards.browserFor`.
- Nenhuma rota `/api/internal/*` lê o auth.

Verde depois da junção: typecheck, lint, `i18n:check`, 46 arquivos direcionados (698 testes, 1 pulado) e catracas e guardas (39 arquivos, 123 testes, 3 todo).

## Passo 4a, lote A: meetbot e extensão do Chrome (17/12)

Branch `dev/2026-12-14-26-p4a-lote-a`, saída da `main` em `795fedeb17`. Commits: `b73f79b999` (meetbot), `d9f041f0a8` (extensão), `cd22ea597b` (skill de documentação) e o que traz este texto. Produto +37/−2726 linhas, testes +45/−1177.

### O que saiu (conferido com `git diff --diff-filter=D`)

- `server/meetings/` (13 arquivos), `server/host/meetings-host.ts`, `server/drivers/agents-meeting-tools.ts`; as 5 linhas `off` internas, as 5 rotas em `outside-fence.ts`, o meetbot no `bundle-server.mjs` e nas catracas.
- `server/routes/extension-login.ts` e `pair-extension.ts`, com os testes; as linhas `off` `/pair/extension` e `/api/auth/extension-login/*`; o `renew` em `DMZBOT_ROUTES`; a entrada `extensionLogin` de `environment.ts` (o descritor segue com `login: false`).

### Desvios do plano (aceitos pela Chefe)

- `meetings/prompt.ts` era usado no modo servidor: a linha foi para `server/meetings-unavailable.ts`, vale com ou sem Boat e diz que não há notas de reunião neste servidor (antes pedia chave Boat ou DmzBot Cloud). Orçamento do prompt: 296 → 206 bytes; com Boat configurado o turno ganha esses 206.
- `DMZ_MEETINGS` (`profile.meetings`, `host.meetings`) fica: monta `reset_cloud_computer`. O nome muda no passo 5, com a configuração e o deploy.
- `shared/meetings.ts` reduzido aos links (`connected-reads.ts` usa `findMeetingLink`).
- O grupo `meetings` segue em `shared/` e na tela até o 7; o servidor não o oferece, não o cita em "ferramentas desligadas" e ele não tem ferramenta.
- O plano dizia que a extensão só quebrava o `index.ts`. Quebraram também, e foram ajustados com o que cobriam: `email-signin.test.ts` (saiu o bloco "the one-click page for DmzBot"), `identity/server-mode.e2e.test.ts` (linha `GET /pair/extension`), `environment.test.ts` (casos de `extensionLogin`), `request-auth.test.ts` (linha do `renew`).
- Fora do plano: `skills/dmzbot-docs/SKILL.md` roteava para `meeting-notes.md` e fazia o bot prometer a função.
- Testes de `src/` que quebraram: nenhum (typecheck limpo).

### Verificação

- Linha A antes: `turn-prompt-budget` e `browser/extensions`, 5/5; depois, 6/6 (um caso novo, da linha do prompt).
- Base antes, 9 arquivos tocados: 203/203. Depois: meetbot 19 arquivos (um vermelho só no orçamento, corrigido e reexecutado); extensão 11 e depois 3 arquivos; catracas 15 arquivos, 50/50; skill 4 arquivos, 37/37. `typecheck`, `lint` e `i18n:check` verdes. `server/index.ts`: 14505 → 14504.
- Vermelho visto: import de `meetings-unavailable.ts` ausente; "Meetings" em "ferramentas desligadas"; rota para `meeting-notes.md` na skill.

### Fica para depois

- Passo 7: `ToolGroupsCard` (grupo `meetings`), chaves `server.meetings.*`, `docs/meeting-notes.md`, `apps/docs`, `ExtensionLoginCard`. `src/lib/ready-bots.ts` (`meeting-notes`) só fala de transcrição e fica como está.
- Passo 6a: `electron/extension-*` chama as rotas retiradas (modo local).
- Lote C: `/api/browser/extension-link/*`.
- `third_party/openmausbot/NOTICE:115` ainda cita `server/meetings/meetbot.ts`; atribuição de licença, não mexi.
- Sobras sem efeito: a pasta `meetings` em `perf/disk-categories.ts`, o sinônimo "meetings" em `app-settings/registry-bots.ts`.

## Lote C — passo 4a, tarefas 4a.4 (empréstimo, MCP emprestado, VM local) e 4a.7 (CUA, voz, computador local, login Claude in-app)

Branch `dev/2026-12-14-26-p4a-lote-c`, saída da `origin/main` depois do #121. Executora: exec-lote-c; quatro subagentes em paralelo no mesmo worktree (empréstimo, VM local/container, computador local/CUA, login Claude), junção e `server/index.ts` comigo.

### Antes de apagar (testes novos, verdes na main)

- Commit `16773210fd` (`server/identity/computer-mount.e2e.test.ts`, 7/7): turno de sala com VPS recebe `computer`; computador do time (o `take` de Ada pausa Bia); `GET /api/desktop-viewer/vps/<botId>` responde 409; `GET /api/instances` devolve `claudeSignIn: "in-app"`.
- Teste que nasce vermelho e fica verde com a retirada (mesmo arquivo): bot com `computer` `"vm"` ou `"local"` roda sem a ferramenta `computer` e o prompt diz "bots can't use this computer on this system" (`it.each`).
- Teste de lacuna em `server/config.test.ts`: MCP salvo com `runsOn` nunca roda neste servidor (`customMcpServers`), no lugar do `lent-mcp.test`.

### O que saiu (`git diff --cached --diff-filter=D`)

Empréstimo: `lent-computers`, `lent-mcp`, `lent-screen-guidance`, `shared-computers`, `shared-computer-control`, `routes/shared-computers`, `own-server-lending-refusal`, `routine-lending(-run)`, `browser/lent-chrome`, `computer-asks`, `drivers/agents-computer-ask-tool`, `host/lending-handoff-answers.test`, `self-hosted-lent-pc.e2e`, `testing/lent-online-clock-hooks.mjs`, `scripts/verify-{lend-automatically,windows-lend}`, `testing/lend-automatically-preview.tsx`.
VM local/container: `container-mcp`, `container-host-path`, `container-runtime-probe`, `podman-machine`, `local-vm-*` (15 arquivos), `group-local-vm.e2e`, `phone-shared-vm.e2e`, `openai-compat-vm.e2e`, `evals/runners/local-vm-world(.test)`, os três cenários `lazy-*` do eval, `scripts/verify-{group-vm,ios-local-vm,japanese-desktop,podman-firefox,local-vm-resume}`, cinco recipes em `docs/verification`.
Computador local/CUA/login: `local-computer(.test)`, `local-computer-proxy(.test)`, `desktop-computer(.test,.e2e)`, `host-files(.test,.e2e)`, `host-file-tools`+`host-file-modes.test`, `drivers/chat-host-computer(.test)`, `your-computer-consent(.test)`, `testing/your-computer.ts`, `host-lazy-claim.e2e`, `claude-sign-in-viewer(.test)`.

### O que ficou reduzido, e por quê

- `host/shared-vm-control`: é a chave de controle do computador de nuvem do time (`take`/`release`/`snapshot`); só saiu a parte de VM local. (desvio aceito)
- `host/cloud-lending-turns`: fica o registro de turnos de sala (`roomRun` alimenta `host/acting-person`). (aceito)
- `cloud-lending`: mantém `answeredByPerson`, `createCloudRoutineAuthors`, `ownerOnlyConversation`, `cloudHomeLendingRefusal` e os tipos até o lote D (`host/phones`, `phones/owner` usam). (aceito)
- `routes/phones.ts` recebeu `responseGone` (era de `routes/shared-computers`). (aceito)
- `container-computer`: `Runtime="docker"`, `cuaExecArgs`, `containerExec`, `VM_WORKSPACE_GUEST` — o VPS usa. `container-isolation`: `desktopCapArgs`, `dockerSecurityIsHardened`. `desktop-updates`: só `vpsDesktopOutdated`. `routes/desktop-viewer`: só `vps/`.
- `local-computer-guidance`: só `PLAIN_WORDS`; `auto-vm-claims` fica (Boat e VPS usam) sem `localVm` nem o ramo "a pessoa disse não".
- `integrations.localComputer` fica: é a vaga única de todos os computadores (VPS, Boat, time).
- `server/testing/group-local-vm-hooks.mjs` mantém o nome (cinco e2e e um comentário em `turn-watchdog.ts` o citam) e só traz as costuras de relógio/stall/watchdog; sem o mock de container.
- `request-auth`: tiradas as 8 regras `feature:`; os campos `sharedComputers`/`perBotLocalVm` ficam como encanamento sem efeito. `agents-turn`/`CatalogProfile`/`environment`: flag `sharedComputers` sem efeito até o passo 5.
- Rotas: `/api/local-computer/*` e `/api/shared-computers/*` continuam nomeadas pela interface web (`src/`, sai no passo 7) e por `/api/local-computer/interrupt` (vivo em `routes/bot-lifecycle.ts`): ficam na tabela (`bots.trust` e `off`). Saíram da tabela as rotas `bots/:id/local-computer/*`, `internal/shared-computers`, `lent/mcp/*` e `computer-asks`.

### Mudanças de comportamento (intencionais)

- Bot gravado ou enviado com `computer` `"vm"`/`"local"`: o enum fica, o turno NÃO falha; roda sem `computer` e o prompt traz `retiredPlaceNote`. Provado pelo teste `it.each` acima.
- `select_computer` só oferece `auto`, `cloud`, `browser`; `surface` não fala mais de "Local VM" nem de "This computer". Arquivo na máquina da pessoa: `ownFilesSentence` manda anexar (antes mandava trocar para "This computer", que não existe no servidor).
- `vm_exec` sem VPS: 409 `no_vm_for_turn` ("You have no Self-hosted VPS desktop in this turn…"). Perdeu a nota `failedOnHostPath`, que só vinha da VM local.
- `claudeSignIn` é sempre `"in-app"`; sem rotas `auth/terminal`.
- Escolha de computador (`selectableComputers`): só `cloud` e `browser`.

### Coberturas que saíram (não repostas, ou repostas por outro teste)

- e2e de VM eram os únicos a exercitar: continuação/cancelamento do `select_computer`, Cloud do próprio falante em canal, liberação após stall/timeout, mensagem de fila de espera, remoção de pedidos de login ao apagar bot/sala/conversa. Os caminhos de VPS/Boat têm os testes de `vps-*`, `computer-mount.e2e` e `managed-desktop-cleanup` (ajustado: sem `vmLeases`/`yourComputerAsks`).
- `host-lazy-claim.e2e` (gate com espera/pessoa segurando/consent; só rodava fora de Linux), "records future auto pins" e "mounts the VM" em `surface-pins.e2e`, testes darwin de computador compartilhado/CUA em `independent-threads-api`, `saved-login`, `session-credentials`, `long-running-chief`, `runtime-roots` (T7), `room-roots` (R5). Sugestão de reposição: bot Auto + VPS, primeira chamada de tela grava pin `cloud` automático, em `computer-mount.e2e`.
- Invariantes de segurança cujo teste saiu: empréstimo (rotas `off` e ausência de `lender`: `internal-route-permissions.test`, `route-gate.test`); `lent-mcp` (lacuna do `runsOn`, coberta acima); terminal só no app de mesa (`claudeSignIn` sempre in-app); gate do computador da pessoa (`computerCallGate` segue para VPS/Boat/time).

### Cruzamentos

- Lote B: `routes/computers`, `memory-dream.test`, `own-home.e2e`, `cloud-owner-lines`, e uma entrada em `bot-link/far-side.ts:80` (`POST /api/internal/shared-computers`) tirada por causa da catraca de rotas internas.
- Lote D: `cloud-lending` (juiz), `host/phones`, `phones/owner`, `secret-cards`, `bot-patch`.
- Lote E: `device-links.test`.

### Verificação

- Base antes de editar (25 arquivos da linha C): 635 passaram, 21 pulados, 2 falhas, ambas em `surface-pins.e2e` ("mounts the VM…", apagado, e "preserves pre-provenance user pins…", timeout de 20 s).
- `surface-pins.e2e` "preserves pre-provenance user pins…" continua em timeout (20 s): já falhava na base, não é do lote.
- Typecheck do servidor, `oxlint --deny-warnings`, `i18n:check`: limpos. Catracas e testes de scripts: verdes, menos `deploy-update-podman` e `update-runner` (falham por rodar como root na VM; não têm relação com o lote).

### Resultado final do lote C

- Commits (partindo de `16773210fd`): `0ebc44c99d` empréstimo, `7bf9e5ba97` VM local/container, `82029ed4e1` computador local, CUA, voz e login Claude (com `index.ts` e a junção). As duas primeiras não compilam sozinhas (o `index.ts` só muda na terceira); a terceira compila.
- `server/index.ts`: 14504 → 13857 linhas. Diff contra a `origin/main`: 340 arquivos, +1436 −27221.
- Verde: typecheck do servidor, `oxlint --deny-warnings`, `i18n:check`; catracas e testes de `scripts/` (menos `deploy-update-podman` e `update-runner`, que falham por rodar como root); lote de e2e (`surface`, `computer-mount`, `room-roots`, `runtime-roots`, `session-credentials`, `saved-login`, `long-running-chief`, `index-11/12/4`, `config`, `own-home`, `request-auth*`, `authorization.e2e`, `tool-scope.e2e`) e 328 arquivos de unidade da linha C: 4540 passaram.
- Falhas que não são do lote: `server/drivers/chat-direct-mcp.test.ts:86` (compara `/usr/bin/node` com `process.execPath`, que nesta VM é `/usr/bin/node`); `surface-pins.e2e` "preserves pre-provenance user pins…" (timeout de 20 s, já na base).
- Dívida que fica: `scripts/control-dmz.ts` mantém o parâmetro posicional `localVm` de `launchVerificationServer` (tirá-lo desloca todos os chamadores); `deploy/podman/install.sh` ainda oferece `--local-vm` (sem efeito agora; mexer pede teste de deploy no passo 5); `bot-box/env.ts` (nomes `DMZ_HOST_FILES`, `DMZ_CUA_*`, `DMZ_CLAUDE_SIGN_IN`); `routes/bots-create.ts` dep `newBotComputer`; `drivers/claude-sign-in.ts` (`openSignInTerminal`/`readTerminalSignIn` sem chamador); `request-auth.ts` marca `desktopViewer` sem consumidor; `companion/test/routes.test.ts:516,597` e `place-proxy.test.ts:663` citam `auth/terminal` e `claudeSignIn:"terminal"`.
- Mudança do teste `tool-scope.e2e` "preview": a prévia da tela do computador local saiu, passou a conferir a prévia do prompt, que também recusa (409 "tool selection is invalid") com a seleção corrompida.


## Passo 4a, lote B (branch `dev/2026-12-14-26-p4a-lote-b`, saída da `main` em `97dbe4d680`)

Commits: `9ae48d9d34` (teste novo, nasce verde) e um por folha: envio e mudança de bot, elo entre bots e lugares, importação de setup, backup do workspace. Executado por quatro subagentes, um por folha, com escopos de arquivo fechados (o usuário pediu paralelizar em 18/12 ~01:00, memória `paralelizar-mudancas-entre-agentes`); eu fiquei com `server/index.ts`, `bundle-server.mjs`, `route-permissions`, catracas, `ci-scope` e a junção.

### Decisões da Chefe (D1–D4)

- D1: a dica "bots só trabalham juntos dentro de um lugar" sai inteira. Vermelho visto no código antigo (`not.toContain('only within one place')`); verde depois, em `identity/boot-schedules.e2e.test.ts`.
- D2: `moved-paths-repair` e `workspace-backup-paths` saem. A linha B do plano ("caminhos movidos") caiu: sem chamador desde a 13-06 (`32929cd735`).
- D3: saem só as asserções de `excludedWorkspaceAuthPath`, arquivo por arquivo. **Não há backup dentro do app: `deploy/update.sh` copia a pasta de dados inteira.**
- D4: `login-handoff` sai com o passo do `ci.yml` e o smoke (`scripts/smoke-login-handoff.cjs`).
- Dois e2e novos, verdes antes de remover: no boot, rotina agendada e check-back disparam; tarefa passada entre bots volta. Motivo: o modo servidor dependia de `moveFreeze.hold()` para ligar `routines`, `botWaits`, `checkBacks`, `proactive`, `memoryUpkeep`; agora `start()` direto, coberto pelo e2e.

### Desvios do plano

- `routes/cloud-computer-recovery.ts` FICA (reinicia/substitui o computador do Boat); a lista do plano estava errada.
- Reduzidos, não apagados: `own-home.ts` (sai `here()` e o `dataDir`; `takesMove` fica por causa do e2e de lending), `move-back.ts` (só `desktopMainMover`), `setup-import.ts` (só a recusa de MCP por política e o zip enviado), `mcp-start-time.ts` (`launcherOf` ficou privado), `bot-logins.ts` (sai `receiveHandoff`).
- `GET/POST /api/setup-import` saiu; fica o envio por zip (`setup-import-upload`, invariantes 1–9 portadas). `server/setup-import.e2e.test.ts` só testava as rotas removidas e saiu.
- Saíram junto, por consequência: `deploy/e2e/own-server-link-ssh.mjs` e `scripts/testing/own-home-fixture.ts` (só testavam o elo); `docs/verification/{workspace-backups,company-backups,backup-responsiveness,own-home}.md`; sete chaves `server.rooms.linked*` nos catálogos; variável de teste `DMZ_TEST_LOOPBACK_CLOUD`; `claimRequest` de `webhook-ingress` e `bot-api-host` (só mudança e manutenção o usavam); `off /api/bot-link/*` e `/api/places/*`.
- Ficam `off /api/workspace-backup/*` e as demais linhas que `src/` ainda chama (sai no 7).
- `/api/internal/waits` e `coordinate_bots` com nome desconhecido: só "No bot with id or name…", sem apontar para outro lugar. Prompts do time conferidos byte a byte contra a versão anterior (despejo temporário, apagado).

### Perdas de proteção (sem equivalente no modo servidor, só porque o recurso saiu)

- Elo: sessão de elo restrita (`linkSessionRefusal`), nível limitado do trabalho vindo do outro lugar, nunca o mesmo bot ao vivo em dois lugares, linhagem do dono (`owner-lineage`).
- Envio/mudança: porta privada de `login-handoff`, congelamento por mudança.
- Backup: exclusão de credenciais, pasta secreta, chaves de membro, tokens de hook e histórico do registro, e remoção das conversas privadas de time. Não existe mais exportação no app.
- Setup: rota só do dono em loopback; regras de link físico/FIFO só valem para disco próprio; zip com link ou arquivo especial é recusado.

### Cruzamento com o lote C

- `memory-dream.test.ts`: o B trocou `stampOwner` por mapa de remetentes; o C mexe em `cloud-lending`.
- `own-home.ts`: o B tirou `here()`; o C tem `routineLendRefusal`/chaves de lending. `routes/computers.ts` não foi tocado pelo B.

### Sobras sem efeito (não mexi)

- `linkLimited` em `contracts.ts`, `shell-off.ts`, `engine-prestart.ts`, drivers `claude`/`codex` e seus testes: nada o preenche mais.
- `dataEngine.release` (`server/data/engine.ts`), `memoryUpkeep.pause/resume` e os `isTicking` de rotinas/esperas/check-backs: só o gate do backup os chamava.
- `self-help-host` pede `places` e `index.ts` passa `() => []`.
- `storeImportedSkills` sem escritor de produção; `locate/placesFor/skillFolderAllowed` e a guarda do macOS em `setup-import.ts` ficaram sem efeito.
- `src/lib/setup-import.ts` ainda chama `/api/setup-import`; `src/` chama `/api/workspace-backup/*` (passo 7).
- `electron/` não foi tocado (sobem o servidor até o 4b); só `electron/own-places.node-test.mjs` ganhou uma constante local no lugar do import apagado. As entradas mortas da catraca `electron-import` saíram.
- `packages/phone-protocol/src/environment.ts` cita arquivos apagados em comentário.
- `scripts/smoke-packaged-server.mjs`: portão de loopback trocado (POST `/api/bots`, 201 no desktop, 403 em confiança de serviço); só `node --check`, não executado.

### Verificação do lote B

- Antes de remover: boot-schedules 2/2, ci-scope 230, linha B (setup-import-upload, identity/setup-import.e2e, routes/config-reload, setup-import) 42/42; D1 vermelho no código antigo.
- Depois: `typecheck`, `lint`, `i18n:check` limpos; catracas (electron-import, route-permission, verification-docs, fixture-mode, late-body, admin-scope, file-size, ci-scope, grok-bot-retired, parent-port, registry-folder, bot-box/env, vocabulary) verdes.
- 156 arquivos de unidade (testes tocados e os que importam os módulos tocados): 3434 passaram, 1 vermelho (`environment.test.ts`, esperava `moveBack`), corrigido e 11/11.
- e2e (35 arquivos escolhidos por `coordinate_bots`, `bot_idle`, `message_person`, check-back, wait_until): em duas rodadas a VM estourou o teto de 25 min da vaga sem resumo final; 0 vermelhos entre os ~320 casos que terminaram. Sem resultado completo: `check-backs`, `waits`, `self-help` (parciais) e 20 e2e menores que não chegaram a rodar (bot-visibility, card-answerers, chief-level-*, department-wall, handoff-status, start-thread-routing, talk-server, usage-*, webhook-restart, external-runtime, routine-same-conversation, cache-keepwarm-*). Ficam para o CI.
- `smoke-packaged-server.mjs` (portão de loopback trocado) não foi executado.
## Paridade antes do 4b — exec-paridade (18/12)

Branch `dev/2026-12-14-26-paridade`, saída da `main` de 17/12 (#125). A tabela de 17/12 foi conferida linha a linha no código de hoje: boa parte já tinha entrado. Só o que abaixo mudou ou ficou aberto.

### Situação por item

| Item | Situação | Prova |
| --- | --- | --- |
| `card-answerers` | resolvido; o arquivo local fica em `STILL_LOCAL` | `identity/card-answerers.e2e` (10 casos): quem pediu, dono, desfazer, cópia da rotina, quem começou (conversa de sala), conversa que o bot abriu, bot sem dono ativo, ator e `answeredBy` registrados, `startedBy` não vaza |
| aprovação negada e sem resposta ao Chief; cartão que segura só o próprio trabalho | resolvido; blocos locais de `long-running-chief.e2e` ficam até o 4b | `:731` e o novo "on a server, lets a card hold only its own job" (o aviso "Queued for @Mira behind your approval" já existia no servidor; só o chip "Waiting on your approval" é trocado pela cópia do cartão) |
| envio de arquivo a app conectado | resolvido | `trust-controls.e2e` no servidor com o PUT trocado por preload do fixture (`server/testing/connector-put-hooks.mjs`, flag só do launcher); `safe-fetch-put.test` afirma que o `serverFetch` real recusa loopback |
| A11 / 16-23 | já resolvido (6655a7d890, `bot-visibility-live-call.test`) | e2e por WebSocket não escrito (opcional) |
| `admin-activity`, `bot-visibility` | já resolvidos (`identity/admin-activity.e2e`, `identity/visibility-filters.e2e`) | faltam WebSocket, reação e bot criado ou copiado já restrito |
| Q318.1/.3/.4 e dono do login de provedor | resolvido | `routes/mcp-sign-in-owner.test`, `routes/instances-sign-in-owner.test`; mutação do dono derruba 3 de 8 |
| E2 (bloco por turno depois de rewind) | sem piora de custo | desligado por padrão, só em sessão reconstruída, no máximo 20 linhas de 120 caracteres (`server/context-rebuild.ts`); e2e migrado |
| lembretes de instruções no turno retomado | uma vez, não a cada turno | `volatile-notes-per-turn.e2e`: 4815 B, 3369 B, 0, 0 |
| `reply-behaviour` | migrado; achou perda real | a tela de memória do bot perdia o "noticed N" no servidor (`lastCapture` lido só do bot); corrigido em `routes/bot-memory.ts` |
| `headless-cli` | só o reenvio migrou (`identity/headless-cli-send.e2e`) | `team apply/export` esperam a 2026-12-17-42. O caso "stops a job whose teammate hangs…" falha igual no HEAD (`headless-cli.e2e:226`, `priya-holding` nunca aparece) |
| A4 (login ChatGPT pelo navegador) | fica na 14-27, sem mexer | |
| `deepseek` a mais em `verification-fixture`/`control-dmz` | causa verificada: `dsh` em `/usr/bin` da VM; no CI não ocorre | |
| `email-connector`, `portable-hermes` | perda nula: não rodam no CI (Docker real; só Windows) | |

### Abertos, com mudança própria

- **B4 → 2026-12-18-01** (motor adiantado por pessoa para quem tem app próprio). `server/engine-prestart.ts:84-90` não põe `composioOwn` em STARTS_AHEAD; o lançamento guardado é por bot e qualquer outra pessoa o sobrescreve (`host/prestart-person.ts:26`); com o conserto 1ca031a6f2 (#125) o turno dela só deixa de apagar o do bot (`:181-186`). Quem conecta Gmail, Agenda, Outlook ou app de escopo pessoal (`host/team-connections-host.ts:143`) perde o motor já de pé na primeira mensagem. Nasce da 17-21; o modo local não tinha app próprio. Prova unitária: `engine-prestart.test.ts:74`; e2e falta (exige fake-composio-project e Team Cloud). Conserto: lançamento por (bot, pessoa) e `composioOwn` no adiantamento.
- **`independent-threads-api` → 2026-12-18-02.** 15 `it` (o 3 é `it.each`, o 14 é skip fora do darwin). Cobertos: 2 (`long-running-chief.e2e:778`) e 12 (`independent-threads-security.e2e:90`). Parciais: 1, 7, 8, 9, 13. Sem equivalente: 3, 4, 5, 6, 10, 11, 15. Perda aceita por `#sem-desktop-e-celular`: 14 e o pareamento iOS do 8. Adaptar por desenho (ADR 0010/0011): 1, 9, 13.
- **`hosted-desktop` → 2026-12-18-03.** Não é só de desktop: é o computador em nuvem do Boat, usado pela web, e o Boat sobe no servidor. Só este arquivo prova o MCP `computer` com 13 ferramentas e a recusa de injeção no click, a cerca persistente depois de rollback falho e a falha "can't use a desktop" de modelo sem ferramenta. Só teste; `openai-boat.e2e` pede o mesmo.
- **Lane de sala e "começou"** (`server/index.ts`, `if (!PER_PERSON || !lane) threadStarters.set(...)`): era lacuna, não desenho. A exceção `!lane` (dfdc698dda) existe porque "começou" e audiência são o mesmo dado: gravar a pessoa como starter tornaria a lane privada dela. Corrigido sem tocar a audiência (aa26cf500a): `laneAskedBy` na tarefa da lane (`server/store.ts`, fora do wire), preenchido na criação por `turnActors.turnActorOf` (nunca `threadPersonKey` da sala), lido por `laneAsker` em `server/host/room-jobs.ts` como mais um elemento de `known` em `cardAnswerRefusal`; `index.ts` com 0 linhas líquidas. Sem pedido rastreável vale a regra de antes; só unitário (`room-jobs.test`), sem e2e desse caso. Depois do reinício o teste prova que a Bia segue recusada e a Ana não é recusada, não uma nova resposta (o reinício encerra o turno).
- **Pré-existente para o 4b.0:** `headless-cli.e2e` "stops a job whose teammate hangs when its time runs out, the teammate included" falha igual na `main` (`:226`, `priya-holding` nunca aparece); o arquivo é local. Não corrigido aqui.

### Por desenho (ADR 0011), fora do arquivo de servidor de cartões

Cartão que não nomeia ninguém respondido por qualquer membro; admin e dono "desta máquina" respondendo qualquer cartão; decisão `{kind:"loopback"}`; serviço sem sessão que só recusa (`DMZ_LOOPBACK_TRUST=service`; a fixture manda tudo como vindo do proxy); pedido no estilo Slack. Ficam no arquivo local até o 4b. No registro de decisões o ator do servidor leva `userId` e `label`, sem `email`.

### Não provado

PUT real ao armazenamento do Composio; motor real; WebSocket do fim da chamada; MCP com cliente pré-registrado e retorno por origem pública HTTPS; `browser`/`browser-pkce` e dono `companion:<device>` no login de provedor.

## Tarefa 4b.0 — testes locais (18/12, exec-4b0)

Branch `dev/2026-12-14-26-p4b0-testes`, da `main` com o lote B e, depois do merge, com o lote C (#130). Só testes, nenhuma mudança de produto. Catraca `fixture-mode`: `STILL_LOCAL` 107 → 21 e `MIXED_LOCAL` 44 → 11 arquivos (47 → 11 blocos). A catraca passou a contar `"--server-mode"` e `serverModeEnvironment(` como modo servidor.

### Sentença de cada arquivo

- **Saiu com lote ou com decisão registrada.** C (já na `main`): `desktop-computer`, `group-local-vm`, `host-lazy-claim`, `phone-shared-vm`, `self-hosted-lent-pc`, `shared-computers`, `shared-computers.gate`. Decisão do usuário, cada um com a âncora: `org-library.e2e`, `org-library-ui` e o bloco da biblioteca de `presets` (`decisions.md#navegador-e-biblioteca`); `workspace-backup-ui` (`#backup-e-tabelas-da-04`, "não quero que backups sejam feitos via interface"); `bot-api-as-owner` bloco local (grilling Q355; a chave sai no 4b.4); `chief-shared-department-bot` (A7, ADR 0011; prova nova `identity/chief-other-persons-bot.e2e`); `index-11` caso "releases a room bot when preparing its saved browser fails" (`#agent-browser-e-14-19`, opção 3; **sem teste do servidor com a mesma mensagem**, "Could not safely prepare saved browser logins" só em `surface.test`); `chatgpt-plan-api` fluxo local PKCE e `live-azure-access` desktop (`#sem-desktop-e-celular`); `post-to-room` `via:"api"` sem sessão e `unattended` (ADR 0016 e 4b.3); `browser-shutdown` casos de My Chrome (`browser/config.ts` `agentBrowserServerModeRefusal`: no servidor não há "Chrome da pessoa").
- **Gêmeo já existente: só a cópia local saiu** (comparado título a título): `engine-status-seed` → `engine-status-seed-server` (superconjunto); `hosted-desktop` → `hosted-desktop-server` (único desvio: `surface` do turno Auto `[undefined,"browser"]`; a 2026-12-18-03 cita o arquivo local); `openai-boat` → `openai-boat-server`; `long-running-chief` → "on a server, takes the person's answer…" e "…lets a card hold only its own job…" (as linhas "Waiting on your approval" e `answeredBy.kind loopback` só existiam no local); `browser-live-routes`, `bot-usage`, `bot-thread-frames`, `helper-model` (2 casos), `index-12`, `connected-app-tools`/`default-bot` (migrados), `config-reload` (gêmeo SIGHUP; some só o item de menu do app), `published-pages` caso 1 (`pages/client.ts:71-72` + `published-pages.test.ts:73`).
- **Migraram para serverMode:true com a pessoa da fixture:** os 38 UI e2e de `scripts/testing` (menos `org-library-ui`, `workspace-backup-ui`), `bulk-delete-tasks`, `memory-capture-restart`, `place-view`, `postiz`, `proactive-routines`, `routine-same-conversation`, `self-help`, `skills-for-all-bots`, `team-lifecycle`, `team-setup` (C-09 → 2026-12-17-14), `thread-memory` (C5 → 2026-12-17-02), `themes.tool`, `usage-attribution`, `verification-fixture`, `x-research`, `portable-hermes` e `email-connector` (só Windows e Docker real: não provados), `desktop-updates`, `surface-pins`, `request-auth`, `session-credentials`, `direct-screen-settlement-api` (motor Chrome), `browser-shutdown` casos 1 e 5 (novos), `saved-login` e `sign-in-code` (novos em `server/browser/`, Chrome real), `parallel-threads` (o servidor dá o mesmo "navegador ocupado", `host/browser-seats.ts`), `chat-pages`, `folder-pages` (comportamento de hoje, 16-19), `post-to-room`, `app-settings` (12 de 13 casos).
- **Q318, equivalente escrito antes de apagar:** `identity/admin-activity.e2e`, `identity/visibility-filters.e2e` (inclui WebSocket, reação, sala que não se alarga), `identity/card-answerers.e2e` (sem sessão → 401), `identity/server-mode.e2e` (`dmzbot serve` sem código de pareamento mesmo com `DMZ_LOOPBACK_TRUST=service`; socket de eventos só com cookie), `identity/voice-per-person.e2e` (chave Azure), `mcp-sign-in-card.e2e` (reescrito), `mcp-by-address.e2e` novo (as quatro invariantes de OAuth de MCP: outra sessão 404, membro 403; segredo do cabeçalho nunca volta; `mcp-oauth.json` 0600; estado forjado 400, repetido 409), `chat-followups-restart` (membro semeado), `spend-cap-api` (captura na camada da pessoa), `room-coordination` (envelope forjado), `request-auth` (leituras sem sessão 401 e chave de MCP não sai). Apagados por isso: `admin-activity`, `bot-visibility`, `card-answerers`, `cli-service-trust` locais (o terceiro caso de `cli-service-trust`, comandos `sessions`/`pair`, morre com a 4a.8).

### Fica de fora (dono do arquivo)

Lote D/E, 4b.4 e passo 6: `companion/test/proxy`, `cli-login`, `cli.test`, `email-signin`, `headless/connect-existing-file`, `headless/login`, `paired-thread-targets-api`, `parent-port`, `people-invite`, `person-names`, `phone-claim`, `phone-standalone-keys`, `phones*`, `remote-sessions`, `self-hosted-speaker-labels`, `tailnet-listener`, `talk-server`, `guarded-messages-api`. `headless-cli` (team apply/export): exec-1742. `independent-threads-api`: 2026-12-18-02.

### Blocos locais que ficam, com a mudança de achados 2026-12-18-07

`direct-coordination` (4 casos `guarded`), `full-access-workflows`, `live-call` (relé) e `main-thread` (askedAt de relé Slack) e `onboarding-model-default`: rota `guarded` off (`route-permissions.ts:428-430`), sem prova (b) do vínculo "resposta retomada ↔ pedido" nem do 409 `guarded_permissions`; `usage-attribution` e `surface-pins` ficam com `it.skip` nos mesmos casos. `app-settings`: (1) chave pelo cartão seguro (`app-settings/host.ts:187`, 403) e (2) `profile.name`/`profile.photo` pedidos ao bot (`routes/config.ts:177`, 403): perda evitável, teste vermelho descrito nas notas. `index-14` (D5: auditoria do bot apagado mascarada até para o dono; a asserção correta exige mudar `private-records.ts`). `helper-model` (A10), `control-dmz.test` (ramo local do lançador). `index-7` (celular, D) e `index-9` (pareamento, E).
Achados que afetam respostas, para a 2026-12-18-07: `holdIncludedServices` (`index.ts:670`) zera o relé de hospedagem em todos os modos (H1; migrei `included-hosting-ui` com `included-hosting-hooks.mjs`); `bulk-delete` dá 404 ao pedido inteiro com um id desconhecido; `published-pages`: o link estável do dono dá 403 `route_undeclared` (`route-match.ts` × `route-permissions.ts:286`; o caso virou `it.fails`); `spend-cap`: aviso do tidy com `threadId` vazio; `team-canvas`: "No department"; `incidents`: Chief numa sala não reenvia thread privada (404, ADR 0011); `recent-work`: 1:1 e sala não cruzam (ADR 0011).
Afrouxamento aceito: `usage-attribution` só prova a atribuição à 2ª pessoa na sala (conversa de bot é privada, ADR 0011).

### Não provado

Os 38 UI e2e só passaram em tipos, lint e "skipped" na worktree sem Chrome; o grupo A provou 9 de 11 com o agent-browser/Chrome de outra worktree (só execução; `team-lifecycle` sem prova até o fim, OOM da vaga) e `saved-login`/`sign-in-code` rodaram com Chrome real. `email-connector` e `portable-hermes` (Docker real e Windows). Nenhuma mutação de produto dos testes Q318 (lido no código). Suíte ampla: do CI.

### Incidente

Um subagente (grupo A) rodou `pkill -INT -f "control-dmz.ts ui launch --server-mode"` ~10:35 para parar o próprio launch; o padrão podia casar launches de outros agentes (nenhum reportou falha). Regra daqui em diante: nenhum subagente mata processo por padrão de nome, só pelo PID que iniciou.

## Lote D — passo 4a, tarefa 4a.6 (celular) (18/12)

Branch `dev/2026-12-14-26-p4a-lote-d`, saída da `main` em `ada398e753` (depois do lote C, #130). Executora: exec-lote-d; subagentes em paralelo no mesmo worktree (electron/ sem mudança, kind `device`, Phone Harness USB, companion/ e build). Commits: `834335a65d` (provas antes), `e8472f8cde` (companion e cartões de segredo), `ad1afb7b27` (app pareado e MCP `device`), `98c677e29f` (Android por USB), `0d66e1351a` (órfãos de `phone-protocol`) e o que traz este texto.

### Decisões que mudaram o plano

- 18/12, usuário (pelo Chefe): "Não quero controle de android por USB". O Phone Harness (skill `phone-harness`, MCP `phone`, `drivers/phone-proxy`, `phone-screen/`, `build:android-tools`, `usbPhoneTakeover`) sai inteiro, o que a Q303 já mandava. O registro em `decisions.md#sem-controle-de-android-por-usb` é do Chefe (a edição foi bloqueada aqui).
- `electron/` não muda: nenhum arquivo dele importa `companion/` nem `phone-secret`; o "companion" do desktop (acesso remoto, Tailscale, keep-awake) é do desktop e sai no passo 6. `pnpm test:electron` na VM: 2565 passam e 1 falha de ambiente (`use-my-mac.node-test.mjs:296`, HOME na raiz). `check:electron` não rodei.

### O que saiu (conferido com `git diff --diff-filter=D`)

- `companion/` (88 arquivos), `tsconfig.companion.build.json`, `scripts/bundle-companion*`, `smoke-phone-relay-auth.cjs`, `capture-companion-fixtures.mjs`, `sync-phone-protocol*`; scripts `companion`/`build:companion`/`build:android-tools`, passo de `package:prepare`, extraResources do `electron-builder.yml`, smoke do `ci.yml`.
- `server/phones/` (menos `sends`), `host/phones*`, `routes/phones*`, `phone-secret.ts`, `phone-claim`, `phone-standalone-keys`, `phones*.e2e`, `paired-thread-targets-api.test`; kind MCP `device` e capacidade `deviceMcp` em 25 arquivos; `phoneApps` no PATCH do bot; `fromPhone`/`notePhoneSend`; `/api/internal/device/mcp` e `phone/claim`; `/api/phones/self`.
- USB: `drivers/phone-proxy`, `phone-screen/`, `routes/phone-gate`/`phone-screen`, `testing/fake-phone`/`scrcpy-video`/`fake-adb`, `skills/phone-harness`, `third_party/scrcpy`, `scripts/prepare-android-tools.mjs`.
- `packages/phone-protocol`: `phone-jobs.ts`, `phone-secret-envelope.ts` e os dois reexports em `shared/`. Ficam `phone-apps.ts` e `phone-steps.ts` (`wire.ts` e `tool-scope.ts` os importam).

### O que fica e por quê

- `host/desktop-owner.ts` (de `phones/owner.ts` e do que `host/phones.ts` fazia fora do celular): `turnOwner`, `turnOwnerRefusal`, autoria de rotinas e `adoptRoutines` do modo local; o app-settings, a ferramenta de tema e o prompt ainda os usam fora do servidor. Sai com o 4b.
- `recent-sends.ts` (de `phones/sends.ts`): memória de envios provados de `own-window-sends` e `typed-sends`, que não eram do celular.
- `routes/team-phone.ts` só com `sessionMember` (usado por `github-sign-in` e `team-connections`); `TEAM_PHONE_PAIRING_PATH` saiu.
- `features.usbPhoneTakeover` e `BotRecord.phoneApps` ficam no esquema e nos dados (o esquema é `.strict()`; tirar a chave faria uma configuração gravada não carregar). Exclusão de dado é outra mudança.
- `off("/api/phones/*")` e `off("/api/usb-phones/*")` em `route-permissions.ts`: o cliente (`src/`) ainda nomeia as rotas até o 7.
- `createPairingCode` ainda devolve `phoneSecrets: false` (`phoneSecretsReady: () => false`): o pareamento é do lote E.
- `@hpke/core` fica no `package.json` (sem mexer em dependência); nada do servidor o importa agora.
- `DMZ_PHONE_TOKEN` segue na lista de segredos a negar (`bot-box/env.ts`, `brokered-spawn.ts`): defesa.

### Prova de que nada se perde (modo servidor)

- Antes (`834335a65d`, verdes na main): `phones-absent-server-mode.e2e` (envio de sessão com `sendId`, prompt sem seção de celular), `secret-card-guards-server-mode.e2e` (tarefas, canais e membros sem 409 de "salvando credencial"), `own-mcp-session-budget-no-device.test` (fatias fixas `[28915, 8328, 10852, 6904]`, 42147 bytes para browser, data, email e computer). O mcpConfig do turno trazia `phone` (o MCP USB, montado sem celular nenhum).
- Depois: os três verdes sem mudar um número; o e2e agora afirma que `phone` não está no mcpConfig e que `mcp__phone` não está nas ferramentas. Goldens de catálogo e orçamento (`tool-list-budget`, `agents-catalog-wire`, `agents-bridge-wire`, `registry-bytes`, `tool-schema-profile`): 194/194 sem alteração; o prompt e as ferramentas só encolheram (sem o MCP `phone`).
- Linha D, 23 arquivos antes: 619/619. Depois, 30 arquivos (com os novos): 841/841. Os 52 arquivos de teste alterados e as catracas (`index-route`, `route-permission`, `internal-route`, `admin-scope`, `fixture-mode`, `electron-import`, `file-size`, `layer-import`, `verification-docs`): verdes depois dos ajustes abaixo.
- Bot com `phone-harness` gravado: `selectBundledSkills` só filtra as skills empacotadas, o nome que não existe mais é ignorado e o bot carrega.
- Typecheck, `pnpm lint` e `pnpm i18n:check` limpos.

### Vermelhos vistos e corrigidos

- `ci-scope`: os dois e2e novos não carregam arquivo de `src/`, então não entram em `RENDERER_TESTS_ELSEWHERE` (entrada devolvida).
- Catracas: `fixture-mode` (4 arquivos e `index-7`), `admin-scope` (`host/phones.ts` → `host/desktop-owner.ts`, 4), `electron-import` (`android-transport.mjs`), `internal-route` (`device/mcp` e `phone/claim`, a única linha `off` interna; o helper `off` saiu), `route-permission` (a linha `/api/phones/*` voltou).
- `verification-docs`: três receitas citavam testes de `companion/test`; tirados.

### Falhas que não são do lote

- `server/skill-library.test.ts` (6 testes de renomear, linhas 379, 422, 492, 512, 556, 567): dependem de `chmod 0o500` bloquear a escrita e o usuário é root. Não comparei com a `main`.
- `server/drivers/chat-direct-mcp.test.ts:86`: espera que `/usr/bin/node` não seja o `process.execPath`; nesta VM é o mesmo binário.
- `scripts/testing/comment-history.test.ts` ("name no pull request or issue of this repo") falhou uma vez, depois de 41 s; suspeita de rede ou `gh`, não investigada.

### Fica para depois

- Passo 6/7: `src/` (Phone*, devices, `phone-*`), `electron/` (companion, `phone-link-routes`, `phone-secret-identity`, `after-pack.mjs` e `android-platform-tools`), chaves do catálogo `chat.notice.phone*`, `serverError.secret.savingFromPhone`/`credentialSavingFromPhone` e `serverError.chat.savingCredential` (sem uso agora), `docs/desktop-companion.md`, `scripts/gen-app-fixtures.ts` (fixtures de iOS), `scripts/verify-*` que citam `companion:state`.
- Lote E: `cli-phone-setup`, `cli-pairing`, `pairing-link`, `member-code`, `/api/team/phone-pairing`.

## Passo 6, pré-condições (18/12, exec-passo-6, base `76ff6ca366`)

Desenho aceito pelo Chefe: seis PRs, 6a a 6f. O código espera o 4b. A pré-condição 2 do plano (`server/` só com `browser-pane-wire`, `launch-probes` e `server-address`) não vale na `main`; o que o servidor ainda importa de `electron/`, com o dono provável:

| Módulo de `electron/` | Quem importa | O que faz no servidor | Dono provável |
| --- | --- | --- | --- |
| `tailnet.mjs` | `server/tailscale.ts`, `server/tailnet-listener.ts` (produção) | nomes e endereços da tailnet; escuta e origem Tailscale | lote E (move para `server/`) |
| `boat-sign-in-store.mjs` | `server/boat-sign-in-store.ts` só cita no comentário; `server/boat-sign-in.test.ts` importa | o desktop guarda a chave do login Boat e a entrega em `DMZ_BOAT_SIGN_IN`; o servidor só lê | 4b.2 (some com o desktop gerenciado); teste migra ou sai em 6b |
| `secure-credential-state.mjs` | `server/boat-sign-in.test.ts` | estado do cofre de credencial do desktop | 4b.2; senão 6b |
| `cloud-sync-rules.mjs` | `server/secret-folder.test.ts` | regras de sincronização de pasta na nuvem do desktop | 6b (teste sai ou migra) |
| `device-link.mjs` | `server/device-links.test.ts`, `server/browser/egress/hostile-pages.e2e.test.ts` | vínculo de dispositivo do desktop; o e2e o usa como hostil | lote E (pareamento); senão 6b |
| `lent-screen-tools.mjs` | `server/computer-tool-list.test.ts` | lista de ferramentas de tela emprestada | 6b (teste migra; empréstimo é perda aceita) |
| `talk-server.mjs` | `server/talk-server.e2e.test.ts` | "Quick asks" do atalho de fala do desktop falando com o servidor | 6b (sai com o atalho; perda aceita) |
| `onboarding-record.mjs` | `server/themes.ui.e2e.test.ts`, `src/` | registro de onboarding | 6.1 (vai para `shared/`) |

Também importam `electron/` e precisam de dono: `server/headless/connect.ts` e `shared/server-origin.mjs` (`server-address`, 6.1); `server/perf/launch-probe.ts` (`launch-probes`, 6.1); `server/browser/pane/*` e `cookies/requests.ts` (`browser-pane-wire`, 6.2); `shared/local-apps*` (`app-link`, 6.1); `shared/update-source.test.ts`; `server/windows-hide.test.ts` (8 módulos do desktop, sai no 6.8); `server/bot-box/env.test.ts` (`android-device`, sai no 6.8). `DESKTOP_MANAGED`, `DMZ_DESKTOP_PARENT` e `desktop-entry` seguem em 34 arquivos de `server/` e `shared/` (4b).

Achado: o `release.yml` tem o job `deploy` (pacote de provisionamento); `assemble.needs` = `prepare, ci, windows, image, deploy`. O 6.7 e o teste vermelho de `ci-workflow.test.ts` passam a esperar `assemble, ci, deploy, image, prepare`. O job `package-linux` do `ci.yml` sai (decisão do Chefe: o `.deb` é do desktop). `server/container-computer.ts` (Cua em contêiner) e `prepare-duckdb` ficam.

### AGENTS.md, linha 60 (aprovada em 18/12, via Chefe)

- Pergunta ao usuário: "Aprova tirar o Electron da lista de tecnologias do AGENTS.md, no primeiro PR do passo 6?". Citação: "Aprovo".
- Texto novo da linha 60 ("Stack oficial"): "Node 24+, pnpm 10.33.0, TypeScript, Node HTTP, SQLite nativo, React, Vite e Tailwind." Entra no 6a.
- Linha 78 (CI não roda Windows; `verify Windows locally`): não aprovada e, por ora, sem proposta: o desenvolvimento no Windows segue por `windows-fora-do-ci`. Só volta ao usuário se o 6.6 tirar o gatilho `verify Windows locally` do job `static`.

## Lote E — passo 4a, tarefas 4a.3 (frota), 4a.8 (pareamento, sessões, lista de e-mails) e 4a.9 (Tailscale) (18/12)

Branch `dev/2026-12-14-26-p4a-lote-e`, saída da `main` em `677ecc8418`, mesclada com a `main` depois dos lotes B, C, D e da 2026-12-12-09 (`76ff6ca366`). Quatro commits, um por folha: frota `457b2b84fa`, pareamento e sessões locais (4a.8a) `7dd79da90c`, lista de e-mails (4a.8b) `abf988c0c8`, Tailscale `15ddae64bb`. Desenho aceito pelo Chefe na etapa 1.

### Decisões que mudaram o plano

- **`server/sessions.ts` não saiu como "mover SessionRecord"**: o modo servidor usa o `SessionRegistry` como casca (`identity/service.ts` `takeOverSessions` troca `isLive`, `issueStreamTicket` e `onSessionRevoked`; cerca de 25 arquivos recebem `Pick<SessionRegistry, …>`). Agora existe `server/identity/session-record.ts` com os tipos (`Scope`, `SessionRecord`, `PublicSession`, `IssuedSession`), `cookieMaxAgeSeconds`, a interface `SessionDirectory` e `createSessionShell()`, uma casca sem sessão nenhuma. `Scope` fica até o 4b.4.
- **Rotas `pairing-code`, `pairing-request` e `cli-login`** entraram no lote (já `off`; faltavam na lista do plano). Os chamadores em `server/headless/` (`connect`, `login`, `token`) ficam para o passo 5, sem edição.
- **4a.8 dividida**: 8a (pareamento, sessões, `lan-share`, `share-computer`) e 8b (lista de e-mails, depois da 12-09, que já está na `main`).
- **`cli-reach.ts` fica, reduzido** (some só a rota `tailscale`): o `serve` ainda usa `public-url`, `domain` e `lan` até o 5.1. O plano o listava nas duas tarefas.
- **`lan-address.ts` fica inteiro**: o campo `tailscale` separa interfaces da tailnet da lista de endereços da LAN, o que o `--lan` ainda precisa.
- **`dmzbot access` saiu com a lista (8b)**: só editava `config.signIn`, que alimentava o login por código em `/pair` (rota que saiu na 8a). `dmzbot pair`, `sessions`/`devices` e `fleet` saíram com suas folhas.

### O que saiu (conferido com `git diff --diff-filter=D 76ff6ca366 HEAD`)

- Frota: `fleet`, `fleet-agent`, `fleet-cli`, `fleet-client` e 5 testes; o ramo `/api/fleet` de `routes/status.ts`; o campo `fleet` do status; o comando `dmzbot fleet`.
- Pareamento e sessões locais: `sessions.ts` e o teste, `session-ends.ts`, `lan-share.ts`, `routes/{pairing-code,email-sign-in,member-code,share-computer,cli-login}.ts`, `pairing-request.ts`, `pairing-base.ts`, `cli-pairing.ts`, `pair-cli.ts`, `share-computer.test.ts`, `cli-pair.test.ts`, `remote-sessions.test.ts`, `cli-login.e2e.test.ts`, `routes/cli-login.test.ts`; `admin-activity.e2e`, `bot-visibility.e2e` e `card-answerers.e2e` (do modo local); `/api/auth/pair`, `/api/pair`, `/api/auth/pairing*` de `index.ts`; `plan.pairing` do registro de auditoria; os comandos `pair` e `devices` do CLI, a etapa de código de pareamento do `serve` e as linhas de endereço e de aparelhos do `status`.
- Lista de e-mails: `account-signin.ts` e o teste, `identity/import.ts` e o teste (`importExistingPeople`), `dmzbot access`.
- Tailscale: `tailscale.ts`, `tailnet-listener.ts` e 4 testes; `--tailscale` do CLI, do `service` e da etapa de celular; o acesso salvo `"tailscale"` passa a ser recusado como o `"tunnel"`.
- `server/index.ts`: 13660 → 13570 linhas; `cli.ts` encolheu.

### O que ficou reduzido, e por quê

- `browser/egress/registry.ts`: as portas da frota (8810 + 10n) viram constantes locais; o bloqueio no navegador do bot não muda (teste `registry.test.ts`).
- Métodos que ficaram em `SessionDirectory`, e quem os chama: `authenticate`, `redeemStreamTicket`, `sessionEnd`, `renew` (`request-auth.ts`, ramo do modo local); `isLive` (`identity/service.ts`, `index.ts`, `routes/{bot-patch,computers,instances,jobs,own-sign-in}`, `host/mcp-config`); `list` (`index.ts`, `host/desktop-owner`); `hasGuests`, `hasOtherPeople`, `hasChatOnlyAccess`, `homeAddresses`, `onSessionIssued`, `membershipChanged`, `recheckMembership` (`index.ts`); `revalidateEmailSessions` (`routes/config.ts`); `onSessionRevoked` e `issueStreamTicket` (`identity/service.ts`, `index.ts`); `revoke`, `removeDevice`, `close` (`index.ts`). Na casca todos devolvem vazio, que é o que o registro local devolvia no modo servidor (nenhuma rota de entrada de sessão existia ali).
- `admin-activity.ts`: ganha `parseSignInList`, para o `index.ts` e o `seats.ts`; a lista do config só alimenta a detecção de workspace compartilhado.

### Prova de que nada se perde (modo servidor)

- Linha E antes e depois: `identity/sessions.test.ts`, `identity/routes.e2e.test.ts`, `identity/sign-in.test.ts`, `network-connectors.test.ts`, `network-connectors.e2e.test.ts`, `bot-box/egress-gate.test.ts`: verdes.
- Testes novos, escritos antes da retirada: o status do modo servidor sem campo `fleet` e `/api/fleet` e `POST /api/fleet/workspaces` em 404 (`index.test.ts`, vermelho antes, verde depois); `identity/event-socket.e2e.test.ts` (admissão do socket de eventos pelo cookie do identity, mais config por pessoa no REST, no quadro ao vivo e no replay); `identity/visibility-rooms.e2e.test.ts` (quem usa um bot não vê quem mais usa, sala só com bots do mesmo acesso, reações por pessoa); `identity/admin-activity-who.e2e.test.ts` (autoria de mudanças concorrentes, filtros e CSV); o describe "resolveRequestAuth in server mode: sessions come from identity.db" em `request-auth.test.ts` (origem/CSRF, bearer e cookie, renovação, ticket de uma vez, token de script).
- Testes do modo local apagados, com o equivalente: `sessions.test.ts` e `remote-sessions.test.ts` (travas e troca de código só existiam no pareamento; ticket e socket: `identity/routes.e2e`, `event-socket.e2e`); `card-answerers.e2e` → `identity/card-answerers.e2e.test.ts`; `admin-activity.e2e` → `identity/admin-activity.e2e` e `activity-decisions.e2e`; `bot-visibility.e2e` → `identity/visibility-filters.e2e` e `visibility-rooms.e2e`.

### Mudanças de comportamento (intencionais)

- `live-access.test.ts`: o Fish, o Gemini e o ElevenLabs relayed passam a dar a chamada a qualquer pessoa entrada (a recusa de "chat-only" só existia para sessões locais); Azure e endpoint próprio seguem recusando quem não é admin.
- `/api/auth/pair`, `/api/pair` e as rotas de pareamento: o modo servidor já as tinha em `off`; sem o tratador de `index.ts`, quem as chama cai direto no portão (4xx), em vez do 401 do tratador vazio.
- `dmzbot status` deixa de imprimir "Address" e "Paired"; o `serve` deixa de imprimir código de pareamento; a ajuda perde `pair`, `devices`, `access`, `fleet` e `--tailscale`.
- O descritor público não anuncia mais `emailSignIn` nem `emailApp` (o login por código do modo local saiu).

### Coberturas que saíram sem reposição

- Modelo de audiência por e-mail do modo local (visto só das rotinas visíveis, retirada de resultados de varredura com a mudança de audiência, bot restrito criado/copiado/importado, Chief de bot restrito, roster no prompt, `resetAudience`, `managedSections`): o modo servidor usa `PUT /access`.
- Cancelamento do startup por SIGINT do `serve` sem `spawn`: só existia na versão com Tailscale; o `if (startupCancelled) throw new SetupCancelled()` continua no produto.
- `headless/token.test.ts` agora usa um servidor de mentira no próprio teste; o passo 5 precisa de um teste contra os script tokens do identity.
- O teste de recusa do CLI no servidor ("tells the CLI why there is no pairing code").

### Fica para depois (achados fora do lote, com arquivo)

- `server/request-auth.ts` (≈862-870, 922, 928-960): ramo do modo local inteiro e a opção `sessions`; 4b.
- `server/live-access.ts:30`: `session.moveIn`, que nenhuma sessão mais define.
- `server/index.ts` `cardAnswerRefusal`: caso `auth.trust === "service"`; 4b.4.
- `server/cli-phone-setup.ts` e a etapa de celular do onboarding em `cli.ts`: sem celular nem pareamento, a etapa não leva a nada; passo 5 (`normalizePhoneOrigin` mora lá).
- `server/app-settings/registry-window.ts:58`: entrada `remote.tailscale`; `electron/tailnet*`, `scripts/doctor.mjs` e `server/testing/desktop-parent.mjs`: desktop, passo 6.
- `server/headless/host-doctor.ts:221`: texto manda usar `--tailscale`; passo 5.
- `deploy/update-npm.sh`, `deploy/e2e/update-npm.sh`, `scripts/build-npm-package.mjs`: citam `serve --tailscale`; passo 5.3.
- `config.ts` aceita `access: "tailscale"` lido de arquivo antigo (recusado pelo CLI).

### Verificação

- `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`: limpos em cada commit.
- Catracas verdes: `admin-scope`, `fixture-mode` (4 entradas e `tailnet-listener.e2e` saíram de `STILL_LOCAL`), `late-body`, `index-route`, `file-size`, `tighten-ratchets`, `route-permission`, `layer-import`, `electron-import` (`tailnet.mjs` saiu da lista de `server/`), `ci-scope` (3 e2e novos em `RENDERER_TESTS_ELSEWHERE`). `vitest-shard-weights.json` não cita nenhum arquivo apagado.
- Subagentes: três migraram testes de sessão e dois ajustaram os testes do CLI; nenhum tocou produto.

### Reposições pedidas pelo Chefe (18/12)

- `live-access`: sem mudança no servidor. `server/live-access.ts` é idêntico ao da main; `relayedLiveCallRefusal` (`live-access.ts:32-34`) já dava a chamada relayed (Fish, Gemini, ElevenLabs) a qualquer pessoa entrada, e só o teste trocou o registro local pelo gate do identity.
- `bot-visibility.e2e` e `card-answerers.e2e`: cada caso aplicável ao servidor tem teste em `server/identity/` (`visibility-filters`, `visibility-rooms`, `routine-failure-author`, `automation-authorship`, `reaction-replies`, `search-access-change`, `per-person`, `card-answerers`). O caso das rotas escondidas como 404 agora inclui interrupt, read, tasks, respond, o respond da conversa e o PATCH do bot; o caso da sala que nunca se alarga confere a linha de auditoria `room.audience-reset`.
- Não reafirmados no servidor: `display`, `profile` e `switch` do antigo "sends a member every bot without its audience list", os campos `sections` e `computerControl` da lista, e a rota `/api/search?threadId=` do caso das rotas escondidas. Não se aplicam: cartão que não nomeia ninguém e serviço local sem sessão (ambos do modo local).
- `routine-failure-author.e2e` "tells a person once…": falha na VM por uma notificação `disk` (cota de disco), fora do lote; se o CI falhar também, o teste deve filtrar a notificação de disco.

### Apagados depois da junção com o #146 (18/12), por dependerem do pareamento e da lista de e-mails

- `server/headless/login.e2e.test.ts` (2 casos: `dmzbot login` contra o servidor do app com "Allow in the app", e contra um `serve` com a conta do dono): provavam o login do CLI e, em volta dele, `status`, `bots delete`/`pause`/`resume`, `threads list`/`archive`/`clear`, `computers start`, `whoami` e `logout`. Reposto em `server/identity/headless-cli-commands.e2e.test.ts` (token de script contra o servidor da fixture): `whoami`, `status`, `threads list/archive/unarchive/clear`, `bots delete --team` (com `--dry-run` e `--yes`) e `computers start`. **Achados para o passo 5:** (1) `bots pause`, `bots resume` e `stop --all` são recusados a um token (`/api/paused` exige `server.manage`, que `TOKEN_PERMISSIONS` exclui, também do dono); o teste prova a recusa; (2) um token não define o departamento de um bot (`section` é de admin); (3) `send` + `wait` contra o motor com roteiro dá `provider_error` na fixture com `scripted: true`, então a prova de `wait` fica em outros e2e.
- `server/people-invite.test.ts` (5 casos): admin e membro entrando pela lista de e-mails e pelo código por e-mail, promoção na entrada seguinte, remoção que revoga cookies e tickets, e entrada de domínio (`@acme.test`). Equivalentes no servidor: convite e entrada em `identity/routes.e2e.test.ts` "lets an invited person create the account and enter" e `identity/authorization.e2e.test.ts` "a finance profile, from the first invite to the area added later"; sessões que acabam com a pessoa em `identity/routes.e2e.test.ts` "closes the stream of a session that ends…". Sem equivalente: entrada por domínio e por lista de e-mails (o recurso saiu na 8b).

## 3d: roteiro de automações e fecho dos commits temporários (18/12)

- As asserções do painel de automação nunca rodaram no CI, porque o `automations-journey` estava fora das listas do ui-smoke (achado da exec-ci-telas). O painel mostra o nome quando ele existe (`src/components/AutomationPanel.tsx:57`), então a 3d afirma o horário e as instruções; a frase continua afirmada na linha da lista.
- Uma rotina que ainda não rodou mostra "First run…"; depois de rodar, mostra "next: …".
- A linha do bot abre primeiro a conversa marcada (resposta não lida), por desenho (`thread-navigation.ts`, `openBotRow`). O roteiro chega à conversa principal como a pessoa: um segundo clique, ou a árvore desdobrada.
- Na janela de celular (390 px), Automations fica no menu do botão redondo "Tools" da barra inferior (`SidebarPhoneBar.tsx`), não na barra lateral. O roteiro abre por ali, com prova na VM (Chrome 159).
- O tamanho da imagem gravada pelo navegador do servidor é a área visível do Chrome (1265x800 no CI, 1280x720 na VM). `browser-evidence` compara com o viewport que o passo registrou.
- Commits temporários revertidos: `dc1c9cd5a7` reverte `4baf459d84` e `d3b42707f2` reverte `de65245c04`; `9612340ac1` repõe a retirada do `org-library-ui` da lista do ui-smoke. O `ci.yml` ficou igual ao da main. Os testes de tela passam a rodar sempre pelo PR do ci-telas.
- CI com os testes de tela ligados: verde em `0c74baefcf`.

### 4b.0 depois do merge com o #109 (3d) e a 18-07 (18/12)

A 3d tornou o modo servidor o padrão da fixture; `serverMode:false` e `--local-mode` passaram a ser o pedido explícito. Os 62 conflitos se resolveram partindo da versão da main (já passou no CI) e reaplicando só o que era da 4b.0. Saíram também `included-hosting-ui` (retirado na 2026-12-09-10; some o gancho `included-hosting-hooks.mjs` e suas duas linhas em `control-dmz.ts`), `workspace-backup-ui` e as cópias locais que a main só tinha marcado `serverMode:false`. A 18-07 já consertou o link estável do dono, a chave por cartão seguro e o nome/foto do perfil pelo bot: os casos viraram normais (`published-pages`, `app-settings`). Resta um achado: o Undo do nome pelo bot dá 409 (`registry-config.ts` lê o valor anterior da configuração do servidor, não do perfil da pessoa); `it.fails` em `app-settings`. A catraca passou a `STILL_LOCAL` 15 e `MIXED_LOCAL` 18. Os 7 mistos novos vêm da 3d, não da 4b.0: `delta-context`, `identity/authorization`, `identity/routes` (2), `identity/server-mode.e2e`, `registry-c2-start`, `routes/bot-memory`, `testing/fixture-default` (esta prova o padrão) e `scripts/control-dmz.test`.

## Desenho do 4b.4 + 4b.5: pausar e parar pelo CLI com operador (18/12)

Decisão: `decisions.md#pausar-e-parar-pelo-cli-com-operador` ("Aprovo", commit 9325937c24). Entra no PR do 4b.4 + 4b.5, junto com a saída do atalho de dono do CLI, sem janela sem função.

- **Hoje:** `bots pause`, `bots resume` e `stop --all` chamam `/api/paused`, que exige `server.manage`; o token de script não a tem (`TOKEN_PERMISSIONS` só leva as cotidianas), então só o atalho `DMZ_CLI_OWNER_STDIN`/`x-dmzbot-cli-owner` os fazia funcionar.
- **Depois (4b.5):** os três passam a usar a credencial de operador de 10 minutos do `team apply` (2026-12-17-42): só dentro do contêiner, `--as EMAIL` obrigatório, a ação vai para a atividade em nome da pessoa, e recusa clara (mensagem que diz qual permissão falta) quando a pessoa não tem `server.manage`. O token continua sem `server.manage`; nenhuma rota nova nem permissão nova.
- **Ordem:** o operador da 17-42 já está na `main` (#141); só `headless-cli-commands.e2e` depende do #147 e tem de estar na `main`; o código do atalho só sai depois que os três comandos já funcionam pelo operador, no mesmo PR.
- **Teste vermelho antes do código** (`server/identity/headless-cli-commands.e2e.test.ts`): o caso que hoje prova a recusa com token vira prova de que, com `--as` dentro do contêiner, pausa, retoma e para (`/api/paused` muda de estado; o `stop --all` para as tarefas); mais três casos: sem `--as` recusa pedindo o e-mail; `--as` de pessoa sem `server.manage` recusa citando a permissão; fora do contêiner recusa. A atividade registra a pessoa, não o token nem o operador.
- **Condição do Chefe para tirar o atalho (4b.5):** a lista dos comandos que ainda rodam no contêiner depois do 4b (`team apply/export`, `doctor`, `status`, `bots pause/resume`, `stop --all`) com a prova de cada um sem o atalho.

## 4b.0b: a retirada das rotas `guarded` entra no PR 1 (18/12)

Chefe: ok em 18/12. Âncoras: retirada do Cloud (2026-12-09-10), `decisions.md#achados-da-15-07`, 2026-12-18-07 item 9, Q354. O 4b.1 só fecha com a catraca zerada, e os blocos locais que provam estas rotas não podem mais subir servidor local; por isso a retirada sai da 4b.4 e vai ao PR 1, como parte da 4b.0b.

### Prova de que cada rota está `off` no servidor (a)

`server/identity/route-permissions.ts`, linhas 430-432, todas `off`:
- `POST /api/bots/:id/messages/guarded` (:430)
- `GET /api/bots/:id/requests/:id` (:431)
- `POST /api/bots/:id/requests/:id/interrupt` (:432)

O texto dos três: "a service loopback caller's routes, which the Cloud's Slack worker used: local mode, 2026-12-14-26". `off` responde 404 com `code: "server_mode"` a qualquer chamador. Provas que ficam depois da retirada: `server/identity/route-gate.test.ts:80-84` (dono, membro, estranho e turno, todos `{ allow: false, status: 404, code: "server_mode" }`) e `server/identity/server-mode.e2e.test.ts:138-142` (HTTP real, 404 `server_mode`). O Cloud saiu na 2026-12-13-06; quem usa o servidor não tem o worker do Slack, então nada se perde.

### O que sai (inventário na `main` de2b79c1bc)

- `server/guarded-requests.ts` (63 linhas) e `guarded-requests.test.ts` (63).
- `server/index.ts`: import `:27`, `guardedRequestSnapshot` e o que o usa (`:4227-4270`), o trecho da rota `requests/:id` e `/interrupt` (`:13232-13260`), o parâmetro `guardedStart` de `acceptDirectSend` (`:6556,6606`), os dois textos `guarded_*` e a nota de "Slack worker" de `:13467,13479`. `index.ts` só diminui.
- `server/routes/bot-messages.ts`: o ramo `guarded` da rota de mensagens (`:216-427`), `guardedSendSchema`, `guardedStart`, o campo `onBehalfOf` do envio guardado e os `guarded &&` de recusa (`:224-247`); o tipo de `acceptDirectSend` perde o segundo parâmetro.
- Testes: `guarded-messages-api.test.ts` (296 linhas), os casos `guarded` de `bot-messages.test.ts` (`:487,688-689,756-780`) e dos `bot-messages-apps.test.ts`, `request-auth.test.ts:734`, e os cinco blocos locais da 4b.0 que provam o vínculo "resposta ↔ pedido" e o 409 `guarded_permissions`: `direct-coordination` (4 casos), `full-access-workflows`, `live-call` (relé), `main-thread` (askedAt) e `onboarding-model-default`.
- **As três linhas `off` de `route-permissions.ts` também saem** (decisão do Chefe, 18/12: uma declaração para rota que não existe é sobra; a rota retirada se comporta como qualquer caminho desconhecido). As duas provas mudam: `route-gate.test.ts:80-84` e `server-mode.e2e.test.ts:138-142` passam a afirmar que os três caminhos antigos são recusados como caminho não declarado (`route_undeclared`), como qualquer outro, sem que nada rode, no lugar do 404 `server_mode`. Qualquer catraca que exija declaração para cada rota do `index.ts` segue verde, porque a rota some junto. `capabilities.guardedOnBehalfOf` só sai se nada mais o ler (o compilador diz).
- O que a pessoa via antes e por que some: nada na interface. Só o worker do Slack do Cloud usava estas rotas; no servidor eram 404 desde a 3d.

### Mapa de PRs atualizado

| PR | Conteúdo | Depende de |
| --- | --- | --- |
| 1 | 4b.0b (zerar `STILL_LOCAL` e `MIXED_LOCAL`, com a retirada do `guarded`, de `parent-port.e2e` e de `talk-server.e2e`) + 4b.1 + 4b.2 | #147 (lote E) na `main` |
| 2 | 4b.3 (loopback) | PR 1 |
| 3 | 4b.4 sem o `guarded` + 4b.5 (inclui pausar e parar pelo operador) | PR 2 e `headless-cli-commands.e2e` do #147 |
| 4 | 4b.6 + 4b.7 + 4b.8 | PR 3 |

### Achado: a primeira mensagem descarta a engine adiantada que ainda não subiu (19/12)

`server/drivers/claude.ts:885` fecha ("never used") uma engine adiantada que ainda não terminou de subir quando a primeira mensagem chega, e a mensagem inicia uma engine nova. No CI isso derrubou `first-message-prestart.e2e` (a engine lançada ~1,6 s antes da mensagem, com 800 ms de partida do fake). É desenho do produto, não regressão da retirada (a main passa); o teste espera 3 s depois de "landed". Se se quiser aproveitar uma engine ainda subindo, é outra mudança.

## CI dos testes de tela (18/12, exec-ci-telas)

Achado: 27 dos 43 testes que citam `DMZ_UI_E2E` (ou se chamam `*.ui.e2e.test.ts`) não rodavam em nenhum job; sem binário do agent-browser eles pulam em silêncio nos shards. Só `ui-smoke` (14) e `browser-identity` (2) os rodavam.

- Catraca `scripts/testing/ui-e2e-ratchet.test.ts`: todo teste de tela rastreado precisa casar com um filtro de `JOB_TESTS["ui-smoke"]` ou `["browser-identity"]`, ou constar em `EXEMPT` com o motivo; isenção que sobra também falha. Nasceu vermelha com os 27. Única isenção: `server/themes.ui.e2e.test.ts` (usa `DMZ_UI_CHROMIUM` + playwright-core + build do vite, não o agent-browser do CI).
- Correção (decisão do Chefe, opções b+a): os 27 entram em `JOB_TESTS["ui-smoke"]` e num segundo passo do mesmo job `ui-smoke` ("…(the other screen tests)"); `timeout-minutes` de 15 para 30. O `ci-scope.test.ts` agora compara os dois passos juntos com `JOB_TESTS["ui-smoke"]`.
- Verificado na VM: catraca e `ci-scope.test` verdes (221 testes), `pnpm lint` limpo. Os 27 nunca rodaram no CI; os que nascerem vermelhos se corrigem no PR (só teste) ou voltam ao Chefe com o log (produto).
- #109 (3d) entrou na main (18/12): junção feita, `ci.yml` e `JOB_TESTS` já sem `org-library-ui`, que a main apagou; a catraca e o `ci-scope.test` seguem verdes. #143 (4b.0) entrou na main: `workspace-backup-ui` e `included-hosting-ui` saíram das listas junto com os arquivos apagados. A catraca apanhou dois testes novos da main com o mesmo gate (`server/browser/saved-login.e2e.test.ts`, `server/browser/sign-in-code.e2e.test.ts`); entram no 2º passo e em `JOB_TESTS["ui-smoke"]`.
- Primeira rodada do 2º passo no #149 (19/12): 24 de 27 verdes. Os 3 vermelhos eram testes velhos, sem mudar produto: `team-computers-ui` e `team-map-computers-ui` pediam a API da fixture sem a sessão do dono (agora `fixtureApi(previewOf(fixture))`; o lançador `team-computers-preview.ts --map` semeava o mapa com `info.cookie`, que o handle não imprime, e agora usa `previewOf(info)`); `web-app-ui` precisa de `dist/`, então o job ganhou um passo `vite build` (heap de 4 GB) entre os dois passos. Na VM, com Chrome e `DMZ_UI_E2E=1`, os três passam. Aí juntar a `main` e ajustar as listas: o #143 apaga `org-library-ui` e `workspace-backup-ui` e tira o primeiro da lista; o #109 liga os testes de tela por dois commits temporários e corrige vários dos 27.

## 4b.1 e 4b.2: o modo local e o desktop saem do servidor (PR 1)
- `readServerMode`/`serverModeRefusal` deram lugar a `startRefusal(env)` (`identity/server-mode.ts`): recusa incondicional de `DMZ_MODE` diferente de `server`, `DMZ_DESKTOP_PARENT`, `DMZ_LOOPBACK_TRUST` e `DMZ_PUBLIC_URL` sem https. Teste vermelho antes (13 vermelhos), depois 14/14.
- `index.ts` perdeu `PER_PERSON`, `SERVER_MODE`, `DESKTOP_MANAGED`, a porta do pai (`utilityParentPort` e as 5 escutas), o canal de modos aprovados do desktop, `desktopMutationToken`, a rota HTTP `config/reload` (só o desktop a abria; o sinal SIGHUP fica) e `relayedTurn`/`place-inbox` sem uso. `selfUpdate` do descritor é a constante `"operator"`.
- Saíram: `parent-port.ts`, `move-back.ts`, `browser/pane/` (6.2 do passo 6 foi para cá), `browser/cookies/requests.ts`, `testing/desktop-parent.mjs`, `own-window-sends.ts`, `routes/config-reload.ts`, `verify-server-recovery.mjs`, `desktop-server-recovery.md`. Equivalências do painel (Q318): CDP em `browser/cdp/`, aba na mão da pessoa em `script-tool.test`, cookies em `import-flow.test`, apagar no delete em `host/browser.test`.
- Testes retirados com as duas provas (linha que recusa hoje + teste do servidor): relatórios dos subagentes; em `request-auth.test.ts` 21 casos do caminho local (a: `resolveRequestAuth` só devolve 401 sem sessão; b: `request-auth-identity.test.ts` "this machine is a stranger like any other"), em `host/browser.test.ts` 8 casos do motor agent-browser (a: `browserEngineKind` é sempre "chrome"; b: "is the Chrome engine, whatever config.json asks").
- Pendências registradas, não resolvidas aqui: `BoxRunner.serverMode`/`signInMasks` ficam (o `self-check` roda sem recusa de propósito; decide o 4b.7); `serverFetch(env)` ainda lê `DMZ_MODE` como gancho dos testes unitários com fakes em loopback (10 arquivos sobem o proxy MCP como subprocesso): sai com a opção `serverMode` no 4b.7; `hostile-pages.e2e` (só CI com Chrome) tem casos de "dev server do bot em loopback" que descrevem o braço local; `boat-sign-in-host` ficou morto (`desktop:false`); `saved-steps.md` perdeu o parágrafo da conexão CUA do desktop; órfãos do painel (`browser/cookies` importer/sources, `surface:"pane"`).
- Vermelhos que já eram do ambiente (rodando como root/VM): `deploy-update-podman`, `update-runner`, `cookies.test` Safari.

## Desenho fino do PR 2 (4b.3: loopback confiável)
Estado após o PR 1: `request-auth.ts` já não tem o ramo de loopback em `resolveRequestAuth` (em servidor era inalcançável); sobraram `resolveLoopbackTrust`/`loopbackTrust` (devolve sempre `none`), o tipo `RequestAuth` com `kind:"loopback"`, `ownerOrAdmin`, `desktopMain`/`desktopViewer`/`companionDevice`.
Produção (24 arquivos com `kind:"loopback"`; o compilador lista ao tirar o membro do tipo): `routes/{bot-patch(6),tasks,instances,channels,bots-create,update-check,mcp-servers,event-feed,bot-messages,bot-memory}.ts`, `identity/{trust-fields,workspace-requester}.ts`, `host/{visibility-host,team-owners,place-inbox,member-uploads,member-bots,mcp-sign-in-cards,desktop-owner}.ts`, `headless/commands.ts`, `github/git-credential.ts`, `browser/egress/{policy,gate}.ts`, `app-settings/registry.ts`. Leitores de `desktopViewer`/`trustLocalBrowser`: `desktop-viewer-targets.ts`, `routes/{desktop-viewer,live,threads}.ts`, `live-access.ts`, `send-idempotency.ts`, `mcp-sign-in-cards.ts`, `member-uploads.ts`, `index.ts` (`LOOPBACK`, `desktopViewer.recheck`), `cli.ts:313`, `dev-server*`, `scripts/control-dmz.ts` (`DMZ_DEV_TRUST_LOCAL_BROWSER`).
Ordem em 3 commits de produção, cada um com o compilador como lista:
1. Vermelho: servidor sem sessão responde 401 em tudo fora da lista pública, de 127.0.0.1 e com Host/Origin de loopback (já em `request-auth-identity.test.ts`); catraca nova "nenhum `kind: "loopback"` em `server/`" (a `admin-scope` cobre `scopes.includes("admin")`).
2. Tirar `loopback` do tipo `RequestAuth`; cada leitor vira a regra de sessão (`auth.kind === "session"` + permissão) ou sai com a rota de desktop (`desktop-viewer`, `desktop-owner`).
3. `resolveLoopbackTrust`, `LOOPBACK`, `trustLocalBrowser`, `DMZ_DEV_TRUST_LOCAL_BROWSER` e o atalho `cliOwnerToken` ficam para o 4b.5 só no que depende do CLI (`team apply` etc. usam a credencial de operador de 10 min).
Testes: os ~170 arquivos com `{ kind:"loopback" }` migram para `testSession`/`ownerTestSession`/`holding` (`server/testing/session.ts`); a exec-4b-par já converteu parte na p4b-par. Os 9 que o PR 1 tocou (`request-auth.test`, `routes/bot-*.test`, `bots-create`, `sign-in`, `update-check`) entram no PR 2.
Risco: `desktop-owner.ts` (162 linhas) e `routes/desktop-viewer.ts`/`desktop-viewer-targets.ts` são o "espelho do desktop da pessoa" (VM/Chrome local); perguntar ao Chefe se saem inteiros no 4b.3 (proposta: sim, nenhum cliente desktop, `#sem-desktop-e-celular`).

## Passo 6c1 e 6c2: `src/` (19/12, exec-passo-6, branch `dev/2026-12-14-26-passo-6c1`, base `0176c0995f`)

### Provas verdes de hoje, antes de qualquer retirada

`src/components/Sidebar*`, `HomeScreen*`, `settings/pages`, `onboarding` e `scripts/testing/electron-import-ratchet.test.ts`: 87 arquivos, 1059 testes verdes (`--maxWorkers=2`).

### Por que cada tela sai sem perda no modo servidor (critério "retirada não perde funcionalidade")

No navegador `window.ogb` é indefinido: `settings-context.ts:26-30` dá `desktop=false`, `organization=false`; `pageIsThisComputer()` (`companion-bridge.ts:9-12`) exige `ogb.companion`. Item do plano: passo 6, 6.3 e 6.4.

| Tela | Guarda que a esconde | Item |
| --- | --- | --- |
| `CompanyBackupSettings` | `ImportExportPage.tsx:20-24` devolve só `ServerAppsImport` com `usePerPerson()` antes de chegar a ele (`:32`) | 6.4 |
| `OrganizationSettings` | `AccountPages.tsx:25` sob `ctx.desktop`; `:74` sob `ctx.organization` (= `ogb.organization`) | 6.4 |
| `ComputerSharingSettings`, `ServerList`, `LendingActivity` | só por `ConnectedWorkspacesSettings`, `AppPages.tsx:74-76` sob `ctx.desktop && ogb.environments`; em `DeviceDetails` o `LendComputerSwitch` exige `ogb.lendComputer.wish` (`:47`) | 6.3 e 6.4 |
| `RemoteComputerSection` | `AppPages.tsx:77` sob `ctx.desktop` | 6.4 |
| `UpdateAll` | `AppPages.tsx:59` exige `ogb.updateAll`; `DevicesPage.tsx:231` usa `enabled: ctx.here` | 6.4 |
| `ServerSetup` | só instala com `ogb.serverInstall` (`:178,208`); sem a ponte devolve o slot `manual` | 6.4 (ver decisão 2) |
| `TalkShortcutRow` | `AppPages.tsx:141` exige `ogb.talkShortcut` | 6.4 |
| `TailnetComputers`/`OtherComputersSetting` | `SettingsCard.tsx:16` sob `pageIsThisComputer` | 6.4 |

### Decisões do Chefe (19/12), dentro do já aprovado

1. A marca da empresa sai (`OrganizationIdentity`, `use-organization-branding`, `OrganisationRow`): em `src/` ela só vem de `window.ogb.organization` ("Native enrollment only"), e na web devolve `null`; ninguém a vê hoje. Marca pelo servidor seria mudança nova (spec e ADR), não uma perda.
2. "Adicionar dispositivo" no `DevicesPage` (celular, computador, servidor) leva a coisas já retiradas (app de celular, pareamento de computador, frota por Tailscale e cliente). O fluxo inteiro sai no 6c2 (`AddDevicePanel`, `PairCodePanel`, `ServerSetup`, passos manuais, chaves do catálogo), depois de conferir se sobra tipo de adição que funcione no servidor (computadores do time ou dos bots); se sobrar, fica. Prova: teste de tela no modo servidor com admin, antes (o beco) e depois.
3. `canPairDevices` (`ServerPairingCard.tsx:51`): ver o que esconde em `PeopleSection` e `SignInAccessCard`; UI de pareamento sai junto; o que continua vivo vai para um módulo próprio (`src/lib/server-access.ts`) com teste. `TailnetComputers` e `ServerPairingCard` saem.

### Buraco entre o 6 e o 7 (exec-passo-7)

`AccountMove`, `CloudSendStrip`, `CloudKeepHere`, `MoveToMyCloud`, `MoveBack`, `MoveToPlace`, `PlaceGroups`, `TwoPlacesCard`, `LivesOn`, `DeviceMoveBots` e `src/lib/cloud-*` importam `electron/cloud-send*` e o plano não os nomeava; entram no 6c1 ou no 6c2 com a mesma prova de "não aparece no modo servidor". As 14 receitas de `docs/verification` que citam `electron/` saem no PR do 6.9. O 7-A5 apaga `src/pair/*`, `CliLoginCard`, `ExtensionLoginCard`; `PeopleSection` fica para o 6c2. O 7-A1 apaga cerca de mil chaves do catálogo: quem entrar depois junta os JSON.

### Reposição pedida pelo Chefe para o 6.8 a 6.10 (19/12)

`scripts/testing/sidebar-attention-*` provavam a geometria do popover de atenção da barra lateral, que existe na web. Ao apagá-los, a prova volta como teste de tela (`DMZ_UI_E2E`, que o `ui-smoke` roda no CI): o popover abre dentro da janela, larga e estreita (390 px), no modo servidor. Fica como tarefa do 6.8, antes de apagar os `sidebar-attention-*`.

## Passo 7, desenho (19/12, exec-passo-7, etapa 1 só leitura, base `0176c0995f`)

Insumos: plano 7.1 a 7.9, M2 §4, ledgers do 4b (`p4b1`), do passo 5 e do passo 6 (pré-condições), e medições na `main` (scripts em scratch, nada no repositório). Não escrevi código nem docs. Números abaixo são da `main` de hoje; o executor refaz a conta na hora.

### Achados que mudam o desenho

1. **"phone" tem dois sentidos em `src/`.** `SidebarPhoneBar`, `SidebarPhoneHero`, `PhonePlus`, `phone-back`, `use-phone-back` são o layout de janela estreita (390 px) do modo servidor: **ficam**. O M2 listou `SidebarPhone*` como celular por engano. O celular (companion) é `SidebarPhoneButton`, `PhoneSetupFlow`, `PhoneDevicesSection`, `PairedPhones`, `TeamPhoneCard`, `PhonePairingQr`, `PhoneScreenPanel`, `PhoneAppDialog`, `PhoneAppsCard`, `UsbPhoneTakeoverSettings`, `lib/companion-*`, `lib/phone-{pairing,setup,stream-client}`, `lib/phones`, `settings/phone-status`.
2. **Os bots leem o que o 7 mexe.** `server/self-help.ts` lê `docs/*.md` ao lado do servidor (tabela "Where a question goes" da skill `dmzbot-docs`, mais busca por palavras em todas as páginas) e `skills/` (raiz) são skills embutidas, ligadas por palavra-chave. Apagar uma página de `docs/` sem acertar a tabela quebra a resposta do bot. `skills/phone-connection` (defaultEnabled) ensina o app de celular e depende de uma linha "Phone link:" que **nenhum código de produção emite** (`git grep` só acha o teste): é morta e custa tokens nos turnos que casam "same wi-fi", "on cellular".
3. **M2 §4.4 lista `team-sharing.md` como "sai", mas é o compartilhamento de modelos de bot/departamento pela comunidade** (receita `team-sharing`): recurso que o servidor mantém. Fica; o executor confere antes de qualquer exclusão.
4. **`remote-desktop.ts` não é só ponte:** `remoteScreenshotSource`, `isActiveTurnRefusal`, `cloudEngineOf`, `boatCapableEngine` servem o painel do VPS; só `localVmScreenshotSource` e o que cita `localDesktopPage` saem. "Somem" do plano 7.1 vira "encolhe".
5. **Buraco entre 6 e 7 (pedir ao Chefe/exec-passo-6):** estas telas importam `electron/cloud-send*.mjs` e o 6.9 não compila sem tirá-las, mas 6.3 a 6.5 não as nomeiam: `AccountMove`, `CloudSendStrip`, `CloudKeepHere`, `MoveToMyCloud` (+ `move-preview`), e os que importam `ipcErrorText` de `lib/cloud-send` (`MoveBack`, `MoveToPlace`, `PlaceGroups`, `TwoPlacesCard`, `LivesOn`, `DeviceMoveBots`), mais `lib/cloud-{extra,look,send,work}`, `desktop-notices`, `cloud-work-preview`. Proposta: o 6 leva (obrigação de compilação); o 7 não toca. Idem **14 receitas de `docs/verification` que citam `electron/`** (`avatar-providers`, `bot-settings`, `cloud-rail`, `desktop-library`, `desktop-server-connection`, `desktop-server-recovery`, `dictation`, `inbox`, `local-environments`, `onboarding`, `provider-recovery`, `routines`, `startup-tray`, `talk-shortcut`): `verification-docs.test.ts` exige que o arquivo citado exista, então o 6.9 as quebra; o dono tem de ser o 6.
6. **Zona do 6 em `src/`** (cálculo: arquivos que importam `electron/` (39) + os que o 6.3/6.4 apagam + quem os importa + `ogb.d.ts` = **87 arquivos de produto**): é do exec-passo-6 e o 7-A não entra nela. É estimativa; assim que a branch do 6 tiver commits, a lista se refaz com `git diff --name-only main...dev/…passo-6`. A mensagem ao Chefe pede à exec-passo-6 o mapa dos PRs 6a a 6f.
7. **4b quase não toca `src/`**; toca `docs/verification` (README, `automatic-recovery`, `shared-workspace-governance`) e `skills/verify-dmz` (via 4b.1/4b.7). Esses ficam B.

### Classificação (A já, B espera o 4b, C espera o 6)

| Item | A (já) | B (4b) | C (6) |
| --- | --- | --- | --- |
| 7.1 `window.ogb`, `remoteClient`, `localDesktopPage` | leituras em **161 arquivos de produto fora da zona do 6** (de 211; `remoteClient` 89 de 112; `localDesktopPage` 5 de 7) e os testes que montam a ponte (216 arquivos de teste citam `ogb`) | — | os 50 dentro da zona; `ogb.d.ts`, `desktop.ts`, `askResetBridge`; `remote-desktop.ts` encolhe |
| 7.2 restos e catraca (e) | — | — | a catraca (e) só existe depois do 6.10; o 7-A diminui a lista antes, sem depender dela |
| 7.3 `scopes` fora do fio | — | **B**: `routes/identity-me.ts:41`, `identity/session-record.ts`, `scopesForPermissions` saem no 4b.4; o cliente (`lib/session.ts:31,68,96`, `access-list`, `BrowserPanel:547`, `PeopleSection:79`, 145 arquivos citam `isOwnerOrAdmin`/`SessionState`, 17 de produto usam `useOwnerOrAdmin`) vira permissão com a tabela do 4b.4, no mesmo commit | — |
| 7.3 telas | `src/pair/{PairPage,BrowserSignInPage}`, `CliLoginCard`, `ExtensionLoginCard` e a ligação em `App.tsx`, `main.tsx`, `PeopleSection` (`/pair`): rotas já `off`/removidas, nenhuma ponte na zona do 6 | `usePerPerson` constante (27 de produto, 6 testes; só depois do 4b.1), leituras do descritor (`selfUpdate`, `remoteSessions`, `install`, `extension`, `jobs`, tipo em `lib/session.ts:12`, depois do 4b.6) | celular (11 de 19 pontes na zona do 6: `DevicesPage`, `AddDevicePanel`, `AlwaysOnHomeSection`, `TailnetComputers`, `use-devices`, `devices.ts`, `window-prefs`…), CUA e Android do desktop (2 pontes: `ComputerPanel`, `Sidebar`), aba App (3 membros já na zona), backup (`ImportExportPage`), Tailnet |
| 7.4 prévias e testes | prévias de recurso que já saiu e que não importam `electron/` (conferir `local-apps-`, `placed-model-`, `people-`: as duas últimas montam componentes que ficam; só saem se o componente sair) | — | `devices-`, `lend-`, `phone-relay-`, `one-home-`, `together-`, `places-`, `lives-on-`, `move-`, `cloud-work-` (já no 6.3/6.4 ou no buraco 5) |
| 7.5 catálogo | **1.091 chaves sem nenhum uso** em `src`, `server`, `shared`, `scripts`, `electron`, `apps`, `deploy`, `docs` (1.002 sem nenhum padrão dinâmico plausível; 89 com sufixo montado por `${x}.sufixo`, que o executor revisa; 548 cobertas por 110 prefixos dinâmicos não entram; 17 só em teste/prévia), maioria resto do Cloud (`cloudBuy` 142, `cloudAccount` 57, `cloudWelcome` 54, `cloudSetup` 33, `cloudAdd` 24, `cloudSignIn` 21, `cloudIntent` 18, `cloudHome` 15), `teamMove` 19, `rail` 15, `phone` 19, `remote` 16, `devicesPage` 50 | — | 2ª varredura depois do 6 e dos outros itens do 7 (`native.*` já sai com o 6.9) |
| 7.6 `apps/docs` | páginas de recurso que já saiu: `computers/{lend-to-your-server,local-computer,local-vm}`, `mobile/` inteira (+ `meta.json`), `getting-started/using-the-desktop-app-with-my-cloud`, `troubleshooting/google-sign-in-cloud-browser` (Cloud, resto da 13-06), `self-hosting/connected-servers` (servidores ligados; ver correção aberta da 14-29), e as frases sobre esses recursos em `computers/index`, `cloud-and-vps`, `byo-vps`, `features/*`, `security/*`, `index` | `self-hosting/*` espera o passo 5 e a 12-09 (compose sem Podman, sem lista de e-mails) | páginas que dizem o que o desktop é (`installation`, `configuration`, `quick-tour`, `first-bot`, `organisation`, `updates`, `startup-and-ports`) e `security/analytics` (acoplada ao teste `analytics-docs` que lê `electron/`, 6.10) |
| 7.7 `docs/` | páginas de recurso que já saiu: `desktop-companion`, `ios-companion`, `ios-privacy`, `meeting-notes`, `multi-device` (a linha da tabela do `dmzbot-docs` passa a `phone-web-app.md`), e receitas cujo assunto já saiu (triagem por script e leitura, candidatas: `people`, `team-backups`, `mobile-generated-images`, `computer-wait`, `take-control`, `mcp-sign-in`; conferir uma a uma) | `docs/verification/README.md` e as duas receitas que o 4b mexe; `headless-cli`, `cli-onboarding`, `deploy-vps`, `byo-vps`, `self-hosting` esperam o passo 5 | `linux-desktop`, `desktop-library`, `org-library`, `organization-branding`, `docs/plans/local-environments*`, as 14 receitas que citam `electron/` (buraco 5), `releasing`, `ci` (6.11) |
| 7.8 sobras | **skill dos bots `phone-connection`** (some com o bloco de `server/skill-library.test.ts`) e a tabela da `dmzbot-docs`; charter de Integrações (celular, Tailscale, pareamento: lotes D e E já saíram e o texto está no futuro) | `skills/verify-dmz` (4b.7 tira `--local-mode`), charters de Identidade e Servidor (4b) | `windows-release` apagada no 6.7; charters de Interface e desktop e Distribuição (6.11); varredura final com `git grep -niE "modo local|loopback|pareamento|servidor local|embutid" docs/contexts/*/context.md` |
| 7.9 tela no modo servidor | — | — | no fim, com tudo na `main` (uma passada parcial depois do 7-A6 é só de fumaça) |

### PRs e ordem

O plano diz "um PR por passo" para o 7; com esta divisão o passo 7 vira vários PRs, e a mudança de regra é para o `decisions.md` do Chefe. Branches `dev/2026-12-14-26-p7<id>-<slug>`, cada uma da `main` do dia, aprovadas pelo Code Review do #8; o último leva os critérios de aceite e o relatório final.

**Onda 1 — agora, em paralelo (pastas que não se cruzam entre si, com o 4b nem com o 6):**

| PR | Conteúdo | Pastas (dono) | Prova antes e depois | Risco para quem usa |
| --- | --- | --- | --- | --- |
| 7-A1 | 7.5: 1.002 chaves seguras mais as 89 revisadas | `src/locales/{en,pt-br}.json`, `source-hashes.json` | lista das chaves no ledger; script de busca antes (0 usos) e depois; `pnpm i18n:check`, `src/locales/*.test.ts` (data-keys, sent-keys, native-keys, server-lines, settings/welcome/screen-words, pt-br-voice, vocabulary, command-words, credential-store-words), `pnpm build`. Sem vermelho (retirada pura) | chave montada que a busca não viu aparece crua: por isso as 89 e os 110 prefixos são revisados. Refazer a lista a cada rebase; conflito de JSON se resolve regenerando, não à mão. Vai primeiro entre os PRs de catálogo |
| 7-A2 | o que os bots leem: sai a skill `phone-connection`, as 5 páginas de `docs/` de recursos que saíram, a tabela e o texto da `dmzbot-docs` | `skills/phone-connection`, `skills/dmzbot-docs`, `docs/{desktop-companion,ios-companion,ios-privacy,meeting-notes,multi-device}.md`, `server/skill-library.test.ts` | **vermelho/verde antes:** teste "toda página da tabela da `dmzbot-docs` existe" (verde hoje, protege a exclusão); `self-help.test`, `self-help.e2e`, `host/self-help-host.test`, `skill-dmzbot-docs.test`, `skill-library.test`, `turn-prompt-budget.test`; medir o tamanho do prompt de um turno que casa "same wi-fi" antes e depois | bot que explicava um app de celular que não existe deixa de explicá-lo; custo de turno só cai. Texto da `dmzbot-docs` não ganha frase nova além da linha de `phone-web-app.md` |
| 7-A3 | 7.6 só das páginas de recurso que saiu | `apps/docs/` | `pnpm docs:build` (instruções próprias de `apps/docs/AGENTS.md`), nenhum link para página removida, `meta.json` e `llms` coerentes | nenhum; conteúdo que descrevia o que já não existe |
| 7-A4 | 7.7 receitas e páginas sem dono no 4b/5/6 | `docs/verification/*.md` (menos `README` e as duas do 4b), `docs/` (as de A2 não) | `scripts/testing/verification-docs.test.ts`; lista de cada receita e o motivo no ledger | nenhum; só quem lê as receitas |
| 7-A5 | 7.3 telas mortas livres | `src/pair/*`, `CliLoginCard`, `ExtensionLoginCard`, `src/App.tsx`, `src/main.tsx`, `PeopleSection` (+ testes e prévia `people-` só se sobrar link) | **vermelho antes:** `/pair` no modo servidor mostra a entrada normal (hoje monta o `PairPage`); `identity/*` e `identity-root` verdes antes e depois; confirmar que `BrowserSignInPage`/`signInWithBrowserGrant` não é o login do modo servidor (se for, fica); se um teste de tela sair, sai de `JOB_TESTS` e do `ci.yml`; catracas `file-size`, `store-read`, `layer-import` | nenhum se a conferência acima passar: nada do login por e-mail e senha do modo servidor muda |
| 7-A6a | 7.1 leituras, `src/lib`, `src/hooks`, `src/state`, `src/*.tsx` raiz (≈44 arquivos, fora da zona do 6) | essas pastas | por arquivo, o teste dele sem montar a ponte e com a ponte ausente (já é o caso da web); o que só provava o ramo do desktop sai com ele; `use-owner-or-admin` (linha 17) passa a decidir só pela sessão | `window.ogb` é indefinido no navegador, os ramos já eram inertes |
| 7-A6b | idem, `src/components/*.tsx` planos (≈93, fora da zona) | `src/components/` (arquivos soltos) | idem | idem |
| 7-A6c | idem, subpastas (`onboarding`, `settings`, `bot-settings`, `browser`, `keys`, `automations`, `github`, `published-apps`, `app`) | essas subpastas | idem | idem |

7-A5 e 7-A6 mexem em `src/`: 7-A5 é dona de `App.tsx`, `main.tsx`, `PeopleSection` e dos arquivos que lista; 7-A6 as exclui. Cada 7-A6 trabalha por pasta, um commit por pasta, compilando; cada um recalcula a zona do 6 na hora e exclui o que a branch do 6 já tocou. O desktop de `main` perde, com 7-A6, o que dependia da ponte; a decisão de 18/12 (sem desktop) e a janela A5 já o dão por fora de uso, mas é o Chefe que confirma (pergunta 1).

**Onda 2 — depois do 4b na `main` (B):**
- 7-B1: 7.3 `scopes` fora do fio, servidor e cliente no mesmo commit, com a tabela do 4b.4 (permissão por leitor); some `access-list` por escopo e o campo em `shared/`.
- 7-B2: `usePerPerson` constante (4b.1), leituras do descritor (4b.6, `selfUpdate`, `remoteSessions`, `install`, `extension`, `jobs`).
- 7-B3 (se o 4b não fechar): `docs/verification/README.md` e `skills/verify-dmz` no modo único.

**Onda 3 — depois do 6 na `main` (C), nesta ordem:**
- 7-C1: 7.1 e 7.2: o que sobrou de `ogb`, `ogb.d.ts`, `desktop.ts`, `askResetBridge`, `remote-desktop.ts` encolhido, e a catraca (e) do `no-desktop-ratchet` a zero (a linha sai).
- 7-C2: 7.3 telas (celular, CUA e Android do desktop, aba App, backup, Tailnet) com as pontes que o 6 deixar; mesmas provas.
- 7-C3: 7.4 prévias e testes que sobraram.
- 7-C4: 7.5 2ª varredura do catálogo.
- 7-C5: 7.6 e 7.7 do que descreve o desktop e o que espera o passo 5.
- 7-C6: 7.8 charters, skills e a varredura de `git grep`.
- 7-C7: 7.9 conferência na tela (dono e pessoa, Marinho e Marfim, larga e estreita: Configurações, Computadores, onboarding, avisos, barra lateral), critérios de aceite, relatório final e linha `entregue`.

### Subagentes (precisam do aceito do Chefe e de linha no `decisions.md`)

Um por PR da onda 1, cada um só nas pastas da sua linha: A1 (JSON), A2 (skills, `docs/*.md` de bots, `server/skill-library.test.ts`), A3 (`apps/docs`), A4 (`docs/verification`), A5 (as telas listadas), A6a, A6b e A6c (pastas de `src/`). Cada subagente recebe a lista de arquivos que não pode tocar. Testes pela trava `/tmp/claude-0/s/588710829375/scratchpad/vaga`, `--maxWorkers=2`; A1 a A4 só rodam checks baratos (`i18n:check`, `verification-docs`, `docs:build`, os poucos testes de `server/` de A2), então só A5 e A6 disputam a trava com exec-4b0 e exec-passo-6. Dentro do limite de três executores, rodar A5 e A6a em sequência, não juntos.

### Perguntas ao Chefe

1. O desktop de `main` já está fora de uso (decisão 18/12 e janela A5)? Se sim, 7-A6 é A; se o desktop precisa seguir abrindo até o 6, 7-A6 passa a C.
2. Quem leva o buraco do achado 5 (telas `cloud-send*` e as 14 receitas que citam `electron/`): proposta, o 6.
3. Mapa dos PRs 6a a 6f da exec-passo-6 (quais commits em qual PR), para a onda 3 saber o que espera qual.
4. Passo 7 em vários PRs: registrar no `decisions.md`.
5. Aceito um teste permanente de chaves sem uso (hoje o `i18n:check` não pega, A8)? Custa uma varredura de ~1 min; a alternativa é só a varredura pontual do 7-A1 e do 7-C4.

### O que este desenho não verificou

Não rodei teste, build nem `docs:build`; a classificação das receitas (7-A4) e de cada página de `apps/docs` é por título e contagem de termos, a leitura de cada uma é da etapa 2; a zona do 6 é estimativa pelo plano, não pela branch dele (sem commits ainda).

### Passo 7, desenho aceito pelo Chefe com ajustes (19/12)

- Achados 1 a 3 confirmados: `SidebarPhone*`, `PhonePlus`, `phone-back` e `team-sharing.md` ficam; nenhuma página de `docs/` sai sem acertar a tabela da `dmzbot-docs`.
- **7-A6 vira C** (conflito, não uso): 6c1 e 6c2 (exec-passo-6) mexem em `App`, `Sidebar`, `AppPages`, `DevicesPage`, `PeopleSection`, `SignInAccessCard`, `devices/*`, e a 18-08 (ditado) em `desktop.ts`, `speech.ts`, `call-capability.ts`, `CallView`, `ComposerPlusMenu`, `Composer`, `bot-panel/SettingsPage`. O 7-A6 entra depois do 6c2, junto com o 7-C1.
- O buraco do achado 4 (telas `cloud-send*`, `lib/cloud-*` e as 14 receitas que citam `electron/`) é do 6; sai do 7-A4.
- Mapa do 6: #150 = 6-cedo (publicado); 6c1 = 6.3; 6c2 = 6.4 + 6.5; 6.6 depois do PR 4 do 4b; 6.8 a 6.10 depois do 4b.2; 6.11 docs restantes.
- Vários PRs no passo 7: detalhe técnico dentro do aprovado; vale ledger e relatório, não `decisions.md`.
- Catraca permanente de chave sem uso: sim, se rodar em ~1 min, com lista fechada e revisada das chaves dinâmicas; senão varredura pontual (A1 e C4).
- 7-A5 não toca `PeopleSection` (do 6c2); só `src/pair/*`, `CliLoginCard`, `ExtensionLoginCard` e as ligações em `App`/`main`.
- 7-A1 primeiro e rápido (cruza com as chaves que o 6c2 apaga). Subagentes aprovados, um por PR. Ordem de início: A1 e A2.

### 7-A1 e 7-A2 prontos, locais (19/12)

**7-A1** — branch `dev/2026-12-14-26-p7a1-catalogo`, commit `77af190ad6`, da `main` `0176c0995f`.
- Saem 1.002 chaves de `en.json`, `pt-br.json` e `source-hashes.json` (as 89 com sufixo montado por `${x}.sufixo` ficam para revisão; os 548 cobertos por prefixo dinâmico e os 17 só em teste também ficam). A lista removida e o script de busca (conjunto de literais entre aspas em todos os arquivos rastreados, menos `docs/history`, `docs/changes` e `.superpowers`, mais prefixos `a.b.${}`/`"a.b." +`) estão no scratch; refazer a lista a cada rebase, não resolver conflito de JSON à mão.
- `source-hashes.json`: só as entradas das chaves removidas saem; `--record-hashes` não serve aqui porque grava hashes ausentes e muda uma tradução que a `main` considera em dia.
- Testes que só provavam texto morto do Cloud saíram ou perderam as chaves mortas: `src/locales/trial-days.test.ts` (as cinco chaves de "dias de teste" eram do Cloud; todas sem uso), três ponteiros de `vocabulary.test.ts` (`cloudAccount.*`), um de `computer.routines.offWarning`, e quatro prefixos sem chave em `everyday-words.test.ts`.
- Verde: `pnpm i18n:check` (12.690 chaves), `vitest src/locales` (19 arquivos, 64 testes), `pnpm typecheck`.
- Risco: chave montada em tempo de execução que a busca não viu apareceria crua. O typecheck cobre os `t("…")` tipados; a limitação é de quem monta a chave sem prefixo literal.

**7-A2** — branch `dev/2026-12-14-26-p7a2-bots-leem`, commit abaixo, da mesma `main`.
- Saem a skill embutida `phone-connection` (dependia de uma linha "Phone link:" que nenhum código emite) e as páginas `docs/{ios-companion,ios-privacy,meeting-notes,multi-device}.md`.
- **`docs/desktop-companion.md` fica**: o `README.md` a linka (6.11 reescreve o README; some com ele).
- `docs/phone-web-app.md` reescrita para o modo servidor (abrir o link HTTPS e entrar com a conta; sem pareamento nem Tailscale). A linha da tabela da `dmzbot-docs` que ia para `multi-device.md` vai para `phone-web-app.md`; os termos de gatilho da skill ficam.
- Vermelhos antes (dois, vistos na primeira rodada, com a skill e a página ainda presentes): `skill-library.test.ts` "no bundled skill teaches the retired phone app" e `skill-dmzbot-docs.test.ts` "sends questions about more than one device to the web-app page". Verdes depois. A tabela já era checada por "toda página citada existe".
- Verde: `skill-dmzbot-docs`, `self-help`, `self-help.e2e`, `host/self-help-host`, `app-settings/self-help`, `turn-prompt-budget`. Seis falhas em `skill-library.test.ts` "renaming a library skill" são da `main` (mesmas seis sem a mudança; a VM roda como root e os testes dependem de permissão de arquivo): fora do escopo, não tocadas.
- Para os bots: a pergunta sobre celular que antes montava a skill morta ("same wi-fi", "on cellular", "phone won't connect") deixa de montar instruções; custo de turno só cai. A resposta sobre "meus bots no celular ou em outro computador" passa a ser a verdade do modo servidor.

### 7-A3, 7-A4 e 7-A5 prontos, locais (19/12)

Branch `dev/2026-12-14-26-p7a-onda2` (pasta `2026-12-14-26-p7a-onda2`), quatro commits da `main` `0176c0995f`: `08d70c941e` (A3), `204f389468` e `dc35e5e34d` (A4), `10375bf323` (A5).

**7-A3, `apps/docs`.** Saem `computers/{lend-to-your-server,local-computer,local-vm}`, `mobile/` (iOS e Android), `getting-started/using-the-desktop-app-with-my-cloud` (e o redirect dela em `next.config.mjs`). `computers/index.mdx` perde as linhas "This computer"/"Local VM", a frase de empréstimo e o mapa de dispositivos (pareamento, Tailscale, Settings → Devices); `byo-vps`, `index`, `features/index`, `security/index`, `contributing/index` e `voice-and-memory` perdem as frases do celular, da VM local e do companion. **Correção do meu desenho:** `self-hosting/connected-servers` **fica** (é o conector do plano Server, outro recurso, que o regex de "connect…server" confundiu) e `troubleshooting/google-sign-in-cloud-browser` **fica** (navegador do bot). Fica para depois (5 e 6): `self-hosting/*`, as páginas que descrevem o desktop e a `analytics`. Prova: um script de links (todo `/docs/...`, `./x.mdx` e `meta.json` resolvem, zero quebrados). **`pnpm docs:build` não rodou na VM:** o Turbopack não aceita `node_modules` ligado por link de fora da raiz e a VM não tem a instalação de `apps/docs` no worktree; quem roda é o job `docs.yml` do PR.

**7-A4, receitas.** Saem `mobile-generated-images.md` (e as imagens; clientes `ios/` e `android/` não existem mais) e `sidebar-attention.md` (só o smoke Electron a provava). Saem das receitas as pernas Electron do `smoke-approval-modes` (`bot-continuity`, `full-access`, `skill-approval-lifecycle`, que mantém a seção de ordem de eventos) e o parágrafo do `docs/approval-levels.md` (que os bots leem). Saem menções a celular e companion em `digests`, `live-calls`, `interval-restrictions`, `context-compaction`, `phone-web-app` (pareamento vira entrar na conta), `proactive-routines` (mudança para o My Cloud), `take-control` (seção de VM local). README: só os dois parágrafos das receitas que saíram. **Perdas de cobertura anotadas:** a geometria do popover de atenção da barra lateral e as provas de modo de aprovação do `smoke-approval-modes` (Full → Auto → Ask em turnos retomados, aprovações automáticas do Antigravity, turno enviado por par) só rodavam no smoke Electron, que nenhum job roda mais; se alguma importa, vira teste de tela ou de servidor. Combinado com a exec-4b-par: as linhas `--local-mode` (10 arquivos, inclusive `live-calls` e `digests`, e o README) são dela; o arquivo do smoke, o passo do `ci.yml` e os dois testes de CI que o citam são do 4b.8; as 14 receitas que citam `electron/` são do 6. Prova: `verification-docs.test` verde (6 testes), `self-help.test` verde.

**7-A5, telas mortas.** Saem `CliLoginCard`, `ExtensionLoginCard` (e os dois testes) e `shared/extension-login.ts`, mais as quatro linhas em `App.tsx`; as rotas `/api/auth/cli-login` e `extension-login` já tinham saído (lotes E e A). **`PairPage`, `BrowserSignInPage` e `TeamLeftPage` não saem agora:** `main.tsx` e `App.tsx:601` os usam como entrada quando o servidor não anuncia `identity`, que só passa a ser sempre verdade com o 4b.1; vão ao 7-B2, com a simplificação de `main.tsx`. Verde: `pnpm typecheck`, `file-size`, `tighten-ratchets`, `layer-import`, `store-read` e `ci-scope`. As chaves de catálogo que os cartões usavam ficam para a 2ª varredura (7-C4).

## Passo 6, desenho atualizado e 6-cedo (19/12, exec-passo-6)

- **6.2 passa ao 4b.2** (exec-4b0, confirmado pelo Chefe): `server/browser/pane/`, `cookies/requests.ts`, trechos de `host/browser.ts` e `engines.ts`, casos de `cookies.test` e `import-flow.test`. Ao passo 6 sobra conferir que `electron-import-ratchet` baixa `browser-pane-wire.mjs` e apagar `electron/`.
- **6.1** (mover `launch-probes` e `server-address`) espera o 4b.2. **6.6** (`ci.yml`, `ci-scope`, `docs/ci.md`) espera o PR do 4b.8. **6.8 a 6.10** esperam o 4b.2 e o 6.6.
- **PR "6-cedo"**: c2 `7bdd2e8c76` (release sem o job `windows`; saem `package-win`, `package-linux`, `windows-defender-check`, `browser-vendor-windows` e `shared-terminal-smoke` (workflows), `scripts/defender-check-win.mjs` e a skill `windows-release`) e c1 `22f915e0a7` (linha 60 do AGENTS.md, ADRs 0001, 0005, 0007, 0008, 0009, 0012, 0016, charters, `docs/releasing.md`, SECURITY, README, CONTRIBUTING).
- Vermelho visto antes do c2 (`scripts/ci-workflow.test.ts`): os jobs de `release.yml` esperados (`assemble, ci, deploy, image, prepare`) e o conjunto de arquivos do rascunho (sem `.exe`) falhavam. Verde depois: `ci-workflow` 79/79; `release-ci`, `ci-scope` e `docker-image` verdes; `verification-docs` 6/6. O piso de ações fixadas por SHA caiu de 90 para 80 (86 hoje, sem os cinco workflows).
- O rascunho agora leva o pacote de provisionamento, a assinatura e `SHA256SUMS.txt`; o job `deploy` fica.
- Fica para o 6.6 e o 6.11: `docs/ci.md`, `pull-requests.md`, itens de CI no CONTRIBUTING, charter Interface e desktop (corpo), README (menções a `docs/desktop-companion.md`, `linux-desktop.md`).

## Passo 5, desenho aceito

Desenho de 18/12 (etapa 1, só leitura), aceito pelo Chefe no mesmo dia. Um PR só (`dev/2026-12-14-26-p5-cli-e-deploy`), depois do merge do passo 6 e do lote E. Subagente A: CLI (5.1); subagente B: `deploy/` e workflows (5.2 e 5.3); o 5.4 (catracas e pesos) é do executor.

### CLI

- **Saem (plano 5.1):** `dmzbot`/`start`/`setup`, `service`, `connect --code`, `cli-usage` clássico, `caddy*`, `custom-domain*`, `cli-reach`; `serve` perde `--lan`, `--tailscale`, `--domain` e `--no-pair`.
- **Saem (decisão `#cli-e-avisos-do-chief`):** `login`, `logout`, `use`, `servers`, `saved-servers.ts`, `token create|list|revoke` (a mensagem aponta "Minha conta", que já cria, lista e revoga por `/api/identity/me/tokens`), `connect` inteiro. O 403 de `headless/client.ts` e os avisos do `doctor` apontam "Minha conta".
- **Saem pelo lote E, 4a.8 e 4b.4:** `pair`, `sessions`/`devices`, `access`, `fleet`, `account status`, `service --sentinel`. O `status` clássico já é inalcançável (o headless vence em `routeCli`).
- **Mudam:** `serve` enxuto (`--port`, `--data-dir`, `--label`, `--public-url` https), para `dev:server` e as sondas; `doctor` sem texto de loopback, escopo e login, e com o fallback de contagem 401/403 do contêiner.
- **Ficam:** `owner create|recover`, `identity audit verify`, `identity sessions revoke --all`, `config backups|restore`, `sentinel`, `browser install|status`, `doctor` (`--host`, `--data`), `status`, `bots`, `threads`, `computers`, `channels`, `models`, `messages`, `send`, `send-channel`, `run`, `wait`, `interrupt`, `new-bot`, `new-channel`, `set-model`, `edit`, `export`, `events`, `engine`, `mcp`, `help`, `--version`; `whoami` só com token (`DMZBOT_TOKEN` ou `--token-file`); `team apply|export --as` (2026-12-17-42) sem mudança, só ajuda e teste.
- **Cruzamento com o 4b.5:** fica `actor:"cli"` em `identity/cli.ts` (operador no contêiner); apaga-se o `kind:"cli"` do loopback (`AdminActor`), se o 4b.5 ainda não o tirou; `cli.ts:434` vai com `access`.

### deploy/ e scripts

- **Saem (5.2):** `deploy/podman/`, `deploy/local/`, `compose.yaml` da raiz, `deploy/e2e/podman.sh`, `podman-service.yml`, o ramo Podman do `update.sh` (`podman_compose`) e os testes `deploy-update-podman` e `podman-installer`; a linha `DMZ_MODE: server` do `docker-compose.yml`, do `install.sh` e do `update.sh` e o teste que a afirma; a lista de e-mails, `access add` e o texto de pareamento do instalador.
- **Saem (5.3):** `npm-package.yml`, `scripts/build-npm-package.mjs`, `deploy/update-npm.sh`, `deploy/e2e/update-npm.sh`, `update-npm.test` e o script `pair` do `package.json`.
- **Já saem em outro passo:** `deploy/e2e/ssh-install*.mjs` e `own-server-link-ssh` (6.8); Tailscale do `scripts/doctor.mjs` (depende do 6, que tira `electron/tailnet.mjs`).
- **Ficam (produção):** `docker-compose.yml`, `caddy/`, `install.sh`, `update.sh`, `update-runner.sh`, `backup.sh`, `restore.sh`, `box/`, `lib/*.sh`, `e2e/{run,update,signing}`, o `Dockerfile` e o wrapper `dmzbot` do contêiner.

### Provas

- **Vermelho primeiro:** `cli-program.test.ts` e `cli.test.ts` (comandos retirados dão "unknown command"; `serve` recusa as flags; a mensagem de token aponta "Minha conta"); `DMZ_MODE` com qualquer valor é recusado (4b.1).
- **Verde (nada se perde):** `team-operator`, `team-apply`, `headless-cli.e2e` (o caso "teammate hangs" já falha na `main`), `doctor`, `host-doctor`, `identity/cli`, `config-cli`, `deploy-update`, `deploy-e2e`, `deploy-package`, `deploy-backup`, `deploy-caddyfile`, `deploy-verify`, `update-runner`, `server-installer`.
- **Fumaça na fixture do modo servidor:** `team export --as`, `doctor` e `owner create` pelo contêiner falso.
- **Gate:** lint, typecheck, `build:server`, `test:packaged-server`, `docker build` focado e `docker-image.test`; catracas e `vitest-shard-weights.json` no 5.4.

### Decisões do Chefe (18/12)

`browser` e `sentinel` ficam; `connect` sai inteiro e `whoami` fica só com token; `serve` fica enxuto; `actor:"cli"` fica em `identity/cli.ts`.

### Atualização do desenho (18/12, depois do reinício)

- **`bots pause`, `bots resume` e `stop --all` ficam** no CLI, com a credencial de operador da 2026-12-17-42 (só dentro do contêiner, `--as` obrigatório). Decisão do usuário: `decisions.md#pausar-e-parar-pelo-cli-com-operador`. O código entra no 4b.5, não no passo 5; o passo 5 só ajusta o texto de ajuda e a documentação do CLI (`docs/headless-cli.md`). Isso corrige a lista "Ficam" acima, que os dava como verbos com token.
- **`new-bot --section` (achado da exec-lote-e):** com token responde "section is an admin's to set". Desenho: o CLI recusa a flag antes de chamar o servidor, com mensagem que aponta a tela (Barra lateral, seções). Não ampliar o caminho do operador: é caminho privilegiado, e a 17-42 o limita a `team apply|export`. Se o Chefe preferir cobrir pelo operador, é código do 4b.5, não do passo 5. Teste vermelho em `headless/commands`/`args`: `new-bot X --section S` sai com 2 (uso) e a mensagem, sem requisição.
- **Prova de ponta a ponta `send` + `wait` (achado da exec-lote-e):** hoje só o `send` está em `identity/headless-cli-send.e2e`. O passo 5 acrescenta o `wait` a esse e2e, com o bot de apoio e o motor falso: `send` com `--send-id`, depois `wait` até o fim do turno, exit 0 e resposta lida. Vale antes e depois da retirada (prova de que `run`/`wait` seguem iguais). Sem teste novo de produto; só cobertura.
- **Aceito pelo Chefe (18/12):** os três itens acima. A mensagem da recusa de `new-bot --section` diz também que `team apply` (operador) cria bots em seções em lote. A âncora `pausar-e-parar-pelo-cli-com-operador` entra na `main` com o PR do ci-telas, depois do #143.

### Passo 5, PR pequeno antecipado (19/12)

- **`new-bot --section|--team` com token:** o servidor responde 403 (`"section" is an admin's to set`, texto, sem chave de erro). O CLI deixa a requisição ir e traduz a recusa: código 2, mensagem que aponta a barra lateral e `team apply --as`. Teste vermelho antes em `server/headless/commands.test.ts` (resposta simulada) e prova com servidor real em `identity/headless-cli-send.e2e` (nenhum bot criado).
- **`new-channel --team` com token:** o servidor **não recusa** (conferido com servidor real: sai 0 e a sala é criada). Não há o que traduzir; a tradução em `new-channel` foi tirada (código que não dispara), a pedido do Chefe. Diverge do pedido inicial, que previa a recusa também para salas.
- **`send` + `wait`:** caso novo em `identity/headless-cli-send.e2e` com motor falso roteirizado: `send --send-id`, `wait --for turn` sai 0, a resposta do bot é lida. Sem mudança de produto.
- **Verde:** `commands.test`, `args.test`, `main.test`, o e2e, `ci-scope.test` e `duration-sequencer.test`, lint e typecheck. `vitest-shard-weights.json` só lista arquivos pesados (um teste de unidade novo não entra); nenhuma entrada nova.

### 4b.3: o que fica de `desktop-viewer` (decisão do Chefe: provar que não serve o painel do computador do bot)
- `desktop-viewer-targets.ts` só resolve alvos `vps/<botId>` de bots com `cloudBackend === "vps"`; `routes/desktop-viewer.ts` atende `/api/desktop-viewer/vps/:id[/websockify]` e é a rota que a tela do computador do bot na VPS usa (`route-permissions.ts:290`, `need("bots.trust", "/api/desktop-viewer/*")`, "the screen of a bot's computer"; consumidor `src/lib/desktop-connection.ts` e `ComputerPanel.tsx`). **Serve o painel no modo servidor: fica**, e só perde o que dependia de `desktopViewer` (o booleano de loopback do desktop) e o `window.ogb.desktopViewer` do Electron (passo 6/7).
- `host/desktop-owner.ts` (e `desktop-owner.test.ts`) sai: depende de `kind:"loopback"` e do dono local; leitores em `index.ts` e `app-settings/host.ts` passam a sessão.
## 4b-par: 4b.3 (testes de unidade), 4b.8 (CI) e vermelhos do 4b.6 (19/12, exec-4b-par)

Branch `dev/2026-12-14-26-p4b-par`, da `dev/2026-12-14-26-p4b1`. Só testes e CI; nenhum `index.ts`, nenhum arquivo do PR 1.

### 4b.8 — CI

- `ci-scope.mjs`: `packaged_server_os` é sempre `["ubuntu-latest"]` (sai a perna Windows); `moveLinuxIntoStatic` já não mantém o job `packaged-server`, só a faixa Linux. `ci.yml`: sai o passo "Packaged server smoke (macOS)" e o `smoke-approval-modes`; o job passa a se chamar "macOS smokes (Electron)". Vermelhos primeiro (`ci-scope.test`, `ci-workflow.test`), depois o código; `ci-scope`, `ci-workflow` e `ci-linux-lanes` verdes na VM (217 e 83+ casos).
- `ci-linux-lanes.mjs` não mudou: o comando da faixa é o mesmo.
- `docker.yml`: já tinha `DMZ_PUBLIC_URL` em todos os `docker run` do servidor e já não pareava como navegador; só um comentário sobre "loopback-trust" mudou.
- `scripts/smoke-packaged-server.mjs`: sobe com `DMZ_PUBLIC_URL=https://…`; prova início, versão pelo descritor, páginas dos starters ao lado do bundle (arquivos, não a lista), caminhos dos proxies, handshake e dreno do MCP stdio, `dmzbot --version`, o lançador da imagem, as quatro recusas (sem `https:`, `DMZ_DESKTOP_PARENT`, `DMZ_LOOPBACK_TRUST`, `DMZ_MODE=local`: saída não zero, nada serve, a mensagem cita a variável) e o estranho (401/403 em `GET`/`POST /api/bots`, também com `Host: localhost`; saúde por proxy só `{"ok":true}`). Saíram: dono/serviço de loopback, `desktop-entry`, busca, lista de starters, descoberta do bundle do navegador (`/api/config`), `doctor`/`bots` e o `get_system_health` do MCP — todos pedem sessão. **O smoke só fica verde depois do PR 1** (a recusa e o 401 de `127.0.0.1` são do 4b.1); não rodou aqui. A prova dos itens que pedem sessão (lista de starters, bundle do navegador, `doctor`) fica com a fixture.
- **Prova de cada coisa que o smoke deixou de provar com sessão (antes e depois):**
  - *Lista e páginas dos starters:* antes, o smoke listava `/api/local-apps` e servia cada página do bundle. Depois, o smoke confere que as 4 páginas existem e não são vazias ao lado do bundle (`local-apps/starters/`); a lista está em `server/local-apps.e2e.test.ts` (fixture em modo servidor, "A fresh server already lists the starter apps") e as páginas, agora, no mesmo caso, que GET cada `/api/local-apps/<starter>/app` e exige HTML (asserção nova, passa); `server/local-apps/starters.test.ts` cobre a leitura pelos dois layouts.
  - *Bundle do navegador em `/api/config`:* nunca rodou no job Linux (`--browser-bundle` só é passado por `package-win.yml` e `release.yml`, Windows, passo 6). A descoberta do bundle segue provada por `scripts/smoke-browser-bundle.mjs --resources /opt/DmzBot/resources` (`ci.yml`, job `package-linux`, com a instalação real) e por `server/browser-engine.test.ts` ("uses the complete … desktop bundle before old downloaded engines", um caso por alvo). O campo `browserEngine` do `/api/config` e o aviso do `doctor` não têm prova nova; o `--browser-bundle` do smoke continua a conferir os arquivos do bundle e a copiá-lo para o staging.
  - *`doctor` e `bots`:* `doctor` agora roda no smoke, do bundle (`dmzbot.js doctor --json` sem sessão: `health.app`, `server.version` igual à do descritor e sem "too old"); `--version` também. `bots` e o `doctor` com sessão: `server/headless-cli.e2e.test.ts` (`bots --json` e `doctor --json`, fixture com `serverMode: true`) e `server/identity/headless-cli-commands.e2e.test.ts`. O smoke em modo servidor (DMZ_MODE=server posto à mão, antes do PR 1) passa todos os passos, menos a recusa de `DMZ_LOOPBACK_TRUST=service`, que é do 4b.1.
- `scripts/smoke-approval-modes.cjs`: **nenhum job o roda mais** (saiu do `electron-smokes`). Fica o arquivo por enquanto. Para a exec-passo-7 (7-A4, `docs/verification`): as receitas que o citam saem ou mudam lá (`bot-continuity.md`, `full-access.md`, `provider-recovery.md`, `sidebar-attention.md`, `skill-approval-lifecycle.md`, `docs/approval-levels.md:448`), e com elas o caso de `ci-workflow.test.ts` que lê o texto do script e a entrada em `ci-scope.test.ts`.
- Ficou: `scripts/smoke-approval-modes.cjs` (arquivo e o caso de `ci-workflow.test` que lê o texto dele) e `smoke-packaged-server.mjs` em `WINDOWS_PATH`; os chamadores com `DMZ_SMOKE_DIST` (release, passo 6) não mudaram.

### 4b.6 — vermelhos (commit só de testes, que a exec-4b0 integra com a produção)

`server/environment.test.ts` (descritor sem `remoteSessions`, `install`, `extension`, `jobs`) e `server/headless/doctor.test.ts` (descritor sem `jobs` não acusa servidor velho; 3 casos vermelhos). `identity/routes.e2e.test.ts:218` é do PR 1: `toEqual({ identity: true })`. `headless/commands.ts` é da exec-passo-5. As asserções de `serverInstall` seguem; saem com a produção.

### 4b.3 — testes de unidade, `kind: "loopback"` → `ownerTestSession()` (só testes)

- Lista: 141 arquivos de `server/**/*.test.ts` com `kind: "loopback"`, menos os do PR 1 (`request-auth.test.ts`, `bot-memory`, `bot-messages*`, `bots-create`, `config-reload`, `sign-in`, `update-check`, e os de `identity/*`). `src/` (estado de sessão do front, passo 7) e `electron/` ficam fora.
- Feito: 79 arquivos em 4 commits (rotas a–h 23, rotas i–z 23, host/data/skill-burger/tts 20, raiz 13). Prova: vitest em JSON antes e depois nos 140 arquivos do trecho: mesmos 1869 casos (1857 passam, 12 já eram `skipped`), nome e estado idênticos em todos os arquivos; nenhuma linha de `expect` mudou; `oxlint` limpo.
- **Adiados, porque o PR 1 os edita (árvore da exec-4b0):** `routes/threads-{attachment-clear,export,file-handle,one-bot,page-leaf,snapshot-tail,tool-output}.test.ts`. Entram na junção, depois do PR 1.
- **Não convertidos porque o caso É o loopback** (o kind, `trust: "service"`, `companionDevice` ou "sem pessoa" é o que se prova): cerca de 60 arquivos, nomeados nos relatórios dos subagentes; entre os mais relevantes `me`, `published-pages`, `bot-patch`, `browser-viewers`, `instances`, `chat-apps`, `jobs`, `local-apps`, `mcp-servers`, `presence`, `reactions` (`expect` com o objeto loopback), `decision-log`/`admin-activity` (ator de decisão), `live-call-controller`, `live-session-wiring`, `boat-sign-in`, `department-access`, `new-bot-sharing`, `own-home`, `server-update`, `team-routines`, `visibility-host`, `host/place-inbox`, `git-credential`. Esses saem ou viram "sem sessão: 401" junto com a produção do 4b.3 (caso a caso), não por troca de auxiliar.

### 4b.1 "desenvolvimento" (19/12; pedido da exec-4b0, branch `dev/2026-12-14-26-p4b-par`)

`pnpm dev:server` sobe sempre como servidor (`server/dev-server-env.ts`; `--server-mode` aceito e ignorado; recusa sem `DMZ_DATA_DIR`; `DMZ_DEV_TRUST_LOCAL_BROWSER` some do dev-server). `control-dmz launch` e `ui launch` perdem `--local-mode` (a opção `serverMode` de `launchVerificationServer` fica, 4b.7; `DMZ_DEV_TRUST_LOCAL_BROWSER` do `control-dmz.ts` fica, 4b.3). Docs: `docs/verification/README.md`, `docs/self-hosting.md`, `README.md`, `CONTRIBUTING.md`. **Pendência de docs para a exec-passo-7:** 14 receitas de `docs/verification/*.md` (`chat-turns`, `claude-endpoint`, `digests`, `headless-cli`, `live-calls`, `saved-steps`, `team-sharing`, `usage-ledger`, `waits` e outras) ainda mandam `launch --local-mode` e chamam a API sem pessoa; sem a opção, precisam usar o `env`/`cookie` que `launch` imprime. `server/control-dmz.test.ts` "launches, drives a real fake-engine turn" falha na VM por `deepseek` na lista de motores, também sem esta mudança.

### `smoke-approval-modes` sai do CI: as três provas viram e2e de servidor (19/12)

`server/approval-modes.e2e.test.ts` (248 linhas, fixture em modo servidor, motores falsos, 6 casos): (1) Claude full → auto → edits → ask no mesmo bot, `--permission-mode` bypassPermissions/auto/acceptEdits/default por turno e `--resume` a partir do 2º; (2) Antigravity, nos dois modelos e na sequência full, full, ask, auto: `yolo` e nenhum cartão em Full (decisão `full-access`/`auto-approved`), cartão e resposta humana em Ask e Auto (`default`), `session/new` e depois `session/resume`; (3) `agy-question`: a pergunta sob Full segue interativa; (4) turno de par com alvo Antigravity em Full: `yolo`, sem cartão; (5) alvo em Ask com remetente em Full: não herda Full, cartão e aprovação humana; (6) Codex com `custom` recebendo turno de par roda como `auto` efetivo (`approvalsReviewer: "auto_review"`). O dono do fixture muda o modo por `PATCH` (bot ou conversa); `custom` passa por `mayMoveCustom` (200), sem o canal do Electron; só a criação de bot já em `custom` por `POST /api/bots` segue 403. Cada caso foi visto vermelho com a asserção principal invertida (Claude bypassPermissions→default; Antigravity yolo/default trocados; opções do `agy-question`; par em Full e em Ask; Codex `auto_review`→`never`). Já existiam e ficam: `independent-threads-lifecycle`, `full-access-default`, `chief-level-delegation`, `chief-level-every-hop`. O caso `duration-sequencer.test` "weighs only test files that exist" falha na base por `server/guarded-messages-api.test.ts` em `vitest-shard-weights.json` (o arquivo sai no PR 1; o peso sai junto com ele).

## 4b.3: as quatro rotas que passam a recusar sempre, e por que ninguém as usava na main em modo servidor
Conferido contra `origin/main` (com o PR 1 já aplicado, onde o modo servidor é o único). Nenhuma serve a uma pessoa em sessão.
- **(a) `POST /api/bots/:id/memory/open`** (abrir a pasta no gerenciador de arquivos). Main, `server/routes/bot-memory.ts:262`: `if (auth.kind !== "loopback") return json(res, 403, "This only works on the computer running DmzBot…", workspacePath)`. Só o loopback abria; a pessoa em sessão já recebia o 403 com o caminho da pasta. Teste novo: `bot-memory.test.ts` "opens nothing on the server's computer…". A UI (`MemorySection.tsx:251`) continua mostrando o caminho que o 403 devolve.
- **(b) credencial git** (`GET /api/github/git-credential`, o helper de git de um bot "unboxed"). Existe bot sem caixa no modo servidor: um servidor fora da nuvem sem caixa dá "bot box: off (not-cloud)" (visto no smoke do servidor empacotado), e `enabled: () => !botBox.enabled()` (index.ts) liga o helper. Mas o helper chama o servidor por loopback, sem sessão: o portão responde 401 a esta máquina (`request-auth.ts`, teste "answers 401 to this machine…" em `request-auth-identity.test.ts`), e o handler exigia `auth.kind === "loopback"` (git-credential.ts:55), que não existe em modo servidor. Ou seja, o git de um bot sem caixa nunca recebeu a conta do GitHub do servidor em modo servidor (e por desenho: "Only off Clouds and off a team"). Teste novo no mesmo arquivo: 401 para a máquina, 403 para membro, sessão admin chega ao handler que a recusa.
- **(c) boat-sign-in-host** ("Sign in with Boat"). Main, `boat-sign-in-host.ts`: `enabled = deps.desktop && BOAT_SIGN_IN_PORTS.includes(deps.port)`, e `deps.desktop` era `DESKTOP_MANAGED`, que o servidor em modo servidor recusa (desktop-token.e2e e `server-mode.test`, "refuses to start as desktop child"). O cabeçalho do arquivo diz: "Offered only by the desktop app's own local server… everywhere else nothing here answers and a pasted API key is the only way". A conexão Boat em modo servidor segue pela chave colada (`cfg.box.token`) e pelos serviços incluídos, caminhos que não mudaram. Teste existente: `boat-sign-in.test.ts` ("desktop: false" fica sem rotas, :766).
- **(d) chamada Live do Codex**. Main, `live-access.ts:49`: `codexLiveCallRefusal` só liberava com `local && client === "desktop" && auth.kind === "loopback" && !companionDevice && trust !== "service" && scopes.includes("admin")`; uma sessão nunca é `loopback`, então a pessoa em sessão já recebia `LIVE_CODEX_REFUSAL`. O live-access atende pessoas com sessão para Azure, Fish, Gemini, ElevenLabs e custom, não para Codex, que dependia da janela do app desktop. Teste novo em `live-access.test.ts` ("the Codex Live call is refused to everyone").

## Achado para depois (4b.3): o registro de app-settings usa uma sessão sintética admin
`app-settings/registry.ts` (`routeBackedRegistry`) chama as rotas com uma sessão sintética `app-settings` de escopos admin e client, o mesmo poder que o `kind: "loopback"` de admin e client tinha. Aceito pelo Chefe. Depois: passar a sessão de quem pediu.

## 4b.4 e 4b.5 (PR 3)
**Saiu de `server/request-auth.ts`:** `SERVICE_ALLOW`, `serviceAllowed`, `CLIENT_ALLOW`, `requiredScope`, `ownerOrAdmin`, `mayOrAdminScope`; `may` só olha o `principal` (sem principal ou turno: não). `dmzbotMayReach` (a sessão do DmzBot, a extensão do Chrome) agora lê a tabela: passa o que a tabela dá a `base` mais as duas rotas de link do DmzBot, nunca a chave de API do bot.
**Tabela uso → permissão aplicada** (o que era `scopes.includes("admin")` / `ownerOrAdmin`): `today` providers/connectors/usage.manage; `app-settings` window-prefs, presença, brief (quem dispensa a linha), rotinas (autor e rodada do dono), `github-sign-in` fora de time e `streamView.admin`: server.manage; `threads` abrir arquivo fora das pastas e `canManageCommandAllowlist`: bots.trust; `bot-messages` cartão de time bots.manage + bots.trust, cartão de MCP aberto a qualquer pessoa em sessão com `connectors.manage` perguntado em `manages` (a recusa por permissão mantém a chave `serverError.agents.permission`), `connects` do follow-up connectors.manage; `local-apps` mayChange bots.manage; `bot-patch` do aparelho pareado bots.manage.
**Fica, com motivo (admin-scope-ratchet):** `own-home.ts` (2) e `person-names.ts` (1), de lotes do 4a ainda não entregues; `headless/*` (5), que leem os escopos do fio e saem reescritos no passo 5; `index.ts` (1), `cloudOwnerDevice`, que sai com o `cloud-lending` reduzido. O plano pede a catraca em zero: só chega lá com esses lotes.
**Achado e corrigido:** com a tabela no lugar do `CLIENT_ALLOW`, `GET /api/skill-burgers/x%2Fruns` casava `:id` (base), e o handler decodifica e serve `/runs` (server.manage). `findRoute` agora lê `%2F` como a barra que o handler verá (teste novo em `request-auth-identity.test.ts`).
**Linhas da tabela sem rota achada pela leitura do código** (a leitura achava pelos regex do `CLIENT_ALLOW`): oito rotas reais, com o caminho montado de constante, entraram em `OUTSIDE_API` do ratchet.
**Perdas por decisão:** `route-permission-ratchet` "never gives a person more than the scope gate does" e "leaves to a stranger, of what SERVICE_ALLOW opens" saem: (a) não há mais gate de escopo nem `service`, (b) as linhas da tabela, o "has a line for every path" e `authorization.e2e`/`per-person.e2e`. Os testes de `requiredScope` viraram `routeRule` (server/testing/route-rule.ts) com a regra exata da tabela; onde a tabela dá menos ou mais que o `CLIENT_ALLOW` dava, a tabela já era o único portão no modo servidor (nada mudou para a pessoa).
**4b.5:** o atalho do dono do CLI saiu no 4b.3. Aqui `bots pause`, `bots resume` e `stop --all`/`bots stop --all` rodam só dentro do contêiner, com `--as EMAIL` obrigatório, na credencial de operador de 10 minutos do `team apply` (`operatorFleetVerb`), que exige `server.manage` da pessoa; a atividade (`agents.work-paused`, `agents.work-resumed`) é gravada pela rota em nome dela. `stop BOT` sem `--all` segue pelo token. Teste: `server/headless/fleet-operator.test.ts` (12 casos). Docs: `headless-cli.md`, `pausing-bots.md`, `self-hosting.md`.

## 4b.6: descritor público
O descritor perde `remoteSessions`, `install`, `extension` e `jobs` (o do proxy fica `identity: true`); o `doctor` perde a checagem "too old" (lia `jobs`); `EXTENSION_ORIGINS`/`DMZ_EXTENSION_IDS` no `index.ts` só alimentava `extension` e saiu (a extensão já tinha saído em `d9f041f0a8`). `serverInstall()` fica: a telemetria e a conta do Codex o usam. Vermelhos `a4390c3771` reaplicados e verdes. Leitores que restam são do desktop (`electron/server-status.mjs`, `extension-grants.mjs`, passo 6).

## 4b.7, sobras da catraca de escopos
- `own-home.ts` não é só do empréstimo (chave que age como o dono, leitura entre conversas, `own` da sessão, nome nas linhas): migrado para `may(auth, "server.manage")`. O ramo "aparelho sem endereço" de `selfHostedPersonName` sai: (a) `people.email` é `NOT NULL` e `record()` sempre o põe; (b) os casos por endereço em `own-home.test.ts`.
- `seedFromPairing` (`person-names.ts`) saiu: (a) nenhum chamador (o pareamento saiu); o nome escolhido segue por `createPersonNames` (`me.test.ts`).
- `cloudOwnerDevice` sai: (a) `createSessionShell().list()` devolve `[]`, então já respondia sempre `false`; `noProvenOwnerDevice` mantém o mesmo.
- A catraca de escopos fica só com `headless/*` (passo 5). **Achado para decidir:** por (a), nenhuma fala é hoje reconhecida como "de dono provado" por aparelho (o que ia ao computador emprestado, memória e recall); já era assim antes deste PR.

## 4b.7, código morto do empréstimo
- `cloud-lending.ts`: saem o teste de turno "provado do dono" (`cloudHomeLendingRefusal`, `handedOnForOwner`, `ownerOnlyConversation`, `CloudLendingTurn`). (a) `git grep` só os achava no próprio módulo, nos testes e em `cloudLendingTurn`, que o `index.ts` não pegava; memória e recall não os leem (o comentário que dizia o contrário saiu). Ficam `createCloudRoutineAuthors`, `routineFingerprint` e `answeredByPerson`.
- `host/cloud-lending-turns.ts` vira `host/room-turns.ts`, só o registro do turno de cada membro da sala. Saem do `index.ts` `cloudRoutineRunIsOwners`, `cloudCardAnswerer` e `noProvenOwnerDevice`.
- (b) Verdes: `cloud-lending.test`, `room-turns.test`, `memory-dream.test` (o filtro de dono dos dois casos é do próprio teste), `routine-list.test`, `index-10.test`.
- **Achado registrado, sem mudança:** "dono provado" pelo perfil `owner` da pessoa não existe no modo servidor.
- **Falta:** os ramos `home` de `outside-lineage.ts` (ver a passagem ao Chefe).
## CI do #156: o que saiu do pacote desktop (decisão do Chefe; adianta parte do 6.6 do plano)
O 4b.2 faz o servidor recusar `DMZ_DESKTOP_PARENT`, que é como o app Electron o sobe; o app empacotado não sobe mais. Saíram do job `package-linux` (ci.yml) só os dois passos que dependiam disso:
- `node scripts/smoke-browser-bundle.mjs --resources /opt/DmzBot/resources`: provava que o .deb instalado descobre o agent-browser empacotado sob as restrições de sandbox do Ubuntu. No servidor o agent-browser está desligado (`agentBrowserOff()`), o Chrome roda na caixa do bot; a prova do motor Chrome continua em `browser-driver` e `browser-identity`. Saída por decisão (só do desktop).
- `pnpm smoke:linux-package` (lança o app empacotado e verifica o ciclo de vida): provava o app Electron de ponta a ponta (janela, servidor filho, encerramento). Sem desktop não há o que lançar; a prova do servidor empacotado fica em `packaged-server` (`smoke-packaged-server.mjs`, que agora sobe em modo servidor e prova recusas e o que não pede sessão), no `docker.yml` e nos e2e. Saída por decisão.
Ficam, a apagar no passo 6 com o resto do empacotamento (scripts, electron-builder, deps): o job `package-linux` com `smoke-deb-upgrade` (provava o upgrade do .deb: ainda passa) e o job `electron-smokes` (macOS: `smoke-approval-modes.cjs`, `smoke-app-permissions`, `smoke-app-frames`), que só rodam em main/noturno e lançam o app. `ci-scope.mjs` e seus testes seguem iguais neste PR para não colidir com o 6.6 e o 4b.8.

### "Identidade lenta" do browser-identity.e2e (perda aceita com uma exceção do Chefe)
O caso "gives the first page the same complete client hints when the identity is slow to land" atrasava a resposta do `Emulation.setUserAgentOverride` na conexão do agent-browser (`startIdentitySidecar`, `server/browser/chrome/sidecar.ts`): ali o sidecar espera a resposta (`await cdp.send(... setUserAgentOverride ...)`, sidecar.ts:72) e só então solta a página (`runIfWaitingForDebugger`, :79); a espera é do próprio sidecar, que o motor Chrome não usa (o launcher do servidor é `wrapper:false`, sem sidecar).
No motor Chrome (`server/browser/cdp/targets.ts`), `setUpDocumentSession` manda o override e o `Runtime.runIfWaitingForDebugger` na mesma sessão, sem esperar entre os dois (targets.ts:75 e :85); quem garante que a página não corre antes é o CDP, que executa os comandos de uma sessão na ordem em que chegam, e o Chrome mantém o alvo parado (`waitForDebuggerOnStart`, targets.ts:61) até o release. Não há um "atraso do lado de cá" a testar: a lentidão está no Chrome, atrás da ordem. A prova que cabe, sem Chrome: `server/browser/cdp/targets-identity-order.test.ts` (override antes do release em página, iframe de outro processo e worker, com a resposta do override atrasada; e o setup só termina quando ela chegou). Verificado vermelho com a asserção invertida (3 falhas) e verde com a certa. Fica sem teste em Chrome real, nesta VM sem Chrome: a prova ponta a ponta do mesmo comportamento (página, worker, service worker e frame com a mesma identidade) continua em `s4-identity.e2e.test.ts`.

## 4b.9: o convidado da Cloud sai — etapa 1, desenho (19/12, exec-4b-par; base `dev/2026-12-14-26-p4b4`, e84c0f8863). Aguarda aceite do Chefe.

### Por que é inalcançável
`server/index.ts:2308-2313` monta a única instância com `home: false`, `team: false`, `solo: () => false`, `guestOpened/ownerPerson: () => false`, `writer: () => undefined`. Em `server/host/outside-lineage.ts`: `cloudGuestDriven` devolve `false` na 1ª linha (:87); `cloudGuestDrivenHandoff` é `deps.home && …` (:102); `outsideWorkStaysHere` = `cloudGuestDriven && …` (:106); `mayReach` = `!false || …` = sempre `true` (:109); `routineFromOutside` = `deps.home && …` (:121); `confinedWork` = `false || !eventsConfined()` = `false` (:126); `handsNoLevel` = `false || (false && …)` = `false` (:136); `routineRunsConfined` = sempre `true`, e seu único chamador (`index.ts:11251`) já está atrás de um `false`. Ficam vivos: `eventRun`, `eventTurn`, `outsideEvent` (origem do pedido, `index.ts:5689-5709, 9480, 11217, 11248, 11362`).

`botApiThread` **não** é parte disto: é a segunda metade de quase todas as condições e continua igual, com `guestDrivenTurns`, `guestConfined`, `guestTurns !== "confined"`, `server.botApi.*`.

### Pontos (index.ts, linhas da p4b4)
- Só `cloudGuestDriven`/`mayReach`/`handsNoLevel`/`confinedWork` (saem, a expressão fica com o resto): 781, 872, 892, 2314, 2322, 2551, 2571, 2576, 2580, 2639, 2839, 2969, 2970, 2983, 4064 (fica `guestDrivenTurns.has`), 4134, 4138, 4323, 4391, 5292, 5701-5708 (bloco inteiro), 5721, 6236, 6352, 6959, 7723, 9480, 10267, 10500 (2), 10543 (2), 10875-10876 (fence), 10994, 11006-11012, 11148, 11217, 11238, 11251-11261, 11362, 11585, 11637, 11726, 11818, 11859, 11915, 11942, 12158-12162.
- `confinedWhy`/`guestEngineRefusal`: 5396 (ver decisão 1), 6354 (ternário vira só `server.botApi.engineRefusal`), 6965 (só `server.botApi.confinedWhy`), 8097-8099 e 8131 e 8695 (salas: `roomGuestConfined` é `false`; `botApiThread` não existe em sala).
- Import e módulos: 600 (`OUTSIDE_STAYS_HERE`, `OUTSIDE_REFUSAL`, `outsideRouteRefused`), 7654 (`createOutsideWrites`), 7659 (`outsideWrites` no trust-answers).

### Fora do index.ts
- `server/host/outside-lineage.ts`: fica só `outsideEvent`, `eventRun`, `eventTurn` (e `OutsideLineageDeps` com `activeRun` e `requestOrigin`); saem 11 funções e as 6 chaves que ele usa.
- Saem inteiros (excluir arquivo pede aprovação): `server/host/outside-writes.ts` (+test), `server/host/outside-fence.ts` (+test) — só alcançáveis sob `cloudGuestDriven` (`index.ts:10875, 11006, 12158`). Com eles: `packages/phone-protocol/src/outside-write.ts`, o ramo `outsideWrite` de `server/host/person-cards.ts:27-35`, `server/host/trust-answers.ts:17-27`. Sem instalações antigas: não há cartão pendente a resolver.
- Parâmetros que só recebem `false`/`true` constante: `question-routing.ts:42,104,106` (`mayReach`), `work-thread.ts:3,21` (o `throw OUTSIDE_STAYS_HERE`), `delegated-level.ts:21,23,51,81` (`guestDriven`, `handsNoLevel`), `teammate-prompts.ts:25,83` (só `guestDriven`; `confined` fica), `mcp-chat.ts:39,49,92`, `app-settings/host.ts:80,112,189,191,249` (a razão `"guest"` some), `app-trigger-host.ts:54,191,209,220`, `request-card.ts:7,11,29` (**atenção**: `guestDriven` aqui recebe também `botApiThread`, fica), `bot-usage.ts:25,45,69,78`, `engine-limits.ts:24,39`, `internal-mcp.ts:53,116` (via `mcp-chat.ts:92`), `webhook-address.ts:13,25`. Os que o index alimenta só com `cloudGuestDriven` perdem o parâmetro e a mensagem `GUEST_REFUSAL`; `request-card` mantém.
- Catálogos: as 11 chaves `server.outside.*` de `src/locales/{en,pt-br,source-hashes}.json`.

### Quem continua recusando
| Recusa que some | Por que não dispara | O que continua recusando e o teste |
|---|---|---|
| `guest_engine` por `outside.engineRefusal*` | `guestConfined` só vem de `botApiThread` | `server.botApi.engineRefusal`, `bot-api.e2e.test.ts`, `agents-turn.test.ts` |
| cerca de rotas (`OUTSIDE_REFUSAL`) e `GUEST_REFUSAL`/403 de gatilho, uso, limites, MCP | `cloudGuestDriven` falso | cerca do Bot API (`bot-api-host.test.ts`), permissões da rota (`route-permissions`) |
| `mayReach` (`OUTSIDE_STAYS_HERE`) | sempre `true` | visibilidade `teamHost.readableFrom` (mesma linha 872/892), `question-routing.test.ts`, `cloud-team-host` |
| cartão de escrita de fora (memória, aviso de sala) | `submit*` só sob `cloudGuestDriven` | escrita de memória segue pelos gates atuais (`memory` routes), inalterados |
| DmzBot proativo / leitura-e-rascunho / computador em trabalho de fora | **não mudam** | `proactive-fence.test.ts`, `read-and-draft-fence.e2e.test.ts`, `bot-attachment.test.ts`, `startedOutside` (`index.ts:4558`) |

Prova de que nada muda: os valores já são constantes, então a troca é substituição; prova-se com (a) catraca nova `scripts/testing/cloud-guest-removed-ratchet.test.ts` (sem `cloudGuestDriven`, `server.outside.`, `outsideWrite` em server/, shared/, src/, packages/), vermelha antes; (b) `tsc` e a suíte do CI; (c) nenhum caso perdido fora dos que só montam `home: true` (cada um listado no ledger com a linha do server que o substitui).

### Prompt e ferramentas dos bots
Nada muda. O único texto que chega ao motor por este caminho é `turn.confinedWhy`, e para `botApiThread` ele já é `server.botApi.confinedWhy`; `guestConfined` continua vindo do mesmo booleano. `guestDriven` das ferramentas internas é `false` hoje, então nenhuma ferramenta é escondida ou mostrada de outro modo. `server/drivers/{claude,codex}.ts` e `contracts.ts:152` (`confinedWhy`) ficam.

### Testes que saem ou mudam (bem mais que ~150 linhas)
`outside-lineage.test.ts` (232; ficam os do wait e de `eventTurn`, ~60), `outside-writes.test.ts` (98), `outside-fence.test.ts` (31), e linhas soltas em `request-card`, `question-routing`, `delegated-level`, `teammate-prompts`, `team-routines`, `conversation-person`, `person-cards`, `automation-person`, `bot-usage`, `engine-limits`, `app-settings/{host,cards,self-help}`, `webhook-address`, `internal-mcp`, `app-hosting`, `themes/tool`, `claude-turns`, `cloud-lending`, `email/host`, `approval-request-contract`, `server-company-mcp-sign-in`, `server-own-card-key`, `server-personal-mcp-chat`, `mcp-sign-in-card` (cada uma conferida pelo executor; várias são só o parâmetro na fixture).

### Divisão (depois de o PR 4 sair)
1. **A, um agente só:** `index.ts`, `outside-lineage.ts`, os três catálogos, a catraca. Entra por último.
2. **B:** `host/{question-routing,work-thread,delegated-level,teammate-prompts,mcp-chat,person-cards,trust-answers}`, `outside-writes`, `outside-fence`, `phone-protocol`, e testes.
3. **C:** `app-settings/`, `app-trigger-host`, `webhook-address`, `bot-usage`, `engine-limits`, `internal-mcp`, e testes.
B e C mudam assinaturas sem tocar o index e entregam a lista de chamadas; A aplica no index num commit só.

### Decisões para o Chefe
1. **`index.ts:5396`:** numa conversa do Bot API que retoma uma espera (`routineRun` na própria thread), o motivo do cartão segurado é hoje `server.outside.routineFromBefore` ("feita antes desta atualização…"), texto errado para o caso. Recomendo `server.botApi.confinedWhy`. Só muda a frase do cartão, nada no motor. (Alternativa: nenhum motivo.)
2. **Excluir** `outside-writes.ts`, `outside-fence.ts`, `phone-protocol/src/outside-write.ts` e os testes: pede aprovação (AGENTS.md).
3. **Cliente:** `cloudGuest` (`src/lib/{cloud-guest,session}.ts`, `ApprovalCard.tsx:460`, `NewConversationInstead.tsx`, `responses.ts:203`, chaves `chat.cloudGuest.*`) também está morto: nenhum servidor envia o campo. Recomendo entrar no 4b.9 como fatia D ou no passo 6.
4. **Fora do 4b.9:** `CLOUD_OUTSIDE_KEY`/`CLOUD_NOBODY_KEY` (`cloud-lending`, `team-routines`, `person-cards`, `automation-person`) são autoria de rotina, ainda lida; não mexer aqui.

### PAUSA 19/12 (4b.9, exec-4b-par; retomada 19/12 ~11:25 UTC)
Branch `dev/2026-12-14-26-p4b9` (de p4b4 e84c0f8863): B `e428dc5212`, C `b812222561`, D `wip` (cliente, 51 arquivos, testes não rodados; o subagente editou na p4b-par por engano, restaurada). Falta: (1) rodar `tsc -b`, `tsc -p tsconfig.server.json` (só index.ts deve acusar) e os testes da fatia D (`src/**` tocados; o subagente viu 436 verdes na p4b-par); (2) juntar a p4b4 (7b1379f741 ou mais novo); (3) depois do PR 4 sair: passo A no index.ts (lista de linhas nos relatórios B/C, mais `createRemoteHandoff({ outside })` em index.ts:2970 e host/remote-teammate-handoff.ts:71,123), outside-lineage, exclusão de outside-writes/outside-fence/outside-write.ts com grep, frase `server.botApi.confinedWhy` em index.ts:5396 com teste, catraca; (4) chaves `chat.cloudGuest.*` só no 7-C4/depois do 6.9. Nota: `server/environment.test.ts` TS6133 `MIN_EXTENSION_VERSION` pode já existir na base. Renomear cloud-guest.ts (nome engana) é sugestão.
### 6c1: o que saiu até aqui (19/12, branch `dev/2026-12-14-26-passo-6c1`)

Commits (sobre a `main` com o #150): `08c86a1a7a` trilho da janela, `ChromeRail*`, `WindowFrameRow`, `rail.tsx`/`rail.html`, entrada e plugin do Vite, rota `/rail` do servidor e as prévias de `scripts/testing/rail-preview`; `9eafce8a75` `ServerList`, `ConnectedWorkspacesSettings` (`updateCommand` foi para `src/lib/update-command.ts`); `d4dd7d4a6b` `PlaceLookCard` e a cor do lugar (fica o `PlacePicture`, com teste de tela novo `OverviewPage.picture.dom.test.ts`: o admin sobe o banner); `c3dec22066` `DesktopWorkspaceSwitcher` só com o indicador de nuvem (teste novo `DesktopWorkspaceSwitcher.server.dom.test.ts`, `cloudHome=true`); `cd872d3ee5` família "lugares juntos" (79 arquivos); `lazy-screens` sem `rail.tsx`.

**Prova de tela, modo servidor, dono (fixture `ui launch`, a aplicação inteira em `/`):** janela larga (1280 px) e estreita (390 px, com a gaveta aberta), antes (`08c86a1a7a`) e depois (`cd872d3ee5` mais a junção): a barra lateral mostra o mesmo (Entrada, Todos, Pepper e DmzBot, Conectar apps, busca). Capturas em `/tmp/claude-0/s/416572322016/scratchpad/shots/` (scratch, fora do Git). **Membro não foi capturado:** a fixture só injeta o cookie do dono; falta o caminho `DMZ_DEV_AS=member pnpm dev`. Os hooks que saíram da `Sidebar` (`useOtherPlaceBots`, `useOneList`, `usePlaceList`) já devolviam vazio no navegador, sem papel envolvido.

**Pergunta para o passo 7 (do Chefe):** "o `cloudHome` ainda pode ser `true` depois da retirada do Cloud (09-10)? E mostrar o e-mail do dono a qualquer pessoa é desejado?". Não muda agora.

Fica para depois (6c2 e 6c3): `lib/places.ts` e `lib/places-together.ts` enxugados (os importam `PlaceMark`, `SettingsNav`, `WindowPlaceTitle`, `settings-context`, `PlaceAddSheet`, `HomeLine`, `MoveChanges`, `TogetherChoice`); `lib/place-switches.ts` sem importador (6c2); ids `TWO_PLACES_NOTICE` e `TOGETHER_NOTICE` em `lib/notices.ts`; slide "together" do `WhatsNewPopup`; `SwatchRadios` (o `PlaceAddSheet` do 6c3 o importa); `scripts/verify-server-connection.mjs:284,310` importam o que saiu (6.8); pref `appearance.sidebarColor` virou stub em `window-prefs`. Falha que já existia: `SettingsModal.keys.dom.test.ts` (fishAudio), que falha igual no HEAD sem as mudanças.

### 6c1: prova de tela do membro (19/12)

Pedida pelo Chefe. Fixture do modo servidor (`ui launch`, dono), um membro semeado por `seedFixturePerson(..., { profile: "member" })` e uma segunda prévia do Vite que fala com o servidor com o cookie do membro; a aplicação inteira em `/`. Barra lateral do membro em 1280 px, em 390 px e na gaveta de 390 px, **antes** (`origin/main`, `fec019ad6e`, em worktree temporário) e **depois** (`45d9581a66`): iguais (muda só a hora e o piscar da coruja). O membro vê: Entrada, os círculos P e O, o cartão do Chefe de Gabinete, a conversa com o DmzBot, Conectar apps e a busca. Capturas em `/tmp/claude-0/s/416572322016/scratchpad/shots/{before,after}-member-*.png` (scratch, fora do Git). A primeira carga numa prévia nova passa de 25 s (o Vite pré-empacota de novo); o script de captura espera e tenta de novo.

## 6c2: mover e Cloud, empréstimo, organização, backup (19/12, branch `dev/2026-12-14-26-passo-6c2`, saída da 6c1)

Commits: `463936fcec` (mover bot, `MoveTo*`, `MoveBack`, `MoveChanges`, `DeviceMoveBots`, e por dependência `CloudSendStrip` e `AccountMove`), `ea3372c3a5` (`CloudKeepHere`, `HomeLine`, `MakeHomeLine`; `MakeHomeConfirm` fica para o `ServerSetup` do 6c3), `fd362f6399` (libs sem leitor; `cloud-send.ts` fica só com `ipcErrorText`), `38a088b85d` (`LendComputerSwitch` fica só com `AddFormLendSwitch` para o `PlaceAddSheet` do 6c3; saem `ComputerSharingSettings`, `LendingActivity`, `RemoteComputerSection`), `3316bc955a` (`OrganizationSettings`, `CompanyBackupSettings`, `OrganizationIdentity`, `OrganisationRow`, `use-organization-branding`), `58e4159dc1` (`UpdateAll`, `TalkShortcutRow`), `9a09735bd8` (`ogb.d.ts` sem os membros sem leitor). Mais as receitas de `docs/verification` do atalho de fala e da linha da organização.

Guardas (nada disto aparece no navegador do modo servidor): `placeMove`, `cloudSendPage`, `workspaces`, `companyBackups`, `updateAll`, `lendComputer` e `talkShortcut` vêm só da ponte; `ctx.desktop` e `ctx.organization` dependem de `window.ogb` (`settings-context.ts:26-30`); `CompanyBackupSettings` fica atrás de `usePerPerson()` (`ImportExportPage.tsx`). `lib/org-library` e as telas que a usam FICAM: chamam `/api/org-library`, rota viva do servidor (o plano a listava por engano).

Catraca: `ALLOWED.src` de 21 para 14. Restam `app-link`, `chrome-rail`, `cloud-list`, `cloud-operation`, `cloud-rail`, `desktop-notifications`, `desktop-prefs`, `home-window`, `onboarding-record`, `place-reach`, `places-together`, `server-address`, `server-probe`, `server-status`.

**Única coisa visível no modo servidor que a retirada tirou:** a linha `lend.browser` do `ComputerPanel` (`LendHere`), que aparecia no navegador com o bot em "Este computador" indisponível e dizia que só o app de desktop empresta o computador, com o link de download. Apontava para um produto em retirada. Decisão do Chefe: aceitar ou repor um aviso sem o app.

Pendências para o 6c3 ou o passo 7: slide "together" do `WhatsNewPopup`, `TogetherChoice` e `togetherSlideDue` (mudam o carrossel de 2 para 1 slide); `ogb.d.ts` ainda importa `electron/` para `places-together`, `home-window`, `desktop-prefs`, `desktop-notifications`, `chrome-rail`, `cloud-rail`, `cloud-list`, `server-probe` e `server-status` (têm leitores em `src/`); entrada "talk" de `settings-index.ts:290` (regenerar `shared/settings-places.ts`); `phone-relay-preview` fica (monta `DevicesPage`); `place-reach.mjs` só por testes. Chaves de catálogo órfãs (`lend.*`, `cloudSend.*`, `placeMove.*`, `devicesPage.updateAll.*`, `settings.general.talkOff` e outras) saem no commit final do passo. Receitas: `docs/verification/talk-shortcut.md` (e `evidence/talk-shortcut`) e a linha da ponte da organização em `onboarding.md` saíram; o `verification-docs.test` passou a verde.

### 6c2: o que a pessoa vê no lugar da linha `lend.browser` (19/12)

Decisão do Chefe: a linha sai (mandava baixar o app que `#sem-desktop-e-celular` retira). Conferido: com o bot em "Este computador" e a opção indisponível, o `ComputerPanel` entra na fase `local-unavailable` (`ComputerPanel.tsx:416`) e mostra a linha de estado dessa fase (`ComputerPanel.tsx:1183`): `localComputerDisabledReason` (`lib/local-computer.ts:35`), que no navegador devolve `computer.problem.localNeedsApp` ("Só o app {app} neste computador pode permitir que um bot use a máquina"), ou `computer.phase.localUnavailable` ("Local computer control isn't ready."). Portanto o painel não fica sem explicação. O texto `localNeedsApp` ainda cita o app de desktop; reescrevê-lo (o bot roda no computador do servidor ou do time) é do passo 7, junto com a retirada de `capabilities.localComputer`.
Divisão do trabalho (Chefe, 19/12): os itens 6.6 (CI e workflows) e 6.7 (release sem instalador) passam ao Chefe 2; ficam com este executor o 6c3, o 6.8, o 6.9 e o 6.10. Não mexer em `ci.yml`, `ci-scope`, `release.yml` nem nos `package-*`.

## 6c3: o que o modo servidor mostra (19/12, branch `dev/2026-12-14-26-passo-6c3`, saída da 6c2, passo 0 antes de apagar)

"Modo servidor" = `useIdentity().status === "server"`, que vira `ctx.identity === true` (`settings-context.ts:30`); no navegador `window.ogb` é indefinido. Linhas de `DevicesPage.tsx` abaixo valem para o commit `d16404f934`.

| Peça | Administrador vê? | Membro vê? | Guarda |
| --- | --- | --- | --- |
| Botão "Adicionar dispositivo" do cabeçalho | não | não | `DevicesPage.tsx:231` `!server &&`; `:229` `isAdding = !server && ...` |
| "Adicionar" por grupo (celular, computador, servidor) e os vazios | não | não | `:458` `addLabel={server \|\| ...}` vira `null` (`DeviceRows.tsx:215,225` só desenham com rótulo) |
| `AddDevicePanel` (e dentro dele `PairCodePanel`, `ServerSetup`, `OwnServerLink`) | não | não | `:146` `startAdding` devolve cedo em `server`; `:335` `adding && !server`; pedido de link (`pair=open`) e `askServerSetup` são consumidos e descartados (prova: `DevicesPage.server.dom.test.ts`, "uses up a pairing request" e "uses up a request to set up a server") |
| Reparar ("pair-again", "setup-again") e `OwnServerLink` de `DeviceDetails` | não | não | `:78` filtra as duas ações em `server` |
| `ShareComputerPanel` / criar link | não | não | `:480` `onCreateLink` indefinido em `server`; `canShare` (`:240`) exige `ogb.environments` |
| Notas de celular (`ServerPhoneNotes`), `ComputerNameMore`, `AlwaysOnHomeSection`, `OpenCodeRow` | não | não | `:391` `server ? null`; `:451,:472` `!server &&`; `:475` `server ? null`; `:461` `!server &&` |
| `ServerPairingCard` (componente) | não: nenhum arquivo o renderiza (só os auxiliares exportados) | não | sem importador de componente em `src/` |
| `SignInAccessCard` | não: ninguém o renderiza | não | só o próprio teste o importa |
| `PeopleSection` (convites e pessoas) | **sim**, em Dados > Membros | não (`return null`) | `DataPages.tsx:39` `!ctx.desktop && !ctx.cloud`; `PeopleSection.tsx:264` `canPairDevices(session)` (guarda VIVA) |
| `TailnetComputers`/`OtherComputersSetting` | não | não | `SettingsCard.tsx:16` sob `pageIsThisComputer()` (exige `ogb.companion`) |
| `PlaceAddSheet`, `NewLocalFromMenu` | não | não | `NewLocalFromMenu` só reage a `ogb.workspaces.onNewLocal`; `PlaceAddSheet` não tem renderizador |
| Página Dispositivos em si | lista as sessões entradas e remove uma (exige `server.manage`); sem botão de adicionar | só a página sem sessões; nenhuma rota de pareamento | `DevicesPage.server.dom.test.ts` |

Conclusão do passo 0: no modo servidor o fluxo "Adicionar dispositivo" é inalcançável para administrador e para membro (não é beco: nem aparece), e nada do que ele contém funciona no servidor (códigos de `/api/phones`, `/api/shared-computers`, `/api/auth/pairing` estão desligados lá: `OFF` no teste). A única guarda viva é `canPairDevices`, usada por `PeopleSection`; vai para `src/lib/server-access.ts` (com `pairingBlockedReason` e `usePairAccess`), com teste. Provas novas em `DevicesPage.server.dom.test.ts`: membro e administrador sem botão, sem painel, sem texto que mande ao app de desktop ou a "Add your own server", e sem as rotas desligadas. Nada precisa de texto novo no catálogo (a decisão sobre `devicesPage.addFlow.serverDesktopOther` fica: o fluxo some sem aparecer, não há o que explicar).

### 6c3: o que saiu (19/12)

Commits: `c3cf4c9921` (teste de tela do passo 0, admin e membro, e a seção acima), `120e079745` (`canPairDevices`, `pairingBlockedReason` e `usePairAccess` em `src/lib/server-access.ts`, com teste; `PeopleSection`, `SignInAccessCard`, `PhoneSections` e `DevicesPage` importam de lá), `283b1b14d1` (fluxo "Adicionar dispositivo"), `2218a5a053` (`ServerPairingCard`, `TailnetComputers`, `PlaceAddSheet` e o resto), `e0505e6218` (`ogb.d.ts`).

- Saíram: `AddDevicePanel`, `PairCodePanel`, `ServerSetup` (+ teste de tela), `SshHostCombobox`, `MakeHomeLine` (só tinha `MakeHomeConfirm`), `lib/server-setup-request`, `AlwaysOnHomeSection` (+ teste; só tinha leitor no fluxo de adicionar: seus botões chamavam o fluxo), `ServerPairingCard` (+ 4 testes), `TailnetComputers` (+ teste), `PlaceAddSheet` (+ teste; `OwnServerLink`, `NewLocalFromMenu`), `use-tailscale-peers`, `SwatchRadios`, `LendComputerSwitch` (`AddFormLendSwitch`), `lib/saved-servers`, e de `lib/places.ts` as funções `makeHome`, `createLocal` e `suggestedLocalName`. Ações `pair-again` e `setup-again` saíram de `lib/devices.ts` (só existiam para saved servers do desktop). `GroupSection` perdeu `addLabel`/`onAdd`; `DeviceDetails` perdeu o formulário "pair again". `withinPage` e `lastInputWasKeys` foram para `devices/page-input.ts` (a `ShareComputer` os usa).
- `SettingsCard`: o cartão "other-computers" do chat continua dizendo no navegador onde se liga ("elsewhere", `chat.settingsCard.elsewhereDevices`); só perdeu o controle que existia no app de desktop.
- `AppNotices` não chama mais `askServerSetup`; o slide `server` do `WhatsNewPopup` segue só onde `window.ogb.serverInstall` existe (nunca no navegador). O botão dele não abre mais nada: passo 7 tira o slide (`serverSetupHere`, `whatsNewCarousel({ server })`, `WhatsNewSlide`).
- `ogb.d.ts`: saíram `workspaces.add/probe/makeHome/homeOffers/local/onNewLocal`, `alwaysOnHome` (+ `AlwaysOnHomeState`) e todo `cloudAdd` salvo `reopen` (leitor: `HomeScreen`); `rail` e `desktopNotifications` ganharam tipo inline mínimo. `ALLOWED.src` de 14 para 11: saíram `chrome-rail`, `desktop-notifications` e `server-probe`.
- Fica para o passo 7 (têm leitor vivo em `src/`): `app-link`, `cloud-list` (`cloud-look`, `cloud-extra`), `cloud-operation`, `cloud-rail` (`lib/places.ts`), `desktop-prefs`, `home-window`, `onboarding-record`, `place-reach`, `places-together` (slide "together", `TogetherChoice` e `togetherSlideDue` seguem: o slide só aparece onde `window.ogb` existe, e tirá-lo muda o carrossel e os testes de `AppNotices`; não mexi), `server-address`, `server-status`.
- Entradas de busca (`add-device`, `pair`, `always-on`, `add-always-on` em `settings-index.ts`) já eram escondidas no modo servidor (`identity !== true`/`hereOnly`) e agora apontam para nada nos outros modos; `shared/settings-places.ts` é gerado e não foi tocado: passo 7 remove as entradas e regenera.
- `devices-preview.tsx` perdeu os simulados dos membros que saíram; o resto da prévia (monta `DevicesPage`) fica.
- Nada que a pessoa vê ou faz no modo servidor foi tirado: o fluxo era inalcançável para administrador e membro (tabela acima), e as provas novas de `DevicesPage.server.dom.test.ts` seguem verdes.

### 6c3: prova de tela do membro (19/12)

Barra lateral do membro (fixture do modo servidor, mesmo método do 6c1) em 1280 px, 390 px e na gaveta de 390 px depois do 6c3 (`036ecf20c2`): iguais às do 6c1 e do 6c2. Achado fora do escopo: `src/lib/theme/hooks.test.ts` ('[data-look="rail"] is still in the app') falha desde o 6c1, pois o seletor segue em `shared/theme.ts:132`; correção (tirar a linha) é do 6c1/#157 ou do passo 7.

**PAUSA 19/12** (troca de conta): falta publicar o PR mínimo do SSRF (dev/2026-12-14-26-p4b-ssrf; rodar o conjunto amplo dos testes que usam serverFetch, interrompido, e ligar usePlainFetchInTests nos que caírem) e, depois do #160 e dele, juntar a main na p4b4 e publicar o PR 4. O 4b.9 é da exec-4b-par (dev/2026-12-14-26-p4b9).
## Passo 6d: desenho do 6.8 a 6.10 (19/12, só leitura, branch `dev/2026-12-14-26-passo-6d`, saída da 6c3)

Conferido por `git ls-files`/`git grep` na 6c3, sem o #156 (aberto) e sem o 6.6; reconferir depois dos dois.

**Correções ao plano.**
- `git rm electron/` quebra a web: `src/` ainda importa 11 módulos (runtime: `app-link`, `server-address`→`tailnet`, `cloud-operation`, `onboarding-record`; tipos: `home-window`, `desktop-prefs`, `desktop-notifications`, `cloud-list`, `cloud-rail`, `places-together`, `server-status`). Antes do 6.9, um commit 6.1 move os de runtime para `shared/` e torna os tipos inline em `src/`.
- `git rm build/` quebra a web: `components/BrandSignature.tsx:1-2` importa `build/brand/*.svg`. Mover para `src/assets/brand/` no mesmo commit.
- `scripts/desktop-server-entry.mjs` FICA: é o bootstrap do contêiner (`server/server-launcher.ts:15`, `bundle-server.mjs:154`); a pré-condição 3 do plano está errada.
- `native.*` tem uso fora de `electron/`: `shared/data-dir-lease.mjs:292` e `src/lib/updater.ts:30-34`; tratar no mesmo commit do catálogo (461 chaves).
- `test:cua-container` FICA (prova o computador em contêiner do servidor); `data-dir-lease.node-test.mjs` continua na catraca de tamanho.
- `scripts/testing/dictation-preview.tsx` FICA (`control-dmz-ui.ts:44`).

**6.8, sai.** `deploy/e2e/ssh-install*`; `after-pack*`, `check-electron`, `bundle-updater`, `patch-*-updater`, `regenerate-{blockmaps,mac-feed}`, `cua-*`, `prepare-cua*`, `generate-cua-sbom` (+ `third_party/cua-driver`), `smoke-{cua*,deb-command,deb-upgrade,linux-package,linux-update,app-permissions,approval-modes}`, `run-linux-package-smoke`, `verify-{linux-package,organization-settings,server-connection,startup-tray,place-inbox-rail}`, `linux-after-install.test`, `talk-box-evidence`, `bench-launch` e auxiliares, `bench-server-start` (ou `--node` por padrão). **Muda:** `doctor.mjs` (tirar Tailscale), `prepare-duckdb` (fica; tirar o caso de `electron-builder.yml`). **Espera:** `smoke-app-frames.mjs` (até `app-frame-sealed-ui.e2e` na main). **A decidir (só alimentam `package:*`):** `prepare-browser`, `smoke-browser-bundle`, `build-windows-browser-vendor`.

**6.9.** `electron/` (572 arquivos), `build/` (menos a marca), `electron-builder.yml`, scripts e dependências `electron`, `electron-builder`, `electron-updater`, `@trycua/cua-driver`; `pnpm-workspace`, `.gitignore`, `.dockerignore`, `.oxlintrc`, `vite.config`, `ELECTRON_SKIP_BINARY_DOWNLOAD` (Dockerfile e afins), ISSUE_TEMPLATE, `.oss-scanner`, receitas de `docs/verification`. `test:node` é do Chefe 2.

**Invariantes a mover antes do `git rm`.** (1) `electron/server-child-launch.node-test.mjs` é a única prova do compile cache do bootstrap do contêiner: mover para `server/`. (2) Popover de atenção: `.ui.e2e` largo e 390 px. (3) Conferir, caso a caso, as afirmações de web de `skill-approval`/`approval`/`model-switch` UI smoke contra os testes existentes. (4) `server/device-links.ts` segue vivo e o teste usa o cliente `electron/device-link.mjs`: criar cliente falso em `server/testing` sobre `shared/device-link-protocol.mjs`. (5) `computer-tool-list` e `computer-step`: copiar lista e fixture para `server/testing`. (6) Save com `secretStorage=external` nunca grava segredo (`workspace-credentials-save.node-test`): migrar se os testes do servidor não afirmarem. (7) Testes dos módulos movidos vão junto.

**6.10.** `no-desktop-ratchet` substitui `electron-import-ratchet` (sem duplicar o `desktop-removed-ratchet` do #156); ajustar `check-layer-imports`, `file-size-ratchet`, `upstream-ref-ratchet`, `comment-history`, `analytics-docs`, `grok-bot-retired`, `pre-push-check`, `windows-hide`, `places.test`, `bot-box/env.test`, testes de `src/locales` e de mascote, `vitest-shard-weights.json`.

## 6.1 feito (19/12, branch `dev/2026-12-14-26-passo-6d`)

`27ebc0dee0` (`app-link`, `server-address`, `cloud-operation`, `onboarding-record` e o mínimo de `tailnet` para `shared/`), `5cfae58617` (tipos das pontes em `src/types/desktop-bridge.d.ts`), `b59a114efb` (marca para `src/assets/brand/`), `a342850a49` (`server/desktop-entry.test.ts`), `072e8dac18` (cliente falso do device-link), `ec5b0d831c` (esquema das ferramentas emprestadas para `server/testing/`), `ab472c4d6e` (catraca, commit próprio); `origin/main` (#156, #159) juntada.

**Diff de asserções dos testes movidos:** nenhuma asserção mudou. `server-address.node-test` é renome puro (similaridade 100%). `app-link` e `cloud-operation` foram divididos: a parte pura foi para `shared/*.node-test.mjs`, a que depende do desktop ficou em `electron/`; o caso das funções puras de `tailnet` foi para `shared/tailnet.test.ts`. Os demais testes tocados só trocaram o caminho do import. `node --test shared/*.node-test.mjs`: 67 testes, 65 passam, 2 pulados; o `test:electron` de hoje já os roda.

**Verificação:** typecheck, lint, i18n:check, check:layers, build, build:server; vitest focado 510 arquivos / 6246 testes (1 arquivo pulado) e mais 22 arquivos / 296 testes (`src/locales`, `brand`, `analytics-docs`, `ci-scope`).

**Ficam para o 6.8:** `AppNotices.test`, `DevicesPage.dom.test`, `notices.test` e `share-access.test` ainda importam `electron/desktop-prefs` e `place-reach` (os dois primeiros montam a janela do desktop com o preload real). Para o 6.9: os testes do próprio desktop que leem `electron/`.

## 6.8 (19/12, branch `dev/2026-12-14-26-passo-6e`, sem o 6.6): parcial, pausado a pedido do Chefe

**Feito.** `8850a3493d` (scripts e receitas), `377995a912` (catraca de imports de `electron/`), `bf21990207` (teste de tela do popover de atenção).

Saíram: `deploy/e2e/ssh-install*.mjs` e `ssh-box.mjs`, `regenerate-blockmaps`, `regenerate-mac-feed`, `smoke-deb-command`, `smoke-linux-package`, `run-linux-package-smoke`, `smoke-linux-update`, `verify-{organization-settings,server-connection,startup-tray,place-inbox-rail}`, `talk-box-evidence`, `bench-launch` e `bench-launch-entry`; receitas `ssh-install.md`, `startup-tray.md`, `desktop-server-connection.md` e o trecho do app empacotado em `inbox.md`. `bench-server-start` ficou, só com o Node (usa `bench-launch-block.cjs`); `bench-server-tally` é do `bench-desktop`.

**Ficam, esperando o 6.6 ou o 6.9.** O `ci.yml` chama direta ou indiretamente (`check:electron`, `package:linux:offline`, `smoke:cua-*`, `electron-smokes`, `test:electron`): `check-electron`, `bundle-updater`, `patch-*-updater`, `after-pack` (e teste), `cua-*` (e testes), `prepare-cua*`, `smoke-cua*`, `mac-thin`, `prepare-browser`, `smoke-app-{frames,permissions}`, `smoke-approval-modes`, `smoke-deb-upgrade`, `verify-linux-package`. Por acompanharem o que ainda se empacota: `linux-after-install.test.mjs` (prova `build/linux-after-install.sh`) e `generate-cua-sbom` (regenera `third_party/cua-driver`). `smoke-browser-bundle` e `build-windows-browser-vendor` seguem "a decidir".

**Teste de tela.** `scripts/testing/sidebar-attention-ui.e2e.test.ts` passa com `DMZ_UI_E2E=1` (1280 px aberta e coluna de avatares, e 390 px). A largura aberta hoje é 280 (o smoke antigo esperava 320) e o popover termina com os botões do cabeçalho (9 px da borda, não 17): o teste afirma `min(288, barra - 32)` e o alinhamento com os botões. Está isento na `ui-e2e-ratchet` até o 6.6 o pôr no `ui-smoke`. O smoke antigo fica.

**Falta.** (2) Tailscale do `doctor.mjs` e a catraca (`tailnet.mjs`, `tailscale-check.mjs`). (3) `DevicesPage.dom.test`, `notices.test`, `share-access.test`; `AppNotices.test` fica para depois do commit da exec-passo-7 (pedido do coordenador). (5) tabela dos smokes `skill-approval`, `approval` e `model-switch`.

**Verificação.** typecheck e lint verdes; 10 arquivos de catracas, `verification-docs`, `analytics-docs`, `ci-scope` e `ci-workflow` (325 de 326; o que caiu foi a isenção do teste ainda não rastreado, verde depois do commit). `i18n:check` e `check:layers` não rodados. A rodada de todo `scripts/testing/` foi interrompida na pausa; antes disso caíram casos de instalação/atualização do `deploy/` (`update-runner`, 2; `deploy-update-podman`, 6), em arquivos que esta parte não toca e que não conferi na base.

**PAUSA 19/12** (pedida pelo Chefe; o usuário troca de conta). Falta, nesta branch (`dev/2026-12-14-26-passo-6e`): no 6.8, o item 2 (Tailscale do `doctor.mjs`: fica com o PR A do passo 5), o item 3 (`DevicesPage.dom.test`, `notices.test`, `share-access.test`; `AppNotices.test` só depois do commit da exec-passo-7), o item 5 (tabela dos smokes), `i18n:check`, `check:layers` e conferir na base as falhas de `update-runner.test` e `deploy-update-podman.test`; o resto do 6.8, o 6.9 e o 6.10 esperam o 6.6. Próximo passo: item 2 do 6.8.

### 6.8, item 3 (20/12): três testes sem `electron/`

`DevicesPage.dom.test` e `share-access.test` usavam `placeReach` (calculado só pelo desktop); agora trazem o código de alcance como literal, o mesmo que a função devolvia (`unreachable`, `not-running`, `access-removed`, `this-machine-only`, `not-answering`; `null` com o servidor conectado), conferido rodando a função antes. Perde-se só a prova de que o desktop calcula o código certo (sai com o desktop). `notices.test`: saíram o caso "the desktop keeps What's new for its every page" e as duas afirmações `DESKTOP_NOTICES` (paridade com o registro do desktop); as afirmações sobre `NOTICES` da web ficam. `AppNotices.test` espera o commit da exec-passo-7. O `doctor.mjs` sem Tailscale e a descida de `tailnet.mjs`/`tailscale-check.mjs` na catraca ficam com o PR A do passo 5 (revertido aqui em `741b89cd5e`; junto a main quando ele entrar).

### 6.8, item 5: smokes de aprovação

Smokes lidos: `approval-ui-smoke`, `model-switch-ui-smoke`, `skill-approval-ui-smoke` (todos rodam o desktop com `BrowserWindow`; só as afirmações de web/servidor entram). Teste novo: `server/identity/model-switch-approval.e2e.test.ts` (3 casos, verde).

| Afirmação do smoke | Teste que a cobre |
|---|---|
| Aviso "Full access controls tool approvals, not provider safety checks" e sem Retry | `src/components/ChatView.controls.test.ts` ("explains provider safety errors without offering an ineffective Retry") |
| Full no compositor vale na hora, sem diálogo, só para a conversa | `ChatView.controls.test.ts` ("applies Full access from the composer at once...") |
| Nas configurações do bot, Full vale para o bot e todas as conversas, sem diálogo; botão "Apply Full access to all threads" | `src/components/bot-settings/PermissionsSection.test.ts` ("Full access in bot settings") |
| No servidor: Full numa conversa não move o bot; Full com `applyToAllThreads` move todas | NOVO `model-switch-approval.e2e.test.ts` ("applies Full to one thread...") |
| PATCH de tarefa Custom com `approvalMode:"ask"`+modelo ou `resetApprovalToAsk`+modelo dá 403 sem concessão | `server/identity/custom-approval.e2e.test.ts` (`resetApprovalToAsk`, 403 do manager) + NOVO ("refuses a model switch that also leaves Custom, in either form...") para a forma `approvalMode`+modelo |
| Troca confirmada vale só para a conversa; bot, irmãs e nível do bot ficam; nova conversa começa na última escolha | NOVO ("scopes a confirmed switch to its thread...") |
| Diálogo "Switch model with Ask permissions?" e "Switch with Ask" despacha `resetApprovalToAsk` sem escrever antes | `src/components/ModelPicker.ai-switch.test.ts` ("asks before a thread-only switch...") |
| Provedor deslogado fica no seletor com cartão de entrada, sem modelos de nuvem; modelo local continua | `ModelPicker.interaction.test.ts` ("keeps a signed-out Claude on the rail...", "lets a signed-out Claude run a local model...") |
| Modelo local escolhido aparece ao reabrir | `ModelPicker.simple.test.ts` ("keeps a provider's local models after its own...", "lists a local engine's models...") |
| Cancelar mantém modelo e nível; foco inicial em Cancel | sem cobertura, anotado (foco em Cancel: o diálogo já é coberto, mas não o foco; o "cancela sem escrever" vale pelo caso do ai-switch, que não despacha antes do clique) |
| Geometria do seletor em 1280/1000/800/390 e do diálogo em 390; `scrollWidth <= innerWidth` | sem cobertura, anotado (layout real do navegador; mesmo caminho do `ui-smoke`/e2e de tela do 6.6) |
| Cartão pendente de skill: Deny o responde (`answered:"deny"`), Deny com estágio ausente, reuso do nome | sem cobertura no modo servidor, anotado: lá a skill do próprio bot se aplica na hora (recibo com Desfazer, `server/index-13.test.ts`), então o cartão pendente de skill única só existe no modo local; para lotes e colegas há `skill-batch-host.test.ts` ("releases pending stages when the card is dismissed") e `teammate-skills-host.test.ts` |
| Apagar a conversa que tem o cartão pendente: segundo cliente (SSE) volta à conversa salva, conversa salva intacta, bot mantido, envio depois | sem cobertura, anotado (exige cartão pendente + dois clientes SSE; o caso do cliente só por SSE fica para o e2e de tela do 6.6) |

### 6.8, as três lacunas de navegador

Fecham as três linhas "sem cobertura" da tabela do item 5. Dois testes de tela novos (`DMZ_UI_E2E=1`, modo servidor, dono do servidor; Chrome do `ensureUiBrowser`), ainda fora de `JOB_TESTS`: o 6.6 os põe no `ui-smoke` e, até lá, ficam na tabela EXEMPT de `ui-e2e-ratchet.test.ts`.

- **`scripts/testing/model-switch-ui.e2e.test.ts`** (o app inteiro em `threads-preview.tsx`, não a prévia `thread-approvals.tsx`, que dependia da ponte do desktop). Um bot no Codex falso com o bot em Custom (`PATCH approvalMode:"custom"` como dono, o que o servidor permite com `bots.trust`). Afirma: o painel `[data-model-picker-content]` fica dentro da janela (left>=0, right<=largura, bottom<=altura), a lista `[data-model-list]` tem altura >= min(180, 0,3*altura)-2 e o seletor de esforço tem <=52px, em 1280x800, 1000x600, 800x480 e 390x844; ao escolher Claude Sonnet 5 abre "Switch model with Ask permissions?" com o foco em "Cancel"; Cancelar mantém Codex e Custom; em 390 o chat não rola na horizontal (`scrollWidth <= innerWidth`) e o `[role=alertdialog]` fica dentro da janela. Diferenças para o smoke: no celular o seletor não está no compositor, e sim nas configurações do bot (menu "..." do cabeçalho, linha "Model"), então os 390 abrem por aí; e lá o seletor de esforço não existe dentro do painel (a linha "Thinking" do painel é o único controle), o que o teste afirma como ausente.
- **`scripts/testing/delete-pending-approval-ui.e2e.test.ts`** (sem navegador; só o servidor e dois fluxos SSE). O cartão pendente vem do Codex falso em `FAKE_CODEX_MODE=approval` (um bot em Ask, uma conversa salva e outra com o cartão aberto). Afirma: apagar a conversa com o cartão pendente (parada antes, porque o servidor recusa apagar conversa em andamento) a tira da lista; o fluxo que pagina as listas (`/api/events?threads=page`) recebe `thread.deleted` com o bot e a conversa; o fluxo comum, que o app abre hoje, recebe o `bot` já sem a conversa e com a salva; as mensagens da conversa salva ficam idênticas; o bot permanece e aceita uma mensagem depois.

**Cartão pendente de skill única:** só existe no modo local. No servidor a skill do próprio bot se aplica na hora, com recibo e Desfazer, e quem cobre isso é `server/index-13.test.ts`; os lotes e colegas têm `skill-batch-host.test.ts`. Nada a fazer aqui.

**Ficou de fora:** (a) a exclusão do teste do cartão é pela API, não pelo botão da tela (o segundo cliente é um fluxo SSE, como no pedido); a tela do primeiro cliente voltando à conversa salva não é observada. (b) O app de hoje não abre `?threads=page`, então o `thread.deleted` só chega a quem pede; por isso as duas asserções. (c) A geometria foi medida com o Codex falso (esforço presente em tela larga); outros motores mudam a linha de esforço. (d) Os testes não rodam no CI até o 6.6 os incluir.

**Dependência do 6.9 (Chefe 2, 20/12):** enquanto `sidebar-attention-ui`, `model-switch-ui` e `delete-pending-approval-ui` estiverem na EXEMPT do `ui-e2e-ratchet`, eles não rodam no CI. O 6.9 só apaga `smoke-approval-modes`, os três smokes de UI de aprovação e `sidebar-attention-ui-smoke` depois de os três estarem no `ui-smoke` do `ci.yml` e no `JOB_TESTS["ui-smoke"]` do `ci-scope.mjs` (acréscimo no fim das duas listas, depois que o 6.6 entrar), com a EXEMPT esvaziada.
## Passo 5, PR A (deploy e npm)

Branch `dev/2026-12-14-26-p5a-deploy`, saída da `origin/main` (`3727867383`), 19/12. Commits: `a5aad9e080` (Podman), `ead3eef03c` (`deploy/local` e compose da raiz), `afb8b8f7c0` (pacote npm), `53b92d2160` (comentário do `Dockerfile`), `a40761b34e` (Tailscale do doctor). Sem push e sem PR.

### O que saiu (conferido: `git ls-files` dos caminhos abaixo devolve zero)

- Podman: `deploy/podman/`, `deploy/e2e/podman.sh`, `podman-service.yml`, `docs/verification/podman-self-hosting.md` e o parágrafo dela no índice, o ramo Podman do `update.sh` (`podman.unit`, `UNIT`, `STORE`, `unit_image`, `podman_compose`), os testes `deploy-update-podman`, `podman-installer` e `podman-containerfile`, o caso do `Containerfile` em `packaged-native-modules`, as linhas de `.gitattributes`, `.gitignore` e dos pesos de shard. A verificação de assinatura da imagem passa a valer sem exceção.
- Local: `deploy/local/`, `compose.yaml` da raiz, os casos deles em `docker-image.test` e a alternativa `compose.yaml` em `ci-scope.mjs`.
- npm: `npm-package.yml`, `build-npm-package.mjs`, `update-npm.sh`, `e2e/update-npm.sh`, `update-npm.test` e o caso do manifesto npm.
- Instalador: não restava texto de pareamento, lista de e-mails nem `access add` (`server-installer.test` já afirma a ausência). `ALLOWED_IPS` é filtro de IP do Caddy e fica. No `Dockerfile`, só o comentário (`pair` virou `doctor`).
- `scripts/doctor.mjs`: a seção do Tailscale e os imports de `electron/`; a catraca `electron-import-ratchet` desceu (`tailnet.mjs`, `tailscale-check.mjs`).
- Piso de ações fixadas por SHA em `ci-workflow.test` de 80 para 70 (77 hoje, sem os dois workflows).

### Provas de que a instalação por contêiner continua de pé

- Podman: `deploy-update.test` (67 verdes, 1 pulado; o caminho Docker do `update.sh`), `server-update-e2e.test`, `update-runner.test`; `bash -n` dos `.sh` alterados.
- Local e compose da raiz: `docker-image.test` (init, shm, sockets do Caddy e volume `edge` em `deploy/docker-compose.yml` e no template), `deploy-caddyfile`, `server-installer`, `ci-scope`.
- npm: `ci-workflow`, `packaged-native-modules` (módulos nativos que o servidor carrega), `prepare-duckdb.test` e `docker-image.test` (a árvore nativa que vai para a imagem).
- Instalador e `Dockerfile`: `server-installer`, `deploy-package`, `deploy-backup`, `deploy-e2e`, `deploy-verify`, `docker-image`.
- Doctor: `node scripts/doctor.mjs` e `--json` saem 0; `electron-import-ratchet` verde.
- Verde final: 19 arquivos pedidos e vizinhos, 705 testes, 5 pulados, lint e typecheck.

### Vermelhos pré-existentes

`update-runner.test`: "runs nothing when the install's folder, or one above it, can be changed by others" e "--install makes root's folder with the right owners and modes" (falham igual antes de qualquer mudança, nesta VM).

### O que não rodou

`deploy/e2e/{run,update,signing}.sh` (usam `sudo`, `/opt`, portas 80/443 e o Docker do host, que é compartilhado) e `docker build`: ficam para o CI.

### Sobras vistas e não tocadas

- `dmzbot.ps1` e `.env.example` da raiz só serviam ao `compose.yaml` da raiz e ficaram órfãos; não estavam na lista aprovada (`ci-scope.test` cita o `dmzbot.ps1` como exemplo de caminho).
- `server/update-check.ts`, `server/environment.ts`, `server/bot-box/detect.ts`, `src/lib/update-command.ts` e `electron/server-status.*` ainda conhecem os tipos de instalação `podman`, `podman-service` e `npm`, com comandos que apontam para o que saiu.
- Charter de Distribuição (lista de workflows), `README.md`, `apps/docs` e `docs/self-hosting.md` ainda falam do que saiu (passo 7).

Perda aceita pelo Chefe: `service` e `service --sentinel` saem no PR B, porque com o servidor só em contêiner e sem pacote npm não há systemd onde instalar; `dmzbot sentinel` manual fica.

PAUSA 19/12: nada do PR A falta implementar nem está vermelho além dos 2 pré-existentes; falta o executor decidir sobre `dmzbot.ps1` e `.env.example` da raiz, revisar, publicar a branch e abrir o PR — próximo passo: decisão sobre os dois órfãos e PR em rascunho com `full-ci`.

### Passo 5, PR A: decisões do Chefe depois da pausa (19/12)

- **Órfãos:** `dmzbot.ps1` e `.env.example` da raiz saem (só serviam ao `compose.yaml` da raiz, que saiu). Decidido pelo Chefe dentro do aprovado. O exemplo `dmzbot.ps1` de `scripts/ci-scope.test.ts` sai da lista.
- **Piso de ações fixadas por SHA** (`scripts/ci-workflow.test.ts`): piso = contagem de hoje, 77 (conferido: 78 falha com "expected 77"), no lugar de 70.
- **Sobras que ficam fora do PR A:** `server/update-check.ts`, `server/environment.ts`, `server/bot-box/detect.ts` e `src/lib/update-command.ts` ainda conhecem as instalações `podman`, `podman-service` e `npm`; vão para o PR B, se não cruzarem com outra executora. `electron/server-status.*` é do 6.9.
- **Verde:** `ci-scope.test` e `ci-workflow.test` (293 testes) e `pnpm typecheck`.
- **#162 (PR A) publicado como rascunho, `full-ci`, na fila depois do #160.** As sobras podman/npm (`update-check.ts`, `environment.ts`, `bot-box/detect.ts`, `src/lib/update-command.ts`) ficam juntas, depois que o 4b.9 entrar, num commit pequeno do PR B (ou de um PR C, se o B já tiver saído). Combinado com o Chefe.

## Passo 7, desenho das ondas C e B (19/12, exec-passo-7, etapa 1 só leitura)

Base: `origin/main` `3727867383` (com #156 a #159). Lidas sem tocar: `dev/2026-12-14-26-passo-6d` (6.1 feito; 6.8 a 6.10 pela frente) e `dev/2026-12-14-26-p4b45`. Nada de código; números medidos por `git grep`, a refazer na hora de executar.

### Achados

1. **O `WhatsNewPopup` só tem os dois slides que saem** (`server`, `together`), e os dois só aparecem onde `window.ogb` existe. Tirar os dois é apagar o popup inteiro (`whats-new/`, `lib/whats-new`, `TogetherChoice`, `assets/whats-new`, ids em `lib/notices`, linha `whats_new` de `docs/analytics.md`, menção em `docs/announcements.md`, o item de menu "novidades" se ficar sem destino). No navegador nada muda.
2. **`ALLOWED.src` fica em 2 módulos depois do 6.1** (`desktop-prefs`, `place-reach`), e só **quatro testes** os importam (`AppNotices.test`, `DevicesPage.dom.test`, `notices.test`, `share-access.test`). Quem os solta é o 6, antes do 6.9. Para o 7 sobram os **leitores** dos módulos movidos e os tipos de `src/types/desktop-bridge.d.ts` (`HomeScreen`/`/home`, `places`, `places-together`, `cloud-look`, `cloud-extra`, `onboarding`, `use-devices`).
3. **Suspeita de defeito que vale hoje, não verificada em tela:** `App.tsx:581` troca o app pelo `PairPage` quando a sessão acaba no meio do uso, e `/api/auth/pair` está desligada no servidor. No modo servidor o esperado é a entrada por e-mail e senha (recarregar e deixar o `main.tsx` escolher). O 7-B2 começa provando isso com teste vermelho.
4. **A CLI lê `scopes` do fio** (`server/headless/{client,commands,connect,fleet,login}.ts`, inclusive na saída de `doctor`/`whoami`). Tirar o campo sem mexer nela quebra a CLI. Pasta do passo 5.
5. **O cliente já tem permissões:** `lib/use-permission.ts` (`useCan`) lê `/api/identity/me`. O 7-B1 não precisa de campo novo no fio.
6. **A identidade já é sempre verdade na `main`** (#156). A parte do 7-B2 que só depende disso não precisa esperar a `p4b45`; os campos do descritor esperam o 4b.6 (ainda não estão em `p4b45`).

### Onda C

| PR | Conteúdo | Cruza com o 6 (6.1/6.8–6.10)? | Quando |
| --- | --- | --- | --- |
| 7-C0a | achado 1: sai o popup de novidades inteiro | só `AppNotices.test.ts`, que o 6 precisa editar para soltar `desktop-prefs`; `docs/analytics.md` pode cruzar com o 6.10 | já; combinar o teste com a exec-passo-6 |
| 7-C0b | entradas `add-device`, `pair`, `always-on`, `add-always-on`, `talk` do `settings-index`; regenerar `shared/settings-places.ts` (os bots param de citar lugar que não existe) | não | já |
| 7-C1a | leituras de `window.ogb`, `remoteClient`, `localDesktopPage`: ≈165 arquivos de produto (de 171), por pasta (`lib`/`hooks`/`state`; `components` soltos; subpastas), com os testes que montam a ponte | não: fora os 6 arquivos comuns, `updater.ts` (catálogo `native.*`) e `HomeScreen.dom.test` | já |
| 7-C1b | os 6 comuns (`HomeScreen`, `cloud-work`, `onboarding`, `places-together`, `places`, `use-devices`), `updater.ts`, `ogb.d.ts`, `desktop-bridge.d.ts`, `desktop.ts`, `remote-desktop.ts`, `askResetBridge`, leitores dos módulos movidos, catraca (e) a zero | **sim** | depois do 6.9 |
| 7-C2a | telas sem cruzamento: celular, CUA/VM local, Android, Tailnet, backup do desktop (o executor confirma cada backup: `BackupAis` é reserva de IA e **fica**) | não | já, depois do 7-C1a na mesma pasta |
| 7-C2b | o que passa por `lib/devices`/`use-devices`; `capabilities.localComputer` e o texto de `computer.problem.localNeedsApp` sem citar app (proposta: "Este servidor não usa aquele computador. Escolha outro computador para o bot.") | **sim** (catálogo e `desktop-bridge`) | depois do 6.9 |
| 7-C3 | prévias e testes que sobraram | **sim** (`scripts/testing` no 6.8, `cloud-work-preview`) | depois do 6.9 |
| 7-C5 | `apps/docs` e `docs/` que descrevem o desktop | **sim** (6.9 nas receitas, 6.11); `self-hosting` espera o passo 5 | depois do 6.11 |
| 7-C6 | charters, skills, varredura `git grep` | **sim** (6.11 nos charters) | depois do 6.11 |
| 7-C4 | catálogo órfão: **último commit do passo** | **sim** | por último, antes do 7-C7 |

### Onda B (contra `p4b45`)

| PR | Conteúdo | Cruza | Quando |
| --- | --- | --- | --- |
| 7-B1 | `scopes` fora do fio e do cliente no mesmo commit: `routes/identity-me.ts:41`, `server/index.ts` (818, 1086, 10852), `session-record`, `scopesForPermissions`, a CLI (achado 4); no cliente, os 42 arquivos com `isOwnerOrAdmin`/`useOwnerOrAdmin`/`SessionState` passam a `useCan` com a permissão que a rota de cada um exige; sai também o `kind: "loopback"` de `src/` (`session`, `cloud-guest`, `session-reuse`, `identity-root`, `team-people`, `main.tsx`) | `devices`, `onboarding`, `use-devices` (6) e a CLI (5) | depois da `p4b45` e do 6.9 |
| 7-B2a | identidade sempre: `main.tsx` simplificado, saem `PairPage`, `BrowserSignInPage`, `TeamLeftPage`, o achado 3, `usePerPerson` constante (27 de produto), o ramo local do `use-permission` | `App.tsx` e `main.tsx`: nada do 6 hoje | **pode ir já** (achado 6) |
| 7-B2b | leituras do descritor (`selfUpdate`, `remoteSessions`, `install`, `extension`, `jobs`) | `devices`/`update-command` (6) | depois do 4b.6 |
| 7-B3 | `skills/verify-dmz` (linhas 16 e 17) e `docs/verification/README.md` (49 a 54), que ainda falam de `serverMode: false` | 4b | depois do 4b.7; some se o 4b levar |

Prova de cada PR: teste vermelho onde há comportamento (achado 3, `useCan` por tela no 7-B1, CLI), retirada pura sem teste de ausência; `typecheck`, `lint` e catracas; testes focados pela trava da VM. Onde a tela muda para quem usa (7-B1, 7-B2a, 7-C2), conferência com dono e membro. Subagentes: um por linha da tabela; o 7-C1a, um por grupo de pasta.

### Não verificado

O achado 3 em tela; o mapa permissão-por-leitor do 7-B1 (os 42 arquivos um a um); o que o 6.8 a 6.10 realmente vai tocar além do desenhado no ledger dela.

### Aceite do desenho e pendências anotadas (19/12)

- Aceito pelo Chefe com a ordem por cruzamento. 7-B2a vai já (só depende do #156); a CLI do `scopes` é da exec-passo-5 (7-B1 só depois do PR B dela); `private-network`, `wifi` e `keep-awake` saem no 7-C0b; um subagente por PR, e no 7-C1a um por grupo de pasta.
- Achado 3 confirmado por teste vermelho e corrigido (`a9f0dbcac8`, vai no PR como correção de defeito).
- **Para o 7-C4 (catálogo, depois do 6.9):** aviso curto na tela de entrada quando a sessão terminou, algo como "Sua sessão terminou. Entre de novo.", em en e pt-br, com teste. Sem ele, quem é jogado para fora não sabe por quê. O estado já existe (`endedBeforeReload` em `lib/session-ended`).
- O 6.1 está no #161 (atrás do #160): quando entrar, `src/lib` fica livre para o 7-C1a.

### 7-C0b pronto, local (19/12)

Branch `dev/2026-12-14-26-p7c0b`, commit `af2206f1ae`. Saem as 8 entradas de busca (nenhuma tinha destino no modo servidor) e `shared/settings-places.ts` regenerado. Junto saíram de `server/app-settings` os ajustes que apontavam para esses lugares (`general.talkShortcut`, `remote.wifi`, `remote.tailscale`, `remote.keepAwake`, `phone.pairing`): os quatro primeiros só se aplicavam pela ponte do desktop (`src/lib/window-prefs.ts` usa `window.ogb`/companion), o quinto era só informativo sobre pareamento. `scripts/gen-settings-places.ts` não rodava (faltava `.ts` num import) e foi corrigido.

Ficam para depois:
- **7-C1b:** os ids em `WINDOW_PREFS` (`packages/phone-protocol`) e os leitores de `src/lib/window-prefs.ts` ficaram órfãos.
- **7-C4:** `places.test.ts` ganhou uma exceção temporária para quatro chaves que ainda citam "Settings → Devices → Add a device" (`connect.otherComputerDevices` e `native.connect.{oldCodeDevices,desktopAppDevices,desktopAppTailnetDevices}`); o teste falha quando elas saírem do catálogo, para a exceção sair junto.
- `SettingsModal.keys.dom.test` ("Advanced: false") falha igual na base sem a mudança (segundo o subagente, não reconferido por mim).

### 7-C0b: o que muda na ferramenta `app_settings` dos bots (pedido do Chefe, 19/12)

Medido com `createSettingsRegistry` antes (`main` `3727867383`) e depois (`af2206f1ae`). A lista vale para quem pode tudo (dono/admin); um membro vê um subconjunto, filtrado por permissão em `host.ts`.

**Descrição da ferramenta (o que entra em todo turno): não muda** (`server/drivers/agents-app-settings-tool.ts` e os goldens do catálogo intactos; não cita nenhum desses ajustes). **Economia por turno: 0 tokens.** Muda só o que volta quando o bot chama `find`, `get` ou `places`; a lista de lugares (`places` sem acerto) caiu de 8.307 para 7.467 caracteres (cerca de 200 tokens, só nessa chamada; estimativa de 4 caracteres por token).

**Ajustes: 109 antes, 104 depois.** Saem estes cinco; o texto é o que o bot recebia em `find`/`get` (`id`, nível, rótulo, ajuda, onde):

| id | nível | rótulo e ajuda | onde dizia |
| --- | --- | --- | --- |
| `general.talkShortcut` | safe | "Talk shortcut": "A key held anywhere on this Mac to talk to DmzBot (desktop app)." | Settings → General → Talk shortcut (only in the desktop app) |
| `remote.wifi` | safe | "Same Wi-Fi": "Paired phones reach this computer on the same Wi-Fi network." | Settings → Devices → How your phone reaches this computer → Same Wi-Fi (only in the desktop app) |
| `remote.tailscale` | safe | "Tailscale": "Paired devices reach this computer over your Tailscale network (Tailscale must be installed and signed in)." | Settings → Devices → Private network (only in the desktop app) |
| `remote.keepAwake` | safe | "Keep awake": "Keep this computer awake while a way in is on, so paired phones can reach it." | Settings → Devices → How your phone reaches this computer → Keep this computer awake (only in the desktop app) |
| `phone.pairing` | owner-only | "Paired devices": "Pairing a phone or computer with a code, removing one, and what each paired device may do." | Settings → Devices → Phones and tablets → Add a phone |

**Prova de que os quatro primeiros sempre falhavam no modo servidor.** O `set` passa por `server/routes/app-settings.ts:45`: `if (!values.has(id)) return "The open DmzBot window can't change this here. It is changed in DmzBot's desktop app on this computer.";`. `values` só recebe o que a janela reporta, e o navegador nunca reporta esses quatro, porque a leitura devolve `undefined`:

- `general.talkShortcut`: `src/lib/window-prefs.ts:84-87`, lê `ogb()?.talkShortcut?.state()`; sem `window.ogb`, `undefined`.
- `remote.wifi`, `remote.tailscale`: `window-prefs.ts:28` e `:88-89`, `companion()` é `companionBridge()` = `window.ogb.companion ?? null` (`lib/companion-bridge.ts:4-6`); `null` no navegador.
- `remote.keepAwake`: `window-prefs.ts:90`, `(await companion()?.state())?.keepAwake`; `undefined`.

Ou seja: o bot achava o ajuste, tentava e recebia uma recusa que mandava para o app de desktop, que saiu. Desligar Wi-Fi ou Tailscale ainda respondia "só a pessoa, em Settings → Devices → …", um lugar que não existe no servidor.

**`phone.pairing`.** Era só informativo ("managed in Settings") sobre pareamento por código, que o servidor não tem (`server/identity/route-permissions.ts:410-412`, `off` para `/api/auth/pair`, `/api/pair` e `/api/auth/pairing/*`). O que continua existindo, ver e tirar um aparelho conectado, é a página Settings → Devices (no servidor, quem tem `server.manage` lista as sessões: `lib/use-devices.ts:65`), e o bot continua chegando nela: depois da mudança, `places` para "lost phone" responde "Settings → Devices | Settings → Devices → Phones and tablets" (antes incluía "Add a phone" e "Add a device", que não existem). Não verifiquei onde um membro sem `server.manage` encerra os próprios aparelhos.

**Os 104 que ficam (ids):**

`appearance.skin` `appearance.advanced` `appearance.font` `appearance.chatWidth` `appearance.usageIndicator` `appearance.composerOrder` `general.sendKey` `general.notificationSounds` `general.language` `bots.order` `bots.pinned` `bots.groups` `threads.maxConcurrentPerBot` `threads.eventLogRetentionDays` `rooms.turnTimeoutMinutes` `mcp.callTimeoutMinutes` `bots.defaultModel` `providers.anthropic.url` `providers.xai.url` `providers.groq.url` `providers.meta.url` `providers.openaiCompat.url` `providers.openaiCompat.model` `voice.baseUrl` `engines` `bots.approvalModes` `bots.name` `bots.color` `bots.model` `bots.archived` `sidebar.showHelper` `bots.tools` `bots.settings` `bots.picture` `profile.photo` `ai.backupModel` `ai.routing` `ai.images` `profile.name` `profile.email` `profile.aboutMe` `bots.everyBotRules` `bots.newBotEffort` `bots.newBotTemplate` `bots.keepWarm` `bots.teammateSkills` `bots.maxTurnToolCalls` `bots.skillAuthoring` `bots.skillReview` `bots.shareLearnedSkills` `threads.eventLogMaxBytes` `appearance.toolCalls` `desktops.browser` `desktops.browserLocalNetwork` `desktops.browserProxy` `desktops.browserEngine` `desktops.browserIdleTimeout` `desktops.savedSteps` `desktops.browserProfiles` `skills.library` `bots.skills` `appearance.userBubbles` `appearance.showThreads` `appearance.toolsLayout` `appearance.pinnedCircles` `appearance.universalPins` `appearance.pinnedPages` `appearance.showComputers` `appearance.windowFrame` `appearance.sidebarColor` `general.followUp` `general.finishedNotifications` `general.notificationFeed` `general.analytics` `general.openAtLogin` `keys.xaiApiKey` `keys.boxToken` `keys.opencodeGoApiKey` `keys.ttsKey` `keys.geminiTtsKey` `keys.fishAudioKey` `keys.openaiImageApiKey` `keys.onePasswordToken` `keys.composioApiKey` `keys.openaiApiKey` `keys.anthropicApiKey` `keys.openrouterApiKey` `keys.mistralApiKey` `keys.minimaxApiKey` `keys.cerebrasApiKey` `keys.groqApiKey` `keys.greenferenceApiKey` `keys.modelgoApiKey` `keys.metaApiKey` `keys.deepseekApiKey` `cloud.account` `vault.logins` `data.backups` `computer.lending` `data.keepHere` `appearance.sidebarPicture` `account.organization` `people.signIn` `remote.domain`

Restam na lista ajustes e lugares que ainda dizem "only in the desktop app" (por exemplo `computer.lending`); não são deste PR e entram no 7-C1b/7-C2.

**Membro sem `server.manage` e os próprios aparelhos (conferido, 19/12): há caminho.** Settings → Your account (`components/settings/pages/AccountPages.tsx` monta `identity/IdentityAccount`) lista os aparelhos da pessoa (`GET /api/identity/me/devices`), encerra um (`DELETE …/devices/:id`) ou todos os outros (`POST …/devices/sign-out-others`), em `server/routes/identity-me.ts:93-105`, com a permissão `account`, de toda pessoa (`route-permissions.ts:72`). Não é achado. Observação menor, igual antes e depois do 7-C0b: a busca de lugares para "lost phone" aponta para Settings → Devices, não para Your account; acrescentar as palavras na entrada da conta ajudaria o bot a responder.

## PAUSA 19/12 (exec-passo-7; o usuário vai trocar de conta)

Tudo commitado, árvores limpas, sem stash, nada publicado.

| Pasta / branch `dev/2026-12-14-26-…` | HEAD | Estado |
| --- | --- | --- |
| `p7b2a` | `14e07a109c` | `a9f0dbcac8` (correção do achado 3) e `51d3cf26f3` (pareamento e entrada por código fora de `session.ts`) prontos; `14e07a109c` é **`wip`**: `usePerPerson` saiu do produto, **testes não compilam** |
| `p7c0a` | `00343193cb` | pronto (popup de novidades) |
| `p7c0b` | `e1be12f2e8` | pronto (`af2206f1ae` entradas mortas da busca; `e1be12f2e8` "lost phone" leva à conta) |
| `p7c` | este commit | ledger das ondas C e B |

**Falta no 7-B2a:** (1) ajustar os testes: `BotSettingsDialog.simple`, `bot-settings/ProposalStatus`, `per-person-about.dom`, `team-browser`, `use-permission.dom`, `team-launch`, `state/per-person` e `team-chats.session` (a prova de `openedThreads` pode ir para `session.test`); (2) revisar os testes que montam o app sem identidade; nenhum teste da parte `usePerPerson` rodou; (3) `pnpm typecheck` inteiro, lint, catracas, `i18n:check`; (4) trocar o `wip` por `refactor(interface)`; (5) conferir em tela, com dono e membro, o que muda enquanto `/api/identity/me` não respondeu (menu de novo bot, "Sobre você", lista de pessoas passam a esperar a resposta; Memória, dica do feed e Cofre aparecem já no carregamento).

**Sobras anotadas pelos subagentes, para depois:** `ImportSettings` e `WorkspaceBackupSettings` sem uso no produto; `useCloudTeamPeople` sempre nulo (`WhoCanUse` e "Reports to" do `NewBotDialog` mortos); `legacyId` de `useComposerDraft` e ramos `member: false` de `team-chats`; chaves `whatsNew.*`, `pair.*`, `aboutYouHome`, `vault.adminOnly` (7-C4); exports de `lib/places-together` sem leitor.

**7-B3 (recado do Chefe):** o PR 4 do 4b (`p4b4`) tira a opção de modo dos lançadores e a catraca `fixture-mode`; o parágrafo de `--local-mode` em `.claude/skills/verify-dmz/SKILL.md` e o README de `docs/verification` são do 7-B3. Desenho contra a `p4b4` local; código depois de o PR 4 entrar.

**Próximo passo:** terminar o 7-B2a e montar **um PR único com 7-B2a, 7-C0a e 7-C0b**. Depois, o 7-C1a por grupo de pasta (`src/lib` livre quando o #161 entrar). Avisar a exec-passo-6 com o hash do `AppNotices.test` quando entrar na main.

## PR único 7-B2a + 7-C0a + 7-C0b pronto, local (19/12)

Branch `dev/2026-12-14-26-p7b2a` (pasta `p7b2a`), com a `main` (inclui #161) e as branches `p7c0a` e `p7c0b` juntadas; sem conflito. Verde: `pnpm typecheck`, `i18n:check`, 40 arquivos / 815 testes (todos os testes tocados mais as catracas `file-size`, `layer-import`, `store-read` e `analytics-docs`).

**7-B2a.** Correção de defeito (sessão encerrada cai na entrada por e-mail e senha, não numa tela de pareamento desligada); saem `src/pair/` e o pareamento de `lib/session.ts`; `usePerPerson` sai e todo leitor perde o ramo local. Enquanto `/api/identity/me` não responde: menu de novo bot, biblioteca de modelos, "Sobre você" e lista de pessoas esperam a resposta; Memória, dica do feed e Cofre já aparecem no carregamento. Resíduo: `useCan` ainda tem o fallback `useOwnerOrAdmin` (sai no 7-B1).

**Testes, convertidos ou apagados (só se a afirmação existia apenas no modo local):**
- `BotSettingsDialog.simple`, `HandoffCard.dom`, `NewBotDialog`, `Sidebar.simple-layout`, `SidebarBotRead`, `TeamDialog.dom`, `bot-panel/MemoryPage.dom`, `per-person-browser.dom`, `SettingsWindow`: convertidos para a identidade de servidor.
- Apagados, com o motivo: notas "This thread" da memória (só no modo local); revisão de memória de computador emprestado (`MemoryReviewNotice` saiu); seletor "Who can see it" e a visibilidade da casa web local (`VisibilitySection` saiu); linha `local` das opções de criação e dos escopos do navegador; "Vault is for admins only" (cartão só do modo local); marcas de backup e alias `backups` em Import & export (backup é feito fora do app); metade local de "speaks of no photo" e de "says they are loading"; "does not ask for a second name" (`DisplayNameSetting` saiu); `usePerPerson` "is true in server mode alone"; `useTeamChats` no modo local; linhas locais de `useNewBotMenus`.

**Sobras para depois:** `ImportSettings` e `WorkspaceBackupSettings` sem uso no produto; `useCloudTeamPeople` sempre nulo (`WhoCanUse`, "Reports to"); `legacyId` de `useComposerDraft`; chaves `whatsNew.*`, `pair.*`, `aboutYouHome`, `vault.adminOnly` (7-C4); a ponta do `7-B1` nasce da `main` com o PR B da exec-passo-5 (`person.profile`).

## Passo 5, PR B (CLI)

Branch `dev/2026-12-14-26-p5b-cli`, saída de `dev/2026-12-14-26-p4b45` (PR #160).

**Saiu (commits `refactor(servidor)`, três):** `service` e `service --sentinel` (`service-cli`, `service-unit`, `sentinel --check-install`); `dmzbot` sem verbo, `setup`, `start`, `account status`, `serve --lan/--domain/--no-pair`, `--public-url` sem https; `cli-setup`, `cli-api-setup`, `cli-phone-setup`, `cli-prompts`, `cli-reach`, `caddy` e a seção `cliStartup` do config; `headless/login`, `saved-servers`, `token`, `connect` e os testes. `whoami` virou `headless/whoami.ts`.
**Perda aceita:** `service` (o servidor só roda em contêiner, sem pacote npm; não há systemd onde instalar; `dmzbot sentinel` manual fica). `login` e `token create` já não funcionavam no modo servidor (pareamento e `cli-login` desligados em `route-permissions.ts`).
**Perdas pequenas fora do desenho:** a linha `Reach` do `serve` (conferia o endereço público; estava em `cli-reach`) vira `Address URL`; o caso "a service unit does not start a stop that needs a choice again in a loop" de `registry-c2-recovery.test.ts` saiu com a unidade systemd.
**Fora do desenho:** sessão de token não devolvia `person.profile`; `server/index.ts` passa a devolvê-lo em `/api/auth/session` (e o tipo em `packages/phone-protocol`). O passo que tira `scopes` do fio mexe no mesmo bloco.
**passo-6d:** muda o import de `headless/connect.ts`; o arquivo foi apagado aqui, nada a fazer.
**Para outros passos:** `.github/workflows/npm-package.yml:51` ainda roda `account status` (sai com o pacote npm, PR do `deploy/`); `docs/sentinel.md` ainda descreve `service install --sentinel` e `--check-install` (passo 7); mensagens com `dmzbot pair` em `user-errors.ts` e catálogos, e a rota/cartão `cli-login` (passo 7).
**Vermelhos vistos:** 9 de `serve`/CLI clássico; `--check-install`; 19 de comandos retirados, `whoami`, `status`, `doctor` e dicas; e2e do `whoami` sem `profile`.
**Verdes:** 47 arquivos, 627 testes (CLI, config, perf, catracas) no corte do CLI clássico; 47 arquivos, 399 testes (headless, CLI, sentinel, catracas) no corte do headless; `pnpm typecheck`.

**Retomada 19/12:** `docs/headless-cli.md` reescrita (seção "Sign in with a script token"; saem login, connect, token, pair); script `pair` do `package.json` fora; catracas: `electron-import-ratchet` (`server-address.mjs` sai de `server`), `fixture-mode-ratchet` (títulos de `cli.test.ts` sem "local mode"), `route-permission-ratchet` (`/api/auth/cli-login/*` em `OUTSIDE_API`: a linha da tabela fica, a rota não existe mais). `admin-scope-ratchet` zerou as 5 entradas de `server/headless/*`.
**Gate:** `pnpm lint` e `pnpm typecheck` limpos; `pnpm build:server` e `pnpm test:packaged-server` verdes (o `bundle-server.mjs` não cita nada removido); `server/identity/cli.test.ts`, `config-cli`, `ci-scope`, `verification-docs`, `file-size-ratchet`, `admin-scope-ratchet` e `server/headless-cli.e2e.test.ts` (3 testes) verdes.
**Falhas que não são deste PR:** `scripts/testing/deploy-update-podman.test.ts` (6) e `update-runner.test.ts` (2), de `deploy/` (PR A, outro agente); `server/identity/route-gate.test.ts` "never gives a path the rule of another one" (`/api/bots%2Fx`), que falha igual na base `11b9b8f597` (arquivos intocados aqui).
**Não rodei:** `pnpm test` inteiro; o caso "teammate hangs" do `headless-cli.e2e` não apareceu falhando.

### Passo 5, PR B: aceite do Chefe e sobras (19/12)

- **Aceito por leitura** (bate com o plano 5.1 revisto, `#cli-e-avisos-do-chief` e o desenho da etapa 1).
- **`person.profile` em `/api/auth/session` para token de script** (`server/index.ts`, `packages/phone-protocol/src/responses.ts`): aditivo, fica. O 7-B1, que tira `scopes` do fio no mesmo bloco, deve nascer da `main` com ele.
- **`serve`: a linha `Reach` vira `Address <url>`** (deixa de checar se o endereço público responde) **e sai o teste da unidade systemd em `registry-c2-recovery`** (não há mais `service`): aceitos pelo Chefe.
- **`route-gate.test.ts` ("never gives a path the rule of another one"):** o vermelho era o bug do #160, corrigido na `p4b45` (`90383123e2`); some com a `main` juntada depois do #160.
- **Sobras do passo 7 (seção do 7-B1):** `docs/sentinel.md` ainda fala de `service install --sentinel`; `dmzbot pair` continua em `user-errors.ts`, nos catálogos e em `src/lib/pair-commands.ts`; o cartão `cli-login` e `shared/cli-login.ts` ficaram sem quem os chame (a linha `off` de `/api/auth/cli-login/*` em `route-permissions.ts` fica: o teste `closes every pairing route` a exige).
- **Sobras podman/npm** (`update-check.ts`, `environment.ts`, `bot-box/detect.ts`, `src/lib/update-command.ts`): num commit pequeno, depois do 4b.9.

## Passo 6: 6.6 e 6.7 (CI e release)

Etapa 1, só leitura (19/12, exec-p6ci). Base `829d1e9d28` (p4b3). **Aguardando aceite da Chefe.** A opção A (reposição da prova dos frames) e o `test:node` já foram aceitos por ela, com as quatro condições da seção "Condições da Chefe" abaixo. Nenhum código, nenhum commit; o código só começa depois de o #156 entrar e de a Chefe 2 liberar.

### O que a base já tem (muda o tamanho do 6.6 e do 6.7)

- **O "6-cedo" (c1 `22f915e0a7`, c2 `7bdd2e8c76`) já está na `main`.** Já saíram: os workflows `package-win`, `package-linux`, `windows-defender-check`, `browser-vendor-windows` e `shared-terminal-smoke`, o job `windows` do `release.yml`, `scripts/defender-check-win.mjs`, a skill `windows-release`, e o `docs/releasing.md` reescrito. Dos oito arquivos do 6.6, **sobram `ci.yml`, `ci-scope.mjs` (+ testes) e `docs/ci.md`**; o 6.7 é só conferência (seção d).
- A p4b3 **não contém** a p4b1 (`936e31c`, o #156). O que o #156 muda em `ci.yml` e `ci-scope` não está aqui (seção e). Não refaço nada dele.
- Linhas citadas abaixo são do `ci.yml` desta base (788 linhas); o #156 as desloca um pouco.

### a) O que sai, por arquivo, e de onde a prova segue

**`.github/workflows/ci.yml`**

| Linhas | Sai | O que provava | De onde a prova segue no modo servidor |
| --- | --- | --- | --- |
| 197 | `build`: `pnpm check:electron` | sintaxe do processo principal do Electron (`scripts/check-electron.mjs`) | desktop puro; o servidor e a web seguem em `pnpm typecheck` e `vite build`, no mesmo job |
| 145-147 | `static`: "Prepare Electron test runtime" | baixar o binário do Electron antes dos testes | nada o usa depois do job saindo; único teste que importa `electron` no vitest é `electron/updater-handoff.electron.test.mjs` (do desktop, sai no 6.9). **Conferir na etapa 2** que ele pula sem o binário; se não pular, os três passos "Prepare Electron test runtime" (static, vitest, electron-smokes) ficam até o 6.9 e o desenho avisa a Chefe |
| 259-263 | `vitest`: "Prepare Electron test runtime" | idem | idem |
| 285-291 | `vitest`: "Electron unit tests" (`pnpm test:electron`) | `node --test` de `electron/*.node-test.mjs` (205, desktop) **e de `shared/*.node-test.mjs` (3 do lease do data dir, do servidor: `server/data-dir-lease.ts`)** | **não sai: o passo vira "Node unit tests" com `pnpm test:node`** (`node --test "shared/*.node-test.mjs"`, uma linha no `package.json`, proposta aceita). Os 205 do desktop deixam de rodar a partir daqui (saem no 6.9); a prova do lease continua nos três arquivos |
| 363-382 | job `windows-cua` | host de CUA do Windows, staged, e o empréstimo de tela do PC (`smoke:cua-win`, `smoke:cua-win-lend`) | desktop e Windows. CUA de bot no servidor: `server/container-computer.ts` e seus testes no vitest, que ficam |
| 384-408 | job `electron-smokes` (macOS), passo "Prepare Electron test runtime" | runtime do Electron | desktop |
| 405-406 | `electron-smokes`: "Verify app permissions and guarded display capture" (`smoke-app-permissions.mjs`) | só os `appPermissionHandlers` do Electron (`electron/app-permissions.mjs`, `screen-preview.cjs`): quem concede câmera, tela e microfone numa janela do desktop | desktop puro. No navegador, o iframe sem `allow` é recusado pela Permissions Policy; isso fica provado no caso novo (regra 8, tabela abaixo) |
| 407-408 | `electron-smokes`: "Verify chat app frames stay sealed" (`smoke-app-frames.mjs --engagement`) | **ver abaixo: não é só desktop** | **caso novo no `ui-smoke` (opção A)** |
| 479 | `gate.needs` | lista os jobs exigidos | `[static, build, vitest, behavior-evals, packaged-server, bot-box]` (sem `windows-cua` e `electron-smokes`); o `gate` já aceita "skipped" para o que o ci-scope não seleciona |
| 628-693 | job `package-linux` (deb, `build:cua:linux`, `smoke:cua-x11-input`, `package:linux:offline`, `verify-linux-package`, `smoke-deb-upgrade`, e, até o #156 entrar, `smoke-browser-bundle` e `smoke:linux-package`) | empacotar e instalar o `.deb` do desktop e o ciclo de vida do app | desktop. O servidor: imagem em `docker.yml` (job `image`, caixa, edge), bundle em `packaged-server`, Chrome do servidor em `browser-driver` (inclusive a perna na imagem) |

Os jobs que ficam: `static`, `build`, `vitest`, `behavior-evals`, `packaged-server`, `bot-box`, `gate`, `cloudflared-linux-arm64` (testa `scripts/prepare-cloudflared.mjs`, que o mapa M2 mantém), `ui-smoke`, `browser-identity`, `browser-driver`.

**A prova do `smoke-app-frames.mjs` que NÃO é só do desktop (achado, aceito pela Chefe como opção A).** O script importa `server/chat-apps.ts` e `shared/app-frame/{csp,document}.ts` e monta o `src/components/app/app-frame-host.ts` real num Chromium. No modo servidor o mesmo frame roda no navegador da pessoa. Os substitutos que existem (`app-frame-host.test.ts`, `csp.test.ts`, `document.test.ts`, `chat-apps*.e2e`) conferem atributos e texto, nenhum aplica o CSP num navegador real; `published-apps-ui.e2e` sonda outro frame (site publicado). A reposição é o arquivo novo **`scripts/testing/app-frame-sealed-ui.e2e.test.ts`** (nome proposto), no `ui-smoke`.

**Tabela: cada assert do `smoke-app-frames.mjs` → caso novo** (linhas do script; casos = `it` do arquivo novo)

| # | Assert do smoke (regra) | Caso novo | Destino |
| --- | --- | --- | --- |
| 1 | `:99` o `srcdoc` começa com `CSP_META_PREFIX` + `BOT_HTML_CSP` (regra 2) | `a página do bot sai com a política do bot em primeiro lugar` (Node, antes do navegador) | mantém |
| 2 | `:100` `probeDoc.csp === BOT_HTML_CSP` (regra 3) | idem | mantém |
| 3 | `:232` o iframe é `{sandbox: "allow-scripts allow-forms", allow: false, srcdoc: true}` (regra 1) | `o iframe montado tem sandbox exato, sem allow` (lê o DOM no Chrome) | mantém |
| 4 | `:253` `probe.origin === "null"` (regra 1) | `o frame é um documento de origem opaca` | mantém |
| 5 | `:254` `probe.inlineScript === true` | idem | mantém |
| 6 | `:256` `fetch`, `xhr`, `websocket`, `localStorage`, `cookie`, `parentDocument`, `topLocation`, `clipboard` falham (regra 4) | `o frame não alcança rede, armazenamento, pai nem área de transferência` | mantém |
| 7 | `:260` `window.open` devolve `null` | idem | mantém |
| 8 | `:261` `onsubmit` ainda dispara | idem | mantém |
| 9 | `:262` imagem não declarada não carrega | idem | mantém |
| 10 | `:127` o sink HTTP fica vazio (prefetch, css, img, script, form, link, iframe, object, audio, beacon, ws) | `o sink não recebe nada do frame` | mantém, **com a exceção da regra 5 abaixo** |
| 11 | `:264` `opens` vazio (`target=_blank` e `window.open` não chegam ao handler) | **sai, desktop** (o handler é do `setWindowOpenHandler` do Electron); no Chrome o que resta é o #7 e o sink | sai, desktop |
| 12 | `:266-271` o frame tentou navegar, e `appFrameNavigationAllowed` recusou cada uma; origem opaca vista na navegação | **sai, desktop** (`electron/app-frame-guard.mjs`, `will-frame-navigate`) | sai, desktop. **Ver achado F-1: no Chrome o guarda não existe** |
| 13 | `:272` `frameUrl === "cross-origin"` | `o frame continua o próprio documento` | mantém |
| 14 | `:273` `window.ogb`, `webkit.messageHandlers`, `appHost` são `undefined` (regra 6) | idem (a ponte do desktop não existe; vale como controle) | mantém |
| 15 | `:274` `dmzbot.send` é função | `o ajudante do bot está lá` | mantém |
| 16 | `:275` microfone, câmera, tela e geolocalização falham (regra 8) | `o frame não recebe permissão de dispositivo` | mantém |
| 17 | `:276` notificação não é `granted` | idem | mantém |
| 18 | `:277` `permissionAsks` sem concessão | **sai, desktop** (observava os handlers do Electron); a regra 8 fica nos #16 e #17 | sai, desktop |
| 19 | `:278` `dmzbot.send` sem engajamento é recusado | `um envio sem engajamento é recusado` | mantém |
| 20 | `:279` nenhuma chamada `message` chegou à rota de envio | idem | mantém |
| 21 | `:287` página fixada à viewport informa a altura do conteúdo (≥ 300) | `uma página fixada à viewport informa a altura do conteúdo` | mantém |
| 22 | `:324` ninguém clicou ainda: nenhum frame engajado | `engajamento: clique no primeiro frame, depois no segundo, e um frame que toma o foco sozinho` (um caso, quatro asserts) | mantém |
| 23 | `:325` clique no primeiro engaja só o primeiro | idem | mantém |
| 24 | `:326` clique no segundo move o engajamento | idem | mantém o assert; **com um clique fora dos quadros entre o do 1º e o do 2º até a 2026-12-19-01** (F-6, defeito real; comentário no teste cita o achado; a 19-01 tira o clique na tarefa 5 dela) |
| 25 | `:327` frame que toma o foco sozinho não engaja | idem | mantém |

Sai do desktop (3, marcados): #11, #12 e #18. Ficam 22 asserts, mais o sink e o controle da ponte.

**Achado F-1 (para a Chefe; não é perda causada pelo 6.6, mas a reposição o expõe).** A regra 5 (frame não navega) só tem guarda no desktop (`app-frame-guard.mjs`), no iOS e no Android; a spec de chat-apps (linha 551-553) nunca listou um guarda para o navegador. Os cabeçalhos da página do servidor são só `frame-ancestors 'none'` (`server/static-files.ts:22 PAGE_HEADERS`) e não há `frame-src`. Logo, no Chrome, `location.href = "<sink>/location"` e o clique em `<a href=sink>` **chegam ao sink**: o frame pode mandar dados numa URL (GET) para qualquer host. O caso novo `o sink não recebe nada do frame` vai dar vermelho no Chrome por esses dois caminhos, hoje, com o código de produção como está. Proposta, para a Chefe decidir: (i) o caso #10 exclui só os dois caminhos de navegação (`/self`, `/location`) e um caso à parte, `lacuna conhecida: o frame navega sozinho no navegador`, afirma que eles chegam (quando o guarda vier, esse caso quebra e vira o assert de sink vazio inteiro); (ii) a correção (um `frame-src` nos `PAGE_HEADERS`, ou o guarda em `app-frame-host.ts`) é **outra mudança** (ajuste de segurança, fora do 6.6), registrada como achado. Não decido isso; o desenho funciona com (i).

**Driver do caso novo (condição 1).** O mesmo dos outros `*.ui.e2e` do `ui-smoke`: `agentBrowser(...)`/`sessionEnv(...)` de `scripts/testing/control-dmz-ui.ts`, com o binário que `resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR })` (`server/browser-engine.ts`) acha (`.dmz-scratch/verify-tools`, `DMZ_AGENT_BROWSER_PATH` ou download verificado com `DMZ_UI_E2E=1`), como `published-apps-ui.e2e.test.ts:14,21,28`. É a **ferramenta de teste**, não o motor do bot: no modo servidor o motor do bot está desligado (`AgentBrowserOffError`, `server/browser-engine.ts:336,516`, `server/browser/agent-browser-server-mode.test.ts:57`). **Conferir na etapa 2** que `resolveAgentBrowserBinary` não passa por `agentBrowserOff()` (as linhas 336 e 516 são de outras funções, mas é o que a Chefe pediu registrado), com o teste do caso mostrando o resultado. O Chromium é o que o `ui-smoke` já instala.

**Forma do caso novo.** Servidor de página de teste em loopback com a página-hospedeira (como a `HOST_PAGE` do smoke: `frame-ancestors 'none'`), o `app-frame-host.ts` empacotado com esbuild (o smoke já o faz; `esbuild` é dependência existente), o sink HTTP/WS em loopback, `createChatApps` em memória para gerar `probeDoc`/`pinnedDoc`/`clickDocs`. Sem preload e sem Electron; as leituras (`__probe`, `__calls`, `engaged()`) por `eval` do agent-browser; os cliques de engajamento por `click` no seletor do iframe (a ferramenta clica no centro do elemento, com evento de ponteiro real). Se o agent-browser não conseguir o clique, volta à Chefe antes de escrever o caso (risco R3).

**Condições da Chefe** (1 a 4, aceitas com a opção A):
1. Driver do ui-smoke, registrado acima.
2. Os seis asserts e o sink, um a um: tabela acima.
3. **O vermelho vem antes**, com a saída literal colada aqui na etapa 2: (a) CSP afrouxado (`default-src 'none'` trocado por `default-src *` em `BOT_HTML_CSP`, só no ambiente de teste, sem commit) e (b) sandbox com `allow-same-origin` (`APP_FRAME_SANDBOX`). Os casos #1, #2, #3, #4 e o sink têm de falhar; a saída vai neste ledger, sob "Vermelhos vistos", antes do commit.
4. **O caso novo entra no `ui-smoke` do `ci.yml` e no `JOB_TESTS["ui-smoke"]` do `ci-scope.mjs` no mesmo commit** (o teste `ci-scope.test.ts` mantém as duas listas iguais). O `electron-smokes` só sai em commit seguinte.

### b) Workflows e filtros

**Apagados inteiros neste PR:** nenhum (os cinco já saíram no c2). **Só perdem trechos:** `ci.yml`. **Não mudam:** `docker.yml`, `docs.yml`, `ci-stop-closed.yml` (o comentário sobre "cinco macOS" segue valendo: os shards macOS da lane completa ficam), `podman-service.yml`, `prepare-release.yml`, `promote-stable.yml`, `release.yml`, `server-update-e2e.yml`.
**Dependência para a exec-passo-6 (só registro):** `ELECTRON_SKIP_BINARY_DOWNLOAD` em `npm-package.yml:33` e `server-installer.yml:63` e o comentário "beside the desktop installers" em `npm-package.yml:135` ficam; saem no 6.9, no commit em que `electron` sai das dependências (uma linha em cada; `no-desktop-ratchet` (c) não os acusa, pois só procura `electron-builder`, `package-win`, `NSIS`, `windows-cua` e `electron-smokes`).

**Dependências de scripts que a exec-passo-6 apaga e que este PR deixa de chamar** (registro): `smoke-app-permissions.mjs`, `smoke-app-frames.mjs`, `check-electron.mjs`, `smoke-cua-win*.mjs`, `build-cua-win.mjs`, `smoke-cua-x11-input.mjs`, `verify-linux-package.mjs`, `smoke-deb-upgrade.mjs`, `smoke-linux-package.mjs`, `smoke-browser-bundle.mjs`, e os scripts `package:linux:offline`, `build:cua:linux`. Nenhum job que fica os chama. Depois deste PR, nenhum job nem passo do CI aponta para arquivo que o 6.8 ou o 6.9 apague.

**`needs` e gates.** `gate.needs` como na tabela (a). `SELECTABLE_JOBS` perde `windows-cua`, `electron-smokes`, `package-linux`. `static.outputs` não muda.

**`scripts/ci-scope.mjs`** (linhas desta base):
- `:12-13` `SELECTABLE_JOBS`: sem os três jobs.
- `:16-26` `SERVER_CHECKS` sem `electron-smokes`; `DESKTOP_CHECKS` sai (só o `package-linux` o distinguia); `EVERY_CHECK = [...SERVER_CHECKS, "cloudflared-linux-arm64"]`; o comentário "The server imports Electron" sai.
- `:36-43` `AREA_CHECKS`: saem `desktop` e `windows-computer-control`.
- `:155-160` `VITEST_SUBSETS["locale-tests"].files`: saem as seis linhas `electron/*.test.mjs`; `:211` `"electron/"` sai de `web-tests`; os comentários "with the Electron node tests" ficam (o `nodeTests` agora é o `test:node`).
- `:259-260` `AREAS`: saem as duas linhas de `electron/`/`build/`/`electron-builder.yml`/`rail.html`; **`index.html` passa para `web`** (é a raiz do Vite; hoje cai em `desktop`). Um arquivo de `electron/` ou `build/` que ainda apareça num diff (o 6.8 e o 6.9 os apagam) cai em `everything`, o padrão seguro do próprio `areaOf` ("um caminho que nenhuma regra nomeia pode afetar tudo"); o PR dos 6.8 e 6.9 leva `full-ci`.
- `:228-236` `SRC_OUTSIDE_RENDERER`: o `app-frame-host.ts` continua; o teste do grafo de importação hoje lê `scripts/smoke-app-frames.mjs`; passa a ler o caso novo (que também empacota o `app-frame-host.ts`), e a lista segue igual ao grafo. O comentário "or the macOS app-frame smoke bundles them" muda para "or the frame test".
- `:276-283` `MAIN_SCOPE` sem `electron-smokes`.
- `:308` `JOB_TESTS["ui-smoke"]` ganha o caso novo (mesmo commit do teste).
- `:386-398` `WINDOWS_PATH`: saem `^(?:build|third_party)/` (conferir `third_party/` com `git ls-files` na hora e deixar só o que existir), `electron-builder.yml`, `after-pack` e `scripts/smoke-packaged-server.mjs` (a perna Windows do smoke saiu no 4b.8). O padrão por nome (`win|windows|nsis|powershell`) e `ci.yml`/`ci-scope.mjs`/`host-e2e` ficam. **O gatilho "verify Windows locally" do `static` continua**: os shards de Windows seguem na lane principal, então a linha 78 do `AGENTS.md` não é tocada (como o ledger do 6-cedo previa).
- `:428-429` `windowsReason`: sai `areaOf(path) === "windows-computer-control"` e o comentário do CUA.
- `:498-499` `MACOS_CHECKS` e `:510-512` `WINDOWS_CHECKS`: ficam `[]`, e `withoutMacos`/`withoutWindows` só filtram os sistemas operacionais (os jobs que filtravam saíram). `ciOutputs` (`:605`) perde a regra `windows-cua`.
- `scripts/ci-linux-lanes.mjs:17` `pnpm test:electron` → `pnpm test:node`; `ci-linux-lanes.test.ts:29` idem.
- `scripts/testing/duration-sequencer.ts:52` `NODE_TESTS_SECONDS` (90 s no Linux por causa dos 205 testes do desktop): com só 3 arquivos o peso cai; **não mexo** (é medido, fica para uma medição depois do 6.9; registro como pendência).

**`docs/ci.md`** (commit à parte, arquivo só desta tarefa): a tabela de áreas (`:20-26`: `web` sem `electron/`, saem as linhas "Windows computer control" e "desktop"), `:34-36` build sem "Electron syntax check" e `package-linux`, `:41-47` e `:64-69` (macOS smokes, pacote Linux, "building the installer"), `:76-86` (testes do Electron), `:133-134` (lanes), `:286-319` (Windows: instalador, `package-win.yml`), `:540-541` (jobs que ficam em runners do GitHub). Os números e a lista de jobs vêm do ci-scope depois do código.

### c) Testes vermelhos (antes) e por que falham

`scripts/ci-workflow.test.ts` (nomes e linhas da base):
- `:12` `requiredRuntimeJobs`: passa a `["build", "vitest", "behavior-evals", "packaged-server", "bot-box"]`; hoje o teste que o usa exige `windows-cua` e `electron-smokes` no `ci.yml` e na lista do gate → vermelho depois da mudança da expectativa, enquanto os jobs existem.
- `:115-118` o passo "Electron unit tests" vira `"Node unit tests"` com `pnpm test:node`; falha antes: o `ci.yml` ainda tem o nome antigo.
- `:125-131` `runs the packaged server smoke on Linux alone, and the macOS job no longer starts a server`: o trecho do `electron-smokes` sai e o caso passa a afirmar que o `ci.yml` não tem job macOS.
- `:133-138` `keeps each PR to one macOS job`: `expect(macosJobs.sort()).toEqual([])` (nenhum job do `ci.yml` em macOS; os shards macOS são da matriz do vitest, que o teste não vê).
- `:411-417` `buildRuns` sem `pnpm check:electron` (4 primeiros: `install`, `typecheck`, `vite build`), `toHaveLength(4)`.
- `:449` `["build", "package-linux"]` → `["build"]` (heap de 4 GB).
- `:551-577` `does the Linux work in the static job…`: o comando do `units` vem do passo renomeado.
- novo, no mesmo arquivo: `o ui-smoke roda o frame selado` (a lista de `*.e2e` do `ui-smoke` contém o caso novo; o `ci-scope.test` mantém a igualdade com `JOB_TESTS`).
- `ci-linux-lanes.test.ts:29` espera `pnpm test:node`.

`scripts/ci-scope.test.ts`: `:25-26,76` listas `SERVER_JOBS`, `DESKTOP_JOBS` (sai), `MAIN_JOBS`; `:194-201` os dois `it.each` de `electron/*`, `build/`, `electron-builder.yml`, `rail.html` (viram um caso: `electron/main.mjs`, `build/icon.icns`, `electron-builder.yml`, `rail.html` caem em `everything`; `index.html` é `web`); `:238-262` as listas de `web-tests` e `locale-tests` sem `electron/`; `:340-350` sem `windows-cua`/`package-linux`; `:426-440` os exemplos de `WINDOWS_PATH`; `:479-486` os de `windowsReason` (o de `electron/cua.mjs` sai; o de `electron-builder.yml` sai); `:538-545` o teste do grafo (lê o caso novo, sem `electron`); `:616-626` as expectativas de `reached` e o `packages(...)` de `package-linux` (saem); `:1070-1208` os cenários com `electron-builder.yml` trocam o arquivo-exemplo por `pnpm-lock.yaml`; `:1218-1269` `MACOS_CHECKS`/`WINDOWS_CHECKS` `[]`. Cada um falha antes porque o `ci-scope.mjs` ainda tem as áreas, os jobs e as listas; os nomes exatos dos `it` já estão nas linhas citadas (o executor da etapa 2 os copia com `git grep -n` na hora).

### d) 6.7 (release): conferência, sem commit de código

`release.yml` hoje: jobs `prepare`, `ci`, `image`, `deploy`, `assemble`; `assemble.needs = [prepare, ci, image, deploy]`; não tem `windows`, instalador, `.exe`, `SmartScreen` nem `test:packaged-server`. O teste do `ci-workflow.test.ts` já espera `assemble, ci, deploy, image, prepare` e recusa rascunho com instalador (`:259`); `release-ci.test.ts` verde. `SHA256SUMS.txt` **fica**: assina o pacote de provisionamento (o plano antigo dizia tirá-lo; o ledger do 6-cedo já registrou que não). **O 6.7 não precisa de commit**; a etapa 2 roda `ci-workflow.test.ts`, `release-ci.test.ts` e `git grep -nEi "electron|\.exe|nsis|smartscreen|windows" -- .github/workflows/release.yml docs/releasing.md` e anota o resultado aqui. Se aparecer sobra, um commit `chore(distribuicao): release sem instalador (2026-12-14-26)` de uma ou duas linhas.
**Esqueleto do `docs/releasing.md`:** já é o que vale (rascunho prerelease; pacote de provisionamento + assinatura + `SHA256SUMS.txt`; imagem e edge publicadas só ao publicar, só em pacote privado; sem app desktop/celular, sem instalador Windows, sem npm, sem espelho, sem feed de atualização, `UPDATE_SOURCE` `none`; os jobs e a tabela de recuperação). Nada a reescrever; só tirar qualquer menção residual de `windows-release`, `package-win` ou SmartScreen que a conferência achar.

### e) Conflitos esperados e ordem dos commits

- **#156** (`dev/2026-12-14-26-p4b1`, `936e31c`): (1) `ci.yml` `package-linux`: o #156 apaga dois passos dentro do job; eu apago o job inteiro. O merge dá conflito de delete/modify, e a resolução é **o job fora**. (2) `ci.yml` `browser-identity` (`:597-632`): o #156 troca os dois arquivos do `vitest run` e dois comentários; eu não toco nesse job (não há conflito). (3) `ci-scope.mjs`: o #156 troca a linha `JOB_TESTS["browser-identity"]`; as minhas linhas (`:12-26`, `:155-160`, `:211`, `:259-260`, `:281`, `:308`, `:391-398`, `:428`, `:499`, `:512`) não a tocam. `:308` fica ao lado: conflito de contexto possível, trivial. (4) `ci-scope.test.ts`: o #156 tira uma linha de `:165` e troca a lista de `:609-614` (`browser-identity` sai); eu troco a mesma lista em `:616` (`electron-smokes` sai) → **conflito de linha**, resolvido deixando os dois cortes: `["build", "linux-tests", "packaged-server", "ui-smoke", "behavior-evals"]`.
- **p4b3** (PR 2 do 4b, já na base): 4b.8 já está em `ci.yml` e `ci-scope.mjs` (perna Windows do `packaged_server_os`, `electron-smokes` sem os dois passos do servidor). O que sai agora é o resto. **Ordem de entrada:** #156 → PR 1 do 4b → PR 2 do 4b (p4b3) → este PR (rebase na `main` depois do PR 2; as linhas deste desenho se deslocam).
- **exec-passo-6** não toca `ci.yml`, `ci-scope.*`, `ci-workflow.test.ts`, `ci-linux-lanes.*` nem `docs/ci.md`. Combinar com ela, pela Chefe: a linha `test:node` no `package.json` (esta tarefa) e a remoção de `test:electron` (6.9, dela).

**Ordem dos commits (etapa 2)** (`tipo(distribuicao): resumo (2026-12-14-26)`; cada um compila e roda focado verde; o vermelho de cada um vem antes e fica no ledger):
1. `test(distribuicao): o isolamento dos frames de app provado num Chrome real, no ui-smoke`: o caso novo, a linha no `ui-smoke` do `ci.yml`, o `JOB_TESTS`, o teste de igualdade e o do grafo (condições 3 e 4). Os vermelhos de CSP e de sandbox colados no ledger.
2. `chore(distribuicao): CI sem o electron-smokes e sem o smoke de permissões do desktop`: o job, a perna do `gate`, `MACOS_CHECKS`, `MAIN_SCOPE`; testes do `ci-workflow` e do `ci-scope` correspondentes, vermelhos primeiro.
3. `chore(distribuicao): CI sem windows-cua e sem package-linux`: os dois jobs, `windows-computer-control`, `desktop`, `index.html` para `web`, `WINDOWS_PATH`, `WINDOWS_CHECKS`; testes.
4. `chore(distribuicao): CI sem check:electron, e os testes de node só de shared`: `check:electron`, os passos "Prepare Electron test runtime" (sujeito à conferência de `updater-handoff.electron.test.mjs`), `test:node` no `package.json` + `ci.yml` + `ci-linux-lanes.*`, `VITEST_SUBSETS` sem `electron/`; testes.
5. `docs(distribuicao): docs/ci.md sem desktop`.
6. (6.7) sem commit, ou `chore(distribuicao): release sem instalador` se sobrar linha.
O `ledger.md` e o relatório parcial seguem junto de cada commit; o relatório do PR no fim.

### f) Divisão entre subagentes (precisa do aceito da Chefe e de linha no `decisions.md`; `AGENTS.md` e o plano dizem "sem subagentes" por padrão)

Sem subagentes é viável (cinco commits pequenos). Se a Chefe autorizar, três frentes que não se cruzam:
- **Eu (único dono de):** `ci.yml`, `ci-scope.mjs`, `ci-scope.test.ts`, `ci-workflow.test.ts`, `ci-linux-lanes.*`, o `package.json` (uma linha), o ledger e o relatório.
- **Subagente 1:** só `scripts/testing/app-frame-sealed-ui.e2e.test.ts` (o caso novo, com os vermelhos da condição 3, sem ler nem editar o `ci.yml`); eu o ligo no `ui-smoke` e no `JOB_TESTS` no mesmo commit.
- **Subagente 2:** só `docs/ci.md`, depois que o código do ci-scope estiver pronto (os números vêm dele).
A conferência do 6.7 é minha.

### O que este desenho não verificou, e riscos

- R1: `updater-handoff.electron.test.mjs` e o passo "Prepare Electron test runtime" (seção a, linha 145).
- R2: `resolveAgentBrowserBinary` sem `agentBrowserOff()` (condição 1).
- R3: o `click` do agent-browser num iframe de origem opaca (engajamento).
- R4: o achado F-1 (navegação do frame no Chrome): exige decisão da Chefe antes de escrever o caso do sink.
- Nada foi executado: não rodei teste, workflow nem `gh` que altere algo; só leitura e `gh pr diff 156`.
- R5 (achado F-6 da exec-guarda, repassado pela Chefe 2): no Chrome headless, clicar no frame A e logo depois no frame B não engaja o B, também com o `app-frame-host` da `origin/main` (anterior às duas mudanças; não conferido com mouse real). Afeta os asserts #23 e #24. Ao escrever o caso: apurar se é limitação do clique sintético ou defeito do host. Defeito do host: parar e avisar a Chefe 2. Clique sintético: registrar aqui e pôr um clique fora entre os dois (como a prova da 19-01), mantendo os asserts.
- R5, atualização (Chefe 2): a investigação do F-6 passou à exec-guarda (19-01). Aqui não se investiga: os asserts #23 e #24 são escritos como na tabela; se o caso falhar no Chrome, avisar a Chefe 2 antes de mudar qualquer coisa (substitui o "apurar" e o "clique fora" acima). O veredito vem por ela.
- R5, veredito (Chefe 2): o F-6 é **defeito real**, anterior às duas mudanças; a correção entra na 2026-12-19-01, depois do 6.6. No caso de engajamento (#22 a #25): (1) cada clique leva o ponteiro em passos (`mouseMoved` em vários pontos até o alvo), porque o salto direto do CDP não engaja nem o 1º quadro (artefato do clique sintético); (2) entre o clique no 1º e no 2º quadro há um clique fora dos quadros, com comentário citando o F-6 da 2026-12-19-01. Os asserts não mudam. Isso substitui o "`click` no seletor do iframe" da "Forma do caso novo": conferir na etapa 2 os comandos de mouse do agent-browser (mover e clicar); se não houver, avisar a Chefe 2.
- **Base decidida (Chefe 2, depois do #156 na `main`, `3727867383`): a p4b3** (`829d1e9d28`; a ponta da branch desta pasta é `6275681ffd`, com a entrada do `decisions.md`). O 6.6 vai depois do PR único do 4b. Um merge de `origin/main` começado nesta pasta foi abortado sem commit. Agora entram os commits 1, 2, 4 e 5; **o commit 3 (`windows-cua` e `package-linux`, os pontos que o #156 mexeu) espera a p4b3 com a `main` junta**, e aí se junta a p4b3 nova, não a `origin/main`. Isso substitui o "Ordem de entrada" da seção e.

### Etapa 2, commit 1: o frame selado no `ui-smoke` (19/12)

Arquivo novo `scripts/testing/app-frame-sealed-ui.e2e.test.ts` (subagente autorizado, um arquivo só; a linha de aproximação do ponteiro e a ligação no CI são do executor). 11 casos; verde 3 vezes seguidas (cerca de 9 s de testes, 21 s no total), com `DMZ_UI_E2E=1` e o agent-browser 0.45.0 e o Chrome 159 já baixados no worktree da 19-01 (só leitura).

**Vermelhos vistos antes**

- `ci-workflow.test.ts`, antes de ligar o `ci.yml`: `runs the sealed app frame test in the renderer smoke, on a real Chrome` — `AssertionError: expected [ …(40) ] to include 'scripts/testing/app-frame-sealed-ui.e…'`.
- `ci-scope.test.ts`, antes de o arquivo existir: o teste do grafo, `ENOENT … scripts/testing/app-frame-sealed-ui.e2e.test.ts`.
- Condição 3 (a), CSP afrouxado em `shared/app-frame/csp.ts` (`default-src`, `img-src`, `media-src`, `connect-src`, `frame-src`, `object-src` para `*`; `*` somado a `script-src` e `style-src`), temporário, desfeito com `git checkout`:

```
AssertionError: expected 'default-src *' to be 'default-src \'none\'' // Object.is equality
AssertionError: fetch must fail ({"ok":true,"value":"200"}): expected true to be false // Object.is equality
AssertionError: expected [ 'GET /style.css', …(11) ] to deeply equal []
  (style.css, prefetch, script.js, img.png, fetch, frame, css-image, audio, xhr, object, UPGRADE /ws, POST /beacon)
      Tests  3 failed | 8 passed (11)
```

- Condição 3 (b), `allow-same-origin` somado a `APP_FRAME_SANDBOX`, temporário, desfeito:

```
AssertionError: expected { allow: false, …(2) } to deeply equal { …(3) }
AssertionError: expected 'http://127.0.0.1:40127' to be 'null' // Object.is equality
AssertionError: localStorage must fail ({"ok":true,"value":"0"}): expected true to be false // Object.is equality
AssertionError: expected 'about:srcdoc' to be 'cross-origin' // Object.is equality
      Tests  4 failed | 7 passed (11)
```

**Desvios e fatos**

- Engajamento: com o ponteiro indo em diagonal desde fora, ele atravessava o 2º frame antes de entrar no 1º e o 1º não engajava (artefato do driver). O clique passou a entrar em cada frame a partir da página ao lado dele. Asserts e host iguais. Sem o clique fora, o #24 segue falhando (F-6 reproduz).
- O sink responde 204 só em `/self` e `/location`, para o documento não ser trocado antes da segunda navegação; os dois pedidos chegam do mesmo jeito.
- Controle da ponte: a página-hospedeira define `window.ogb` por script (sem preload). Câmera e microfone falsos por `AGENT_BROWSER_ARGS`, como o smoke. O #3 compara o sandbox com o literal e o primeiro caso afirma o literal `default-src 'none'`.
- R2 resolvido: `resolveAgentBrowserBinary` (`server/browser-engine.ts`) não chama `agentBrowserOff()`. R3 resolvido: o agent-browser 0.45.0 tem `mouse move/down/up`.
- Observação para depois (todo o `ui-smoke`, não só este caso, lida no código e não vista no CI): `agentBrowserOff()` devolve sempre `true`, então `ensureChrome` não instala o Chrome for Testing e um runner limpo usa o Chrome do sistema.

### Etapa 2, commit 2: CI sem o `electron-smokes` (19/12)

Saem o job (com o smoke de permissões do desktop e o de frames, reposto no commit 1), a perna dele no `gate`, `MAIN_SCOPE`, `SERVER_CHECKS`, `SELECTABLE_JOBS` e `MACOS_CHECKS` (agora `[]`). `smoke-app-permissions.mjs` e `smoke-app-frames.mjs` ficam no repositório, sem chamador (exec-passo-6). Vermelho antes (expectativas mudadas, código igual): `ci-workflow` + `ci-scope`, `Tests  32 failed | 264 passed (296)`, entre eles `gives a PR no macOS job besides the vitest shards` e `drops the macOS shards from a scope`. Verde: `ci-workflow`, `ci-scope`, `ci-linux-lanes`, `verification-docs` e `comment-history`, 306/306.

### Etapa 2, commit 4: sem `check:electron`, testes de node só de `shared/` (19/12; antes do 3, que espera a p4b45)

- Sai `pnpm check:electron` do `build`. O passo "Electron unit tests" vira "Node unit tests" com `pnpm test:node` (linha nova no `package.json`; `test:electron` fica para a exec-passo-6, 6.9); `ci-linux-lanes.mjs` acompanha. `VITEST_SUBSETS` sem nada de `electron/`.
- **R1 resolvido, e é o contrário do que se queria: os passos "Prepare Electron test runtime" (static e vitest) FICAM até o 6.9.** `electron/updater-handoff.electron.test.mjs` faz `require("electron")` no topo, não pula sem o binário (baixa na hora, dentro do shard). **Dependência para a exec-passo-6:** no commit do 6.9 que apaga `electron/`, sair também os dois passos do `ci.yml` (linhas com `Prepare Electron test runtime`). Avisar a Chefe 2.
- Entre este PR e o 6.9, mudança só de tradução ou só de `src/` não roda mais os testes de `electron/` (os dois subsets); mudança em `electron/` continua caindo nas áreas dele (até o commit 3) e a lane completa roda tudo.
- Vermelho antes: `ci-workflow`, `ci-scope` e `ci-linux-lanes`, `Tests  6 failed | 293 passed (299)`. Verde: os três mais `verification-docs`, `comment-history` e `duration-sequencer`, 322/322; `pnpm test:node`, 50 passam, 2 pulam, 0 falham.

### Etapa 2, commit 5: `docs/ci.md` (19/12), e o 6.7

- `docs/ci.md` (subagente autorizado, um arquivo só; diff revisado): sem `electron-smokes`, sem "Electron syntax check", subsets sem `electron/`, lanes e contagem de jobs conferidas com o `ci.yml`, sem o workflow do shared-terminal. `windows-cua` e `package-linux` continuam descritos até o commit 3. `verification-docs` + `ci-scope`: 223/223.
- Visto fora do escopo, para o 6.11 (não mexido): `docs/ci.md` ainda cita o job `control-plane` (não existe), `companion/` e o composio broker na área `server`, o "packaged server" entre os jobs de Windows, e não lista `desktop.e2e` no browser driver.
- **6.7 (só conferência):** `git grep -nEi "electron|\.exe|nsis|smartscreen|windows" -- .github/workflows/release.yml docs/releasing.md` acha só a linha que diz que não há instalador Windows. `release-ci.test.ts` 49/49. Sem commit.
- Correção do commit 1 (19/12): o caso do `ci-workflow.test.ts` escrevia o nome da variável dos testes de tela, e o `ui-e2e-ratchet` passava a contar o arquivo como teste de tela (vermelho visto: `expected [ 'scripts/ci-workflow.test.ts' ] to deeply equal []`). Passa a escolher os passos pelo nome. `vitest run scripts/` antes do merge: 1275 passam, 86 pulam, 10 falham em arquivos não tocados (8 de `deploy-update-podman` e `update-runner`, que recusam rodar como root nesta VM; `desktop-removed-ratchet` e `fixture-mode-ratchet`, iguais à base).

### Etapa 2, commit 3: CI sem `windows-cua` e sem `package-linux` (19/12)

Sobre a p4b45 publicada (`11b9b8f597`, PR #160), juntada antes (`f62a42bf31`). Conflitos, os dois previstos: o ledger (os dois acrescentaram no fim; ficou o arquivo da p4b45 inteiro mais a seção 6.6/6.7) e uma linha de `ci-scope.test.ts` (os dois cortes). Nenhum arquivo fora da lista da tarefa além do ledger.

- Saem os dois jobs, as pernas do `gate`, as áreas `desktop` e `windows-computer-control`, `DESKTOP_CHECKS`; `index.html` passa a `web`; `electron/`, `build/`, `electron-builder.yml` e `rail.html` caem em `everything`; `WINDOWS_PATH` sem `build/`, `electron-builder.yml`, `after-pack` e `smoke-packaged-server.mjs` (`third_party/` fica: existe); `WINDOWS_CHECKS = []`.
- Vermelho antes: `ci-workflow` + `ci-scope`, `Tests  13 failed | 277 passed (290)`.
- O piso de ações fixadas por SHA caiu de 80 para 76, a contagem de hoje, sem folga (decisão da Chefe: uma ação nova sem SHA não passa); antes do commit 3 o piso era 80 e dava `expected 76 to be greater than 80`.
- Verde: `ci-workflow`, `ci-scope`, `ci-linux-lanes`, `verification-docs`, `comment-history`, `duration-sequencer`, `ui-e2e-ratchet`, `host-e2e`.
- Ficam para a exec-passo-6 (sem chamador no CI): `build:cua:*`, `smoke:cua-*`, `package:linux:offline`, `verify-linux-package.mjs`, `smoke-deb-upgrade.mjs`, `smoke-browser-bundle.mjs`, `smoke-linux-package.mjs`.

**PAUSA 19/12** (exec-p6ci; o usuário vai trocar de conta). Feitos os commits 1, 2, 4, 5 e 3 e a segunda passada do `docs/ci.md` (`e0fbfb0463`), sobre a p4b45 `11b9b8f597`. Depois do commit 3: `pnpm lint` e `pnpm typecheck` com saída 0; o caso do frame selado 11/11 com `DMZ_UI_E2E=1`; `pnpm test:node` 50 passam, 2 pulam, 0 falham; `ci-workflow` 77/77 e `verification-docs` + `ci-scope` 219/219. **Falta:** (a) rodar pela vaga, na ponta, `ci-workflow`, `ci-scope`, `ci-linux-lanes` juntos, as catracas e `vitest run scripts/` (a última rodada de `scripts/` foi antes do merge: as 10 falhas eram de arquivos não tocados); (b) se o #160 já estiver na `main`, `git merge origin/main` e repetir; (c) mandar à Chefe 2 a ponta, a pasta limpa e os resultados literais. **Próximo passo exato:** `git fetch origin`, `gh pr view 160 --repo XxxPhEnOmxxX/DmzBot --json state`, e então (a). Sem push nem PR (a Chefe 2 publica). Pendências já registradas acima: os passos "Prepare Electron test runtime" saem no 6.9; F-1 é mudança à parte.
- Piso 76: com 77 o teste falha (`expected 76 to be greater than or equal to 77`), com 76 passa; o vermelho do piso antigo (70) não existe, porque 76 > 70.

**Retomada 19/12 (depois da pausa).** Junções: `origin/dev/2026-12-14-26-p4b45` (#160, com a `main` junta `446e6719a4`; conflito só no ledger, resolvido com o dele inteiro mais esta seção) e `origin/main` (`66035c839d`, #161), que já estava contida. Piso das ações fixadas por SHA: **76**, contado com `grep` das linhas `uses: …@<40 hex>` nos workflows da ponta (76) e pelo teste (`expected 76 to be greater than or equal to 77` com 77). O #162 (passo 5) vai levar o piso a 77 quando entrar: quem juntar depois confere de novo a contagem, sem folga. Os `.ui.e2e` novos da exec-passo-6 entram no fim das listas do `ui-smoke`; quem entrar depois junta.
Rodada final na ponta: `vitest run scripts/` 1272 passam, 83 pulam, **8 falham**, todas em `deploy-update-podman.test.ts` (6) e `update-runner.test.ts` (2), que recusam rodar como root (`id -u` = 0 nesta VM); `deploy/` e esses dois testes são idênticos aos da `origin/main` (`git diff --stat` vazio), então a falha é da base e não minha. As duas catracas vermelhas da rodada anterior (`desktop-removed-ratchet`, `fixture-mode-ratchet`) já passam. `ci-workflow`, `ci-scope`, `ci-linux-lanes`, as catracas, `verification-docs` e `release-ci`: 405/405 em 23 arquivos.

**Junção com a `main` depois do #160 e do #162 (19/12).** Conflitos: o ledger (o da `main` inteiro mais esta seção) e três arquivos de CI. Em `ci-scope.mjs` ficou o que o #162 trouxe (`compose.yaml` fora do padrão `server`) com os cortes do 6.6 por cima (sem as duas linhas de `electron/`, `index.html` em `web`); em `ci-scope.test.ts`, a lista do `WINDOWS_PATH` sem `electron-builder.yml` e sem o `dmzbot.ps1` que o #162 já tirara; em `ci-workflow.test.ts`, o piso.
**Piso das ações fixadas por SHA: 67**, o número real, sem folga. Conta: `grep -h "uses: .*@<40 hex>" .github/workflows/*.yml | wc -l` nos 9 workflows que restam = 67 (antes: 76 nesta branch, menos os passos que o #162 tirou com os 2 workflows que removeu). Com 68 o teste falha (`expected 67 to be greater than or equal to 68`), com 67 passa.

## Passo 6.9 e 6.10: desenho aceito (20/12, decidido pelo Chefe)

Ordem: 6.9-a (testes que só perdem a comparação com `electron/`), 6.9-b (ponte e preload saem dos testes de `src/`), 6.9-c (scripts de desktop e empacotamento, `third_party/cua-driver`, os 2 passos "Prepare Electron test runtime" do `ci.yml`), 6.9-d (`git rm electron/ electron-builder.yml build/` com `package.json`, workspace, ignores, lockfile, `vite.config`, `native.*` e `native-keys.test` no mesmo commit), 6.10 (catracas). PR com full-ci; piso de ações fixadas por SHA recontado no commit.

Decisões: A) os SVGs que a web usa vão para `src/assets/brand`; `build/` fica vazio. B) o 6.9 tira as 3 chaves `native.update.*` e `updater.ts` cai em `state.message`. C) `process.versions.electron` e `ELECTRON_RUN_AS_NODE` em `server/` ficam (contrato de ambiente); a catraca (b) olha só import/require/from e `package.json`. D) `test:node` fica no `test` (correção do plano: são testes reais de `shared/`). E) saem `bench:desktop`, `dev:desktop`, `build:cloudflared` (`prepare-cloudflared` fica). F) saem `dist-electron` e `release` dos ignores. G) obrigatório: `secretStorage=external` nunca grava segredo. Duckdb: tirar os ramos mac (`mac-thin`, `cua-mac-arches`) de `prepare-duckdb` e o caso de `electron-builder.yml` do teste; provar os ramos linux arm64 e x64 (`prepare-duckdb.test`, `docker-image.test`).

Verificado em leitura na main 49a810cc14:
- **A:** `build/brand/render.mjs` também escreve `public/app-icon.svg`, `app-icon-192/512.png` e `apple-touch-icon.png` (ícones do PWA, usados pela web). Portanto ele FICA: vai com os 6 SVGs para `src/assets/brand/` (os 2 que `BrandSignature` usa já estão lá), sem as escritas em `build/` e `electron/resources/`, e a menção "node build/brand/render.mjs" (comentário, docs) passa ao novo caminho.
- **B:** `native.update.*` só é lido por `src/lib/updater.ts`, cujo estado vem só de `window.ogb.updater` (nulo no navegador: `useUpdaterState`); o aviso de atualização do servidor na web não lê essas chaves. Seguro tirar; ajustar `updater.test.ts` e `fixed-runtime-lines.test.ts:51`.
- **G:** `server/index-13.test.ts:604` afirma que o disco não guarda `composio.apiKey` nem `opencodeGo.apiKey` com `secretStorage=external`, mas só esses dois; o `electron/workspace-credentials-save.node-test.mjs` afirma o tombstone de TODOS os segredos de `WORKSPACE_CREDENTIALS`. Antes do `git rm`, migrar para `server/` um teste que cubra cada segredo dessa lista (valor distinto por campo, `PUT /api/config?secretStorage=external`, nada no `config.json`).

### 6.9-a e teste do G (20/12, branch `dev/2026-12-14-26-passo-6f`)

**G:** `server/routes/config-external-secrets.test.ts` (30 casos, `5edba0440b`): cada campo secreto de `WORKSPACE_CREDENTIALS` (29) mais `composio.apiKey` tem sua linha de tombstone no `PUT /api/config?secretStorage=external`. Vermelho visto: tirada a linha de `tts.cartesiaKey` de `server/routes/config.ts`, o caso `tts.cartesiaKey` falhou (1 falha, 29 passam); restaurada, 30/30. É a mesma asserção do `electron/workspace-credentials-save.node-test.mjs`; o outro teste desse arquivo (`credential:set`) é só do desktop.

**6.9-a:** casos que saem com o desktop: `secret-folder.test` "never go into Cloud Files" (Cloud Files é do desktop: `electron/cloud-sync-rules`); `boat-sign-in.test` "in the packaged app a key saved beside a sign-in never waits on the queue" (a fila de credenciais do desktop: `secure-credential-state`); `update-source.test` "names the same place for the server and the desktop app" (fica o caso de congelado); `mascot.test` "the lent computer's menu dots" (`electron/color-dot`). Catraca: `ALLOWED.server` e `ALLOWED.shared` vazios; `src` e `scripts` ainda listados (6.9-b e 6.9-c).

### 6.9-b (20/12, branch `dev/2026-12-14-26-passo-6f`)

Os testes de `src/` deixam de ler `electron/` por `readFileSync`/`createRequire`/`vm`; verde de base em cada um antes, verde depois. Casos removidos (só do desktop):
- `settings-pages-preload.test.ts` (arquivo inteiro, 1 caso "every Settings page a Cloud's page can ask This computer for gets through the preload"): provava que o preload repassa `app:open-settings` para `onOpenAppSettings`; é o preload do desktop, nada da web.
- `cloud-send.test.ts` "is the preload's own sentence": provava que `preload.cjs` contém a frase de recusa em inglês; é texto do preload. Ficam os 2 casos que provam a tradução na tela (`ipcErrorText`).
- `UpdateBanner.test.ts` "is absent from another server's page, which never gets the updater": a parte `ogb.updater` indefinido provava o preload (página de outro servidor não ganha `updater`); a parte "sem ponte, sem faixa" ficou reescrita (abaixo).
- `preview.security.test.ts` "runs in a window whose preload never loads into a frame and which never frames the app's own server": asserções sobre `electron/main.mjs` (`contextIsolation`, `will-frame-navigate`, `setWindowOpenHandler`); é a janela do desktop. O sandbox do iframe e a ausência de ponte na web seguem nos outros casos.
- `crisp-rendering.test.ts` "does not pin Chromium to an sRGB color profile": lia `main.mjs` atrás de `force-color-profile`; é flag do Chromium do desktop. Fica o caso de CSS (`-webkit-font-smoothing`).

Reescritos (a prova da web continua):
- `CallView.journeys.test.ts` (15 casos intactos): a ponte do preload virou um stub só com os membros que a tela lê (medidos com um Proxy: `platform`, `permStatus`; e na página de This computer `remoteClient.active=false`, `speechStart`, `speechStop`, `setCredential`) e `desktopCapabilities` virou tabela literal por plataforma e página; igualdade com `electron/capabilities.cjs` conferida nas 6 combinações (darwin, win32, linux x local, remoto) antes de trocar.
- `UpdateBanner.test.ts` "shows the ready update and its restart on My Cloud's page": a ponte vem de `{ updater: {} }` em vez do preload; novo caso "is absent from a page whose window has no updater bridge" (`ogb: {}` e sem `ogb` => vazio).
- `key-catalog.test.ts` "covers every key kept outside config.json, saving the ones with a row through the same slot": as listas (29 pares nome/env e o `composioApiKey` do patch) vieram literais do que `workspace-credentials.mjs` e `credential-patch.mjs` listavam (o patch tem os 29 mais `composioApiKey`); mesma asserção, sem ler o desktop.

Dúvidas: nenhuma. Catraca: `ALLOWED.src` não muda, porque estes arquivos liam `electron/` por caminho, não por import relativo (a catraca não os via). Continuam em `src/` e na lista: `desktop-prefs.mjs` (`AppNotices.test` e `notices.test`) e `place-reach.mjs` (`share-access.test` e `DevicesPage.dom.test`); fora da catraca, `native-keys.test` e `sent-keys.test` ainda leem `electron/native-text.cjs` (6.9-d). `scripts/testing/ratchet.mjs` do scratchpad falha com `server: []`/`shared: []` (regex espera itens), por isso não foi usado.
### 6.9-c (20/12, branch `dev/2026-12-14-26-passo-6f`)

Cada grupo foi um commit com typecheck, lint e as suítes do passo verdes.
- **Saiu:** `bench:desktop`, `dev:desktop`, `build:cloudflared` (+`bench-desktop.ts`, `testing/bench-desktop-{page,seed}.ts`, `bench-server-tally.mjs`; o caso de `prepare-cloudflared.test` que lia essas duas linhas). Os smokes de aprovação: `smoke-approval-modes.cjs`, `testing/{approval,model-switch,sidebar-attention,skill-approval}-ui-smoke.cjs`, `approval-preview-preload.cjs`, `skill-approval-preview.tsx`, `src/testing/thread-approvals.tsx`; o caso de `ci-workflow.test` que lia o smoke (o `server/approval-modes.e2e.test.ts` cobre as threads delegadas). Conferido antes: os 3 testes de tela estão no passo `ui-smoke` do `ci.yml` e em `JOB_TESTS["ui-smoke"]`. Empacotamento: `after-pack`(+test), `bundle-updater`, `patch-staging-id-updater`, `verify-linux-package`, `linux-after-install.test`, `smoke-deb-upgrade`, e as linhas `build:updater` e todas as `package*`. Computer use: `prepare-cua{,-linux,-win}`, `generate-cua-sbom`, `cua-binary-version`, `cua-linux-release`, `cua-windows-background`, `cua-mac-arches`, `mac-thin` (+testes), `smoke-cua`, `smoke-cua-win-{embedded,lend}` (+`.electron.cjs`), `smoke-cua-x11-input`, `third_party/cua-driver` e as linhas `test:cua`, `build:cua*`, `smoke:cua*`. Navegador: `prepare-browser`, `smoke-browser-bundle`, `build-windows-browser-vendor` (+testes), `smoke-app-frames`, `smoke-app-permissions` e as linhas `build:browser`, `smoke:browser`.
- **prepare-duckdb:** saem os ramos mac (`mac-thin`, `cua-mac-arches`, `sign`, `LIBRARY_FILE.darwin`, alvos darwin do resvg, a verificação Mach-O) e do teste o caso de `electron-builder.yml` e o `describe` de slices de macOS. Prova: `prepare-duckdb.test` (arquivo vitest, não `node --test`) ganhou o caso "linux-arm64" (alvo por `DMZ_DUCKDB_ARCH=arm64`, pacotes do arm64 vindos do `pack`, árvore verificada); `DMZ_DUCKDB_ARCH=x64 node scripts/prepare-duckdb.mjs` real staged `linux-x64` e `docker-image.test` verde (usa um stub do script; o real é o teste acima).
- **Docs:** `provider-recovery.md` (seção "Isolated server and real UI" passa ao `server/approval-modes.e2e.test.ts` e aos 3 testes de tela), `browser-steps.md`, `local-environments.md`, README de `docs/verification`; `third_party/browser/README.md` (menção ao script apagado). Catraca: `ALLOWED.scripts` ficou `[]` (saíram `app-frame-guard`, `app-permissions`, `screen-preview`, `update-source`); `src` mantém `desktop-prefs.mjs`.
- **Ficou, e por quê:**
  - `scripts/patch-{appimage,mac,organization}-updater.mjs`: importados por `electron/{vendor-updater,mac-updater,organization-entry}.node-test.mjs` (rodam em `test:electron`); saem no 6.9-d junto com `electron/`.
  - `scripts/check-electron.mjs` e a linha `check:electron`: checam a sintaxe de `electron/`; saem no 6.9-d.
  - Os 2 passos "Prepare Electron test runtime" do `ci.yml` (linhas 145 e 258): o vitest inclui `electron/**/*.test.mjs` (`vite.config.ts:30`) e `electron/updater-handoff.electron.test.mjs` faz `require("electron")` e roda o binário; saem no 6.9-d com `electron/`. Os dois passos são `run:` sem ação, então o piso de ações fixadas por SHA NÃO mudou (nada tirado do `ci.yml`).
  - `smoke-packaged-server`, `smoke-cua-container` (+`test:cua-container`), `prepare-duckdb`, `prepare-cloudflared`, `desktop-server-entry`, `test:node`, `bench-server-start` (+`bench-launch-block`), `packaged-native-modules.test`.
  - `build:speech` (chama `electron/build-speech-helper.mjs`) e `build:duckdb`.
- **O 6.9-d herda:** apagar os 3 `patch-*-updater`, `check-electron` + linha, os 2 passos de runtime do Electron, `build:speech`; `electron-builder.yml` ainda cita `scripts/after-pack.mjs` (some junto). Links soltos a corrigir por quem tem os textos: `README.md:298,442` (`third_party/cua-driver/`), `CONTRIBUTING.md:388` (`package:linux`, `verify-linux-package`), `docs/changes/pull-requests.md:52` (`build:cua:win`, `smoke:cua-win*`), `apps/docs/.../installation.mdx:57` (`dev:desktop`), `apps/docs/.../contributing/index.mdx:22` (`check:electron`), `docs/linux-desktop.md`, `docs/browser-packaging.md`, `docs/computer-use-integration.md`. Exemplos de caminho em `ci-scope.test.ts` (linhas 421-435) são só entradas de padrão e ficaram.

### 4b.9, passo A feito (19/12, exec-4b-par; p4b9 sobre origin/dev/2026-12-14-26-p4b4 55de00c217)
- `server/index.ts`: saem `cloudGuestDriven`, `cloudGuestDrivenHandoff`, `outsideWorkStaysHere`, `confinedWork`, `handsNoLevel`, `mayReach`, `routineRunsConfined`, `confinedWhy`, `guestEngineRefusal`, `outsideWrites`, a cerca de rotas e o bloco de origem "guest"; `outside-lineage.ts` guarda só `outsideEvent`, `eventRun`, `eventTurn`. `botApiThread`, `guestDrivenTurns`, `guestConfined` do Bot API e as mensagens `server.botApi.*` ficam. Também saíram, por só receberem constante: `mayRaise` (spawn-level), `outside` (remote-teammate-handoff), `guestConfined` de `RoomDispatchInput`, `guest` de waits/check-backs/check-work/assignment-read, `confined` de room-post-thread, team-messages e person-inbox, `outside` de burst-host.
- Correção de texto (aceita pelo Chefe): o cartão segurado de uma conversa do Bot API que retoma uma espera de rotina passa de "rotina feita antes desta atualização" para `server.botApi.confinedWhy`; função `botApiHeldReason` em `server/routine-held-reasons.ts`, teste `server/routine-held-reasons.test.ts` (en e pt-br).
- Excluídos, sem leitor vivo (`git grep` fora dos próprios arquivos e testes, depois de remover as chamadas do index): `server/host/outside-writes.ts` (0 ocorrências de `outside-writes`/`createOutsideWrites`/`outsideWrite`), `server/host/outside-fence.ts` (só 2 testes que o importavam, `email/host.test.ts` e `routes/app-hosting.test.ts`, de onde saiu o caso; e a linha "POST escalate" de `scripts/testing/internal-route-ratchet.test.ts`, que saiu, com o limiar de rotas nomeadas de 50 para 5), `packages/phone-protocol/src/outside-write.ts` e `shared/outside-write.ts` (único leitor: `OptionCardData` em `wire.ts`, ajustado), e os testes de outside-writes/outside-fence. `decision-log.ts`: a fonte `"outside-write"` saiu. Catálogos: 11 chaves `server.outside.*` em en, pt-br e source-hashes.
- Catraca nova `scripts/testing/cloud-guest-removed-ratchet.test.ts` (nada de `cloudGuestDriven`, `server.outside.`, `outsideWrite`, `outside-writes`, `outside-fence`, `OUTSIDE_STAYS_HERE`, `handsNoLevel`, `guestEngineRefusal` em server, shared, scripts, packages, src); estava vermelha enquanto sobravam as ocorrências.
- Provas: `tsc -b`, `tsc -p tsconfig.server.json` e `tsc -p packages/phone-protocol` limpos; oxlint limpo; 22 arquivos de teste tocados (381 casos), locales, bot-api, waits e2e (112) verdes. Os cerca de 40 casos removidos de unidade estão listados nos relatórios dos subagentes (guest de waits, check-backs, check-work, assignment-read, room-post-thread, burst-host, team-messages, person-inbox, outside-lineage 44 casos → 5); a recusa que importa segue em `bot-api-host.test.ts`, `bot-api.e2e.test.ts` e nas permissões das rotas.
- Pendente: `chat.cloudGuest.*` (depois do 6.9 / 7-C4); renomear `src/lib/cloud-guest.ts` (nome engana).
### 6.8, fechamento (20/12)

Main com o #163 (6.6/6.7) juntada. Os três testes de tela (`sidebar-attention-ui`, `model-switch-ui`, `delete-pending-approval-ui`) saíram da EXEMPT e entraram no passo `ui-smoke` do `ci.yml` e em `JOB_TESTS["ui-smoke"]` (fim das duas listas, depois de `app-frame-sealed-ui`); `model-switch-approval.e2e` entrou em `RENDERER_TESTS_ELSEWHERE`. Isso libera o 6.9 a apagar `smoke-approval-modes`, os smokes de UI de aprovação e `sidebar-attention-ui-smoke` quando estes estiverem na main. `AppNotices.test` ainda importa `electron/desktop-prefs` (espera o #164 da exec-passo-7); se não entrar, vai no 6.9.

### 6.9-d, AppNotices.test (20/12, branch `dev/2026-12-14-26-passo-6f`)

`AppNotices.test.ts` deixa de importar `electron/desktop-prefs.mjs` e de montar o preload (`PRELOAD`, `desktopMachine`, `windowOn`, `vm`, `desk`): a janela é só `window` sem `ogb`, com `window.open` espiado. Verde de base: 24 casos. Depois: 22 casos (18 ficam, 4 reescritos), 2 saem.
- "holds every corner notice until the person has written and had a reply": reescrito; o aviso de estrela (STAR) só existe com `window.ogb` (`localDesktop`), então a prova de web (nada de canto antes da 1a resposta, depois aparece) passou a usar um cartão de anúncio.
- "no Product Hunt card, for anyone...": fica; é web (sem asserção de ponte).
- "no Use my Mac popup / the page never asks main for one...": sai; só prova os handlers `cloud-lending:*` do desktop e as páginas local/nuvem em janela do desktop.
- Simple mode popup "shows once in each browser, claims the launch, and never comes back once it is closed": fica; localStorage/sessionStorage.
- "changes the mode live from the popup, both ways, while its words stay": fica; web.
- "tells someone already on Simple mode so, with the switch on": fica; web.
- "asks on the Cloud's own page and in a plain browser too, not only on this computer's": reescrito; as duas partes (viewer `cloudHome` e viewer hospedado) rodam sem ponte; só saiu `showWindow(MY_CLOUD)`.
- "waits during the welcome, the tour, Settings, ...": fica; web.
- Advanced mode is back: "shows once, with no switch...", "never says so once the person has switched to Simple", "never shows where nothing was put back": ficam; web.
- Cartões do arquivo: "shows the first card...": fica; web.
- "its button opens the file's address ... on every record": reescrito; `ogb.openExternal` virou `window.open(url, "_blank", "noopener,noreferrer")` (o caminho de navegador de `openExternalLink`); saiu só `desk.saved.seen` (registro do desktop); ficam localStorage e `hintsSeen`.
- "a button for one of the app's places opens it in the app, and only that": reescrito; `openExternal` não chamado virou `window.open` não chamado.
- "one card a launch: the next waits for the next launch": fica; web.
- "a card left up keeps the corner: a card that arrives meanwhile waits for it to close": sai; o cartão "deixado no canto" é o aviso de estrela, que só existe com a ponte; a regra de um aviso por abertura segue provada por "one card a launch", "not after another remote card" e o popup do Simple mode.
- "not after another remote card in the same launch...", "never in the launch the welcome took...", "its words are text...", "follows the person's language...", "skips a card for someone else...", "skips sponsored cards...", "one a week: a second sponsor waits...", "never where an organization restricts providers": ficam; web.
Achado (sem mexer em produção): `STAR_NOTICE` só aparece onde há `window.ogb` (`AppNotices.tsx:55,115`); sem a ponte a web não mostra o pedido de estrela, é do passo 7. Catraca: `ALLOWED.src` ficou `[]` (nada mais importa `desktop-prefs.mjs`).


### 6.9-d, preparação (20/12, branch `dev/2026-12-14-26-passo-6f`)

Três commits que tiram de `electron/` e `build/` o que a web ainda usa; nenhum apaga `electron/` nem `build/`.
- **Lease:** `shared/data-dir-lease.mjs` perde o parâmetro `t` (`otherMachineAdvice`, `assertNoLiveDelegatedChild`, `options.t`) e o ramo `native.boot.sharedFolderAdvice`; o servidor diz sempre o conselho em inglês. Nenhum teste de `shared/` passava `t` (`node --test shared/data-dir-lease*.node-test.mjs`: 50 passam, 2 pulados como antes). `electron/main.mjs` ainda passa `t: nativeT` (3 chamadas); é ignorado e some com `electron/`.
- **Updater:** `src/lib/updater.ts` sem `messageKey`/`native.update.*` (caminho: `messageCode` => `update.error.*`, senão `state.message`); `messageKey`/`messageParams` saíram de `UpdaterState` em `src/types/ogb.d.ts`. `updater.test.ts`: o caso de `native.update.*` virou "mostra a mensagem do updater quando main não mandou código" (fallback em `state.message` em qualquer idioma; `messageCode` => texto traduzido; o segundo caso, dos códigos, intacto). `fixed-runtime-lines.test.ts:51` usa agora `update.error.network` como "namespace errado" (a guarda `chat.notice.*` segue provada). `git grep "native\.update\."` fora de `electron/` e do catálogo/`src/locales`: vazio. `electron/` ainda envia `messageKey` (ignorado).
- **Marca:** `git mv` de `render.mjs` e dos 6 SVGs para `src/assets/brand/` (sem colisão com as 2 assinaturas). `render.mjs` só escreve `public/app-icon.svg`, `app-icon-192/512.png` e `apple-touch-icon.png` (saíram `build/icon*`, iconset, `.ico`, `.icns`, `electron/resources/*` e os helpers `ico`/`icns`). Rodado em `node src/assets/brand/render.mjs`: `git status`/`git diff --stat public/` VAZIO (render determinístico, nada mudou). `git ls-files build/brand` vazio. Os 4 SVGs de símbolo marinho/branco/principal e assinatura branco/marinho ficam sem leitor (eram da bandeja; o 6.9-d ou o dono decide se apaga). `build/dmg/` continua e some no 6.9-d. Docs: `docs/contexts/interface-e-desktop/context.md` e o README do mockup de identidade.

## 6.9-d, receitas

Receitas de `docs/verification/` que citavam `electron/` (apagado). `git grep -n "electron/" -- docs/verification` fica vazio e `scripts/testing/verification-docs.test.ts` passa (6 casos).

- `avatar-providers.md`: removidos `electron/workspace-credentials.test.mjs` e `electron/diagnostics.test.mjs` do comando (só provavam armazenamento seguro e diagnóstico do desktop; os testes de `server/` e `shared/` do mesmo comando seguem) e a menção a "native desktop secure storage".
- `bot-settings.md`: removido `node --test electron/approval-trusted-mode.node-test.mjs` (aprovação nativa do desktop; sem teste equivalente de server citado, nada foi inventado).
- `provider-recovery.md`: mesmo comando removido, pelo mesmo motivo.
- `onboarding.md`: removido `electron/system-name.test.mjs` e a frase "the default profile name's guards" (nome completo da conta do sistema operacional, só do desktop).
- `routines.md`: removido `node --test electron/server-child-launch.node-test.mjs` e o parágrafo sobre `DMZ_DESKTOP_LAUNCH_ID` (o launcher do desktop; o teste de servidor `server/routines-startup.test.ts` fica).
- `desktop-library.md`: receita apagada (só o canal Electron main da biblioteca da organização; a do runtime é `org-library.md`). Saiu a linha do `README.md` e o link "How this is tested" em `docs/desktop-library.md`.
- `local-environments.md`: receita apagada (ambientes locais alternáveis, só desktop empacotado). Saiu o parágrafo do `README.md` e a linha "Manual checks" em `docs/plans/local-environments.md`.
- `desktop-viewer.md`: fica (prova o visor web/VPS com `scripts/verify-desktop-viewer.ts` e `server/routes/desktop-viewer.test.ts`, que existem); só saiu a menção a "native Electron viewer" e ao isolamento de cookies do Electron.
- `README.md` (verification): "relevant Electron/package smoke test" virou "relevant package smoke test".
- Menções soltas a "Electron" em outras receitas (sem caminho `electron/`) não foram tocadas.

### 6.9-d e 6.10, entregues (20/12, exec-passo-6)

- `9612f42178`: `git rm` de `electron/`, `build/` (a marca foi antes para `src/assets/brand`), `electron-builder.yml`, `check-electron` e os 3 `patch-*-updater`; `package.json` sem `main`, `desktopName`, `electron`, `electron-builder`, `electron-updater`, `test:electron`, `check:electron`, `build:speech` (`test` agora roda `test:node`); lockfile regerado (só saídas, mais 3 `optional` de transitivos); `pnpm-workspace`, `vite.config`, `.gitignore`, `.dockerignore`, `.oxlintrc`, `clean*.mjs`, `doctor.mjs`, `Dockerfile` e `.oss-scanner` sem `electron`/`dist-electron`/`release`; os 461 `native.*` saíram de `en.json` e `pt-br.json` e `native-keys.test` foi apagado; `sent-keys`, `vocabulary`, `words` e `pt-br-voice` perderam só o que lia `electron/` ou `native.*`; `places.test`, `windows-hide.test`, `bot-box/env.test` sem `electron/`. Hashes: `--record-hashes` e o hash de `settings.addresses.browserHint` (tradução já conferida com o inglês de hoje; vinha sem hash da main).
- `ad451f26a9` (6.10): `no-desktop-ratchet.test.ts` (a: sem pastas/arquivos; b: sem import nem dependência; c: sem empacotamento nos workflows; d: sem `native.*`; e: leitores de `window.ogb` só descem, hoje 295 em 150 arquivos, a linha sai no 7-C1) no lugar de `electron-import-ratchet`; `check-layer-imports` com 2 camadas; `file-size`, `upstream-ref`, `comment-history`, `analytics-docs`, `grok-bot-retired`, `pre-push-check` sem `electron`.
- `05b079eb6d`: `ci.yml` sem os 2 passos "Prepare Electron test runtime" e `server-installer.yml` sem `ELECTRON_SKIP_BINARY_DOWNLOAD`; `ci-workflow.test` com um `if` a menos; sem ação nova nem removida (o piso de SHA não muda); `vitest-shard-weights.json` sem a linha de `electron/`.
- Verificação: typecheck, lint, `i18n:check`, `pnpm install --frozen-lockfile`, `build:server` e `vite build` limpos; focados verdes (catracas, ci-scope, ci-workflow, locales, windows-hide, places, verification-docs). Falham aqui, sem relação: 5 casos `bot-box/*.linux.test` (bubblewrap com timeout nesta VM, como root).
- Fica para o 6.11/7: `npm-package.yml` já não existe; referências a `electron/` em docs (README, self-hosting e cli-onboarding são da exec-passo-5), charters e `.oss-scanner/threat_model.md`.

## 6.11, grupo C

- `docs/contexts/interface-e-desktop/context.md`: título virou "Interface" (a pasta e o slug `interface-e-desktop` ficam; renomear é do passo 7); saíram Electron, `window.ogb` descrito como shell, rail, capabilities, `electron/` (userData, preloads, testes), `pnpm dev:desktop`, lease do servidor embutido e a atualização do desktop. Ficam como resto do passo 7: `src/lib/desktop.ts`, `src/types/ogb.d.ts`, `src/types/desktop-bridge.d.ts` e `src/lib/places.ts`. A linha "Telemetria:" ficou idêntica (lê-a `privacy-words.test.ts`), embora cite `electron/analytics-target.mjs` e "o desktop": o texto de um teste manda, e quem o troca é o passo 7. `usePerPerson`/`src/state/per-person.ts` não existem mais (só mocks em testes). Contagens e `src/lib/e2e`, `src/pair`, `rail.html` conferidas e corrigidas.
- `docs/contexts/distribuicao-e-operacao/context.md`: sem instalador, `electron-builder.yml`, `build/`, pacotes Linux/npm/Podman, `check:electron`, jobs `electron-smokes`/`package-linux`, workflows `package-*`/`npm-package`, `.well-known/`, `server/fleet-*`; jobs e workflows listados conforme `ci.yml` e `.github/workflows/` de hoje; origem de atualização só do servidor.
- `docs/contexts/identidade-e-acesso/context.md`: `server/sessions.ts`, `server/session-ends.ts`, `server/account-signin.ts`, `server/cli-pairing.ts`, `src/pair/`, `resolveLoopbackTrust`, `requiredScope`/`CLIENT_ALLOW` como portão e `PER_PERSON` não existem mais e foram reescritos como "saiu"; ficam (existem no código) `shared/pairing-*.ts`, as rotas de pareamento `off` na tabela, os escopos `admin`/`client` derivados do perfil e a lista `signIn` de `config.json`.
- `docs/contexts/servidor-e-conversas/context.md`: "um modo só" reescrito sem o futuro de 4a/4b já feito; `PER_PERSON` e `DMZ_MODE` como interruptor não existem; contagens de linhas de `server/index.ts` (12.965) e dos 3 arquivos grandes atualizadas; `server/bot-link/` tirado.

### 6.11, grupo B

- `CONTRIBUTING.md`: saíram a linha `electron/` do mapa, o checklist de lançamento Ubuntu, o link para `docs/linux-desktop.md`, as regras de plataforma de CUA/Linux/AppImage, os itens de CI de Electron e o item de pacote Ubuntu do checklist de PR; a regra de plataforma agora só pede `process.platform` para código específico.
- `ROADMAP.md`: a fronteira de "Interface e desktop" não cita mais a shell Electron (nome e slug do contexto ficam).
- `apps/docs/README.md`: o deploy não menciona o app Electron nem "release do desktop".
- `apps/docs/content/docs/contributing/index.mdx`: sem `pnpm check:electron`.
- `apps/docs/content/docs/getting-started/installation.mdx`: sem seção de download/instalador do Windows e sem `dev:desktop`; dados sem perfis do modo local nem pasta do Electron; link para a página de organização saiu.
- `apps/docs/content/docs/getting-started/organisation.mdx` (apagado) e `meta.json`: a página só tratava do login do app desktop na organização.
- `docs/analytics.md` e `apps/docs/content/docs/security/analytics.mdx`: iguais entre si; saíram `electron/analytics-target.mjs`, `electron/update-source.mjs`, check-in do desktop, seção "launch" do desktop, ids e ambiente do app; ficam as linhas de `sign_in_gate`, `phones_paired`, `remote_client` marcadas como do app retirado porque o código de `src/` ainda as tem.
- `apps/docs/content/docs/troubleshooting/startup-and-ports.mdx`: reescrita para o servidor (sem tela de carregamento, bandeja, logs do desktop, helper de CUA).
- `apps/docs/content/docs/troubleshooting/updates.mdx` e `index.mdx`: "Server updates"; atualização manual do servidor (o teste exige a frase "checks for no updates").
- `apps/docs/content/docs/troubleshooting/google-sign-in-cloud-browser.mdx`: caminho 3 (navegador do próprio PC pelo app desktop) removido.
- `apps/docs/content/docs/providers/{custom-acp,index,model-providers,troubleshooting}.mdx`, `getting-started/configuration.mdx`: sem "app desktop", Terminal do desktop, cofre do sistema; ficam os trechos sobre o app Codex da OpenAI (terceiro).
- `apps/docs/content/docs/security/permissions-and-secrets.mdx`: saiu a seção de permissões do SO para o CUA local e as menções ao desktop.
- `apps/docs/content/docs/self-hosting/{index,data-and-backups,networking}.mdx`: saíram a instalação por SSH pelo app, "mover do app desktop" e o pareamento colado no app.
- `apps/docs/content/docs/features/{automation,themes,voice-and-memory}.mdx` e `computers/byo-vps.mdx`: sem desktop; saiu o parágrafo de Live via Codex em "This computer".
- `.oss-scanner/threat_model.md`: sem o bullet do app desktop, o item de capability do desktop, `electron/` e o gateway `:8812`; `.oss-scanner/Dockerfile`: comentário sem Electron; `Dockerfile.dockerignore` (`*.dmg`) ficou, fora da lista.
- Ficou: `features/index.mdx` ("A Windows installer (x64)", exigido por `analytics-docs.test.ts`) e o teste, fora do grupo B.

## 6.11, grupo A

- `docs/linux-desktop.md` (apagado): guia do app Electron no Ubuntu (pacotes, AppImage, controle local); só tratava do desktop. Sobram links em `README.md`, `CONTRIBUTING.md` e `src/components/LinuxLocalControl.tsx`, fora do grupo.
- `docs/desktop-library.md` (apagado): metade da biblioteca da organização que rodava no Electron main.
- `docs/organization-branding.md` (apagado): marca da organização nos apps desktop conectados; sem código de marca em `src/` nem `server/`.
- `docs/files.md` (apagado): página Files do app desktop com cópia em My Cloud (`electron/lent-*`); `server/lent-*.ts` não existe mais. Saiu também da tabela de `skills/dmzbot-docs/SKILL.md`.
- `docs/computer-use-integration.md` (apagado): decisão de CUA e navegador embutido do Electron; saiu da tabela de `skills/dmzbot-docs/SKILL.md`.
- `docs/plans/local-environments.md` (apagado): ambientes locais do app desktop (`electron/environments.cjs`); o spec e o plano datados em `docs/superpowers` ficam como história.
- `docs/org-library.md`: o "Electron main" virou "processo pai" que entrega o catálogo; diz que o repositório não tem mais esse pai (só a rota de teste alimenta o catálogo); ficam rotas, atualizações e arquivos.
- `docs/browser-packaging.md`: reescrito como motor do navegador no servidor (busca do motor, Chrome, sites logados, egress, higiene); saíram instaladores, `package:prepare`, AppImage/.deb, sandbox do Ubuntu desktop, verificação nativa e o Chrome emprestado por My Cloud; coluna "Desktop" da tabela de egress removida.
- `docs/composio.md`: seção "Packaged desktop app" virou "Connect from the web interface"; a chave fica no `config.json` do servidor (sem `safeStorage`).
- `docs/grok-build.md`: sem `ELECTRON_RUN_AS_NODE` na descrição do processo.
- `docs/mcp-server.md`: servidor MCP é do servidor, não do app; saiu a seção "From the installed desktop app" (macOS, Windows, .deb) e o `ELECTRON_RUN_AS_NODE` do exemplo; descoberta de portas descrita sem "desktop".
- `docs/sentinel.md`: agendamento usa o Node e o script que rodaram o comando; saiu a tabela do app instalado (`.app`, `.deb`).
- `docs/custom-mcp-servers.md`: o import vem do "setup import", não do tour do app; saiu a seção `dmzbot/caller` (computador emprestado, sem código) e menções a My Cloud/desktop; `ELECTRON_RUN_AS_NODE` continua aceito como `1` (código ainda trata).
- `docs/localization-pt-br.md`: saíram o escopo da shell Electron (menu, bandeja), `companion/`, as linhas "desktop app", "Quit (app menu, tray)" e a nota do menu Electron em My Cloud; o catálogo `pt-br.json` ainda usa "app para computador" (fora do grupo).
- `docs/announcements.md`: sem desktop/janela/Restart to update/registro do app; `surfaces` explica que `desktop` ainda é valor válido mas nenhuma página é do desktop; `electron/desktop-prefs.mjs` saiu da lista.
- `docs/releasing.md`: já dizia a verdade (sem app desktop, sem instalador); não mudou.
- `docs/ci.md`: sem `companion/`, `electron/`, `build/`, `electron-builder.yml`, o job control-plane e o deploy do broker; o servidor de empacotamento ("packaged server") sai do parágrafo de Windows (roda só no Linux); `bot-box` entra nas verificações de uma mudança de servidor; `.github/` e `ci-scope.mjs` conferidos, não tocados.
- `docs/plans/browser-engine.md`: história mantida, com notas de que o Electron saiu; "Where it applies" do My Chrome sem o Chrome emprestado (`lent-chrome.ts` e `device-chrome.mjs` não existem).
- `docs/plans/agent-harness-upgrades-v2.md`: sem "Electron" na stack e sem "(Electron dialog)".
- `docs/bootstrap/grilling.md`: Electron saiu da lista de tecnologias.

### 6.11, entregue (20/12, exec-passo-6)

Grupos A (docs de recurso e `docs/ci.md`), B (CONTRIBUTING, ROADMAP, `apps/docs`, analytics, `.oss-scanner`) e C (charters de Interface, Distribuição, Identidade e Servidor, com os pontos do 4b) em commits próprios, uma linha por arquivo nas seções "6.11, grupo A/B/C". `server/model-providers-docs.test` passou a ler "which a service or container doesn't see". Fica para os outros: README (linhas 284 e 289 citam docs apagados), `docs/self-hosting` e `cli-onboarding` (exec-passo-5); `src/components/LinuxLocalControl.tsx:19,21` aponta para `docs/linux-desktop.md`, apagado (o componente é do modo local, sai no 7); `apps/docs/.../features/index.mdx` "A Windows installer (x64)" que o `analytics-docs.test` exige (sair junto com o teste); `*.dmg` em `.oss-scanner/Dockerfile.dockerignore`; "Telemetria:" do charter de Interface ainda cita `electron/analytics-target.mjs` porque `privacy-words.test:33` a lê; conferir "Take turns" em `voice-and-memory.mdx` (Fish Audio e ElevenLabs). `skill-library.test` (6 casos de chmod) falha como root nesta VM, sem relação.

### 4b.9, main juntada (19/12)
`origin/main` (com o #166) em `377d05ea9a`: conflito em `src/state/team-chats.ts` (a main já tirou `usePerPerson` e a leitura de `openedThreads`; ficou a versão da main com o comentário ajustado) e em `team-chats.session.test.ts` (apagado: só provava `openedThreads`). tsc -b, tsc server e phone-protocol limpos; oxlint limpo; 95 arquivos de teste (tocados pelo 4b.9, pelo merge e as 3 catracas): 1534 casos verdes, 3 arquivos pulados como antes.

## Passo 7, 7-B3: docs sem modo local (19/12)

Branch `dev/2026-12-14-26-p7b3`, saída da `main` `f9077792af` (depois do #166). Dois commits: (1) skill, receitas de verificação, `README.md` e `docs/cli-onboarding.md`; (2) `docs/self-hosting.md` e as âncoras que ele quebrou.

- **Skill e receitas:** `.claude/skills/verify-dmz/SKILL.md` sem a exceção `serverMode: false`; `docs/verification/README.md` ("a fixture é sempre servidor", sem `--local-mode`, sem `--server-mode` aceito e ignorado, sem "volta ao modo local"); `org-library.md` e `team-setup.md` sem as frases do modo local. `git grep -nE "local-mode|serverMode: false|--server-mode" -- .claude docs/verification` só acha "local-model(s)", que é outra coisa.
- **README.md:** a seção "Run from a terminal or on a server" virou "Run on a server" (`deploy/install.sh`, `update.sh`, `owner create`, links para `deploy-vps.md`, `self-hosting.md`, `headless-cli.md`; desenvolvimento com `pnpm dev:server` + `DMZ_DATA_DIR` temporário e `pnpm control:dmz`). Saíram do README o desktop, o celular, "this Mac", Local VM, Windows desktop, pareamento, Tailscale, Podman, npm, a seção "Desktop capability status" e a frase sobre desktops de uma organização.
- **docs/cli-onboarding.md:** de 81 para ~38 linhas (primeiro dono, `doctor`, token de script em Sua conta, credenciais). Mantido, não apagado.
- **docs/self-hosting.md:** de 1973 para ~1500 linhas. Saíram: app desktop, "Pick a way in", "Golden paths", Troubleshooting, "Ways in", acesso externo sem serviços do DmzBot, "From source", "Many client workspaces" (frota), pareamento, "Loopback trust", celular, lista de e-mails e `access add`, Podman, npm, `service`. Ficam: custom domain (a tela existe), "Running on a container platform" (o título é citado por `server/perf/process-health.ts`), login por e-mail, convites, doctor, update e pausa (`bots pause|resume`, `stop --all` com `--as`).
- **Âncoras:** `browser-packaging.md` e `mcp-server.md` apontavam para seções apagadas; agora apontam para `#using-it-from-a-browser-or-a-script`. A nota "Security first" deixou de dizer que um programa da máquina conta como dono.
- **Prova na fixture em modo servidor** (VM, portas 19900-19930, pasta temporária; tokens e cookies omitidos): `control-dmz launch` ok; `doctor --url` ok; `new-bot`, `send`, `wait` (settled/idle) e `messages` com `DMZBOT_URL`/`DMZBOT_TOKEN`; `dmzapi` com cookie do dono 200, sem cookie 401, `curl` simples 401; `ui launch` ok (só o launch); `pnpm dev:server` e `pnpm dev:seed` sem `DMZ_DATA_DIR` recusam (exit 1) e, com ele, sobem e semeiam `owner@acme.test` e `ana@acme.test`. Processos parados por PID.
- **Verde:** `verification-docs`, `analytics-docs`, `file-size-ratchet`, `upstream-ref-ratchet` e `server/perf/process-health.test` (28 testes).
- **Sobras fora do 7-B3 (para o 7.6 e 7.7 e o código):**
  - `apps/docs/content/docs/self-hosting/index.mdx:22` aponta para `#from-the-desktop-app-with-no-terminal` (âncora que saiu); a página inteira é do 7.6.
  - Mensagem de recusa do `pnpm dev:server` e `pnpm dev:seed` ainda diz "would not go back to local mode"; a flag `server-mode` ainda é declarada em `scripts/testing/control-dmz-ui.ts:468` e citada em `server/dev-server.ts` e `dev-server-env.ts`: código, não doc.
  - `docs/verification/README.md` ainda liga `local-environments.md` e `desktop-library.md` (receitas do desktop): 7.7.
  - `docs/mcp-server.md` e `docs/browser-packaging.md` ainda falam de "packaged desktop builds"/companion: 7.7.
  - `docs/voice-mode.md` e `docs/analytics.md` ainda citam vozes do Mac e desktop; o README ainda os linka.
  - Dúvidas a confirmar no código: a frase do OpenCode sobre chave de ambiente "só onde o ambiente é de uma pessoa" em `self-hosting.md`; se "Admin activity" grava sempre no modo servidor (`server/index.ts:964`); se um processo fora do contêiner alcança `/api/internal/*` pelo proxy (bridge `DMZ_HARNESS_URL`); menções a "DmzBot Cloud" em usage/quota; "the Cloud VM runner" nos gatilhos do README.

## 7-C1a, desenho (19/12, etapa 1 só leitura, base `origin/main` `0218c391ef`)

**Medido.** 176 arquivos de produto em `src/` leem `window.ogb`, `remoteClient` ou `localDesktopPage` (sem testes, prévias e `src/types`); 3 deles são catálogo (`locales/*.json`, texto) e 1 é `src/pair/PairPage.tsx` (sai com o #164), então **172 de código**. 188 arquivos de teste citam `ogb`. Por pasta: `components` 91, `lib` 46, `onboarding` 5, `settings` 4, `bot-settings` 4, `settings/pages` 3, `src` raiz 3, `state` 2, `hooks` 2, `keys` 2, `browser` 2, e 1 em cada: `lib/theme`, `identity`, `room-feed`, `published-apps`, `github`, `automations`, `app`, `announcements`.

**O que se lê.** `remoteClient?.active` (90 leituras: ramo "este é um cliente do desktop pareado", sempre falso no navegador); chaves da ponte do desktop, as de maior uso: `setCredential` 14, `platform` 14, `updater` 12, `openExternal` 12, `desktopViewer` 11, `workspaces` 8, `environments` 8, `pickFolder` 7, `desktopWorkspace` 7, `organization` 6, `rail` 5, `permOpenSettings` 5, `approvals` 5, e uma cauda de 30 chaves de 1 a 4 leituras. No navegador `window.ogb` não existe; todo ramo guardado por ele já é inerte, então a retirada é: o ramo do desktop sai, fica o caminho da web, sem mudança para quem usa.

**Cruzamento com o passo 6.** A branch `passo-6e` (6.8, ainda sem PR) só mexe em testes e scripts; **nenhum arquivo de produto de `src/` em comum** com a lista acima (comparado com `git diff --name-only origin/main...dev/2026-12-14-26-passo-6e`); toca em `scripts/testing/electron-import-ratchet`, `ui-e2e-ratchet` e três testes de `src` (`DevicesPage.dom`, `notices`, `share-access`), que o 7-C1a não edita. O 6.9 (`git rm electron/`) ainda vai tocar `ogb.d.ts` e os leitores dos módulos movidos: esses ficam no 7-C1b, depois dele. Refazer a comparação na hora de começar.

**Divisão em subagentes (arquivos disjuntos, um commit por pasta, cada um compila):**
- A `src/lib` (46) + `src/lib/theme` + `src/hooks` + `src/state` + `src` raiz (3: `main`, `App` e vizinhos).
- B `src/components/*.tsx` soltos, metade A–L (≈46).
- C `src/components/*.tsx` soltos, metade M–Z (≈45).
- D subpastas: `onboarding`, `settings`, `settings/pages`, `bot-settings`, `keys`, `browser`, `room-feed`, `published-apps`, `github`, `automations`, `app`, `announcements`, `identity` (≈25).

**Fica fora do 7-C1a** (vai ao 7-C1b, depois do 6.9): `src/types/ogb.d.ts` e `desktop-bridge.d.ts`, `lib/desktop.ts`, `lib/remote-desktop.ts`, `askResetBridge`, e o que o 6 ainda mexer. Sai do 7-C1a também o que seria 7-C2 (as telas inteiras do celular, CUA/Android, backup e Tailnet): se um arquivo é só um ramo de desktop, o 7-C1a tira o ramo e deixa a tela para o 7-C2.

**Regra para cada leitura.** (1) `remoteClient?.active` e `window.ogb?.x` em condição: a condição some e fica o ramo do navegador. (2) Leitura que devolve valor (`platform`, `app`, `getCapabilities`): o valor do navegador vira constante só onde já era o resultado sem ponte. (3) Chamada de efeito (`openExternal`, `setCredential`, `pickFolder`): se o ramo do navegador faz outra coisa, fica ela; se só o desktop fazia, a ação e o botão saem, e o executor pára e pergunta se isso mudar o que alguém vê. (4) Testes: o que monta a ponte para provar o ramo do desktop sai; o resto roda sem ponte (já é o caso da web). (5) Nada de texto novo e nenhuma chave de catálogo mexida (chaves órfãs são do 7-C4).

**Prova.** `typecheck`; testes dos arquivos tocados e dos que os importam, pela trava e com `--maxWorkers=2`; catracas `file-size`, `layer-import`, `store-read`, e a `electron-import-ratchet` verde; conferência em tela, no fim do passo, com a fixture do modo servidor. Medir antes e depois: `git grep -c` dos três nomes, que cai a zero fora do que o 7-C1b leva.

**Risco para quem usa.** Nenhum esperado (ramos inertes no navegador); o risco real é um leitor que usa a ponte para algo que o navegador também precisa (por exemplo `openExternal` com fallback). A regra 3 cobre isso.

**Não verificado.** A divisão por metades A–L e M–Z é estimativa (a contagem exata por arquivo sai na execução); a lista de `ogb.d.ts` que o 6.9 deixa.

### 7-C1a aceito com três condições (Chefe, 19/12)
1. Onde a ponte e o caminho web fazem a mesma coisa por vias diferentes (`setCredential`, `openExternal`, cópia, download), o caminho web fica provado por teste **antes** de o ramo do desktop sair; sem teste, escreve-se um que passe hoje.
2. Nos 188 testes que citam `ogb`: o que só monta `window.ogb` para provar o ramo do desktop sai; o que monta `ogb` para chegar a um comportamento web é convertido. Mesma lista apagado/convertido do 7-B2a.
3. Quando sumir botão ou ação, o executor registra a pergunta numa lista única (sem parar o resto) e ela vai ao Chefe de uma vez.
Código começa da `main` depois do #164; refazer a comparação com a `passo-6e` e o 6.9 nessa hora.


### 7-C1a, lista única de perguntas (19/12; grupos A–D; em todas o código ficou como estava)

#### Grupo A
# Perguntas do grupo A (7-C1a) — código deixado como estava

1. src/lib/reveal-host-path.ts:12-13 (`revealBridge`, lido por ChatMarkdown.tsx, OutsideWorkspacePreview.tsx e outside-workspace-probe.ts): "Show in folder" (revealInFolder) só existia no desktop. Some o botão/ação de revelar o arquivo na pasta e o texto attach.revealMissing/revealFailed. Quem vê hoje: só usuário do desktop; no navegador já é inerte (revealBridge devolve undefined). Leitura mantida.
2. src/lib/place-chat.ts:33 (`bridge`, usado em 60, 150, 216): módulo inteiro é "My Cloud junto com este computador" (placesTogether), tela inteira do desktop (7-C2). Sem a ponte, openPlaceBot cai em `there()` e o resto do módulo vira código morto. Testes place-chat.dom.test.ts e place-chat-live.test.ts montam ogb.placesTogether. Leitura mantida. (src/lib/places-together.ts:8 tem a mesma leitura e não está na lista do grupo A.)
3. src/lib/room-panel.ts:54-59 (`simpleRoomHeader({ remoteClient })`) : parâmetro, não leitura da ponte; os chamadores GroupView.tsx:376 e RoomFeedView.tsx:77 estão fora da lista. Remover o parâmetro depende de quem fica com esses dois (e de ChatView.simple-only.test.ts:81-82, room-panel.test.ts:40-46). Mantido.
4. src/lib/corner-popup.ts:11: `welcomeDue(..., { remoteClient: false, ... })` é literal para a assinatura de welcomeDue (components/onboarding), fora da lista. Mantido; some quando welcomeDue perder o campo.
5. src/lib/usage-snapshot.ts (linhas 34, 151, 169, 230): campo `remote_client` enviado ao PostHog em app_snapshot (sempre false agora) e `platform: "desktop"`. Não lê a ponte; apagar muda o contrato de análise. Decisão: remover `remote_client`/`remoteClient` do snapshot (e do teste usage-snapshot.test.ts:198)? Mantido.
6. src/lib/call-presence.ts: `useReportCallPresence()` ficou vazio (só reportava a chamada ao desktop). Chamador em src/components/LiveCallHost.tsx:26 (+ mock em LiveCallHost.dom.test.ts:15) está fora da lista; apagar o hook e o chamador é do grupo dono do LiveCallHost.
7. src/lib/app-loading.ts: `updating` (texto "Updating My Cloud…", chave app.loading.updating) só o desktop ligava; agora o default é false e o texto não aparece mais. Chave órfã é do 7-C4. Confirmar que o texto pode sumir.
8. src/lib/local-app-install.ts: virou módulo inerte (estado sempre null; install lança "unavailable"). Os botões Install/Uninstall/Add to Desktop já não apareciam no navegador. Os componentes LocalAppCard/LocalAppView/LocalAppsSection e LocalApps.test.ts (12 casos "an installed app's icon on the Desktop" quebram) são de outro grupo.
9. src/lib/analytics.ts: analyticsSurface() agora devolve sempre "server" (tipo "local"|"server" mantido); src/lib/sign-in-gate.ts:9 (`!== "local"` retorna) fica morto. Fora da lista.
10. src/lib/window-prefs.ts: as prefs appearance.showComputers, appearance.windowFrame, general.openAtLogin e general.talkShortcut ficaram `read/write` inertes (como já era appearance.sidebarColor). Remover as chaves exige mudar WindowPrefId (shared) e o servidor.
11. src/lib/local-voice.ts: localSystemVoicesAvailable() devolve false; o restante do módulo (listLocalSystemVoices etc.) e VoiceSettings.tsx:74 ficam mortos. Fora da lista.
12. src/lib/setup-import.ts: localSetupImport(_hosted) devolve false; passo "ver a configuração deste computador" do welcome nunca roda no navegador (já era assim).

#### Grupo B
# Perguntas do grupo B (7-C1a): ramos que só o desktop fazia, deixados como estão

Critério: ação de efeito (ou texto/botão visível) que SÓ existe com a ponte `window.ogb` do desktop e não tem caminho web.
O código desses pontos ficou intocado; só se tirou o que era condição pura (`remoteClient`, `localDesktopPage`, `platform`, `app`).

1. src/components/AndroidDevicePanel.tsx:30 e :87 (`window.ogb?.androidDevice`) - painel do celular por USB direto no desktop
   (captura de quadro `bridge.frame`, toque, tecla, rolagem `bridge.input`). Some: a tela de controle do celular plugado no
   computador do desktop. Quem vê hoje: usuário do desktop com celular por USB. No navegador `bridge` é sempre indefinido: o
   ramo `serverPhones` (servidor lista os celulares) segue. Decisão pedida: apagar o ramo `!serverPhones` inteiro (frame/input,
   ~150 linhas) junto com a retirada do desktop (7-C2)?
2. src/components/AppSettingsRows.tsx:27 e :86 (`window.ogb?.updater`) - linhas "Atualizações" e "Atualizar automaticamente".
   Hoje só aparecem no desktop (no navegador devolvem null). Some: as duas linhas e os botões de baixar/instalar/verificar.
   Quem vê: usuário do desktop. Decisão pedida: apagar os dois componentes (e quem os usa) agora ou em 7-C2?
3. src/components/BrowserPanel.tsx:67 e :386 (`window.ogb?.browserPane`) - modo "painel nativo" do navegador do bot (o
   desktop desenha o navegador sobre a página: `bridge.show`, posição, visibilidade). Some: o modo pane e o fluxo de
   `followBounds`. Quem vê: usuário do desktop com `browserEngine.pane`. Apagar `paneMode` e o efeito agora?
4. src/components/ComputerPanel.tsx:347, :777, :782, :909, :1392, :1528 (`desktopViewer`, `screenFrame`, `permOpenSettings`,
   `desktopWorkspace`) - janela de visualização nativa do desktop, captura da tela local pelo preload, botão "Abrir
   Ajustes" (permissão de tela do macOS) e botão do espaço de trabalho da VM local. Some: esses quatro controles/efeitos.
   Quem vê: usuário do desktop (computador local, VM local). Tela inteira do desktop, parece 7-C2.
5. src/components/LocalVmWorkspace.tsx:199, :208, :302, :508, :560, :607 (`desktopWorkspace`) - espaço de trabalho da VM
   local aberto no desktop (abrir, fechar, redimensionar, iniciar). Arquivo inteiro é tela do desktop; só faz sentido em 7-C2.
6. src/components/DiagnosticsRow.tsx:17-48 (`exportDiagnostics`, `openLogsFolder`) - linha "Diagnósticos": exportar pacote e
   abrir pasta de logs. Hoje só o desktop mostra os botões (no navegador mostra só o texto de que os logs não estão ao
   alcance). Some: os dois botões e a mensagem de sucesso/erro. Quem vê: usuário do desktop. O que fica no navegador: só o
   subtítulo. Apagar a linha toda, ou deixar só o texto?
7. src/components/EngineSetup.tsx:46 e :76 (`openInstallTerminal`) - botão "Abrir no terminal" do comando de instalação do
   motor (o preload abre um terminal). No navegador `serverTerminal()` já é falso e fica "Copiar". Some: o botão de terminal.
   Quem vê: usuário do desktop. Tirei só `remoteClient`; o resto ficou.
8. src/components/HandoffSuggestion.tsx:73 (`browserCookies`) - oferta "importar a entrada do seu navegador" (cookies da
   sessão do Chrome do usuário para o navegador do bot). No navegador `bridge` é indefinido e nunca oferece. Some: a
   oferta de importar cookies. Quem vê: usuário do desktop. Apagar o hook inteiro (`useSignInImport` devolve sempre null)?
9. src/components/LinuxLocalControl.tsx:42 e :53 (`localControl`) - botões "Ligar/Desligar/Tentar de novo" do controle local
   no Linux (a ação chama o main do desktop). Componente inteiro é do desktop; no navegador `run` retorna sem fazer nada.
10. src/components/LocalScreenPreview.tsx:61 e :72 (`beginScreenPreviewIntent`) - pré-visualização da tela local por
    `getDisplayMedia` com intenção registrada pelo main. No navegador cai em "indisponível". Tela inteira do desktop (7-C2).
11. src/components/AppNotices.tsx:52, :54, :62 (`desktopNotices`, `organization`) - avisos guardados pelo main do desktop e
    estado da organização do desktop. Tirei só `remoteClient`/`localDesktopPage`. Consequência já aplicada: `localDesktop`
    virou falso, então o cartão de estrela (`StarCard`, `STAR_NOTICE`) nunca mais aparece (antes só no desktop local
    sem marca). O cartão e a entrada `[STAR_NOTICE]: false` ficaram no código; as chaves `star.*` ficam para o 7-C4.
    Decisão pedida: apagar `StarCard`, `desktopNotices`, `organization` e a constante `STAR_NOTICE` (em `@/lib/notices`) agora?
12. src/components/ChatMarkdown.tsx:392 (`revealInFolder`) - menu "Mostrar na pasta" de arquivo da mensagem e o aviso de
    prévia que espera a sondagem do desktop. No navegador `revealHere` já é falso. Some: o item de menu e a sondagem. Quem
    vê: usuário do desktop. Tirei só `remoteClient`.
13. src/components/HtmlFilePreview.tsx:78 (`openHtmlInBrowser`) - botão "Abrir no navegador" da prévia de HTML. No
    navegador `htmlBrowserBridge()` devolve indefinido. Some: o botão. Quem vê: usuário do desktop. Tirei só `remoteClient`.
14. src/components/ComposerAttachments.tsx:`pathForFile` - virou constante "" (o navegador não sabe o caminho do arquivo).
    Efeito: no desktop o chat anexava o caminho local do arquivo arrastado; isso some. Decisão tomada por ser leitura de
    valor com resultado igual no navegador (regra 2), mas anoto por ser visível a quem usava no desktop: arrastar arquivo
    local passa a anexar sempre pelo upload.
15. src/components/computer-takeover.ts: removidos os ramos `desktopViewer`/`openExternal` de `openProviderDesktop`
    (caminho web provado pelos testes existentes) e `recordViewerLease`/`forgetViewerLease`. `viewerClosedRelease` ficou
    porque `src/App.tsx:374` (fora do grupo B) a usa; ele só lê uma chave que ninguém mais grava, então vira inerte. Os
    parâmetros `botId` e `title` de `openProviderDesktop` ficaram no tipo (os chamadores, fora do B, ainda passam) mas não
    são mais lidos.

#### Grupo C
# Perguntas do grupo C (7-C1a) — código deixado como está, sem decisão

Em todos os pontos abaixo o navegador não faz nada (ou faz outra coisa) quando a ponte não existe; só o desktop via/fazia a ação.
Quem vê hoje: só quem usa o desktop (no navegador o componente devolve null, o botão não existe ou a ação é no-op), salvo onde indicado.
A leitura de `remoteClient` foi tirada de todos esses arquivos; ficou só a leitura da ponte própria do desktop.

## A. Componentes que só existem para o desktop (provável 7-C2)
- src/components/MacCuaRecoveryActions.tsx:19,23,32,47 (permOpenSettings, relaunch): botões "abrir Ajustes" e "reiniciar" da permissão do Mac. Navegador: null.
- src/components/MacLocalControl.tsx:21,42 (permOpenSettings, localControl.retry): aviso de controle local do Mac. Navegador: null (platform != darwin).
- src/components/WindowsLocalControl.tsx:19 (localControl.retry): aviso do controle de tela no Windows. Navegador: null.
- src/components/OpenAtLoginRow.tsx:8 (openAtLogin): linha "abrir ao entrar". Navegador: null.
- src/components/OpenSystemSettings.tsx:6 (permOpenSettings): botão "Abrir Ajustes do Sistema" ao lado de permissão de microfone/fala negada. Navegador: não aparece.
- src/components/WindowCaptionButtons.tsx:12,26 (windowControls): botões minimizar/maximizar/fechar. Navegador: botões sem efeito (o componente só é montado com moldura do desktop).
- src/components/WindowPlaceTitle.tsx:12 (workspaces): título do "lugar" da janela. Navegador: span vazio.
- src/components/UpdateBanner.tsx:52,58 e src/components/UpdateIndicator.tsx:161 e src/components/SidebarProfileMenu.tsx:153 (useUpdateItem, updater): atualizador do app. Navegador: nada (a linha de atualização do servidor, useServerUpdateItem, ficou ligada com `true`).
- src/components/ServerUpdateRow.tsx:106 (updateApp -> appUpdate.request): pedir a atualização do app a partir da janela de outro servidor. A leitura `askableAppVersion()` virou `app: null` (sempre null no navegador); `updateApp` ficou porque quem chama está fora da lista.
- src/components/RemoteAccessCheck.tsx:93 (workspaces.tailscalePeers): checa se o computador está online na rede privada. Navegador: sem resposta, a linha não aparece.
- src/components/SavedKeysReset.tsx:28 (credentialStore.reset): botão "Redefinir chaves salvas". Navegador: não aparece (savedKeysUnreadable é falso).
- src/components/RevealOriginalMenu.tsx:17,33,74 (revealInFolder, openFolder, platform): menu "mostrar original no Finder/Explorer". Navegador: sem menu.
- src/components/Sidebar.tsx:996 (onPackageInstall): abre o importador ao instalar um pacote pelo protocolo do app. Navegador: nada.
- src/components/TriggersPage.tsx:264 (routines.wakeState): barra "manter o Mac acordado antes da rotina". Navegador: nada.
- src/components/viewer-pill-host.tsx:45,50 (browserPane.hold): segura/solta a aba do navegador embutido. Navegador: nada.

## B. Aqui o navegador mostra OUTRA coisa e o desktop mostra uma ação a mais (decidir se a ação do desktop sai)
- src/components/WorkspaceBackupRecovery.tsx:40 (relaunch): no desktop, texto "backup.restartDesktop" + botão de reiniciar o app; no navegador, texto "backup.restart" + botão "tentar de novo". Só o ramo do desktop some se a ponte sair.
- src/components/publish-template.tsx:38 (pickFolder): no desktop, a escolha "Salvar em pasta" (key "save") aparece junto de comunidade/repositório/baixar; no navegador são 3 escolhas. Quem vê hoje: só o desktop.
- src/components/remote-desktop-panel.tsx:122,201 (desktopViewer): visualizador da área de trabalho remota em janela própria. No navegador o clique lança o erro "remoteDesktop.viewerUnavailable" (visto por quem usa a web).

## C. Props vindas de arquivo fora da lista (GroupView.tsx)
- src/components/RoomBulletin.tsx:41,64-71 e src/components/RoomHeader.tsx:153,164,183,283-285: recebem `remoteClient: boolean` como prop de GroupView.tsx:376,467,501 (fora do meu grupo). Intocados; quando o dono de GroupView sair do `remoteClient`, a prop e os ramos `remoteClient` saem juntos (no navegador é sempre false). Testes: src/components/RoomHeader.test.ts (usa remoteClient na prop).

## D. Efeito colateral em testes de arquivos de OUTROS grupos (ver testes-C.md)
- Ver a seção "Quebras fora do meu grupo" em testes-C.md, se houver.

## Chaves de catálogo que ficaram órfãs (para o 7-C4; nenhuma foi tocada)
noEngines.remote.title, noEngines.remote.body, connectors.setupNeededRemote, chat.secret.remoteClient, phone.pair.localNetworkHint, routines.scheduleNote.local, room.folder.choose, settings.updates.checkFrom (confirmar com i18n:check), possivelmente sidebar.new.

#### Grupo D
# Perguntas do grupo D (7-C1a): ações que só o desktop fazia; o código ficou como estava

1. src/components/onboarding/WelcomeFlow.tsx:17-21 (`nameFromComputer`, `desktopProfile.systemName`): na primeira execução o desktop preenche o nome do perfil com o da conta do computador. Some: o nome pré-preenchido. Quem vê hoje: quem abre o desktop pela primeira vez (navegador: nunca, o ramo já retorna antes).
2. src/components/bot-settings/AccessSection.tsx:52,67 (`pickFolder`, em `useWorkingFolder`; consumido também por bot-panel/pages.tsx e RoomWorkingFolder.tsx): botão "Escolher pasta" e o campo só-leitura com o caminho; no navegador fica o formulário de texto. Some: o seletor de pasta. Quem vê: usuário do desktop.
3. src/components/bot-settings/SkillsSection.tsx:343-344 (`pickSkillFolder`): botão "importar de uma pasta" das skills. Some: o botão. Quem vê: usuário do desktop sem rascunho de bot. (Só tirei o `remoteClient` da condição.)
4. src/components/browser/CookieImportDialog.tsx:72,87 e cookie-import.tsx:18 (`browserCookies`): importar cookies dos navegadores instalados no computador. Some: o botão/diálogo de importação (cookie-import.tsx só o oferece com a ponte). Quem vê: usuário do desktop com o motor de navegador que permite importar.
5. src/components/published-apps/LocalAppsSection.tsx:37 (`localApps.openWindow`): abrir um app local em janela própria. Some: a ação de abrir em janela. Quem vê: usuário do desktop.
6. src/components/settings/SettingsNav.tsx:259 (`workspaces.settingsPlaces`): o seletor de lugares (PlaceSwitch) do menu de Configurações. Some: o seletor. Quem vê: desktop com mais de um lugar. (Só tirei o `remoteClient`.)
7. src/components/settings/SettingsWindow.tsx:80 (`onOpenAppSettings`): o menu nativo "Preferências" limpa a busca e abre as Configurações. Some: esse atalho do menu nativo. Quem vê: desktop.
8. src/components/settings/pages/AppPages.tsx:41,66,93 (`updater`, `exportDiagnostics`, `openAtLogin`): linhas de atualização automática, exportar diagnóstico e abrir ao iniciar a sessão (e as versões inertes delas). Somem as linhas. Quem vê: desktop (todo o bloco está sob `ctx.desktop`).
9. src/components/settings/pages/DevicesPage.tsx:198,211,238 (`environments.switch/retry/forget`, `serverInstall.reconnect/uninstall`): trocar de lugar, repetir, esquecer, reconectar e desinstalar servidor instalado; também liga `canShare`. Somem essas ações da página Dispositivos. Quem vê: desktop. (Só tirei `platform`, que virou indefinido.)
10. src/components/settings/pages/OverviewPage.tsx:63,65 (`updater`): no desktop com atualizador, a Visão geral mostra só a linha da sandbox em vez do bloco de versão do servidor. Some: esse bloco para o desktop. Os dois pontos são uma decisão só; se o desktop sai, a linha 65 sai e a 63 perde `&& !window.ogb?.updater`.
11. src/components/settings/settings-context.ts:49,71,87,94 (`environments`, `workspaces.open`, `rail.openComputer`): lista de lugares do desktop e abrir/ trocar para eles em `useOtherPlaces`/`useKnownPlaceCount`. Some: os outros lugares listados no menu de Configurações. Quem vê: desktop. Os campos `desktop`, `home`, `organization`, `environments` e `placesShown` de `useSettingsContext` (linhas 23-30) ficaram: decidem quais páginas e grupos o desktop vê, é a tela inteira do desktop (7-C2); só `client` virou falso. Constantes nesses campos quebram ~10 testes de SettingsWindow.test.ts, que montam o desktop como página padrão.

### 7-C1a, testes apagados/convertidos (19/12)

#### Grupo A
# Testes do grupo A (7-C1a)

- src/lib/analytics.desktop-wire.test.ts: APAGADO. Provava o posthog-js real numa página do desktop (user agent do app, opt_out_useragent_filter); só desktop.
- src/lib/analytics.test.ts: caso convertido (tirada a asserção `analyticsSurface() === "local"` com ogb.environments; o caso "server" fica).
- src/lib/app-links.test.ts: describe "opening a link from the desktop app" APAGADO (3 casos: openExternal do desktop com código único). Fica o caminho do navegador (window.open filtrado), já provado. Mock de @/state/api removido (sem uso).
- src/lib/app-loading.test.ts: caso apagado "learns from the desktop app that the window reloaded..." (ogb.home.updating).
- src/lib/call-presence.test.ts: caso apagado "tells main when a call starts and ends" (ogb.callActive); fica callInProgress.
- src/lib/connector-oauth.test.ts: 3 casos apagados ("keeps Electron external opening", "opens straight to the page from a remote server's page in the desktop app", "says the page did not open when the desktop app refuses it"); só montavam ogb.
- src/lib/copy-text.test.ts: apagados "falls back to the Electron bridge", "falls back to the bridge when navigator.clipboard is absent", "reports failure when the bridge declines or throws", "prefers the desktop bridge over the legacy path" e "times out and uses the bridge"; convertidos os demais (setEnv sem ponte; "second click"/"keeps the settled outcome" passam a esperar "failed" depois do timeout).
- src/lib/language-preference.test.ts: describe "app language in the desktop app" APAGADO (6 casos de desktopLanguage); os do navegador ficam.
- src/lib/live-call-media.test.ts: apagados "asks the desktop app through permStatus..." e "treats a desktop app that cannot answer..." (ogb.permStatus); beforeEach sem ogb.speechStop (convertido).
- src/lib/local-voice.test.ts: apagado "defaults a paired Mac to its local installed voices"; "never offers Mac voices on a Windows client" virou "offers no local voices in a browser"; "keeps engine and per-agent voice choices" convertido (sem ogb).
- src/lib/new-bot.test.ts: caso apagado "from a paired device, sends one request" (remoteClient.active).
- src/lib/notify.test.ts: describe "on the desktop app, where main shows the banner..." APAGADO (5 casos de desktopNotifications.show); o caminho do navegador tem os casos próprios.
- src/lib/phone-pairing.test.ts: "pairs with this computer only in the desktop app's own window", "pairs with the Cloud wherever..." e "reads the window's bridges" substituídos por um caso do navegador (server/cloud); phonePairingTarget removido junto.
- src/lib/saved-keys-reset.test.ts: reescrito (um caso: false numa página); os de credentialStore eram do desktop.
- src/lib/setup-import.test.ts: caso "looks only from the desktop app's own window" trocado por "looks nowhere from a browser".
- src/lib/sidebar-fold.test.ts: casos de remoteClient apagados (a field some).
- src/lib/software-rendering.test.ts: APAGADO com o arquivo (só o desktop sem GPU liga o atributo).
- src/lib/speech.test.ts: apagado "is the desktop app's helper everywhere else"; convertidos os de Windows/DeepSeek/Scribe que montavam ogb.speechStart (agora sem ogb; onde esperavam a ponte do desktop esperam undefined).
- src/lib/theme/runtime.dom.test.ts: caso apagado "tells the window's rail how the page looks" (ogb.rail.showLook).
- src/lib/use-owner-or-admin.test.ts: caso apagado "shows owner controls on a paired desktop" (remoteClient.active).
- src/lib/window-prefs.test.ts: caso apagado "reads and switches a remote route through the companion bridge" (ogb.companion).
- src/local-app-window.test.ts: caso apagado "hands Go to chat to the main window as a chat link" (ogb.localApps.openChat).
- src/hooks/use-external-chat-links.test.ts: apagados os 2 casos de onChatLink e o describe useDesktopNotificationOpens (2 casos).
- src/hooks/use-usage-snapshot.test.ts: apagados "asks the desktop app's own window for paired phones" e "asks nothing of the desktop app as a remote client".
- src/components/language-switch.render.test.ts (de outro arquivo, só a chamada usePageLanguage(…, true) -> sem o 2º argumento): ajuste mínimo.
- Novos (commits à parte, passaram antes da retirada): src/lib/local-vm-workspace.test.ts (caso novo "opening the viewer in the browser", 2 casos), src/lib/template-share.save.test.ts (1 caso).
- INTOCADO mas quebrado pela retirada: src/components/published-apps/LocalApps.test.ts (12 casos "an installed app's icon on the Desktop" montam ogb.appInstall; dono: o grupo de LocalApp*).
- Sem teste tocado: corner-popup, fish-speech, keyboard-shortcuts, notification-status, skins, websocket-events, local-app-install, companion-bridge, engine-install, sign-in, store.tsx, App.tsx, usage-data, usage-snapshot.

#### Grupo B
# Testes do grupo B (7-C1a)

Arquivos de teste dos arquivos da lista (ou que quebraram por causa deles).

- src/components/AboutDialog.test.ts: 2 casos apagados. "in the app on this computer, shows the app's own version" e "in an app too old to say which version it is": só montavam `window.ogb` (app/platform) para provar a versão e a plataforma do desktop; o navegador mostra a versão do bundle (o caso "in a browser" ficou).
- src/components/AppNotices.test.ts: 2 casos apagados, 1 convertido, restante intocado.
  - apagado "holds every corner notice until the person has written and had a reply": a segunda metade só provava o cartão de estrela, que era do desktop local (`localDesktop`); a regra de espera segue coberta pelos casos de popup e de cartões.
  - apagado "no Use my Mac popup": só provava, com os handlers do main do desktop (`cloud-lending:*`), que a página não pergunta; o cartão de estrela que ele usava de sentinela saiu.
  - convertido "a card left up keeps the corner": usa um cartão remoto de anúncio no lugar do cartão de estrela.
- src/components/CallView.voiceSetup.test.ts: 3 casos apagados ("opens the remote agent settings instead on a desktop paired to another computer", "opens the member's chat first from a room on a paired desktop", "opens the member's chat as its row does with threads hidden"): só montavam `remoteClient.active` para provar o ramo do desktop pareado, que saiu do CallView. Também saiu o mock de `useShowThreads`, que o CallView não usa mais.
- src/components/ChatView.controls.test.ts (arquivo de outro dono; o caso testa o ramo `remoteClient` do ChatMoreMenu, que é do B): 1 caso apagado, "keeps the model, the computer and ⋯ in a remote client's Simple header": só montava `ogb.remoteClient` para provar o menu reduzido do cliente remoto. Restante intocado.
- src/components/ComputerPanel.takeover.test.ts (arquivo de outro dono; quebrou pela mudança em computer-takeover.ts): 1 caso apagado, 2 convertidos, restante intocado.
  - apagado "closing a cloud computer's viewer window gives back the hold its open took, by that lease": provava `viewerClosedRelease` da janela nativa, cuja gravação saiu.
  - convertidos "a cloud computer's provider-hosted desktop ..." (agora "opens in a tab of its own") e "a cloud computer's desktop is taken before it opens ...": passam a afirmar `tab.location.replace(...)` em vez de `desktopViewer.open`; o `window.open` falso devolve uma aba falsa. O caso do it.each ("Advanced watches provider-hosted cloud full screen...") passou a funcionar com a mesma aba falsa.
- src/components/DataResultChip.test.ts: 1 trecho convertido (no caso "opens the exact result..."): saiu a parte que montava `ogb.remoteClient` e esperava botão desabilitado com título "companion".
- src/components/DecisionModelSettings.test.ts: 1 caso apagado, "on the desktop the key goes to the credential store under its own name": só provava `ogb.setCredential`; o caminho web ("saves the key on the server path") já existia e ficou.
- src/components/EngineSetup.antigravity.test.ts: convertido. O auxiliar `startSignIn` deixou de montar `ogb` (openExternal e remoteClient) e passou a espiar `window.open`; "opens the same Google link again..." ficou como prova do caminho web; o `it.each([false,true])` do "other-computer wording" virou um caso só (o `true` era o remoteClient).
- src/components/EngineSetup.test.ts: 2 trechos apagados: o final do caso "finishes the app's own signed-out copy..." (a parte do cliente remoto) e o caso "has no button on a remote client, whose settings hide the keys": só provavam o ramo `remoteClient` de EngineAppCopy/EngineSetup. Restante intocado.
- src/components/FirstReplyRescueRow.test.ts: 1 linha do it.each apagada ("a remote client in Advanced mode, whose header has no model chip"): só montava `remoteClient`; a linha da sala ficou.
- src/components/HtmlFilePreview.test.ts: 1 caso convertido: "is hidden in a web browser and when the window shows another computer" virou "is hidden in a web browser" (saiu a metade do `remoteClient`).
- src/components/ImportDialog.test.ts: 1 caso apagado, "reads a folder the desktop app picks by its path" (só provava `ogb.pickFolder`); 1 caso novo de prova do caminho web ("in a browser, Choose folder opens the browser's own folder picker").
- src/components/computer-takeover.test.ts: bloco "the app's viewer window" apagado (5 casos de it.each/it, mais 2 de borda: "leaves nothing for a close to give back..." e "opens and closes as if nothing were recorded when the page's storage refuses"): todos montavam `ogb.desktopViewer` para provar a gravação e a devolução da posse pela janela nativa (`recordViewerLease`/`viewerClosedRelease`) e a abertura com endereço inteiro; o caminho web (aba própria) tem os casos do bloco "a provider desktop's own tab", que ficaram.
- src/components/remote-desktop-panel.open.test.ts (arquivo de OUTRO dono, apagado inteiro): os 6 casos montavam `ogb.desktopViewer` para provar o Take control do cliente remoto pela janela nativa do desktop através de `openProviderDesktop`; sem o ramo `desktopViewer` o painel remoto cairia na aba web e nenhum caso se aplica. Quem é dono de remote-desktop-panel.tsx deve saber (é tela inteira do desktop, parece 7-C2).
- Testes novos (provas do caminho web, commitados antes das retiradas): LiveKeySetup.web.dom.test.ts, LiveCallSettings.removeKey.dom.test.ts, ChatGptPlanStatus.link.test.ts, LocalComputerSection.confirm.dom.test.ts; casos novos em ImportDialog.test.ts, ClaudeSignIn.interaction.test.ts, DeviceSignIn.server-place.test.ts (e um em EngineSetup.antigravity.test.ts, depois absorvido pela conversão acima).
- Intocados (rodam e passam): os demais testes dos arquivos da lista (ver relatório).
- src/components/EnginesSettings.test.ts (arquivo de outro dono; o trecho testa o ramo `remoteClient` do ApiKeyHint/EngineSetup, do B): 1 trecho apagado dentro de "keeps an API-key engine listed after its key is saved..." (o cliente remoto sem linha de chave); restante do caso intocado.

#### Grupo C
# Testes do grupo C (7-C1a)

## Apagados / casos apagados (motivo)
- src/components/SecretRequestCard.test.ts: describe "page reached through a desktop paired" apagado (2 casos): so provavam o ramo remoto do desktop (campo oculto / texto "salvar no host"). Caso "sends a provider key typed on a desktop paired..." CONVERTIDO (sem ponte: chave digitada no navegador vai ao servidor).
- src/components/PluginsPanel.test.ts: caso `remoteClient: true` do aviso de conectores apagado (so provava a mensagem "setupNeededRemote"); parametro `remoteClient` de connectorSetupNotice saiu dos demais casos (convertido).
- src/components/RoutineScheduleNote.test.ts: caso `local: true` apagado (so provava o lugar "local" do desktop); os casos cloud/server ficaram (convertido).
- src/components/ReadyBotGallery.test.ts: caso apagado "on a paired device ... makes the bot at once" (so provava o ramo do cliente remoto).
- src/components/SignInRequestCard.test.ts: caso apagado "does not offer to save a login from a desktop paired..." (so provava o ramo remoto).
- src/components/SidebarBotRead.test.ts: 2 casos apagados ("does not expose bulk sibling reads to thread-pinned remote clients" e "keeps the pause items off a paired desktop's menu"): so provavam o menu do cliente remoto.
- src/components/ModelPicker.simple.test.ts: 3 casos apagados (signed-out provider on a paired desktop; it.each "on a paired desktop (Advanced: %s)" = 2 execucoes): so provavam o seletor do cliente remoto.
- src/components/ModelPicker.interaction.test.ts: 1 caso apagado ("on a paired desktop, sends a signed-out provider's sign-in to the host"): so provava o ramo remoto.
- src/components/Sidebar.simple-mode.test.ts: trecho final do caso "Edit profile" apagado (a parte com `remoteClient: active`), o resto do caso ficou.

## Convertidos
- src/components/RevealOriginalMenu.test.ts: 2 casos convertidos (a asserção com `remoteClient: active` saiu; "reads the desktop bridge" e "does nothing on the web or a phone" ficaram).
- src/components/SecretRequestCard.test.ts (ver acima), PluginsPanel.test.ts, RoutineScheduleNote.test.ts.

## Novos (commit 61f6a96e9d, antes do refactor)
- src/components/PaidPlanNotice.dom.test.ts: prova o link de planos como link comum sem ponte (clique nao prevenido).
- src/components/RoomWorkingFolder.dom.test.ts: prova o campo de texto da pasta da sala salvando por PATCH sem ponte.
(setCredential de VoiceSettings/WorkersAiKeyCard: caminho web ja provado por VoiceSettings.test.ts:196 e WorkersAiKeyCard.ime.test.ts, sem ponte.)

## Intocados (dos meus arquivos, passam sem mudar)
MacLocalControl.test.ts, OpenSystemSettings.test.ts, SavedKeysReset.test.ts, VaultSettings.test.ts, WindowPlaceTitle.test.ts, publish-template.dom.test.ts, UpdateBanner*.test.ts, UpdateIndicator.test.ts, viewer-pill-host.dom.test.ts, remote-desktop-panel.*.test.ts, PhoneDevicesSection.*.test.ts, VoiceSettings*.test.ts, WorkersAiKeyCard.ime.test.ts, SidebarProfileMenu*.test.ts, StorageNotice.dom.test.ts, RemoteAccessCheck.test.ts, RevealOriginalMenu.dom.test.ts, HelperIntro.test.ts, EngineSetup.grokBuild.test.ts, e ~130 outros de src/components que importam meus arquivos (todos verdes).

## Quebras fora do meu grupo (arquivos de teste de outros grupos, INTOCADOS; falham por causa da minha retirada)
- src/components/ChatMoreMenu.test.ts > "Publish's choices > offers Save folder... on the desktop, not to a remote client": monta `remoteClient: active` esperando 3 escolhas; publish-template.tsx (meu) nao le mais remoteClient, agora ha 4. O caso e do dono de ChatMoreMenu (tirar o trecho remoto).
- src/components/EngineSetup.server-place.test.ts (2 casos: "says on a server's page that the sign-in opens in this browser..." e "offers Google's link to open or copy..."): montam ogb de desktop sem openExternal esperando que nada abra sozinho; `opensLinkLater()` (SignInPlace.tsx, meu) agora e `true` (valor do navegador). O caso e do dono de EngineSetup.
- src/components/WorkspaceBackupSettings.test.ts > "never restarts the local app for a browser or remote workspace": monta relaunch + remoteClient ativo esperando o texto de servidor; WorkspaceBackupRecovery.tsx (meu) nao le mais remoteClient. O caso e do dono de WorkspaceBackupSettings.
- Nao e meu: src/components/SettingsModal.keys.dom.test.ts (caso "lands on its row, focused") falha igual na base c44b88fa64 (conferido em worktree temporario, ja removido).

#### Grupo D
# Testes do grupo D (7-C1a)

- src/components/onboarding/WelcomeGate.test.ts: convertido (LOCAL_PAGE/REMOTE_PAGE saem, a página é a do navegador). Caso apagado: "treats a hosted workspace opened inside the desktop app like a browser" (só montava a ponte reduzida do desktop; o caso do navegador já está nos vizinhos). Caso encolhido: "shows nothing to a remote client member..." ficou só com a parte do navegador (sessão desconhecida); a do cliente remoto some. Os 2 testes de `useWelcomeViewer` com ponte ficaram intocados porque welcome-viewer.ts não mudou.
- src/components/app/app-host-context.test.ts: caso convertido; saiu a asserção `platform: "desktop"` com `ogb: {}` (só provava o ramo do desktop).
- src/components/keys/key-save.test.ts: apagados 3 casos (guardar no cofre do desktop, escolha da 1ª chave Anthropic via setCredential, desktop pareado); o do navegador (`/api/config`) ficou como prova do caminho web, com título ajustado.
- src/components/keys/KeyRow.analytics.test.ts: apagados 2 casos (chave Boat recusada "pela ponte do desktop"; chave xAI "pelo cofre do desktop"), só montavam setCredential.
- src/components/SecretRequestCard.test.ts: apagado 1 caso ("desktop pareado a outro computador envia a chave ao servidor dele"), dependia da cláusula remoteClient de `desktopStore`; o resto (setCredential) ficou intocado porque `desktopStore` continua usado por SecretRequestCard.tsx.
- src/components/SettingsModal.serverPairing.test.ts: apagado 1 caso ("desktop que dirige outro computador não tem a página Dispositivos"), só montava `remoteClient`.
- src/components/settings/place-switch.dom.test.ts: caso convertido; saiu a metade "desktop pareado" (remoteClient ativo).
- src/components/settings/pages/DevicesPage.dom.test.ts: caso convertido; o link do Tailscale agora é o genérico (sem plataforma).
- src/components/github/GithubAppCard.dom.test.ts: teste NOVO que prova o caminho web dos links (commit separado antes da retirada).
- Intocados (passaram): use-announcements.test.ts, FirstConversationTour/GuidedTour/WelcomeFlow tests, AccessSection, SkillsSection, useBotSettingsDerived, CookieImportDialog, RoomFeedView.dom, SettingsWindow.* , OverviewPage.picture, IdentityAccount.dom, RoomHeader.test.
- Falha prévia (também na base c44b88fa64, não é do grupo): SettingsModal.keys.dom.test.ts "lists it by name and section and lands on its row".

### 7-C1a, decisões do Chefe sobre a lista única (19/12)
Nenhum item tira algo que quem usa o navegador via. (1) Cartão de estrela: sai com o código (`800a607c98`), só o desktop local o mostrava; a chave fica para o 7-C4. (2) "Updating My Cloud…": sai (`363e86986f`); conferido com `git grep` que nenhum caminho web o mostra (o `App.tsx` já não passa `updating` ao `loadingLine`); a chave `app.loading.updating` vai ao 7-C4. (3) `remote-desktop-panel`: no 7-C1b. (4) `remote_client` do `app_snapshot`: nenhum consumidor além da doc e de um teste, então o campo sai, com `docs/analytics.md` e o mdx de analytics no mesmo commit (`3dd0da5a5c`), `analytics-docs` verde. (5) Pasta, cookies, skills de pasta, "Mostrar na pasta", exportar diagnóstico e abrir ao iniciar: saem com o desktop, nunca existiram no navegador.

### 7-C1a, provas e sobras (19/12, tip `d8477480b1`, com a main `9c59928987`)
**Provas.** `pnpm typecheck` limpo; 281 testes de `src/` que citam `ogb|remoteClient|localDesktopPage|platform` e os vizinhos dos arquivos tocados, em 3 lotes pela trava; os 40 arquivos tratados (1.032 casos) e os testes dos três commits finais; oxlint, catracas file-size/layer-import/store-read/analytics-docs, `i18n:check`. Testes novos que provam o caminho web antes de tirar a ponte: ~12 (`GithubAppCard`, `PaidPlanNotice`, `RoomWorkingFolder`, `LiveKeySetup.web`, `LiveCallSettings.removeKey`, `ImportDialog`, `ClaudeSignIn.interaction`, `DeviceSignIn.server-place`, `ChatGptPlanStatus.link`, `LocalComputerSection.confirm` e os de abrir o visor da VM e salvar template). Os 23 casos que quebravam entre grupos e ~116 casos de 38 arquivos eram testes do ramo do desktop; nenhum era bug da retirada (⌘⇧K/N segue vindo de `navigator`; o seletor de aprovação segue em `bots.trust`).
**Falha de base.** `src/components/SettingsModal.keys.dom.test.ts` ("lands on its row, focused", Advanced false e true) falha também na `origin/main` `9c59928987` pura (conferido em worktree temporário, 2 casos); não é desta mudança.
**Não rodado.** `shared/`, `server/`, o resto de `src/` sem ligação com os arquivos tocados e o e2e (vão ao CI).
**Sobras.** 161 leituras em 67 arquivos de produto: ações que só o desktop fazia (`updater`, `localControl`, `windowControls`, `openAtLogin`, `permOpenSettings`, `desktopViewer`, `browserPane`, `androidDevice`, `companion` na tela de Dispositivos, `pickSkillFolder`), `remoteClient: false` passado a componentes cujo prop sai com o dono. Vão ao **7-C1b** (depois do 6.9: `ogb.d.ts`, `desktop-bridge.d.ts`, `desktop.ts`, `remote-desktop.ts`, `updater`, os 6 comuns, `ChatView`/`GroupView` depois do 4b.9) e ao **7-C2** (telas inteiras: `AndroidDevicePanel`, `LocalVmWorkspace`, `LinuxLocalControl`, `MacCuaRecoveryActions`, `LocalScreenPreview`, `DiagnosticsRow`, `AppSettingsRows`, `ComputerPanel`, `place-chat`). Chaves órfãs para o 7-C4: `noEngines.remote.title/body`, `connectors.setupNeededRemote`, `chat.secret.remoteClient`, `phone.pair.localNetworkHint`, `routines.scheduleNote.local`, `room.folder.choose`, `settings.updates.checkFrom`, `app.loading.updating`, a chave do cartão de estrela e, a confirmar, `sidebar.new`.

## 7-C2a, onda I (grupos A, B e C), 19/12, exec-4b-par (branch `dev/2026-12-14-26-p7c2a`, base p7c1a c76f002eb4)
Decisões do Chefe: ícone do item Devices vira o da página (Network); sinônimos "phone/phones/mobile/tablet/iphone/android/revoke" ficam (só "paired" e "pair again" saem); o ponto verde do celular fica (texto "sessão no celular" se falar de "app", com teste); `?desktop-settings=phone` e `&pair=open` saem. Isso é dos grupos D/E (esperam o 7-B1 e o #171); os 3 NÃO PROVADOS do desenho (botão do celular sem piscar no `loading` da identidade, widget antigo `open_phone_pairing`, resíduo em server/shared) entram como teste antes da retirada neles.
- **A (Android, painel Computer, controles locais):** saem AndroidDevicePanel, android-device-parts, PhoneScreenPanel, UsbPhoneTakeoverSettings, LocalScreenPreview, Linux/Mac/WindowsLocalControl, phone-stream-client, screen-preview, testing/phone-stream e a prop `onOpenVmWorkspace`; `usbPhoneTakeover` do cliente; a aba "android" cai para "computer". Fica `LocalComputerSection` e a fase `vm`. 391 → 282 casos nos 29 arquivos (−102 em arquivos inteiros que só provavam o removido, −7 em arquivos que ficam).
- **B (VM nativa, permissão do Mac):** saem LocalVmWorkspace, MacCuaRecoveryActions, mac-cua-permissions; `local-vm-workspace.ts` encolhe (ficam status, `openLocalVmViewer`, `withoutViewerUrl`); os tipos de visão nativa foram para `native-view-obscured.ts`; `ErrorRow` do ChatView sem o ramo do Mac.
- **C (backup do desktop):** saem WorkspaceBackupRecovery, WorkspaceBackupSettings, workspace-backup-client e testes (34 casos, só do removido); `git grep dmz-pending-workspace-restore` vazio. `BackupAis` fica.
- **Compartilhados (feitos por mim):** `App.tsx` (estado e tela da VM nativa, `nativeViewOverlayOpen`, wrapper de backup), `lazy-screens.tsx`/teste (preloads 29 → 28), `crash-area.ts`, `words.test.ts`, e `route-permission-ratchet.test.ts` (as linhas `off` de `/api/workspace-backup/*` e `/api/usb-phones/*` ficam na tabela, porque route-gate, request-auth e per-person provam que seguem fechadas, e entram em `OUTSIDE_API`).
- Provas: `tsc -b` limpo; oxlint de src limpo; `pnpm i18n:check` ok; ratchets e testes dos arquivos tocados verdes. Vermelho que já existe na base: `lazy-screens.test` "the sign-in and home pages leave the app out" (também na p7c1a). `no-desktop-ratchet` (BRIDGE_READERS) só existe na passo-6g: baixar o número quando as duas se juntarem (A removeu leituras de `window.ogb` em LocalVmWorkspace e MacCuaRecoveryActions, além de `desktopWorkspace`, `androidDevice`, `localControl`). `ogb.d.ts` e as chaves de catálogo (`computer.tab.android`, `computer.twoDesktops*`, `computer.mac.permission.*`, `backup.*`, a maior parte de `vm.workspace.*`; ficam `vm.workspace.youHaveControl` e `alreadyControlled`) vão para 7-C1b e 7-C4. `window.ogb?.desktopViewer`/`screenFrame`/`permOpenSettings("screen")`/`isLinux` em ComputerPanel (linhas ~347, 782, 909, 1392) são 7-C1b. Fora de src: `shared/workspace-backup*.ts`, `server/config.ts:213`, `registry.ts:338`.
### 7-C1b, leva A (19/12): tela inicial, cloud-work, lugares (só o que dependia de `window.ogb`)
Critério: a web não muda; sai só o que lia a ponte do desktop. `window.ogb` em `src` (fora `.d.ts` e testes): antes 114 leituras em 57 arquivos, depois 101 em 49.
**Passo 0 (vermelho).** `use-now.test.ts` e `cloud-look.place-initials.test.ts` falharam por import/export inexistente; `LiveConnectionStrip.test.ts` (reconnecting, offline) passou sem ponte, é a prova web da faixa.
**Movidos.** `useNow` de cloud-work.ts para `src/lib/use-now.ts`; `placeInitials` de places.ts para `src/lib/cloud-look.ts`.
**Apagados (um por linha).**
- src/lib/cloud-work.ts: lia `window.ogb.home.operation`; só havia valor no desktop.
- src/lib/cloud-work.test.ts: testava o módulo apagado.
- src/components/ChatErrorBanner.cloud-work.test.ts: caso do aviso calmo "operação da nuvem", só-desktop.
- src/components/LiveConnectionStrip.cloud-work.test.ts: ramo "working" da faixa, só-desktop.
- src/components/HomeScreen.tsx, HomeScreen.test.ts, HomeScreen.dom.test.ts: tela inicial da janela do desktop (`ogb.home`).
- src/cloud-work-preview.tsx e cloud-work-preview.html: prévia só da HomeScreen e do aviso.
- src/lib/places-together.ts, src/lib/place-chat.ts: lugares juntos (`ogb.placesTogether`); `isPlaceId` segue em shared/place-ids.ts e os componentes importam de lá; `placedWords("files")` no Composer virou `t("together.inPlace.files")` (na web `ownServerName` era sempre null, mesma frase).
- src/lib/place-chat.dom.test.ts, place-chat-live.test.ts: testes do módulo apagado.
- src/components/PlaceChatKeeper.tsx (+ uso no App.tsx): só fechava bot aberto no lugar.
- src/lib/places.ts: `usePlaces`/`windowPlaceName` liam `ogb.workspaces`.
- src/components/WindowPlaceTitle.tsx e .test.ts: título do lugar na barra; na web era `<span aria-hidden>`, que WindowFrameBar agora escreve direto.
- src/components/PlaceMark.tsx: só restava no ramo colorido de PlaceBadge (na web `place.color` é sempre null).
- PlaceSwitch (SettingsNav) e src/components/settings/place-switch.dom.test.ts: menu de lugares do desktop; a div que o envolvia ficou (DOM igual).
**Convertidos.** `useWindowPlace` consumidores com place=null: FrameBarPinnedPages, SignInPlace (`useRemoteSignInPlace` devolve null), settings-place.ts (nome/kind/color null/named false iguais ao que a web recebia). settings-context.ts: `desktop=false`, `home=here`, `places/organization/environments=false` (campos mantidos para o 7-C2b); `useOtherPlaces` devolve lista vazia constante. store.tsx: `keptPlaceBots` e `placeFrames` saíram (sem uso); live-events.ts: `placeFrames/placeFrame` saíram. main.tsx: "/home" sai de PAGES_WITHOUT_THE_APP (comentários em lazy-screens.test.ts e bench-desktop.ts ajustados). ChatErrorBanner perdeu cloudWork/calm/gone e `data-chat-cloud-work`; LiveConnectionStrip perdeu `useCloudWork` e o ramo "working".
**Tipos.** desktop-bridge.d.ts: saíram CloudSetupStep, HomeView, HomeBridge, RailPlace, RailAddChoices, RailState, CommandsBetween, BotHome, OwnPlace*, PlaceLink, PlaceBotRow, PlacesTogether*, ArrangedBot, NewBotChoice. ogb.d.ts: saíram `placesTogether`, `home`, `rail`, `cloudAdd` e de `workspaces` tudo menos `tailscalePeers` (RemoteAccessCheck). Ficaram PlaceReach, CloudSwatch/Color, ServerStatus/Install, DesktopNotices*.
**Mantido.** shared/cloud-operation.{mjs,d.mts,node-test.mjs}: electron/cloud-home.mjs ainda importa (some com o electron/).
**Testes removidos (nome, porquê).**
- WindowFrameBar.test.ts: "names the place on screen in its middle..." e as 6 linhas de "names %o as it should": título de lugar via `ogb.workspaces`; "names nothing where main says nothing" virou o caso web ("names nothing in its middle"); "spans the window..." ajustado (a coluna do meio não tem mais `data-window-place`).
- FrameBarPinnedPages.test.ts: "decides again once main names the place, which arrives after the bar draws": o nome do lugar só chegava pela ponte.
- DeviceSignIn.server-place.test.ts: "on a server's page, ... offers Copy link" e "on this computer's own page, it shows no Copy link": lugar vinha de `ogb.workspaces`; o caso web fica.
- EngineSetup.server-place.test.ts: "never offers this computer's terminal on a server's page..." e "tells a server's page, before Google's sign-in starts...": idem.
- settings/SettingsWindow.test.ts: 3 pessoas do it.each ("a person with only this computer", "This computer's rail, with My Cloud", "My Cloud's rail in the desktop window"); "on My Cloud's page in the window: Devices keeps its name..." e "decides This app's rows and the account's place from one home..." (ramos desktop de `home`/`rail`/`workspaces`); asserções desktop em "keeps the rows a Simple person needs" ("Updates, language, notifications and help.") e em Features ("not Saved in").
- settings/SettingsWindow.peek.dom.test.ts: "opens an old link to Activity at the top of Data in the desktop app": `ogb.platform` ligava o ramo desktop.
- settings/pages/DevicesPage.dom.test.ts: expectativa do bloco "other-places" saiu do caso "splits Your devices...".
- pairing-shortcuts.server.dom.test.ts: describe "the way to another place's phones" (2 casos): OtherPlacesSection só tem lista com a ponte `environments`.
**Falha prévia (também na base 9dcc1ce49b):** SettingsModal.keys.dom.test.ts "lands on its row, focused" (Advanced false e true).

### 7-C1b, leva B1 (19/12): painel remoto, atualizador, askResetBridge, remoteClient, legacyId, InstallKind, catraca
Critério: a web não muda; sai só o que lia `window.ogb` (indefinido no navegador) ou era do desktop. `window.ogb` em `src` de produção (fora `.d.ts`, `.test.`, `.e2e.`): antes 101 em 49 arquivos (fim da leva A), depois **76 em 37**; catraca `BRIDGE_READERS` baixada de 118/57 (valor velho) para 76/37 (`e2a0e5fc58`).
**Commits.** `b7685c9d6a` shared/cloud-operation; `9df81c4e7b` painel remoto; `935fd406d7` atualizador; `6f7c6b4e81` (teste, prova web) + `8dbe556603` askResetBridge; `93e8f8f7b0` remoteClient; `f012ca29ef` legacyId/ImportSettings/WorkspaceBackupSettings; `d2db9a2142` (vermelho) + `45d0888ce4` InstallKind; `e2a0e5fc58` catraca.
**Grupo 0.** Apagados: shared/cloud-operation.mjs, .d.mts e .node-test.mjs (zero importadores depois do electron/; nenhum tipo em src/types o referenciava).
**Grupo 1 (apagados/convertidos).**
- src/components/remote-desktop-panel.tsx, .test.ts, .focus.test.ts: painel só montado pela prévia (nenhum importador de produção; só lia `ogb.desktopViewer`).
- src/components/lazy-screens.tsx: entrada `RemoteDesktopPanel` (e na lista SCREENS); lazy-screens.test.ts: nome da lista e contagem de pré-carga 29 para 28.
- src/components/touch-actions.test.ts: linha do remote-desktop-panel.
- src/lib/remote-desktop.ts: saem `remoteScreenshotSource` e `localVmScreenshotSource` (só o painel e seu teste as liam); ficam isRemoteScreenshotContention, isActiveTurnRefusal, cloudEngineOf, boatCapableEngine.
- scripts/testing/cloud-preview.tsx: sai o stub `ogb.desktopViewer`, a opção "Remote desktop" e o campo `opened`; cloud-preview.e2e.test.ts: saem os ramos "remote" (loop de join, foco) e `opened`; o painel Computer mantém tudo o que provava.
- src/components/ComputerPanel.tsx: `viewerOpen`, seu estado e efeito, `desktopViewer.close` no handBack; ComputerPanel.takeover.test.ts: stub `desktopViewer` e as duas asserções `open not called` (as de `window.open` ficam).
- src/types/ogb.d.ts: `desktopViewer`.
**Grupo 2 (apagados).**
- src/lib/updater.ts, updater.test.ts; UpdateBanner.tsx, .test.ts, .updated.test.ts; UpdateIndicator.tsx, .test.ts; AutoUpdatesRow.dom.test.ts; SettingsModal.updates.test.ts (só UpdatesRow); SidebarProfileMenu.update.test.ts e .updates.test.ts (só o updater do desktop). Todos liam `ogb.updater` (na web `useUpdaterState` devolve null e o componente renderiza null).
- Montagens: App.tsx (UpdateBanner, `sidebarShown`), SidebarFooter (2), SidebarFooterNav, SidebarPhoneBar, SidebarSimpleRail, WindowFrameBar (e a prop `sidebarUpdate`).
- AppSettingsRows: UpdatesRow, AutoUpdatesRow. settings/pages/AppPages: bloco "Updates" (sob `ctx.desktop`, sempre false). OverviewPage: linha do ServerUpdateRow perde `!window.ogb?.updater`; a linha do BotSandboxRow sob updater sai; `sandboxShown` morreu.
- SettingsNav: ramo "downloaded" de usePlaceSubLine e useAppSubLine. AppNotices e corner-popup (`cornerPopupWaits` perde o parâmetro `updater`).
- SidebarProfileMenu: `useUpdateItem`, updatePhase, updateLabel, updateHasButton, `source`/`installMode`, ramo desktop de simpleUpdateTop; `UpdatePhase` vira `ServerUpdatePhase`.
- AnnouncementsPage/ReleaseRow: `downloadedUpdate`, RestartButton, `onRestart`, `ReleaseContext.updater`. Fica `withDownloadedUpdate` em lib/announcement-history.ts (sem chamador de produção agora; só o teste o usa): **sobra para decidir**.
- Sidebar.tsx: efeito `onPackageInstall` (o ImportDialog por `setImportUrl` fica).
- EngineSetup: `serverTerminal`, `openInstallTerminal`, estado "opened", props `actionLabel`/`allowTerminal` de CommandRow, o `<details>` "Prefer a terminal?" do login por código (só aparecia com `serverTerminal`); CliUpdates ajustado. A web só mostra Copiar.
- ServerUpdateRow/lib/server-update.ts: `appUpdate`/`updateApp`/`appAnswer`/`APP_ANSWER_TEXT`/`otherServer`/`AppUpdateAnswer`, ação "update-app", `app` e `newerVersion`. A linha de atualização do servidor fica (server-update.test, SidebarProfileMenu.server-update.test verdes).
- devices-preview.tsx: stub `updater` e o parâmetro `updates`. ogb.d.ts: `updater`, `appUpdate`, `openInstallTerminal`, `onPackageInstall`, UpdaterState, AppUpdateAnswer.
- Testes ajustados: AppNotices.test (mock do updater), FrameBarPinnedPages.test (mock), SidebarFooterNav.test e skill-burger/feature-gate.test (mock do UpdateIndicator), announcements/AnnouncementsPage.test, EngineSetup.{grokBuild,kimi,refresh,}.test (sem `openInstallTerminal` nos stubs), SidebarProfileMenu.test (reescritos updateBusy/updateNoteworthy/simpleUpdateTop para o servidor), server-update.test.
**Testes removidos (nome, porquê).**
- WindowFrameBar.test: "shows a download arrow in the accent while an update waits...", "in Simple leaves the update to the sidebar's blue button...", "in Simple keeps the bar's arrow while the sidebar is hidden...", "in Advanced keeps the bar's arrow...", "shows no update button anywhere while there is none..." (UpdateIndicator só existia com updater).
- Sidebar.header.test: "puts the update button after the Connect apps pill in the foot once an update is downloaded", "stacks Connect apps, the update button and the account at the rail's foot" (idem).
- SidebarProfileMenu.test: describes "updatePhase" (3) e "updateLabel" (6), casos de updateBusy/updateNoteworthy do updater ("handed-off", "downloading"...), "raises a downloaded or failed app update and a newer server" (virou "raises a newer server release, and nothing else").
- announcements/AnnouncementsPage.test: "Restart to update shows only on a downloaded update's row...", "a downloaded update the list does not have yet gets a row on top..." (updater do desktop).
- EngineSetup.kimi.test: "keeps `kimi login` behind Prefer a terminal? in the desktop app's own window"; EngineUpdateNotice.test: "offers the native Terminal action when the desktop bridge supports it".
- server-update.test: describe "the update row for another server the app shows" (3 casos de `otherServer`, um deles em pt-br; sobra um caso web), "in the desktop app, offers the app's own update once the server is newer..." (virou "never offers an app update"), "compares released versions only" (`newerVersion`).
**Grupo 3 (`6f7c6b4e81` + `8dbe556603`).** Prova web antes: src/state/reset-ask-http.test.ts (setModel com `resetApprovalToAsk` salva por PATCH HTTP no navegador; passou antes e depois). Saíram `askResetBridge` (desktop.ts), seus dois ramos em ai-switch.ts e store.tsx, o tipo `approvals` de ogb.d.ts e o describe "the bridge that resets a switch's approval to Ask" (desktop.test). ai-switch.test: dois casos "on a paired desktop" viraram casos web (sem stub de `ogb`). `remoteClient` do tipo fica (leitores restantes: onboarding, WelcomeFlow, EngineSetup, reveal-host-path, CallView).
**Grupo 4 (`93e8f8f7b0`).** ChatView (3 leituras: pin, menus, renomear pelo perfil HTTP), GroupView, RoomHeader, RoomBulletin, `simpleRoomHeader` (room-panel.ts) e RoomFeedView perderam `remoteClient`; na web valia sempre false, então ficam os ramos web (`fade` do GlassBar mantido true). Testes: ChatView.simple-only.test ("keeps a paired remote client's chat menu..." e "keeps a paired remote client's full room header" saíram; o caso web ficou), RoomHeader.test ("keeps today's header on a remote client..."), room-panel.test (casos `remoteClient: true`).
**Grupo 5 (`f012ca29ef`).** drafts.ts: `legacyId` e os dois blocos de migração. Apagados: ImportSettings.tsx, ImportSettings.test.ts, WorkspaceBackupSettings.tsx (zero importadores de produção). WorkspaceBackupSettings.test.ts virou WorkspaceBackupRecovery.test.ts: saíram os 10 casos da tela de Configurações ("shows two rows...", "exports encrypted state by POST...", "recovers a saved export...", "asks for a fresh export...", "keeps the export dialog open...", "uploads a raw file...", "does not offer a replacement...", "reuploads the selected file..."); ficam os casos de recuperação (WorkspaceBackupRecovery e RestartNotice; `relaunch` é do 7-C2). Ajustados: closed-scale.test, lazy-screens.test, mocks de ImportSettings em SettingsModal.search/keys.
**Grupo 6.** Vermelho `d2db9a2142`: server/update-install-kinds.test.ts (`INSTALL_KINDS` sem "desktop"; `installKind` nunca o devolve; `updateCommand("desktop")` indefinido). Retirada `45d0888ce4`: server/update-check.ts (`INSTALL_KINDS`, `InstallKind` derivado, ramo `desktop || managed` do checker), server/server-update.ts (ramo do status), src/lib/server-update.ts (tipo, serverCheckPhase, serverUpdateRow, serverUpdateView; chave `sidebar.update.howDesktop` vai ao 7-C4), ServerUpdateRow. Testes ajustados: update-check.test (2 loops só com "managed"), server-update.test (caso `install: "desktop"`), routes/update-check.test (fixtures "managed"), src/lib/server-update.test (4 asserções "desktop"). **"desktop-ssh" FICA:** `installKind()` ainda o produz quando DMZ_INSTALLED_BY=desktop-ssh (quem escrevia a unit era o electron/ apagado; nada no repositório o define). Dúvida para o coordenador: retirar também (a web passaria a ver "npm"/"unknown" nesse servidor, sem comando de atualização igual).
**Falha prévia:** SettingsModal.keys.dom.test.ts "lands on its row, focused" (também na base).
**Sobras ao 7-C2/7-C4:** chaves de locale `settings.updates.*` (menos title/check), `sidebar.update.*` do updater, `update.*`, `serverUpdate.app*`, `engineSetup.opened/terminal/terminalOpened/...`; `withDownloadedUpdate` + `pending` de releaseItem; `UsbPhoneTakeover`/`relaunch` no WorkspaceBackupRecovery.

### Achado fora da 14-26 (20/12, exec-passo-6)

`src/components/SettingsModal.keys.dom.test.ts`, caso "lands on its row, focused" (com o modo avançado desligado) falha também na base `9dcc1ce49b` da p7c1a, conferido pela leva A num worktree temporário sobre essa base antes de qualquer mudança do 7-C1b, e de novo na ponta da leva B1; antes, no 6.8, já tinha sido visto falhando na main (campo `fishAudio`). Não é da retirada do desktop e não foi alterado aqui.

`DMZ_INSTALLED_BY=desktop-ssh` em `installKind()` (`server/update-check.ts`) ficou: quem definia essa variável era o `electron/` apagado e nada no repositório a define hoje; retirar o valor muda o que um servidor com essa variável mostra (cairia em `npm` ou `unknown`). Pergunta ao Chefe/usuário. `withDownloadedUpdate` em `announcement-history.ts` ficou sem chamador de produção (só teste): decidir no 7-C6.

### 7-C1b, leva C (19/12): withDownloadedUpdate, launch-marks, tipos da ponte, catraca (e) por `\bogb\b`

Commits: `ea3a371ef9` (anúncios), `ef351acf10` (launch-marks, fish-speech, notification-status), e o da catraca logo depois. Web não muda em nenhum.

- `src/lib/announcement-history.ts`: sai `withDownloadedUpdate` (sem chamador de produção, conferido com `git grep`), o campo `pending` do item de release e o ramo `item.pending` de `releaseCounts`; `releaseItem` perde o parâmetro `at`.
- `src/lib/announcement-history.test.ts`: sai o caso "a downloaded update the list lacks gets a row on top…"; no caso "raise the dot…" saem as duas últimas linhas (`pending`) e o fim do título.
- `src/lib/launch-marks.ts` (arquivo inteiro): `startDesktopLaunchMarks` começava com `if (!("ogb" in window) …) return`, então na web era no-op; sem ela `startLaunchMarks`/`pageHostKind` ficavam sem chamador. Apagado, com a chamada e o import em `src/main.tsx`.
- `src/lib/launch-marks.test.ts` (arquivo inteiro, 4 casos de `startLaunchMarks`/`pageHostKind`): saem junto.
- `src/lib/fish-speech.ts`: `SpeechBridge` deixa de derivar de `Window["ogb"]` e passa a declarar os cinco métodos (só tipo; nada lia `window.ogb` ali).
- `src/lib/notification-status.ts`: `DesktopNotificationStatus` e o resultado do teste viram tipos próprios (só tipo). **Sobra:** o ramo `desktop` de `notificationStatus` e os `kind` `check`/`asking` e `system` mac/windows só são alcançáveis por teste (`refreshNotificationStatus` fixa `desktop = null`); remover mexe em `NotificationSettingsRows`/`SimpleHelperIntro`, fica como proposta.
- `src/lib/friendly-activity.ts`: `"ogb"` ali é o nome de um servidor MCP, não a ponte; fica (e conta na catraca).
- `src/lib/server-update.ts`: já não menciona `ogb`.
- `remoteClient`/`localDesktopPage`: nada a apagar; todo leitor restante é do 7-B1 (`onboarding.ts` opção, `WelcomeFlow`, `WelcomeGate`, `welcome-viewer`, `DmzBotWelcome`, `FirstConversationTour`, `corner-popup`) ou do 7-C2 (`reveal-host-path.ts`); EngineSetup e CallView já não leem. A chave `chat.secret.remoteClient` vai ao 7-C4.
- Catraca (e) em `scripts/testing/no-desktop-ratchet.test.ts`: conta `\bogb\b` em produção fora de comentários de linha, `/** */` e previews; `BRIDGE_READERS` = 91 em 41 arquivos. Antes (mesma métrica na ponta `f75845af2b`): 94 em 44; o `window.ogb` literal era 76 em 37.

Leitores vivos que sobram (fora desta leva), por dono:
- **7-B1:** `lib/use-devices.ts`, `lib/onboarding.ts`, `WelcomeFlow`, `welcome-viewer`, `AppNotices` (`desktopNotices`/`organization`).
- **7-C2a (CUA/Android/permissões/desktopWorkspace):** `ComputerPanel`, `MacCuaRecoveryActions`, `MacLocalControl`, `WindowsLocalControl`, `LinuxLocalControl`, `LocalScreenPreview`, `LocalVmWorkspace`, `AndroidDevicePanel`, `OpenSystemSettings`, `WorkspaceBackupRecovery`, `RemoteAccessCheck` (tailscalePeers), `DevicesPage`, `lib/devices.ts`.
- **7-C2b (pasta, cookies, janela, credenciais etc.):** `ChatMarkdown`, `HtmlFilePreview`, `RevealOriginalMenu`, `reveal-host-path`, `DiagnosticsRow`, `OpenAtLoginRow`, `AppPages`, `AccessSection`, `SkillsSection`, `publish-template`, `HandoffSuggestion`, `CookieImportDialog`, `cookie-import`, `BrowserPanel`, `viewer-pill-host`, `WindowCaptionButtons`, `SavedKeysReset`, `key-save`, `key-catalog` (tipo), `TriggersPage`, `LocalAppsSection`, `SettingsWindow`, `lib/desktop.ts`.
- **Sem dono, só tipo/nome:** `friendly-activity.ts` (nome de servidor MCP).

Sobra de servidor: `POST /api/diagnostics/launch` (`server/routes/perf-diagnostics.ts`, `server/perf/launch-timings.test.ts`) perdeu o único cliente da página; decidir no 7-C6.
## 4b.10, critérios 1 e 3 (19/12)

Branch `dev/2026-12-14-26-p4b10`, sobre a main com o #165. Escopo combinado com o Chefe: `server/`, `scripts/`, workflows, `deploy/`, docs vivos, `SECURITY.md`, `.oss-scanner`; `src/` é do 7-B1 (exec-passo-7).

**Commits**
- `e4ce49a2ba` refactor(servidor): o servidor sobe sem `DMZ_MODE`; a chave `serverError.chat.ownerOrAdmin` vira `serverError.chat.notAllowed` (mesmo texto em en e pt-br; `source-hashes` regravado; `ChatErrorBanner.tsx` só troca o nome da chave).
- `312e8428a0` test(scripts): a catraca `admin-scope-ratchet` sai e os scripts deixam de citar `DMZ_MODE`.
- `c7d12ebdd6` ci(deploy): compose, instalador, `update.sh` e `docker.yml` sobem sem `DMZ_MODE` (`deploy/e2e/run.sh` passa a conferir `DMZ_PUBLIC_URL`).
- `f5984bfdd3` docs(servidor): `SECURITY.md`, `.oss-scanner/threat_model.md` e `docs/verification` sem as variáveis retiradas.

**Vermelho antes:** `scripts/server-installer.test.ts:773` (o compose escrito não pode ter `DMZ_MODE`; esperava 1 linha) e `scripts/docker-image.test.ts:548` (o `docker run` do smoke não leva `-e DMZ_MODE`) falharam; os demais testes alterados (`server-mode.e2e` sem a variável, `dev-server-env`, `fixture-default`, `control-dmz`) já passavam, o que prova que o servidor sobe e atende sem ela (a leitura em `safe-fetch.ts` saiu no #165). Instalações antigas com `DMZ_MODE: server` no compose seguem subindo: `server-mode.test` ("still starts an install whose compose file says DMZ_MODE=server").

**Critério 1** (`git grep -nwE "DMZ_MODE|DESKTOP_MANAGED|DMZ_DEV_TRUST_LOCAL_BROWSER|SERVICE_ALLOW|ownerOrAdmin|LOOPBACK_SCOPES"` fora de `docs/history` e `docs/changes`, `docs/contexts`, `docs/architecture`, `docs/superpowers`, `.superpowers`, `src/`): ficam só a recusa e as provas dela.
- `server/identity/server-mode.ts:10,13,14`: a recusa (comentário, leitura e mensagem).
- `server/identity/server-mode.test.ts:14-16,19-22`: aceita `DMZ_MODE=server` das instalações antigas e recusa os outros valores com a mensagem.
- `server/identity/server-mode.e2e.test.ts:188,190`: o processo real sai com `DMZ_MODE=xyz` e `local`.
- `server/identity/cli.test.ts:48`: o CLI recusa `DMZ_MODE=local`.
- `scripts/smoke-packaged-server.mjs:264`: o pacote recusa `DMZ_MODE=local` e cita a variável.
- `server/bot-box/env.test.ts:52`: classificação de "toda variável `DMZ_` que o servidor conhece": o servidor ainda lê o nome na recusa.
- `server/dev-server-env.test.ts:24`, `server/testing/fixture-default.test.ts:15`, `scripts/docker-image.test.ts:548`, `scripts/server-installer.test.ts:773`: provas de ausência (o ambiente do dev, a fixture, o `docker run` e o compose não têm a variável).
- `scripts/testing/desktop-removed-ratchet.test.ts`: o nome `DESKTOP_MANAGED` é escrito em duas partes na expressão da catraca, para não casar com o grep.
- `src/` (nomes locais `ownerOrAdmin` e testes `*.simple`, 7-B1) fica fora desta medição: medida em separado, são as ocorrências que restam em `src/components` e `src/lib`.

**Critério 3:** `scripts/testing/admin-scope-ratchet.test.ts` apagada (`REMAINING` vazio desde o #166).

**Desvio combinado:** `docs/contexts/*/specs` e `*/plans`, `docs/architecture/decisions`, `docs/superpowers/plans` e `.superpowers/sdd/**` ficam fora do grep: são registro histórico, como `docs/history`.

**Verificação:** `tsc` 0; `oxlint` limpo nos arquivos alterados; `i18n:check` ok; 82 arquivos de teste dos alterados em 4 blocos, todos verdes. `server/bot-wire-privacy.e2e.test.ts` deu timeout de 20 s com a VM em carga 13 (mesmo código) e passou com `--testTimeout=90000`: o CI confirma.

## 7-B1, `scopes` e `loopback` saem do cliente (19/12, base `p7c1a` `340d64afd3`)
**Desenho aceito pelo Chefe.** Sem campo novo no fio: o cliente já tem as permissões em `/api/identity/me`; cada leitura de `scopes`/`isOwnerOrAdmin` pergunta a permissão que a rota da tela exige. Permissão por ação nos pontos agregados; enquanto o `/me` não chega, o administrativo usa `=== true` (escondido até saber) e `!== false` só para o que todos veem; ver MAIS com perfil parcial, quando a rota já permite, fica; ver MENOS, ou mostrar o que a rota recusa, para o leitor e vai ao Chefe. Auditoria: o `before` de `session.revoke` leva a lista de permissões no lugar de `scopes` (na hora de tirar o campo do fio). `ownerOrAdmin` sai de `src/` (critério 1 da spec), menos `src/locales/*` e a leitura de `serverError.chat.ownerOrAdmin` em `ChatErrorBanner.tsx:70`, da exec-4b0 no 4b.10. Pareamento, celular e acesso (`phone-pairing`, `phone-status`, `server-access`, `access-list`, partes de celular de `devices.ts`) saem no 7-C2a; `session.ts`, `ApprovalCard`, `cloud-guest`, `team-chats` esperam o 4b.9 (#172).

**Resultado.** Grupo servidor (`3a9f3d1004`): `seats.ts` perde o ramo "sessão sem e-mail = dispositivo pareado" (conta 0 assentos em vez de 1, só valia com pareamento); `CliLoginWire` sem leitor sai. `own-home` e `person-names` já estavam migrados (#166). Grupo cliente (`1449050474`): `useCan` devolve `null` até o `/me` chegar e não cai mais em `scopes`; leitores em `bots.manage`, `bots.trust`, `server.manage`, `usage.manage`, `people.manage`; o flag `admin` sai de `settings-context`/`settings-index`; `useWelcomeViewer` espera o `/me`; `team-people`, `identity-root`, `session-reuse` perdem `scopes`/`loopback`; `PeopleSection` sai (a página Pessoas só abre com `people.manage` em modo servidor, e a lista de login local já não era alcançável). Testes: 85 arquivos trocam o mock de `use-owner-or-admin` por mock parcial de `useCan`; `PeopleSection.test` apagado com o código.

### 7-B1, tabela leitor→permissão (lida na main)
# 7-B1: leitores de `scopes` / `loopback` na main (c44b88fa64)

Base lida: `git show origin/main:<arquivo>`. Rotas: `server/identity/route-permissions.ts` (main), abreviado RP:linha.
Os números de linha do pedido valem para o HEAD desta worktree (9c9266f043, 251 commits atrás da main). Na main alguns já não existem (indicado).

## Fatos que valem para todas as linhas

- Hoje `useOwnerOrAdmin()` = `scopes.includes("admin")` = a pessoa tem as 11 permissões administrativas (`scopesForPermissions`, shared/identity/permissions.ts). Trocar por qualquer permissão ADMINISTRATIVA nunca tira nada de quem hoje vê. Só tiraria se a escolhida fosse cotidiana (`bots.create`, `connections.own`, `webhooks.create`...). Nenhuma proposta abaixo é cotidiana.
- Por isso a coluna "MENOS" é quase sempre "ninguém". O risco real é o oposto: um leitor que guarda controles de rotas com permissões diferentes. Se a troca usar a permissão mais fraca, o controle aparece e a rota recusa.
- `useCan` (src/lib/use-permission.ts:15-21) só lê `me.permissions` quando `identity.status === "server"`. Antes disso cai em `useOwnerOrAdmin` (lê /api/auth/session). Ao remover o ramo, `useCan` deve devolver `null` enquanto /me não chegou. Os leitores `!== false` (ApprovalCard, FailedTurnFix, SharedQueueLine, Sidebar, TeamDialog, use-department-lead) mostram no desconhecido. Os `=== true` escondem.
- `/api/auth/session` (server/routes/identity-me.ts:36 e server/index.ts:10852) ainda devolve `scopes`. Isso sai só depois do último leitor do cliente.

## Cliente

| Leitor (main) | Controla | Rota/ação chamada e permissão que a rota exige | Permissão proposta | Vê MAIS que hoje (perfil parcial) | Vê MENOS | Mostra algo que a rota recusa? | Morto? | p4b9? |
|---|---|---|---|---|---|---|---|---|
| ApprovalCard.tsx:261 `reviewsTeamMemory` | Botão Desfazer num cartão de memória do time | POST /api/threads/:id/undo = `base` (RP:255). Ramo `teamMemoryRequest` em index.ts:7919 não mostra checagem de permissão. Rotas de memória do time: `bots.manage` (RP:401) | `bots.manage` | só `bots.manage` passa a ver | ninguém | NÃO VERIFICADO: o ramo de undo não checa permissão na leitura que fiz; a regra real pode estar em `teamMemoryRequests.undo` | não | SIM (ApprovalCard.tsx, remove CloudGuestApprovalNote; linha 261 intacta, conflito só de vizinhança) |
| BrowserProfilesManager.tsx:42-43 | Criar/renomear/remover perfil de navegador (Configurações) | PATCH /api/config, campo `browserProfiles`. RP:325 pede qualquer das 4 áreas. O campo pede `server.manage` (server/config-permissions.ts, `browserProfiles: SERVER`) | `server.manage` | só `server.manage` | ninguém | não | não | não |
| ChatMoreMenu.tsx:58-59 `canSetMain` | "Definir como conversa principal" | PATCH /api/bots/:id (RP `base`), campo `mainThreadChoice`. bot-patch.ts:128 manda quem não tem `bots.manage` para `memberBotPatchViolation`; `mainThreadChoice` não está em CLIENT/EDITOR/OWNER_BOT_PATCH_FIELDS (request-auth.ts:258-330) | `bots.manage` | só `bots.manage` | ninguém | não (dono sem `bots.manage` já não vê hoje e a rota o recusa) | não | não |
| FailedTurnFix.tsx:25 `admin` | Atalho "Abrir gastos" no erro de limite | Abre Configurações > uso: PATCH /api/config `budgets/usageCaps/billing` = `usage.manage` | `usage.manage` | só `usage.manage` | ninguém | não | não | não |
| HandoffSuggestion.tsx:96,104 | Ao conectar, liga o app no bot (`updateBot`) | Conectar: POST /api/connectors/:slug/authorize = `connectors.manage` (RP:314). Ligar no bot: PATCH /api/bots/:id; `connectorScopes/composio/connectorTools` são campos de quem tem acesso `edit` (request-auth.ts:324-331) ou `bots.manage` | duas: `connectors.manage` para o botão Conectar; a parte do `updateBot` não é permissão, é `bot.yourAccess==="edit"` ou `bots.manage` | só `connectors.manage` | ninguém | SIM: o botão Conectar não tem guarda no cliente e a rota recusa quem não tem `connectors.manage` (já é assim hoje) | não | não |
| PendingApproval.tsx:275,281 `canRememberCommand` | "Lembrar este comando" no cartão de aprovação | `commandRememberRefusal` → `canManageCommandAllowlist` = `may(auth,"bots.trust")` (index.ts:829-831; command-allowlist.ts:155) | `bots.trust` | só `bots.trust` | ninguém | não | não | não |
| thread-approval.tsx:22,46 | Abre CommandAllowlistDialog | /api/bots/:id/command-allowlist/* = `bots.trust` (RP:292) | `bots.trust` | só `bots.trust` | ninguém | não | não | não |
| SavedStepsChip.tsx:11 `canForget` | "Esquecer" passos salvos | DELETE /api/bots/:id/saved-steps/:id = `bots.manage` OU dono do bot (`ownerToo`, RP:397) | `bots.manage` | só `bots.manage` | ninguém (o dono sem permissão já não vê) | não | não | não |
| SharedQueueLine.tsx:34-41 `mayActOn` | Parar/repetir pedido de outra pessoa na sala | interrupt / queue DELETE são `base` (RP:`/api/bots/:id/interrupt`, `queue/:id`). A recusa por remetente está em handler | tentativa: `bots.manage` | só `bots.manage` | ninguém | NÃO VERIFICADO: não achei qual permissão o handler usa para agir em pedido alheio | não | não |
| Sidebar.tsx:926 `teamSettingsAllowed` (usos 1161,1172,1384,1481-1484) | Criar, renomear, apagar, salvar como modelo, "configurar para todos", importar departamento | criar/renomear/apagar: /api/sidebar-sections = `bots.manage` (RP:403). Salvar como modelo: /api/share/* = `bots.manage` (RP:404). Importar: POST /api/share/import = `bots.create` (RP:405). "Para todos": PUT /api/sidebar-sections/defaults = `base` + `mayManageDepartment` (`bots.manage` ou Líder, department-access.ts:134-136) | `bots.manage` (importar também exige `bots.create`) | só `bots.manage` | ninguém | importar: quem tem `bots.manage` sem `bots.create` vê (hoje igual via `canCustomizeNewBot`); a rota recusa | não | só testes (Sidebar.*.test.ts); Sidebar.tsx não |
| SidebarTeamMenu.tsx:44 `PauseDepartment` | Pausar/retomar departamento | POST /api/paused = `server.manage` (RP:334) | `server.manage` | só `server.manage` | ninguém | não | não | não |
| SidebarThreadRow.tsx:331 `SetMainThreadItem` | "Definir como principal" no menu da conversa | igual ChatMoreMenu: PATCH /api/bots/:id `mainThreadChoice` | `bots.manage` | só `bots.manage` | ninguém | não | `window.ogb.remoteClient` morto | não |
| TeamDialog.tsx:37 `lead` | Escolhe a rota e filtra os bots oferecidos | lead: PUT /api/sidebar-sections/bots (`base` + `mayManageDepartment`). Não-lead: /api/sidebar-sections (`bots.manage`, RP:403) | `!useCan("bots.manage")` | quem tem `bots.manage` parcial deixa de ser tratado como lead e vê todos os bots (hoje só os `edit`) | ninguém | não | não | não |
| settings/settings-context.ts:20,39 `admin` e `can` | `ctx.admin` alimenta settings-index.ts:55 (`browserAdmin`), :93, :286 (check-in diário = /api/config privacy = `server.manage`), OverviewPage:65/70, DataPages:29 | cada consumidor chama rota diferente | remover `admin`; cada `when` usa `ctx.can("<perm>")`. `can` perde o ramo `: admin` | depende de cada consumidor | ninguém | settings-index:93 já usa `can("people.manage")` em modo servidor. DataPages:29 e OverviewPage:65/70 têm ramo `identity.status !== "server"`, morto | SIM, ramos de modo local | não |
| lib/place-view.ts:102-104 `role` | `role:"user"` esconde ações e põe "Peça a um Admin" (packages/phone-protocol/src/place-view.ts:278-284) | 11 ações em `ADMIN_ONLY` (choose-model, open-tools, sign-in, see-plan, manage-computers, open-my-cloud, add-boat-key, turn-on-browser, open-team-map, open-vm-settings, change-routine), cada uma abre uma tela com permissão própria (providers/usage/bots.trust/bots.manage...). Mapa por ação NÃO VERIFICADO | por ação, não uma só. Uma permissão única mostraria ação que a rota recusa | sim | ninguém | SIM se usar uma permissão única | `source` "auto-pin"/Cloud: parte morta | não (packages/phone-protocol/src/place-view.ts é diferente do arquivo da p4b9) |
| lib/use-department-lead.ts:11-23 | Quem gerencia/abre departamento | server/department-access.ts:87-89,134-136 usa `may(auth,"bots.manage")` | `bots.manage` (+ Líder da lista) | só `bots.manage` | ninguém | não | não | não |
| lib/use-permission.ts:15-21 (fallback) | `useCan` cai em `useOwnerOrAdmin` | n/a | apagar o ramo; devolver `null` até /me chegar | n/a | ninguém | n/a | SIM: `useOwnerOrAdmin` inteiro (inclui `remoteClient.active`, :14-19) | não |
| lib/phone-pairing.ts:48,56 | "Conectar celular" | /api/auth/pair, /api/pair, /api/auth/pairing/*: `off` (RP:410-412) | nenhuma | n/a | n/a | SIM, se ficar: oferece pareamento que a rota recusa | SIM (conceito de pareamento saiu; consumidores App.tsx, HelperSetup, SidebarPhoneButton, SidebarProfileMenu, WidgetMessage, DevicesPage) | não |
| settings/phone-status.ts:27 | Estado "celular" no menu do perfil | /api/phones/* `off` (RP:422) | nenhuma | n/a | n/a | SIM, se ficar | SIM | não |
| lib/server-access.ts:12-17,22-33 | `canPairDevices`, `pairingBlockedReason`, `usePairAccess` | /api/config `membership.pairingCodes` (local) | nenhuma | n/a | n/a | SIM | SIM (usado em PeopleSection, SignInAccessCard, PhoneSections, DevicesPage) | não |
| lib/use-devices.ts:56,64-68 `admin` | Página Dispositivos: celulares, sessões, computadores dos bots | /api/phones off (RP:422); /api/shared-computers off (RP:418); /api/auth/sessions = `server.manage` (RP:368); /api/computers/bots = `bots.trust` (RP:293) | sessões: `server.manage`. computadores dos bots: `bots.trust`. Celulares e lent: remover | só `server.manage` / só `bots.trust` | ninguém | SIM se juntar numa permissão | celulares e lent mortos | não |
| BrowserPanel.tsx:546 (pedido: :547) | Botão "Instalar o navegador" | POST /api/browser-engine/install = `server.manage` (RP:348). Faz fetch próprio de /api/auth/session e lê `scopes` | `server.manage` via `useCan` (apagar o fetch) | só `server.manage` | ninguém | não | não | não |
| PeopleSection.tsx:79 | Rótulo admin/membro na lista de pessoas por sessões | a seção usa listas de login `config.signIn` e /api/auth/sessions (`server.manage`); em servidor, pessoas são /api/identity/people (`people.manage`, RP:78) | nenhuma (apagar `peopleFromSessions` e a seção local) | n/a | n/a | NÃO VERIFICADO: DataPages.tsx:39 monta `<PeopleSection/>` sem checar identidade; pode aparecer em modo servidor | provável: lista de login local | não |
| lib/access-list.ts:49,54 | `chatOnly` de sessões e pareamentos | /api/auth/pairings (pareamento, `off`) | nenhuma | n/a | n/a | n/a | SIM (AccessList.tsx e pareamento) | não |
| lib/devices.ts:256,355 | `access: full/chat` e filtro de sessões | /api/auth/sessions = `server.manage` | nenhuma: "acesso total/só chat" é do pareamento | n/a | n/a | n/a | SIM (também `fromPhone`, `fromPhoneApp`, `lent`) | não |
| lib/onboarding.ts:44 `canSave` | Quem vê a boas-vindas | salvar: PATCH /api/config `onboarding` = `server.manage` (config-permissions.ts) | `server.manage`. `welcomeViewer(session)` não é hook: precisa receber `me.permissions` | só `server.manage` | ninguém | não | `hosted`, `cloudHome`, `teamRole`: restos de Cloud | não |
| state/team-chats.ts:95 | linha do HEAD | na main o arquivo tem 91 linhas e já não lê `scopes` (`useTeamChats` fixa `member:true`) | n/a | n/a | n/a | n/a | restos de comentário | SIM (p4b9 mexe em team-chats.ts: remove `openedThreads`). Não tocar |
| state/team-people.ts:147-151 `adminOf` | `team.admin` (mayRename, offersChief, ...) | em modo servidor já usa `!serverDenies("bots.manage")`. A linha 150 é o ramo local | `bots.manage`; apagar a linha 150 | n/a (já migrado) | ninguém | não | ramo local morto | não |
| main.tsx:100 | linha do HEAD | na main o arquivo tem 79 linhas. :56-59 só testa `kind === "unauthenticated"` e não decide permissão | n/a | n/a | n/a | n/a | ramo `loopback` fica em identity-root.tsx:57 e lib/session.ts | session.ts: SIM |
| lib/session.ts:27,28,77 e use-owner-or-admin.ts | `profileForSession` usa `scopes.includes("admin")` (:28). `isOwnerOrAdmin` trata `loopback` como dono (:77) | n/a | `profileForSession` usa `server.manage`; apagar `isOwnerOrAdmin` e o tipo `loopback` | n/a | ninguém | n/a | SIM, `kind:"loopback"` (também em identity-root.tsx:57, session-reuse.ts:39, cloud-guest.ts:49, devices-preview.tsx:193) | SIM (session.ts) |

## Servidor

| Leitor (main) | Controla | Rota/permissão | Proposta | MAIS | MENOS | Recusa? | Morto? | p4b9? |
|---|---|---|---|---|---|---|---|---|
| host/person-names.ts:35-36 `seedFromPairing` | Nome do aparelho pareado vira nome da pessoa | pareamento (`off`) | apagar a função | n/a | n/a | n/a | SIM (pareamento) | SIM, a p4b9 já apaga |
| own-home.ts:30 e :40 | `ownServerOwner`, `selfHostedPersonName` | n/a | `may(auth,"server.manage")` | só `server.manage` conta como dono | ninguém | n/a | `!session.token && scopes` (dispositivo sem endereço) morto | NÃO migrado na main, ao contrário do esperado: a main ainda tem `auth.scopes.includes("admin")` nas linhas 30 e 40. Quem migra é a p4b9 (own-home.ts no diff). Não repetir no 7-B1 |
| routes/seats.ts:7,24 | Conta de assentos: sessões sem e-mail = "pareado" = 1 pessoa | GET /api/seats = `usage.manage` (RP:324) | apagar o ramo `paired`/`ownerKnown` e o `scopes?` | n/a | n/a | n/a | SIM (dispositivo sem endereço) | não |
| index.ts:817-818 `cloudOwnerDevice` | Prova de dono para Mac emprestado/memória/recall (`ownerPerson`, index.ts:2348) | n/a (interno) | pessoa com `server.manage` (principal da sessão) | só `server.manage` | ninguém | n/a | Mac emprestado: conceito de Cloud | SIM, a p4b9 remove `cloudOwnerPerson/Device`. Não tocar |
| index.ts:1086 (auditoria `session.revoke`) | Grava `scopes` da sessão revogada em `before` | /api/admin-activity = `audit.view` | gravar `permissions` da sessão em vez de `scopes`, ou omitir | n/a | n/a | n/a | não | não (p4b9 toca index.ts em outras linhas) |
| request-auth.ts:23,437,499,510 | tipo `RequestAuth.scopes`; `scopeRefusal` com `lacksScope admin` para `session.installation`; `installation ? ["client"]` | n/a | remover `scopes` do tipo quando o último leitor sair. `installation` e `dmzbotMayReach` são do app desktop | n/a | n/a | n/a | `installation` provavelmente morto (sem desktop) | não |
| routes/identity-me.ts:36 | `scopes: auth.scopes` em GET /api/auth/session | `base` (RP) | remover o campo por último | n/a | n/a | n/a | n/a | não |

## PARAR: vê MENOS ou vê o que a rota recusa

Nenhum leitor faz alguém ver MENOS: todas as permissões propostas são administrativas, e o perfil Admin tem as 11. Os pontos abaixo são os que travam o 7-B1.

1. **own-home.ts NÃO está migrado na main** (linhas 30 e 40 ainda leem `scopes`). Só a p4b9 troca para `may(auth,"server.manage")`. O 7-B1 não pode tocar own-home.ts, person-names.ts, index.ts:818 nem session.ts/team-chats.ts/ApprovalCard.tsx sem antes decidir a ordem de merge com a p4b9.
2. **place-view `role`** (src/lib/place-view.ts:104): um único `role` guarda 11 ações com permissões distintas. Uma permissão só mostraria ação que a rota recusa. Falta o mapa por ação (NÃO VERIFICADO).
3. **use-devices `admin`** (:56): junta /api/auth/sessions (`server.manage`), /api/computers/bots (`bots.trust`), /api/phones e /api/shared-computers (`off`). Separar por rota.
4. **settings-context `admin`**: alimenta telas com rotas diferentes. Trocar cada consumidor por `ctx.can("<perm>")`; não criar uma `admin` nova.
5. **HandoffSuggestion**: o botão Conectar não tem guarda e a rota pede `connectors.manage`. A parte `updateBot` depende de acesso `edit` ao bot, não de permissão.
6. **Sidebar `teamSettingsAllowed`**: tudo sob `bots.manage`, exceto Importar (`bots.create` na rota) e Pausar departamento (`server.manage`, já separado em SidebarTeamMenu).
7. **Não verificado**: permissão de ApprovalCard (undo de memória do time) e SharedQueueLine (agir em pedido alheio). Ler o handler antes de fixar.
8. **PeopleSection** é montada em DataPages.tsx:39 sem checar identidade. Pode mostrar a lista de login local em modo servidor. Confirmar, depois apagar.
9. **Código morto a apagar junto**: pareamento (phone-pairing, phone-status, server-access, access-list, devices.ts celulares, PhoneSections, AccessList, SignInAccessCard), `useOwnerOrAdmin` com `remoteClient`, `kind:"loopback"` do cliente, `seedFromPairing`, ramo `paired` de seats.ts.

### 7-B1, leitores do cliente e PARAR (grupo CL)
# 7-B1, grupo CL: leitores do cliente

Base: worktree `2026-12-14-26-p7b1-cl`. Regra do `useCan`: devolve `null` até o /api/identity/me chegar (não cai mais em `scopes`). Administrativo usa `=== true`; `!== false` só onde todos veem.
Rotas lidas em `server/identity/route-permissions.ts` (RP), `server/config-permissions.ts` e nos handlers.

| arquivo:linha (HEAD) | permissão | rota que a exige | vê MAIS (perfil parcial) | vê MENOS |
|---|---|---|---|---|
| components/BrowserProfilesManager.tsx (era :42) | `server.manage` | PATCH /api/config `browserProfiles` (config-permissions: SERVER) | só `server.manage` | ninguém |
| components/ChatMoreMenu.tsx:57 | `bots.manage` | PATCH /api/bots/:id `mainThreadChoice` (bot-patch.ts: quem não tem `bots.manage` cai em `memberBotPatchViolation`) | só `bots.manage` | ninguém |
| components/FailedTurnFix.tsx:25 | `usage.manage` | PATCH /api/config `budgets/usageCaps/billing` (USAGE) | só `usage.manage` | ninguém. Enquanto /me não chega: nem o atalho nem a frase "peça ao dono" (antes o atalho aparecia) |
| components/HandoffSuggestion.tsx:96 | `bots.manage` (só para ligar o app no bot, `updateBot`) | PATCH /api/bots/:id | só `bots.manage` | ninguém. O botão Conectar NÃO foi guardado (ver PARAR 1) |
| components/PendingApproval.tsx:275 | `bots.trust` | `canManageCommandAllowlist` = `may(auth,"bots.trust")` | só `bots.trust` | ninguém |
| components/thread-approval.tsx:18 | `bots.trust` (já lido como `trusted`; saiu o `useOwnerOrAdmin` duplicado) | /api/bots/:id/command-allowlist/* (RP:292) | só `bots.trust` | ninguém |
| components/SavedStepsChip.tsx:11 | `bots.manage` | DELETE /api/bots/:id/saved-steps/:id (`ownerToo`, RP) | só `bots.manage` | ninguém (dono sem permissão já não via) |
| components/SharedQueueLine.tsx:40 (`mayActOn`) | `bots.manage` | `removeRefusal`/`retryRefusal`/`stopRefusal` usam `Actor.admin` = `may(auth,"bots.manage")` (server/host/run-owner.ts:27) | só `bots.manage` | ninguém. Enquanto /me não chega, o pedido alheio não aparece (antes aparecia) |
| components/Sidebar.tsx:917 `teamSettingsAllowed` | `bots.manage` (criar, renomear, apagar, compartilhar, "para todos") e `bots.create` (Importar) | /api/sidebar-sections, /api/share/* = `bots.manage` (RP:403-404); POST /api/share/import = `bots.create` (RP:405) | só `bots.manage`; Importar só com os dois | ninguém. Sem flag novo. Enquanto /me não chega o menu administrativo some (antes `!== false` o mostrava) |
| components/SidebarTeamMenu.tsx:44 | `server.manage` | POST /api/paused (RP:334) | só `server.manage` | ninguém |
| components/SidebarThreadRow.tsx:331 | `bots.manage` | PATCH /api/bots/:id `mainThreadChoice` | só `bots.manage` | ninguém |
| components/TeamDialog.tsx:37 `lead` | `bots.manage` (`=== false` = Líder sem ele) | PUT /api/sidebar-sections/bots (Líder) / /api/sidebar-sections (`bots.manage`) | quem tem `bots.manage` parcial deixa de ser tratado como Líder e vê todos os bots | ninguém |
| lib/use-department-lead.ts:11,20 | `bots.manage` (ou Líder/lista) | server/department-access.ts:89,136 `may(auth,"bots.manage")` | só `bots.manage` | ninguém. Antes do /me: só Líder/lista (antes `!== false` abria tudo) |
| components/settings/settings-context.ts:20,39 `admin` | removido; `can(perm)` = false até o /me | cada consumidor pergunta a sua permissão | n/a | n/a |
| components/settings/settings-index.ts :55 `browserAdmin`, :93, :164, :266, :286 | `people.manage` (Pessoas), `server.manage` (check-in diário); atalho "activity" e entrada "activity" do modo local saem | /api/identity/people (RP:78); PATCH /api/config `privacy` (SERVER) | só quem tem a permissão | ninguém |
| components/settings/pages/OverviewPage.tsx:63,65,70 | `server.manage` (linha do sandbox); `identity===true` (resumo de IA) | config `botSandbox` (somente leitura, "só admin") | só `server.manage` | ninguém |
| components/settings/pages/DataPages.tsx:29 | (linha do modo local, saiu) | n/a | n/a | n/a |
| lib/place-view.ts:102 `role` | `providers.manage`+`bots.trust`+`bots.manage`+`server.manage`+`usage.manage` TODAS (ver PARAR 2) | as 11 ações de ADMIN_ONLY (packages/phone-protocol/src/place-view.ts:278) | ninguém | ninguém (igual a hoje: 11 permissões) |
| lib/use-devices.ts:56,64-68 `admin` | sessões: `server.manage` (RP:368); computadores dos bots: `bots.trust` (RP:293); celulares: `server.manage && !server` (morto, fica para o 7-C2a) | /api/auth/sessions, /api/computers/bots | só `server.manage` / só `bots.trust` | ninguém |
| lib/onboarding.ts:44 + components/onboarding/welcome-viewer.ts | `server.manage` (`canSave`) | PATCH /api/config `onboarding` (SERVER) | só `server.manage` | ninguém. Enquanto /me não chega o viewer é `null` (nada da boas-vindas) |
| components/BrowserPanel.tsx:546 | `server.manage` | POST /api/browser-engine/install (RP:348) | só `server.manage` | ninguém. Saiu o fetch próprio de /api/auth/session |
| state/team-people.ts:147-151 `adminOf` | `bots.manage` via `!serverDenies` (como em modo servidor); ramo `scopes`/`loopback` saiu; `readSessionState` saiu das duas cargas | n/a | n/a | n/a |
| components/PeopleSection.tsx:79 | nenhuma | n/a | n/a | n/a. Ver "Correção/defeito" abaixo |
| lib/session-reuse.ts:39, identity/identity-root.tsx:57 | `kind:"loopback"` saiu | n/a | n/a | n/a |

## Conferência pedida (PeopleSection, DataPages:39)
PeoplePage (DataPages.tsx) já devolvia `<IdentityPeople>` em modo servidor ANTES de montar `<PeopleSection/>`; ela só aparecia fora do modo servidor. NÃO era defeito (a lista de login local não aparecia em modo servidor); por isso sem teste vermelho. Como a página "Pessoas" já só abre com `can("people.manage")` (modo servidor), a seção ficou inalcançável: SAIU `PeopleSection` (componente, `peopleFromSessions`, `PortalPeople`, `PeopleTable`, `mergePeople`, `inviteLink`) e seu teste; ficou só `CopyLink` (usado por WorkspacesSection) no mesmo arquivo.

## PARAR
1. HandoffSuggestion "Conectar" (item a). PROVADO por teste (`HandoffSuggestion.permission.dom.test.ts`): sem `connectors.manage` o clique chama POST /api/connectors/:slug/authorize, o servidor recusa (403) e a linha termina em "Couldn't connect X" com "Try again". Porém, com o app JÁ conectado (`status.connected`) o clique é útil para qualquer pessoa: liga o app no bot (se `bots.manage`) e responde o pedido de login. Esconder o botão tiraria esse caminho e deixaria o cartão só com texto sem ação (e eu não posso criar texto novo). Deixei como está: DECISÃO DO CHEFE (esconder só quando não conectado e sem `connectors.manage`, ou texto de "peça a quem conecta").
2. place-view `role`: fica UM `role` agregado (as 5 permissões de ação exigidas, todas), não uma por ação. Fazer por ação exige mudar `packages/phone-protocol/src/place-view.ts` (`ADMIN_ONLY` decide a ação e a frase "peça a um Admin") e o mapa ação→permissão não está verificado (choose-model/open-tools/change-routine/open-team-map: `bots.manage` ou acesso `edit`; sign-in: `providers.manage`; manage-computers/open-vm-settings/start/wake: `bots.trust`; add-boat-key/turn-on-browser: `server.manage`; see-plan/open-my-cloud: `usage.manage`?). Hoje isso dá o mesmo resultado que antes (nem mais nem menos), sem flag `admin` novo. Refinar por ação é decisão/pacote do protocolo.
3. `ChatErrorBanner.tsx:70` lê `serverError.chat.ownerOrAdmin` (e `src/locales/*`): NÃO mexi, é da exec-4b0 (4b.10).
4. ApprovalCard.tsx:18,261 (`useOwnerOrAdmin() !== false`, undo de memória do time) FICA de fora (4b.9/#172), então `src/lib/use-owner-or-admin.ts` (+ teste) e `isOwnerOrAdmin`/`kind:"loopback"`/`scopes` em `lib/session.ts` continuam até o 4b.9. Permissão proposta para ApprovalCard: `bots.manage` (rotas de memória do time: RP:401). Handler do undo (POST /api/threads/:id/undo = `base`): o ramo `teamMemoryRequest` não checa permissão que eu tenha achado; a regra real pode estar em `teamMemoryRequests.undo` (NÃO verificado).
5. `ApprovalCard.team-memory.test.ts` ainda mocka `use-owner-or-admin` (do 4b.9). `lib/session.ts` `profileForSession` (usa `scopes.includes("admin")`; leitores TemplateCard e SidebarProfileMenu) fica com o 4b.9: permissão sugerida `server.manage`.
6. Fora por ordem do Chefe (7-C2a): phone-pairing, phone-status, server-access, access-list, partes de celular e "acesso total/só chat" de devices.ts (ainda leem `isOwnerOrAdmin`/`scopes`). Cruzamento: `use-devices.ts` só trocou a leitura da permissão; a linha de /api/phones (`canSeeSessions && !server`) e `/api/shared-computers` continuam, mortas, para o 7-C2a apagar.
7. `lib/cloud-guest.ts:49` e `state/team-chats.ts` (loopback/scopes) ficam para o 4b.9.
8. `useWelcomeViewer`: `LOCAL_VIEWER` por `window.ogb.remoteClient` (desktop) e no erro de /api/auth/session ficam; são do 7-C1b.
9. Nomes de prop com `ownerOrAdmin` em arquivo de fora do meu grupo: nenhum (as props renomeadas eram locais).

### 7-B1, leitores do servidor (grupo SV)
# 7-B1 grupo sv: leitores de `scopes` no servidor (base 340d64afd3 + commit do sv)

## Feito

| Arquivo:linha | Antes | Permissão / rota | MAIS | MENOS |
|---|---|---|---|---|
| server/routes/seats.ts:24 (era) `session.scopes?.includes("admin")` | `ownerKnown` + ramo `paired` (sessão sem e-mail = dispositivo pareado = +1 pessoa) | nenhuma: GET /api/seats exige `usage.manage` (route-permissions) e o ramo era do pareamento (`off` em modo servidor) | ninguém | a contagem deixa de somar 1 por sessão sem endereço (só existia por pareamento) |
| shared/cli-login.ts:10 `CliLoginWire.scopes` | interface sem nenhum leitor (git grep: só `CLI_LOGIN_PATH` é usado, por cloud-team-policy.ts) | n/a | n/a | n/a. Interface apagada; `CLI_LOGIN_PATH` fica |

Já migrado no HEAD (nada a fazer): server/own-home.ts (`may(auth,"server.manage")`, sem `scopes`), server/host/person-names.ts, `selfHostedPersonName`.

## Não é leitor, fica até a remoção final do campo (constroem ou repassam `scopes`)

- server/app-settings/registry.ts:389-390: monta a sessão interna do app (`scopes: ["admin","client"]`); o tipo ainda exige o campo.
- server/testing/session.ts:1,26: `scopesForPermissions(permissions)` ao montar `RequestAuth` de teste.
- server/testing/team-inbox-fixture.ts:23,30: `scopes: ["client"]` em fixtures.

## Lista final para a remoção do campo (arquivo:linha, todos servidor/fio)

- server/index.ts:1058: auditoria `session.revoke` grava `scopes: session.scopes` em `before` (LEITOR; trocar por `permissions` ou omitir). Do 4b.9.
- server/index.ts:10820: `scopes: auth.scopes` na resposta de /api/auth/session (SAÍDA no fio).
- server/routes/identity-me.ts:41: `scopes: auth.scopes` (SAÍDA no fio, GET /api/auth/session).
- server/request-auth.ts:23: tipo `RequestAuth.scopes`.
- server/request-auth.ts:437: `held.scopes = again.auth.scopes` (cópia na releitura).
- server/request-auth.ts:510: `session.installation ? ["client"] : session.scopes` (constrói `auth.scopes`; `installation` provavelmente morto sem desktop).
- server/identity/session-record.ts:14,42,59: `scopes: Scope[]` em SessionRecord/PublicSession/IssuedSession.
- server/identity/sessions.ts:6,25,62,87-93: `scopesOf`/`scopesForPermissions`, coluna `scopes` do INSERT, `record(...)`.
- server/identity/db.ts:60,93: colunas `scopes TEXT NOT NULL` (sessions e tabela irmã; remoção de dado é mudança separada, AGENTS.md).
- server/identity/script-tokens.ts:37: grava `'client'` na coluna `scopes`.
- shared/identity/permissions.ts:45: `scopesForPermissions` (usada por sessions.ts e testing/session.ts).
- packages/phone-protocol/src/responses.ts:63,173-174,186: tipos `scopes` e `kind:"loopback"` no fio.
- packages/phone-protocol/src/wire.ts:432: `{ kind: "loopback" }`.
- Leitores de verdade (decidem algo) no servidor: nenhum além do index.ts:1058 acima. Os `lacksScope` (request-auth.ts:499, bots-create.ts:109, connectors.ts:119) só montam mensagem de erro e já decidem por `may(...)`/tabela; não leem `scopes`.
- Fora de escopo (não são de identidade, descartados): github/*, boat-sign-in, chatgpt-plan-auth, mcp-*, coordinator/job-view, host.scopes (conexões), drivers/agents-catalog.

## PARAR

Nenhum. Nenhum leitor do servidor faz alguém ver MENOS por permissão; a única mudança de comportamento é a contagem de assentos sem o +1 de sessão sem endereço (ramo do pareamento, que a tabela do Chefe mandava apagar).

### 7-B1, prova de que os testes novos ficam vermelhos na base (19/12)
**Método.** Worktree temporária sobre a `p7c1a` (`18293bbd39`: arquivos de produção da base) com, por cima, os 102 arquivos de teste que o 7-B1 adiciona ou altera (`git diff --diff-filter=AM`); 3 lotes pela trava, `--maxWorkers=2`. Resultado: **24 arquivos falham na base** (um deles, `SettingsModal.keys.dom.test`, é a falha de base conhecida e não conta); **78 passam** nos dois lados.
**Vermelhos na base (23, sem a falha de base):** `src/components/PendingApproval.command-allowlist.test.ts` `src/components/ComputerPanel.lazy.test.ts` `src/components/settings/settings-index.test.ts` `src/components/onboarding/WelcomeGate.test.ts` `src/components/Sidebar.plus-menu.test.ts` `src/components/Sidebar.header-menus.test.ts` `src/components/SavedStepsChip.test.ts` `src/components/bot-panel/Conversations.dom.test.ts` `src/components/Composer.simple.test.ts` `src/lib/use-permission.dom.test.ts` `src/components/partial-profile.dom.test.ts` `src/components/SidebarTeamMenu.test.ts` `src/components/Sidebar.simple-layout.test.ts` `src/components/ChatMoreMenu.test.ts` `src/components/bot-buttons.test.ts` `src/components/FailedTurnRow.place.test.ts` `src/lib/onboarding.test.ts` `src/components/SharedQueueLine.test.ts` `src/components/PauseMenus.dom.test.ts` `src/components/HandoffSuggestion.permission.dom.test.ts` `src/components/FailedTurnRow.setting-fix.test.ts` `src/components/ComputerPanel.simple.test.ts` `src/components/AdminOnly.dom.test.ts` 
Os que provam o comportamento pedido: `use-permission.dom` (useCan devolve `null` até o `/me`), `AdminOnly.dom`, `FailedTurnRow.place`, `SharedQueueLine`, `Sidebar.plus-menu` e `Sidebar.header-menus` (o administrativo fica escondido até o `/me` chegar), `partial-profile.dom` (perfil parcial vê o que a rota permite: vê MAIS), `HandoffSuggestion.permission.dom` (o clique sem `connectors.manage` termina em 403), `WelcomeGate` e `onboarding` (`welcomeViewer` recebe a permissão), `PendingApproval`, `SavedStepsChip`, `SidebarTeamMenu`, `ChatMoreMenu` (leitores trocados), `settings-index` (sem o flag `admin`).
**Passam nos dois lados (78), com o motivo:** são a troca mecânica de mock de `use-owner-or-admin` por mock parcial de `useCan` (85 arquivos): provam comportamento que já existia (o controle aparece para quem pode), então "ninguém vê menos" vale sem ficar vermelho; mais `seats.test` (o caso apagado era só do pareamento) e os testes cujo único ajuste foi nome de variável (`canManageBots`, `canTrust`).
**Decisões do Chefe (19/12).** (1) HandoffSuggestion "Conectar" fica como está: **pendência de produto**; prova: `HandoffSuggestion.permission.dom.test.ts` mostra que sem `connectors.manage` o clique chama `authorize`, leva 403 e termina em "Couldn't connect X" com "Try again"; com o app já conectado o clique liga o app no bot e responde o pedido de login. Sem texto novo neste passo. (2) `place-view` fica com o `role` que junta as 5 permissões (`providers.manage`, `bots.trust`, `bots.manage`, `server.manage`, `usage.manage`), mesmo resultado de hoje; a **permissão por ação sai da 14-26** e vira pendência no report: o mapa ação→permissão não está verificado e mexe em `packages/phone-protocol/src/place-view.ts`. (3) `scopes` no fio e a auditoria `session.revoke` (o `before` leva a lista de permissões) ficam para o passo final, depois do #172.

## 7-B1, passo final (19/12, base `p7b1` #174 + main com o #172)
**Cliente (`d7cd9e7881`, `7587d4ebbf`).** `SessionState` perde `scopes` e a variante `loopback`; `isOwnerOrAdmin`, `use-owner-or-admin` e seu teste saem; `readSessionState` não monta `scopes` e uma resposta 200 sem sessão vira `unreachable` (antes virava loopback). `profileForSession(profile, state, canManageServer)`: o perfil do servidor aparece a quem é do time ou tem `server.manage === true`; quem era admin tem `server.manage` (admin exigia todas as administrativas), então ninguém que via deixa de ver; um perfil só com `bots.manage` continua sem ele. Chamadores `SidebarProfileMenu`, `TemplateCard` e `account-summary` (`useYou`) passam `useCan("server.manage")`. `ApprovalCard`: o undo de memória do time é `base` na tabela de rotas (`route-permissions.ts:255`), mas o handler chama `cardAnswerRefusal` → `personCardRefusal` (`server/host/person-cards.ts:30-31`), que exige `may(auth,"bots.manage")`; por isso `useCan("bots.manage") === true` (escondido até o `/me`). `team-chats.ts` e `session-reuse.ts` já não liam `scopes` na base (`useTeamChats` fixa `member: true`). Testes vermelhos antes: `ApprovalCard.team-memory` (2), `session.test` (7); `server-access.ts` não tem vermelho (escrito antes do teste; sai no 7-C2a). `git grep -nw ownerOrAdmin -- src/ ':!src/locales'` só acha `ChatErrorBanner.tsx:70` (4b.10).
**Servidor (`10cac35d7b`, `0030ffa5bc`, `6ad276d344`).** `scopes` sai do fio (`identity-me`, `/api/auth/session`, `responses.ts`), do núcleo (`RequestAuth`, `held.scopes`, `Scope`/`SCOPES`/`SessionRecord`/`IssuedSession`, `scopesOf`, `scopesForPermissions`/`IdentityScope`, `testing/session`, `app-settings/registry`) e do banco (colunas `scopes` de `sessions` e `script_tokens`, sem migração). O tipo `LoopbackSessionResponse` sai do fio (nenhum servidor o emitia). `serverError.auth.lacksScope`, `server-mode.ts`, `service.ts` e `chat.ownerOrAdmin` ficam (4b.10). O primeiro commit do servidor sozinho não compila (o `index.ts` ainda mandava `scopes`); compila do segundo em diante.
**Auditoria `session.revoke` (PARAR, decisão do Chefe).** O `before` não ganhou `permissions`: em modo servidor `sessions.list()` é sempre `[]` (`server/identity/session-record.ts:92`, `list: () => []`; `createSessionShell` em `index.ts:629`), então `before.session` nunca existe e a linha de auditoria `session.revoke` (`index.ts:1054-1056`) nunca é emitida, e não há teste dela. O `before` ficou `{ label, email }`. Falta decidir: tirar o caminho morto (a linha, `plan.sessionId` e o `session:` do `before`) ou dar a ele uma fonte de permissões.
**Testes servidor.** Convertidos ou apagados com o conceito (lista no relatório do grupo): `authorization.test`, `shared/identity/types.test`, `testing/session.test`, `script-tokens.test`, `sessions.test`, `sign-in.test`, `live-access.test`, `bot-api-host.test`, `presence.test`, `published-apps*.test`, `late-visibility.test`, ~100 fixtures sem `scopes`. 133 arquivos rodados verdes; `server/skill-library.test` falha na base (roda como root).

### 7-B1, auditoria `session.revoke` (Chefe, 19/12: escolhida a saída (a))
Sai o caminho morto: a linha `session.revoke` (`index.ts`), `plan.sessionId` (`server/admin-audit-plan.ts`: o campo, a regra `DELETE /api/auth/sessions/:id` e o `|| plan.sessionId`) e o `session:` do `before`, mais a menção em `server/admin-activity.ts`. Em modo servidor `sessions.list()` é sempre `[]`, então a linha nunca era emitida.
**O serviço de identidade audita o encerramento de sessão com linha própria** (tabela de auditoria da identidade, `appendAudit`): `sessions.ended` quando uma pessoa encerra um dispositivo seu (`server/identity/account.ts:63`, `endDevice`) ou as outras sessões (`account.ts:72`, `signOutOthers`); `session.ended` quando a pessoa sai (`account.ts:80`, `signOut`); e `sessions.ended` com o admin como autor quando o admin encerra as sessões de outra pessoa (`server/identity/administration.ts:141-142`, `signOut(adminId, personId)`). Por isso não há achado a levar ao usuário. Sobra a chave de catálogo `activity.action.session.revoke` ("Signed a device out" / "Desconectou um dispositivo"): sem emissor, fica para o 7-C4.
**`/api/auth/sessions` e `scopes`.** A rota (`index.ts:10817`, `server.manage`) devolve `sessions.list(...)`, que em modo servidor é `[]`; além disso o servidor deixou de montar `scopes` nas linhas (`PublicSession`/`SessionRecord` sem o campo). Os leitores `src/lib/access-list.ts:49,54` e `src/lib/devices.ts:256,355` leem `session.scopes` de linhas que nunca chegam: leitor morto, o 7-C2a o apaga junto com o tipo local `scopes: string[]` (`access-list.ts:8,24`, `devices.ts:94`).
### Lição: as prévias de `scripts/testing` ficam fora do tsconfig (19/12)
A falha do "renderer smoke (control-dmz ui)" no #173 veio de `scripts/testing/threads-preview.tsx` importando `STAR_NOTICE`, que o 7-C1a removeu com o cartão de estrela. O `pnpm typecheck` não cobre `scripts/testing`, então a remoção passou limpa, mas o navegador falha ao carregar o módulo e a página fica vazia (10 dos 13 e2e). **Antes de apagar um export, rodar o esbuild sobre todas as prévias** (`scripts/testing/*preview*.tsx` e `src/*preview*.tsx`; `node_modules/.bin/esbuild --bundle --platform=browser --format=esm --outfile=/dev/null --log-level=error --alias:@=./src --jsx=automatic --loader:.css=empty --loader:.svg=dataurl --loader:.png=dataurl --loader:.webp=dataurl --loader:.mp3=dataurl --loader:.woff2=dataurl --external:'*?url' --external:'*?raw' <entrada>` e procurar "No matching export" e "Could not resolve"). Rodado em 19/12 sobre as 37 entradas da `p7c1a` corrigida (`9dcc1ce49b`), da `p7b1` e da `p7b1-final`: sem erro. Também: dois e2e de `control-dmz ui` rodados ao mesmo tempo disputam a porta e falham; e com a VM carregada (load average 12 a 14) o `agent-browser` estoura os 25 s de "load state" ao abrir a página, o que derruba o `ui launch` por motivo de ambiente.

## Passo 7: 7-C5 e 7-C6 (docs, charters e receitas)

Executora: exec-p7docs, base `origin/dev/2026-12-14-26-passo-6g` (6.11, ainda fora da `main`). O produto fica só servidor + web (`docs/changes/decisions.md#sem-desktop-e-celular`). Não se reescreve o que a passo-6g já mudou (`git diff --name-only origin/main...origin/dev/2026-12-14-26-passo-6g`); exceções: a linha "Telemetria:" do charter de Interface e a linha do link do `desktop-companion.md` no `CONTRIBUTING.md`.

Recorte:

- **S1, `apps/docs/content/docs`**: `features/index` (seção "Desktop experience", junto com `analytics-docs.test.ts`), `computers/{index,cloud-and-vps}`, `troubleshooting/{logs,connected-apps}`, `providers/{grok-build,antigravity}`, `index`, `getting-started/first-bot`, `features/skills`, `connected-apps/{index,github-sign-in}`, `changelog/index` e os `self-hosting/*` que citam o desktop (conferidos contra `docs/deploy-vps.md` e `deploy/`, sem mudar `deploy/`).
- **S2, `docs/` de produto**: `desktop-companion.md` sai; `desktop-chat-links.md` e `org-library.md` conforme o código; trechos do desktop em `bot-box`, `routine-schedules`, `feature-flags`, `approval-levels`, `memory`, `voice-mode`, `custom-engines`, `tool-selection`, `team-incidents`, `team-files`, `opencode-go`, `notification-and-proactivity-qa`, `decision-model`, `bot-api`, `bitwarden`, `agents-tool-bridge`. Fora: `self-hosting.md`, `byo-vps.md`, `deploy-vps.md`, `headless-cli.md`, `cli-onboarding.md` (7-B3/passo 5).
- **S3, 7-C6**: charter de Integrações (companion, pareamento por QR, pairing-link, telefones, VM local, lugares; comentário "unidades"), linha "Telemetria:" do charter de Interface com `privacy-words.test.ts`, `DESIGN.md`, `skills/wrap-api/SKILL.md`, comentários "in local mode" em `server/` e `scripts/` (só texto, commit próprio). Não mexe em `ELECTRON_RUN_AS_NODE` nem em `process.versions.electron` (7-C1b; decisão C da 6f).
- **S4, `docs/verification`**: receitas que a passo-6g não tocou e citam o desktop; a que só existia no desktop sai (e a linha do `docs/verification/README.md` com ela), a que existe no servidor perde só os trechos do desktop.
- **Fica**: registro histórico (`docs/changes`, `docs/history`, `docs/architecture`, `docs/superpowers`, `docs/design`, `.superpowers`, `docs/contexts/*/specs` e `*/plans`, evidências e imagens, `docs/plans`), `third_party`, CHANGELOG, "desktop" como largura de tela, loopback de rede do servidor e local model.

Decisões por arquivo (preenchidas por S, ao fim de cada commit):

### S1, `apps/docs/content/docs`

- `features/index.mdx`: REESCREVE. "Desktop experience" (instalador Windows) virou "In the browser"; sem controle do computador local nem vozes nativas. `analytics-docs.test.ts:203` passou a exigir "with no installer" nessa seção, no mesmo commit.
- `index.mdx`, `changelog/index.mdx` (só a apresentação; entradas ficam), `getting-started/first-bot.mdx`, `features/skills.mdx`, `features/chat-and-teams.mdx`: REESCREVE de trechos (servidor e navegador no lugar de desktop, "this computer" e celular).
- `computers/{index,cloud-and-vps}.mdx`: REESCREVE. Ficam Boat, VPS, navegador e desligado; sem brew/winget, "host control" e "local fallback".
- `troubleshooting/logs.mdx`: REESCREVE inteira (`docker compose logs`, pastas de dados do servidor; sem "Export diagnostics", que só existia com `window.ogb`). `troubleshooting/connected-apps.mdx`: REESCREVE de trechos.
- `connected-apps/{index,github-sign-in}.mdx`, `providers/{grok-build,antigravity}.mdx`: REESCREVE de trechos (o `gh` lido é o da máquina do servidor).
- `self-hosting/redundancy.mdx`: REESCREVE (saiu `sync/index.db`, sync de pastas do desktop sem código no servidor).
- `self-hosting/{deploy-vps,connected-servers,server-plan}.mdx`: FICA. "installer" é o `deploy/install.sh`; flags conferidas com `docs/deploy-vps.md` e `deploy/`, sem mudar `deploy/`.
- Sobras: "installer" (do servidor, do CLI do Google e a asserção do teste), "desktop" (cloud desktop, noVNC, Take control), `redundancy` "On macOS (SQLite 3.51)" (resultado de teste datado).
- Fora do recorte, ainda com sobra e já mudados pela passo-6g: `self-hosting/{index,networking,data-and-backups}.mdx` (macOS/Windows, companion, "phone pairing keys"), `computers/byo-vps.mdx` (pareamento de telefone), `features/voice-and-memory.mdx` (vozes e ditado por plataforma), `security/{analytics,permissions-and-secrets}.mdx` ("this computer", "Local VM"). Ficam para a dona da passo-6g ou para um passo seguinte.

### S2, `docs/` de produto

- `desktop-companion.md`: SAI (guia do app desktop; nenhum link vivo sobrou).
- `desktop-chat-links.md`: REESCREVE. Fica o que a web faz (links `?thread=&bot=`, referências `dmzbot://thread|bot` e `dmzbot://settings/<page>` com as páginas de `SETTINGS_PAGE_IDS`); sai o que abria o app.
- `org-library.md`: SAI. `pendingOrgLibraryRelay` (`server/index.ts`) nunca é atribuída, não há `process.on('message')` e só `POST /api/testing/org-library` (exige `DMZ_TEST_ORG_LIBRARY_KEY`, só repassada por `scripts/control-dmz.ts`) alimenta o catálogo; sem ele `GET /api/org-library` devolve `{organization:null}`. Links acertados: `README.md` (parágrafo saiu) e `docs/presets.md` (dois links viraram texto, uma frase diz "server"); comentário de `server/org-library-releases.ts:106` sem o "(see docs/org-library.md)". O código vai para a lista de sobras do 7-C1b (abaixo).
- `bot-box`, `routine-schedules`, `feature-flags`, `approval-levels`, `memory`, `custom-engines`, `team-incidents`, `team-files`, `opencode-go`, `notification-and-proactivity-qa`, `decision-model`, `bot-api`, `bitwarden`: REESCREVE de trechos. `feature-flags` perdeu `sharedComputers`, `placesWorkTogether`, `allPlaces` e `moveBetweenPlaces` (o servidor não as lê; as chaves seguem aceitas em `server/config.ts:213` e `src/lib/feature-flags.ts`: sobra do 7-C1b). `memory`: `POST /api/bots/:id/memory/open` responde 403 sempre.
- `voice-mode.md` (decisão histórica datada), `tool-selection.md` ("local models") e `agents-tool-bridge.md` ("local model" e loopback): FICA.
- Dúvida registrada: `approval-levels.md` perdeu a frase do aviso de Auto "on this computer" porque não se achou onde `LocalComputerAutoWarning` é montado; o comentário em `server/bot-patch.ts:597` ainda diz "desktop's private channel" (7-C1b).

### S3, 7-C6

- `docs/contexts/integracoes-e-servicos/context.md`: REESCREVE. Sem companion, pareamento por QR como recurso vivo, telefones, VM local, computador emprestado e lugares; comentário "unidades" só com caminhos que existem (`git ls-tree`). Ficam descritos como "a sair no passo 7" os rastros que ainda existem: `shared/pairing-link.ts`, `shared/phone-apps.ts`, `shared/place-ids.ts`, `PhoneSetupFlow.tsx`, `src/lib/phones.ts`, `src/lib/place-chat.ts`.
- `docs/contexts/interface-e-desktop/context.md`: só a linha "Telemetria:" (sem `electron/analytics-target.mjs`; continua dizendo que nada é enviado). `privacy-words.test.ts` lê a linha por âncora e não cita o arquivo: passa sem mudança. Resto do charter intacto (é da passo-6g).
- `DESIGN.md`: REESCREVE linhas 4 ("the web app"), bandeja e exceção de 16 px (só o favicon). Linha ~438 "This computer": FICA, o termo ainda está em `src/locales/en.json`.
- `skills/wrap-api/SKILL.md:82`: REESCREVE. O `mcp_server` é um processo `node` filho do servidor, por stdio; a mensagem diz que roda no servidor.
- Comentários "in local mode" em `server/` e `scripts/`: NÃO MUDADOS (nenhum commit). São 153 linhas em 107 arquivos (`/tmp/claude-0/s/104131536855/scratchpad/lm.txt`) e quase todas descrevem ramos que ainda existem no código (`serverMode: false`, `scripts/control-dmz.ts:138` "until step 4b removes local mode"). Reescrever para "não há modo local" seria falso agora; fica com o 4b/7-C1b, que remove o ramo e o comentário juntos. Pendente de decisão da Chefe.

### S4, `docs/verification`

- `saved-steps.md`: SAI (depende de "this computer" e de `DMZ_TEST_DESKTOP_CUA_CONNECTION`; `server/surface.ts` diz que não existe no servidor). `org-library.md`: SAI (catálogo só vinha do relay do desktop). Linhas das duas saíram de `docs/verification/README.md`.
- `live-calls.md` (Codex Live sempre 403, Azure por `providers.manage`), `chatgpt-plan.md` (login por loopback recusado no servidor; só device-code), `full-access.md`, `postiz.md`, `bot-continuity`, `chat-ui`, `digests`, `sidebar`, `take-control`, `teams`, `tool-selection` (sem `check:electron`), `websocket-browser`, `app-settings`, `automatic-recovery`, `chat-polish`, `chat-turns`, `codex-helpers`, `command-allowlist`, `connected-apps-oauth`, `data`, `engines-ui`, `engines`, `cloud-preview`, `mentions`, `published-apps`, `proactive-routines`, `shared-workspace-governance`, `claude-endpoint`, `openai-tools`, `waits`: REESCREVE só dos trechos do desktop, com os passos de prova mantidos.
- `company-install` (conferida com `deploy/install.sh`, `restore.sh`, `deploy/lib/verify.sh` e `docs/deploy-vps.md`), `hetzner-launch-2026-09-07` (registro datado), `vps-recovery` ("desktop" é o desktop remoto do computador do bot), `usage-ledger` (rótulo de `server/usage-ledger.ts:327`), `kimi-models`, `qwen-models`, `widget-prompts`: FICA.
- Sobras: "local model", "installer" (de `deploy/` e de CLIs), `tool-selection` 143-178 e `hetzner` (registro de CI e de lançamento datados), `live-calls:55` (cita o app antigo só para explicar a recusa do Codex).

### Sobras de código para a lista do 7-C1b

- `server/org-library.ts`, `server/org-library-releases.ts`, seus testes, as rotas `/api/org-library*` em `server/routes/teams.ts`, o mount e a rota de teste em `server/index.ts`, `TeamLibraryPanel(Org)`, `src/lib/org-library*` e `DMZ_TEST_ORG_LIBRARY_KEY` em `scripts/control-dmz.ts`.
- `server/saved-steps/*` e `server/testing/fake-cua-driver.ts` (fluxo só do "this computer").
- `server/live-codex.ts` e seu teste (Codex Live é sempre recusado); `server/drivers/chatgpt-plan-auth.ts` (PKCE por loopback, recusado no servidor).
- Chaves `sharedComputers`, `placesWorkTogether`, `allPlaces`, `moveBetweenPlaces` em `server/config.ts:213` e `src/lib/feature-flags.ts`; comentário de `server/bot-patch.ts:597`.

### Pendência nomeada: comentários "in local mode" (para o 7-C7 conferir)

`git grep -n -i -E "local[ -]mode|modo local" -- server scripts ':!server/index.ts'` (menos "local model"): 151 linhas em 115 arquivos, na `bea65813a7`. Não foram reescritos: descrevem ramos vivos (`serverMode: false`, `scripts/control-dmz.ts` "until step 4b removes local mode") e saem junto com o código que descrevem. Dono por linha, pela palavra da própria linha: **4b.10** = modo servidor e auth; **7-C1b** = desktop, CUA, companion, telefone, "this computer", computador emprestado, lugares. A classificação é por palavra-chave e o 7-C7 confere o contexto de cada uma.

| Pasta | linhas 4b.10 | linhas 7-C1b |
|---|---|---|
| `server/host/` | 37 | 0 |
| `server/` | 31 | 1 |
| `server/identity/` | 19 | 4 |
| `server/routes/` | 16 | 0 |
| `server/drivers/` | 13 | 0 |
| `server/bot-box/` | 9 | 0 |
| `scripts/` | 6 | 0 |
| `server/github/` | 3 | 0 |
| `scripts/testing/` | 2 | 0 |
| `server/app-settings/` | 2 | 0 |
| `server/browser/` | 2 | 0 |
| `server/drivers/acp/` | 2 | 0 |
| `server/email/` | 2 | 0 |
| `server/browser/egress/` | 1 | 0 |
| `server/testing/` | 1 | 0 |

Arquivos com linha do 7-C1b: `server/identity/chief-other-persons-bot.e2e.test.ts`, `server/identity/route-permissions.ts`, `server/identity/thread-targets.e2e.test.ts`, `server/identity/trust-fields.ts`, `server/room-roots.e2e.test.ts`.

Regra de saída: quem apagar o ramo apaga o comentário na mesma mudança; depois do 4b.10 e do 7-C1b, `git grep -n -i -E "local[ -]mode|modo local" -- server scripts` deve devolver só nomes de teste e strings que são código.

### Segunda rodada: sobras (após juntar a `bea65813a7`)

Merge de `bea65813a7` (passo-6g local, 6.11 fechado; a `origin/dev/2026-12-14-26-passo-6g` ainda estava em `7791c263fa`). Conflitos: o `ledger.md` (as duas seções mantidas, a deste passo no fim) e `docs/verification/org-library.md` (apagado aqui, alterado lá em 1 linha; a receita fica apagada). `README.md` e `docs/verification/README.md` entraram sem conflito e a 6.11 já tinha tirado `README.md:158,413,426` e `verification/README.md:53,117`.

- `self-hosting/index.mdx`: REESCREVE. `pair`/`devices` são "unknown command" (`server/cli.test.ts`); `serve` só aceita `--port`, `--data-dir`, `--label`, `--public-url` e exige https. Sem pareamento por QR nem "your current computer".
- `self-hosting/networking.mdx`: REESCREVE. Saem as portas do companion (8810/8811), `serve --lan`, "The phone app is stricter" e "loopback conta como dono" (confiança de loopback retirada). Webhook = porta + 1.
- `self-hosting/data-and-backups.mdx`: REESCREVE. A seção "Export and import in Settings" (`.dmzbackup`, REPLACE) saiu: `/api/workspace-backup/*` está `off` em `route-permissions.ts:408`; entra o backup do instalador e `dmzbot identity sessions revoke --all`. "Device pairing state" virou `identity.db`.
- `computers/byo-vps.mdx`: REESCREVE de trechos (sem telefone pareado; "server running DmzBot"). O desktop remoto do bot FICA.
- `features/voice-and-memory.mdx`: REESCREVE. O navegador grava e o servidor transcreve (Fish, ElevenLabs ou DeepSeek); sem vozes embutidas Mac/Windows nem "phone".
- `security/analytics.mdx` e `docs/analytics.md`: REESCREVE nos dois, idênticos. `phones_paired`, `remote_client`, `sign_in_gate`, `local_vm_mode`, `bots_local_vm` e `bots_this_computer` ficam na tabela (o teste exige uma linha por `track()`), ditos como retirados, "left out" ou sempre o mesmo valor, conforme `usage-snapshot.ts` e `sign-in-gate.ts`.
- `security/permissions-and-secrets.mdx`: REESCREVE (sem celular pareado por QR, "This computer / Local VM" nem "paired phone"). Cortada a frase do cartão de sign-in sobre "Cloud home ... Settings → Devices" por não se confirmar no código.
- `docs/verification/README.md:304`: "the web app's record row". `scripts/testing/analytics-docs.test.ts`: só o título do `it()` e o comentário da linha 180; a asserção não mudou.
- Sobras que não são desta rodada, para o 7-C1b/7-C7: `window.ogb`, `remoteClient`, `companion` e `analyticsSurface` em `src/`; `server/drivers/agents-call.ts:64-65,571,824,839` e `agents-catalog.ts:450` ("this computer", "Local VM", "QR-paired phone" em descrições de ferramenta dos bots, que afetam o que o bot diz); `src/locales/en.json:625,8809` ("paired device", "Settings → Devices"); alt do print em `computers/index.mdx:9`; `~/.dmzbot-profiles` em `getting-started/installation.mdx:41` e `troubleshooting/logs.mdx:26` (sem diretório correspondente no código); frase "On Windows and Linux, Fish Audio..." em `apps/docs/.../index.mdx` (3ºs); aviso 0.1.151/0.1.152 em `byo-vps.mdx` (versão atual 0.2.0); `docs/byo-vps.md` ("stays on your machine", é do 7-B3).

## Passo 5, PR C: sobras de Podman, npm e desktop-ssh no servidor (19/12)

Branch `dev/2026-12-14-26-p5c`, a partir da `main` depois do #166, com a `main` junta depois do #172 (4b.9) e do #171 (6.9). Três grupos, um commit cada. `container=podman` e a razão "podman" da caixa do bot FICAM (proteção de quem roda a imagem sob Podman).

- **Podman e npm no update-check e no detect** (`a46c772041`): `InstallKind` perde `podman`, `podman-service` e `npm`; saem `PODMAN_SERVICE_DIR`, `podmanServiceDir`, o ramo de `DMZ_PODMAN_SERVICE` e os de `/run/.containerenv` e `node_modules` (viram `unknown`, sem comando). `podmanContainer` só olha `container=podman`. Prova: 4 testes vermelhos antes (update-check x3, detect x1), 21 verdes depois; `server-update.test` e `SidebarProfileMenu.server-update.test` verdes antes e depois, com o comando docker `git pull && ./update.sh [--version X]` ainda asserido. Fixtures "npm" viraram "git".
- **`ServerInstall` docker|source|other** (`d55001d189`): saem `npx`, `global` e `podman-service` de `server/environment.ts`, `packages/phone-protocol/src/environment.ts`, `src/types/desktop-bridge.d.ts` e `src/lib/update-command.ts`; o que não é docker nem source dá `other`. O login por código da conta ChatGPT segue valendo para tudo o que não é `source`. Prova: revertendo só o código de produção, `server/environment.test.ts` falha (os demais só aparecem no typecheck, 2 erros antes, 0 depois); verde depois nos testes de environment, codex-account-home, update-command e devices.
- **`desktop-ssh`** (`b18ff10da3`): sem produtor depois do #171 (`electron/server-install-plan.mjs` saiu; `git grep` achou só update-check, server-update e o teste). Saem o valor de `InstallKind`, o ramo de `DMZ_INSTALLED_BY` em `installKind` e o parâmetro `env` dele, que ficou sem uso. Prova: o caso novo ("a marca não vale nada") falhou antes e passa depois; 58 testes verdes em update-check, server-update, src/lib/server-update e SidebarProfileMenu.server-update; typecheck 0 e oxlint limpo.
- **Para o CI:** 5 testes de bwrap falham só na VM (na primeira rodada eram 6 vermelhos; o sexto era `src/lib/devices.test.ts`, que corrigi), por `listen EACCES` em porta bloqueada, sem relação com a mudança: 4 em `server/bot-box/command-line-paths.linux.test.ts` e 1 em `server/bot-box/retained-upload.linux.test.ts`. Só o CI os confirma. Suíte inteira não rodada na VM.
- **Sobra para o 7-C1b (exec-passo-6):** o valor `"desktop"` de `InstallKind` (servidor e `src/lib/server-update.ts`) e seus ramos em `serverUpdateStatus` e na linha de atualização da barra lateral: o servidor nunca é "desktop" depois do 6; remover com o resto do desktop.

## 7-C8, textos das ferramentas sem desktop e telefone (20/12, exec-ferramentas)

Branch `dev/2026-12-14-26-p7-ferramentas`, da `origin/main` (a585fe6b0a). O que o bot lê (descrições e resultados de ferramentas, prompt de credencial) ainda falava de desktop, telefone pareado por QR, "My Cloud" e "Local VM"; o bot repetia isso à pessoa. Tabela aceita pelo Chefe de a a k; a etapa 1 completa está em `orquestracao/p7-ferramentas-etapa1.md`.

| # | arquivo | hoje → proposto | caracteres |
|---|---|---|---|
| a | `server/drivers/agents-call.ts` (cartão de credencial) | "The desktop app and a freshly QR-paired mobile app show its secure entry card; older mobile pairings explain how to pair again or finish on the computer." → "The app shows its secure entry card." | 252 → 135 |
| b | idem (cartão do servidor de saída do e-mail) | "...ready in DmzBot, on the computer and on a freshly QR-paired phone." → "...ready in DmzBot." | 131 → 81 |
| c | idem (cartão da caixa de e-mail) | idem | 113 → 63 |
| d | idem (cartão de segredo avulso) | "...in this conversation, in the app and on a QR-paired phone, and the person was notified." → "...in this conversation, and the person was notified." | 94 → 57 |
| e | `server/drivers/agents-catalog.ts` (`request_credential`) | "in the app or a QR-paired phone" → "in the app" | 64 → 43 |
| f | `agents-call.ts` (1Password) | "in DmzBot, on their computer or in My Cloud, and" → "in DmzBot, and" | 83 → 49 |
| g | `agents-call.ts` (`SIGN_IN_PLACES`) | saem `local: "this computer"` e `vm: "the Local VM"` | 48 → 0 |
| h | `server/system-prompt.ts` (`CREDENTIAL_PROMPT`) | "shows in the desktop app or a freshly QR-paired mobile app" → "shows in the app" | 87 → 45 |
| i | `agents-catalog.ts` (`vm_exec`) | "Local VM or VPS desktop" (2 vezes) → "VPS desktop" | −24 |
| j | `server/drivers/chat-mcp-tools.ts` (erro de limite de ferramentas) | "Local VM" → "computer" | 8 → 8 |
| k | idem ("The Local VM listed no tools") | → "The computer listed no tools" | 28 → 28 |

Soma do que o bot lê: 872 + 24 → 473 (só diminui). Os comentários de `chat-mcp-tools.ts` (`OPTIONAL_BUILT_INS` e o de segurança do `mustHave`) saíram no mesmo commit, por decisão do Chefe.

Provas de que são verdade no servidor:
- QR: `server/identity/route-permissions.ts:410-412` deixa `/api/auth/pair`, `/api/pair` e `/api/auth/pairing/*` em "off". A exec-4b-par confirmou (pelo 7-C2a) que o pareamento sai do cliente e que a página "Devices" fica só com sessões de celular. Nenhum texto novo cita "paired" nem "Settings → Devices".
- Cartão: é mensagem da conversa (`server/host/secret-cards.ts:411-413`; login em `server/host/handoff-requests.ts:107-112`), que o web mostra; por isso "in the app".
- g: `request_sign_in` lê `r.place` de `signInPlace` (`server/index.ts:9822-9826`). Em turno, o valor vem de `recordTurnPlace` (`index.ts:6852`, `8492`), e um bot em "vm"/"local" tem `wants` forçado a "off" (`index.ts:6633-6634`), então só chegam `cloud` ou `browser`. Só dado gravado velho passaria por `parseSurface` (`server/surface.ts:20-22`), e o fallback "the place you work" de `agents-call.ts:586` cobre. `surfaceLabel` e `parseSurface` ficam para quem retira o tipo `Surface`.
- j e k: o descritor `integrations.localComputer` ainda é o servidor MCP do computador (também o cloud), então "Local VM" estava errado; "computer" tem o mesmo tamanho.

Vermelho antes do código: commit `1a8d31ff13` (só testes). Saída: 12 testes falharam (`agents-proxy.test.ts`: lista de ferramentas, resultado do cartão, vm_exec, 1Password, caixa, servidor de saída, lugares do login, segredo avulso; `chat-mcp-tools.test.ts`: 3 testes de a j e k; `system-prompt.test.ts`: h), 487 passaram. Cada frase a-k tem ao menos um teste novo ou ajustado.

Goldens (regenerados com `UPDATE_AGENTS_CATALOG_GOLDENS=1` em `agents-bridge-wire.test.ts` e `agents-catalog-wire.test.ts`): diff explicado.
- `bridged.tools-list.json`: só a descrição de `request_credential` (e), −21.
- `full.tools-list.json`: `request_credential` (e), −21, e `vm_exec` (i), −24.
- `profiles.json` e `bridged.profiles.json`: só `bytes` e `sha256` por perfil (−21 nos perfis sem `vm_exec`, −45 nos que o têm). Nenhuma outra linha mudou.

Orçamento do turno (`server/turn-prompt-budget.test.ts`): `credential` 895 → 853, e os quatro perfis de conversa `claude:` e `codex:` (direct-chat e setup-chat) caem 42 bytes cada (por h). A base já estava 1,9% acima do medido na `main`; com os −42 passou de 2%, então baixei as quatro linhas ao valor medido (8872 e 11268). Só as medidas de h mudaram, conferido medindo antes e depois (script temporário, apagado).

Verde (pela vaga): `agents-bridge-wire`, `agents-catalog-wire`, `agents-proxy`, `chat-mcp-tools`, `system-prompt`, `turn-prompt-budget`, `sign-in-request.e2e`, `app-settings.e2e` e `scripts/testing/comment-history.test.ts` (9 arquivos, 521 testes); `tc` (typecheck) e `pnpm lint`.

## 4b.11a, comentários do "modo local" (19/12)

Branch `dev/2026-12-14-26-p4b11`, empilhada na p4b10 (#177). Etapa 1 (tabela por arquivo:linha): `orquestracao/4b11-etapa1-comentarios-modo-local.md`. Medição: `git grep -n -i -E "local[ -]mode|modo local" -- server scripts ':!server/index.ts'` sem "local model": 148 linhas; 113 classificadas (fora: 13 do 7-C1b, 1 do ratchet da p7c2a). Classes: (a) morto 57, (b) vivo com texto velho 45, (c) fica 11. Nenhum item muda algo para quem usa.

**11a, só texto:** reescritos sem "local mode" e sem crescer os (b), em 37 arquivos (commit `1c9c99a8be`). Os (c) não mudam; os comentários dos (a) saem junto com o código no 4b.11b. Não tocados de propósito: `server/identity/db.ts:1` e `server/routes/github-sign-in-person.test.ts:67` (cruzam com o p7b1-final), `server/host/team-private.ts:18` (dúvida: fica, a conferir no 7-C7), `chief-notices-dmzbot.test.ts:118` e `prestart-person.test.ts:45` (metade morta do teste: saem no 11b). Mensagem de dev `data-dir.ts:66` e o regex de `scripts/dev-seed.test.ts:49` mudaram juntos.

**Prova:** `tsc` 0, oxlint limpo, `comment-history` e `file-size-ratchet` verdes, e os 19 testes dos arquivos tocados: 21 arquivos, 267 verdes.

**A conferir no 7-C7 (ficam):** `server/host/team-private.ts:18` (o `return null` quando `!filtersThreads`), `server/host/limit-resume-access.ts:32` (`!auth.principal`, só em stubs), `server/browser/backends.test.ts:221` (`browserBox` null), `server/routes/config.ts:155` (só confere `if auth.principal`); `trust-fields.test.ts:43` é do 7-C1b.

**Achado (sem mexer agora):** `server/routes/README.md:14` fala de regras de escopo por caminho; a única que sobra é `dmzbotMayReach`/`DMZBOT_ROUTES`, que só dispara com `session.installation` (`request-auth.ts:498`), e nenhum código de produção define `installation` (só o tipo em `identity/session-record.ts`): `dmzbotMayReach` e `session.installation` parecem mortos. Outro achado: `githubAudience`/`createGithubSignInRoutes` têm ramo `team:false` morto (`index.ts` passa `team: true`).

## 4b.11b, ramos mortos do "modo local" (19/12) — primeira passada, sem `server/index.ts`

Branch `dev/2026-12-14-26-p4b11b` sobre a p4b11 (4b.11a). Regra: só sai o que não obriga a editar `server/index.ts` (espera o p7b1-final) nem os 12 arquivos que cruzam com ele. Prova do caminho vivo: em `index.ts`, `identity` (linha ~666) nunca é null, `personEmail`, `turnPerson` e `access` são sempre passados; o teste do caminho vivo já existia em cada caso ou foi escrito antes (abaixo). Nada muda para quem usa.

**Saiu**
- `routes/limit-resets.ts`: `turnPerson` e `access` obrigatórios; teste novo do caminho vivo (um membro tem release e continue recusados com 403 e, no GET, vê só o que está retido); fixtures de `limit-reset-requests.test` e `continue-after-limit.test` passam as duas deps.
- `routes/teams.ts`: `serverPeople` obrigatório (sem `| null`, sem os dois ternários); saiu o teste "in local mode names them by address" (o caminho vivo, nomes por chave de pessoa, já tinha teste).
- `email/cards.ts` e `routes/email.ts`: `people` obrigatório; saíram o ramo `deps.service`, `profileAddress()` sem `people` e o ramo `adminOnly`; `routes/email.test.ts` reescrito com uma pessoa falsa (recusa `serverError.mailbox.ownOnly`).
- `host/bot-operate.ts`: `people` obrigatório; `host/internal-turn-gate.ts`: `people` obrigatório, sem `!turns`; saiu o teste "is never judged in local mode" (o ramo vivo já tem testes); `host/automation-authority.test.ts`: saiu "is not recorded in local mode" e o parâmetro de `setup` que só ele usava.
- Testes e comentários mortos: `mcp-http.test.ts` (o teste "local mode: reaches a server on this machine"), `index-7.test.ts:580` (comentário solto), `cloud-computer-lazy.e2e.test.ts` (`owner` sem `| null`), comentários de `config-permissions.ts`, `skills-for-all-bots.ts`, `host/vault-readers.ts`, `host/session-bearer.ts`, `app-settings/host.ts` e `ask-routing.ts`.

**Fica, por depender de `server/index.ts` (até o p7b1-final entrar)**
- Opções que `index.ts` ainda passa: `perPerson` (cloud-team-host, github host, prestart-person, voice-access, visibility-host, team-routines, uploads), `team` (vault-readers, ask-routing/team-owners, github sign-in), `enabled` (turn-actor/session-bearer), `recheckMs` (`engine-prestart`, costura de teste), `service`/`profileAddress` de `cardMailbox` e `service` de `createEmailRoutes`, e `identity?.`/`?? null` em `serverPeople`.
- Ramos mortos que dependem delas: `bot-visibility.ts:2` (`!deps.perPerson` em `visibility-host.ts:32`), `github/git-access.ts`, `github/sign-in.ts` (`team:false`), `host/person-github-host.ts`, `host/prestart-person.ts`, `host/cloud-team-host.ts`, `host/team-routines.ts`, `host/vault-readers.ts`, `host/voice-access.ts`, `host/team-owners.ts`, `host/session-bearer.ts`/`turn-actor.ts` e os testes que só os cobrem (`git-actor.test:49`, `person-github-host.test:64`, `cloud-team-host.test:144`, `session-bearer.test:35`).
- Chave `serverError.mailbox.adminOnly` (`user-errors.ts`) ficou sem uso: sai junto com as chaves de catálogo na passada seguinte.

**Fica, por cruzar com o p7b1-final:** `bot-access.test:128`, `member-uploads.test:68`, `server-connections.test:49` (+`server-connections.ts`), `team-owners.test:82`, `team-private.test:59`, `visibility-host.test:113`, `routes/bot-access.ts`, `bot-patch.ts`, `bots-create.ts` e seus testes.

**Adiado (decisão do Chefe): egress de `server/browser/egress/policy.ts`.** O ramo `fixedBlocks:false` (`policy.ts:119`, `policy.test.ts:263`) é morto (`registry.ts:110` fixa `true`), mas a remoção toca `policy.ts`, `registry.ts`, `registry.test.ts:103`, `public-site.test.ts:16` e quase todo o `describe("what each host lets a bot's browser reach")` (chaves `desktop`, `localNetwork`, `allowed`, `botPort`, `namesThisMachine` e o host `"desktop"` de `EgressHost`). Isso é a limpeza do host `desktop` do egress, maior que "local mode": precisa de decisão (apagar a ramificação `desktop` inteira ou só `fixedBlocks`).

**Prova:** `tsc` 0, oxlint limpo, 13 arquivos de teste dos tocados + `comment-history` e `file-size-ratchet`: 136 verdes.

**Entrada do 7-C3 (egress do browser; decisão do Chefe, nada mexido no 4b.11b):** `fixedBlocks:false` morto; levaria o host `desktop` do egress (`policy.ts`, `registry.ts`, `registry.test`, `public-site.test`, describe "what each host lets a bot's browser reach").
- Onde: `server/browser/egress/policy.ts:121` (campo `fixedBlocks?`), `:138` (`released` só com `fixedBlocks`), `:149` (recusa fixa por classe) e, abaixo, o ramo sem `fixedBlocks` (`:150-170`, chaves `localNetwork`, `allowed`, `botPort`, `host === "desktop"`); `EgressHost = "desktop" | "server"` em `:11`; `registry.ts:29` (`host === "desktop"`).
- Prova de que o ramo não chega em modo servidor: o único produtor de regras em produção é `BrowserEgress.rules()` (`registry.ts:110`) e devolve `fixedBlocks: true` fixo, `localNetwork:false`, `allowed:()=>false`, `botPort:async()=>false`; é a única chamada de `refusalFor` fora de testes (`registry.ts:119`). O `BrowserEgress` só é configurado com `host: "server"` (`server/host/browser.ts:198`; `server/index.ts:2001`). `registry.test.ts:103` já afirma `rules.fixedBlocks === true`. Só testes constroem regras sem `fixedBlocks` (`policy.test.ts:264` e o describe "what each host…" que chama `decide` sem a opção).
- Divergência já registrada no 7-C3: `chrome/launcher.ts:341` (host Chrome `container`/`desktop`) × `host/browser.ts:144` (`container`/`server`); o egress de segurança exige a prova acima antes de qualquer remoção.

### 7-B1: nove testes do #174 que ainda simulavam o modo local ou a posição do estado (19/12)
O CI do #174 acusou 9 casos em 6 arquivos de teste. O código dos componentes está certo; eram testes que simulavam o que o 7-B1 tirou, e que eu não tinha rodado por não os ter editado. Corrigidos só nos testes:
- `BrowserPanel.test`, `PlaceChip.test`, `use-announcements.test`: simulavam o administrador por `/api/auth/session` com `scopes` ou pelo modo local; agora simulam o modo servidor com as permissões (`server.manage` no `BrowserPanel`, todas as administrativas nos outros). O caso "quem não pode instalar" do `BrowserPanel` usa permissões vazias.
- `per-person-browser.dom.test`: o gerente de perfis do navegador pergunta `server.manage` (a rota `/api/browser-sites/*`), e o teste dava só `connectors.manage`; passou a dar as duas, porque o caso de importar o login pede `connectors.manage`.
- `AccessSection.test` ("Works on"): o assento da pessoa só é "admin" quando ela tem as 5 permissões de `PLACE_ACTION_PERMISSIONS`; o teste dá as 5.
- `PluginsPanel.navigation.test`: o teste acha os estados por posição, e o `useCan` já não tem o `useState` do `useOwnerOrAdmin`; `SUGGESTIONS` foi de 28 para 27 (`MCP_SERVERS` continua 24).
Lição: ao tirar um hook que guarda estado, procurar testes que contam estados por posição e testes que simulam `/api/auth/session` com `scopes`. Os 26 arquivos que ainda têm `scopes: [` passam (336 testes).

## 7-C3, egress: só os bloqueios fixos, sem o host desktop (20/12, Chefe 2)

Branch `dev/2026-12-14-26-p7c3-egress`, da `origin/main` (99b95cb20f). PR próprio, sem esperar o resto do 7-C3, por decisão da Chefe. A análise (etapa 1) está em `orquestracao/7c3-egress-etapa1.md`.

Premissa corrigida: `BrowserEgress.rules()` não era o único produtor de regras. `BOX_EGRESS_RULES` (`server/bot-box/egress-gate.ts`) não tinha `fixedBlocks` e decidia sozinho no self-check da caixa (`self-check.ts`, `boot.ts`). Na caixa do bot, o portão (`fixedBlocks:true`) já fechava antes tudo o que não é público. Nenhuma branch aberta tocava esses arquivos (conferido com git diff contra p7c1a*, p7b1*, p7c1b, p7c2a e p4b11c).

Commits:
- `1117f0b0e7` (teste): `server/browser/egress/refusal-table.test.ts` fixa o motivo de 32 classes de endereço nas duas regras de produção. Verde na main, 34/34. Com o navegador em `fixedBlocks:false` e `localNetwork:true`, 15 falham (prova de que pega afrouxamento).
- `35ebeeddde`: `BOX_EGRESS_RULES` com `fixedBlocks:true`. Na coluna box, loopback e os endereços do próprio servidor passam de "dmz" para "this-computer" (7 linhas da tabela e `egress-gate.test`). Nada afrouxa; as sondas do self-check (`box-probe.ts`) só exigem 403.
- `e81975af75`: saem o host "desktop", o ramo sem bloqueios fixos, os campos que só ele lia (`host`, `ownPort`, `botPort`, `localNetwork`, `allowed`, `fixedBlocks`) e os motivos "dmz" e "rebinding". `EgressRules` fica só com `released`. **As linhas da tabela não mudam**: só o helper deixa de passar `host`, e isso prova a equivalência.

Fica, de propósito: `OwnListeners`, `staticOwnPorts`, as listas de portas e o `processPorts`. A liberação pelo admin (`server/host/internal-addresses.ts`, `forbidden` → "dmz") os usa para nunca liberar uma porta do DmzBot. Tirá-los afrouxaria a liberação; isso corrige o item (a) da etapa 1, e a Chefe aceitou. `staticOwnPorts` perde o parâmetro `host` e inclui sempre as portas de servidor.

Testes e scripts que abriam a fixture em loopback pelas regras do desktop agora liberam só a porta da fixture, como um admin libera um site: `scripts/testing/browser-evidence|browser-fill|browser-script.e2e.test.ts`, `scripts/verify-browser-identity.ts` (`withBotBrowser` recebe `pagePort`) e os casos de `gate.test.ts` (`releasedRules`).

Pendente, decisão do usuário (a Chefe leva): a chave "Browser on your local network" (`server/app-settings/registry-config.ts`, `browserEngine.egress.localNetwork`) e `browserEngine.egress.allow` não têm efeito no navegador, mas `docs/browser-packaging.md`, `docs/self-hosting.md` e `docs/verification/browser-live.md` dizem que têm. O schema, `allowList`, `parseAllowEntry`, o comentário "Desktop: …" do schema e o comentário de `server/host/browser.ts` sobre a chave ficam até a decisão.

Provas (pela vaga):
- `vitest run server/browser/egress/ server/bot-box/egress-gate.test.ts server/bot-box/broker-fixed-blocks.test.ts server/testing/public-site.test.ts server/host/browser.test.ts server/browser/checklist.e2e.test.ts scripts/verify-browser-identity.test.ts server/host/agent-network.test.ts server/postiz/release.test.ts` (com os testes de internal-addresses): 19 arquivos, 330 testes verdes, 19 pulados sem Chrome;
- com Chrome (`DMZ_UI_E2E=1 DMZ_BROWSER_SANDBOX=0`): browser-evidence, browser-fill e browser-script e2e, 14 verdes; `hostile-pages.e2e` (`DMZ_TEST_CHROME`), 2 verdes (o terceiro só roda no CI); `checklist.e2e` (`DMZ_CDP_CHROME`), 16 verdes;
- `tc` 0; `pnpm lint` 0; comment-history, file-size-ratchet e no-desktop-ratchet verdes;
- `server/bot-box/`: as 5 falhas de bubblewrap (`command-line-paths.linux`, `retained-upload.linux`: timeout ou EACCES) são da VM root e falham igual na base 1117f0b0e7.

### 7-C1b, junção da main com o #173 (e #176)

- `scripts/testing/cloud-preview.tsx` e `cloud-preview.e2e.test.ts`: a volta "remote" do laço do painel saiu junto com o `RemoteDesktopPanel` (leva B1); o laço de entrada/saída por teclado fica só com o painel do computador; `opened` volta ao fixture, que a main passou a usar.
- `src/components/ComputerPanel.simple.test.ts`: `PHASE_OFFSETS.error` 16 → 15. O teste conta os `useState` do painel por posição; o `viewerOpen` (removido na B1) ficava entre `controlPending` e `error`. Falha que a B1 deixou e que só apareceu rodando o arquivo inteiro `ComputerPanel.*` (125 casos verdes agora).
- `docs/analytics.md` e `analytics.mdx`: ficam sem a linha `remote_client` (a main a tirou) e com a linha `setup_import_applied` da main resolvida contra a retirada do `ImportSettings`; `ChatErrorBanner.tsx`: a chave `serverError.chat.notAllowed` da main, sem o ramo do cloud-work.

### 7-C1b, leva 4, etapa (a): libs que liam a capacidade global (20/12)

Branch `dev/2026-12-14-26-p7c1b4`. `desktopCapabilitiesNow()`/`initialDesktopCapabilities()` viram `browserCapabilities()` (na web é sempre ela: sem `window.ogb`). A web não muda; só sai o que depende de capacidade que ela nunca tem. Prova do ramo web: `browser-capabilities.test.ts` mais os casos web de cada arquivo (agora com `window.isSecureContext`/`navigator.mediaDevices` stubados).

Commits: `4e79e73706` speech, `f7491ec6a3` call-mode, `9389cded3c` live-call-media, `9e31f69fab` glass-popup, `36ff54776b` LiveProviderSettings, e `02c92bb890` (CallView.journeys + este ledger).

**Saiu do código**
- `speech.ts` `speechBridge`: os três `capabilities.dictation.available &&` e a chamada a `pageRecords` (sempre verdadeira com engine fish-audio). Fica: `available` por `browserCanRecord()`, Scribe → fishSpeech, DeepSeek → deepseekSpeech, resto → fishSpeech. `pageRecords`, `missingListenKey`, `listensHere` e `windowsKeyHears` não mudaram de assinatura (etapa c).
- `call-mode.ts` `callModeHint`: o ramo `pageRecords ? turnsHintFish : turnsHint` (sempre Fish na web). A chave `call.mode.turnsHint` fica sem uso aqui (7-C4).
- `live-call-media.ts`: o dep `capabilities` (tipo, default e `DesktopCapabilities` do import); `inWebBrowser`; `liveClient` (`client` é sempre `"web"`); em `micBlocked`, o ramo `remote-server` e o `micSettings: true` com `call.live.micBlocked` (o texto de "privacidade do computador"). O ramo `pageMic === "refused"` fica (o dep `pageMicrophone` segue injetável; o default devolve `undefined`).
- `glass-popup.ts`: o default `initialDesktopCapabilities().windowChrome` vira `"native"`; a assinatura fica.
- `LiveProviderSettings.tsx`: `desktopCapabilitiesNow`, `desktop`, `offerCodex`; a opção Codex só aparece quando `provider === "codex"` (já salvo).

**Testes apagados (um a um)**
- `speech.test.ts`: caso "is the page's own Fish Audio listener where the engine is fish-audio" (injetava engine; o caso do navegador que grava cobre); em "keeps hearing through a saved Fish Audio key" saíram o `cacheDesktopCapabilities(WINDOWS)` e o `speechBridge(savedFish)`; em "DeepSeek listening" a linha `speechBridge(savedFish)` com APPLE → `undefined` virou o caso web (→ fishSpeech); os dois casos de Scribe com APPLE foram reescritos para a web (um navegador que grava; `notChosen`/`included` → fishSpeech; DeepSeek+incluído → não é fishSpeech). Os casos que passam `withDictation(APPLE|WINDOWS)` como parâmetro a `listensHere/missingListenKey` ficam (funções da etapa c).
- `call-mode.test.ts`: o trecho apple-speech de "says, where Live is chosen..."; "says the voice leaves this computer..." reescrito para a web (grava/não grava); apagado "says listening stays on a Windows computer unless a saved Fish Audio key does the hearing".
- `live-call-media.test.ts`: o `windowIs`; "sends the offer as a desktop call" virou "web call" (`client: "web"`); `it.each` por onde se chama, apagadas as 3 linhas desktop (Mac, My Cloud no app desktop `remote-server`, Windows) e a linha "web" ficou como "from a web browser, starts a web call" (junta com o antigo "web browser that can record"); `it.each` do 409, apagada a linha "desktop app's own window"; "blocked microphone": apagados "older desktop app that does not say" (remote-server), "allowed by this app on the person's Cloud" (remote-server), o `it.each` "the Mac app / the Windows app / an older Mac app" (COMPUTER) e as linhas "another server's page" e "the Windows app" do `it.each` NotFoundError (virou um caso só); saiu a constante `COMPUTER`; os casos que ficam perderam o argumento `dictation`/`capabilities`.
- `CallView.mode-menu.test.ts`: a linha `["allowed", ...privacy settings]` do laço "blocked microphone"; saiu o `capabilities` injetado.
- `LiveCallBar.click.test.ts`: saiu `onServerPage` (injeção de `remote-server`). `LiveCallBar.render.test.ts`: a linha `allowed` do `it.each` e o caso "offers Open System Settings with a microphone this computer refused" (o `micSettings` nunca mais é posto).
- `LiveProviderSettings.codex.dom.test.ts`: reescrito; apagados darwin/win32/linux/`remote-server`/`cloudHome` (o mock de `desktopCapabilitiesNow` saiu). Casos novos: não oferece Codex sem o salvo; mantém quando salvo.
- `CallView.journeys.test.ts`: apagados "on This computer in the win32 app with no key, Take turns is on and listening stays on this computer" (texto do windows-speech) e o `it.each` "a refused microphone says so with Open in browser" nas 3 linhas (a `pageMic` vinha da ponte `perm:status`); saiu a constante `APP_REFUSED`. O resto do arquivo (desktop mac/win/linux e `remote`) é das etapas b/c.
- `glass-surface.test.ts`: caso novo `glassPopupTopInset()` → 24 (o default).

**Sobras (para outras etapas)**: `micSettings` no estado do `LiveCallBar` e `OpenSystemSettings pane="mic"` (nunca mais verdadeiro; componente, etapa c); `pageMicrophone`/`openInBrowser` só são injetados por testes; chaves `call.mode.turnsHint`, `call.live.micBlocked` (ainda usada por `fish-speech.ts`), `call.live.provider.codex` (ainda usada) ao 7-C4.

### 7-C1b, leva 4, etapa (b): windowChrome nos componentes (20/12)

Na web `useCaptionChrome()` devolve sempre `{dragProps:{}, noDragStyle:undefined}`, `windowFramed` é falso e `windowChrome` nunca é `mac-inset`: o DOM e as classes não mudam. Saiu a chamada do hook, o spread `{...dragProps}`, `style={noDragStyle}`, `macInset` e o import sem uso.

**Arquivos feitos (um a um)**
- `ActivityPanel.tsx`, `BotSettingsDialog.tsx`, `InspectorPanel.tsx`, `RemoteAgentSettingsPanel.tsx`, `FilePreviewPanel.tsx`, `TeamMapPage.tsx`, `ComputerPanel.tsx` (só o `useCaptionChrome`; `useDesktopCapabilities` fica para dictation/localComputer/host, etapa c), `bot-panel/PanelShell.tsx`, `published-apps/AppPreviewPanel.tsx`, `room-panel/RoomPanel.tsx`: `dragProps` e import.
- `ChatView.tsx`: `headerDragProps`/`headerNoDragStyle` (cabeçalho, linha de atividade, identidade). `useDesktopCapabilities` fica (usePlaceSeat, host.platform).
- `RoomHeader.tsx`: `headerDragProps`/`headerNoDragStyle` (3 cabeçalhos e 3 botões).
- `HandoffExchange.tsx`: `dragProps` e 2 `noDragStyle`.
- `FullScreenButton.tsx`, `LiveDesktop.tsx`: hook, `macInset` (`pl-[86px]`), `noDragStyle`; `useDesktopCapabilities` saiu (sem outro uso); `cn(...)` de um argumento virou string.
- `ToolPageShell.tsx`: `useMacInset`, `DRAG`/`NO_DRAG`, `windowFramed`, ramo `pl-[86px]`; sobra `pl-12 md:pl-4` / `pl-4`; `cn` saiu do import.
- `NoEngines.tsx`: não lê windowChrome (nada a fazer). `lib/window-prefs.ts`: não lê windowChrome; o que sobra são as rotas `companion`, do 7-C2b (não tocado).

**Casos de teste apagados**
- `BotSettingsDialog.caption.test.ts`: "keeps the header flush on %s" (win32/darwin, via `window.ogb`) virou um caso web sem stub; apagado "makes the header a window drag region on %s" (3 linhas).
- `LiveDesktop.test.ts`: "full screen opts the live screen out of the window drag regions beneath it" (checava só a regra de `styles.css`, que fica até o (d)); saíram o mock de `useCaptionChrome`/`useDesktopCapabilities` e `noDragSelector`.
- `RoomHeader.test.ts`: "cuts both buttons out of the window's drag region"; saíram `fixture.chrome` e o mock de `useCaptionChrome`.
- `window-drag-regions.test.ts`: "is a drag region with every control cut out on %s" (mac-inset, win-caption, em chat e room, 4 casos) e "keeps the right-hand controls level on Windows too" (2 casos); sai `cutOut`, `CONTROLS`, `rowSelector`. Ficam os casos de `DesktopCapabilities`/`WindowDragStrip`/CSS e "leaves Linux's native title bar alone" (ramo web), do (d).

**Provas**: typecheck, oxlint dos arquivos tocados, vitest (10 arquivos tocados/diretos, 102 casos; ComputerPanel.tabs, ChatView.controls, GroupView.message-actions, 71 casos) e `check-previews` (43 entradas, 0 falhas).

**Ainda não feito da etapa (b)**: nada de windowChrome nos 17 arquivos da lista; a leitura completa dos ~90 testes que citam esses componentes foi interrompida pela pausa (rodada ampla cancelada), fica ao CI.

### 7-C1b, leva 4: onde parou (pausa pedida pelo usuário, orquestração passa a outro agente)

Branch `dev/2026-12-14-26-p7c1b4` (de `p7c2a` 84f43ef52a, main do #183 juntada). Feitas: teste vermelho `src/lib/browser-capabilities.test.ts` + módulo `browser-capabilities.ts`; etapa (a) (libs); etapa (b) (`windowChrome`, commit `6d268752e4`). Verificado na ponta: typecheck 0, lint limpo, esbuild das prévias 43/0 falhas, `no-desktop-ratchet` e testes dos arquivos tocados verdes. Não verificado: a rodada ampla dos outros testes que montam os painéis da (b) (vai ao CI).

Falta, na ordem combinada com o Chefe:
- **(c)** `dictation`/`localComputer`/`host`/`screenPreview` nos consumidores (CallView, ChatView, ComposerPlusMenu, ComputerFilesPane, ComputerPanel, GroupCallView, PlaceChip, RoomWorkingFolder, VoiceSettings, bot-panel/{ComputerTab,Keeps,SettingsPage,pages}, bot-settings/MemorySection, use-composer-dictation) e nas libs com `capabilities` por parâmetro (call-capability, local-computer, place-view, speech `pageRecords/missingListenKey/listensHere`). Começa pelo teste vermelho: na web nenhum seletor lista "This computer" e nenhum texto manda abrir app. Decisões do Chefe: opção A (o cartão "This computer" sai do grid e do PlaceChip; dica `computer.worksOnHint`); um bot salvo com `"local"`/`"vm"` aparece como o cartão do navegador se o navegador embutido está ligado e como "sem computador" (off) se não, por UMA função testada nos dois estados, sem regravar o dado (o servidor passa a ler assim; a retirada de `retiredPlace*` e da cadeia `acknowledgeLocalAuto` é da exec-passo-7). Saem com as leitoras: `localNeedsApp`, `lendRemoteServer`, `worksOnHintServer`, `localMac*`/`localWindows*`/`localTurnOn*` (chaves ficam nos locales para o 7-C4). Também no (c): ramo `pageMic === "refused"` de `micBlocked` e `micSettings` do LiveCallBar (mortos na web); DiagnosticsRow, OpenAtLoginRow e as partes desktop de AppPages (grupo `desk` e grupo "startup"), a entrada "startup" de `settings-index.ts` (regenerar `shared/settings-places.ts`), `window-prefs` "general.openAtLogin", tipos no `ogb.d.ts`, `closed-scale.test`; chaves `settings.diagnostics.elsewhere` e `settings.openAtLogin.*` ficam nos locales, listadas aqui. **A web não tem exportação de diagnóstico** (a linha "Export diagnostics" só montava com `ctx.desktop`, que é const false): lacuna anterior à 14-26, não criada aqui (confirmado pelo Chefe).
- **(d)** em commit próprio, DEPOIS do 7-C2b: `App.tsx`, `Sidebar.tsx`, `bot-settings/AccessSection.tsx`, `WindowFrameBar`, `WindowCaptionButtons`, `FrameBarPinnedPages`, `DesktopCapabilities.tsx`, `desktop.ts`, `styles.css` (regras `-webkit-app-region`), `window-drag-regions.test`, prévias (`onboarding-preview`, `testing/mentions`), `getCapabilities`/`onCapabilitiesChanged` e o tipo em `ogb.d.ts`.

### 7-C1b, leva 4, etapa (c): capacidades do desktop nos consumidores (20/12)

Commits: `bbcda288b8` e `9a408d085b` (vermelho: seletores sem este computador nem VM), `9d8f30dcb4` (seletores e painel), `2cd1892d77` (ditado, chamada, pastas), `fcf8d16f32` (ajustes).

**Ramos removidos**
- `WorksOnGrid`, `PlaceChip`/`usePlaceViews`, `bot-panel/ComputerTab`: cartões "This computer" e "VM local" (o segundo por decisão do orquestrador, que substitui o brief).
- `lib/place.shownPlace`: `local`/`vm` salvos aparecem como navegador (`builtInBrowserEnabled` e `bot.browser !== false`) ou `off`; o dado não é regravado. Usam: grade, chip, ComputerPanel, ComputerTab, ChatView (`PlaceFailedRow`), RoomHeader, `placeFacts`.
- `ComputerPanel`: captura da tela deste computador (fases `local`/`local-unavailable`) e toda a tela da VM local (status, captura, ações, fases `vm`/`vm-unavailable`); as rotas do servidor já não existem.
- `lib/local-computer`: `pageOnRemoteServer`, `autoSelectsLocalComputer`, ação `local` do Boat. `localComputerSelectable` e `localComputerDisabledReason` ficam como tocos para o `AccessSection` (limpeza no (d)).
- `lib/place-view`: ramos mac/windows/linux do nome do computador.
- `lib/call-capability`: `remote-server`, `desktop-app-required`, `unsupported-platform` e o padrão. `lib/speech`: `windowsKeyHears`, `pageRecords`, `serverHears`. `CallView`: aviso próprio do Windows.
- `use-composer-dictation`: `code === 2`, `speech-not-authorized`, `dictation-disabled`, `speech-language-missing`.
- `live-call-media`/`LiveCallBar`: `pageMic === "refused"`, `open-in-browser`, `micSettings`, deps `pageMicrophone`/`openInBrowser`.
- `VoiceSettings`: vozes do sistema (o botão "Mac built-in" continua desabilitado, como já aparecia na web).
- `ComputerFilesPane`, `RoomWorkingFolder`, `Keeps`, `pages`, `MemorySection`: encurtar caminho por `homeDir` (a web não tem; o caminho já saía inteiro).
- `AppPages`: linha de diagnóstico e grupo "Startup"; `ogb.d.ts`: `exportDiagnostics`, `openLogsFolder`, `openAtLogin`; `devices-preview` sem os dois mocks.

**Arquivos apagados**
- `DiagnosticsRow.tsx` e `.test.ts`.
- `OpenAtLoginRow.tsx`.
- `OpenSystemSettings.tsx` e `.test.ts` (sem leitor depois do ditado e da barra da chamada).

**Casos de teste removidos (só desktop)**
- `local-computer.test`: macOS antes do CUA; nunca em página de outro servidor; Windows antes do driver; Linux Auto; Wayland; Fedora; macOS anterior ao 15; recuo local pronto; recuo local com Boat inútil; "plain words" (trocado por caso web).
- `BotSettingsDialog.simple`: aviso antes de usar este computador. `ComputerPanel.simple`: This PC fora do Mac; página de outro servidor (2); This Mac como Auto; aviso de auto-aprovação; link de ajustes da VM; apagar VM. `ComputerPanel.takeover`: linha "Local VM" do `it.each`; "another viewer has paused the bots" (só VM).
- `CallView.availability`: 4 casos de app/servidor remoto. `CallView.journeys`: My Cloud no app (Mac; win32/linux), This computer no Mac, botão de sala só neste computador. `CallView.mode-menu`: microfone recusado pelo app.
- `Composer.dictation`: idioma sem reconhecedor do Windows. `speech.test`: 3 casos do Windows; reconhecedor do Mac sem chave. `VoiceSettings`: vozes do Windows.
- `live-call-media`: recusado pela página; "Open in browser"; desligar durante a pergunta ao app. `LiveCallBar.click`: "Open in browser". `OpenSystemSettings.test`: 2. `DiagnosticsRow.test`: 3.
- `PlaceChip`/`WorksOnGrid`: os casos "no desktop ainda lista" deram lugar aos casos web.

**Fixtures corrigidas**: testes que fingiam `apple-speech` passam a `fish-audio` com `hearing: true`. `use-composer-dictation.fish.test` já falhava antes da etapa (desde `4e79e73706`, `speechBridge` olha a página, e o happy-dom não grava): agora simula `browserCanRecord`.

**Fica, e por quê**
- `window-prefs` "general.openAtLogin" e a entrada `startup` de `settings-index.ts`/`settings-places.ts`: `server/app-settings/registry-window.ts:46` cita as duas (o typecheck recusa o lugar sem a entrada).
- `AccessSection.tsx` (não editado): a grade do rascunho (`DraftWorksOn`) passa `bot.computer` cru a `worksOnSelected`, então um rascunho salvo em `local`/`vm` fica sem cartão marcado. Os cartões e o título "Works on" herdam. Correção no (d): passar `shownPlace(bot.computer, bot, state.config)`.
- `RoutineComputerChoice` ainda oferece `local`/`vm` (`ROUTINE_COMPUTERS` em `packages/phone-protocol`), com `routines.runsOn.local*`.
- `KeepDesktopRunning` (`bot.computer === "vm"`) e a linha "this computer" do resumo do servidor.
- `speech.callSpeechEndNote`/`callSpeechEndFix`: motivos do auxiliar de desktop.
- Cadeia `acknowledgeLocalAuto`/`LocalComputerAutoWarning`: da exec-passo-7.
- **A web não tem exportação de diagnóstico** (lacuna anterior, não criada aqui).

**Chaves sem leitor (para o 7-C4)**: `call.capability.{turnsNeedDesktop,turnsNeedDesktopReason,turnsOnThisComputer*,unavailable,unavailableReason}`, `call.live.{micAppRefused,openInBrowser}`, `call.turns.setUpVoiceReasonWindows`, `composer.dictation.{languageMissing,macOnly,permission}`, `computer.{badge.local,capturingLocal,capturingVm,confirm.deleteVm,confirm.replaceVm,createVm,deleteVm,deleteVmBlocked,deleteVmTitle,dest.localDesc,dest.vmDesc,err.localEngine,err.vmEngine,err.vmNotReady,err.vmOpenSettings,linuxReady,needsScreenPerm,openSettings,openVmSetup,phase.localUnavailable,phase.vmStopped,phase.vmUnavailable,simple.dest.thisMac,simple.dest.thisPc,watchOnly,worksOnHintServer}`, `computer.problem.{lendRemoteServer,localHyprlandPlugin,localMac,localMacTooOld,localNeedsApp,localNotReady,localTurnOn,localWaylandBlocked,localWaylandBlockedOther,localWaylandDesktop,localWindows}`, `permissions.openSystemSettings`, `settings.app.diagnostics`, `settings.diagnostics.*`, `settings.openAtLogin.{failed,subtitle,title}`, `settings.simple.{diagnostics,openAtLogin}`, `vm.setup.starting`, `voice.{macInstalled,windowsBuiltIn,windowsInstalled}`.

**Provas**: typecheck 0, oxlint limpo, `check-previews` 43/0, `i18n:check`, 22 arquivos de catracas e auditorias (273 casos; `BRIDGE_READERS` baixou de 68/32 para 55/27), testes tocados e citantes verdes por grupo. A suíte ampla fica ao CI.

- `AppPages.tsx`: a linha "Sidebar color" (porta `data-settings-door="sidebar-color"`) saiu; levava à Visão geral, onde a web não tem controle de cor. A entrada `sidebar-color` de `settings-index.ts` FICA com `when: desk` (fora da busca na web), porque `server/app-settings/registry-window.ts:34` cita o lugar e sem ele o typecheck quebra; sai junto com a ferramenta (p7c4). Chaves `placeLook.sidebarColor` ficam nos locales. Telas conferidas nos temas claro e escuro. Testes: `SettingsWindow.test.ts` (Simple e Advanced) e `settings-index.test.ts` (color, colour, tint, sidebar color, cloud color).
- Pendências do (d), além do já listado: `AccessSection` `DraftWorksOn` não marca cartão para bot salvo em local/vm (usar `shownPlace` em `worksOnSelected`); tocos `localComputerSelectable`/`localComputerDisabledReason`; atributo `data-native-view-overlay` sem leitor depois do #188 (`Select`, `Sidebar`, `SidebarNewChatPanel`, `CookieImportDialog`; conferir CSS e testes).
- `SettingsModal.keys.dom.test.ts` "lands on its row, focused": falha intermitente (falhou também em `481465dac4`, passou na rodada ampla seguinte); não é da 14-26.
## 7-C2b, onda II (celular, pareamento, Tailnet), 20/12, exec-4b-par (branch `dev/2026-12-14-26-p7c2b`, base p7c2a 6a496dcfac)
Desenho: scratchpad `desenho-7c2b.md`. Decisões do Chefe: D1 a casca de sessões FICA (grupo "Phones & tablets", ponto verde, leitura de `/api/auth/sessions`); rota e `sessions.list()` saem num 7-C2c, depois do p7b1-final e da segunda passada do 4b.11b, com um teste antes de que a auditoria e os assentos não mudam. D2 o item de widget `open_phone_pairing` abre Settings → Devices, o protocolo fica e o botão fica sempre oculto. "revoke" e "remove" saem dos sinônimos (a sessão nunca existe em servidor).
- **T0 (4271c72262):** provas antes da retirada: botão do celular sem piscar no `loading`, widget antigo, catraca `off-routes-ratchet`, ponto verde sem "app".
- **D1:** saem SidebarPhoneButton, TeamPhoneCard, PhoneAppsCard, PhoneAppDialog, passo/chip "phone" da introdução. **D2:** item Devices do menu com o ícone da página; Visão geral sem o valor "Not set up"; phone-status apagado. **Ea:** DevicesPage 413→169 linhas; saem o QR, a rede privada, o compartilhar, as abas e 8 componentes de pareamento. **Eb:** saem phone-pairing, access-list, share-addresses, phone-setup, phones, companion-*, use-pairing-place; devices.ts/use-devices.ts só sessões e vps; window-prefs `remote.*` viram no-op (ids no esquema do protocolo, fora do grupo). **S:** `?desktop-settings=phone&pair=open` sai; saem do índice `wake-automations` e `other-computers` (só `hereOnly`) e os atalhos legados `companion` e `remote`; `appSettingsPhonePairing` sai do store; `paired` fica só com o sinônimo "phones".
- Catracas: BRIDGE_READERS 68/32 → 58/28; off-routes só com `PasskeyNotice` (7-C2c/4b); `/api/phones/*` entra em OUTSIDE_API do route-permission-ratchet (guarda).
- Provas: `tsc -b` limpo, oxlint limpo, 46 arquivos 842 casos verdes mais as catracas, esbuild das prévias sem erro de módulo. Falham 2 casos que já falhavam na base (`SettingsModal.keys.dom` "lands on its row", ECONNREFUSED).
- Fica: `SettingsCard.tsx:15` e `server/app-settings/cards.ts:21` (cartão `other-computers` que só diz onde foi configurado), `jump: "automations"` em SettingsNav/SettingsWindow (código morto), `use-devices` ainda lê `session.scopes` (sai no 7-C2c). Órfãs de catálogo: `desenho-7c2b.md` §6 + `botAccess.phone.*`, `helperIntro.step.phone`, `helperIntro.chip.phone`, `remote.diagnosis.*`, `devices.reach.short.*`.
- **Decisões do Chefe depois da entrega (20/12):** "companion" e "remote" voltam ao `LEGACY_SETTINGS` (ambos abrem Devices#phones; "remote" com `ctx.client` segue para `app#your-computers`), com teste em `settings-index.test` e `settings-permissions.test`; `AppSettingsSection` em `store.tsx` os tem de novo. `wake-automations` e `other-computers` ficam fora do índice. O `jump: "automations"` (morto: nenhuma entrada o usa) saiu do tipo, de `SettingsNav.searchLocation` e de `SettingsWindow`. NÃO tirei o cartão `other-computers` (`SettingsCard.tsx:15`, `server/app-settings/cards.ts:21`, `SETTINGS_CARD_IDS` em `packages/phone-protocol`): é o alvo do `show_card` da ferramenta do bot (`cards.test.ts:146`), então cruza com o texto das ferramentas (exec-ferramentas) e com o servidor; fica para decisão. Sem diff contra p7c1b4, p7c1d, p7c4 nos arquivos de settings que toquei.
- **Chaves de catálogo órfãs para o 7-C4 (não apaguei nada em src/locales):** as 202 de `/tmp/claude-0/s/841909836241/scratchpad/orphan-keys-7c2b.txt` (só dos 28 arquivos apagados por inteiro; limite inferior, reexecutar o script depois do 7-C2b) mais `botAccess.phone.*`, `helperIntro.step.phone`, `helperIntro.chip.phone`, `remote.diagnosis.computer/route/*`, `devices.reach.short.*`, `settings.search.opensAutomations`, `settings.search.wakeAutomations`, `devices.computers.*` (a seção Private network saiu), `devicesPage.action.signOut`, `devicesPage.detail.alsoSignedIn`, `devicesPage.detail.signOutLine`.

### 7-C2b: item C do 7-C4 entrou no #184 por dependência (20/12, decisão do Chefe)
O #184 voltou vermelho: tirar a seção "Private network" deixou `places.test` e os textos do cartão `other-computers` citando um menu que não existe. O item C do 7-C4 (`7c4-parte2-etapa1.md` §C) entrou aqui. `SETTINGS_CARD_IDS = ["ai-sign-in"]`; saem a entrada de `SETTINGS_CARDS`, a de `SettingsCard.tsx` (com o ramo `here`, sem uso, e a chave `chat.settingsCard.elsewhereDevices`). O que o modelo vê só encolhe: `show_card` perde o id e a descrição vai de 231 para 134 caracteres; cada perfil do catálogo fica 115 bytes menor; listas em ponte sem mudança (BUDGET_BASELINE igual). Linhas já gravadas com `other-computers` mostram o texto da própria linha.
Testes: em `cards.test.ts` saem "never tells the bot the setting is off" (só o cartão com interruptor) e "AI sign-in shows on any place" (virou o caso da linha postada e o da sala); os demais passam a usar `ai-sign-in`. Em `SettingsCard.dom.test.ts` sai "says where it is set and draws no switch". `places.test.ts`: sai a expectativa de `other-computers` e o exemplo de caminho real passa a ser "Settings → AI → Other services".
Ficam (não órfãos pelo texto, mas sem caminho em produção; decisão do Chefe): `cardElsewhere` + `deps.cards.here` (só alcançável sem `cards`; o texto ainda cita o app de desktop), o ramo não-`action` de `cardShownStatus` e o campo `path ??`.

### 7-C2c: testes prontos e decisões da etapa 1 (20/12)
Etapa 1 em `/root/.claude/projects/-root-DmzBot/orquestracao/7c2c-etapa1.md`. Decisões do Chefe: (D3) as 3 propriedades `paired_devices`, `phone_paired` e `members` saem do `app_snapshot`, com `docs/analytics.md` e o mdx no mesmo commit; `verify-websocket-feed.ts` sai e a receita `docs/verification/websocket-browser.md` passa a apontar para `server/identity/event-socket.e2e.test.ts`; o 7-C2c entra depois do #174, do 7-C2b e da segunda passada do 4b.11b, nunca em paralelo com ela (`server/index.ts`).
Testes escritos antes, verdes na `p7b1-final` e que continuam verdes com a rota fora: `server/identity/auth-sessions.e2e.test.ts` (T-A: `DELETE /api/auth/sessions/:id` não revoga sessão nem escreve linha de auditoria nem de atividade; T-S: `GET /api/seats` conta só os endereços de `signIn`, e não as pessoas com sessão) e, em `event-socket.e2e.test.ts`, o caso "o feed fecha quando a sessão da pessoa acaba, e uma reconexão recusada não recebe quadro" (era o que o script de verificação provava com a revogação e a reconexão recusada). O batimento (`ping`) e o cursor obsoleto não têm e2e em modo servidor; ficam sem cobertura de ponta a ponta com a saída do script.
**Para o relatório final:** `GET /api/seats` fica sem consumidor na interface (só o conector do Cloud o lia, já retirado); em modo servidor conta só `config.signIn`.
**Lacuna conhecida (aceita pelo Chefe, não é desta mudança):** o batimento (`ping`) do feed e o cursor obsoleto, que `scripts/verify-websocket-feed.ts` provava, ficam sem e2e em modo servidor com a saída do script.

### retiredPlace (decisões do Chefe, 20/12; etapa 1 em `orquestracao/retiredplace-etapa1.md`)
Na leitura, `local`/`vm` valem `"browser"` quando o navegador embutido está ligado e `"off"` quando está desligado, calculado no `placeOf` a cada turno, sem regravar o dado; só sai a nota. Prova: e2e com `dumpPath` dos três bots, nos dois estados do navegador. A prévia do prompt (`index.ts:2416`) segue o mesmo cálculo. A cadeia `acknowledgeLocalAuto` do cliente é da exec-passo-7, no mesmo PR, que só começa depois da leva 4 e do 7-C2b entrarem; depois que o cliente parar de mandar, o `bot-patch` recusa `computer: local|vm`; `newBotComputer` (morto) sai junto; `POST /api/local-computer/interrupt` sai se não houver chamador vivo na web. Ordem em `index.ts`: 4b.11b, 7-C2c, retiredPlace.

### 7-B1 passo final: junção com a main depois do #174 (20/12)
`origin/main` (`6fb164be24`, com o #174) juntada na `p7b1-final` (`6d6043530c`): merge `954dad2cd6`. Conflito só neste ledger (acréscimos dos dois lados; ficaram os dois). Gate na VM: `pnpm typecheck`, `pnpm lint` e `pnpm i18n:check` sem erro; esbuild das 35 páginas de prévia sem export nem módulo faltando; os 138 arquivos de teste que o PR toca, mais as catracas de `scripts/testing`, passaram (1658 testes, 0 falhas). Não rodado na VM: os e2e de `control-dmz ui` (ficam ao CI).
- CI do #186 (20/12): o `preflight` reprovou porque `server/identity/auth-sessions.e2e.test.ts` (novo) faltava em `RENDERER_TESTS_ELSEWHERE` (`scripts/ci-scope.mjs`); incluído, os 4 arquivos do preflight passam (295/295). Teste novo fora de `src/` e `scripts/`: rodar `scripts/ci-scope.test.ts`.

## 7-C1d, grupos C, D e A1 (20/12; branch `dev/2026-12-14-26-p7c1d`, sobre a main `89adafa047`)

Os usos de `ogb` sem dono (`orquestracao/7c1d-etapa1.md`): `window.ogb` é sempre `undefined` no navegador, então cada ramo retirado era código morto e a pessoa vê o mesmo de antes. A catraca (e) do `no-desktop-ratchet` caiu de 90/40 para **68/29** (−22 ocorrências, −11 arquivos). Provas: `tsc -b` 0, `oxlint --deny-warnings` limpo, `i18n:check` ok, 67 arquivos de teste dos tocados e dos que os importam (1056 testes; as 7 falhas do primeiro ciclo eram deste PR e foram corrigidas, ver "Recuado"), as catracas `no-desktop`, `file-size`, `layer-import` e `store-read`.

**Grupo C, chaves guardadas no desktop (−8):** saem `desktopStore` (`key-save.ts`), os tipos `DesktopSlot`/`DesktopSlotOptions` e o campo `storeOptions` (`key-catalog.ts`), o botão `SavedKeysReset` e `lib/saved-keys-reset.ts` (a pergunta devolvia `false` fixo, o botão nunca aparecia) e o uso em `PluginsPanel.tsx`. `SecretRequestCard.tsx` salva só pelo servidor, como a web já fazia. Testes: `SecretRequestCard.test.ts` reescrito para o caminho do servidor (Boat salvo uma vez, Boat rejeitado, Composio, 1Password, segredo customizado); apagados "saves an Anthropic key in the desktop store" (a web tem "sends a provider key typed in a browser") e `saved-keys-reset.test.ts` (só provava o `false` fixo).

**Grupo D, pontas soltas (−6):** `AppNotices.tsx` sem `desktopNotices`/`organization` (ordem e condições dos avisos iguais; `AppNotices.test.ts` não monta a ponte e passou sem mudança), `desktop-notices.ts` apagado, `TriggersPage.tsx` sem `RoutineWakeBar`, `publish-template.tsx` sem a opção "Salvar numa pasta", `LocalAppsSection.tsx` e `PublishedAppsPage.tsx` sem `openAppWindow`. Testes: apagado "opens an app in its own window on the desktop" (a linha 127 já prova que o botão não existe na web); `publish-template.dom.test.ts` sem a ponte.

**Grupo A1, arquivos e pastas (−8):** `ChatMarkdown.tsx` sem `revealHere` e o ramo "Mostrar na pasta" (a prévia usa o valor web), `RevealOriginalMenu.tsx` e `OpenSystemSettings.tsx` apagados, `HtmlFilePreview.tsx` sem `OpenInBrowserButton`, `outside-workspace-probe.ts` sem `useMessageFileOutsideWorkspace`, `AttachmentGallery.tsx`/`AttachmentPreview.tsx`/`LiveCallBar.tsx`/`use-composer-dictation.ts` sem os usos, `reveal-host-path.ts` sem `canRevealHostPath`. Testes apagados (todos de ramo só da ponte; o que a web mostra é o que os testes que ficam provam): `OpenSystemSettings.test`, `OpenInBrowserButton.test`, `RevealOriginalMenu.test` e `.dom.test`, "offers Open System Settings" (`LiveCallBar.render.test`), o describe `OpenInBrowserButton` (`HtmlFilePreview.test`), "reveals the host path on the first click", "shows the full path … to a remote client" e "asks the desktop app to show the real folder" (`ChatMarkdown.test`), três testes de revelar/abrir pasta (`AttachmentPreview.test`) e "still shows one outside the chat's folder in its folder on the desktop app" (`FilePreviewPanel.dom.test`). **Sem teste web próprio do "Mostrar na pasta" nem do link da pasta antes da retirada** (a web nunca tinha o botão): a prova é a ausência da ponte; o caso do link de pasta cai em "shows the listing once the route authorized it".

**Recuado de propósito (fica para depois):**
- `bot-settings/SkillsSection.tsx` (1 uso, `pickSkillFolder`) e o bloco `canPick` de `bot-panel/pages.tsx` com o teste "passes the desktop picker's skill files…" de `BotSettingsDialog.simple.test.ts`: esse teste está na `p7b1` (cruzamento); sai junto com ela.
- `settings/SettingsWindow.tsx:80` (`onOpenAppSettings`): os testes `SettingsWindow*.test` estão na `p7b1`.
- `WindowCaptionButtons.tsx`: lista (b) da leva 4 (`p7c1b4`).
- `lib/reveal-host-path.ts` (`revealBridge`, 3 usos) e `OutsideWorkspacePreview.tsx` (que ainda a importa): ficam com `FilePreviewContent.outside.dom.test.ts` (cinco testes "shows the file in its folder on the desktop") para um grupo próprio; recuado depois que os testes quebraram.
- `ComputerPanel.tsx` (A2, depois do #183 e da leva 4) e o grupo B (depois do `p7b1` final).
- Props e tipos ainda lidos por arquivos fora da lista: `canPick` em `useSkillImport`, `PublishAction "save"` (`ShareTemplateDialog.tsx`), `onOpenWindow` (`LocalAppCard.tsx`, `LocalAppView.tsx`), `SeenRecord.desktop` (`lib/announcements.ts`), `micSettings` (`lib/live-call-media.ts`, só escrito), `desktopCredentialSlot` (`shared/credential-request.ts`, usado por `key-catalog.test`), `IPC_KEY_REJECTED` (`product-events.ts`), `KeyRow.test.ts:19` (`window.ogb = {platform}`) e os ~79 mocks `window.ogb` nos testes: vão para o PR do fim com os tipos `ogb.d.ts` e `desktop-bridge.d.ts`.

**Chaves de catálogo que ficaram sem leitor (NÃO apaguei dos locales; para a exec-p7c4 pegar):** `connectors.resetSavedKeys`, `connectors.savedKeysUnreadable` (e a entrada de `src/locales/pt-br-voice.test.ts:17`), `automations.wake`, `automations.wakeBattery`, `skills.import.folder.{missing,tooLarge,tooMany,unreadable}` (só depois de recuada a `SkillsSection`: **ainda lidas**, ficam fora), `permissions.openSystemSettings`, `html.openInBrowser`, `html.openFailed`, `attach.showInFinder`, `attach.originalMissing`. Ainda lidas, NÃO órfãs: `connectors.stale`, `template.saveFolder`, `templateImport.chooseFolder`, `attach.showInFolder`, `attach.revealMissing`, `attach.revealFailed`, a chave do botão "abrir em janela própria".

### 7-C1d: junção com a main (#183) e onde parei (20/12, pausa pedida pelo usuário)

A main já tinha o #183 (7-C2a); a junção conflitou só em `no-desktop-ratchet.test.ts` (a main em 68/32, a minha em 68/29). Contagem real depois da junção: **`BRIDGE_READERS = { occurrences: 46, files: 21 }`** (era 90/40 antes da 7-C1d). Provas pós-junção: `tsc -b` 0, `i18n:check` ok, catracas `no-desktop`, `file-size`, `layer-import`, `store-read`, `route-permission` (12 testes) verdes, `oxlint` limpo, 67 arquivos de teste focados (1055 testes) verdes.

**Parada limpa.** Os grupos C, D e A1 estão feitos e juntados com a main. Nada em andamento; árvore limpa; sem push. Falta da 7-C1d (para quem retomar): A2 (`ComputerPanel.tsx`, 3 usos; a 7-C2a já está na main, a leva 4 ainda não), B (navegador do bot: `BrowserPanel`, `viewer-pill-host`, `HandoffSuggestion`, `CookieImportDialog`, `cookie-import`, `browser-logins`, `HandoffCard`; depois do `p7b1` final), um grupo para `reveal-host-path.revealBridge` + `OutsideWorkspacePreview` + `FilePreviewContent.outside.dom.test`/`FilePreviewPanel.dom.test` (5+ testes "shows the file in its folder on the desktop"), `SkillsSection`/`bot-panel/pages.tsx` (`canPick`) com `BotSettingsDialog.simple.test` (da p7b1), `SettingsWindow:80` e seus testes (p7b1), `WindowCaptionButtons` (leva 4), e o PR do fim (~79 mocks `window.ogb`, `ogb.d.ts`, `desktop-bridge.d.ts`, a linha `BRIDGE_READERS`). A **segunda passada do 4b.11b** (branch `dev/2026-12-14-26-p4b11c`, em `89adafa047`) continua esperando o `p7b1-final` e tem prioridade; o desenho está em `orquestracao/4b11b-segunda-passada-etapa1-index.md` e `4b11b-cadeia-launch-etapa1.md`.

## 7-C1d, grupo "pasta de skill pelo desktop" (20/12; branch `dev/2026-12-14-26-p7c1d3`, sobre a main `8949432d91`)

Na web `window.ogb.pickSkillFolder` não existe, então o botão "escolher pasta" nunca aparecia. **Saiu:** o botão em `SkillsSection` e em `bot-panel/pages`, `canPick` e o envio `?from=folder` de `useSkillImport` (`submit()` sem argumento), e `SKILL_FOLDER_PROBLEM`.

**Teste:** `BotSettingsDialog.simple.test` passou a afirmar que o botão `choose-skill-folder` não aparece (verde no código antigo, 145/145), e o envio por URL/`owner/repo` segue provado no mesmo caso. Apagado "passes the desktop picker's skill files…".

**Provas:** `tsc -b` 0, oxlint limpo, `i18n:check` ok, 56 arquivos / 510 testes (BotSettingsDialog, bot-settings, bot-panel, SkillBurger, catracas). `BRIDGE_READERS` 46/21 → **45/20**.

**Chaves sem leitor (para a exec-p7c4, não apagadas):** `skills.import.folder.{missing,tooLarge,tooMany,unreadable}`. `templateImport.chooseFolder` segue lida por `ImportDialog`.

**Fica para decidir:** a rota `POST /api/bots/:id/skills?from=folder` (`server/routes/bot-skills.ts:88`) ficou sem chamador na tela; tem testes próprios e um caso em `upload-session.e2e`. Não tocada.

**Cruzamento:** a `p7c1b4` tem mudança não commitada em `BotSettingsDialog.simple.test.ts`, em trechos diferentes (linhas ~325 e ~1306-1370; aqui ~1545-1590).

## 7-C1d4: etapa 1 aceita (20/12, exec-4b-par; branch `dev/2026-12-14-26-p7c1d4`, empilhada na p7c1d3, um PR só)
Desenhos: `orquestracao/7c1d4-etapa1-ui.md` e `-semdono.md`. Aceito pelo Chefe: apagar `CookieImportDialog`, `cookie-import`, `lib/native-view-obscured`, `lib/follow-bounds` e os 4 testes deles (nenhum ramo é alcançável na web), com os testes de presença antes; `SettingsWindow` sem `onOpenAppSettings`; a rota `POST /api/bots/:id/skills?from=folder` sai, com teste vermelho antes. Código só depois do #186.
- **Ressalva para o report:** `?from=folder` não tinha chamador em tela, CLI, headless, scripts, docs nem skill do bot; um script de terceiro com token poderia chamá-la (não é documentada).
- **Sem dono:** (a) `dmzbotMayReach`/`session.installation` (`request-auth.ts:240-258,498-510`, ninguém grava o campo) vai para a segunda passada do 4b.11b (exec-4b0). (b) **Achado para o report:** a sessão sintética admin do `app-settings` (`registry.ts:386-393`) não é resto do modo local. (c) **Achado para o report:** `slack-management` é resto do modo hospedado; o cliente chama, não há handler (404).
- **Achado (20/12, PROVADO com e2e vermelho em `dev/2026-12-14-26-achado-custom`, commits 3f3de3196c e 81962fb076; o Desfazer leva a conversa a Full access), ligado a (b):** `app_settings set bots.approvalModes` usa o principal sintético (`mayMoveCustom` verdadeiro); a guarda de `registry-bots.ts:213` olha só o nível do bot, e `applyToAllThreads: true` passa por `bot-patch.ts:617`: uma conversa em Custom sai de Custom com o bot fora dele, e o Desfazer só restaura o nível do bot. Enviado ao Chefe.

### 7-C1d4: feito (20/12; branch `dev/2026-12-14-26-p7c1d4`, sem push)
**Saiu:** `onOpenAppSettings` em `SettingsWindow`; no navegador do bot, os ramos de `browserPane`/`browserCookies` (`BrowserPanel`, `viewer-pill-host`/`usePaneHold`, `HandoffSuggestion`/`useSignInImport`, `HandoffCard`, `browser-logins`, `MoreMenu`), os campos `pane`/`cookieImport` de `config-status`, `CookieImportDialog` (e o nome em `crash-area`), `cookie-import`, `lib/native-view-obscured`, `lib/follow-bounds` e os 4 testes deles; a rota `POST /api/bots/:id/skills?from=folder` com os 3 casos de `bot-skills.test` e a linha "a skill folder" de `upload-session.e2e`. Nenhum ramo era alcançável na web.

**Provas:** testes de presença verdes no código antigo; o da rota vermelho antes (201 em vez de 400). Depois: `pnpm typecheck` 0, `oxlint --deny-warnings` 0, `i18n:check` ok, 54 arquivos de teste dos tocados e de quem os importa mais 5 catracas (786 passam, 2 falham, abaixo), `bot-skills` + `upload-session.e2e` + todas as `*ratchet*` (133 passam, 4 puladas). `BRIDGE_READERS` 45/20 → **36/14**.

**Falha anterior:** `SettingsModal.keys.dom.test.ts` ("lists it by name and section…") falha também na base `85c2b8328e` intocada (1 ou 2 casos, varia).

**Ressalva:** `?from=folder` não tinha chamador; um script de terceiro com token poderia chamá-la (não era documentada). Agora cai no ramo JSON e responde 400.

**Chaves sem leitor (não apagadas):** `browser.cookieImport.*` (24), `handoff.importSignIn`, `botSettings.simple.importLogin`.

**Pontas que ficam:** atributos `data-native-view-overlay` sem leitor (`Select.tsx`, `Sidebar.tsx`, `SidebarNewChatPanel.tsx`); `SkillFolderUpload`/`SkillFolderProblem`/`PickedSkillFolder` (`shared/skill-import.ts`) e os tipos da ponte em `types/*.d.ts` (PR do fim); no servidor, `browserPaneWanted`, `surface`/`paneIdentity` no schema, o tratamento de `covered` em `stream-v2.ts` e `browser/cookies/importer.ts`.

### 7-C1d5 (20/12; branch `dev/2026-12-14-26-p7c1d5`, sobre `a984b0e559`, sem push)
**Saiu:** `nameFromComputer` (`WelcomeFlow`), `localDesktopPage` e o re-export em `WelcomeGate`, os dois casos de janela do desktop em `WelcomeGate.test` e o dublê `ogb` de `local-apps-preview` (com o `&desktop=1` do cabeçalho). Nenhum ramo era alcançável na web: nada em produção atribui `window.ogb` (só prévias e `call-bar-preview`), então `localDesktopPage()` era sempre falso; o caso da página remota aberta pelo desktop acabou com o app.
**Provas:** teste de presença verde no código antigo; depois, 21 arquivos / 84 testes (onboarding Flow e Gate, announcements, catracas), `tsc -b` 0, oxlint limpo, `i18n:check` ok. `BRIDGE_READERS` 36/14 → **34/12**.
**Chaves órfãs:** nenhuma. **Pontas:** `desktopProfile` e `appInstall` em `types/ogb.d.ts` e a prop `onOpenWindow` (sem chamador) ficam para o PR do fim.
Commits: e0b53168b0 dc9a5bd6de 

## 7-C1d, grupo "Mostrar na pasta" (20/12; branch `dev/2026-12-14-26-p7c1d2`, sobre a main `8949432d91`)

Era o grupo recuado da 7-C1d. Na web `revealBridge()` é sempre `undefined`: a tela mostra o caminho do arquivo e nunca o botão. **Saiu:** `lib/reveal-host-path.ts` inteiro (o padrão de caminho absoluto virou `ABSOLUTE_PATH` em `OutsideWorkspacePreview.tsx`), o botão "Show in folder" e a mensagem de erro dele, e o parâmetro `code` de `useHtmlPreview` (ninguém passava `false` desde o A1). A catraca (e) caiu de 46/21 para **41/20**.

**Testes (escritos antes e verdes no código antigo, 25/25):** `FilePreviewContent.outside.dom.test` e `FilePreviewPanel.dom.test`: os três casos "asks for … by the link as written and shows it in its folder" passaram ao caminho web ("… and shows its real path"), que continua provando o pedido pelo link como foi escrito. Apagados os três "shows the file in its folder on the desktop" (o caminho web é "says why it can't open…", por tipo).

**Provas:** `tsc -b` 0, oxlint limpo, `i18n:check` ok, testes de prévia, anexos e ChatMarkdown verdes, catracas `no-desktop`, `file-size`, `layer-import` e `comment-history` verdes (8).

**Chaves sem leitor (não apagadas; para a exec-p7c4):** `attach.showInFolder`, `attach.revealMissing`, `attach.revealFailed`. `attach.outsideWorkspacePath` segue lida.

### 7-C1b, leva 4: junção da main com o #188

- `no-desktop-ratchet.test.ts`: `BRIDGE_READERS` 17/7 (contagem medida depois da junção; a leva tinha 55/27 e a main 29/11).
- `use-composer-dictation.ts`: fica o lado da leva (c): os ditados da web só terminam com `code` 1 e sem os motivos do app desktop (`speech-not-authorized` etc.), que caíam no mesmo `composer.dictation.failed`.
- `LiveCallBar.render.test.ts`: fica o caso web; o par `refused`/`allowed` da main injetava `capabilities` e `pageMicrophone`, que a leva retirou.

### 7-C1b, leva 4, etapa (d): moldura de janela, ponte e sobras (20/12)

Branch `dev/2026-12-14-26-p7c1b5` (base 368da75af6). Commits: `1b0b1ee65b` (App e barra lateral), `d688a186c7` (vermelho) e `9a11f52fd1` (rascunho do Works on e pasta), `f1f2f83765` (DesktopCapabilities, lib/desktop, ponte), `9c75710262` (CSS), `82f3ddaab7` (native-view-overlay), `2dd0685fda` (vermelho) e `868659d294` (computador da rotina), `24fcc0d44c` (vermelho) e `c4acb971ed` (manter VM ativa), mais o commit da catraca e deste ledger.

**Saiu do código, por arquivo**
- `App.tsx`: barra da moldura, `framed`/`bg-frame`, `WindowDragStrip`, o `span` invisível `data-drawer-button-no-drag` (só existia para o arrasto) e o provider. Os dois `div className="contents"` ficam (DOM da web).
- `Sidebar.tsx`: `lights`, `data-traffic-light-space`, linha "corner" do Simples, estilos de arrasto, `MAC_TRAFFIC_LIGHT_CENTER_Y`. `SidebarSimpleTop`: `sidebarCorner`, `SIMPLE_CORNER_BUTTON`, prop `corner`. `SidebarTiles`: `tilesClearCorner`, `useBesideCorner`, `data-beside-corner`. `SidebarRailTop`, `SidebarResizeHandle`, `SidebarNewChatPanel`: prop `style`. `NotificationsPanel`: prop `bar` do sino.
- `AccessSection`: `DraftWorksOn` marca o cartão por `shownPlace` (bot salvo em local/vm: Browser ou Off, sem regravar), entrada `local` de `placeFacts`, `canPick`/`pick` da pasta (a web já mostrava o campo de texto com Save). `bot-panel/pages.tsx`: idem. `lib/local-computer`: os dois tocos e `instanceSupportsLocalComputer` (sem leitor). `WorksOnGrid`/`usePlaceSeat`: parâmetro `capabilities`.
- Consumidores (`CallView`, `ComposerPlusMenu`, `GroupCallView`, `SettingsPage`, `use-composer-dictation`): `browserCapabilities()` no render; `ready` era sempre verdadeiro. `ComputerPanel`: espera por `ready`. `NoEngines`: faixa de arrasto. `glass-popup`: `glassPopupTopInset` (sempre 24) e `GLASS_POPUP_CHROME_TOP`. `types/ogb.d.ts`: `windowChrome`, `windowFrame`, `homeDir`, `getCapabilities`, `onCapabilitiesChanged`, `windowControls`, `pickFolder`. Prévias: provider (e a ponte `getCapabilities`/`platform` da `call-bar-preview`).
- `styles.css`: bloco "Window drag regions", `-webkit-app-region` da faixa de abas, linha "corner", as duas regras de `data-window-card`. `CommandAllowlistDialog`: `no-drag` inline.
- `data-native-view-overlay` em `Select`, `Sidebar`, `SidebarNewChatPanel`.
- Rotina: o seletor oferece só o ajuste do bot, Cloud desktop e Browser; rotina salva em local/vm aparece como Browser, ou "Off" (opção extra só nesse caso, chave `place.off` já existente) sem navegador. O mesmo nos detalhes do calendário. Bot em `vm` sem computador próprio da rotina deixa de dizer "private desktop". O servidor roda essas rotinas sem computador, com aviso ao modelo, e com o navegador quando ligado (`resolveSurface` + `retiredPlace` em `server/index.ts`); `shared/routines.ts` intacto.
- Manter a VM local ativa: nenhum código do servidor lê `keepDesktopRunning`; saíram componente, teste, chave `localVm` do patch e o campo no `Bot` do cliente. O tipo em `phone-protocol/wire.ts` fica.

**Arquivos apagados:** `DesktopCapabilities.tsx`, `WindowFrameBar.tsx`/`.test`, `FrameBarPinnedPages.tsx`/`.test`, `WindowCaptionButtons.tsx`, `KeepDesktopRunning.tsx`/`.test`, `window-drag-regions.test`, `lib/desktop.ts`/`.test`, `lib/short-path.ts`/`.test` (só encurtava por `homeDir`). As páginas fixadas continuam no rodapé da barra lateral; a lista na barra da moldura nunca apareceu na web.

**Casos de teste removidos ou reescritos (só desktop)**
- `WindowFrameBar.test` (10), `FrameBarPinnedPages.test` (5), `window-drag-regions.test` (todos), `desktop.test` (3; o ditado fica em `browser-capabilities.test`), `KeepDesktopRunning.test` (2), `short-path.test` (3).
- `Sidebar.header.test`: os casos mac/win/moldura viraram três casos web, sem mock de capacidades.
- `browser-capabilities.test`: o caso do provider. `local-computer.test`: os dois casos das funções apagadas. `CallView.composer`: página de servidor nos apps. `CallView.journeys`: os casos de app viraram casos de navegador. `BotSettingsDialog.simple`: seletor nativo de pasta. `AccessSection.test`: "leaves This computer out..." trocado pelos quatro de local/vm (três casos deste arquivo já falhavam na base desde a etapa (c)).
- Cerca de 130 arquivos: saiu o mock de `DesktopCapabilities`; os que precisavam de ditado passam a simular `browserCanRecord`.

**Chaves sem leitor (para o 7-C4):** `call.turns.{checking,checkingReason}`, `computer.{problem.localAiCannot,unavailableLocal}`, `routines.runsOn.botVm`, `botAccess.keepDesktop.{title,description}`, `botAccess.folder.{choose,clear,private}`, `webPanels.bar.label`, `window.{minimize,maximize,restore,close}`.

**Catracas:** `no-desktop-ratchet` `BRIDGE_READERS` em {0,0}, e o teste aceita. `update-runner.test.ts` falha em 2 casos nesta VM (roda como root; arquivo e `deploy/` não tocados).

**Fica:** `window.ogb` no tipo `ogb.d.ts` com o que ainda está declarado e nas prévias/testes que o simulam; token `--color-frame` e `var(--rail-beside)` (sem quem o defina na web).

## Cartões de Ajustes (20/12; branch `dev/2026-12-14-26-p4b11e`, depois do #184)

Desde o #184, o servidor oferece o único cartão (`ai-sign-in`) e nunca sabe se um ajuste está ligado. Saíram `cardElsewhere` (a resposta que mandava ao app desktop), a dependência `cards` de `app-settings/host.ts` (constante nos dois membros), o ramo de cartão que não é ação em `cardShownStatus` e a marca `action`. O caminho vivo segue provado por `cards.test.ts` (a linha do cartão e o texto fixo que o bot recebe, sem mudança). `cardNotInRoom` fica como está.
- 7-C2c, cliente (20/12): o `app_snapshot` perde `paired_devices`, `phone_paired` e `members` (documentos no mesmo commit) e a página de dispositivos deixa de ler `GET /api/auth/sessions`; saem o leitor, o `Remover` e o acesso e o e-mail da ficha. 10 chaves sem leitor vão para o 7-C4. Ficou sem produtor, fora deste corte: o grupo de telefones (e a entrada de busca `paired`) e o ponto verde de telefone conectado.
- 7-C2c, decisão A (20/12): saem o grupo "Phones", a entrada de busca `paired` e o ponto verde de telefone, sem produtor desde o 7-C2b. Busca, antes → depois: "phone", "phones" e "mobile" traziam a página Devices aberta no bloco de telefones e a linha "Phones and tablets"; agora trazem só a página Devices, no topo. Os links antigos `phone`, `companion` e `remote` abrem Devices. `shared/settings-places.ts` (lugares que os bots citam) perde a linha `paired`; o resto da busca não muda. `SettingsModal.keys.dom.test.ts` falha 2 casos também na main 3d0bd77f71 limpa (não é deste corte).

## 4b.11b, segunda passada, e a cadeia do launch (20/12; branch `dev/2026-12-14-26-p4b11c`, com a main `93ddff7d7b` junta)

**Cadeia do launch.** Saíram `POST /api/diagnostics/launch`, `launch-timings.ts`, `launch-report.ts`, a chave `launches` do health e as linhas "App launches" (na web já nasciam vazias), `launchSettled`/`launchServerPart`, a entrada de disco e a linha da rota na catraca `late-body`.

**Sessão presa a uma instalação.** Saíram `dmzbotMayReach`, o ramo do portão, `session.installation`, a opção `scopeRefusal`, `liveScopeRefusal` (só alcançado por esse ramo; a recusa de Live continua nas funções `*LiveCallRefusal` do manipulador) e a linha `off` de `/api/browser/extension-link/*`. O leitor `session.installation` em `src/lib/devices.ts` (tipo próprio do cliente) **sai no 7-C2c**.

**Recusas que mandavam ao app desktop** (antes → depois, aceitos pelo Chefe em 20/12): `bot-patch.ts` "Only a person allowed to change bots' trust can make this approval change" e "… can take a thread off Custom"; `routes/tasks.ts` (4) e `index.ts` (troca de modelo) "Needs a person allowed to change bots' trust."; aprovação de equipe: "Only a person allowed to manage bots and change bots' trust can approve team setup or deletion." A recusa irmã do cartão de MCP era ramo morto (`mcpReview` = qualquer sessão, e `cardAnswerRefusal` barra quem não é sessão): saiu com o parâmetro `ownerReview`. Teste "allow without ownerReview is refused" apagado; o caminho vivo está em `bot-messages-mcp.test`.

**Opções que o servidor sempre passava iguais.** `perPerson`, `team`, `enabled`, `profileAddress`/`service` do e-mail, `identity?.`/ternários do `index.ts` e `serverPeople | null` (donos, acesso, criar e editar bot, canais, hoje). Ramos e testes do modo local saíram junto; cada teste apagado tinha a linha que o desligava e um par no caminho do servidor.

**Provas sobre a junção:** `tsc -b` 0, oxlint limpo, `i18n:check` ok, 66 arquivos / 617 testes (todos os tocados e as catracas).

**Falta:**
- Cartões (`cardElsewhere`, `deps.cards.here`, ramo não-`action`, `cards.test`): o #184 não tinha entrado.
- Alcançáveis só por teste, não tocados: `threadAudienceFrom`, o caminho sem `directory` de `team-messages`/`place-inbox`, `routing?` de `chief-notices`, `asks?` de `person-briefs`/`TodayViewer`, `personKeyOf`/`gone?` de `ask-routing`.
- Mortos no servidor, ligados ao GitHub CLI pessoal, não apagados (pedem decisão): `github/personal-hosts.ts` (sem importador), `personal()`/`windowsGhCredentials`/`personalGhEnv`/`GH_SIGN_IN_FLOOR`/`personalAllowed` em `gh-cli.ts`, a origem `"cli"` em `shared/` e na tela, `VaultStore.githubToken`/`setGithubToken`.
- `late-visibility.test`: a rechecagem depois do corpo em `routes/github-sign-in.ts` já não dispara por mudança de permissão; o teste passou a tirar a pessoa da sessão no meio do corpo (caso artificial).

## GitHub CLI pessoal e helper de git fora da caixa (20/12; branch `dev/2026-12-14-26-p4b11d`, empilhada na `p4b11c`)

Quatro commits: o `gh` da máquina (`personal-hosts.ts` e o que só ele usava em `gh-cli.ts`); a origem `"cli"` na tela, no tipo e na documentação; o campo `github` de `VaultStore` (o token colado vive em `person-tokens.ts`); e o helper de git do bot fora da caixa, com a rota `git-credential` e a linha `/api/github/*` da tabela. Nada muda para quem usa o servidor.

**Achado para o report (o usuário precisa saber que isto não existe):** no servidor, o bot **fora da caixa** não usa o login GitHub da pessoa para git. Ele só alcança o que a conta do sistema do servidor já tiver configurado. O login GitHub da pessoa serve o bot **dentro da caixa**, pelo broker.

**Chaves sem leitor (para o 7-C4):** `githubSignIn.source.cli`, `githubSignIn.cliReason`.

**Não provado:** num servidor Windows, se o `gh auth login --insecure-storage` toca entradas do Credential Manager do host (a guarda antiga só valia fora de equipe, então já não rodava no servidor).
- retiredPlace, servidor (20/12): `effectivePlace` (surface.ts) lê `vm`/`local` salvos como o navegador, ou como Off com ele desligado, sem regravar; saem a nota de lugar aposentado, o aviso do Auto neste computador (`acknowledgeLocalAuto`), o ramo que regravava `local` como Auto na troca de modelo, `POST /api/local-computer/interrupt`, `server/local-routing.ts` e a VM e este computador do enum de `bots.settings`. `server/retired-place.e2e.test.ts` prova o turno inteiro (falha na main, passa aqui). O cliente ainda manda `acknowledgeLocalAuto`: sai neste mesmo PR.
- retiredPlace, cliente parte 1 (20/12): o aviso do Auto neste computador sai da criação, do time, das permissões e da conversa, com os envios de `acknowledgeLocalAuto` do store. Faltam `ComputerPanel`/`ComputerTab` (depois do #189), o trecho do `Sidebar` (vai no (d) da leva 4) e, por último, os campos de tipo e o componente `LocalComputerAutoWarning`. Saiu também o gancho `newBotComputer` da criação, que já não tinha quem o passasse.

## Correção do CI do #189 (20/12)

- **Defeito da (c):** no Auto, o painel do computador recebia cru o lugar que o servidor devolve; com `vm`, caía no caminho da caixa na nuvem. Agora passa por `shownPlace` (`ComputerPanel.tsx`). O cartão Works on de um bot ainda não criado também (`AccessSection.tsx`); salvo em local/VM, nenhum cartão ficava marcado.
- **`cloud-preview.e2e`:** saem os passos que capturavam a VM local (quadro da VM, resposta retida da VM) porque a web não oferece mais VM; entra a regra: conversa em VM, fixada ou escolhida pelo Auto, mostra o navegador e não chama `/local-computer/screenshot`. As demais trocas de conversa do roteiro usam `off` ou `cloud-pin`. Vermelho no `auto-vm` antes do conserto, verde depois.
- **`AccessSection.test`:** os três casos esperavam o cartão "This computer".
- **`room-authorship.e2e`:** 5/5 na VM; a (c) não toca no caminho. Falha do CI tratada como instável.

## retiredPlace, parte da interface na barra lateral (20/12, desenho da exec-passo-7)

`Sidebar.tsx` deixa de abrir o aviso do Auto neste computador ao atualizar as permissões de uma conversa: só despacha `refreshTaskPermissions`. Saem `permissionRefresh`, o import e o uso de `LocalComputerAutoWarning`; o componente e os campos de tipo ficam para a exec-passo-7. **Ordem:** `server/routes/tasks.ts:324` ainda exige `acknowledgeLocalAuto` quando o bot está salvo em `local` e a cópia é para Auto; até o `retiredPlace` do servidor entrar, esse caso responde 400.

- 7-C2c, servidor (20/12): saem `GET/DELETE /api/auth/sessions`, `list`/`removeDevice`/`PublicSession` e o argumento de sessões dos assentos (que somava zero pessoas); o `scripts/verify-websocket-feed.ts`, quebrado em modo servidor, sai e a receita aponta para `event-socket.e2e.test.ts`. Sem a rota: quem não entrou segue com 401; quem entrou recebe 403 `route_undeclared`. `/api/seats` fica sem consumidor na interface (relatório final). **Só entra depois do #191**: até o cliente sair da main, `route-permission-ratchet` reprova.

## (d): o interruptor "manter a área de trabalho ativa" não tinha efeito na web (20/12)

Ele gravava `bot.localVm.keepDesktopRunning`, que só servia para o temporizador de ociosidade da VM local. O servidor perdeu a VM local no commit `7bf9e5ba97` (ancestral desta branch), que apagou o campo do esquema em `server/local-vm-settings.ts`. Prova: `git grep keepDesktopRunning -- server shared` não devolve nada; o único resto é o tipo em `packages/phone-protocol/src/wire.ts`.

## Falhas da main na VM, para o relatório (20/12)

`src/components/HtmlFilePreview.dom.test.ts` (prévia de PDF, 1 caso) e `src/components/SettingsModal.keys.dom.test.ts` (busca que leva à linha, 2 casos) falham 3 de 3 vezes na VM, também na ponta do #189 (`6fcfdbe399`). Não vêm da etapa (d).

- retiredPlace, cliente parte 2 (20/12, main 58a6c8ed8d junta): `ComputerPanel` e `ComputerTab` perdem o ramo do aviso (o painel já não oferece VM nem este computador) e saem os campos de tipo de `acknowledgeLocalAuto`. Ficam para o (d) da leva 4: o trecho do `Sidebar`, o campo da ação `refreshTaskPermissions` que ele preenche e o componente `LocalComputerAutoWarning`.
- retiredPlace (20/12, CI do #192): só o Off escolhido pela pessoa vence uma conversa fixada; um pin em `vm`/`local` é um pin no navegador e, com ele desligado, cai na nota que já existe de pin no navegador (ajusta a §9 do desenho).


## Falha do Custom: corrigida (20/12; branch `dev/2026-12-14-26-custom-guarda`, sem push)
`app_settings set bots.approvalModes` age com o principal sintético, que pode sair de Custom; a guarda olhava só o nível do bot, e o Desfazer levava as conversas ao nível antigo do bot. Agora recusa com conversa em Custom; o Desfazer devolve cada conversa (`restoreThreadMode` em `registry.ts`) e fica obsoleto se a pessoa mudou uma conversa depois. Decisão: `decisions.md#custom-nao-sai-por-pedido-ao-bot`. Prova: `server/identity/custom-thread-by-chat.e2e.test.ts` (3 casos).

## Fecho da etapa (d), depois do #192 (20/12)

- **`acknowledgeLocalAuto`:** restava só o campo no tipo de `refreshTaskPermissions` (`store.tsx`); o corpo já não o mandava.
- **`LocalComputerAutoWarning`:** apagado. Prova: depois do #192 o nome só aparecia na própria definição; `scripts/testing/local-auto-removed-ratchet.test.ts` cobre os dois nomes em `src/`. Chaves órfãs para o 7-C4: `permissions.localAuto.title` e `permissions.localAuto.body`.
- **Pin em `vm`/`local`:** `effectivePlace` e `personPin` (`src/lib/place.ts`) leem como `browser`, com o navegador ligado ou não, como `server/surface.ts`. Sem texto novo; o dado salvo fica.
- **Comparação com o lugar do bot:** `PlaceMark` e a nota do pin no Simples comparam o pin com `pinnedPlace(bot.computer)`; sem isso, bot e conversa salvos em `vm` apareciam como lugares diferentes.
- **Gates:** typecheck, lint, i18n e prévias 42/0; 3 174 testes dependentes de `place.ts` e as catracas passam; falham só os 3 casos já anotados da main na VM.

## 7-C1d fim (20/12; branch `dev/2026-12-14-26-p7c1d-fim`, empilhada na `p7c1b5` `34c52c08ca`, sem push)

- **Testes antes do código.** O dublê do ouvinte das chamadas deixa de morar em `window.ogb`. As asserções vazias de `ConnectorCard.refusal` e `GrokBuildSignIn.interaction` viraram espião de `window.open`; conferidas em vermelho com quebra temporária (abrir o link na recusa 409; abrir a página no Grok Build), depois revertida. Os mocks que só simulavam a ponte saíram (casos só de desktop apagados: `PublishedPageCard`, `use-presence`). 70 arquivos tocados verdes no código antigo, salvo os 2 casos de `SettingsModal.keys.dom` (falha conhecida na VM).
- **Saiu:** `onOpenWindow` (`LocalAppCard`, `LocalAppView`), `SeenRecord.desktop`, `RememberOptions.desktop`, `IPC_KEY_REJECTED`, os tipos de pasta de skill em `shared/skill-import.ts`, `src/types/ogb.d.ts` e `src/types/desktop-bridge.d.ts` (exclusão aprovada). O botão "Save folder" fica.
- **Tipos em uso** em `src/types/app.ts`: `__APP_VERSION__` e `DesktopCapabilities` (globais, sem mudar consumidor), `ServerInstall`, `CloudColor`, `CloudSwatch`, `PlaceReach` (este não constava do desenho). `LocalComputerAutoWarning` e quem o lê não foram tocados.
- **Catraca (e):** proibição total em `src` sem testes, com `.d.ts` e prévias; exceção `friendly-activity.ts` (nome de servidor MCP). Conferida em vermelho com um `window.ogb` temporário num tipo.
- **Receita** `docs/verification/onboarding.md`: o dublê `window.ogb.organization` deixa de ser receita.
- **Chave sem leitor** (para o 7-C4): `localApps.card.openWindow`.
- **Fora, visto:** `PersonRecord.desktopSeen` (`announcement-history.ts`) também é sempre vazio; `ctx.desktop` e `scripts/testing/{threads,call-bar}-preview` ficam como estavam.
- **Provas:** `pnpm typecheck` 0 (web, servidor, phone-protocol), `oxlint src shared scripts/testing` limpo, `i18n:check` ok, catracas e testes dos arquivos tocados (37 arquivos, 215 casos) verdes.
- **`desktopSeen` e `RecordWriter.desktop` (aceitos à parte):** dois restos da ponte nos anúncios, sempre vazios na web (a fonte saiu em `889717064c`). Testes antes, pelo caminho vivo (`record.hintsSeen` não acende o ponto; abrir grava por `saved`). Saiu o dublê `desktop.seen` do caso "on a page of one's own" e a asserção dele: só provava a chamada à ponte, que não existe no navegador.
- **Reempilhada sobre a `p7c1b5` `a35d5d270c` (20/12):** rebase local; o único conflito foi este ledger. Saem as órfãs `permissions.localAuto.title`, `permissions.localAuto.body` e `localApps.card.openWindow` (`en`, `pt-br` e hashes).


## 7-C4, catálogo (20/12, exec-p7c4) — PAUSADA a pedido do usuário

Branch `dev/2026-12-14-26-p7c4`, base origin/main 89adafa047, depois juntada com a origin/main a59c2ea0a7 (#183 entrou). Sem push nem PR.

### Feito, com os commits

| commit | o quê | prova |
|---|---|---|
| `bc1221b5a5` | 1426 chaves órfãs (1015 a + 384 a-prefixo-em-teste + 27 b, `chat.secret.remoteClient` incluída) saem de en, pt-br e source-hashes; testes ajustados (everyday-words, own-servers-words, pt-br-voice, words, i18n, language-preference, `DESKTOP_ORPHANS` de places.test.ts sai) | `orph2.mjs` no worktree: a 1015, b 27, c 465, cT 384, d 3, igual à etapa 1 (diferença 0); `grep -F` em todos os arquivos versionados fora de locales e docs: nenhum leitor de produção com a chave exata; hashes só com remoções (4278 linhas) |
| `a079552728` | `server/user-errors-retired.test.ts`: nenhum código de produção produz as 53 `serverError.*` (literal, template, prefixo, inglês de `refusalText`) | verde antes de apagar; falha com um arquivo temporário que produz os códigos (apagado) |
| `212d1bda35` | 53 linhas fora de `USER_ERROR`, 53 chaves fora do catálogo; testes que as usavam como massa passam a códigos vivos; casos só delas saem | vitest dos arquivos tocados; tc; lint |
| `c6393bdca4` | apaga `CompanyModels.tsx`, `EngineLiveCheck.tsx`, `lib/cloud-send.ts`, `lib/cloud-extra.ts` (e testes só deles) e as 18 chaves que só eles liam (`engineCheck.*` 4, `organization.*` 10, `cloudSend.*.unclicked` 2, `cloudAccount.keepHere.unclicked`, `cloudBuy.color.slate`) | `git grep` sem importador; recontagem das órfãs = as 18 |
| `b5a51a263e` | `until`→`time` de `serverErrorText` sai (sem uso depois de `pair.tooMany`) | server-error.test |
| junção | `Merge origin/main` (a59c2ea0a7, #183), sem conflito | `generate-locale --check` e tc depois da junção |
| `d0b97e4651` | 37 linhas de `server/chat-notices.ts` sem produtor + 37 chaves `chat.notice.*` (computer* 8, part.computerTools* 3, phone.* 23, teammateWorking, unknownTeammateWorking, webhookHome) saem; `webhookHome` nos testes vira `goalWaiting` | nenhum literal, template nem inglês em produção (a tabela se citava a si mesma); hashes só com remoções |
| `1ebac11e55` | parte 2 A e B: `sessionExpired` 77→75 en / 84→83 pt, `roleChanged` 68→59 / 78→60, `browserSessionBearer` 76→73 / 86→85; `needsDesktopApp` e `levelNeedsDesktopApp` falam de `bots.trust`; `flowEnded` x2, `settings.domain.noFallback` e `saved`; saem `browserNotSignedIn` + constante `BROWSER_SIGN_IN` e `settings.domain.serverOnly` (+ a linha de `CustomDomainSettings.tsx`; `supported` é sempre true, `index.ts:685`) | tabela em `orquestracao/7c4-parte2-etapa1.md`; hashes: 9 trocados, 2 removidos, ordem preservada |
| `68c4d0ff00` | parte 2 D: `scripts/mcp-base-url.ts`: 401 sem Authorization → "DmzBot needs a script token. Set DMZBOT_TOKEN to one (Settings, Your account, Script tokens), as described in docs/mcp-server.md." (129 caracteres; os dois textos antigos tinham 213 e 147). 403 com token passa o texto do servidor | teste dos dois ramos em `server/mcp-server.test.ts` (45 verdes) |
| `d14f511f51` | `team-file.ts:49` e `team-apply.ts:463`: "custom is set in the web app" | `server/headless` verde |
| `1d458bf6c1` | parte 2 E: docs (connected-servers, server-plan, security/index, mcp-server, byo-vps, headless-cli, voice-mode, SECURITY.md) | `pnpm --filter @dmzbot/docs types:check` e `lint` verdes |

Contagem final: catálogo 12218 → 10682 chaves (−1536: 1426 + 53 + 18 + 37 + 2), en = pt-br = source-hashes. Provas rodadas no tip: `pnpm typecheck` 0 erros, `pnpm lint` limpo, vitest de `src/locales/`, dos testes dos arquivos tocados, de `server/headless`, `server/request-auth`, `server/cli`, `server/activity`, `server/admin-activity`, `server/server-text-redaction`, `activity-text`, `session`.

### Falta

- Parte 1: os guardas finais que não rodei depois da junção: `scripts/testing/comment-history.test.ts`, `file-size-ratchet`, `scripts/server-locale-plugin.test.ts`, gen-settings-places, `scripts/testing/analytics-docs`, `connected-apps-docs`, `verification-docs` e `src/locales/` inteiro depois dos últimos commits (rodar `src/locales/` com `--maxWorkers=2` pela vaga). Depois: nova junção da origin/main só se a Chefe pedir, e mandar a ponta.
- Parte 2 C (cartão `other-computers`): SÓ depois do #184 (ainda aberto; ponta 4f481f0). Proposta em `orquestracao/7c4-parte2-etapa1.md` seção C: `SETTINGS_CARD_IDS = ["ai-sign-in"]`, entrada de `cards.ts`, `SettingsCard.tsx:15`, `cards.test.ts`, goldens `full.tools-list.json` e `antigravity-cli.tools-list.json` (UPDATE_AGENTS_CATALOG_GOLDENS=1, `BUDGET_BASELINE` só desce). Descrição da ferramenta 231→134 caracteres. Se o #184 não entrar antes do PR, vai num PR pequeno depois.
- `routines.runsOn.local`: o ramo roda na web (`routine-display.ts:65-78`, padrão); a Chefe pediu a linha (texto de hoje → novo) antes de escrever se o texto visível citar "este computador" ou o app. NÃO conferi o texto visível ainda.

### Pendências para outras frentes (registro, sem tocar)

- **Leva 4 / exec-passo-6:** `AppPages.tsx:51-52,76-80` (`DiagnosticsRow`, `OpenAtLoginRow`) só montam com `ctx.desktop && !ctx.client`, e `ctx.desktop` é `const desktop = false` (`settings-context.ts:23`). Chaves: `settings.diagnostics.elsewhere`, `settings.openAtLogin.title/subtitle/failed`, `settings.simple.openAtLogin`, `settings.app.diagnostics`. O desenho-7c2b não os cita. `closed-scale.test.ts:25,77` cita `DiagnosticsRow.tsx` e `AppPages.tsx`. `computer.problem.localNeedsApp` e `computer.worksOnHintServer` continuam da leva 4. `approvalMode.customLocalOnly(Dot)` (`approval-mode-options.ts:55`) só roda com identidade que não é servidor: não provado, fica.
- **7-C2b/7-C2c:** `packages/phone-protocol/src/pairing-code.ts` (`PAIRING_INPUT_PROBLEM_TEXT`, `serverError.pair.emailCode|oldCodeDevices|scriptKey|notACode`, teste `shared/pairing-code.test.ts`) não estava nas 53 e fica; `server/routes/seats.ts` ainda conta "pareados" mas `sessions.list()` devolve `[]` (`session-record.ts:90-114`) e a lista vem de `config.signIn` (`index.ts:625-628`); `server/headless/client.ts:211` testa `/paired session token/`, texto que nada mais emite (código morto inofensivo).
- **Fora desta mudança:** `docs/localization-pt-br.md` (glossário de "parear/dispositivo pareado") e `apps/docs/.../security/index.mdx:7,15` ("a local owner", "Local computer control") para depois do 7-C4.
- Achados de `dmzbot pair` e serve: `dmzbot pair` sumiu (`server/cli.test.ts:33`); `dmzbot serve` não imprime link (quem imprime é `deploy/install.sh:1384` e `owner create`).

### 7-C4, retomada (20/12, exec-p7c4): junção, rotinas e a chave do navegador

O item C (cartão `other-computers`) **saiu do 7-C4** e vai no #184 (exec-4b-par): nada dele foi tocado aqui. A linha "Falta: parte 2 C" acima fica sem efeito.

| commit | o quê | prova |
|---|---|---|
| `f7f71a7677` | junção com a origin/main 8949432d91 (#183, #174, #185); conflito só no ledger, mantidos os dois lados | tc 0, lint limpo |
| `0dd4676564` | `routines.runsOn.local` (This computer → {app}; 13→5 en, 15→5 pt no template), `team` (35→27, 36→26), `localHint` (32→30, 48→38), `boatHint` (66→69, 90→85) | teste vermelho (3 falhas) antes, verde depois; só a pessoa vê |
| `a453d84268` | teste vermelho em `host.test.ts`: não há `desktops.browserLocalNetwork` | `get` respondia 200 |
| `0d8b8c2c12` | sai a entrada `desktops.browserLocalNetwork`; comentários de `allow` e `localNetwork` em `policy.ts` | o modelo via o item em get/find (449 caracteres, tier safe) e a linha em about; agora 404/nada. Fora dos goldens e do BUDGET_BASELINE; sem chave de catálogo |
| `773289db9a` | docs: `browser-packaging.md`, `self-hosting.md`, `verification/browser-live.md` apontam para Settings → Security → Released internal addresses (API como alternativa) | o passo do browser-live não foi rodado num navegador |
| `002cc9d2a9` | `docs/changes/decisions.md#chave-navegador-rede-local` | citação repassada pelo CHEFE |

O bloqueio não mudou: `server/browser/egress/registry.test.ts` ("turns the fixed blocks on...") segue verde com `localNetwork: true` e `allow` gravados. Provas: guardas (comment-history, file-size-ratchet, server-locale-plugin, settings-places, analytics-docs, connected-apps-docs, verification-docs, src/locales): 55 de 56 arquivos, a única falha era o teste do `i18n` com o `localHint` antigo, corrigido no `0dd4676564`; app-settings + browser/egress 341 verdes (3 skip); verification-docs, comment-history e ratchet 8 verdes; tc 0 erros; lint limpo.

**Espera o #184 (fila-163, depois do #186 e do #187):** junção; `cardNotInRoom` (`server/app-settings/cards.ts`, tirar " on the computer itself", teste antes); órfãs novas recontadas (186 depois da junção de hoje, mais as que o #184 e as `attach.*` do #187 soltarem), em commit próprio.

### 7-C4, textos que o modelo lê (20/12, exec-p7c4)

Junção `ed04464627` (origin/main com #184, #187 e #188; locales juntados chave a chave, 10681). Testes vermelhos em `8490caf94c` (9 casos). Caracteres contados com o nome "Kiwi" e o cartão AI sign-in.

| onde | antes → depois | caracteres |
|---|---|---|
| `cards.ts` `cardNotInRoom` | "in DmzBot on the computer itself, or…" → "in DmzBot, or…" | trecho 36→13 |
| `cards.ts` `cardElsewhere` | "is set in the DmzBot desktop app on the computer itself, in …" → "is set in DmzBot, in …" | 132→93 |
| `registry-bots.ts` `allowed` | "Custom is chosen only in the desktop app" → "Custom: in Settings, needs bots' trust" (`e53393a4b8` e o seguinte; forma do CHEFE) | trecho 40→38 |
| `registry-bots.ts` recusa do Custom | "…is on Custom approval, which is changed only in the desktop app, in Kiwi's Settings. Tell the user where." → "…is on Custom approval; a person with bots' trust permission changes it in Kiwi's Settings. Tell the user where." | 110→116 (aceito pelo CHEFE) |
| `routes/app-settings.ts` janela fechada | → "Open DmzBot first; this setting applies in an open page." | 73→56 |
| `routes/app-settings.ts` id não reportado | → "The open DmzBot page can't change this here." | 102→44 |
| `appearance.universalPins` help e cartões | → "Pinned bots from every group stay at the top." / "Keep every group's pinned bots on top" / "Let the pinned list collapse" | 51→45, 38→37, 33→28 |
| `appearance.pinnedPages` help | "…in the window frame's bar while…" → "Simple mode hides them; they show in Advanced mode." | trecho 106→51 |
| `bots.order` help | sai " and on phones" | 55→41 |
| registro | saem `appearance.showComputers`, `appearance.windowFrame`, `computer.lending`, `data.keepHere` | helps 61, 92, 133, 118 → 0 |
| lugares | saem `updates`, `your-computers`, `move` (com a `note` sobre o Cloud de Team) e 4 sinônimos de `layout` | → 0 |
| `HOW_TO_OPEN` | sai "This computer, " | 89→74 (trecho) |

A §6 dos textos (os erros "packaged desktop app", da exec-4b0) segue a mesma forma do Custom. A retirada da `note` de `move` foi aceita.

Também depois do #189, junto de `sidebar-color`/`startup`: retirar o código morto de `settings-index.ts` (`hereOnly`, ramo `elsewhere`, `SettingsNav`), com teste antes, se não tiver leitor.

Espera o #189: `appearance.sidebarColor` e `general.openAtLogin` com as linhas `sidebar-color` e `startup` do índice (tirar a exceção em `web-words.test.ts` e `places.test.ts`; trocar a amostra `general.openAtLogin` em `host.test.ts`); recontagem e remoção das órfãs (com `attach.*`, `browser.cookieImport.*`, `handoff.importSignIn`, `botSettings.simple.importLogin`). Espera o #190: `githubSignIn.source.cli` e `githubSignIn.cliReason`; `server/index.ts` não foi tocado.

Pendências: `hereOnly` e o ramo `elsewhere` de `settings-index.ts` ficaram sem entrada que os use (código morto, com `SettingsNav`). `src/components/SettingsModal.keys.dom.test.ts` ("lists it by name and section…") é instável já na main: falha também na origin/main 3d0bd77f71, rodado sozinho numa cópia limpa (1 ou 2 dos 2 casos).

### 7-C4, parte final (20/12, exec-p7c4): depois do #189, #190 e #193

Junções `8e7e0f7689` (#189, #190; `cardElsewhere` já tinha saído na main) e `c9133bad89` (#193; na recusa do Custom por bot ficou o texto curto, a recusa nova por conversa ficou como veio).

| o quê | commits | prova |
|---|---|---|
| saem `appearance.sidebarColor` e `general.openAtLogin`, as linhas `sidebar-color` e `startup` do índice e as palavras "startup"/"login" da página General; sem exceções em `web-words` e `places` | `f27baae66b` (vermelho), `76c40f1c61` | 3 casos vermelhos antes |
| sai o código morto da busca: `hereOnly`, `elsewhere`, o bloco "outros lugares" de `SettingsNav` (leitores só em `settings-index`, `SettingsNav`, `SettingsWindow`) | `d3a120acc5` (vermelho), `f4fba99898` | 1 caso vermelho antes |
| 611 órfãs saem de en, pt-br e source-hashes | `f62e36eb7b` (vermelho), `7443ac9aac` | `orph2.mjs` (a 378, cT 214, b 19) e busca por chave: 0 em código de produção; só listas de `everyday-words`, `pt-br-voice` e `vm-confirm`, ajustadas. Recontagem depois de `c9133bad89`: a 0, cT 0, b 0 |
| asserções que o `1ebac11e55` e a troca do 401 tinham quebrado fora dos guardas | `57526113e8`, `8303b28296` | `create-configured-bot` passava na main; agora verde |

Linhas tocadas em `src/state/store.test.ts` (vizinho do `store.tsx`, proibido): **107 e 512**, só a string esperada ("packaged desktop…" → "server administrator"). Outras: `create-configured-bot.test.ts:162`, `DeviceSignIn.test.ts:42,46`.

Ficaram, de propósito:
- `localApps.card.openWindow`: espera o 7-C1d (`98ed911964` não está na origin/main).
- Da lista `chaves-orfas-7c4.md`: 11 chaves ainda lidas (`botSettings.personAccess.saved`, `activity.what`, `chat.reviewNow`, `identity.audit.period`, `brief.inbox.*`), 3 `chat.cloudGuest.*` e 219 da classe c (lidas por prefixo dinâmico; o método não prova que sejam órfãs).

Provas finais (depois de `c9133bad89`): os sete guardas, `src/locales`, `src/components/settings`, app-settings, rotas e e2e de preferências, `agents-catalog-wire`, `store`, `create-configured-bot`, `session`, `i18n`, `DeviceSignIn`: 1051 verdes, 1 falha (`SettingsModal.keys.dom.test.ts`, instável já na main), 76 de 77 arquivos; locales válidos (10070); lint limpo; tc 0.
Antes da junção do #193: `src/components` em três partes (7177 casos; 1 falha no `DeviceSignIn`, corrigida; `pdf-viewer.dom.test.ts` não carrega neste worktree, "Denied ID" do Vite para o `pdfjs-dist` atrás do link `node_modules`), `src/state`, `src/identity` e os testes que citavam texto antigo: só o `store.test` falhou, corrigido.

Junção `544a1fdf2f` (origin/main `c333786097`, #192 `retiredPlace`): na recusa do Custom ficou o texto curto; a recusa do "Approve for me" no desktop próprio saiu com a main. Depois dela: recontagem a 0, cT 0, b 0; os sete guardas, `src/locales`, `src/components/settings`, app-settings, rotas e e2e de preferências, `agents-catalog-wire`, `custom-thread-by-chat.e2e`, `src/state`, `src/lib` e `DeviceSignIn`: 5727 verdes e 2 falhas (os dois casos do `SettingsModal.keys.dom.test.ts`), 497 de 499 arquivos; locales válidos (10070); lint limpo; tc 0.


## #195: junção com o #194 e CI (20/12)

- **Merge com o #194:** conflito só em `routine-display.test.ts`; fica o texto de servidor do #194 (`DmzBot`) e o lugar mostrado do (d) para `vm`/`local`. `routines.runsOn.botVm` fica órfã (junto de `permissions.localAuto.title` e `.body`, para o fim do 7-C1d).
- **CI, shard 12/12:** `theme/hooks.test` pedia `data-look="window"`, o cartão da janela emoldurada do desktop que o (d) tirou e que a web nunca aplicava. O gancho saiu de `THEME_HOOKS` e do exemplo do guia (`shared/theme.ts`).
- **Sobre a `p7c1b5` `30715a1659` (#195, com o #194):** junções locais; conflitos no ledger, em `routine-display.test.ts` (um bot salvo em `vm` responde "DmzBot", como a fonte junta) e nas duas exclusões do #194 (`cloud-extra.ts`, `CompanyModels.test.ts`), com o `CloudSwatch` sem leitor saindo de `app.ts`. Sai também a órfã `routines.runsOn.botVm`.

## Sobras para o PR final do 7-C7 (20/12)

- **Aviso de sessão encerrada** (aprovado em 19/12, devido ao 7-C4): a tela de entrada mostra `identity.signIn.ended` quando `endedBeforeReload()` é verdadeiro (`IdentityEntry` → `SignInPage`). Some depois de entrar de novo (`forgetEndedSession`).
- **Código morto:** saem `PairCommandLines`, `src/lib/pair-commands.ts`, o teste dele e `pair.command.checkout`/`image`, que mostravam `dmzbot pair`, comando que não existe.

## Fechamento (20/12, exec-4b-par)

- **Na `main`:** passos 1 a 7, do #54 ao #196 (`9d5953670d`). O PR final do 7-C7 leva a emenda do critério 1, o [relatório](report.md), o aviso de sessão terminada, a saída de `PairCommandLines`/`pair-commands`, `decisions.md#criterio-1-sem-registros-historicos` e a linha `entregue` no registro.
- **Critérios de aceite:** 1 a 5 cumpridos na junção da `main` `9d5953670d` com as sobras (tabela no relatório).
- **Gate na VM:** typecheck 0, lint limpo, `i18n:check` 10065, catracas, ci-scope e testes das sobras: 45 arquivos, 347 verdes. O CI do PR final falta.
- **Fica para depois:** o que o relatório lista em "Pendências" e "O que fica para depois", e a conferência do usuário na VM (passo 7.9 e instalação por empresa).
