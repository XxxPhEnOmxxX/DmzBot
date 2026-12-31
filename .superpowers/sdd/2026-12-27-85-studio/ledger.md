# Ledger — 2026-12-27-85

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-leitura-unica-da-estrutura.md) · aprovados pelo usuário em 2026-12-27.

## F1 — contrato

- Vermelho: `shared/studio.test.ts` falha por `./studio.ts` inexistente. Depois, 5 testes verdes.
- O id da empresa é `company`, sem parte própria: `nodeId("company")` e `parseNodeId("company")` tratam esse caso à parte dos demais, que são `tipo:id`.
- O esquema descarta campo desconhecido em vez de recusar; o teste dos canais compara a leitura inteira, então um campo a mais no exemplo o derruba.

## F2 — nós e lugares

- Vermelho: `server/studio/structure.test.ts` falha por `./structure.ts` inexistente. Depois, 12 testes verdes.
- Bot arquivado (`hidden`) não entra, como no mapa atual.
- Dono desativado: quem gerencia bots vê o bot pessoal dele; se a pessoa não está na leitura, o bot fica sob a empresa e o dono não é nomeado.
- Grupo pausado aparece como `paused` só para quem o gerencia, a mesma regra de `GET /api/org/units/:id/pause`.
- `can.reason` leva o nome da permissão que falta, ou `manages-group`, `manages-bot`, `personal`. Em `move_bot` o destino só se julga ao soltar.

## F3 — itens e origem

- Vermelho: `server/studio/items.test.ts` falha por `./items.ts` inexistente. Depois, 14 testes verdes. Os testes de `bot-skills` e `resource-grants` seguem verdes sem alteração.
- Extraídas das rotas: `botResources` (`resource-grants.ts`), `shownSkills` e `refusedSkills` (`bot-skills.ts`). `bot-memory.ts` não mudou: a rota já usa `memoryOverview`, que a leitura chama direto.
- `readItems` devolve também `unavailable`, por família: assim uma família que falha não leva as outras.
- Computador só a quem tem `bots.trust`, que é a permissão de `/api/team-computers`. O dono do bot sem ela não o vê, para a leitura não mostrar mais que as telas.
- Liberado direto ao bot e deixado de fora por ele sai como próprio, com `state: "off"`; bloqueado é só o herdado.
- Skill em todos os bots de uma pessoa, ou importada para o servidor, sai herdada sem `from`: não veio de um nó da árvore.
- Memória é um item por arquivo de memória (o índice e os tópicos), só com o nome; o diário não entra.

## F4 — ligações, automações e canais

- Vermelho: os dois testes falham por módulo inexistente. Depois, 11 testes verdes.
- `readLinks` e `readAutomations` recebem os nós já lidos: uma linha ou um item só sai com as pontas presentes. Uma ligação com pessoa fora dos grupos de quem lê não sai aqui, embora a lista atual a nomeie: vale "quem não vê uma ponta não recebe a linha".
- O autor de um canal que perdeu a vista de um dos bots também deixa de vê-lo aqui, embora a lista atual o mostre: a leitura é mais estreita, nunca mais larga.
- Canal entregue a um grupo dá item no grupo, não em cada bot: quem assume se decide na hora.
- Quem só conversa com um bot recebe `items: "withheld"` e ainda assim as próprias rotinas nele: o aviso vale para o que o bot tem, não para o que é da pessoa.
- `can` das ligações e dos canais sai vazio: nenhuma operação desta mudança os altera.

## F5 — rota e paridade

- Vermelho: `studio-parity.e2e` e `routes/studio.test.ts` antes da rota (o segundo por módulo inexistente; o primeiro parou no preparo, por a biblioteca de skills estar desligada, e só comparou respostas depois de a rota existir). A primeira comparação completa acusou 8 perfis: `MEMORY.md`, nome fixo do índice que `/memory` não repete, e o nome de quem não escolheu nome, tirado do próprio e-mail. Nenhum dado de terceiro; o teste passou a dizer as duas exceções, e os itens de cada bot passaram a ser comparados com as rotas daquele bot.
- Montagem em `server/host/studio-host.ts` (fora do plano), para o `index.ts` não crescer: 12.686 linhas, igual.
- `createAgentLinkViewHost` devolve `{ routes, views, ends, personalOwner }` em vez de só a rota; `identity.serverName` exposto (é o nome da tela de entrada).
- Espera por serviço de fora (apps, ligações): 3 s, e a família vai para `unavailable`. Sem isso, uma consulta parada segurava a leitura inteira.
- Rede de segurança em `view.ts`: item sem nó presente não sai, e `from` de nó ausente é retirado.
- O resumo ignora a ordem em que as listas foram lidas.
- Depois da entrada na `main`: a catraca `unkeyed-server-error` acusou as duas recusas da rota sem `errorKey`; ela não estava na lista de catracas do plano e não a rodei antes de entregar. O 403 usa `serverError.identity.forbidden`; o 405 saiu.

## F6 — ao vivo

- Vermelho: `live.test.ts` por módulo inexistente; `stream-authority.test.ts` por o quadro chegar a script; `studio-live.e2e` por falta do quadro. Depois, verdes.
- `studioChanged()` é chamado nas próprias gravações: estrutura (`org-setup-host.ts`), concessões, ligações, canais, pausas, skills (de grupo, da biblioteca, do bot, recusadas), computadores de equipe e arquivo de memória criado ou apagado. `index.ts` liga só bots, automações e pessoas.
- Bot e automação são gravados a cada turno e a cada rodada: o aviso sai só quando muda um campo que a leitura mostra ou que decide quem vê. A lista de campos está em `server/studio/live.ts`; campo novo na leitura precisa entrar nela.
- Das configurações, avisam `mcpServers`, `features` e `computerName`.
- Quando muda quem vê o quê, o servidor já fecha as conexões e recusa retomar do cursor antigo. A tela relê tudo por esse caminho, com ou sem o quadro; o teste aceita os dois.
- Sem aviso: app conectado ou desligado no serviço de fora, e arquivo que o próprio bot escreve no disco (memória, skill da pasta). Aparecem na releitura seguinte.

## F7 — executor extraído

- Antes de mover: `server/org-setup-requests.test.ts`, `server/routes/internal-org.test.ts` e `server/host/org-setup-move.test.ts` com 36 testes verdes. Depois, os mesmos 36 verdes, sem alteração nos arquivos de teste.
- Vermelho: `server/studio/operations.test.ts` falha por `./operations.ts` inexistente. Depois, 6 testes verdes: ensaio que não grava (estrutura, bots, contexto, padrões, auditoria), segunda operação recusada, desfazer e caminho recusado.
- `run` e `rehearse` recebem o caminho (`"screen"` ou `"bot"`) como terceiro argumento obrigatório, além do que o plano escreve: quem chama não pode esquecer de dizer por onde veio. Operação sem caminho declarado é recusada por todos.
- A recusa `wrong-path` é um `OrgSetupError` com `code` e estado 403. A classe e a marca do texto mostrado (`seenMark`) foram junto para o executor; `server/org-setup-requests.ts` reexporta a classe, e quem a importava não muda.

## F8 — ganhos e perdas

- Vermelho: `grants.losses` inexistente e `server/studio/impact.test.ts` sem `./impact.ts`. Depois, verdes. `gains` e `losses` são a mesma conta com os lados trocados.
- `impactOf` compara o antes e o depois de cada bot com uma árvore hipotética, sem gravar. Ao mover um grupo, entram os bots abaixo dele e também os de um grupo acima abertos aos subgrupos, porque o público deles muda.
- Só se nomeia o que quem move já lê: os itens de um bot, para quem tem `bots.manage`, é dono ou responde por ele; o computador, com `bots.trust`; contexto e pausa de um grupo, para quem o gerencia; a ligação, para quem a vê. O resto só acende `hidden` (P4).
- `losses` vale também para a pausa que acaba, e `gains` para a que começa: as listas dizem o que passa e o que deixa de valer, não o que é bom ou ruim.
- `impactOf` devolve ainda `stays`, a frase de que o dado ao próprio bot vai com ele (spec, "Prévia de ganhos e perdas"), que a assinatura do plano não trazia.
- Uma linha cita até cinco bots e conta os demais; a conta é só dos que quem move vê.
- Para a F10: as linhas `botGains` e `groupGains` do executor já nomeiam hoje o recurso ganho a quem move, inclusive a quem só tem `org.manage`; o impacto não as altera. As dependências (`ImpactDeps`) são ligadas lá.

## F9 — tabelas e arranjo

- Vermelho: `db.test.ts` com a versão 8 e sem as tabelas; `layout.test.ts` e o teste novo de `org-setup-requests.test.ts` sem `./studio/layout.ts`. Depois, verdes.
- `arrange` recebe `{ by, nodes, places }`, a árvore como quem arruma a lê: o recorte e o `can` de `arrange` já saem de `readStructure`, e não há segunda regra de permissão. `ordered` recebe os nós, para o desempate por nome.
- Quem pode é perguntado ao **pai**, porque a ordem é dos filhos dele. O responsável por um grupo arruma dentro do grupo, não o lugar do próprio grupo entre os irmãos. A tela lê o `can` de `arrange` do pai.
- Só se arruma nó que traz `arrange` em `can`: pessoa pode estar em dois grupos e a tabela guarda um pai por nó; o bot pessoal também fica fora. Eles vêm depois dos arrumados, por nome.
- Gravação sem `side` mantém o lado de antes. Nó que volta ao pai em que foi arrumado volta ao lugar que tinha (é o que se quer ao desfazer um mover).
- `org_changes` nasce sem quem a grave: é da F10. A leitura e a rota ligam o arranjo também na F10; hoje `GET /api/studio` ainda não leva `order` nem `side`.

## F10 — rotas de operação e desfazer

- `changes.test.ts` foi escrito antes do código, mas não o rodei sem ele: a primeira rodada já foi com o código. No lugar do vermelho, desfiz quatro proteções, uma por vez, e o teste de cada uma falhou (ver a entrega).
- Registro aberto (`server/studio/apply.ts`): as operações vêm de famílias (`OperationFamily`), cada uma com nomes, caminhos, esquema e se vai sozinha. Família nova (canais) entra na lista de `server/host/studio-host.ts`, sem mexer nas outras. `rehearse` e `run` podem ser assíncronos.
- Fora do plano: `apply.ts`, `group-operations.ts`, `arrange-operations.ts` e `limits.ts`. `arrange` já entra aqui, por ser da tabela de operações da spec e a tela precisar dele.
- **Defeito que já existia:** ensaiar `set_coordinator` trocava na hora quem responde nas salas, mesmo com o ensaio desfeito; no bot, o cartão pendente já mudava as salas. Agora as salas só mudam depois que a mudança vale.
- Mover grava o grupo do bot dentro da mesma transação da estrutura e da linha de `org_changes`. Se a gravação de um bot falha, os que já tinham sido gravados voltam, e nada fica registrado.
- Bot que a pessoa não vê responde como inexistente. Quem não gerencia o grupo recebe a recusa antes de o endereço ser procurado, pela tela e pelo bot: antes dava para descobrir quem tem conta.
- O sim da tela é mais amplo que o do bot: pede também para tirar pessoa, baixar o nível de acesso, tirar um bot do grupo e mover grupo que muda algo. O do bot segue como estava.
- Na tela, as linhas `botGains` e `groupGains` não saem: `gains` e `losses` dizem o mesmo sem nomear o que a pessoa não pode ler (P4).
- A prévia traz além do plano `shown` (os textos de contexto ou padrões, só a quem os gerencia) e `stays`.
- `org_changes` guarda ids, nunca endereço nem texto. O que já era assim não grava linha: `change: null`.
- Desfazer não cria linha nova: marca `undone_at` e `undone_by`.

## Ajuste pedido pela 86 — `receive_bot`

- Vermelho: a leitura devolvia `undefined` nos três nós. Depois, verde. Entregue sozinho, antes da F11 (#863).

## F11 — recurso, bloqueio e pausa

- Vermelho: `resource-operations.test.ts` por `./resource-operations.ts` inexistente. Depois, 15 testes verdes. Como o vermelho foi um só, do módulo, desfiz seis proteções, uma por vez, e o teste de cada uma falhou. O e2e foi escrito com o código já pronto.
- Forma: `release_resource` e `withdraw_resource` levam `{ family, name, node }`, `set_bot_servers` leva `{ bot, server, blocked }` e `pause` leva `{ node, paused }`. As quatro só pela tela: o bot segue com `mcp_server` e `propose_team_setup`, como na tabela da spec.
- Liberar soma a quem já tem; liberar para a empresa substitui os outros alvos, como a tela de hoje. O que já era assim não pede o sim nem grava linha.
- A prévia de liberar mostra o endereço ou comando do servidor, com os segredos encobertos, como o cartão do bot: trocar o servidor de mesmo nome entre a prévia e o sim invalida o sim, e também o desfazer.
- Bot que deixa a ferramenta de fora não aparece em ganhos; uma linha diz que ela fica bloqueada até ele desbloquear. Difere da prévia de mover (F8), que não olha essa escolha.
- Bot que a pessoa não vê só acende `hidden`. Liberar para a empresa alcança o bot pessoal de cada um, então `hidden` é comum ali.
- Bloquear num bot sem lista cria a lista com todos os servidores dele, inclusive os desligados; a prévia avisa que uma ferramenta liberada depois começa bloqueada. É o formato de hoje (`mcpServers`), e desbloquear não volta a "todos"; desfazer volta.
- Desfazer só vale enquanto o que a mudança deixou continua igual (alvos, lista de servidores), além da versão da estrutura. O texto dessa recusa é próprio.
- Pausar segue a regra e o registro de hoje: `applyPause` é a mesma função para a rota antiga e para o Studio. O registro de atividade passou a ser gravado antes de parar o trabalho em andamento; antes, uma falha ao parar deixava a pausa sem registro.
- Estas gravações ficam fora da transação de `org_changes`: a linha é gravada logo depois. Se ela falhar, a mudança vale e não pode ser desfeita pela tela.

## F12 — bot

- **Decisão do Chefe:** o bot continua como está: a mudança comum vale na hora e pode ser desfeita, e o sim é pedido nos mesmos casos de hoje. O sim mais amplo é só da tela.
- Vermelho: em `org-setup-requests.test.ts` e `agents-call.test.ts`, seis testes falharam por nada ser gravado em `org_changes` e por `arrange` não existir no plano nem no esquema. Depois, verdes. Desfiz quatro proteções, uma por vez, e cada uma foi pega. O teste de recusar operação de canal, de recurso e do bot pessoal já nascia verde: guarda o que o esquema fechado faz hoje. O e2e foi escrito antes do código, mas a primeira rodada dele já foi com o código.
- A mudança pelo bot grava `org_changes` na hora de valer (no sim, quando há sim), com `via: "bot"` e o bot. O cartão guarda o id dela: desfazer pela conversa marca a mesma linha, e o que já foi desfeito pela tela não se desfaz de novo.
- `arrange` usa os ids da leitura (`unit:<id>`, `bot:<id>`, `company`), a mesma operação da tela; sem `after`, vai para o primeiro lugar, porque engines estritas tiram o nulo. Vai sozinho no plano.
- Quem pede pelo bot não tem sessão: a árvore é lida com as permissões do perfil da pessoa naquele momento, e só para arrumar. Pessoa inativa é recusada. O dono do bot limita igual.
- `arrange` só aparece na resposta de `group_setup` sem operações: a definição que cada turno carrega não mudou.
- Mover pelo bot um bot que a pessoa não vê era recusado por falta de permissão, o que revelava que ele existe. Corrigido em seguida (seção abaixo).

## Correção — o bot não revela o que a pessoa não vê (aprovada pelo Chefe)

- Vermelho: três testes de unidade (mover e coordenar respondiam diferente para bot escondido e bot inexistente; o nome repetido por um bot escondido tornava o outro impossível de achar). O e2e parou no preparo na primeira rodada; com a lista de bots desfeita, ele falha pelo nome vazado.
- `move_bot` e `set_coordinator` pelo bot usam agora a mesma visão da tela, também para o dono do bot, no sim do cartão e no desfazer. Sem essa visão ligada, nenhum bot é encontrado.
- A lista de setores que o bot recebe nomeava os bots de um setor sem responsável a quem só tem `org.manage`. Agora traz só os que a pessoa vê.
- `set_group_work`, que entrou pela 81 durante a entrega, procura o bot pela mesma função e fica coberta; tem teste próprio, escrito já com a correção.
- Varridas e sem mudança: `arrange` já respondia como inexistente; `add_person` e `remove_person` foram corrigidas na F10; as de contexto, padrões, criar, mudar e arquivar só citam setores, que toda pessoa conectada vê.
- Igual na tela e no bot, e não mudado: arquivar um setor que ainda tem bots é recusado dizendo que ele não está vazio, sem dizer quais.
- As linhas do cartão do bot que dizem o que um bot ganha ao entrar num setor citavam o recurso a quem não o lê. Corrigido em seguida (abaixo).

## Correção — ganhos e perdas no cartão do bot (aprovada pelo Chefe)

- Vermelho: três testes de unidade e o e2e, em que quem só tem `org.manage` lia no cartão o nome do recurso que os bots de um setor passariam a ter, enquanto a prévia da tela só dizia `hidden`.
- O cartão e o recibo do bot usam agora a mesma conta da tela (`impact.ts`): nomeiam o que a pessoa pode ler e, para o resto, dizem uma vez que muda também algo que ela não pode ver, sem dizer o quê nem quanto.
- Com isso, o cartão passa a dizer também as perdas e o que não é recurso (skills, contexto, pausa, ligações, pessoas), como a tela. Quando o sim é pedido não mudou.
- As linhas `server.org.botGains` e `server.org.groupGains` saíram do executor e dos catálogos.
- `GET /api/org/units/:id/gains?parent=` tinha o mesmo vazamento. Corrigido em seguida (abaixo).

## Correção — ganhos ao mover um setor na tela de grupos (pedida pelo Chefe)

- Vermelho no servidor real: quem só tem `org.manage` recebia de `GET /api/org/units/:id/gains?parent=` o nome do recurso de um bot que não vê.
- A rota nomeia só o que ganham os bots que a pessoa pode ler, pela mesma regra da prévia (`readsBot`, em `impact.ts`), e responde `hidden: true` quando outros também ganham algo, sem dizer quais nem quantos.
- O diálogo de mover setor abre também quando só há efeito oculto, que antes deixaria o setor mudar sem pergunta, e mostra o mesmo aviso do cartão do bot.
- `?bot=` não mudou: só responde a quem pode mover aquele bot.

## Catracas vermelhas da main (pedido do Chefe, 2026-12-28)

- 284 arquivos de catraca e guarda rodados sobre a main #897: **oito** vermelhos, **sete** corrigidos (#900). O oitavo, `server/memory-read-only.linux.test.ts`, falha só em worktree com `node_modules` por atalho: a caixa não mostra o destino, e o motor falso não acha o `zod`.
- `studio/resource-operations.ts` não era furo: já exigia `connectors.manage` pela tela e recusava o bot. Faltava o registro na lista; há teste da recusa.

## Correção — desfazer devolve a coordenação (pedida pelo Chefe, 2026-12-28)

- Vermelho: unidade (executor, `org_changes`, cartão do bot) e servidor real, pela tela e pelo bot: o bot voltava e o setor ficava sem coordenador.
- O desfazer de `move_bot` guarda que o bot coordenava o setor de onde saiu (`led`). O campo é escrito só pelo executor: os esquemas de entrada são estritos, e uma chamada que o traga é recusada (400).
- A volta e a coordenação são uma transação; as salas são avisadas só depois que ela vale.
- Se o setor já tem coordenador, ele fica. No servidor, a troca muda a versão da estrutura e o desfazer inteiro é recusado antes (`stale`).
- Ruling: o aviso de “sem coordenador” não acontece com as permissões de hoje. Quem pode devolver o bot ao setor (`bots.manage`, ou responsável pelos dois setores) sempre pode escolher o coordenador dele (`managesUnitAs`). O caminho fica como proteção, provado em unidade, sem e2e. Custo se errado: um texto que ninguém vê.
- A tela do Studio que mostra o desfazer é da 86: ela lê `notice` da resposta. O cartão do bot mostra `undoneNote` no lugar de “Desfeito”.
- Mudanças feitas antes desta correção não guardam a coordenação: desfazê-las devolve só o bot, como antes.

## F13 — fechamento, parte dos documentos (2026-12-28)

- Charters de Servidor e conversas e de Identidade e acesso com o que a mudança deixou valendo. `server/studio/` entrou nas unidades do primeiro.
- Critérios da spec e a prova de cada um: 1 e 2, `server/identity/studio-parity.e2e.test.ts`; 3, `server/identity/studio-operations.e2e.test.ts`; 4, `shared/studio.test.ts` e `server/studio/channels.test.ts` (o nó de canal entrou pela 84 sem mudar o formato).
- **Falta, à espera da VM livre:** a medição com 30, 300 e 1.200 nós (`server/studio/view.scale.test.ts`), a rodada da skill `verify-dmz`, o relatório e os e2e de grupos do fim do plano. O alvo de 300 ms e 1 MB segue sem medida.

## F14 — cenário grande dentro do alvo (2026-12-29 a 2026-12-31)

- Cortes na `main`: 1 (a estrutura lida uma vez por leitura, `16b5be358b`), 2 a 5 (habilidades, pessoas e importadas; #1158 e #1178) e o das habilidades (`d4ebe75202`).
- Medida A-B-C-D em 30/12, 98 bots, mediana repetida com bots novos: 480 ms antes dos cortes 2 a 5, 307 com eles, 165 com o corte 1, 148 com o das habilidades.
- **Corte 6 (bot fechado só com o nome): não feito.** Estimativa de no máximo 50 ms, incerta, e risco médio: hoje aberto e fechado saem da mesma conta, o que garante que digam o mesmo.
- **Corte 7 (bot por índice): não feito.** Estimativa de cerca de 4 ms; no perfil de 31/12 a busca custa 2 ms por leitura com 98 bots e 9 a 15 com 302, e mexe em `server/store.ts`, que é de todos.
- Dispensados por 2 = (a), “Todas recomendações” (31/12): 98 bots abaixo do alvo de 0,3 s.

## F13 — fechamento (2026-12-31)

- Base 6b6826a65f (`mudanca/2026-12-27-85`, com a 89). Nenhum arquivo de produto mudou.
- Focados: 26 arquivos, 423/423 (`view.work`; `studio-read-work`, `studio-read-reach`, `studio-parity`, `studio-operations` e `studio-tool` em `server/identity/`; `server/resource-grants.e2e`; `server/agent-links/`).
- `verify-dmz` em servidor isolado, duas pessoas: a prévia não muda a versão; aplicar sem o sim dá 409; mover e desfazer pela tela. Pelo bot (`group_setup`, `move_bot`): abre cartão, o sim deixa as duas leituras iguais às do caminho da tela, e o desfazer pelo histórico do Studio devolve as versões iniciais. O cartão aprovado não tem desfazer próprio, que é só do que se aplicou sozinho.
- E2e de grupos do fim do plano (`org`, `org-access`, `org-power`, `org-journeys`, `org-context`, `visibility-filters`, `lists-parity`, `group-pause`, `group-skills`): 9 arquivos, 71/71.
- O cenário do plano continua montado depois da 89: 112 nós e 1.804 nomes em bots fechados com 98 bots (antes, 1.802).
- Decisão do Chefe por delegação de 31/12 (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): a medida sob carga de 12 a 24 vale como teto do tempo; não serve para comparar voltas entre si.
