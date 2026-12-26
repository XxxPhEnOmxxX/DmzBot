# Spec — O modelo que o cliente tiver, sem credencial na caixa

Mudança 2026-12-14-27 (feature). Substitui a [spec de 15/12](2026-12-15-assinaturas-no-broker.md), que fica como histórico. Decisões: [grilling](../../../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md). ADRs: [0017](../../../architecture/decisions/0017-assinaturas-pelo-broker.md) e [0024](../../../architecture/decisions/0024-provedores-por-declaracao-e-caixa-obrigatoria.md) (aceita). **Spec e plano aprovados pelo usuário em 2026-12-24.** Os experimentos com conta real e a remoção continuam pedindo o sim na hora.

## Objetivo e experiência

O servidor passa a usar a assinatura ou a chave que o cliente tiver, e nenhum agente vê a credencial de verdade. A "caixa" é o isolamento em que os agentes com programa próprio rodam; o "broker" é o intermediário que guarda a credencial e a põe na requisição na saída.

O administrador (ou quem pode gerenciar provedores) faz uma destas coisas, por IA:

| O que ele tem | O que ele faz |
| --- | --- |
| Assinatura do Claude | gera um token na própria máquina (`claude setup-token`) e cola na tela |
| Plano ChatGPT | entra pela tela, na forma que o experimento provar |
| Chave com endereço (Codex, Qwen, Hermes, Kimi ou outro motor) | cola a chave e o endereço; nos conhecidos, o resto vem preenchido; num motor novo, declara também os nomes das variáveis e o cabeçalho |
| Modelo dentro da empresa | marca o endereço como interno: só o broker o alcança |

Quem usa o bot não muda nada. Se a IA do bot não pode responder, vale a reserva que o bot já tem.

### Exemplo com a pessoa presente

A Ana, administradora, pede ao bot dela: "ligue o nosso modelo em `http://modelos.interno:8000`". O agente confere que ela pode gerenciar provedores, propõe a IA com o endereço interno e mostra a mudança num cartão. A chave não vai pela conversa: o agente responde onde colá-la ("Configurações → Provedores → Modelo da empresa → Chave"). Ana cola, a tela passa a mostrar "Configurado", a declaração aparece na Auditoria e o bot responde pelo modelo interno.

### Exemplo sem ninguém olhando

Uma rotina noturna roda num bot com a assinatura do Claude. O token foi revogado. O turno é recusado e **nenhum cartão é aberto**. A execução fica registrada no acompanhamento de Automações, com o motivo; o responsável pela rotina e quem gerencia provedores recebem um aviso; a IA passa a mostrar "Credencial recusada". Se o bot tem reserva, a reserva responde.

### Critérios de sucesso

1. Claude por token, plano ChatGPT, Codex por endereço, Qwen, Hermes, Kimi, um motor declarado e um modelo interno rodam num servidor com caixa.
2. Em todo processo de bot, a única credencial é o token temporário do broker; a pasta onde as credenciais ficam não é visível para ele.
3. Trocar ou remover uma credencial vale na requisição seguinte, sem reiniciar nada.
4. Uma IA que não pode rodar aparece assim na lista, com o motivo, antes de alguém tentar.
5. Máquina sem caixa funcionando: o servidor liga, avisa e não roda agente com programa próprio.

## Escopo

**Entra:** a tabela acima; caixa obrigatória por padrão e aviso (antes na 14-28); recusa visível de login que o servidor não protege; configuração pela tela e pela conversa; a retirada da entrada pessoal de provedor e do modelo local embutido nos motores.

**Fica para depois** (recusado, com o motivo na tela): Grok Build; Bedrock por chave; Bedrock por perfil ou SSO e Vertex; toda assinatura que só o próprio programa renova; motor sem declaração.

**Fora:** limite de gasto ou de tokens; modelo reserva por IA; credencial por grupo (2026-12-13-12); migração.

**Dependências:** a 2026-12-14-28 liga junto (caixa e recusa não podem chegar sem as assinaturas cobertas). O registro de recusas na tela de Automações é dela. A 2026-12-13-13 supõe o shell isolado que esta mudança torna obrigatório. A 2026-12-13-11 e a 2026-12-13-14 não têm dependência de código.

## Design

**Broker.**
- Para assinatura e token, pede a credencial atual ao servidor a cada requisição; sem credencial, responde 401 `credential_unavailable`.
- Para chave, usa o endereço e o cabeçalho declarados na IA.
- Endereço interno: abre só aquele host e porta, só para aquela IA; não segue redirecionamento; metadados de nuvem, link-local e as portas do próprio servidor e do broker nunca abrem.

**Credencial.** Fica em `DATA_DIR/providers/` ou em `config.json`, só de escrita: a tela e o agente veem apenas `missing`, `configured`, `refused` ou `expired`. `DATA_DIR/providers/` passa a ser um caminho que a caixa nunca monta, nem por pasta pai.

**Declaração.** `keyEnv`, `header`, `baseUrlEnv`, `baseUrl`, `internal`. Predefinições: Codex (`DMZBOT_CODEX_API_KEY`, `DMZBOT_COMPANY_API_KEY`), Qwen, Hermes, Kimi (`KIMI_MODEL_API_KEY` e `KIMI_MODEL_BASE_URL`). Qwen e Hermes leem de arquivo: o DmzBot escreve o arquivo na pasta do motor, sem a chave.

**Claude por token.** O processo recebe `CLAUDE_CODE_OAUTH_TOKEN` com o token temporário e `ANTHROPIC_BASE_URL` no broker.

**Plano ChatGPT.** O servidor renova, como hoje; o programa recebe só o token temporário. Erro definitivo apaga os tokens e a IA mostra "Entre de novo".

**Caixa** (ADR 0024, §4). Falta de caixa recusa o agente com programa próprio; o motivo aparece na lista de IAs e no painel.

## Interfaces e UX

- `PUT` e `DELETE /api/instances/:id/credential`: grava e apaga; a leitura da IA ganha `credential { state, expiresAt? }` e `declaration`. Exigem `providers.manage`.
- **Tela** (Configurações → Provedores): por IA, o que ela usa, o campo de escrita, o estado, "Trocar", "Remover", o motivo quando recusada, o aviso de que os termos do provedor podem não permitir uma conta usada por várias pessoas (não bloqueia).
- **Ferramenta do agente:** a ferramenta de ajustes que já existe (`app_settings`, entrada `engines`) ganha os tipos novos, com `providers.manage` de quem pediu. Nenhuma ferramenta nova. **Segredo nunca passa pela conversa:** o agente diz em uma linha onde a pessoa o cola (Configurações → Provedores → nome da IA → campo da credencial) e depois confere só o estado. Turno sem pessoa não configura provedor.
- Textos em `en` e `pt-br`; telas pelo DESIGN.md, em Midnight e Daylight, larga e estreita.

## Segurança e operação

- Refresh token e credencial real não saem do processo do servidor; log sem cabeçalho de credencial.
- Declaração e remoção de endereço interno vão à Auditoria, sem chave.
- Falha passageira de renovação recusa o turno sem derrubar o processo; endereço interno fora do ar é erro, sem tentar outro destino.
- Riscos aceitos (ADR 0017): termos da assinatura compartilhada; o token longo do Claude dá acesso amplo a quem ler a pasta de dados; o shell do bot alcança qualquer caminho sob o endereço interno declarado.

## Verificação e mudança

- TDD com motores e emissor falsos; a catraca de credenciais prova os critérios 2 e 3.
- Caixa real (`*.linux.test.ts`) na VM de desenvolvimento.
- **Experimentos com conta real, cada um pede o sim do usuário na hora:** E2, o Claude aceita o token temporário e não precisa de outro host para o turno; E1, o emissor do ChatGPT aceita o login do servidor (código de aparelho, ou retorno na URL pública; se nenhum, login na máquina do administrador com envio do registro). Resultado registrado sem dado da conta.
- **Emenda de 2026-12-26 (Q923 = A):** o envio do registro não é construído. De outra máquina, o administrador aprova no próprio navegador e cola na tela o endereço de retorno (ADR 0017, §8 item 3).
- **Remoção** (entrada pessoal e modelo local embutido): pede o sim do usuário na hora de executar.
- Charters de Provedores e ferramentas, Identidade e acesso e Interface e desktop, e `docs/bot-box.md`, na entrega. Sem migração.
