# Ledger — 2026-12-27-94, Telegram

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-telegram.md`.

| Passo | Estado |
| --- | --- |
| Máscara do token (à parte) | na `main` (#895) |
| Corpo em fluxo no `safeFetch` (à parte) | na `main` (#902); 81 arquivos de teste de rede rodados |
| P1 | com a exec-84b, por decisão do Chefe |
| P2 | feito nesta branch |
| P3 | feito nesta branch: 16 testes, vermelhos antes; quatro proteções retiradas uma a uma, e os testes pegaram todas |

## Decisões e riscos

- Ruling: `server/host/messenger-host.ts` continua imprimindo a causa ao recuperar o banco de canais. São instruções nossas, sem dado de fora nem segredo, e esconder tiraria do operador o que fazer. Acertado com o Chefe. Custo se errado: uma linha de log a mais.
- Risco resolvido em 28/12, à parte: tudo que o processo do servidor imprime passa pelo redator (`server/printed-output.ts`), num ponto só, a escrita de `stdout` e `stderr`. A cópia do log recente (`server/recent-log.ts`), citada aqui antes, não está ligada em lugar nenhum.
- Risco resolvido em 28/12, à parte: `appendAudit` mascara segredo nos detalhes, e a catraca `scripts/testing/messenger-audit-ratchet.test.ts` lista tudo que os canais gravam ali. Valor novo exige linha nova na lista, com o que ele é.
- Ruling (P3): prazo vencido ou canal fechado no meio é sempre `in-doubt`, mesmo se a conexão ainda não abriu: daqui não se distingue. Custo se errado: uma mensagem repetida, como a 84 já aceita em `unknown`.
- Ruling (P3): token fora do formato do Telegram responde 401 sem chamar ninguém, porque ele vai no endereço e um caractere solto mudaria o caminho. Custo se errado: um formato novo de token seria recusado aqui, com a mesma mensagem de token inválido.
- Ruling (P3): “método fora da lista faz o teste falhar” é `fake.check()`, chamado depois de cada teste. A camada de chamada engole o erro do falso, e por isso ele também anota.
- Sobra (28/12): `server/recent-log.ts` não é usado pelo servidor, só pelos testes. O Chefe pediu para não remover agora: exclusão de arquivo é do usuário.
- Ruling (saída impressa): sem teste barato antes do redator. A linha comum custa cerca de 15 µs, e um segredo guardado pelo valor não tem forma que um teste barato reconheça. Custo se errado: um pouco de CPU num servidor que imprima muito.
- Ruling (saída impressa): segredo partido entre duas escritas não é visto, porque juntar pedaços seguraria a saída. `console` escreve cada chamada inteira. Custo se errado: um segredo partido por quem escreve direto no `stderr`.
