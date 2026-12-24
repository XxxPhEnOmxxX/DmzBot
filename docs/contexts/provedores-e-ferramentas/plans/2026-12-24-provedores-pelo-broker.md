# Plano — Provedores pelo broker e caixa obrigatória

Mudança 2026-12-14-27. [Spec](../specs/2026-12-24-provedores-pelo-broker.md) · [ADR 0017](../../../architecture/decisions/0017-assinaturas-pelo-broker.md) · [ADR 0024](../../../architecture/decisions/0024-provedores-por-declaracao-e-caixa-obrigatoria.md) · [grilling](../../../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md). **Espera a aprovação do usuário antes de qualquer código.**

**Objetivo:** o servidor usa a assinatura ou a chave do cliente sem credencial na caixa. **Arquitetura:** o broker de hoje ganha credencial por requisição e destino declarado; a caixa passa a obrigatória. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: o teste falha antes, lido; depois passa, lido.
- `server/index.ts` não cresce; regra nova vai para módulo próprio.
- Nenhuma credencial real em teste, log, chat ou argumento; só valores falsos.
- Textos em `en` e `pt-br`; `pnpm i18n:check`.
- Cada configuração entrega tela **e** ferramenta do agente; a ferramenta nunca recebe segredo.
- Nada abre cartão em turno sem pessoa.

## Pontos de atenção na revisão

Cada um tem teste na fatia indicada.

1. Declaração com endereço que resolve para o próprio servidor, o broker ou metadados: recusada, também por redirecionamento (F1).
2. Pasta montada que contenha `providers/` por cima, e motores que hoje guardam pasta lá (contas Claude, Codex por endereço, OpenCode): não podem passar a ser recusados sem motivo (F2b).
3. Credencial removida no meio de um turno: a requisição seguinte dá 401 e o processo continua (F1, F3).
4. Máquina sem caixa: os provedores por API continuam respondendo (F6).
5. Login que não pode ser mostrado em tela nem devolvido por rota, inclusive na leitura da ferramenta (F3, F11).

## Fatias

Marcas: **[idx]** `server/index.ts`; **[rp]** `server/identity/route-permissions.ts`; **[loc]** `src/locales/{en,pt-br,source-hashes}.json`.

| Fatia | Marcas | Depende | Paralelo com |
| --- | --- | --- | --- |
| F1 broker | — | — | F2 |
| F2 declaração e catraca | — | — | F1 |
| F3 cofre e contrato da IA | — | F1, F2 | F6 |
| F4 motor por declaração | — | F3 | F5, F7 |
| F5 Codex por endereço | — | F3 | F4, F7 |
| F2b proteger `providers/` | — | F5 (mesmas pastas) | F4 |
| F6 caixa obrigatória | [loc] | F1 (mesmo `box.ts`) | F3 |
| F7 IA recusada visível | [loc] | F3 (mesmo `routes/instances.ts`) | F4, F5 |
| F8 Claude por token | — | experimento E2, F3 | F4 |
| F9 plano ChatGPT | [rp] | experimento E1, F5 (mesmo `codex.ts`) | F8 |
| F10 tela do provedor | [loc] | F3, F7 | F11 |
| F11 ferramenta do agente | — | F3 | F10 |
| F12 ligar | [idx] [rp] | F4 a F11 | — |
| F13 retiradas | [rp] [loc] | F12; **sim do usuário na hora** | — |
| F14 fechamento | — | todas | — |

Dependências de outras mudanças: a **2026-12-14-28** liga junto com F6 e F7, e F7 grava as recusas no registro de acompanhamento dela (`server/host/automation-log.ts`; se ainda não existir, F7 grava só a Auditoria e o resto entra na F14). A **2026-12-13-13** conta com o shell isolado de F6. **2026-12-13-11** e **2026-12-13-14**: nenhuma dependência de código. A **2026-12-24-30** (login de um motor não recusa o bot de outro) mexe em `brokered-spawn.ts` e `box.ts` e ainda não está na `main`: F1 e F2 só começam depois que ela entrar.

Comando de teste de cada fatia: `pnpm exec vitest run <arquivos tocados e os que os importam>`, `pnpm typecheck`, `pnpm lint`. Cada fatia termina com commit `tipo(provedores): resumo (2026-12-14-27)`.

### F1 — Broker: credencial por requisição e destino declarado

- **Arquivos:** `server/bot-box/{broker,broker-env,box}.ts`; testes `broker.test.ts`, `broker-env.test.ts`, `broker-fixed-blocks.test.ts`.
- **Produz:** um grant com `current(): Promise<string | null>`; um grant com `{ upstream, header, internal?: { host, port } }` vindo da IA (campo novo no pedido de spawn). F1 e F2 fecham esses nomes juntas antes de codar.
- **Testes vermelhos:** token renovado vale na requisição seguinte; `current()` nulo dá 401 `credential_unavailable`; cabeçalho de credencial do cliente é descartado; interno alcança só o host:porta declarado; outra porta, redirecionamento e metadados são recusados; o egress-gate continua recusando o mesmo endereço.
- **Sem pessoa:** igual; o broker não pergunta nada. **Tela e ferramenta:** não há.

### F2 — Declaração de credencial e catraca

- **Arquivos:** `server/credential-declaration.ts`, `server/bot-box/brokered-spawn.ts`, `server/bot-box/credential-ratchet.test.ts` e `.linux.test.ts`.
- **Produz:** classe `brokered-subscription` (aceita); `serverModeRefusalOf(instance, ctx)` considera a declaração da IA.
- **Testes vermelhos:** cada mecanismo cai na classe certa; declaração incompleta é `unbrokered-key`; nenhum processo de bot recebe credencial que não seja `dmz_t0_`; mutação que monte a credencial faz a catraca falhar.

### F2b — Proteger `providers/`

- **Arquivos:** `server/bot-box/brokered-spawn.ts`, `server/{claude-accounts,claude-endpoints,codex-endpoints}.ts` (as pastas de motor saem de `providers/`).
- **Testes vermelhos:** pasta pai que contenha `providers/` é recusada; Codex por endereço e Claude por endereço continuam partindo.

### F3 — Cofre da credencial e contrato da IA

- **Arquivos:** novo `server/provider-credential-store.ts`; `server/routes/instances.ts`; tipos em `shared/`; `shared/identity/audit-events.ts` (`agents.internal-endpoint-declared` e `-removed`).
- **Produz:** `PUT/DELETE /api/instances/:id/credential` com `{ secret }`, resposta só `{ state }`; leitura com `credential { state, expiresAt? }` e `declaration { keyEnv, header, baseUrlEnv, baseUrl, internal }`. A regra `need("providers.manage", "/api/instances/*")` já cobre.
- **Testes vermelhos:** a leitura nunca traz o segredo; arquivo 0600 e escrita atômica; remover vale na requisição seguinte; `internal: true` recusa metadados, link-local e as portas do servidor e do broker; declaração vai à Auditoria sem chave.
- **Sem pessoa:** as rotas exigem sessão com `providers.manage`.

### F4 — Motor por declaração e predefinições

- **Arquivos:** `server/drivers/acp/{custom,qwen,hermes,kimi}.ts` e testes.
- **Consome:** `declaration` (F3), grant (F1).
- **Testes vermelhos:** o ACP declarado recebe `dmz_t0_` na variável e a URL do broker; o arquivo de Qwen e o de Hermes têm a URL do broker e o nome da variável, sem chave, e ficam na pasta do motor na casa do público; Kimi recebe `KIMI_MODEL_*`; sem declaração, recusa.
- **Tela e ferramenta:** F10 e F11. **Sem pessoa:** igual a com pessoa.

### F5 — Codex por endereço e organização

- **Arquivos:** `server/drivers/{codex-endpoint-config,codex}.ts`, `server/codex-endpoints.ts`.
- **Testes vermelhos:** `base_url` no broker e `dmz_t0_` em `DMZBOT_CODEX_API_KEY` e `DMZBOT_COMPANY_API_KEY`; nenhuma chave em argumento.

### F6 — Caixa obrigatória por padrão e aviso

- **Arquivos:** `server/bot-box/{detect,boot,server-mode-box,box}.ts`, `shared/bot-sandbox.ts`, tela de Atualizações, `docs/bot-box.md`, `.github/workflows/docker.yml` (passo "stock host"), lançadores que precisem declarar `DMZ_BOT_BOX=0` (`scripts/control-dmz.ts`, `server/testing/`, `server/dev-server.ts`).
- **Testes vermelhos:** sem variável, rodando da fonte, a caixa é esperada; onde ela falha o servidor sobe, o agente com programa próprio é recusado com o motivo e um provedor de API responde; `DMZ_BOT_BOX=0` liga sem caixa e o estado carrega o aviso permanente.
- **Tela:** motivo e aviso no painel. **Ferramenta:** leitura do estado pela `app_settings`; nenhuma ferramenta liga ou desliga a caixa. **Sem pessoa:** o turno é recusado e registrado.
- **Verificação:** `server/bot-box/*.linux.test.ts` na VM.

### F7 — IA recusada visível

- **Arquivos:** `server/harness/registry.ts`, `server/routes/instances.ts`, `server/bot-box/sign-in-masks.ts`, `server/user-errors.ts`, `server/user-errors-retired.test.ts`.
- **Produz:** campo `serverModeRefusal` na leitura; chaves `serverError.providers.*` (as antigas `serverError.agents.unbrokeredKey` e `subscriptionLogin` continuam retiradas; não reaproveitar o nome).
- **Testes vermelhos:** a IA recusada aparece com motivo e não pode ser escolhida para um bot; credencial vencida ou removida muda o estado e grava uma recusa; um aviso a quem tem `providers.manage` por mudança de estado, não por turno (o canal de aviso é o da 14-28; **não conferido** se já existe na hora da fatia).
- **Sem pessoa:** recusa, registra, avisa; a reserva do bot vale.

### F8 — Claude por token (pede E2 antes)

- **Experimento E2 (conta real, pede o sim do usuário na hora):** o Claude Code aceita o token temporário em `CLAUDE_CODE_OAUTH_TOKEN` com a URL do broker, e quais outros hosts chama. Se falhar, a fatia não entra e a decisão volta ao usuário.
- **Arquivos:** `server/drivers/claude.ts` (hoje apaga `CLAUDE_CODE_OAUTH_*`, linha 117), `server/claude-accounts.ts`.
- **Testes vermelhos:** com o CLI falso, `dmz_t0_` no processo, o token real só no broker, `anthropic-beta` repassado, nenhum `.credentials.json` na caixa.

### F9 — Plano ChatGPT (pede E1 antes)

- **Experimento E1 (conta real, pede o sim do usuário na hora):** código de aparelho, ou retorno na URL pública; se nenhum, login na máquina do administrador com envio do registro.
- **Arquivos:** `server/drivers/{codex,codex-plan-token,chatgpt-plan-auth}.ts`, rotas de login em `server/routes/` e `route-permissions.ts`.
- **Testes vermelhos:** com o emissor falso, renovação no meio do processo vale na requisição seguinte; sem refresh token na caixa; erro definitivo apaga e mostra "Entre de novo".

### F10 — Tela do provedor

- **Arquivos:** `src/components/{EnginesSettings,EngineSetup,ClaudeSignIn,DeviceSignIn,ClaudeEndpoints}.tsx`, catálogos.
- **Testes vermelhos:** o campo de segredo é só de escrita; cada estado aparece em texto; o aviso de termos aparece em assinatura e não bloqueia; o motivo da recusa é texto visível.
- **Conferência:** skill `verify-dmz`, Midnight e Daylight, larga e estreita, alvos de 44 px no estreito.

### F11 — Ferramenta do agente

- **Arquivos:** `server/app-settings/{registry,permissions}.ts`, testes.
- **Produz:** a entrada `engines` aceita os tipos declarados, endereço interno e predefinições, com `providers.manage`; nenhuma ferramenta nova.
- **Testes vermelhos:** quem não tem a permissão é recusado; nenhum valor de segredo é aceito nem devolvido; a resposta diz em uma linha onde colá-lo (Configurações → Provedores → nome → credencial); turno sem pessoa não muda provedor. Medir os bytes da descrição antes e depois e registrar no PR.

### F12 — Ligar

- **Arquivos:** `server/index.ts` (só a ligação de uma linha; o que houver de regra vai para módulo próprio), `server/bot-box/box.ts:553` (`trustTurnBearers`), `route-permissions.ts` (logins que só o programa renova passam a `off`).
- **Testes vermelhos:** e2e: login recusado responde `off`; token de turno vale só enquanto o turno vive. A caixa obrigatória (F6), a recusa visível (F7) e as assinaturas (F8, F9) entram na `main` juntas, com a 14-28.

### F13 — Retiradas (pede o sim do usuário na hora)

- **Arquivos:** entrada pessoal (`server/routes/own-sign-in.ts`, `server/engine-homes/own-claude.ts`, `/api/instances/:id/own-auth/*`, a parte pessoal de `ClaudeSignIn`) e `server/drivers/local-inject.ts` com os que o importam, substituídos pelo endereço interno declarado.
- **Testes vermelhos:** a rota responde como rota sem regra; um modelo local declarado responde pelo broker. Primeiro o código; os dados ficam.

### F14 — Fechamento

- e2e em servidor isolado com motor falso cobrindo os cinco critérios da spec; `context.md` de Provedores e ferramentas, Identidade e acesso e Interface e desktop; `docs/bot-box.md`; ADR 0024 aceita; ledger e relatório.

## Efeitos e segurança

Sem migração, dependência, subagente ou segredo real. Serviço real só em E1, E2 e na verificação do usuário, cada um com o sim na hora. Git pelo fluxo provisório do `AGENTS.md`; o gate completo só com permissão.

## Verificação e entrega

Testes focados, typecheck e lint por fatia; `*.linux.test.ts` de caixa na VM; conferência na tela. A saída é o teste do usuário no ambiente funcional, com conta real para Claude e ChatGPT.
