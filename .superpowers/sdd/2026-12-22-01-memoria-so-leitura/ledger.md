# Ledger 2026-12-22-01, memória só para leitura por turno

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-22-memoria-so-leitura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-22-memoria-so-leitura.md) · [grilling](grilling.md)

Branch: `dev/2026-12-22-01-f1-medida`

## Estado

Fatia 1 feita. A mediana passou do limite de 2 s por 0,1 s, e a execução parou; o usuário trocou o critério (Q554): a mudança não aumenta o tempo da troca em relação à `main`. Fatias 2 e 3 prontas, sem efeito no servidor em execução: ninguém passa a camada à caixa antes da fatia 5. Próxima: fatia 4, à espera do orquestrador.

## Fatia 1: medida do reinício (Claude)

Tempo do envio da mensagem até a primeira requisição ao modelo, em dez alternâncias entre quem gerencia e quem não gerencia, na mesma sala. Servidor e caixa reais, CLI 2.1.356, modelo falso em rede isolada.

| Conversa | Quente, mediana | Com troca, mediana | A mais, mediana (limite da época: 2 s) | A mais, pior caso (limite da época: 5 s) |
| --- | --- | --- | --- | --- |
| curta | 0,14 s | 2,24 s | 2,10 s, passa | 2,91 s, cabe |
| com respostas longas no preparo | 0,20 s | 2,31 s | 2,10 s, passa | 2,50 s, cabe |

- **O reinício já acontece hoje.** Na sala, o motor reinicia quando muda a pessoa que pede, até entre dois membros sem gestão. A spec dizia que o custo nasceria com esta mudança. O campo da configuração que causa isso não foi identificado; a investigação é de outra mudança (Q555).
- **Limites da medida:** VM compartilhada, bot novo e sem ferramentas próprias, aprovação em `ask`. A janela da sala deixou as respostas longas para trás, então a segunda linha não prova um histórico grande. Codex e Pi não foram medidos: não estão nesta máquina.

## Fatias de código

| Fatia | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 2, a camada na regra da caixa | `3ef554cf0c` | `plan.test.ts`: `none` em vez de `rw`; `box.test.ts`: a mesma chave `[true,null]` e a pasta não criada; `team-box-scope.test.ts`: sem `memory`; `team-box-scope.linux.test.ts`, com `bubblewrap` real: o shell gravava na camada |
| 3, a chave no Codex e no Pi | `8ff090e0e3` | `codex-turns-5.test.ts` e `pi-warm.test.ts`: o mesmo processo nos cinco turnos; `kept-process-audience.test.ts`: `codex-warm.ts` e `pi-warm.ts` sem a comparação |

## Desvios do plano, aceitos pelo orquestrador

- A caixa cria a pasta da camada antes de iniciar o processo. A montagem é opcional, e um motor iniciado antes da primeira mensagem partiria sem ela.
- Com só leitura, a pasta sai também da lista `writable` da caixa.
- A spec dizia que Codex e Pi passariam a perceber a permissão de editar arquivos da equipe. O código a compara, mas sem efeito: esses arquivos estão desligados no servidor.
- O teste que cobre os quatro motores lê o código em vez de rodar um turno em cada um. Ele acha sozinho os motores que pedem tempo de ociosidade, e um novo entra na regra sem ser listado.

## Verificação das fatias 2 e 3

Typecheck e lint sem erros. Testes relacionados em até dois saltos: 4.230 passaram e 6 falharam, em três arquivos, por causa da VM. O CI precisa confirmá-los:
  - `server/bot-box/retained-upload.linux.test.ts` (1): a caixa não pode escutar na porta 1 (`EACCES`). Falha igual com o código da `main`;
  - `server/bot-box/command-line-paths.linux.test.ts` (4): param no limite de 60 s. Um deles, repetido com o código da `main`, para igual; os outros três não foram comparados;
  - `server/drivers/chat-direct-mcp.test.ts` (1): o teste supõe que `/usr/bin/node` não é o Node em uso, e nesta VM é.
  - Metade desses testes rodou antes do último merge da `main`, que só trouxe o canal de entrada e documentos.
