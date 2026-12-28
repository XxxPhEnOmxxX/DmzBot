# 2026-12-28 — Canais: as respostas do usuário às specs do WhatsApp, dos grupos e do bot que escreve primeiro

## Origem

O Chefe apresentou ao usuário a lista de perguntas abertas, cada uma com a recomendação da spec. Resposta do usuário, relatada pelo Chefe:

> “Todas recomendações”

Vale a recomendação escrita em cada spec. As perguntas inteiras, com o motivo, estão nas tabelas “Do usuário”.

## WhatsApp via QR Code (2026-12-27-95)

| Nº | Decisão |
| --- | --- |
| U1 | O Baileys entra como dependência nova, em versão exata. |
| U2 | O usuário aceita que o modo por QR Code contraria os termos do WhatsApp e pode custar o número. O risco fica escrito na tela, e quem conecta confirma. |
| U3 | A prova final usa um número descartável do usuário, com ele presente, em hora combinada. |
| U5 | Quatro exclusões aprovadas: a sessão, ao restaurar um backup; o aparelho na lista do celular, ao remover o canal; a cópia do que foi enviado, depois de 7 dias; os segredos de mensagens antigas, depois de 30 dias. |

## Grupos (2026-12-27-96)

| Nº | Decisão |
| --- | --- |
| U1 | O que o bot lê de gente de fora num grupo é guardado por 30 dias, nos três modos, e depois apagado. |
| U2 | Existe o botão “apagar grupo”, com confirmação, para quem autoriza o grupo. |
| U3 | A prova final usa dois grupos de teste do usuário, em hora combinada. |
| U4 | O dono lê na web a linha de grupo do bot pessoal dele. Nota na [ADR 0034](../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md#emenda-de-2026-12-28-o-dono-lê-o-que-o-bot-pessoal-conversa-com-gente-de-fora). |

## O bot que escreve primeiro (2026-12-27-97)

| Nº | Decisão |
| --- | --- |
| U1 | Quem mandou escrever lê a resposta àquele assunto, e só a ele. O dono lê na web o que o bot pessoal dele conversa com terceiros. Mesma nota na ADR 0034. |
| U2 | Automação escreve primeiro a gente de fora, com autorização dada antes na web. Nota na [ADR 0021](../../architecture/decisions/0021-mandato-das-automacoes.md#emenda-de-2026-12-28-automação-que-escreve-primeiro-a-gente-de-fora). |
| U3 | “Parar” vale em todos os canais da empresa no mesmo serviço. O canal pessoal continua à parte. |
| U4 | “Apagar contato” deixa uma marca embaralhada do pedido de parar, sem nome, telefone nem conversa. Fica também a do bloqueio feito pelo administrador. |
| U5 | O recado de desconhecido que o dono não respondeu é apagado em 30 dias. |
| U6 | A primeira mensagem a cada pessoa de fora leva sempre a linha que diz como parar. |

## O que continua com o usuário

- A hora das provas com serviço real, e os segredos delas, que só ele digita.
- A conferência da cifra do disco, antes de um canal real aceitar contato de fora ou membro de grupo.
