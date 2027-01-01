# ADR 0017 — Assinaturas e demais provedores pelo broker

> **Emendada pela [ADR 0024](0024-provedores-por-declaracao-e-caixa-obrigatoria.md)** (2026-12-24): §1 (motor por declaração; Grok Build e Bedrock saem), §6 (sem modelo reserva por instância) e §8 (experimentos). Aceita em 2026-12-24.
>
> **Emenda de 2027-01-01 (2027-01-01-08):** o token longo do Claude também pode ser gerado pelo servidor, com a pessoa autorizando no navegador e colando o código; colar um token pronto (Q370) continua. Decisão do usuário, com o risco dos termos da Anthropic apresentado antes ([registro](../../changes/registro/2027-01-01-08.md)).
>
> **Emenda de 2026-12-26 (Q923):** §8 item 3, o login do plano ChatGPT em servidor remoto é o endereço de retorno colado na tela.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-15 |
| Escopo | plataforma |
| Mudança | 2026-12-14-27; depois da 2026-12-14-28 |
| Emenda | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (§4, “só chave de API pelo broker”, e §5.1, “nenhuma política abre um bloqueio fixo”) e as decisões do inventário da 05 que recusavam o Qwen, o Hermes, o ACP personalizado e o Claude pelo Bedrock (Q180, Q185) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md), Q361 a Q380, confirmado em 2026-12-15; [Q328](../../changes/decisions.md#14-26-q328); [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-15-assinaturas-no-broker.md) |

## Contexto e problema

A ADR 0012 §4 deixou no servidor só a chave de API pelo broker e recusou todo login por assinatura e toda chave que o broker não cobre. A ADR 0016 §1.4 manteve a regra (a credencial do provedor fica sempre no broker) e deixou para a 2026-12-14-27 levar o broker aos provedores que faltam, com conta, modelo e modelo reserva configurados pelo Owner (Q311, Q312, Q328).

Fatos levantados por leitura do código na ref da 2026-12-13-05 (`147b57d269`), no scratch `fatos-14-27.md` da 14-26:

- Um grant do broker é um upstream fixo mais cabeçalhos copiados na emissão do token, que vale até o fim do processo, no máximo 24 horas. Existe um grant `serve`, usado pelo GitHub, que pede a credencial atual a cada requisição.
- O broker cobre cinco variáveis (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`). Recusa loopback, rede privada e metadados, recusa `upgrade` e só fala HTTP/1.1.
- Os provedores que faltam caem em sete mecanismos: chave com URL base configurável (Qwen, Hermes, Kimi, Codex por endpoint, chave do Bedrock); token de assinatura que o servidor já renova (plano ChatGPT); token longo sem renovação (`claude setup-token`); assinatura que só o CLI renova, no arquivo dele (login do Claude, login próprio do Codex, Kimi `/login`, Nous Portal, Grok, Gemini, Copilot e outros); assinatura por requisição (Bedrock por perfil, Vertex); endereço interno; e programa sem contrato (ACP personalizado).
- `DATA_DIR/providers/`, onde ficam o login do plano ChatGPT, a chave do Grok Build e as pastas das contas Claude, não está na lista de caminhos que a caixa nunca vê.
- Hoje há entrada pessoal num provedor (`/api/instances/:id/own-auth/*`, com `connections.own`, e o login pessoal do Claude).
- Não existe modelo reserva configurável; o erro de limite de uso já diz o escopo (`engine`, `model` ou `credits`).

Hipóteses, provadas por experimento antes do código de cada provedor (Q371 a Q373):

- o Claude Code aceita o token do broker em `CLAUDE_CODE_OAUTH_TOKEN`, com `ANTHROPIC_BASE_URL` no broker, sem chamar outro host com o token para algo essencial;
- o emissor do plano ChatGPT aceita, para o cliente do DmzBot, o fluxo de código de aparelho ou o retorno na URL pública do servidor;
- o SDK do Grok Build funciona com o broker como backend fixo, HTTP/1.1 forçado na ponte e a troca de chave por token passando pelo broker.

## Decisão

Vale no servidor, o único modo (ADR 0016).

### 1. Cobertura por mecanismo

1. O broker passa a cobrir três mecanismos, além da chave de API das cinco variáveis de hoje (Q361):
   - **chave de API com URL base declarada:** a chave fica no servidor e o upstream é a URL que o Owner declarou;
   - **assinatura renovada pelo servidor:** o servidor guarda e renova o token, fora da caixa;
   - **token longo sem renovação:** o servidor guarda o token colado pelo Owner.
2. Entram nesta mudança os provedores da linha da 2026-12-14-27, por esses mecanismos: Claude por `claude setup-token`; plano ChatGPT; Codex por endpoint ou pela organização; Qwen, Hermes e Kimi por chave; ACP personalizado com declaração; Claude pelo Bedrock com chave de API do Bedrock; Grok Build, se o experimento da Q373 passar.
3. Ficam recusados, com o motivo na instância, até uma mudança própria: toda assinatura que só o CLI renova (login do Claude por `claude auth login`, login próprio e código de aparelho do Codex, Qwen OAuth, Nous Portal, Kimi `/login`, Grok, Gemini e os demais da seção 1.11 dos fatos); a assinatura por requisição (Bedrock por perfil ou SSO, Vertex); o ACP personalizado sem declaração; e cada motor fora da linha.
4. O invariante da ADR 0012 §4.1 continua: nenhum processo de bot recebe credencial que não seja o token do broker, nem lê arquivo de login. A catraca das credenciais ganha os casos novos.

### 2. Credencial atual a cada requisição

1. Para assinatura e token longo, o grant do broker pede ao servidor a credencial atual a cada requisição, como o grant do GitHub (Q362). Uma renovação, uma troca de token ou uma remoção valem na requisição seguinte, sem reiniciar o processo do bot.
2. O grant que copia os cabeçalhos na emissão fica só para chave de API.

### 3. Quem renova

1. O servidor renova, fora da caixa. O CLI nunca recebe refresh token nem arquivo de login (Q363).
2. Por isso só entram as assinaturas que o servidor sabe renovar ou que não expiram. Uma assinatura que só o CLI renova fica recusada.

### 4. Conta da instância

1. A conta de um provedor é da instância, configurada por quem tem `providers.manage`, e vale para todas as pessoas que usam a instância (Q312, Q367).
2. A entrada pessoal sai do servidor nesta mudança: `/api/instances/:id/own-auth/*` e o login pessoal do Claude.
3. A credencial é de escrita: a tela e a API mostram só o estado (Q370).
4. O Owner é avisado, ao configurar uma assinatura compartilhada, de que os termos do provedor podem não permitir o uso por várias pessoas. O aviso não bloqueia (Q369).

### 5. Onde a credencial fica

1. Toda credencial de provedor fica na pasta de dados do servidor. `DATA_DIR/providers/` entra na lista de caminhos que a caixa nunca vê, nem por pasta pai montada (Q368).
2. As pastas `providers/<instanceId>` das contas Claude deixam de ser `CLAUDE_CONFIG_DIR` de processo de bot.

### 6. Modelo e modelo reserva

1. Por instância, o Owner escolhe um modelo e um modelo reserva da mesma conta e do mesmo provedor (Q311, Q366).
2. A reserva entra quando o modelo principal é recusado ou bate o limite de escopo `model`, com aviso na conversa. Um limite de escopo `engine` ou `credits` não troca de modelo.

### 7. Exceção à §5.1 da ADR 0012: modelo interno só pelo broker

1. O Owner pode declarar, numa instância por chave, que a URL base é um endereço interno da empresa. O broker passa a alcançar só esse endereço exato, host e porta, e só pelo grant dessa instância (Q365).
2. O agente continua sem alcançar o endereço, nem pelo egress-gate da caixa, nem pelo gate do navegador. A política de rede dos agentes não muda.
3. A exceção nunca vale para metadados de nuvem, link-local, nem para a porta do próprio servidor ou do broker.
4. Cada declaração e cada remoção vão para a Auditoria, no grupo `agents`, sem a chave.

### 8. Dependências de experimento

1. Claude por `setup-token`, o login do plano ChatGPT e o Grok Build dependem dos experimentos da Q371 a Q373, com conta real do usuário na VM de teste da 2026-12-12-09. O token é gerado e colado pelo usuário no servidor, nunca passa por chat, log nem argumento de processo, e o resultado é registrado sem dado da conta (Q372).
2. O Grok Build entra só se o experimento provar as três condições da Q373; senão fica recusado e vira linha própria.
3. O login do ChatGPT segue a forma que o experimento provar: código de aparelho com o cliente do DmzBot (A) ou retorno na URL pública do servidor (B); se nenhuma servir, login na máquina do Owner com envio do registro ao servidor (C) (Q371).

   **Emenda de 2026-12-26 (Q923 = A, resposta do usuário).** A E1 mostrou que o emissor não anuncia código de aparelho e que só o retorno em `127.0.0.1` foi aceito. A forma C não é construída. Quem entra de outra máquina abre o endereço de autorização no próprio navegador, aprova, e cola na tela o endereço em que o navegador parou; o servidor troca o código com o verificador PKCE que guardou. A colagem só vale para a tentativa (mesma origem, caminho e `state`), uma vez, dentro de 15 minutos, e na sessão que a começou; o endereço não entra em log, auditoria nem mensagem. Viaja só um código de uso único; o envio do registro levaria o token de renovação para fora do servidor, e o registro nasceria com o identificador de outra máquina, que o DmzBot recusa. **Risco aceito:** acostumar o administrador a colar endereços facilita phishing; a tela avisa para colar só ali.

## Alternativas

- **Grant fixo para assinatura:** o token que expira no meio do processo quebraria o turno, e uma remoção só valeria no processo seguinte. Recusada pela Q362.
- **O CLI renova dentro da caixa:** exige o arquivo de login e o refresh token visíveis ao shell do bot, o que a ADR 0012 §4.1 proíbe. Recusada pela Q363.
- **Credencial no processo do bot para os provedores que o broker não cobre:** reverte a ADR 0012 e expõe a credencial a um bot induzido por conteúdo de fora. Recusada pela Q328.
- **Cobrir os 33 drivers de uma vez:** os mecanismos das classes 4 e 5 não cabem sem o servidor renovar ou assinar cada requisição, provedor a provedor. Recusada pela Q361.
- **Login próprio do Qwen, do Hermes e do Kimi:** é renovado pelo próprio CLI, no arquivo dele. Recusada pela Q364.
- **Modelo interno só pelo provedor `openai-compat`, no processo do servidor:** deixa os motores com shell sem modelo interno. Recusada pela Q365.
- **Abrir o modelo interno ao agente pela política de rede:** contraria a §5.1 inteira e dá ao shell do bot acesso direto à rede interna. Recusada pela Q365.
- **Manter a entrada pessoal:** contraria uma conta por provedor (Q312) e deixa a credencial de uma pessoa servir a todas pelo mesmo motor. Recusada pela Q367.
- **Bloquear a assinatura compartilhada:** tira do Owner a escolha que a Q312 deu a ele. Recusada pela Q369.

## Consequências

- **Benefícios:**
  - Claude e ChatGPT por assinatura, Qwen, Hermes, Kimi, ACP declarado, a chave do Bedrock e o modelo interno voltam ao servidor sem credencial na caixa;
  - uma renovação ou remoção vale na requisição seguinte;
  - o Owner controla conta, modelo e reserva num lugar só.
- **Custos:**
  - um tipo novo de grant no broker e um escritor de configuração por CLI (Qwen, Hermes, Kimi, Codex);
  - três experimentos com conta real antes do código desses provedores;
  - a entrada pessoal e o login do Claude pelo terminal deixam de existir no servidor.
- **Riscos:**
  - **Termos de uso:** uma assinatura pessoal usada por várias pessoas pode violar os termos do provedor e levar à suspensão da conta. O Owner é avisado e decide.
  - **Token longo:** o `setup-token` do Claude dá acesso longo à assinatura. Quem lê a pasta de dados do servidor o lê; a revogação é na conta do provedor.
  - **Exceção da §5.1:** pelo grant da instância, o shell do bot alcança qualquer caminho sob a URL base do modelo interno, inclusive rotas de administração do servidor de modelo, se existirem nesse prefixo.
  - **Hosts fora da URL base:** um CLI pode mandar o token do broker a outro host do provedor. O token não vale fora do broker, mas o experimento lista esses hosts.
  - **Renovação:** um erro terminal na renovação apaga os tokens (comportamento de hoje do plano ChatGPT), e os turnos param até novo login.
- **Segurança:** a credencial real fica só no servidor; a caixa vê só `dmz_t0_`; `DATA_DIR/providers/` sai do alcance da caixa; a exceção de rede é do broker, por endereço exato, e auditada.
- **Contextos afetados:** Provedores e ferramentas (broker, instâncias, drivers, modelo reserva), Identidade e acesso (rota `own-auth` retirada, eventos novos no grupo `agents`), Interface e desktop (telas do provedor e aviso na conversa) e Servidor e conversas (troca de modelo no turno).

## Migração e verificação

- **Sem migração.** Não há instalação funcionando. Os campos novos da instância e os arquivos em `DATA_DIR/providers/` são aditivos.
- **Evidências, no relatório da 2026-12-14-27:**
  - a catraca das credenciais com os casos novos: nenhum token real no ambiente nem no disco visível da caixa, e `DATA_DIR/providers/` fora de todo caminho montado, com a mutação do plano que a faz falhar;
  - o grant de credencial atual com o servidor OAuth falso: renovação e remoção valem na requisição seguinte, sem refresh token na caixa;
  - a exceção de rede: o broker alcança só o endereço declarado; outra porta do mesmo host e o acesso direto do agente são recusados; a declaração aparece na Auditoria;
  - a troca para o modelo reserva com o CLI falso, e nenhuma troca com limite `engine`;
  - o resultado dos três experimentos, sem dado da conta;
  - a verificação do usuário na VM da 2026-12-12-09, com conta real.
- **Na entrega:** o `context.md` de Provedores e ferramentas, de Identidade e acesso e de Interface e desktop, e `docs/bot-box.md`. Aceita em 2026-12-15 (Q378 a Q380).
