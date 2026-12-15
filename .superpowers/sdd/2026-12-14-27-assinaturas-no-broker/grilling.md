# Grilling — 2026-12-14-27, assinaturas e demais provedores pelo broker no modo servidor

Origem: [docs/changes/decisions.md#14-26-q328](../../../docs/changes/decisions.md#14-26-q328) (Q311, Q312, Q328). Fatos levantados por leitura do código na ref da 2026-12-13-05 (`147b57d269`): scratch local `C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/fatos-14-27.md`, fora do Git.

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
