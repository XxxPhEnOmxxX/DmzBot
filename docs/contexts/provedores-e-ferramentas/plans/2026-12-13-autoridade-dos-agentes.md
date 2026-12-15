# Plano — Autoridade e rede dos agentes no modo servidor

> Proposta de execução: cada tarefa roda numa sessão própria, em até três trilhas (seção “Trilhas paralelas”), e o orquestrador revisa cada commit antes de abrir a tarefa seguinte da trilha. O plano só vale com a aprovação do usuário; até lá a mudança continua `aberta`. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, o agente de um bot só faz o que a pessoa que o pediu, o dono do bot e a configuração do bot permitem; nenhum shell de bot é confiável por estar no loopback; o servidor só sobe em Linux com caixa e broker; nenhum processo de bot recebe uma credencial que não seja token do broker; a internet dos agentes tem política; e rotinas e webhooks têm autor. O modo local fica como está.

**Arquitetura aprovada** ([ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), parte desta mudança, sobre a [ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md) e a [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)):
- **Autoridade:** `InternalCapability.actor` (a chave `p_` da pessoa) e `mayTurn(capacidade, permissão)`, que calcula a cada chamada pessoa ∩ dono do bot ∩ configuração do bot.
- **Portão:** a regra `turn` substitui `service` no modo servidor; o bearer é a única credencial e a origem da conexão não conta.
- **Caixa e broker:** recusa de partida com quatro condições, todo processo de bot por `box.wrap`, declaração de credencial por driver com recusa por padrão.
- **Rede:** bloqueios fixos, política `agentNetwork` em `config.json`, lista por bot que só restringe e registro de destinos em NDJSON.

**Stack:** Node 24, TypeScript, `node:sqlite`, zod, React, Tailwind, Vitest e Oxlint. Nenhuma dependência nova.

**Spec:** [2026-12-13-autoridade-dos-agentes.md](../specs/2026-12-13-autoridade-dos-agentes.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md). Base: o [plano da 04](../../servidor-e-conversas/plans/2026-12-13-dados-por-pessoa.md), que a 05 usa já entregue.

## Emenda da Q329: escopo reduzido (2026-12-14)

Pela [Q329](../../../changes/decisions.md#q329-divisao-da-05) (grilling da 2026-12-14-26), esta mudança entrega só o que já foi feito: a trilha A até a Tarefa 4 e a trilha C até a Tarefa 15, mais a **ligação mínima da rede** ([#ligacao-minima-da-rede-na-05](../../../changes/decisions.md#ligacao-minima-da-rede-na-05)) e as correções do Code Review da Tarefa 15 ([#code-review-da-tarefa-15](../../../changes/decisions.md#code-review-da-tarefa-15)). As tarefas 5 a 10, 16 e 17 (fora a ligação mínima), 18 a 22 e as telas da trilha B passam à 2026-12-14-28, replanejada sem o modo local depois da 2026-12-14-26. A Tarefa 23 (fechamento) fica nesta mudança. **Tarefa 16 mínima (trilha A, depois de juntar a trilha C):**
- Em `server/index.ts`: `botBox.governNetwork({ source, personOf })` e `browserEgress.configure({ who, agentNetwork })`.
- A fonte lê a política de `config.json` (Livre por padrão, `agentNetworkOf`) e a lista `networkAllow` do bot, e grava no registro de destinos (`openDestinationsLog` na pasta de dados, com `prune` na partida).
- `personOf` e `who` vêm do `turn-actor`.
- Teste vermelho, no modo servidor:
  - uma conexão da caixa e uma do navegador de um bot em turno passam no modo Livre e são registradas;
  - com a política em lista, um destino fora é recusado.
- No modo local nada muda.
- Commit: `feat(rede): ligação mínima da política de rede (2026-12-13-05)`. Sem rotas novas.

## Restrições globais

- **Escopo:** só o da spec. Limites por pessoa, com a 2026-12-14-02. Conteúdo de fora como não confiável, com a 13. Catálogo de gatilhos e recursos internos, com a 12. Rotinas da equipe, com a 10. Retirada do código do Cloud, com a 06. Instalador e cota de disco, com a 2026-12-12-09. O “assistente que responde pela pessoa” continua desligado.
- **Modo local intacto:** sem `DMZ_MODE`, nenhum comportamento, arquivo ou rota muda. Os testes de `request-auth`, pareamento, desktop e bot box passam sem edição, salvo os do modo servidor e as catracas.
- **TDD em toda tarefa de produto:** o teste vermelho é escrito e rodado antes da implementação. O commit diz, no corpo, qual teste falhou antes.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes da tarefa>`. Cada commit compila e passa. `pnpm test` inteiro não roda na máquina. Os `*.linux.test.ts` só rodam no GitHub Actions; a tarefa que os toca roda a parte portátil dos testes e deixa a de Linux para a CI.
- **`server/index.ts` não cresce.** A catraca de tamanho (`scripts/testing/file-size-ratchet.test.ts`) fixa o arquivo; o valor é o que a base trouxer da 04 (14.915 linhas na `dev/2026-12-13-04-dados-por-pessoa`). A lógica nova vai para módulos em `server/host/`, `server/identity/`, `server/bot-box/` ou `server/routes/`, e o `index.ts` só liga as peças. A tarefa que baixa o arquivo baixa o valor da catraca no mesmo commit.
- **Catraca do escopo `admin`:** é de contagem exata. Toda tarefa que trocar `scopes.includes("admin")` ou `ownerOrAdmin(` por `may(...)` atualiza `REMAINING` em `scripts/testing/admin-scope-ratchet.test.ts`, no mesmo commit.
- **Catraca de rotas:** toda linha mudada em `server/identity/route-permissions.ts` passa em `scripts/testing/route-permission-ratchet.test.ts` e em `server/identity/route-gate.test.ts`.
- **Catálogos:** chaves novas em `src/locales/en.json` e `src/locales/pt-br.json`. Depois, `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- **Segredos:** nenhum teste, log, fixture ou commit tem senha, código, chave de provedor, token ou e-mail real. Os testes usam `@acme.test` e valores sintéticos. Nenhum teste chama provedor ou serviço real.
- **Greps:** usar `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas do código.
- **Linhas citadas:** os números de linha do plano vieram da `dev/2026-12-13-04-dados-por-pessoa` em `34feadb3c3`, antes de a 04 entrar na `main`. Valem os nomes (função, tipo, constante); a Tarefa 0 confere que cada um existe.
- **Commits:** locais, ao fim de cada tarefa, `tipo(contexto): resumo (2026-12-13-05)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com> e sem coautoria. Quem executa não faz push, não mexe no PR e não usa subagentes.
- **Dúvida fora do plano:** quem executa para e descreve a dúvida ao orquestrador, com evidência. Não escolhe alternativa. Um driver, uma rota ou um processo que a Tarefa 1 não inventariou também é dúvida.

## Detalhes que o plano fixa

Cumprem a spec sem mudá-la. Se algum não se sustentar, a execução para e volta à spec.

1. **Onde moram as linhas `turn`.** `server/identity/route-permissions.ts` ganha a regra `turn` e uma linha só, `/api/internal/*`, que remete à tabela. As cerca de 106 rotas internas ficam em `server/identity/internal-route-permissions.ts`, para o arquivo da tabela não dobrar de tamanho. O portão e a catraca leem as duas.
2. **Resolver o `actor` sem mexer nos pontos de emissão.** `mintInternalCapability` não ganha parâmetro: o `actor` vem de `server/host/turn-actor.ts`, que guarda a origem do turno por `(threadId, generation)` no ponto em que o servidor já registra a geração ativa (`activeInternalGenerationByThread`). Quem emite um token (browser, dados, e-mail, dispositivo, conectores) não muda.
3. **`mayTurn` mora em `server/identity/turn-authority.ts`,** com o diretório de pessoas da 04 (`server/identity/people-directory.ts`) e as permissões efetivas do `identity.db` injetados. O módulo não abre o banco.
4. **Recusa acumulada.** O acumulador de recusas e negações por turno (`server/host/agent-denials.ts`) é um módulo só, usado pela Tarefa 5 (permissão) e pela 17 (rede). A linha é gravada no fim do turno, na interrupção ou na parada do servidor.
5. **Recusa de partida sem tocar o `index.ts` até a ligação.** A Tarefa 11 entrega a função pura `serverModeBoxRefusal(opts)` com a detecção injetada. A Tarefa 16 liga essa função à partida.
6. **Declaração de credencial.** A Tarefa 12 entrega o tipo `CredentialDeclaration` e `declarationOf(driver)`. A Tarefa 16 liga a recusa à leitura e à seleção da instância. A recusa na criação do processo mora em `server/bot-box/` e é chamada por `server/procs.ts`, o ponto único de criação de processo (`owner === "bot"`).
7. **Aviso da recusa.** O aviso é `runtime.notice`, como o das demais recusas do turno; nenhum tipo de mensagem novo.
8. **Linhas `service` da tabela.** Sem a confiança `service` no modo servidor, a marca `service` sai de toda linha, inclusive de `/api/health` e `/api/brand`, que são públicas e não precisam dela. `SERVICE_ALLOW` e `service` ficam no código do modo local.

## Quais tarefas tocam os arquivos quentes

Arquivos quentes: **H1** `server/index.ts`, **H2** `server/identity/route-permissions.ts` (e `internal-route-permissions.ts`) e **H3** as catracas (`admin-scope-ratchet`, `route-permission-ratchet`, `file-size-ratchet` e as novas).

| Tarefa | H1 | H2 | H3 | Trilha |
| --- | --- | --- | --- | --- |
| 0 base | não | não | não | A |
| 1 inventário | não | não | não | A, só leitura |
| 2 autoridade do turno | sim (emissão e registro do turno) | não | tamanho | A |
| 3 regra `turn` e tabela das rotas internas | sim (o portão da rota) | sim | sim (nova catraca) | A |
| 4 fim do `service` e do loopback | sim | sim | sim | A |
| 5 recusa e Auditoria | sim (fim do turno) | não | tamanho | A |
| 6 nível “perguntar” | só ligação, se precisar | não | não | A |
| 7 chave “age como o dono” e quatro checagens `admin` | sim | não | sim (`REMAINING`) | A |
| 8 leitura de conversas pelo agente | sim | não | não | A |
| 9 runtime externo | sim | não | não | A |
| 10 rotinas e webhooks com autor | sim (ligação do gancho de perfil) | não | possível (`REMAINING`) | A |
| 11 recusa de partida e gancho de teste | **não** (módulo) | não | não | **C** |
| 12 declaração de credencial e catraca das credenciais | **não** | não | só catraca nova | **C** |
| 13 todo processo de bot pela caixa | não, salvo achado | não | só catraca nova | **C** |
| 14 bloqueios fixos e busca única de URL | **não** | não | não | **C** |
| 15 política de rede, registro e lista por bot | **não** (módulos e esquema) | não | não | **C** |
| 16 ligação da partida, das instâncias e do login | sim | sim | sim | A |
| 17 rotas da rede, conectores `off` e Auditoria | sim | sim | sim | A |
| 18 interface: rede dos agentes | **não** | não | não | **B** |
| 19 interface: instância, item pausado, aviso, chave e galeria | **não** | não | não | **B** |
| 20 e2e e catraca final | não | não | sim | A |
| 21 a 23 conferência, documentos e fechamento | não | não | não | A |

## Emenda do inventário (Q180 a Q205)

A Tarefa 1 (`886e849592`) levou ao usuário 24 dúvidas e 12 achados, decididos em 2026-12-14 (“Autorizo aceito”; [grilling](../../../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md#rodada-do-inventário-q180-a-q205-2026-12-14)). As tarefas abaixo passam a incluir o que segue, além do que já pedem; o resto do plano não muda. Também valem as decisões de contrato do orquestrador em `docs/changes/decisions.md` (`#contratos-da-trilha-b-da-05`, `#contratos-da-tarefa-19-da-05` e `#gancho-de-teste-da-05`).

- **Tarefa 3 (tabela das rotas internas):** as linhas das rotas em dúvida seguem as Q188 a Q203. A linha `turn` aceita “qualquer uma destas” (Q188). A catraca trata por padrão de caminho as rotas montadas por prefixo (`x/`, `research/`, `meetings/`, `lent/mcp/`, `mcp-http/`, `threads/:id/close`) e trata à parte as entradas sem rota (`escalate`, `box-probe`, `computer-control`). Um teste prova que, por `mcp-http/:kind`, a rota de dentro confere a própria permissão (Q203).
- **Tarefa 9 (runtime externo):** sem repasse, o runtime alcança só `assignment-status`; `GET /api/internal/agents` passa a ser recusado, como a spec já diz.
- **Tarefa 12 (declaração e catraca das credenciais):**
  - a `CredentialDeclaration` ganha a classe “chave que fica no servidor”, aceita, para os provedores por API (Q186); a catraca prova que essa chave nunca chega a processo de bot;
  - as classificações das Q180 a Q185 e Q187 entram na declaração de cada driver; a classe é da instância inteira e a pior decide (Q184); o Devin é recusado como o Grok Build;
  - no modo servidor, o `settings.json` do Claude não é copiado para o processo do bot (Q181);
  - as máscaras de login cobrem os motores que hoje ficam fora de `ENGINE_FOLDERS` (qwen, hermes, cline, copilot, command code, minimax code, qoder, kiro, devin, omp e mistral vibe), e uma instância por chave com arquivo de login no HOME é recusada;
  - `UNBROKERED_KEY_ENV` ganha `DEEPSEEK_API_KEY`, `COMMAND_CODE_API_KEY`, `KIRO_API_KEY`, `WINDSURF_API_KEY`, `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`, `DMZBOT_CODEX_API_KEY`, `DMZBOT_COMPANY_API_KEY` e `DMZBOT_CHATGPT_TOKEN`;
  - a catraca aceita o `env` declarado de um MCP por comando e os bearers do turno (`DMZ_COMMS_TOKEN`, `DMZ_CONTROL_TOKEN`), e recusa qualquer credencial de provedor ou do servidor (Q204).
- **Tarefa 13 (todo processo de bot pela caixa):** entram também as chamadas de fundo do Claude e do Codex (resumos, revisão de aprovação) e o navegador do bot (o Chrome do `browserBox` e o `agent-browser`), sob a caixa e os bloqueios fixos (Q199). O teste não olha só o dono `bot`.
- **Tarefa 14 (bloqueios fixos e busca única):** o broker confere o endereço gravado e não alcança loopback, rede privada nem metadados; o POST do MCP remoto (`server/mcp-http.ts`) confere cada redirecionamento pela busca única.
- **Tarefa 16 (ligação):** a injeção de modelo local nos motores fica fora do modo servidor (Q187).

## Trilhas paralelas

| Trilha | Worktree e branch | Tarefas, em ordem | Dona de |
| --- | --- | --- | --- |
| A, servidor | `.claude/worktrees/2026-12-13-05-autoridade-dos-agentes`, `dev/2026-12-13-05-autoridade-dos-agentes` | 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 17, 20, 21, 22, 23 | `server/index.ts`, `server/identity/`, `server/request-auth.ts`, `scripts/testing/`, `shared/`, `docs/` e `.superpowers/sdd/` |
| C, caixa e rede | `.claude/worktrees/2026-12-13-05-autoridade-dos-agentes-caixa` e `dev/2026-12-13-05-autoridade-dos-agentes-caixa` (só local) | 11, 12, 13, 14, 15 | `server/bot-box/`, `server/browser/egress/`, `server/agent-network/` (novo), `server/credential-declaration.ts` (novo), `server/safe-fetch.ts` (novo), `server/procs.ts` e os drivers |
| B, interface | `.claude/worktrees/2026-12-13-05-autoridade-dos-agentes-interface` e `dev/2026-12-13-05-autoridade-dos-agentes-interface` (só local) | 18 e 19 | `src/`, `src/locales/`, `DESIGN.md`, `identity-preview.html` |

- **Resposta direta:** as tarefas 11 a 15 podem correr numa trilha C sem tocar `server/index.ts`, `route-permissions.ts` nem as catracas existentes. Cada uma entrega um módulo com teste e uma função com assinatura fixa, e a ligação é feita na trilha A (tarefas 16 e 17). Só a catraca nova das credenciais (Tarefa 12) e a da caixa (Tarefa 13) são arquivos novos, da trilha C. As tarefas 18 e 19 correm na trilha B contra contratos simulados.
- **Uma sessão escreve por worktree.** A trilha C nunca toca os arquivos da A, e vice-versa. Se a Tarefa 13 achar um processo de bot criado fora de `server/procs.ts`, em `server/index.ts`, o conserto desse ponto vai para a trilha A e a C só entrega o teste.
- **Inventário antes das trilhas:** a Tarefa 1 termina antes de abrir a 11 e a 12, porque a declaração de cada driver sai do quadro dela.
- **Pontos de encontro:**
  1. antes da Tarefa 16, o orquestrador junta a branch da trilha C na da A, com `git merge`;
  2. antes da Tarefa 20, junta a da trilha B. Num conflito nas assinaturas dos catálogos, regenera com `node scripts/generate-locale.mjs --record-hashes`.
- **Contratos da trilha C:** as assinaturas que a trilha A espera estão em cada tarefa, no bloco “Produz”. Se uma mudar, o orquestrador avisa a A antes da tarefa seguinte.
- **Contratos da trilha B:** os da spec (seção “Interfaces e UX”): `GET` e `PUT /api/agent-network`, `GET /api/agent-network/destinations`, `PATCH /api/bots/:id` com `networkAllow`, `serverModeRefusal` na leitura da instância, `pausedReason` em rotinas e webhooks, `code: "agent_permission"`, `actsAsOwner: false` e `mayActAsOwner: false`. As respostas do servidor são simuladas nos testes.
- **Se o usuário preferir uma trilha só,** a ordem 0, 1, 2 a 10, 11 a 15, 16, 17, 18, 19, 20 a 23 funciona em série, sem mudar nenhuma tarefa.

## Tarefas

### Tarefa 0: base

- [ ] Conferir que a 2026-12-13-04 está `entregue` na `main` e que `git merge-base --is-ancestor <merge da 04> main` vale. Se não, a execução não começa: a 05 usa a 04 entregue.
- [ ] `git merge main` na branch da 05 (a branch hoje só tem a spec, a ADR e este plano). Resolver, se houver, o conflito na linha da 05 em `docs/changes/README.md` e na lista de `docs/architecture/decisions/README.md` (a 0011 e a 0012 acrescentam linha ao fim da mesma lista).
- [ ] `pnpm install --frozen-lockfile` no worktree.
- [ ] Conferir com `git grep` que existem, depois do merge: `PER_PERSON`, `personKeyOf`, `server/identity/people-directory.ts` (`managersOfBots`), `botOwner`, `InternalCapability` e `mintInternalCapability` em `server/index.ts`, `EXTERNAL_RUNTIME_GENERATION`, `externalRuntimeMayCall`, `SERVICE_ALLOW` em `server/request-auth.ts`, `row(ALL, "/api/internal/*", "service"` em `server/identity/route-permissions.ts`, `openCredentialBroker` e `BoxRequiredError` em `server/bot-box/`. Uma falta é dúvida ao orquestrador.
- [ ] Anotar no ledger o valor atual da catraca de tamanho do `index.ts` e a contagem de `REMAINING` do escopo `admin`.
- [ ] `pnpm vitest run server/identity scripts/testing/admin-scope-ratchet.test.ts scripts/testing/route-permission-ratchet.test.ts scripts/testing/file-size-ratchet.test.ts server/bot-box/detect.test.ts server/bot-box/egress-gate.test.ts server/bot-box/broker.test.ts server/request-auth.test.ts`. Esperado: PASS. Uma falha aqui para a execução e vai ao orquestrador.

### Tarefa 1: inventário de credencial por driver

Sem código de produto. É a primeira tarefa de produto (decisão 7 da revisão) e produz o quadro que as tarefas 11, 12 e 16 seguem.

**Arquivo:** novo `.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/ledger.md`, com a seção “Inventário”.

- [ ] **Parte A, credencial por driver.** Listar, com `git grep -n` em `server/drivers/`, `server/credential-env.ts`, `server/config.ts`, `server/bot-box/broker-env.ts` (`BROKERED_PROVIDERS`), `server/bot-box/sign-in-masks.ts` e `server/bot-box/broker-mcp.ts`, cada driver e cada instância de provedor que se autentica de algum modo. Para cada um: arquivo e linha; a variável de ambiente, o arquivo de login ou o argumento que leva a credencial; e a classe:
  - **sem credencial** (Ollama local, por exemplo);
  - **chave coberta pelo broker** (a chave e o endereço base estão em `BROKERED_PROVIDERS`);
  - **chave que o broker não cobre** (sem endereço base; `DMZBOT_CODEX_API_KEY`);
  - **login por assinatura** (arquivo de login montado: Claude, Codex e outros);
  - **especial recusado**: Grok Build (chave pelo `authenticate` do ACP) e a ponte de token do Codex;
  - **não prova**: o que não der para classificar com evidência. Vai para a lista “dúvidas” e fica recusado por padrão.
- [ ] **Parte B, rotas internas.** Listar, com `git grep` em `server/` e em `server/drivers/agents-*.ts`, cada rota `/api/internal/*` (a base tem cerca de 106 caminhos distintos), com o arquivo que a trata, a ação e a permissão proposta pelas famílias da spec. Marcar como “dúvida” a rota que não cabe numa família ou que cabe em duas. Na dúvida vale a mais restrita; a rota cuja ação não cabe em nenhuma declara `bots.trust`.
- [ ] **Parte C, processos de bot.** Listar cada ponto que cria processo de dono `bot` (`server/procs.ts`, `owner === "bot"`, e os que não passam por ali: MCP de provedores por API, shell do Skill Burger, ACP, Pi, Antigravity, Muse), dizendo se passam por `box.wrap`.
- [ ] **Parte D, buscas do servidor.** Listar cada ponto em que o servidor busca uma URL por pedido de conteúdo de fora (webhooks em `server/routes/webhooks.ts` e `server/webhook-address.ts`, MCP remoto, imagens, `server/wait-probes.ts`, `server/web-panel-framing.ts`, `server/bot-api-host.ts`), dizendo se resolve o nome e confere o endereço.
- [ ] **Parte E, catraca.** Listar as entradas de `REMAINING` do escopo `admin` que a 05 resolve (as quatro da Q119 e as que citam a 05) e as que ficam, com o motivo.
- [ ] Commit `docs(provedores): inventário de credenciais, rotas internas e processos de bot (2026-12-13-05)`.

**Revisão do orquestrador:** as listas “dúvidas” das partes A e B vão ao usuário antes das tarefas 3 e 12.

### Tarefa 2: autoridade do turno

**Arquivos:**
- novos `server/identity/turn-authority.ts` e `server/identity/turn-authority.test.ts`;
- novos `server/host/turn-actor.ts` e `server/host/turn-actor.test.ts`;
- `server/index.ts`: o tipo `InternalCapability` ganha `actor?: string`; `mintInternalCapability` e o registro do turno ligam `turn-actor` (só a ligação);
- `server/host/late-tool-results.ts` e o teste: a capacidade de turno encerrado (`endedTurnCapability`) não tem `actor`.

**Produz:**
- `type TurnOrigin = { kind: "person"; person: string } | { kind: "author"; person: string } | { kind: "handoff"; from: TurnOrigin } | { kind: "none" }`;
- `actorOf(origin: TurnOrigin): string | null`, que devolve a chave da pessoa, a do autor ou a da origem da cadeia;
- `registerTurnActor(threadId: string, generation: string, origin: TurnOrigin): void` e `turnActorOf(threadId: string, generation: string): string | null`;
- `effectivePermissions(capability: { botId: string; actor?: string }): ReadonlySet<Permission>`, com a interseção pessoa ∩ dono ∩ configuração;
- `mayTurn(capability, need: Permission | readonly Permission[] | "chat"): { ok: true } | { ok: false; permission: Permission; reason: "actor-lacks" | "owner-lacks" | "owner-inactive" | "no-actor" }`;
- dependências injetadas: `permissionsOf(key: string): ReadonlySet<Permission> | null` (permissões efetivas do `identity.db`, `null` para pessoa inexistente, desativada ou sem perfil), `ownerOf(botId: string): string | null` (o `botOwner` da 04) e `useOnly: ReadonlySet<Permission>` (as permissões de uso do catálogo, para o bot sem dono).

- [ ] **Testes vermelhos:**
  - a interseção, com cada combinação de pessoa, dono e configuração: tudo permite, só a pessoa falta, só o dono falta, só a configuração falta;
  - bot sem dono: o conjunto do dono é o de uso do catálogo;
  - dono desativado: conjunto vazio e `reason: "owner-inactive"`, que diz o motivo;
  - pessoa desativada, inexistente ou sem perfil: conjunto vazio;
  - sem `actor`: só `"chat"` passa, com `reason: "no-actor"` para o resto;
  - repasse: origem ∩ dono do destino, nunca mais que a origem, e uma cadeia de três bots não amplia nada;
  - rotina e webhook: o `actor` é o `createdBy`, e sem `createdBy` é ninguém;
  - permissão tirada entre duas chamadas do mesmo turno recusa a segunda, com o mesmo token;
  - `actor` gravado no início do turno e imutável: um segundo `registerTurnActor` para o mesmo `(threadId, generation)` é ignorado;
  - a capacidade de turno encerrado não tem `actor`;
  - o modo local não registra nem consulta nada.
- [ ] **Implementar.** O `actor` nunca vem do corpo da requisição nem do texto do modelo.
- [ ] **Catracas:** o `index.ts` não cresce.
- [ ] `pnpm vitest run server/identity/turn-authority.test.ts server/host/turn-actor.test.ts server/host/late-tool-results.test.ts`.
- [ ] Commit `feat(identidade): autoridade do turno pela interseção de pessoa, dono e configuração (2026-12-13-05)`.

### Tarefa 3: regra `turn`, tabela das rotas internas e catraca

**Arquivos:**
- novo `server/identity/internal-route-permissions.ts` e o teste dele;
- `server/identity/route-permissions.ts`: `RouteRule` ganha `"turn"`; a linha `/api/internal/*` passa de `service` a `turn`;
- `server/identity/route-gate.ts` e `server/identity/route-gate.test.ts`: o portão `turn` (bearer que resolve para capacidade viva ou runtime externo registrado; sessão de pessoa não passa; a origem da conexão não conta);
- `server/index.ts`, no bloco de `path.startsWith("/api/internal/")`: depois de resolver a capacidade e as cercas atuais, chama `mayTurn` com a linha da tabela e responde 403 `agent_permission` (só a ligação);
- `scripts/testing/route-permission-ratchet.test.ts`;
- novo `scripts/testing/internal-route-ratchet.test.ts`.

**Consome:** `mayTurn` da Tarefa 2 e o quadro da parte B da Tarefa 1.

**Produz:**
- `INTERNAL_ROUTES: readonly { methods: readonly Method[]; path: string; turn: Permission | readonly Permission[] | "chat"; why?: string }[]`;
- `internalRuleOf(method: Method, path: string): { turn: ... } | null`, que devolve `null` para rota sem linha, e o servidor nega;
- a resposta `403 { error, code: "agent_permission", permission }`, com a frase “Esta ação precisa da permissão X” (a frase do catálogo fica com a trilha B; aqui só o código e a permissão).

- [ ] **Testes vermelhos:**
  - uma linha para cada rota do quadro da Tarefa 1, com a permissão da família;
  - `internalRuleOf` devolve `null` para uma rota inventada, e o portão responde 403 (negar quando falta informação);
  - o portão `turn`: bearer de capacidade passa; sessão de pessoa, 401; sem bearer, 401; bearer válido sem a permissão no conjunto, 403 `agent_permission` com `permission`;
  - o modo local não consulta a tabela: o `service` de hoje continua;
  - **catraca das rotas internas:** o teste varre o código atrás de toda rota `/api/internal/*` e falha quando uma não tem linha `turn`;
  - **catraca do `service`:** o teste falha quando a tabela do modo servidor ainda tem uma linha `service`. Ela fica vermelha até a Tarefa 4, e a Tarefa 3 a deixa marcada como esperada, com a lista das linhas que a Tarefa 4 fecha.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] `pnpm vitest run server/identity/route-gate.test.ts server/identity/internal-route-permissions.test.ts scripts/testing/route-permission-ratchet.test.ts scripts/testing/internal-route-ratchet.test.ts`.
- [ ] Commit `feat(identidade): regra turn e permissão de cada rota interna (2026-12-13-05)`.

### Tarefa 4: fim da confiança `service` e do loopback

**Arquivos:**
- `server/request-auth.ts` e o teste dele: `loopbackTrust()` não devolve confiança nenhuma no modo servidor; `SERVICE_ALLOW` fica só no modo local;
- `server/identity/route-permissions.ts`:
  - `/api/bots/:id/messages/guarded`, `/api/bots/:id/requests/:id` e `/api/bots/:id/requests/:id/interrupt` passam a `off`;
  - `GET /api/health/engines` passa a `public`;
  - `GET /api/seats` fica `usage.manage` sem a marca `service`;
  - as linhas `base` e as públicas perdem a marca `service` (detalhe 8);
  - `POST /api/testing/internal-capability`: ver a nota abaixo;
- `server/index.ts`: o atalho do CLI (`x-dmzbot-cli-owner`, `DMZ_CLI_OWNER_STDIN`, perto das linhas 774 e 1235 da base) deixa de valer no modo servidor, e `GET /api/health/engines` devolve só `{ app, engines, sandbox }` com a contagem de motores prontos, sem nome nem versão;
- `server/cli-pairing.ts` e `server/cli-service-trust.e2e.test.ts`: a rota de pareamento continua `off` no modo servidor;
- `deploy/update.sh`, `deploy/update-npm.sh`, `deploy/e2e/run.sh`, `.github/workflows/docker.yml` e `server/headless/commands.ts`: só leitura, para provar que seguem chamando `health/engines` sem credencial; nenhum muda.

**Nota sobre `POST /api/testing/internal-capability`:** a spec diz que a rota “continua só em build de teste” e que a tabela do modo servidor não tem `service`, mas não diz que regra a linha tem. A rota confere sozinha a chave `DMZ_TEST_INTERNAL_CAPABILITY_KEY` (`timingSafeEqual`) e responde 404 sem ela. Esta tarefa a registra como `public`, com o `why` “confere a chave de build de teste e responde 404 sem ela”, e um teste prova o 404 sem chave. Aprovado pelo usuário em 2026-12-14, junto com o plano.

- [ ] **Testes vermelhos (modo servidor):**
  - uma requisição de loopback sem sessão e sem bearer só alcança as rotas `public`; cada rota não pública responde 401;
  - o atalho do CLI não dá escopo nenhum, com e sem o cabeçalho, e `dmzbot owner …` continua funcionando (não passa pelo HTTP);
  - as três rotas do Cloud respondem `off`;
  - `health/engines` responde sem credencial, só a contagem, sem nome nem versão de motor, com os campos `app` e `sandbox`; `GET /api/health` continua sem a versão do servidor;
  - `GET /api/seats` recusa o loopback e o token e passa para a sessão com `usage.manage`; `TOKEN_PERMISSIONS` não muda;
  - as linhas `base` (`DELETE /api/bots/:id/queue/:id`, `POST /api/bots/:id/tasks`, `POST /api/threads/:id/respond`, `GET /api/threads/:id/messages`, `GET /api/attachments/:id`, `GET /api/bots`, `GET /api/auth/session`) só passam para pessoas;
  - **a catraca do `service` da Tarefa 3 fica verde:** nenhuma linha da tabela do modo servidor tem `service`;
  - **modo local:** `SERVICE_ALLOW`, o atalho do CLI e os testes de `request-auth` passam sem edição.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] `pnpm vitest run server/request-auth.test.ts server/identity/route-gate.test.ts server/cli-service-trust.e2e.test.ts scripts/testing/route-permission-ratchet.test.ts scripts/testing/internal-route-ratchet.test.ts`.
- [ ] Commit `feat(identidade): sem confiança service nem loopback confiável no modo servidor (2026-12-13-05)`.

### Tarefa 5: recusa por falta de permissão e grupo `agents` da Auditoria

**Arquivos:**
- novos `server/host/agent-denials.ts` e `server/host/agent-denials.test.ts`;
- `shared/identity/audit-events.ts` e o teste: o grupo `agents` com os seis eventos (`agents.denied`, `agents.network-changed`, `agents.network-denied`, `agents.work-paused`, `agents.work-resumed`, `agents.work-taken`), todos de uma vez, para as tarefas 10 e 17 só os usarem;
- `server/identity/audit.ts` e o teste: os eventos entram na cadeia de hash, e `details` nunca leva conteúdo de conversa, chave, e-mail nem caminho de URL;
- `server/index.ts`: a recusa do portão `turn` chama o acumulador, e o fim do turno, a interrupção e a parada do servidor o descarregam (só a ligação).

**Produz:**
- `createAgentDenials(deps: { record(event: AgentsAuditEvent): void; notice(threadId: string, text: PermissionNotice): void }): { deny(turn: { threadId: string; generation: string; botId: string; actor: string | null }, permission: Permission, route: string): void; flush(turn: { threadId: string; generation: string }): void; flushAll(): void }`;
- `agents.denied` com `{ actor, bot, permission, route, count }`.

- [ ] **Testes vermelhos:**
  - a recusa devolve ao agente o código, a permissão e a frase (já na Tarefa 3) e **uma** linha de aviso na conversa, `runtime.notice`, a quem pediu, mesmo com N recusas;
  - N recusas iguais do mesmo turno para a mesma permissão viram uma linha com `count: N`; permissões diferentes viram linhas diferentes;
  - a linha é gravada no fim do turno, na interrupção e em `flushAll()` (parada do servidor); um turno sem recusa não grava;
  - o evento não leva conteúdo da conversa, só a chave, o bot, a permissão e o padrão da rota (`/api/internal/...` sem query nem corpo);
  - o grupo `agents` aparece na lista do filtro, e um evento fora da lista é recusado pelo gravador;
  - sem `actor`, o aviso não vai a ninguém e a linha traz `actor: null`.
- [ ] **Implementar.**
- [ ] **Catracas:** o `index.ts` não cresce.
- [ ] Commit `feat(identidade): recusa do agente com motivo, aviso e Auditoria (2026-12-13-05)`.

### Tarefa 6: nível “perguntar”

**Arquivos:** `server/host/spawn-level.ts` e `server/host/delegated-level.ts` (e os testes), o ponto que aplica as concessões lembradas de comandos (`docs/approval-levels.md` descreve o fluxo), e a ligação no `index.ts` só se precisar.

**Consome:** `mayTurn` e `effectivePermissions` (Tarefa 2).

**Produz:** `turnApprovalLevel(configured: ApprovalLevel, effective: ReadonlySet<Permission>, origin?: ApprovalLevel): ApprovalLevel`, que devolve `"ask"` quando `bots.trust` falta, e nunca um nível acima de `origin` no repasse.

- [ ] **Testes vermelhos:**
  - sem `bots.trust` no conjunto efetivo, o turno roda em `ask` num bot em Full e num bot com aprovação automática;
  - as concessões lembradas do bot não valem para esse turno;
  - com `bots.trust`, o nível do bot vale como hoje;
  - rotina e webhook seguem a regra pelo conjunto do autor;
  - o repasse roda no menor nível entre o do filho e o da origem;
  - quem responde ao cartão segue as regras da 04 (quem iniciou, quem pediu e o dono do bot);
  - o modo local não muda.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] Commit `feat(servidor): turno sem bots.trust roda em perguntar (2026-12-13-05)`.

### Tarefa 7: chave “age como o dono” e as quatro checagens `admin`

**Arquivos:**
- `server/index.ts`: `botApiAsOwnerAvailable()` sempre falso no modo servidor; `canManageCommandAllowlist` (perto da linha 1078 da base) passa a `may(auth, "bots.trust")`;
- `server/bot-api-host.ts` (a rota `POST /api/bots/:id/bot-api/acts-as-owner`, que o `index.ts` liga): marcar responde 403 no modo servidor; desmarcar continua livre; `actsAsOwner: false` e `mayActAsOwner: false` na leitura;
- `server/bot-api-fence.ts`: a chave já marcada roda como qualquer chave, sem apagar o dado;
- `server/routes/bot-messages.ts` (`ownerReview`, perto da linha 216 da base) e `server/host/mcp-chat.ts`: `connectors.manage`, e também `bots.trust` quando o MCP é por comando;
- `server/routes/threads.ts` (`ownerCanOpenOutside`, perto da linha 312 da base): `may(auth, "bots.trust")`;
- `scripts/testing/admin-scope-ratchet.test.ts`: baixa `REMAINING` e remove o que a tarefa fecha;
- os testes de cada arquivo.

- [ ] **Testes vermelhos (modo servidor):**
  - marcar “age como o dono” dá 403; desmarcar funciona; uma chave já marcada roda confinada, na cerca e no confinamento de sempre;
  - a leitura mostra `actsAsOwner: false` e `mayActAsOwner: false`;
  - cada uma das três checagens convertidas, contra Owner, Administrador, Membro e uma pessoa só com a permissão pedida;
  - o cartão de MCP por comando exige `connectors.manage` e `bots.trust`;
  - o modo local fica como está, com os testes de hoje;
  - a catraca do escopo `admin` perde as quatro entradas.
- [ ] **Implementar.**
- [ ] **Catracas,** com o `index.ts` sem crescer.
- [ ] Commit `feat(identidade): chave sem agir como o dono e checagens admin por permissão (2026-12-13-05)`.

### Tarefa 8: leitura de conversas pelo agente

**Arquivos:** o tratamento de `session-read`, `session-search` e `recall` (`server/read-and-draft.ts`, `server/host/outside-fence.ts`, `server/drivers/agents-call.ts` e o ponto de `recallThreads` em `server/index.ts`, conforme a parte B da Tarefa 1) e os testes.

**Consome:** `actor` da Tarefa 2 e o filtro de audiência da 04.

- [ ] **Testes vermelhos:**
  - o bot da Ana, pedido por ela, não traz o conteúdo de uma conversa privada do Diego, mesmo sendo o mesmo bot e o mesmo servidor;
  - sem `actor`, `session-read`, `session-search` e `recall` não devolvem nenhuma conversa;
  - a pessoa de uma sala lê a conversa da sala, e quem não está nela, não;
  - o filtro de audiência da 04 e o `recallThreads` do bot continuam valendo, e o novo filtro só restringe;
  - modo local sem mudança.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] Commit `feat(servidor): o agente só lê as conversas de quem pediu (2026-12-13-05)`.

### Tarefa 9: runtime externo

**Arquivos:** `server/index.ts` (`externalRuntimeCapability` e `externalRuntimeMayCall`, perto das linhas 1635 e do bloco `/api/internal/` da base), `server/external-runtime.ts` e os testes.

**Consome:** a origem em cadeia da Tarefa 2.

- [ ] **Testes vermelhos:**
  - o bearer do runtime, sem repasse, alcança só `assignment-status`, e `coordinate-bots` responde 403;
  - com uma atribuição ativa, herda a autoridade da origem dela, e nunca mais;
  - a atribuição encerrada volta a só `assignment-status`;
  - o token permanente só identifica o runtime: sem turno, `actor` é ninguém;
  - modo local sem mudança.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] Commit `feat(servidor): runtime externo com a autoridade do turno que executa (2026-12-13-05)`.

### Tarefa 10: rotinas e webhooks com autor

**Arquivos:**
- `server/routines.ts`, `server/webhooks.ts`, `server/webhook-ingress.ts` e os esquemas deles: `createdBy` e `pausedReason` (`no-author`, `author-inactive`, `author-lacks-permission`), aditivos, com a versão anterior lendo o que a nova grava (`server/data-format.ts`);
- `server/routes/routines.ts` e `server/routes/webhooks.ts`: gravam `createdBy` na criação, por pessoa ou pelo agente movido por ela; `PATCH` e a reativação exigem a permissão da área mais poder editar o bot, e quem reativa passa a ser o autor;
- `server/identity/administration.ts` e o gancho de mudança de perfil ou de estado da pessoa (só a chamada), mais a checagem antes de cada disparo;
- `server/host/team-messages.ts`: o aviso na caixa “Precisa de você”, uma vez por item, a quem tem `bots.manage` efetiva (`managersOfBots()` da 04);
- `server/index.ts`: só a ligação do gancho de perfil e do `actor` de rotina e webhook com a Tarefa 2;
- os testes de cada um.

**Produz:** `authorOf(kind: "routine" | "webhook", id: string): string | null`, que alimenta o `TurnOrigin` `author` da Tarefa 2.

- [ ] **Testes vermelhos:**
  - `createdBy` gravado na criação por pessoa e por agente, e é a chave `p_`;
  - item sem autor no modo servidor nasce, ou é carregado, pausado com `no-author`, e quem tem `bots.manage` recebe um aviso, uma vez por item;
  - pausa quando o autor é desativado e quando perde a permissão da área, nos dois pontos (a mudança e o disparo): um disparo com o autor sem permissão não roda;
  - o autor, se ativo, e quem tem `bots.manage` são avisados;
  - assumir passa a autoria, exige a permissão da área e poder editar o bot, e grava `agents.work-taken`;
  - volta sozinho quando o mesmo autor volta a poder (`agents.work-resumed`), e `no-author` nunca volta sozinho;
  - a pausa grava `agents.work-paused`;
  - a versão anterior lê `routines.json` e `webhooks.json` com os campos novos;
  - o modo local não ganha campo nem pausa.
- [ ] **Implementar.**
- [ ] **Catracas,** e `REMAINING` se uma checagem `admin` de `server/routes/routines.ts` sair.
- [ ] Commit `feat(servidor): rotinas e webhooks com autor e pausa (2026-12-13-05)`.

### Tarefa 11: recusa de partida e gancho de build de teste (trilha C)

**Arquivos:** novos `server/bot-box/server-mode-box.ts` e `server/bot-box/server-mode-box.test.ts`; novo `server/bot-box/test-box-hook.ts` e o teste dele; `server/bot-box/detect.ts` (`DMZ_BOT_BOX=required` assumido pelo modo servidor).

**Produz:**
- `serverModeBoxRefusal(opts: { platform: NodeJS.Platform; env: NodeJS.ProcessEnv; argv: readonly string[]; detect(): BoxDetection; selfTest(): Promise<boolean>; openBroker(): Promise<{ close(): Promise<void> }> }): Promise<{ code: "platform" | "detection" | "not-required" | "broker"; message: string } | null>`, que devolve a primeira condição que falha, na ordem da spec, com o motivo em linguagem do operador;
- `testBoxHook(env, build: { test: boolean }): { box: FakeBox; broker: FakeBroker } | null`, que só devolve algo em build de teste, e um build de release o recusa e não o lê.

- [ ] **Testes vermelhos (detecção injetada):**
  - Windows, macOS: recusa `platform`;
  - Linux sem `bwrap`, e com autoteste que falha: recusa `detection`;
  - `DMZ_BOT_BOX=0`, `off` e `--no-sandbox`: recusa `not-required`; sem `DMZ_BOT_BOX`, o modo servidor assume `required`;
  - o broker que não abre: recusa `broker`;
  - Podman ou Node em Linux, com `bwrap` e `required` funcionando: nenhuma recusa;
  - a mensagem diz o motivo e o que fazer, sem caminho de arquivo nem segredo;
  - o gancho de teste cumpre as quatro condições em build de teste, e um build de release o recusa (o teste cobre as duas);
  - os testes da caixa real ficam em `*.linux.test.ts`; o modo local não chama nada.
- [ ] **Implementar.** Descobrir primeiro como o gancho `DMZ_TEST_INTERNAL_CAPABILITY_KEY` é recusado em release (`server/testing/index-fixture.ts`, `scripts/verify-data.ts`) e seguir o mesmo molde.
- [ ] Commit `feat(caixa): recusa de partida do modo servidor e gancho de build de teste (2026-12-13-05)`.

### Tarefa 12: declaração de credencial por driver e catraca das credenciais (trilha C)

**Arquivos:** novos `server/credential-declaration.ts` e `server/credential-declaration.test.ts`; `server/bot-box/` (`plan.ts`, `broker-env.ts`, `sign-in-masks.ts`) para a recusa na criação do processo; `server/procs.ts` (a chamada); os drivers que o quadro da Tarefa 1 classificou; novo `server/bot-box/credential-ratchet.test.ts`.

**Consome:** o quadro da parte A da Tarefa 1.

**Produz:**
- `type CredentialDeclaration = "none" | "brokered-key" | "unbrokered-key" | "subscription-login"`;
- `declarationOf(instance: { driver: string; instanceId: string }): CredentialDeclaration | null`, e `null` quando o driver não declara;
- `serverModeRefusalOf(instance): null | "unbrokered-key" | "subscription-login" | "undeclared"`, em que `undeclared` e o Grok Build e a ponte do Codex são recusados;
- `assertProcessPlanIsBrokered(plan: BoxPlan): void`, que lança `CredentialRefusedError` quando o plano levaria uma credencial que não é `dmz_t0_` ou um arquivo de login legível, mesmo que a declaração erre.

- [ ] **Testes vermelhos:**
  - um driver sem declaração faz o teste falhar (a lista de drivers vem do diretório, para um driver novo ser pego);
  - `serverModeRefusalOf` para cada classe: sem credencial e chave coberta passam; chave não coberta, login por assinatura, Grok Build, ponte do Codex e driver sem declaração são recusados com o motivo certo;
  - o plano de um processo com uma chave crua no ambiente, ou com um arquivo de login montado, é recusado na criação, com a declaração dizendo que está certo;
  - **catraca das credenciais:** monta o plano de cada driver no modo servidor, com valores de teste em `config.json`, nas variáveis `DMZ_*` e dos provedores, nos arquivos de login do HOME e em `workspace-credentials.json`, e falha se algum processo de bot receber, no ambiente ou num arquivo montado, uma credencial que não seja `dmz_t0_`;
  - o mesmo teste prova que `identity.db`, `sessions.json`, `config.json`, `workspace-credentials.json`, `external-runtimes.json` e os backups não estão em nenhum caminho montado, nem numa pasta pai montada, e que uma **mutação do plano** que os monte faz o teste falhar;
  - o modo local não chama a recusa.
- [ ] **Implementar.** O autoteste da caixa em Linux (`self-check.linux.test.ts`) cobre o mesmo na caixa real, e roda na CI.
- [ ] Commit `feat(caixa): declaração de credencial por driver e catraca das credenciais (2026-12-13-05)`.

### Tarefa 13: todo processo de bot pela caixa (trilha C)

**Arquivos:** novo `server/bot-box/every-bot-process.test.ts`; `server/procs.ts`, `server/host/room-sessions.ts` e os pontos que o quadro da parte C da Tarefa 1 apontou.

- [ ] **Testes vermelhos:**
  - no modo servidor, todo processo de dono `bot` (motores com shell, ACP, Pi, Antigravity, Muse, MCP de provedores por API e shell do Skill Burger) é criado por `box.wrap`; o teste falha se um tipo de processo não passa por ela;
  - sem caixa, o processo é recusado (`BoxRequiredError`) e não roda solto;
  - os processos que não são de bot (login, `engine-install`, `vps-command`) não entram;
  - os provedores por API que rodam no processo do servidor ficam como estão;
  - o modo local não muda.
- [ ] **Implementar** só o que o teste achar fora da caixa. Um ponto em `server/index.ts` vai para a trilha A, e a C só entrega o teste.
- [ ] Commit `test(caixa): todo processo de bot passa pela caixa no modo servidor (2026-12-13-05)`.

### Tarefa 14: bloqueios fixos e busca única de URL (trilha C)

**Arquivos:**
- novo `server/safe-fetch.ts` e `server/safe-fetch.test.ts`;
- `server/bot-box/egress-gate.ts` e o teste: os bloqueios fixos valem no modo servidor; o gate não consulta os conectores de rede;
- `server/browser/egress/policy.ts`, `server/browser/egress/gate.ts` e os testes: `browserEngine.egress.allow` e `localNetwork` deixam de ter efeito no modo servidor;
- os pontos de busca da parte D da Tarefa 1 (`server/routes/webhooks.ts`, `server/webhook-address.ts`, MCP remoto, imagens), que passam a usar `safeFetch`.

**Produz:** `safeFetch(url: string, opts?: { signal?: AbortSignal; maxRedirects?: number }): Promise<Response>`, que resolve o nome, confere cada endereço, conecta no endereço conferido e confere de novo cada redirecionamento, e `isFixedBlock(address: string): boolean`.

- [ ] **Testes vermelhos:**
  - loopback, rede privada, link-local, metadados de nuvem e endereços reservados (IPv4 e IPv6, incluindo IPv4 mapeado em IPv6) são recusados no egress-gate, no gate do navegador e em `safeFetch`;
  - um nome que resolve para um endereço bloqueado é recusado, e um que resolve para um público e um bloqueado também;
  - **troca de DNS:** o nome que resolve público na conferência e privado na conexão não alcança o destino, porque a conexão vai ao endereço conferido;
  - **redirecionamento** para um endereço bloqueado é recusado;
  - `localNetwork: true` e `allow` do navegador não abrem nada no modo servidor, e abrem como hoje no modo local;
  - nenhuma política (Tarefa 15) abre um bloqueio fixo.
- [ ] **Implementar.**
- [ ] Commit `feat(caixa): bloqueios fixos de rede e busca única de URL no modo servidor (2026-12-13-05)`.

### Tarefa 15: política de rede, registro de destinos e lista por bot (trilha C)

**Arquivos:**
- novos `server/agent-network/policy.ts`, `server/agent-network/destinations-log.ts` e os testes;
- `server/config.ts` e o teste: a chave `agentNetwork` (`{ mode: "free" | "allowlist"; destinations: string[] }`) em `config.json`, aditiva;
- o esquema do registro do bot: `networkAllow?: string[]`, aditivo;
- `server/bot-box/egress-gate.ts` e `server/browser/egress/gate.ts`: consultam uma decisão só, lida a cada conexão nova.

**Produz:**
- `parseDestination(text: string): { kind: "name" | "wildcard" | "address"; host: string; port?: number } | { error: "invalid" | "blocked" }`;
- `decideAgentNetwork(target: { host: string; port: number }, ctx: { policy: AgentNetwork; botAllow?: readonly string[] }): { allow: true } | { allow: false; reason: "outside-policy" | "outside-bot-list" }`;
- `openDestinationsLog(dir: string, now: () => Date): { record(entry: { host: string; port: number; bot: string; person: string | null }): void; list(opts: { cursor?: string; limit: number }): { destinations: { host: string; port: number; bot: string; person: string | null; count: number; lastAt: string }[]; next?: string }; prune(): void }`.

- [ ] **Testes vermelhos:**
  - modo Livre: qualquer destino público passa, e cada destino alcançado é registrado (host, porta, bot, quem pediu e contagem; nunca caminho nem parâmetros);
  - modo Só destinos permitidos: passa só o destino da lista, por nome, curinga (`*.exemplo.com`) ou endereço público, com porta opcional; um destino que não casa com nada é negado;
  - a lista do bot só restringe: com ela, vale a interseção com o servidor; sem ela, vale o servidor; uma lista nunca amplia;
  - `parseDestination` recusa um destino inválido e um endereço que os bloqueios fixos fecham;
  - a decisão é lida a cada conexão nova: a mudança vale na seguinte, e as abertas terminam sozinhas;
  - o registro é NDJSON 0600, por mês, com retenção de 90 dias (`prune`), só no modo Livre, ordenado do mais recente ao mais antigo, com cursor;
  - a versão anterior lê `config.json` e o registro do bot com os campos novos;
  - o modo local não consulta a política.
- [ ] **Implementar.**
- [ ] Commit `feat(rede): política de internet dos agentes, registro de destinos e lista por bot (2026-12-13-05)`.

### Tarefa 16: ligação da partida, das instâncias e do login por assinatura

Depois do ponto de encontro 1 (a trilha C junta na A).

**Arquivos:**
- `server/index.ts`: a partida chama `serverModeBoxRefusal` antes de abrir a porta e encerra com o motivo, usa o gancho de teste da Tarefa 11 em build de teste, e o modo servidor assume `DMZ_BOT_BOX=required`; a leitura e a seleção da instância usam `serverModeRefusalOf` (só a ligação);
- `server/identity/route-permissions.ts`: as rotas e telas de login por assinatura de provedor passam a `off` no modo servidor;
- a leitura de instâncias (`server/registry*.ts` e o que o `git grep` de `readyToRun` apontar): `serverModeRefusal` (`unbrokered-key` ou `subscription-login`) e o botão de usar recusado com o motivo;
- `server/testing/index-fixture.ts`, `scripts/control-dmz.ts`, `scripts/verify-data.ts`: a fixture sobe com a caixa e o broker falsos;
- `scripts/testing/route-permission-ratchet.test.ts`, `scripts/testing/file-size-ratchet.test.ts`.

- [ ] **Testes vermelhos (modo servidor):**
  - a partida recusa por plataforma, detecção, `required` e broker, com a mensagem, antes de abrir a porta (detecção injetada);
  - o servidor sobe sem as instâncias recusadas, e a leitura mostra `serverModeRefusal` em cada uma;
  - as rotas de login por assinatura respondem `off`;
  - a fixture e um e2e sobem o servidor real numa máquina sem caixa, com o gancho; um build de release recusa o gancho;
  - `--no-sandbox` é recusado;
  - uma caixa que cai faz cada novo processo de bot ser recusado, e o servidor continua respondendo;
  - o modo local não muda.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] Commit `feat(servidor): partida só com caixa e broker, e instâncias sem cobertura recusadas (2026-12-13-05)`.

### Tarefa 17: rotas da rede, conectores `off` e Auditoria da rede

**Arquivos:**
- novo `server/routes/agent-network.ts` e o teste: `GET` e `PUT /api/agent-network`, `GET /api/agent-network/destinations`;
- `server/identity/route-permissions.ts`: as três linhas com `agents.network`; `/api/network-connectors/*` passa a `off`; `PATCH /api/bots/:id` aceita `networkAllow` para `bots.manage` ou `agents.network`; `POST /api/bots/:id/bot-api/acts-as-owner` fica `webhooks.create`;
- `server/routes/bot-patch.ts`: o campo `networkAllow`;
- `server/index.ts`: a ligação da rota, e o egress-gate da caixa deixa de consultar os conectores de rede (só a ligação);
- `server/host/agent-denials.ts`: `agents.network-changed` e `agents.network-denied` (acumulado por turno e por destino);
- `scripts/testing/route-permission-ratchet.test.ts`, `scripts/testing/file-size-ratchet.test.ts`.

**Consome:** `decideAgentNetwork`, `parseDestination` e `openDestinationsLog` (Tarefa 15) e o acumulador (Tarefa 5).

- [ ] **Testes vermelhos:**
  - `GET` devolve `{ mode, destinations }` e `PUT` valida cada destino, respondendo 400 com a frase da recusa para um inválido ou fechado pelos bloqueios fixos; só quem tem `agents.network` lê e muda;
  - `GET .../destinations` devolve `{ destinations: [{ host, port, bot, person, count, lastAt }] }`, do mais recente ao mais antigo, com cursor;
  - `networkAllow` só é editável por `bots.manage` ou `agents.network`;
  - um agente que pede para mudar a política precisa de `agents.network` no conjunto efetivo do turno;
  - a mudança da política e da lista do bot vai para a Auditoria, sem caminho de URL; negações repetidas do mesmo bot ao mesmo destino viram uma linha com contagem;
  - os conectores de rede respondem `off`, e o gate da caixa não os consulta; os dados gravados ficam intactos;
  - a política muda e vale na conexão seguinte, no gate da caixa e no do navegador;
  - o modo local não ganha rota nem efeito.
- [ ] **Implementar.**
- [ ] **Catracas.**
- [ ] Commit `feat(rede): política de internet dos agentes, destinos alcançados e conectores desligados (2026-12-13-05)`.

### Tarefa 18: interface da rede dos agentes (trilha B)

**Arquivos:**
- novo componente em Configurações → Segurança (`src/components/settings/`, ao lado das seções de Segurança; o arquivo exato vem do `git grep` da página Segurança) com a política, a lista de destinos e “Destinos alcançados”;
- o campo da lista de destinos nas configurações do bot (`src/components/bot-settings/`), com a nota “Só restringe a política do servidor”;
- o acesso à página Segurança também para `agents.network`;
- `src/locales/{en,pt-br}.json`, incluindo `serverError.agents.*` com as seis recusas novas (permissão do agente, destino fora da política, destino inválido, instância sem cobertura do broker, login por assinatura indisponível, chave que age como o dono indisponível).

- [ ] **Testes vermelhos** de componente e de estado, com as respostas simuladas dos contratos:
  - a seção só aparece para quem tem `agents.network`, e a página Segurança abre para ela;
  - Livre e Só destinos permitidos, adicionar e remover destino, o texto de que rede interna, privada e de metadados nunca abre;
  - os estados carregando, vazio (“Nenhum destino alcançado ainda.”), erro com “Tentar de novo”, salvando e salvo; carregar mais;
  - “Destinos alcançados” só no modo Livre;
  - a lista funciona por teclado, com o destino lido por inteiro por leitor de tela; no estreito, cada destino vira um bloco com alvos de 44 px;
  - o campo por bot e a nota.
- [ ] **Implementar,** seguindo `DESIGN.md` com Impeccable.
- [ ] **Catálogos:** `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- [ ] Commit `feat(interface): acesso à internet dos agentes e destinos alcançados (2026-12-13-05)`.

### Tarefa 19: interface da instância recusada, do item pausado, do aviso, da chave e galeria (trilha B)

**Arquivos:**
- a linha da instância de provedor, com `serverModeRefusal` e o botão de usar desabilitado com o motivo visível;
- rotinas e webhooks: o item pausado, o motivo e “Reativar e assumir”;
- a conversa: a linha de aviso da recusa, com a permissão que faltou;
- o cartão da chave de API do bot, sem o interruptor “agir como o dono” (`actsAsOwner: false` e `mayActAsOwner: false`);
- a página Auditoria: o tipo “Agentes” e frases legíveis para os seis eventos;
- `identity-preview.html` e `src/identity-preview.tsx`: a seção de rede e os estados;
- `DESIGN.md` §17: a seção de rede e a regra do controle bloqueado com motivo para a instância;
- `src/locales/{en,pt-br}.json`.

- [ ] **Testes vermelhos:**
  - a instância recusada mostra o motivo como texto visível e o botão de usar desabilitado;
  - o item pausado mostra o motivo e “Reativar e assumir”, e o botão exige as permissões do contrato;
  - o aviso da recusa mostra a permissão que faltou;
  - o cartão da chave não tem o interruptor no modo servidor e o tem no modo local;
  - a Auditoria filtra por “Agentes” e mostra a frase de cada evento;
  - os estados de cada superfície, em `en` e `pt-br`.
- [ ] **Implementar.**
- [ ] **Galeria:** a seção de rede e os estados, em Marinho e Marfim, larga e estreita, com `?skin=` e nomes longos.
- [ ] **Catálogos.**
- [ ] Commit `feat(interface): instância recusada, item pausado e aviso de recusa do agente (2026-12-13-05)`.

### Tarefa 20: e2e do modo servidor e catraca final

Depois do ponto de encontro 2.

**Arquivos:** novo `server/identity/agent-authority.e2e.test.ts`, no padrão de `server/identity/authorization.e2e.test.ts` e `per-person.e2e.test.ts`, com a caixa e o broker falsos de build de teste; `scripts/testing/admin-scope-ratchet.test.ts`; `scripts/testing/internal-route-ratchet.test.ts`.

- [ ] **e2e no modo servidor,** com a Ana e o Diego (Membro) e a Carla (Administrador):
  - o Diego, sem `publish.create`, pede para publicar e recebe a recusa, com o aviso na conversa e a linha na Auditoria sem o conteúdo; a Carla, com ela, publica;
  - a Ana, sem `bots.trust`, usa um bot em Full e vê os cartões;
  - o shell de um bot, com o bearer do próprio turno, não alcança as conversas de outra pessoa nem abre conversa em outro bot, e sem bearer não alcança nada;
  - a Carla muda a política de rede, e a negação aparece na Auditoria;
  - uma rotina cujo autor perde a permissão pausa, e quem a reativa a assume;
  - a leitura de conversas pelo agente e a chave que não age como o dono.
- [ ] **Catracas finais:** nenhuma entrada de `REMAINING` cita mais a 05; a catraca do `service` e a das rotas internas estão verdes; o `index.ts` não cresceu.
- [ ] **Modo local:** `pnpm vitest run server/request-auth.test.ts server/cli-service-trust.e2e.test.ts` e os testes de pareamento, desktop e bot box passam sem edição.
- [ ] Commit `test(servidor): e2e de autoridade e rede dos agentes (2026-12-13-05)`.

### Tarefa 21: conferência na tela

- [ ] **Galeria:** `identity-preview.html`, em Marinho e Marfim, larga (1440 px) e estreita (390 px), por teclado. Screenshots em `docs/pr-screenshots/2026-12-13-05-autoridade-dos-agentes/`.
- [ ] **App real:** pela skill `verify-dmz`, com a fixture isolada em modo servidor, caixa e broker falsos e duas pessoas sintéticas. Ver a recusa do Diego, a seção de rede e a lista de destinos, a instância recusada, o item pausado e o cartão da chave sem o interruptor.
- [ ] **Smoke do modo servidor** pelo roteiro de `docs/verification/identity.md`, atualizado na Tarefa 22.
- [ ] **Registro:** o que foi visto e o que não pôde ser visto vai ao ledger.
- [ ] Commit `docs(interface): screenshots da autoridade e da rede dos agentes (2026-12-13-05)`.

### Tarefa 22: documentos

- [ ] **Charters:**
  - Provedores e ferramentas: autoridade do turno, caixa e broker obrigatórios no modo servidor, política de rede, instâncias recusadas;
  - Identidade e acesso: regra `turn` no lugar de `service`, riscos abertos fechados, grupo `agents` da Auditoria, `agents.network`;
  - Servidor e conversas: `actor` na capacidade, autor de rotinas e webhooks.
- [ ] **ADR 0010:** a regra `service` trocada por `turn` e os riscos da 05 fechados. **ADR 0012:** estado `accepted`, na branch da mudança.
- [ ] **`docs/bot-box.md`**, **`docs/verification/identity.md`** (o roteiro das jornadas da spec), **`DESIGN.md`** §17 (se a trilha B não o fez) e o item de controle de acesso de [asvs-l2.md](../../identidade-e-acesso/asvs-l2.md) que dependia da 05.
- [ ] **`docs/architecture/decisions/README.md`:** a linha da 0012 com o estado novo.
- [ ] Commit `docs(provedores): charters, ADR e roteiros da autoridade dos agentes (2026-12-13-05)`.

### Tarefa 23: fechamento (orquestrador)

- [ ] **Revisão** do diff inteiro da branch contra a spec e os onze critérios de aceite.
- [ ] **Ledger e relatório:** `ledger.md` com as revisões por tarefa, e `report.md` no formato de `docs/contexts/_templates/report.md`.
- [ ] **Registro:** a linha da 05 `entregue`, com o link do PR, a spec, o plano, a ADR 0012 e o relatório.
- [ ] **Branch atualizada:** `git merge main` (a `main` local) e `git merge origin/main`. Depois, o gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados de todas as tarefas.
- [ ] **GitHub:**
  1. push da branch;
  2. PR em rascunho, com os screenshots e as evidências;
  3. Auto-fix ligado;
  4. label `full-ci`;
  5. checagens do Windows, se o job `static` pedir;
  6. marcar pronto uma vez.
- [ ] **CI e merge:** CI vermelho, conflito ou revisão são corrigidos com teste até ficar verde, incluindo os `*.linux.test.ts` com a caixa. Com todos os requisitos da ADR 0006, `gh pr merge <n> --merge -R XxxPhEnOmxxX/DmzBot`.

## Efeitos e segurança

- **Dados:** o `identity.db` não muda de versão. `config.json` (`agentNetwork`), o registro do bot (`networkAllow`), `routines.json` e `webhooks.json` (`createdBy`, `pausedReason`) ganham campos aditivos, que a versão anterior lê. O registro de destinos é um arquivo NDJSON novo, 0600, com retenção de 90 dias, só no modo Livre. Nenhum dado é apagado: os conectores de rede ficam desligados com os dados intactos, e uma chave já marcada “age como o dono” perde o efeito sem perder o dado.
- **Serviços, dependências e segredos:** nenhum novo. Nenhum teste chama provedor ou serviço real; os valores de credencial dos testes são sintéticos e não entram em log nem em commit.
- **Segurança:** a mudança é, ela própria, o fechamento de risco (`service`, loopback confiável, credenciais na caixa). Riscos aceitos: o token do broker vale para o shell do próprio bot até o fim do turno; uma recusa acumulada se perde se o processo morrer antes de gravar; o modo Livre alcança qualquer endereço público; o texto de fora que induz uma ação é da 2026-12-13-13.
- **Servidor sem caixa:** quem sobe `DMZ_MODE=server` fora de Linux com a caixa passa a ver a recusa de partida. Não há instalação em funcionamento, então não há migração.
- **Git e subagentes:** commits locais por tarefa. Nenhum subagente é usado por este plano sem a aprovação do usuário; a execução em trilhas por sessões é proposta e segue o que o usuário decidir. Push da branch, PR em rascunho, label `full-ci`, marcar pronto uma vez e o merge são do orquestrador, conforme o `AGENTS.md`. O que não está acima fica fora do escopo.

## Verificação e entrega

- **Durante as tarefas:** testes focados, lint, typecheck e catracas a cada commit; a revisão do orquestrador a cada commit. Os testes de Linux com a caixa rodam na CI.
- **No fechamento:**
  - o gate local (`pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados);
  - o gate inteiro no GitHub Actions, com `full-ci`, incluindo os testes de Linux com a caixa e o broker;
  - o e2e do modo servidor da Tarefa 20 e o smoke de `docs/verification/identity.md`;
  - a conferência na tela da Tarefa 21: a seção de rede, a instância recusada, o item pausado e o cartão da chave, em Marinho e Marfim, larga e estreita.
- **Saída:** o teste do usuário no ambiente funcional, que marca a mudança como `verificada`.
- **Desvio:** qualquer desvio da spec ou da ADR 0012 para a execução e volta ao usuário, com recomendação.
