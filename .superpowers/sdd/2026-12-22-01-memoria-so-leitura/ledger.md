# Ledger 2026-12-22-01, memória só para leitura por turno

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-22-memoria-so-leitura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-22-memoria-so-leitura.md) · [grilling](grilling.md)

Branch: `dev/2026-12-22-01-f1-medida`

## Estado

Fatia 1 feita. A mediana passou do limite de 2 s por 0,1 s, e a execução parou; o usuário trocou o critério (Q554): a mudança não aumenta o tempo da troca em relação à `main`. Próxima: fatia 2.

## Fatia 1: medida do reinício (Claude)

Tempo do envio da mensagem até a primeira requisição ao modelo, em dez alternâncias entre quem gerencia e quem não gerencia, na mesma sala. Servidor e caixa reais, CLI 2.1.356, modelo falso em rede isolada.

| Conversa | Quente, mediana | Com troca, mediana | A mais, mediana (limite da época: 2 s) | A mais, pior caso (limite da época: 5 s) |
| --- | --- | --- | --- | --- |
| curta | 0,14 s | 2,24 s | 2,10 s, passa | 2,91 s, cabe |
| com respostas longas no preparo | 0,20 s | 2,31 s | 2,10 s, passa | 2,50 s, cabe |

- **O reinício já acontece hoje.** Na sala, o motor reinicia quando muda a pessoa que pede, até entre dois membros sem gestão. A spec dizia que o custo nasceria com esta mudança. O campo da configuração que causa isso não foi identificado; a investigação é de outra mudança (Q555).
- **Limites da medida:** VM compartilhada, bot novo e sem ferramentas próprias, aprovação em `ask`. A janela da sala deixou as respostas longas para trás, então a segunda linha não prova um histórico grande. Codex e Pi não foram medidos: não estão nesta máquina.
