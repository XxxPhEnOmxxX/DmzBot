# Ledger 2026-12-22-01, memória só para leitura por turno

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-22-memoria-so-leitura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-22-memoria-so-leitura.md) · [grilling](grilling.md)

Branches: `dev/2026-12-22-01-f1-medida` (fatias 1 a 3, [PR #268](https://github.com/XxxPhEnOmxxX/DmzBot/pull/268)) e `dev/2026-12-22-01-f4-politica` (fatia 4)

## Estado

Fatia 1 feita. A mediana passou do limite de 2 s por 0,1 s, e a execução parou; o usuário trocou o critério (Q554): a mudança não aumenta o tempo da troca em relação à `main`. Fatias 2 e 3 prontas, sem efeito no servidor em execução: ninguém passa a camada à caixa antes da fatia 5. As duas estão na `main` pelo PR #268, com o CI verde. A fatia 4 está pronta, também sem efeito até a ligação. A fatia 5 liga tudo no servidor. Próxima: fatia 6.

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

## Fatia 4: política por turno e aviso

`server/memory-write-policy.ts`, puro, e a regra `manages` exposta por `server/room-memory.ts`. Com uma casca do módulo, os 16 testes novos falharam um a um antes da implementação.

Desvios aceitos pelo orquestrador:

- O aviso nasce no módulo novo, e não em `server/workspace.ts`, para não disputar o arquivo com a 2026-12-16-03. Os testes de tamanho e de parte fixa foram junto.
- A conversa que não é sala, nem de uma pessoa, nem fechada segue a regra da sala. A tabela da spec não a cobria.
- Sem resposta sobre a conversa ser fechada, a ferramenta, a captura e o diário também são recusados.

Pendências:

- **Fatia 5:** guardar a nota da própria conversa numa conversa fechada limpa hoje a lista de esquecidos da camada comum (`clearForgotten`, em `server/thread-notes.ts`). Corrigir depois do PR #264.
- **F5 do canal:** a conversa fechada precisa de texto próprio no prompt. `noWrites` diz que não há ferramenta de memória, o que deixa de ser verdade com as notas da conversa.

## Fatia 5: ligação

Branch `dev/2026-12-22-01-f5-ligacao`, sobre a `main`, a 2026-12-16-03 (PR #264) e a fatia 4.

- `server/memory-read-only.linux.test.ts` sobe o servidor inteiro com a caixa real. Antes da mudança, os cinco pedidos (membro, dono, membro, membro, dono) gravavam na memória da sala por comando de shell. Depois, só os dois do dono.
- A decisão nasce logo depois do registro do autor, antes da compactação do turno direto.
- O aviso vale também no turno direto que usa a memória de uma sala. A conversa privada comum não recebe nenhum byte a mais.
- A captura é barrada só em `mayCapture`, que cobre também os turnos guardados antes de um reinício.
- A pendência da lista de esquecidos está resolvida: a limpeza só ocorre quando as notas moram na própria camada.
- O teste novo entrou também em duas listas de `scripts/ci-scope.mjs`: a que espelha o workflow e a dos testes que leem um arquivo da interface.

**Reinícios do motor** (Claude 2.1.356 contra um servidor falso, mesma sequência): 4 por volta antes e 4 depois. Só o segundo pedido seguido do membro reaproveita o motor. Em 48 trocas de cada versão, alternadas na mesma máquina: mediana de 2.118 ms antes e 2.218 ms depois; média de 2.228 e 2.204; pior caso de 3.139 e 3.114. A oscilação entre rodadas é maior que a diferença. O critério da Q554 se decide na fatia 6.

Esses tempos são de antes do PR #266 (2026-12-22-20), que entrou depois por merge. Ele mantém o reinício por troca de pessoa, porque a credencial do motor é de quem pede. A sequência ficou fixada no teste com a caixa real: o motor só é reaproveitado no segundo pedido seguido da mesma pessoa.

**Fora do escopo, achado na leitura:** `sharedNotesPrompt` (`server/host/cloud-team-host.ts`) não olha `memoryEnabled`. Com a memória do bot desligada, o prompt ainda traz as notas comuns do servidor e a frase que manda guardar com as ferramentas de memória. Visto no código, não rodado. A regra para memória desligada está na Q561.

## Fatia 6: prova e documentos

Branch `dev/2026-12-22-01-f6-fechamento`, sobre a `main`. Nenhum código de produto.

**Q554, resultado: passa.** Medida com a máquina quieta (carga de 0,93 a 3,01), `d57998397f` contra a junção `cdb678cab0`, 400 trocas de pessoa por versão e uma segunda série da própria base para saber o ruído:

| Série | Mediana | p90 | Pior |
| --- | --- | --- | --- |
| base | 2.287 ms | 2.665 | 4.548 |
| base, de novo | 2.299,5 ms | 2.749 | 3.306 |
| com a mudança | 2.345 ms | 2.842 | 3.444 |

Pelo critério combinado antes, 20 rodadas: média de 59 ms a mais, com ruído de 83 (intervalo de 95 %: de -1 a 129). Um sorteio das versões no mesmo servidor deu 40 ms, com ruído de 48. Sempre um motor por troca. Medidas anteriores, com a VM carregada, tinham mostrado de 118 a 207 ms a mais; a causa delas não foi achada.

**Testes em caixa real**, cada um visto falhar com a regra quebrada de propósito, sem gravar a quebra:

| Critério | Quebra | O que o teste acusou |
| --- | --- | --- |
| 1 e 4 | pasta sempre montada com escrita | acrescentou, criou, trocou e apagou |
| 2 | ferramenta sem o teto de gravações | 7 gravações em vez de 5 |
| 6 | conversa privada só grava depois do primeiro turno | o motor adiantado foi trocado por outro |

- O critério 4 é provado com a meta de sala de uma rotina. Esses turnos rodam sem autor conhecido, então o caso é o do “turno sem autor” (2026-12-23-39). A regra pelo autor da automação está em `memory-write-policy.test.ts`.
- No critério 6, a hora de início do processo mostra que o motor do turno nasceu antes da mensagem.

**Bytes**, na mesma sala: o arquivo do prompt de sistema é idêntico para membro e gestor (mesmo resumo do conteúdo). O aviso, de 157 bytes com o espaço, vai na mensagem, na parte que muda, e só no turno em que a situação muda: o segundo pedido seguido do membro não o repete. A spec dizia 149; o certo é 156, sem o espaço.
