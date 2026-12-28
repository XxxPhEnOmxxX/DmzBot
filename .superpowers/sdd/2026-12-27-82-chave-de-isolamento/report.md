# Relatório: 2026-12-27-82, linha por chave, frente única e operador

Tudo fica atrás de `features.singleLine`, desligada, salvo a linha dos canais, em que o assunto que volta em outra conversa já se lembra, por padrão, e a regra do que sai de uma linha. As decisões e os limites de cada passo estão no [ledger](ledger.md).

## O que passou a existir

- A memória isolada é da linha (bot × chave), e não da conversa. Sessões da mesma linha se lembram; linhas diferentes não se leem.
- Quem fala com o bot tem uma frente só. Ela vê um quadro sem conteúdo e busca o detalhe por ferramenta.
- O bot pode ter operadores, que leem, orientam, pausam, assumem, devolvem e cancelam qualquer linha dele. Cada uso fica na auditoria.
- De uma linha só sai procedimento. A Atividade mostra o bot como autor do que ele muda.
- A sessão de contato, grupo ou item sem nada há 168 horas encerra sozinha; o prazo muda por ligação.
- Até 20 trabalhos ao mesmo tempo por bot, com contagens e acontecimentos por linha.

## O que foi provado

Motor falso, servidor de verdade.

| O quê | Onde |
| --- | --- |
| dois processos sem relação: cada um encerra, volta e se lembra; nenhum lê o outro; reinício no meio; contagens dos dois | `server/work-lines.e2e.test.ts` |
| operador lê, orienta, pausa, assume e devolve; quem administra sem concessão recebe a resposta de uma linha que não existe | o mesmo, `work-lines-access.e2e` e `work-lines-actions.e2e` |
| assumir com trabalho repassado a um colega e a uma sala; cancelar para tudo | o mesmo |
| quadro e ferramentas na conversa, na sala e na ligação | `work-lines-front.e2e` |
| dado de fora não vira skill, instrução nem memória comum | `work-lines/procedure.e2e` |
| conceder e retirar operador | `identity/bot-operators.e2e` |

## Não provado

- Provedor real: nenhuma rodada. Qualidade do estado curto e do procedimento extraído só com o motor falso.
- Suíte inteira e build: ficam para o gate completo, a pedido do usuário.
- Ambiente funcional: falta o teste do usuário, com a chave ligada.

## Limites que ficam

- O quadro e a ferramenta `lines` não mostram o que o bot repassou; só a rota da linha mostra.
- A pausa de um bot feita dentro da própria sala não entra nos acontecimentos da linha.
- O custo de escrever o estado curto entra no uso do bot, e não na contagem da linha.
- Quem concedeu a ligação de um bot operador lê, na conversa dela, o que ele leu ali.
