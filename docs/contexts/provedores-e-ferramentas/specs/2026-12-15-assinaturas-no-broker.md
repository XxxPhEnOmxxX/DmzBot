# Spec — Assinaturas e demais provedores pelo broker

Mudança 2026-12-14-27 (feature). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md) (Q361 a Q374, confirmado em 2026-12-15). ADR: [0017](../../../architecture/decisions/0017-assinaturas-pelo-broker.md), aceita com esta spec; emenda a [ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) §4 e §5.1. Origem: [Q328](../../../changes/decisions.md#14-26-q328), sobre a Q306, a Q311 e a Q312 da 2026-12-14-26. Base: a `main` com a 2026-12-14-28 entregue (caixa e broker ligados na partida, instâncias por assinatura recusadas, Q357). Insumo só de leitura: o levantamento `fatos-14-27.md` (scratch da 14-26, ref da 05 em `147b57d269`). O plano é escrito depois do experimento do ChatGPT (seção “Experimentos”).

## Objetivo e experiência

O servidor volta a usar assinaturas e os provedores que o broker não cobre, sem que nenhuma credencial real chegue à caixa. O Owner configura, por instância, a conta, o modelo e o modelo reserva; as pessoas usam a instância como hoje.

Quem usa:
- **Owner, ou quem tem `providers.manage`:** cola o token do Claude, entra com o plano ChatGPT, informa chaves e URLs base, declara um modelo interno e escolhe modelo e reserva;
- **pessoa da empresa:** conversa com o bot; vê um aviso na conversa quando a reserva entra;
- **Auditoria:** vê cada declaração de endereço interno.

Resultado observável:
- uma instância Claude com o token do `claude setup-token` roda turnos no servidor, e a tela mostra só “Configurado”;
- uma instância do plano ChatGPT roda turnos e continua rodando depois que o token de acesso expira, sem reiniciar o processo do bot;
- Qwen, Hermes, Kimi e o ACP declarado rodam com chave e URL base do Owner;
- em todo processo de bot, as variáveis de credencial só têm `dmz_t0_`, e `DATA_DIR/providers/` não aparece;
- cada instância fora dos mecanismos cobertos mostra o motivo e não pode ser usada.

## Escopo

**Entra** (Q361 a Q370), por mecanismo:

| Mecanismo | Provedores | Entrada do Owner |
| --- | --- | --- |
| Chave de API com URL base declarada | Codex por endpoint (`DMZBOT_CODEX_API_KEY`) e pela organização (`DMZBOT_COMPANY_API_KEY`); Qwen; Hermes; Kimi; ACP personalizado com declaração; Claude pelo Bedrock com chave de API do Bedrock | chave e URL base; no ACP, também a variável da chave, o cabeçalho e a variável da URL base |
| Assinatura renovada pelo servidor | plano ChatGPT (modo b de hoje) | login pela forma que o experimento da Q371 provar |
| Token longo sem renovação | Claude por `claude setup-token`; Grok Build, se o experimento da Q373 passar | colar o token ou a chave |

Também entram:
- o modelo e o modelo reserva por instância (Q366);
- a exceção do modelo interno, só pelo broker, com Auditoria (Q365);
- `DATA_DIR/providers/` na lista de caminhos que a caixa nunca vê (Q368);
- o aviso de termos ao configurar uma assinatura (Q369);
- a retirada da entrada pessoal: `/api/instances/:id/own-auth/*`, `server/routes/own-sign-in.ts`, `server/engine-homes/own-claude.ts` e a parte pessoal de `ClaudeSignIn` (Q367).

**Fica:**
- a chave de API das cinco variáveis de hoje, pelo grant fixo;
- o provedor `openai-compat`, no processo do servidor, como está;
- o código dos drivers recusados, com a declaração de credencial;
- a política de rede dos agentes, sem mudança.

**Fica recusado,** com o motivo na instância, até mudança própria (Q361, Q363, Q364):
- toda assinatura que só o CLI renova: `claude auth login`, login próprio e código de aparelho do Codex, Qwen OAuth, Nous Portal (e `HERMES_CODEX_BASE_URL`), Kimi `/login`, Grok, Gemini e os motores da seção 1.11 dos fatos;
- a assinatura por requisição: Bedrock por perfil ou SSO e Vertex, recusados com o motivo na tela até uma linha própria (Q378);
- o ACP personalizado sem declaração;
- o Grok Build, se o experimento falhar.

**Fora do escopo:** limites de gasto por pessoa (2026-12-14-02); assinar requisições SigV4 ou gerar o token do Google no broker; o servidor renovar logins de CLI de terceiros; qualquer migração ou leitura de dado antigo.

**Restrições:** nenhuma dependência nova; serviço real só nos experimentos e na verificação do usuário, com aprovação explícita; nenhum segredo real em teste, log, chat ou argumento de processo.

## Design

### Broker

**Grant de credencial atual** (Q362). Novo tipo, sobre o `serve` de hoje:
- upstream fixo na emissão;
- a cada requisição, o broker chama `current()` no servidor e põe o cabeçalho que ela devolve;
- `current()` devolve o token válido, renovando antes se preciso, sob a trava que o plano ChatGPT já usa; sem credencial, o broker responde 401 com `code: "credential_unavailable"`, e o turno termina com a recusa de autenticação de hoje (`TurnAuthenticationRefusedError`);
- os cabeçalhos de credencial do cliente continuam descartados.

**Grant fixo:** fica só para chave de API (Q362). Ganha o upstream declarado pelo Owner, no lugar das cinco URLs base fixas, e o cabeçalho por protocolo: `authorization: Bearer` para `openai`, `x-api-key` para `anthropic`, `x-goog-api-key` para `gemini`, ou o cabeçalho declarado no ACP.

**Modelo interno** (Q365):
- a instância por chave pode marcar a URL base como “endereço interno”; o grant guarda `internal: { host, port }`;
- o broker abre o bloqueio fixo só para esse destino, conferido depois da resolução de nome, e só para requisições desse grant;
- o broker não segue redirecionamento para outro destino;
- metadados de nuvem, link-local e as portas do próprio servidor e do broker nunca abrem;
- o egress-gate da caixa e o gate do navegador continuam recusando o endereço;
- a declaração e a remoção gravam `agents.internal-endpoint-declared` e `agents.internal-endpoint-removed`, com a instância, o host e a porta, sem a chave nem o caminho.

**Variáveis cobertas.** `broker-env.ts` passa a cobrir, cada uma com a URL base que a acompanha:

| Variável no processo do bot | URL base no broker | Grant |
| --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | `ANTHROPIC_BASE_URL` | credencial atual |
| `DMZBOT_CHATGPT_TOKEN` (`env_key` do Codex) | `model_providers.<id>.base_url` | credencial atual |
| `DMZBOT_CODEX_API_KEY`, `DMZBOT_COMPANY_API_KEY` | `model_providers.<id>.base_url` | fixo |
| `AWS_BEARER_TOKEN_BEDROCK` | `ANTHROPIC_BEDROCK_BASE_URL` | fixo |
| `KIMI_MODEL_API_KEY` | `KIMI_MODEL_BASE_URL` | fixo |
| `DMZBOT_QWEN_<ID>_API_KEY` (`envKey` da rota) | `baseUrl` da rota | fixo |
| a `key_env` do provedor `custom` do Hermes | `base_url` do provedor | fixo |
| a variável declarada no ACP | a variável de URL declarada | fixo |
| a ponte do Grok Build | `CURSOR_BACKEND_URL` | credencial atual (seção Grok Build) |

As variáveis que passam a ser cobertas saem de `UNBROKERED_KEY_ENV` e `SUBSCRIPTION_ENV`. A ponte de token do Codex (`auth.command` com socket) continua recusada pelo nome.

### Declaração de credencial

- `credential-declaration.ts` ganha a classe `brokered-subscription` (assinatura renovada pelo servidor ou token longo), aceita.
- A classe é da instância inteira, e a pior decide (Q184). Exemplos: Qwen com rota declarada é `brokered-key`; sem rota, `unbrokered-key`; Codex com login próprio é `subscription-login`.
- `serverModeRefusal` continua com `unbrokered-key` e `subscription-login`; a frase de `subscription-login` passa a dizer “assinatura que só o próprio CLI renova”.

### Por provedor

**Claude por `setup-token`** (Q370, condicionado ao experimento da Q372):
- o Owner gera o token na máquina dele e cola na tela da instância;
- o servidor grava `DATA_DIR/providers/claude-token/<sha256(instanceId)>/credentials.json`, modo 0600, escrita atômica, com `{ token, savedAt }`;
- o processo do bot recebe `CLAUDE_CODE_OAUTH_TOKEN=dmz_t0_…` e `ANTHROPIC_BASE_URL` no broker; o `CLAUDE_CONFIG_DIR` é a pasta do motor na caixa, sem `.credentials.json`;
- o broker põe `authorization: Bearer <token>` e deixa passar o `anthropic-beta`;
- `claude auth login` e o comando de copiar saem da tela no servidor.

**Plano ChatGPT** (Q371):
- o login segue a forma provada pelo experimento (A, B ou C, seção “Experimentos”); o registro fica onde está hoje, `DATA_DIR/providers/chatgpt-plan/<sha256(instanceId)>/credentials.json`;
- o servidor renova com `grant_type=refresh_token`, como hoje; o erro terminal apaga os tokens e a instância mostra “Entre de novo”;
- o Codex recebe `model_providers.<id>` com `env_key = "DMZBOT_CHATGPT_TOKEN"` e `base_url` no broker; `DMZBOT_CHATGPT_TOKEN` é o `dmz_t0_`;
- os modos (a) e (c) de hoje ficam recusados.

**Codex por endpoint ou organização:** como hoje, com `base_url` no broker e a chave no grant fixo.

**Grok Build** (Q373, condicionado):
- o Owner cola a chave do Grok Build na tela da instância; ela fica onde está hoje, `DATA_DIR/providers/grok-build/<sha256(instanceId)>/credentials.json`;
- a ponte (`bridge.ts`) recebe o `dmz_t0_` no lugar da chave, `CURSOR_BACKEND_URL` no broker e transporte com `httpVersion: "1.1"`;
- o grant tem como upstream fixo o backend do SDK; a troca de chave por token de acesso acontece no servidor, e nem a chave nem o token de acesso chegam à caixa;
- o login do SDK pelo navegador não roda no servidor.

**Qwen** (Q364): o DmzBot escreve em `~/.qwen/settings.json` da pasta do motor uma rota em `modelProviders` com `baseUrl` no broker e `envKey` com o nome da variável; o bloco `env` não recebe chave literal; `oauth_creds.json` e `.env` continuam mascarados.

**Hermes** (Q364): o DmzBot escreve em `config.yaml` um provedor `custom` com `base_url` no broker e `key_env`, nunca `api_key` literal; `auth.json` e `.env` continuam mascarados; o driver continua tirando `OPENAI_API_KEY` e `OPENROUTER_API_KEY`.

**Kimi** (Q364): `KIMI_MODEL_NAME`, `KIMI_MODEL_PROVIDER_TYPE`, `KIMI_MODEL_BASE_URL` no broker e `KIMI_MODEL_API_KEY` com o `dmz_t0_`; a pasta `credentials/` continua mascarada.

**ACP personalizado** (Q364):
- o Owner declara o nome da variável da chave, o cabeçalho, o nome da variável da URL base e a URL do upstream;
- o DmzBot põe o `dmz_t0_` na variável da chave e a URL do broker na variável da URL base;
- sem declaração completa, a instância é `unbrokered-key`, recusada.

**Claude pelo Bedrock por chave:** `CLAUDE_CODE_USE_BEDROCK=1`, `ANTHROPIC_BEDROCK_BASE_URL` no broker e `AWS_BEARER_TOKEN_BEDROCK` com o `dmz_t0_`; o broker põe a chave do Bedrock no `authorization`. O perfil AWS e o SSO ficam recusados.

### Conta da instância e credencial

- A conta é da instância e vale para quem usa a instância (Q367). Configurar exige `providers.manage`.
- A credencial é de escrita: a API e a tela mostram o estado (`missing`, `configured`, `refused`, `expired`).
- `DATA_DIR/providers/` entra na lista de `brokered-spawn.ts`; uma pasta pai montada que a contenha também é recusada (Q368).
- A entrada pessoal sai: a linha de `/api/instances/:id/own-auth/*` sai da tabela, e a rota passa a responder como rota sem regra (ADR 0010).

### Modelo e modelo reserva (Q366)

- A instância ganha `model` e `reserveModel`, escolhidos da lista de modelos da própria instância. O nome não reaproveita o `fallbackModel` da sessão ACP, que continua com o significado de hoje.
- A reserva entra quando o turno ainda não começou e o motor:
  - devolve `TurnUsageLimitRefusedError` com `scope: "model"`; ou
  - recusa o modelo principal para a conta.
- Como nada rodou, o mesmo turno começa com a reserva. A conversa mostra uma linha de aviso com o modelo que bateu o limite, a reserva em uso e, se houver, a hora de `resetsAt`.
- Enquanto o limite conhecido do principal valer (`known` com `resetsAt`), os turnos seguintes começam direto na reserva, com o mesmo aviso. Passado `resetsAt`, voltam ao principal.
- `scope: "engine"` ou `"credits"` não troca de modelo e segue com a recusa de hoje. Se a reserva também recusar, vale a recusa dela.

## Interfaces e UX

### HTTP

Todas em `/api/instances/*`, com `providers.manage`, salvo onde se diz.

| Rota | Antes (14-28) | Depois |
| --- | --- | --- |
| `PUT /api/instances/:id/credential` (nova) | — | grava o token do Claude, a chave do Grok Build ou a chave de API; corpo `{ secret }`; responde só o estado |
| `DELETE /api/instances/:id/credential` (nova) | — | apaga a credencial; vale na requisição seguinte do broker |
| `/api/instances/:id/auth/*` do plano ChatGPT | `off` | volta, na forma do experimento (A: início e consulta do código de aparelho; B: início e retorno na URL pública; C: recepção do registro) |
| `/api/instances/:id/auth/*` dos logins que só o CLI renova | `off` | `off` |
| `/api/instances/:id/own-auth/*` | `connections.own` | sem linha (retirada) |
| `PATCH /api/instances/:id` | campos de hoje | ganha `model`, `reserveModel`, `endpoint { baseUrl, protocol, internal }` e, no ACP, `declaration { keyEnv, header, baseUrlEnv }` |

**Contratos:**
- a leitura da instância ganha `credential: { state, expiresAt? }`, `model`, `reserveModel`, `endpoint` e `declaration`; nunca a credencial;
- `PATCH` com `endpoint.internal: true` responde 400 para metadados, link-local e as portas do servidor e do broker;
- o broker responde `{ error, code: "credential_unavailable" }` com 401 quando `current()` não tem credencial;
- a linha de aviso da reserva é um evento de conversa novo, `model-reserve`, com `{ model, reserveModel, resetsAt? }`, sem conteúdo do turno.

**Recusas novas,** com frase e chave em `serverError.providers.*`: credencial ausente, credencial recusada pelo provedor, endereço interno inválido, declaração do ACP incompleta.

### Telas

- **Instância de provedor** (Configurações → Provedores):
  - **mecanismo:** o que a instância usa, com o motivo quando recusada;
  - **credencial:** campo de escrita (“Colar token” ou “Colar chave”), com estado, “Trocar” e “Remover”; nunca mostra o valor;
  - **Claude:** a instrução de rodar `claude setup-token` na própria máquina;
  - **ChatGPT:** o botão de entrar, na forma do experimento;
  - **chave declarada:** URL base, protocolo e a opção “Endereço interno da empresa”, com o texto de que só o broker o alcança e de que a declaração vai à Auditoria;
  - **ACP:** os três campos da declaração;
  - **modelo e reserva:** dois seletores, a reserva sem o modelo principal;
  - **aviso de termos** (Q369), ao configurar uma assinatura: os termos do provedor podem não permitir uma conta usada por várias pessoas; não bloqueia;
  - estados: carregando, vazio, salvando, salvo, erro com “Tentar de novo”, recusada com motivo.
- **Conversa:** a linha de aviso da reserva.
- **Auditoria:** frases legíveis para os dois eventos novos no tipo “Agentes”.
- **Sai:** a entrada pessoal do Claude e o comando `claude auth login` no servidor.

**Acessibilidade e conteúdo:** o motivo de um controle desabilitado é texto visível; o campo de escrita tem rótulo e estado lidos por leitor de tela; no estreito, cada grupo da instância vira um bloco com alvos de 44 px; textos em `en` e `pt-br`, validados por `pnpm i18n:check`; telas pelo DESIGN.md e Impeccable, em Marinho e Marfim, larga e estreita.

## Segurança e operação

- **Credencial real:** só no servidor, em `config.json` (chaves) ou em `DATA_DIR/providers/` (assinaturas e tokens), modo 0600; nunca no ambiente, nos arquivos nem nas pastas montadas da caixa.
- **Refresh token:** nunca sai do processo do servidor.
- **Logs:** sem cabeçalho de credencial nem corpo de requisição do broker.
- **Exceção de rede:** só o broker, só o endereço exato declarado, auditado; o agente continua sem rota direta.
- **Falhas:**
  - renovação que falha de forma transitória: a requisição recebe 401 `credential_unavailable` e o turno termina com a recusa de autenticação, sem derrubar o processo;
  - erro terminal: os tokens são apagados e a instância mostra “Entre de novo”;
  - upstream interno fora do ar: erro de rede do broker, sem tentar outro destino.
- **Riscos aceitos** (ADR 0017): termos de uso da assinatura compartilhada; validade longa do `setup-token`; o shell do bot alcança qualquer caminho sob a URL base interna; o token do broker pode ir a outro host do provedor, onde não vale.

## Experimentos

Três experimentos com conta real do usuário, aprovados em princípio (Q372). Regras comuns:
- cada um roda na VM de teste da 2026-12-12-09, depois de o usuário confirmar a conta;
- o token é gerado e colado pelo usuário no servidor; nunca passa por chat, log nem argumento de processo;
- o resultado vai ao ledger da mudança sem dado da conta: o que funcionou, os códigos de erro e os hosts alcançados;
- o código de experimento é descartável e não vai à `main`.

O experimento do ChatGPT roda antes do plano. Os do Claude e do Grok Build entram no plano antes do código de cada provedor.

### E1 — Login do plano ChatGPT (Q371)

- **Prova:** se o emissor aceita, para o cliente `dynamic_agent_client` do DmzBot, (A) o fluxo de código de aparelho, ou (B) o retorno de PKCE na URL pública do servidor (`DMZ_PUBLIC_URL`).
- **Não prova:** o turno pelo broker, que fica com os falsos no CI e a verificação do usuário.
- **Muda o plano:**
  - **A:** a tela mostra o código e o link do emissor; o servidor consulta o emissor até o login terminar ou expirar;
  - **B:** o botão abre o emissor numa aba; o retorno chega à rota pública de retorno, que conclui o login com o estado da aba;
  - **nenhum:** C, o Owner roda o CLI na máquina dele e envia o registro do login ao servidor por rota com `providers.manage`, sem canal novo no app do Windows (Q379). Se isso não servir, a escolha volta ao usuário.

### E2 — Claude pelo token do broker (Q372)

- **Prova:**
  - o Claude Code aceita `CLAUDE_CODE_OAUTH_TOKEN=dmz_t0_…` sem validar o formato;
  - com `ANTHROPIC_BASE_URL` no broker, o turno funciona com o `authorization` real e o `anthropic-beta` repassado;
  - os hosts que o CLI chama fora da URL base (perfil, uso do plano, telemetria), pelo registro de destinos do modo Livre, e se algum deles leva o token e é essencial ao turno.
- **Muda o plano:**
  - **passa:** o Claude por `setup-token` entra como descrito;
  - **falha** (formato recusado, ou host fora da URL base essencial ao turno): o Claude por assinatura fica fora do plano, e a decisão volta ao usuário; o Claude por chave de API continua como hoje (Q380);
  - hosts não essenciais vão para os riscos do relatório.

### E3 — Grok Build pelo broker (Q373)

- **Prova:**
  - o SDK funciona com o broker como backend fixo (`CURSOR_BACKEND_URL`);
  - o transporte com HTTP/1.1 forçado na ponte serve ao turno inteiro, inclusive aos fluxos contínuos do Connect;
  - a troca de chave por token de acesso passa pelo broker sem que a chave nem o token de acesso cheguem ao processo na caixa.
- **Muda o plano:**
  - **as três passam:** o Grok Build entra como descrito;
  - **qualquer uma falha:** o Grok Build fica recusado e vira linha própria em `docs/changes/README.md`.

## Verificação e mudança

- **TDD, com os falsos que já existem** (Q374): `server/testing/fake-claude-cli.ts` e `fake-oauth-server.ts`, mais upstreams falsos locais no broker.
  - **Grant de credencial atual:** renovação no meio do processo vale na requisição seguinte; remoção dá 401 `credential_unavailable`; os cabeçalhos do cliente são descartados.
  - **Modelo interno:** só o host e a porta declarados; outra porta do mesmo host recusada; redirecionamento recusado; metadados recusados mesmo declarados; o egress-gate recusa o mesmo endereço.
  - **Escritores de configuração:** o `settings.json` do Qwen, o `config.yaml` do Hermes e o ambiente do Kimi têm a URL do broker e o nome da variável, sem chave literal.
  - **Declaração:** cada instância nova cai na classe certa; o ACP sem declaração é recusado.
  - **Modelo reserva:** com o CLI falso, limite `model` antes do turno começa o mesmo turno na reserva, com o aviso; `engine` e `credits` não trocam; depois de `resetsAt`, volta ao principal.
  - **Rotas:** a credencial nunca aparece na leitura; `own-auth` responde como rota sem regra.
- **Catraca das credenciais** (Q374): com valores de teste em `DATA_DIR/providers/`, `config.json` e todas as variáveis novas, nenhum processo de bot recebe credencial que não seja `dmz_t0_`, e nenhum caminho montado contém `DATA_DIR/providers/`; uma mutação do plano que monte a pasta faz o teste falhar.
- **Gate**, com `full-ci`: lint, typecheck, `i18n:check` e testes focados na máquina; suíte, build, e2e e o autoteste da caixa em Linux (`*.linux.test.ts`) no GitHub Actions.
- **Conferência na tela:** pela skill `verify-dmz`, com caixa e broker falsos: a instância Claude com credencial colada, o ACP declarado, o endereço interno, a reserva na conversa e a Auditoria, em Marinho e Marfim, larga e estreita.
- **Verificação do usuário:** na VM da 2026-12-12-09, com conta real: Claude, ChatGPT e, se entrar, Grok Build.
- **Critérios de aceite:**
  1. A leitura de qualquer instância nunca contém a credencial; a tela mostra só o estado.
  2. Em todo processo de bot, as variáveis de credencial só têm `dmz_t0_`, e `DATA_DIR/providers/` não está em caminho montado.
  3. Um token renovado ou removido no servidor vale na requisição seguinte do broker, sem reiniciar o processo.
  4. Nenhum refresh token nem arquivo de login aparece na caixa.
  5. As instâncias da lista “Fica recusado” mostram o motivo e não podem ser usadas.
  6. `/api/instances/:id/own-auth/*` responde como rota sem regra, e a tela não tem entrada pessoal.
  7. A reserva entra só com limite `model` ou recusa do modelo, com o aviso na conversa.
  8. O broker alcança só o endereço interno declarado, e cada declaração está na Auditoria.
  9. O resultado dos três experimentos está no ledger, sem dado da conta.
- **ADR:** a 0017 é aceita com esta spec.
- **Charters:** Provedores e ferramentas (broker por mecanismo, instâncias, modelo reserva, exceção do modelo interno), Identidade e acesso (rota `own-auth` retirada, eventos novos do grupo `agents`) e Interface e desktop (tela da instância e aviso na conversa); `docs/bot-box.md` ganha `DATA_DIR/providers/` e a exceção do broker.
- **Migração:** nenhuma; não há instalação funcionando.
