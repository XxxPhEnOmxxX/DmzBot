# Ledger — 2026-12-27-94, Telegram

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-telegram.md`.

| Passo | Estado |
| --- | --- |
| Máscara do token (à parte) | na `main` (#895) |
| Corpo em fluxo no `safeFetch` (à parte) | na `main` (#902); 81 arquivos de teste de rede rodados |
| P1 | com a exec-84b, por decisão do Chefe |
| P2 | feito nesta branch |
| P3 | em andamento |

## Decisões e riscos

- Ruling: `server/host/messenger-host.ts` continua imprimindo a causa ao recuperar o banco de canais. São instruções nossas, sem dado de fora nem segredo, e esconder tiraria do operador o que fazer. Acertado com o Chefe. Custo se errado: uma linha de log a mais.
- Risco: a saída impressa do servidor não passa pelo redator; só a cópia guardada do log recente é mascarada. Recomendação: a camada do Telegram nunca deixa sair o erro original da rede (P3), e mascarar a saída impressa fica para uma mudança própria.
- Risco: a auditoria de identidade (`appendAudit`) guarda os detalhes como chegam. Recomendação: nenhum texto do Telegram entra em detalhe de auditoria; só id do canal e tipo.
