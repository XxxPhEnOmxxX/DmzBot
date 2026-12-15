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
