# Plano — memória só para leitura por turno (2026-12-22-01)

[Spec](../specs/2026-12-22-memoria-so-leitura.md) · [grilling](../../../../.superpowers/sdd/2026-12-22-01-memoria-so-leitura/grilling.md) (Q548 a Q552 e Q554)

**Objetivo:** a pasta da memória fica só para leitura na caixa quando quem pede não pode gravar nela sem teto. **Arquitetura:** uma política por turno decide; a regra de audiência da caixa leva a decisão à montagem e à chave de reuso dos motores. **Stack:** a oficial, sem dependência nova.

**Restrições:**

- `server/index.ts` não ganha linha (12.842 em `b81bdd9efd`) e só é tocado na fatia 5: outras mudanças mexem na montagem do turno;
- até a fatia 5, nada muda no servidor em execução;
- nenhum provider, chave ou ambiente funcional: motor falso, ou CLI real contra um servidor falso local, com `HOME` e dados temporários;
- os números de linha foram conferidos em `9f08c41388`.

A spec e este plano foram aprovados pelo usuário em 2026-12-22. As respostas da Q552 e da Q554, do mesmo dia, já estão aqui. As fatias são commits, nesta ordem.

| Fatia | Entrega | Depende de | `server/index.ts` |
| --- | --- | --- | --- |
| 1 (feita) | medida do reinício | nada | não |
| 2 | camada na regra de audiência da caixa | 1 | não |
| 3 | chave de reuso no Codex e no Pi | 2 | não |
| 4 | política por turno e aviso no prompt | 1 | não |
| 5 | ligação | 2, 3 e 4 | **sim** |
| 6 | prova ponta a ponta e documentos | 5 | não |

Em toda fatia com código: teste vermelho primeiro, implementação mínima, testes focados verdes, `pnpm lint` e `pnpm typecheck`.

## Fatia 1 — Medida do reinício, obrigatória

Vem antes do código de produto, porque o resultado pode mudar a Q549.

- **Método:** a CLI real do motor contra um servidor falso local, dentro da caixa real, com o método de captura da varredura de tokens de 21/12. A alternância é entre quem gerencia e quem não gerencia, na mesma sala.
- **Medir:** o tempo do pedido até a primeira requisição ao modelo, quente e com reinício, em dez alternâncias por motor; os bytes da requisição nos dois casos; se o começo dela é idêntico.
- **Motores:** Claude, instalado na VM. Codex, Pi e ACP só entram com a CLI presente. Em 2026-12-22 a VM não tem `codex`, `pi` nem `opencode`, e nada é instalado para isto. O relatório diz quais motores ficaram sem medida.
- **Resultado, em 2026-12-22:** mediana de 2,10 s a mais e pior caso de 2,91 s, com a `main` sem mudança. O reinício por troca de pessoa já existe. O limite de 2 s e 5 s deu lugar ao critério da Q554, conferido na fatia 6.
- **Registro:** tabela no [ledger](../../../../.superpowers/sdd/2026-12-22-01-memoria-so-leitura/ledger.md). O script fica fora do repositório.

## Fatia 2 — A camada na regra de audiência da caixa

- **Alterados:** `server/bot-box/plan.ts` (`BoxAudience.memory?: { source: string; write: boolean }`, com a linha de só leitura depois das de escrita); `server/bot-box/box.ts` (`audienceKey` e `sharedThreadsKey` incluem pasta e direção); `server/host/team-box-scope.ts` (dependência opcional `memory?(botId, threadId)`, como a `teamFiles`).
- **Testes vermelhos:**
  - `server/bot-box/plan.test.ts`: com `write: false`, a camada é `ro` mesmo quando outra linha pede escrita; com `true`, `rw`; sem o campo, tudo como hoje;
  - `server/bot-box/box.test.ts`: a chave muda com a direção e não muda sem ela;
  - `server/host/team-box-scope.test.ts`: a audiência leva a camada da própria conversa e nunca a de outra;
  - `server/host/team-box-scope.linux.test.ts`, com a caixa real: escrever, criar, trocar e apagar falham, e ler funciona. Esse arquivo já está na lista do job `bot-box`.
- **O empréstimo (`lend`) ainda existe** e sai na fatia 5.

## Fatia 3 — A chave de reuso no Codex e no Pi

- **Alterados:** `server/drivers/codex.ts` (`boxAudienceKey(cwd)` na lista `box` do contrato) e `server/drivers/pi-launch.ts` (o mesmo, no `contract`).
- **Testes vermelhos:** nos testes de reuso dos dois motores, a chave diferente troca o processo e a igual o mantém. Um teste percorre os quatro motores e falha se algum deixar a chave de fora.
- **Conferir:** com a caixa desligada a chave é nula, e o reuso não muda.

## Fatia 4 — Política por turno e aviso no prompt

- **Novo:** `server/memory-write-policy.ts`, puro, com as dependências injetadas: a audiência da conversa, `manages` e `closed`.
  - `begin(turn)` guarda a decisão do turno; `folder(botId, threadId)` a devolve, com o padrão da spec antes do primeiro turno;
  - `toolRefusal(threadId, call)` recebe a ferramenta, a ação, o alcance e se a conversa tem lugar próprio para notas. Na conversa fechada, deixa passar só a nota da própria conversa e recusa o resto; nas outras, devolve nada;
  - `serverWrites(threadId)` diz se a captura e o diário gravam;
  - as decisões guardadas têm um teto de quantidade, como as de `server/room-memory.ts`.
  - `memoryFolderNotice` devolve a frase do aviso, ou nada. Ela nasce aqui, e não em `server/workspace.ts`, para não disputar o arquivo com a 2026-12-16-03.
- **Alterado:** `server/room-memory.ts` expõe a regra `manages`, sem cópia.
- **Testes vermelhos:** `server/memory-write-policy.test.ts`, com cada linha da tabela da spec, automação com e sem autor, turno sem autor, erro na dependência, padrão antes do primeiro turno, o teto de 200 bytes da frase e a parte fixa do prompt idêntica.

## Fatia 5 — Ligação

A única fatia que toca `server/index.ts`. Antes dela, trazer a `main` atual e reler os pontos: o catálogo mexe na mesma montagem do turno.

- **`server/index.ts`** (sem crescer):
  - criar a política ao lado de `createRoomMemory`;
  - chamar `begin(turn)` nos dois inícios de turno, logo depois de o autor ser registrado (`turnActors.directTurn` e `turnActors.roomTurn`). No turno direto, a compactação roda antes da montagem da pasta de trabalho, e ali a decisão ainda seria a do turno anterior;
  - tirar `botBox.lend(...)`;
  - acrescentar `memoryFolderNotice` à seção `memory` dos dois prompts. O trabalho que um bot abre a partir de uma sala é conversa direta e usa a memória da sala;
  - conferir `toolRefusal` nas rotas `memory` e `memory/log`, com o texto das notas só quando a gravação iria para elas (`threadSaveTarget`);
  - conferir `serverWrites` em `mayCapture`, consultada na hora de gravar, e no diário.
- **`server/thread-notes.ts`:** guardar uma nota só limpa a lista de esquecidos (`clearForgotten`) quando as notas moram na própria camada.
- **`server/host/cloud-team-host.ts`:** passa a camada e a direção à regra da caixa; `layerDirs` sai.
- **`server/bot-box/box.ts`:** `lend` e `lentTo` saem, e o teste deles passa a provar a regra nova.
- **CI:** `server/memory-read-only.linux.test.ts` entra na lista de testes com caixa real (`BOX_SUITES` e `scripts/ci-scope.mjs`).
- **`closed`** responde sempre não, até a F5 do canal.
- **Testes vermelhos:** os critérios 4, 6, 7 e 8 da spec, com o servidor isolado e o motor falso onde a caixa não é necessária.
- **Também rodar:** `room-memory`, `memory-room-*`, `memory-outside`, `thread-memory`, `independent-threads-*`, `claude-prestart`, `engine-prestart` e `file-size-ratchet`.

## Fatia 6 — Prova ponta a ponta e documentos

- **Teste com o servidor inteiro e a caixa real:** motor falso que roda um shell, com os critérios 1, 2, 3 e 5. O arquivo de chamadas do motor falso precisa ficar num lugar que a caixa lê. Se for um arquivo `*.linux.test.ts` novo, ele entra em `.github/workflows/ci.yml`, `scripts/ci-scope.mjs` e `scripts/ci-workflow.test.ts`.
- **`server/memory-outside.e2e.test.ts`:** o teste do limite conhecido fica e muda de nome e de comentário: agora descreve o servidor sem a caixa (Q548).
- **Latência (Q554):** repetir a medida da fatia 1 na `main` e na branch, na mesma máquina, intercalando as duas. A troca de pessoa não pode ficar mais lenta. Se ficar, parar e levar ao usuário.
- **Documentos:** charter de Servidor e conversas, `docs/bot-box.md` e `docs/verification/memory-layer.md`, como diz a spec.
- **Fechamento:** ledger, relatório e registro como `entregue`.

## Contato com outras mudanças

| Mudança | Contato | Ordem |
| --- | --- | --- |
| 2026-12-22-15, F5a e F5 | a F5 liga `closed` à audiência do canal e cumpre os dois requisitos das notas (Q552) | esta entra antes da F5 |
| 2026-12-16-03 | mexe na montagem do turno em `server/index.ts` | não corre ao mesmo tempo que a fatia 5 |
| 2026-12-14-28 | recusa a partida sem caixa e fecha o limite da Q548 | não segura |

## Efeitos e segurança

- **Dados e migração:** nenhum formato muda, e nada é migrado.
- **Dependências, serviços e plugins:** nenhum novo.
- **Provider real e ambiente funcional:** nenhum.
- **Subagentes:** nenhum.
- **Git:** os documentos entram pelo PR #260; o código, numa branch e num PR próprios, com o label `full-ci`. Reverter o PR do código volta ao comportamento de hoje.

## Verificação e entrega

Cada fatia roda os testes que lista, os que importam os módulos alterados em até dois saltos e os que citam por nome a ferramenta ou o texto alterado. O gate completo é o CI do PR, com o job `bot-box`. A mudança é `verificada` quando o usuário testa no ambiente funcional: numa sala, um membro pede ao bot que lembre de algo e depois que edite o arquivo da memória direto.
