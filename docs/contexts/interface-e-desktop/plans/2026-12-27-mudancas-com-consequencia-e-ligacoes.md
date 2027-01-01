# Plano — Mudanças com consequência e ligações no mapa (2026-12-27-88)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** [Spec](../specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md), aprovada por ele em 2026-12-28, com U1 a U6 decididas pelo usuário no mesmo dia; as decisões de 2026-12-31 sobre o que o plano deixou em aberto estão no [relatório](../../../../.superpowers/sdd/2026-12-27-88-mudancas-e-ligacoes/report.md) · [registro](../../../changes/registro/2026-12-27-88.md) · [ledger](../../../../.superpowers/sdd/2026-12-27-88-mudancas-e-ligacoes/ledger.md).

**Objetivo:** mudar a estrutura no mapa vendo o efeito antes, ativar uma equipe só quando estiver pronta, ligar bots por uma linha e desfazer qualquer mudança, uma a uma.

**Arquitetura:** tudo entra pelo executor da 85 (`server/studio/apply.ts`). Ele passa a conferir dentro do gravar e a saber o que cada mudança tocou. A marca “em montagem” vive no grupo; as ligações viram uma família do executor, sobre as regras que já existem em `server/agent-links/`. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso em tudo: nenhum passo usa modelo ou serviço real.
- **Nada espera o usuário:** U1 a U6 estão decididas. O que um passo ainda não entregou fica fechado: a operação recusa, e a tela não oferece.
- `server/index.ts` não cresce: cada passo que o toca liga um módulo novo e tira o equivalente.
- Falha ao ler permissão, ajuste ou estado é não.
- Recusas e textos com chave em `en.json` e `pt-br.json`. Código e comentários em inglês.
- Disputados, um dono por vez: **[idx]** `server/index.ts`; **[srv]** `server/studio/*`; **[host]** `server/host/studio-host.ts`; **[agl]** `server/agent-links/*` e `server/host/agent-link-*.ts`; **[loc]** catálogos; **[ds]** `DESIGN.md`.
- Número da versão do `identity.db` e da ADR: o próximo livre no dia.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc`, `vaga pnpm lint` e, com textos, `pnpm i18n:check`.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| permissão perdida entre a prévia e o gravar | recusa, nada gravado, nada no histórico | T2 |
| desfazer antigo passa por cima do que outro mudou | compara o que tocou com o valor de agora | T3 |
| mudança de estrutura por fora do histórico | rotas antigas sobre as operações, e teste que varre as escritas | T4 |
| um caminho inicia trabalho em equipe em montagem | teste por caminho | T5 |
| restaurar o servidor pausa quem trabalhava | estado volta igual | T5 |
| a recusa conta a quem não gerencia que a equipe é nova | texto da pausa de hoje | T5 |
| administrador lê conversa de bot pessoal | quem fez não é quem lê | T12 |
| recado apagado deixa rastro | conversa, caixa de entrada e lembrete saem juntos | T13 |

## Passos

| Passo | Em uma linha | Depende | Decisão do usuário | Marcas |
| --- | --- | --- | --- | --- |
| **Entrega A, executor e histórico** | | | | |
| T1 | Dados e ADR | — | U1 a U5 | — |
| T2 | Conferir dentro do gravar | — | — | srv |
| T3 | O que cada mudança tocou, e desfazer uma a uma | T1, T2; piso do gerente na `main` | — | srv host loc |
| T4 | Toda mudança de estrutura pelas operações | T3 | — | srv host |
| **Entrega B, equipe em montagem** | | | | |
| T5 | Marca, efeito e ativação | T1, T4 | — | idx srv loc |
| T6 | O que falta | T5 | — | srv loc |
| T7 | Equipe em montagem na tela | T6 | — | loc ds |
| **Entrega C, prévia e gestos** | | | | |
| T8 | Prévia nos três significados | T2 | — | srv loc |
| T9 | Arrastar setor e soltar ferramenta sobre setor | T8 | — | loc |
| **Entrega D, ligações** | | | | |
| T10 | Ligações como operações, no que já se pode hoje | T3 | — | agl srv host loc |
| T11 | Puxar a linha | T8, T10 | — | srv loc ds |
| T12 | Ligação da administração | T11, T14 | U1 a U4 | agl idx srv loc |
| T13 | Recado entre bots pessoais | T10 | — | agl idx loc |
| T14 | O que passa entre bots pessoais | T13 | U5a, U5b | agl loc |
| **Entrega E, histórico** | | | | |
| T15 | Ler o histórico | T4, T10 | U6 | srv host loc |
| T16 | Visão Histórico | T15; seletor de visões da 87 | U6 | loc ds |
| **Entrega F, com a 89** | | | | |
| T17 | Soltar ferramenta sobre um bot e conexão que falta | T6, T9; 89 T7, T8 e T15 | as da 89 | srv loc |
| T18 | Fechamento | todos | — | ds |

**Em paralelo:** T1 e T2 no primeiro dia. Depois da T4, B e C andam juntas, com `server/studio/*` e os catálogos de um dono por vez. T10 pode começar logo após a T3. T13 quase só tem arquivos próprios. T12, T13 e T14 tocam `server/agent-links/turn.ts`, um por vez, e a T12 vem depois da T14, porque o administrador liga bots pessoais no limite que ela define.

**Entregas.** Cada uma vai à `main` sozinha e completa: B não vai sem a T7, para nenhuma equipe nascer parada sem botão de ativar. T13 e T14 vão juntas, para “avisar” e “perguntar” entre pessoas mudarem de uma vez.

## Entrega A — executor e histórico

### T1 — Dados e ADR

- **Arquivos:** `server/identity/db.ts`, `server/identity/{org,agent-links}.ts`, `server/studio/changes.ts`, `shared/{org,agent-link}.ts` e testes; ADR nova em `docs/architecture/decisions/`.
- **Produz:** no grupo, `assembling`; na ligação, `origin: "agreed" | "administration"`, `madeBy` e `readerId` (de quem é a conversa que atende); em `org_changes`, `touched: { key, after }[]`. Só colunas novas. Grupo e ligação que já existem leem `false` e `agreed`.
- **Teste vermelho:** banco da versão anterior abre e lê os padrões; ligação sem `readerId` continua lida por `grantedBy`; valor de origem desconhecido recusa a linha.
- **ADR:** os itens da ADR 0023 que mudam, como a spec lista. Entra aceita: o usuário decidiu U1 a U5 em 2026-12-28.
- **Feito em 2026-12-28:** `identity.db` 15 e [ADR 0038](../../../architecture/decisions/0038-ligacao-da-administracao-e-entre-bots-pessoais.md). “De quem é a conversa” é uma função só, `linkReader` (`shared/agent-link.ts`), que a abertura da conversa e a leitura na web já usam. Na ligação da administração sem leitor gravado, ninguém lê: não cai em `grantedBy`.

### T2 — Conferir dentro do gravar [srv]

- **Arquivos:** `server/studio/{apply,group-operations,arrange-operations,resource-operations,choice-operations}.ts`, `server/messengers/operations.ts` e testes.
- **Produz:** `run` recebe `expect: { mark?: string }` e refaz permissão, estado e `mark` no ponto em que grava: dentro da transação nas famílias do `identity.db`; nas de arquivo, sem `await` entre conferir e escrever.
- **Teste vermelho:** permissão retirada, bot movido e grupo renomeado entre a prévia e o gravar dão recusa, com `org_changes` e arquivo iguais aos de antes; o mesmo no desfazer; duas aplicações da mesma `mark` ao mesmo tempo gravam uma vez; a recusa por mudança traz a prévia nova.
- **Feito em 2026-12-28.** `run` recebe `expect` e `record`: o primeiro é chamado com o resultado real, no ponto em que grava, e recusa se não é o que foi mostrado. A janela da skill da biblioteca já estava fechada na rota (`seen`, em `server/routes/bot-skills.ts`); este passo só acrescentou o teste dela.

### T3 — O que cada mudança tocou, e desfazer uma a uma [srv] [host] [loc]

- **Arquivos:** `server/studio/touched.ts` (novo) e teste; `server/studio/{apply,changes}.ts`, as famílias, `server/org-setup-requests.ts`, `server/routes/studio.ts`, `shared/studio.ts`.
- **Produz:** `touchedBy(operation): string[]` e `valueOf(key)`, uma chave por fato (`bot:<id>.group`, `unit:<id>.coordinator`, `unit:<id>.person:<id>`, `resource:<key>`, `link:<id>`); `POST /api/studio/changes/:id/preview`; `undo` com `mark`. Sai a comparação de `orgVersion`, também no cartão do bot.
- **Teste vermelho:** com três mudanças no meio que não tocam o mesmo fato, a antiga volta; com uma que toca, recusa e nomeia o fato; o nome que a pessoa não lê vira “algo que você não vê”; mudança feita por rota, fora do histórico, também é percebida; voltar a setor arquivado recusa; devolver acesso pede o sim, também ao autor; o autor que perdeu a permissão não desfaz; quem não pode conceder não devolve acesso; o “Desfazer” de segundos segue direto; operação sem `touchedBy` não compila.
- **Piso do gerente (2026-12-28-04), já na `main`:** o desfazer de limite de bot passa por ele. As famílias passam `back` em todo desfazer, e ele dispensa `connectors.manage`. Aqui passa a valer só para quem fez a mudança e dentro de `OWN_UNDO_MS`: desfazer antigo ou de outra pessoa não dispensa a permissão nem o piso.

### T4 — Toda mudança de estrutura pelas operações [srv] [host]

- **Arquivos:** `server/routes/org.ts`, `server/host/{org-setup-host,org-host}.ts`, `server/team-backup-structure.ts`, `server/studio/{operations,group-operations}.ts` e testes; `scripts/testing/structure-write-ratchet.test.ts` (novo).
- **Como:** as rotas mantêm corpo, resposta e códigos de hoje, e chamam a operação. O alcance entre grupos (`PUT /api/org/reach`) ganha `set_reach`. Importação e backup de equipe gravam uma linha só, sem desfazer.
- **Teste vermelho:** cada rota deixa uma linha com autor e por onde veio; falha no meio da importação não deixa grupo nem linha; os testes de rota de hoje passam sem mudança; a catraca recusa `createUnit`, `changeUnit`, `archiveUnit`, `moveBot`, `setPerson`, `removePerson`, `setCoordinator` e `setReach` chamados fora do executor, com uma violação posta de propósito.
- **Sem sim novo nas rotas antigas:** quem confirma hoje na tela continua confirmando lá, até a tela usar a prévia.

## Entrega B — equipe em montagem

### T5 — Marca, efeito e ativação [idx] [srv] [loc]

- **Arquivos:** `server/host/bot-holds.ts`, `server/identity/org.ts`, `server/studio/{operations,group-operations,impact,structure}.ts`, `server/org-setup-requests.ts`, `server/action-class.ts`, `server/index.ts` (só quem pergunta) e testes; `server/identity/assembling-team.e2e.test.ts` (novo).
- **Produz:** `createUnit` grava `assembling`; `held` considera a marca, pela árvore; `activate_unit`, com prévia e sim (`activate_group` é nome da operação de grupo de mensageiro, da 96), por quem gerencia o grupo; `text(botId, language, { manages })`, com o texto da pausa quando `manages` falta; `handoff` sempre com o da pausa.
- **Teste vermelho, início de trabalho:** mensagem na web, mensageiro, API do bot, rotina, webhook, evento de canal, repasse, sala, demanda que vence e turno que parte sozinho não começam num grupo em montagem. A lista sai de quem chama `held` hoje, e fica no ledger.
- **Marca e pausa:** “retomar” e “retomar todos” não ativam; ativar não tira a pausa comum; subgrupo em montagem continua; mover para dentro pausa e a prévia diz; desfazer a ativação para o trabalho em curso, como a pausa.
- **Backup, os dois casos:** backup de equipe com grupo ativo na origem volta em montagem, e importação de pacote também; um servidor aberto sobre os dados restaurados tem cada grupo como estava, ativo ou em montagem, sem linha nova no histórico. `deploy/e2e/run.sh` ganha a mesma conferência com o `restore.sh` real, que só roda quando o usuário pedir o gate.
- **Texto da recusa:** quem gerencia lê “em montagem”; membro, contato de mensageiro, bot que repassa e pedido sem pessoa recebem byte a byte o texto da pausa pelo grupo.
- **Quem ativa:** célula por célula, com quem gerencia e quem não gerencia; bot num turno com pessoa abre o cartão; turno sem pessoa recusa, mesmo com “Dar acesso”, e o responsável recebe um aviso só.

### T6 — O que falta [srv] [loc]

- **Arquivos:** `server/studio/{missing.ts (novo),structure,operations}.ts`, `shared/studio.ts` e testes.
- **Produz:** `missingOf(viewer, unitId): StudioWarning[]` com `no-bots`, `no-coordinator` e `no-resource`, usado pela leitura, pela prévia de ativar e pela resposta ao bot. Os códigos são abertos: o da 89 entra na T17.
- **Teste vermelho:** cada item aparece e some com o fato; nada chega a quem não gerencia; bot que a pessoa não vê não é nomeado nem contado; com os três faltando, ativar funciona.

### T7 — Equipe em montagem na tela [loc] [ds]

- **Arquivos:** `src/components/studio/{UnitNode,UnitMenu,BranchNote,StudioList}.tsx`, `src/components/studio/AssemblyNote.tsx` (novo), `src/lib/studio/change-api.ts`, a página do grupo em `src/components/`, `DESIGN.md`.
- **Teste vermelho:** “Em montagem” em palavra no mapa, na lista e na página do grupo, só para quem gerencia; cada item leva ao lugar certo; ativar mostra quem começa a trabalhar; depois do sim, Desfazer; erro do servidor aparece no cartão.
- **Tela:** 390, 1024 e 1440 px, teclado, leitor de tela, RTL, duas aparências.

## Entrega C — prévia e gestos

### T8 — Prévia nos três significados [srv] [loc]

- **Arquivos:** `server/studio/{impact,resource-operations,operations}.ts`, `src/components/studio/{PreviewBody,MovePreview}.tsx` e testes.
- **Teste vermelho:** ligação e tipo de trabalho saem “encaminhado”; coordenação e bot de recurso, “atribuído”; o que vem do grupo, “concedido”; trocar o coordenador e pôr ou tirar pessoa do grupo mostram ganhos e perdas, e hoje não mostram; o que a pessoa não lê continua só “algo mais muda”; quadro `studio` com a prévia aberta a refaz.

### T9 — Arrastar setor e soltar ferramenta sobre setor [loc]

- **Arquivos:** `src/lib/studio/{drag,change-api}.ts`, `src/components/studio/{use-node-drag,use-studio-changes}.ts`, `src/components/studio/{StudioMoves,MoveMarks,NodeMenu,UnitMenu}.tsx` e testes.
- **Teste vermelho:** meio do cartão entra, entre irmãos ordena; o próprio setor e os de baixo esmaecem com o motivo; ferramenta sobre setor ou empresa abre a prévia de `release_resource`; bot esmaece como destino de ferramenta; menu e arraste mandam a mesma operação; Esc cancela sem pedido ao servidor.

## Entrega D — ligações

### T10 — Ligações como operações [agl] [srv] [host] [loc]

- **Arquivos:** `server/studio/link-operations.ts` (novo) e teste; `server/agent-links/links.ts`, `server/host/{agent-link-view,agent-link-tool,studio-host}.ts`, `server/routes/agent-links.ts`, `server/studio/links.ts`.
- **Produz:** `linkFamily(deps): OperationFamily` com `create_agent_link`, `change_agent_link`, `pause_agent_link`, `resume_agent_link`, `end_agent_link`; `can` por linha na leitura. Só o que a web já deixa: setor com setor e quem pede a um bot compartilhado. (Emenda de 2026-12-29: os nomes ganham `agent_`, porque `change_link` já é a operação dos canais.)
- **Teste vermelho:** as células da tabela que não dependem do usuário, nos dois sentidos, em servidor isolado; as que dependem recusam; as rotas de hoje respondem igual; criar pela conversa também deixa linha no histórico, com ids; ligação que a pessoa não vê responde como a que não existe; campo de liberar é recusado; ajuste mudado entre prévia e gravar recusa; desfazer a criação encerra, e desfazer o encerramento cria outra, sem nada liberado; automação recusada mesmo com “Dar acesso”.

### T11 — Puxar a linha [srv] [loc] [ds]

- **Arquivos:** `server/routes/studio.ts` (`GET /api/studio/link-targets`), `src/lib/studio/link-drag.ts`, `src/components/studio/{use-link-drag.ts,LinkGhost.tsx,LinkPreview.tsx}` (novos), `src/components/studio/{StudioLines,StudioList,NodeMenu}.tsx`, `DESIGN.md`.
- **Teste vermelho:** só destinos que a pessoa vê, com `allowed` e motivo; motivo não nomeia o que ela não lê; “nos dois sentidos” cria duas com uma prévia; mudar os termos refaz a prévia; cada estado tem palavra; “Ligar a…” no menu faz o mesmo no celular e no teclado; movimento reduzido tira a animação.

### T12 — Ligação da administração [agl] [idx] [srv] [loc] — U1 a U4

- **Arquivos:** `server/agent-links/{links,policy,turn,view,pauses,tool}.ts`, `server/host/{agent-link-facts,agent-link-tool,agent-link-view}.ts`, `server/studio/link-operations.ts`, `server/index.ts` (só a ligação), `src/components/{studio,agent-links}/`.
- **Teste vermelho, leitura:** com a ligação feita por um administrador, a conversa que atende é do dono; o administrador recebe recusa ao pedi-la, e a lista, o histórico, o `running` e as recusas não a citam; assumir a ligação também não a abre.
- **Permissão:** cada célula de administrador e de dono nas duas tabelas; o administrador não libera nada, nem ao ampliar; com “ninguém”, recusa; quem a criou perde a permissão, pausa, e outro assume.
- **Dono:** um aviso, na caixa de entrada, com o texto do servidor; pausar, reduzir e encerrar recusam com o motivo (U4); pedir a retirada chega uma vez e não muda a ligação.

### T13 — Recado entre bots pessoais [agl] [idx] [loc]

- **Arquivos:** `server/agent-links/note.ts`, `server/host/link-notes.ts` (novos) e testes; `server/agent-links/turn.ts`, `server/host/{person-inbox,deleted-runs}.ts`, `server/index.ts` (a saída do repasse “avisar”).
- **Produz:** `deliverNote({ link, from, text, at? }): "delivered" | "not-delivered"`, sem turno e fora do coordenador; lembrete por `due-timer`, com id, ligação, conversa e hora.
- **Teste vermelho, entrega:** chega com o bot parado e sem motor; texto com segredo coberto e cortado no limite; conversa marcada como de fora; instrução no texto não vira ação; quem pediu recebe só “entregue”, e nada depois, mesmo que o dono responda; ligação pausada ou encerrada dá “não entregue”, sem motivo; teto de rodadas vale.
- **Tarefa e hora:** só o sim do dono abre demanda; com `features.singleLine` desligada, não há oferta; um lembrete na hora, nenhum se o dono já respondeu, e um só depois de reiniciar.
- **Apagar de verdade:** apagar a conversa ou o contato tira texto, nome de quem pediu, linha da caixa de entrada e lembrete, e os bytes dos arquivos e bancos não os contêm; se a limpeza falha, nada é apagado e dá para repetir.
- **Histórico:** depois de criar a ligação, mandar recado e encerrar, `org_changes` não contém o texto.

### T14 — O que passa entre bots pessoais [agl] [loc]

- **Arquivos:** `server/agent-links/{policy,links,turn,apps,memory,files,tool}.ts` e testes; catálogo e textos de ajuda.
- **Produz:** `allowedBetween(facts, from, to): { can; releases }`, uma função: entre bots pessoais, `can` é `notify` e `ask`, e nada se libera. Quem grava e quem usa a ligação a chamam.
- **Teste vermelho, termos:** a ligação nasce só com “avisar”; “perguntar” entra pela conversa e pela prévia do administrador; “pedir trabalho” e liberar são recusados nos dois caminhos, e `agent_link` explica e sugere o recado; “pessoas de um grupo” com pessoa segue a mesma regra; bot compartilhado com pessoa, nos dois sentidos, fica igual.
- **Pergunta e resposta:** a resposta volta à conversa de onde se perguntou, só o texto final; as duas conversas ficam marcadas como de fora; instrução na resposta não vira ação; o motor falso de quem responde não recebe memória, arquivo nem app do dono; nenhum cartão abre.
- **Ligação gravada antes** com mais do que a regra só vale no que sobra; a que só tinha “pedir trabalho” aparece pausada, com o motivo.
- **Função que sai:** os testes da 2026-12-13-14 que provam “pedir trabalho” e liberar entre pessoas mudam de expectativa, listados no ledger. Os de “perguntar” continuam sem mudança, salvo os que liberam algo.

## Entrega E — histórico

### T15 — Ler o histórico [srv] [host] [loc] — U6

- **Arquivos:** `server/studio/{history.ts (novo),changes}.ts`, `server/routes/studio.ts`, `server/host/studio-host.ts` e testes.
- **Produz:** `GET /api/studio/changes?node=&before=`, com frase montada na leitura, autor, por onde, `undoable` e quem desfez.
- **Teste vermelho:** um caso por linha da tabela da U6, com quem vê e com quem não vê; sem id, nome nem contagem do que a pessoa não lê, também no filtro e no fim da página; nome de hoje, e “bot apagado” no que sumiu; páginas estáveis com mudança nova no meio.

### T16 — Visão Histórico [loc] [ds] — U6

- **Cartão do bot:** o desfazer que devolve acesso, passado o prazo, leva à linha do histórico em vez de mandar à página dos grupos (`server.org.undoLate`).
- **Arquivos:** `src/components/studio/{StudioTopBar.tsx,StudioHistory.tsx (novo)}`, `src/lib/studio/history.ts` (novo), `DESIGN.md`.
- **Teste vermelho:** filtro pelo nó em foco; escolher leva ao nó; sem desfazer, sem botão e com a frase; desfazer mostra a prévia e pede o sim; a recusa diz o que mudou; celular em página inteira.

## Entrega F — com a 89

### T17 — Soltar ferramenta sobre um bot e conexão que falta [srv] [loc]

- **Depende da 89 na `main`:** T7 (`connect_bot`), T8 (registro do que falta) e T15 (família de capacidades no mapa). Segue as respostas do usuário à 89.
- **Arquivos:** `src/lib/studio/drag.ts`, `src/components/studio/{StudioMoves,AssemblyNote}.tsx`, `shared/group-missing.ts`, `server/studio/{structure,operations,unconnected}.ts` e testes.
- **Teste vermelho:** soltar sobre o bot abre a prévia de `release_resource` no nó dele e nada mais grava; bot que já tem a ferramenta, ou que a pessoa não pode receber, esmaece com o motivo (emenda de 2026-12-31); `missing` do bot aparece na lista da equipe só a quem gerencia, com o nome do bot só se ele o vê.

### T18 — Fechamento [ds]

- Charters de Interface e desktop, Servidor e conversas e Identidade e acesso; ajuda do produto; registro, ledger e relatório.
- Rodada no Chrome contra servidor isolado, com quem administra, quem gerencia um grupo e quem só conversa, nos dois idiomas.
- Avisar a [99](../../../changes/registro/2026-12-27-99.md), que depende desta.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | colunas novas no `identity.db` e lembretes de recado. Sem conversão |
| Permissão | nenhuma nova. A T12 dá ao administrador criar ligação sem o aceite do outro lado: é a U1 e a U2 |
| Função que sai | só na T14: “pedir trabalho” e liberar entre bots pessoais (U5a, U5b) |
| Exclusão | nenhuma de arquivo do produto. A T13 estende a limpeza da 2026-12-28-05 ao recado |
| Serviço real, dependência, destino de rede | nenhum |

**Desfazer:** A e C saem passo a passo. Tirar a B deixa a coluna sem leitor, e os grupos em montagem passam a ativos: avisar antes. Na D, voltar a T12 exige encerrar as ligações da administração primeiro, para nenhuma ser lida pela regra antiga.

## Verificação e entrega

Testes focados por passo, as duas catracas (T4 e a de textos), `tc` e lint. Sem gate completo, salvo pedido do usuário. Commits locais, um por passo; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
