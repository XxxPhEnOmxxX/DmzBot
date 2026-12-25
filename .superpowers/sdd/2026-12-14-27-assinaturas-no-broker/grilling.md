# Grilling — 2026-12-14-27, assinaturas e demais provedores pelo broker no modo servidor

Origem: [docs/changes/decisions.md#14-26-q328](../../../docs/changes/decisions.md#14-26-q328) (Q311, Q312, Q328). Fatos levantados por leitura do código na ref da 2026-12-13-05 (`147b57d269`): scratch local `.superpowers/sdd/2026-12-14-26-retirar-modo-local/fatos-14-27.md`, fora do Git.

Ordem: depois da 2026-12-14-28 (Q329, Q356). Entre as duas, as instâncias por assinatura ficam recusadas no servidor (Q357).

## Respostas

| Pergunta | Resposta |
| --- | --- |
| Q361 | Escopo: os provedores da linha do registro, por tipo de mecanismo (chave com URL base, assinatura renovada pelo servidor, token longo). Cada outro motor fica recusado no servidor, com o motivo na tela, até uma linha própria. Uma ADR nova revê a §4 da ADR 0012. |
| Q362 | Para assinatura, o broker pede a credencial atual a cada requisição, como o grant do GitHub; o grant copiado na emissão fica só para chave de API. |
| Q363 | O servidor renova, fora da caixa; o CLI nunca recebe refresh token nem arquivo de login. Entram só as assinaturas que o servidor sabe renovar ou que não expiram; as que só o CLI renova ficam recusadas. |
| Q364 | Qwen, Hermes e Kimi entram só por chave de API pelo broker, com o DmzBot escrevendo a configuração de cada CLI; o login próprio deles continua recusado. No ACP personalizado, o Owner declara a variável da chave, o cabeçalho e a URL; sem declaração, a instância é recusada. |
| Q365 | Modelo interno: o broker alcança só o endereço exato (host e porta) declarado pelo Owner; o agente não, nem pelo gate de saída. A ADR nova registra a exceção à §5.1 da ADR 0012, e cada declaração vai à Auditoria. |
| Q366 | Por instância, o Owner escolhe um modelo e um modelo reserva da mesma conta e do mesmo provedor; a reserva entra quando o principal recusa ou bate o limite do modelo, com aviso na conversa; limite da conta não troca de modelo. |
| Q367 | No modo servidor, a conta é da instância, configurada com `providers.manage`; a entrada pessoal (`/api/instances/:id/own-auth/*`, login pessoal do Claude) sai do servidor nesta mudança. |
| Q368 | A credencial fica na pasta de dados do servidor; `DATA_DIR/providers/` entra na lista de caminhos que a caixa nunca vê. |
| Q369 | Aviso na tela do Owner ao configurar uma assinatura compartilhada, sem bloquear; o risco fica na ADR nova. |
| Q370 | Claude: o Owner gera um token longo com `claude setup-token` na máquina dele e cola na tela do provedor; credencial só de escrita, a tela mostra só o estado. |
| Q371 | ChatGPT: antes do plano, experimento curto contra o emissor real para saber se ele aceita o fluxo de código de aparelho com o cliente do DmzBot (A) ou o retorno na URL pública do servidor (B); se nenhum servir, login no desktop do Owner com envio do registro ao servidor (C). |
| Q372 | Três experimentos com conta real do usuário (login do ChatGPT; Claude com o token do broker pela URL base do broker; Grok Build pelo broker), aprovados em princípio. Cada um roda na VM de teste da 2026-12-12-09, depois de o usuário confirmar a conta; o token é gerado e colado pelo usuário no servidor, nunca passa por chat, log nem argumento de processo; o resultado é registrado sem dado da conta. |
| Q373 | Grok Build entra se o experimento provar o broker como destino fixo do backend, o HTTP/1.1 forçado na ponte e a troca de chave por token pelo broker; senão, fica recusado e vira linha própria. |
| Q374 | Verificação no CI com os falsos que já existem (CLI do Claude e servidor OAuth); a catraca de credenciais afirma que o token real nunca está no ambiente nem no disco visível da caixa; a prova com conta real fica com os experimentos e a verificação do usuário na VM. |
| Q378 | Bedrock por chave entra; Bedrock por perfil ou SSO e Vertex ficam recusados no servidor, com o motivo na tela, até uma linha própria. |
| Q379 | Se o experimento do ChatGPT não aceitar nem A nem B, o plano C é o Owner rodar o CLI na máquina dele e enviar o registro ao servidor, sem canal novo no app (sem emendar a ADR 0016); se não servir, volta ao usuário. |
| Q380 | Se o experimento do Claude falhar, o Claude por assinatura fica fora da 2026-12-14-27 e recusado no servidor, e a decisão volta ao usuário; o Claude por chave de API continua como hoje. |

## Confirmação

2026-12-15: "Confirmo", ao resumo do entendimento (escopo por mecanismo e ADR nova; broker com credencial a cada requisição e renovação no servidor; conta por instância e entrada pessoal fora do servidor; modelo reserva; aviso de termos; Claude por `setup-token`; ChatGPT por experimento; Grok Build condicional; Qwen, Hermes e Kimi por chave; ACP declarado; modelo interno só pelo broker com Auditoria; falsos no CI e experimentos na VM; depois da 2026-12-14-28, com o plano fechando depois do experimento do ChatGPT).

## Rodada de 2026-12-24

Pedido do usuário: “Prossiga com as recomendações”, depois de ler a lista completa de perguntas. Relacionadas: 2026-12-14-28 (caixa, mandato, acompanhamento), 2026-12-13-11, 2026-12-13-13, 2026-12-13-14. Todas as perguntas abaixo ficaram na opção recomendada. Onde revêm uma resposta acima, vale esta rodada.

### Fatos levantados

Na `main` de 24/12 (07feadd749):

- O broker cobre cinco variáveis de chave; com a caixa ligada, a recusa de credencial no nascimento do processo já vale (`server/bot-box/brokered-spawn.ts`). `serverModeRefusalOf` (`server/credential-declaration.ts`) só é chamada em teste, e a tela mostra toda IA como utilizável.
- A caixa liga sozinha só na imagem do servidor (`server/bot-box/detect.ts`); pela fonte fica desligada, sem broker nem recusa.
- Não existe tela nem campo de chave do Bedrock.
- O bot já tem lista de reservas, e a instalação uma reserva geral (`server/automatic-recovery.ts`).
- A ferramenta `app_settings` já cadastra IAs e pede chave sem que ela passe pelo modelo (`server/app-settings/registry.ts`).
- Um login de outro motor esquecido no servidor recusa o bot; a correção é a 2026-12-24-30 (commit 5b2e9ad4a1), que ainda não está na `main`. O mesmo vale para o `git` pelo proxy da caixa (2026-12-24-28, 5aab310b95).

### Decisões

| Q | Decisão |
| --- | --- |
| Q709 | Caixa obrigatória, recusa de login por assinatura e tela de IA recusada vêm da 2026-12-14-28 para esta mudança. |
| Q710 | Onde o isolamento não funciona, o servidor liga, não roda agente com programa próprio e avisa; desligar é só por escolha do operador. |
| Q748 | Primeira entrega: Claude por token, plano ChatGPT, chave com endereço (Codex, ACP declarado, Qwen, Hermes, Kimi) e modelo interno. Grok Build e Bedrock ficam para depois (revê Q373 e Q378). |
| Q749 | Motor novo entra por declaração de chave e endereço numa tela genérica; os conhecidos vêm preenchidos (revê Q364). |
| Q750 | Sem modelo reserva por IA; vale a reserva de cada bot (revê Q366). |
| Q751 | A tela de IA recusada vem para esta mudança; a ligação é feita no fim, junto. |
| Q752 | Um login de outro motor esquecido no servidor não trava os bots. Corrigido na 2026-12-24-30, fora desta mudança e ainda fora da `main`. |
| Sem número (D6 do levantamento) | Experimentos com conta real: Claude primeiro, depois ChatGPT; o plano é escrito antes (revê Q371). Cada um pede o sim na hora. |

### Fora do escopo

Grok Build e Bedrock por chave (mudança nova, a registrar); limites de gasto ou de tokens; modelo reserva por IA; credencial por grupo (2026-12-13-12); migração.

### Confirmação

2026-12-24, o usuário, depois de ler a lista completa de perguntas Q690 a Q794: “Prossiga com as recomendações”. A resposta foi transmitida a esta sessão pelo orquestrador (sessão “chefe”). Spec e plano desta mudança ainda esperam a aprovação dele.

## Respostas de 2026-12-25

Fonte: [decisões de 24 a 25/12](../../../docs/changes/decisions/2026-12-25-decisoes-de-24-a-25-12.md) e [goal das abertas](../../../docs/changes/decisions/2026-12-25-goal-das-abertas.md).

| Pergunta | Resposta |
| --- | --- |
| Q802 | O provedor de IA declarado como interno passa pela lista de endereços liberados, com finalidade própria (`provider`): o broker exige a liberação e a rota do provedor recusa `internal` sem ela. Regra única. Revê a parte de Q365 em que bastava a declaração. |
| Q805 | E1 e E2 podem rodar; o roteiro é apresentado antes. A credencial quem fornece é o usuário, na hora, nunca no ambiente funcional. Depois: os programas são escritos por agente e quem roda é o usuário, num terminal dele; nenhum agente recebe token. |
| Q832 | Sim antecipado à retirada da entrada pessoal e do modelo local embutido (F13), que vale depois que as fatias do broker que os substituem estiverem na `main`. |
| Q833 | Se E2 ou E1 der não, o motor segue por chave de API, a fatia de assinatura fica “não entregue por limite do provedor” e a mudança fecha. Se as duas falharem, volta ao usuário. |


Q832 e Q833: *citação:* “Todas recomendações”, 2026-12-25.
