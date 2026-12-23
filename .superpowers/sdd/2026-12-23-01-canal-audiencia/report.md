# Relatório 2026-12-23-01, audiência e isolamento entre assuntos

[Registro](../../../docs/changes/registro/2026-12-23-01.md) · [ledger](ledger.md) · [PR #275](https://github.com/XxxPhEnOmxxX/DmzBot/pull/275), na `main` em 2026-12-23

Escrito depois da entrega, com os números do PR.

## Resultado

- **Quem lê:** quem conversa com o bot ou o edita. Para os demais, a conversa responde 404, e perder o nível fecha na hora.
- **O que o turno alcança:** o próprio assunto, o trabalho que ele abriu e a parte comum do bot.
- **De cada assunto:** mensagens, notas, arquivos, tabelas e sessões do motor.
- **Conversas privadas, de sala e do DmzBot próprio** não mudaram.

## Testes e gate

| O que rodou | Resultado |
| --- | --- |
| Testes da fatia antes do código | 21 falharam |
| Os mesmos depois, com servidor e caixa reais | passaram |
| Mutação: todos os assuntos numa chave só | o e2e falha, como deve |
| Relacionados, sem e2e | 4.725 passaram, 12 falharam |
| Relacionados, e2e | 112 passaram |
| Tipos e lint | sem erro |
| CI do PR | 29 passaram, 5 cancelados, 1 pulado |

Das 12 falhas, 2 eram os arquivos novos fora das listas do CI, corrigidas. Outras 8 passam sem a variável de sessão que a guarda de credenciais recusa. As 2 restantes falham na VM também sem a mudança.

## Medida

Percorrer a audiência de 5.000 conversas de um bot foi de 9 para 12 ms.

## Conferência

Sem interface.

## Pendências na entrega

As do [registro](../../../docs/changes/registro/2026-12-23-01.md#requisitos-para-a-f5), para a F5.
