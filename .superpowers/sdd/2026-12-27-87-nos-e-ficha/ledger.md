# Ledger — 2026-12-27-87

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md) · [Registro](../../../docs/changes/registro/2026-12-27-87.md)

## T1 — células em aberto e matriz por perfil

- **Vermelho:** com as 23 células vazias, `bot-config-matrix.test.ts` listou as 23 e o e2e disse, em cada linha, quem a rota deixou entrar. Depois, 98 linhas verdes nos nove perfis, nos dois sentidos.
- **Como pergunta:** um servidor isolado com motor falso, uma pessoa por perfil. Cada permissão extra é dada a todos numa rodada própria, e a última rodada não dá nenhuma: assim se vê também quem é recusado sem ela. Tudo é lido antes de qualquer escrita. Resposta que não é sim nem recusa conta como erro do exemplo.
- **Autor separado do dono:** a rotina é de quem conversa e o webhook é de quem edita. Com o dono como autor, os dois papéis se confundiam.

### O que as rotas responderam, onde a spec dizia outra coisa (vale a rota)

| Linha | Spec dizia | Rota |
| --- | --- | --- |
| Chave de skill da biblioteca | D, G | `server.manage`; hoje a tela a mostra a D e G, e a rota recusa |
| Pôr em todos os bots | D, G | só o dono; quem gere recebe recusa |
| Orçamento de ferramentas | D, G | só G |
| Envio em seu nome | G | D também altera |
| Quem usa | B vê | E, D e G recebem a lista; só B altera |
| Turnos leves; setor | parte vê | todos recebem |
| Lista de comandos | +T altera | também precisa editar o bot |
| Cofre | K | guardar segredo da empresa pede K e `server.manage` |
| Memória emprestada | D, G | rota não montada neste servidor |
| Perfil de capacidades | B | lista só a B; `PATCH {capabilityProfile}` também aceita o responsável, que não recebe a lista |

### Salas e itens nas linhas de trabalho

- **Sala:** todos os que leem a sala recebem a linha, também quem só vê o bot. Restrito um dos bots dela, só o dono dele e o operador continuam a recebê-la.
- **Item:** só quem conversa com o bot, e o operador. Quem só vê o bot recebe 404.
- **Quem só tem `bots.manage`** não recebe nenhuma linha: gerir não abre conversa.
- Sala é criada pelas rotas. O item é escrito no registro de linhas com o servidor parado, como em `work-lines-access.e2e.test.ts`; nenhum canal de evento real rodou.

### Decisões

- **O teste da spec contra o dado** fica em `src/testing/bot-config-matrix.test.ts`, sem servidor: responde em segundos. O plano o punha no e2e.
- `ConfigRow` ganhou, além do plano, `title`, `needs`, `readNeeds` e `unproved`; `write` é uma lista. `place` diz nó, bloco e modal; os nomes são os que a T6 a T12 vão usar.
- As seis linhas “Só no painel simples” são navegação, sem coluna de quem vê: ficam fora do dado.

### Não provado aqui

- Abrir o computador e a última tela, conectar um app e a chamada ao vivo com provedor de verdade: só a permissão foi exercitada.
- Lido no código, sem exercício: quem lê as trocas entre setores, “agir como dono” da API, uso de todos, apagar o próprio item do cofre (coberto por `vault.test.ts`).

### Sobras da T1, a tratar fora da 87 (anotadas a pedido do Chefe em 2026-12-28)

- A tela de hoje mostra a chave da skill da biblioteca a dono e gestor, e a rota a recusa sem `server.manage`.
- A rota deixa o responsável pelo setor trocar o perfil de capacidades sem lhe mandar a lista. **Recomendação:** mandar a lista a quem gere o bot. Ele já pode trocar, e recusar tiraria uma função; escolher sem ver as opções é o defeito.
- “Rever memória emprestada” não tem rota montada.

**Exercício pendente, na fatia que desenhar cada um:** trocas entre setores, “agir como dono” da API, uso de todos, apagar o próprio item do cofre.

## T2 — recorte de quem não configura

- **Pergunta e resposta:** U2, literais na spec. O usuário respondeu “Todas recomendações” ao Chefe em 2026-12-28.
- **Vermelho:** `bot-config-seen.e2e.test.ts` em servidor isolado, com cada campo preenchido: 7 de 11 falharam (lista, um bot, conversa nova, quadro ao vivo, perda da edição, varredura). Quem edita, o dono, o gestor e o responsável já recebiam tudo e seguem recebendo.
- **Onde:** só `memberBot`. Por ele passam as respostas com `bot` e `bots`, as conversas em páginas e os quadros. `CONFIG_ONLY_FIELDS` fica em `packages/phone-protocol/src/bot-access.ts`, para servidor e web usarem a mesma lista. Bot sem id ou fora da vista perde os campos.
- **Achado a mais:** cada conversa guarda uma cópia de `alwaysAllow`; sairia por `tasks`. Tirada também.
- **Achado a mais:** o estado da web junta quadros e conservava o campo que deixou de vir. Agora esquece, só quando o quadro diz que a pessoa não edita.
- **Outros caminhos:** a varredura pede toda leitura de `ROUTE_PERMISSIONS`, fora o fluxo ao vivo, como quem conversa, quem vê e quem tem `connectors.manage`, e procura os valores. Nada saiu. Por leitura: a lista de colegas que um bot recebe só tem nome, função e descrição.
- **“Permitir sempre” no cartão:** quem não edita grava uma chave por vez em `always-allow`; o PATCH com a lista inteira já lhe era recusado. Nada se apaga por a lista não vir.

### Decisões

- **Ruling:** `place-view` continua tomando ausência por permitido. A spec mandava negar, e a tela diria “ferramentas desligadas” sem saber. Se errado: num bot com o computador tirado pela lista exata, quem só conversa vê o lugar de trabalho sem o aviso.
- **Ruling:** a janela e o painel de hoje trocam esses campos por um aviso curto. O plano não previa; sem isso afirmariam “sem instruções” e “pasta particular”. Saem na T16.
- **Ruling:** `NewTaskFolderDialog` abre vazio, sem mudança. `bot-duplicate` só atende quem tem `bots.manage`, que recebe tudo.
- **Perda conhecida:** link relativo a arquivo na pasta do bot não vira anexo no painel de arquivos para quem só conversa, salvo se a conversa tem pasta própria. Já estava na spec.

### Na tela

Servidor isolado, motor falso, Chrome, 1440 × 900, pessoa que só conversa: lista, conversa, envio e resposta seguem; o painel simples e o avançado mostram o aviso; nenhum valor no HTML e nenhum erro na página. O painel de arquivos não abre nesse servidor e foi conferido só em teste de DOM.

### Complemento da T2 (pedido do Chefe em 2026-12-28)

O que ficara por exercitar: MCP, celular e leituras que responderam 404. Teste: `server/identity/bot-config-ways-out.e2e.test.ts`.

- **Dois furos, vermelhos lidos e corrigidos em `bot-visibility.ts`:** depois do primeiro turno, `tasks[].cwd` guarda a pasta do bot; e a resposta de criar conversa traz `task` ao lado de `bot`, com os comandos permitidos (por leitura, também bifurcar e alterar). O teste da T2 não enviava mensagem nem lia `task`.
- **MCP:** `scripts/mcp-server.ts` com um token de quem só conversa, seis ferramentas (listar, ler, criar conversa, buscar, salas): nada sai, nem no que o programa recebe do servidor.
- **Celular:** não há rota nem formato próprio. `packages/phone-protocol` são tipos comuns; `/api/phones` e `/api/pair` não existem no modo servidor. Um aparelho com token usa as mesmas rotas, e o token foi exercitado.
- **Turno pedido por quem só conversa:** as leituras internas sem id, e `app_settings` nos dois ajustes de bot: nada sai. Propor instruções novas responde 403, e exportar o bot é recusado.
- **Ids reais:** setor, automação, conversa da sala, conversa e mensagem: nada sai. Seguem sem exercício: anexo, sessão de navegador, cartão de app ou de login, rajada, canal, mensageiro, página pública e fluxo salvo.
- **Ruling:** a pasta da conversa só vai a quem não edita quando é a área própria dela. Outra pasta veio do bot, ou de quem tem `bots.trust`, e não dá para distinguir. Se errado: quem tem `bots.trust` sem editar o bot deixa de ver a pasta que escolheu.

**Correção de uma medida:** o texto anterior dizia que a exportação não levava o cartão. A leitura não provava isso: o teste lia o markdown como JSON e recebia vazio. A exportação em JSON levava o cartão inteiro.

### Cartão de mudança do bot em sala (pedido do Chefe em 2026-12-28, pela U2)

- **Vermelho em servidor real:** `setup-card-readers.e2e.test.ts`, com o cartão do bot sobre si, sobre outro bot e o plano da equipe. Falhavam a página, os registros e as mensagens já gravadas.
- **Onde:** `server/setup-card-view.ts`, só na saída. Passam por ele todo corpo JSON que uma pessoa recebe, os quadros ao vivo, a exportação em JSON e os registros. Página, `groups`, busca, MCP, token e inbox saem daí. O markdown só leva o título.
- **O que fica para quem não edita:** título, motivo e nomes dos campos. Saem os textos, a pasta, os servidores MCP, o perfil do setor, os resumos criptográficos e o que o Desfazer guardava. Vale por bot: quem edita só o bot que propôs não lê o de outro.
- **Achado:** o registro de decisões e a atividade administrativa, também em CSV, traziam a diferença das instruções a quem só tem `audit.view`. Mesmo corte; sem o cartão, fica só o motivo.
- **Aprovar às cegas:** aceitar ou desfazer exige ler o cartão inteiro, pela mesma regra que o corta. Recusar segue como antes. O caso é quem pediu e perdeu a permissão antes de responder; provado em servidor real: sem a trava, a mudança era aplicada (200).
- **Ruling:** a etapa da ferramenta que propôs a mudança sai sem a entrada para todos. Quem pode ler tem o cartão ao lado. Se errado: quem edita não vê a chamada crua. Provado em servidor real.
- **Ruling:** cartão de bot já apagado aparece cortado até para quem gere bots, porque não há mais bot de que ser editor. Se errado: perde-se a leitura do texto antigo.
- **Quadro ao vivo sem audiências, corrigido:** o texto anterior dizia que ali o quadro ia inteiro a quem só conversa. Não vai: no servidor real toda pessoa tem audiência, e só o dono local, que edita tudo, fica sem. O corte ficou como defesa e não tem e2e, porque o caso não existe.
- **Quebra minha da T2, já na `main`:** `memberBot` passou a chamar `visible.level`, e os dublês de `threads-one-bot.test.ts` e `threads-snapshot-tail.test.ts` não o tinham: três testes vermelhos na `main` desde o #901. Só os dublês mudaram.
- **Sobra, fora da 87:** `botAccess.cardRefusal`, que exigiria editar o bot para responder a cartão de modelo, habilidade ou webhook, existe com teste e ninguém a chama. O Chefe decidiu não ligar aqui (2026-12-28): fica para mudança própria. Ligada, ninguém passaria a responder a mais cartões. Deixaria de responder quem começou a conversa ou fez o pedido e só conversa com o bot que propôs, nos cartões de modelo, skill, webhook, gatilho de app e MCP. Seguiriam quem edita o bot, quem responde pelo setor e quem gere bots.

## T3 — `set_bot_app` e `set_bot_skill`

- **Vermelho:** o teste da família falhou por falta do módulo. O de não religar outro app falhou pelo motivo certo e levou à regra dos níveis, abaixo.
- **Ruling, difere do plano:** bloquear um app tira-o dos níveis (`connectorScopes`), e não só da lista de ferramentas. O servidor, ao iniciar, devolve ferramentas a todo app que tenha nível (`grantScopedApps`), e o bloqueio pela lista se desfaria sozinho. O nível e as contas de antes ficam no desfazer da mudança gravada, e desbloquear os devolve; a prévia diz o nível e quantas contas. Se errado: volta um valor antigo, que a pessoa viu antes do sim.
- **Achado corrigido:** o Studio mostrava como em uso um app desligado pela janela de hoje, porque só olhava a lista de ferramentas.
- **Ruling:** com os apps do bot desligados na chave geral, desbloquear um é recusado (`apps-off`). Ligar a chave por ele ligaria os outros. Se errado: um clique a mais, na chave geral.
- **Skill:** a que o setor ou a biblioteca passa a todos sai só deste bot. Própria e importada voltam com o texto inteiro na prévia, e o sim vale só para aquele texto. O desfazer não religa se os arquivos mudaram. Dada só a este bot não tem a operação: tira-se com “Remover deste”. A do projeto não tem chave.
- **Quem pode:** os mesmos perfis das rotas, conferidos pela matriz no servidor real; editar o bot basta para app e não para skill.
- **Aberto, para o Chefe:** só pela tela. O plano pede também pelo bot, mas isso acrescenta duas operações ao texto de `group_setup`, e o plano manda parar se o catálogo mudar de bytes.

## T4 — nó aberto, rascunho e desfazer (só lib)

- **Vermelho:** os três testes falharam por falta dos módulos; depois, 23 verdes. Nenhuma tela usa isto ainda.
- `openSize` reserva a caixa do menor zoom em que o nó abre (0,78): 360 px para nó, 440 px para a ficha, até 70% da altura do mapa. Antes de medir, 240 px.
- `createOpenNodes` ganhou `keep(there)`: quem lê a estrutura diz quais bots ainda existem, e o nó dos outros fecha. O rascunho não é tocado.
- `createDrafts` guarda também `base`, a versão que o servidor tinha quando a pessoa começou, para salvar depois ainda achar conflito. Só em memória.
- `changeField` recebe também `field`: mudanças no mesmo campo esperam a vez, e por isso desfazer a primeira de duas responde “mudou depois”. Recusa devolve o motivo e o valor do servidor.
- **Limite:** o servidor não compara ao gravar. Quem escrever entre a leitura e a gravação de um desfazer não é percebido.
- **Fica para as telas:** os 10 segundos do “Desfazer”, a marca “Rascunho” e a confirmação ao sair da página (T5 a T7).

## Correção de 2026-12-28 — nove testes da janela do bot vermelhos desde o #901

- **Causa:** o recorte da T2 pôs um componente em volta das páginas de apps e de pasta e do campo de instruções. O leitor de `BotSettingsDialog.simple.test.ts` só entra no que o componente devolve, e parou nesse. O pai do #901 dá 153 verdes; o #901, nove vermelhos.
- **O produto não mudou para quem edita.** Conferido na tela, com servidor isolado, Chrome e um Composio falso. O dono liga e desliga app e servidor MCP, troca e desfaz a pasta e muda as instruções, e tudo fica salvo após recarregar. No Avançado, o acesso mostra os controles e a migração do SOUL grava. Quem só conversa vê o aviso.
- **Falha minha de processo:** a T2 e as duas entregas seguintes saíram sem rodar este arquivo. As telas de bot entram no conjunto de cada entrega que mexa nelas.
- **Teste novo:** as páginas montadas para quem edita, sem nível, quem conversa e quem só vê.

## Correção de 2026-12-28 — limites de conta perdidos ao trocar um app

- **Vermelho em servidor real:** um bot limitado a uma conta do Gmail e a uma do Slack perdia os dois limites ao ligar um terceiro app. Causa: `withBotApp` devolvia só `apps`.
- **Perdiam:** a janela do bot no modo Simples, o pedido de quais bots usam um app recém-conectado (`AppGrantPrompt`) e a sugestão de app no lugar do login (`HandoffSuggestion`). Os três usam a mesma função.
- **Não perdiam:** a rota (grava o que recebe), o modo Avançado, a T3, a herança por coordenador (copia tudo) e a retirada de app aposentado. O cartão de mudança do bot não mexe em níveis. Pacote e backup de equipe chegam sem app nenhum.
- **Perde tudo, não corrigido, à espera do Chefe:** a cópia de um bot. Medido no servidor: a origem só lia o Gmail por uma conta, sem MCP e sem web; a cópia nasceu sem nenhum desses limites.
- **Fica como é:** desligar um app apaga o limite dele, e religá-lo na janela volta com todas as contas. Só o desbloqueio do Studio devolve o que havia.
- Os tipos `connectorScopes` do bot não tinham `accounts`, e por isso o compilador não acusava. Agora usam `ConnectorScopes`.
- `widensConnectorScopes`, que diz se uma mudança amplia o acesso, existe com teste e ninguém a chama.

## Correção de 2026-12-28 — a cópia de bot nasce com os limites da origem

- **Vermelho em servidor real:** `bot-copy.e2e.test.ts`, seis casos, os seis vermelhos antes do código.
- **Quem copia é o servidor:** `POST /api/bots { copyOf, name? }` lê a origem e grava tudo antes do primeiro salvamento. Copiar pela tela não servia: ela fazia um POST com três campos e um PATCH depois, e quem copia pode não receber todas as restrições. Só com `bots.manage`; bot que a pessoa não vê responde 404; outro campo no pedido, 400.
- **Guarda:** `COPY_TREATMENT` (`server/bot-copy.ts`) diz como a cópia trata cada campo do bot. Campo novo sem resposta não compila; os de `BOT_SAFETY_FIELDS` falham também no teste.
- **O que cai para o mais fechado:** acesso total e “sempre permitir” sem `bots.trust`; computador e pasta sem `bots.trust`; Live própria sem `providers.manage`. Personalizado vira “pedir” para todos, porque nenhum bot nasce assim. A resposta traz `closed` e a tela diz.
- **Ruling:** sem `bots.trust`, a cópia de um bot em “automático” ligado a um servidor próprio fica sem computador: o automático dela cairia em outra máquina.
- **Ruling:** origem sem nível de aprovação continua sem nível. Vale o padrão do servidor, o mesmo de qualquer bot novo.
- **Audiência:** as mesmas pessoas, cada uma no nível que tinha; antes, quem só via passava a conversar. O dono da origem conversa. Bot aberto a todos gera cópia particular, como antes. Contas desativadas ficam fora.
- **Fora do registro do bot, também copiados:** o teto de uso próprio e as skills da biblioteca que a origem recusou.
- **Não vai na cópia:** mandatos e automações, operadores, ligações, grupo, memória, conversas, skills próprias e atribuídas. São acesso ou história, e a cópia começa sem eles.
- **Passa a ir, além dos limites:** estilo de resposta, modelos reserva, de imagem e de memória e as outras preferências do bot. A voz e a aparência continuam próprias.

### Irmãos conferidos

| Caminho | Apps | `toolsOff` | MCP |
| --- | --- | --- | --- |
| Pacote importado | nenhum | os do pacote | sem lista no pacote, vinham **todos os liberados**; agora nenhum |
| Backup restaurado | nenhum | os do backup | vêm **todos os liberados**; a exec-84b corrige na 2026-12-28-02 |
| Bot novo com modelo (preset) | padrão de bot novo | padrão | padrão: o modelo não descreve um bot com limites |
| Arquivo de equipe (linha de comando) | conforme o arquivo | conforme | conforme, mas em dois pedidos: cria e depois aplica |

- O pacote gravava os limites depois do primeiro salvamento; agora antes. O backup faz o mesmo e fica com a exec-84b.
- O backup não guarda o nível de aprovação, e um bot em “pedir” volta no padrão do servidor: também na 2026-12-28-02.
- **Aberto, à espera do Chefe:** o arquivo de equipe cria o bot aberto e o fecha no pedido seguinte.
- **Backup sem instruções nem restrições desde o #901:** causa na T2, porque o recorte reconhece o bot por `id` e o backup usa `key`. A correção é da exec-84b (2026-12-28-02).

### `widensConnectorScopes`

- **Onde era chamada:** em `bot-patch.ts`, até `bc48ec1c00` (2026-12-14-26). Um pedido sem sessão, vindo da própria máquina, que ampliasse os níveis de app era recusado com 409 enquanto houvesse bot trabalhando, para um bot não se ampliar sozinho.
- **Esse caminho acabou:** as rotas só aceitam sessão. O que falta é outro: ampliar o acesso de um bot a um app não pede nada além de editar o bot.
- **Onde caberia:** no `PATCH` do bot e na T3, junto da decisão sobre `connectors.manage`. Não ligada.

### Prova na tela

- Servidor isolado e Chrome, com uma pessoa que tem `bots.create` e `bots.manage`. “Duplicar” mandou um pedido só; a cópia de um bot em acesso total e computador local nasceu em “pedir” e sem computador, com as mesmas restrições, e o aviso apareceu no topo da conversa.

### Corridas anotadas

- `ChatView.automation` (“one header over a report”) e `TeamCanvas.gestures` (“ArrowLeft”) falham às vezes; a exec-86c tem o padrão.

## Pedido da 82 (exec-82d, 2026-12-28)

Falta a tela do prazo das conversas paradas, por ligação entre canal e bot (decisão do Chefe). O servidor está pronto: `GET /api/messengers` traz `links[].idleHours` (número de horas, `"never"`, ou nulo para o padrão de 168), e as operações `link_bot` e `change_link` do Studio aceitam `idleHours`. De 1 a 8.760 horas; mudar não pede confirmação. Só tem efeito com `features.singleLine` ligada.

### Pedido da 94 (exec-82d, 2026-12-28)

Emenda de ordem do Chefe: a T20 depende só do P8b da 94, e não da 94 inteira. Ela passa a incluir a conferência do modal no Chrome contra o Telegram falso, com captura. O P9 da 94, com bot real, vem depois da T20.

O mesmo vale para o WhatsApp, combinado com a exec-86c: a conferência do modal sai do P9 da 95 e vem para a T20. A T20 ganhou também o texto do convite recusado a quem nunca abriu a web.

## Religar app (2026-12-28)

- **Ruling: uma lembrança só, no próprio bot** (`connectorScopes.off`), em vez de procurar a última mudança do Studio: só o Studio gravava lá, e quem desligava pela janela não deixava nada para devolver. `changes.last` saiu.
- **Ruling: a lembrança é do servidor.** `rememberedScopes`, em `store.patchBot`, a lê do bot gravado e ignora a do pedido; a única exceção é o bot ainda sem limites, que tinha todos os apps inteiros: o que o pedido diz dele nunca é mais do que ele tinha. Virar sempre "write" ali abria a lembrança da cópia de bot (vermelho em `bot-copy.e2e`).
- **Ruling: a única conta conectada vira limite**, para uma conta ligada depois não chegar ao bot sem escolha. Custo: entrar de novo troca o id da conta, e o bot limitado fica sem ela até alguém escolher outra vez. Já era assim para todo bot limitado por conta. Aceito pelo Chefe, com a condição de a tela dizer o porquê: a janela e o Avançado dizem que a conta não está mais conectada ou entrou de novo, e a janela pede outra, no mesmo nível (`accountsGone`).
- **Ruling: conta de cada pessoa não vira limite** (`companyAccounts`): o bot a usa só com a própria pessoa.
- **Ruling: desbloquear pelo Studio um app sem lembrança** passa de leitura e escrita para só leitura, em todas as contas, e o sim diz isso. O Studio ainda não pergunta as contas: entra com a tela (T6).
- **Ruling: quem herda não lembra, quem copia lembra.** O bot que um líder cria não recebe a lembrança dele (`inherited-apps.ts`); a cópia de bot leva a da origem, como leva os outros limites.
- **Vermelho antes:** `bot-config-parity.e2e` em servidor real: Gmail só leitura e uma conta voltava "write" e sem limite.
- **Na tela:** Chrome, Composio falso. GitHub (uma conta) ligou só leitura nela; Slack (duas) não gravou nada até a escolha; desligar e ligar devolveu os dois.

- **Ruling: lembrança ilegível no disco é esquecida** (`stored-limits.ts`, regra do #941). O app volta como um que o bot nunca teve: só leitura, contas a escolher. Os apps ligados que estão legíveis ficam como estão, e a atividade registra. Sem isso, um dano na lembrança desligava todos. Provado em `stored-limits.e2e`. No Studio, ver “App sem lembrança no Studio”.

### Liberação da organização na hora do uso

- **Medido** (`unreleased-by-patch.e2e`): app e servidor MCP gravados pelo PATCH, por quem só edita o bot, e não liberados: não montam, a ponte recusa, e nada chega ao Composio. Com a liberação, a mesma chamada passa.
- **Aberto, espera o usuário:** no app já liberado, a mesma pessoa desfaz sozinha o limite posto pelo dono. Falta: em `bot-patch.ts`, sem `connectors.manage`, restringir sim e ampliar não, com a mesma checagem em `composio`, `connectorTools`, `connectorScopes` e `mcpServers`; as células da matriz; o Studio, que pergunta o mesmo.

### Aviso ao dono quando a conta troca de id (anotado, sem código)

Hoje o bot limitado a uma conta que saiu ou entrou de novo fica sem o app em silêncio: só quem abre os apps dele lê o porquê. Pelo código, sem exercitar:

- **Quem avisa:** a caixa pessoal (`server/host/person-inbox.ts`): `tellOnce` para o dono do bot, ou para quem responde pelo bot da organização, e `over` quando outra conta for escolhida. Já é usada em `messenger-host.ts`.
- **Quando:** depois que as conexões da empresa mudam e são lidas de novo (`connectionsChanged` e `verifiedConnectedServiceSlugs` em `composio.ts`; `readTeamApps` em `team-connections-host.ts`), comparando com `connectorScopes.accounts` de cada bot. A regra é a de `accountsGone`, que precisaria sair de `src/lib` para `shared`.
- **Reforço:** a recusa `reason: "account"` no uso (`server/index.ts` e `connector-gate.ts`) pega o que a leitura perder, como uma conta que saiu fora do DmzBot.
- **Cuidado:** não avisar com a lista de contas ilegível ou vazia, nem durante a reconexão, em que a conta antiga sai antes de a nova entrar.

## `team apply` cria com os limites (2026-12-28)

- **Vermelho antes** (`team-apply-groups.e2e`, servidor real): o bot nascia em acesso total, fora do grupo, sem seleção de ferramentas; com `cwd` inexistente, o segundo pedido era recusado e o bot ficava assim.
- **Ruling: tudo no `POST /api/bots`** (`settings` e `unitId`), que já aceitava os campos. Nenhuma rota mudou.
- **Superado pelo #949:** o servidor já cria bot em "Aceitar edições", e o comando manda o nível no único pedido. Antes: **Ruling: "Aceitar edições" nasce em "Pedir".** O servidor não cria bot nesse nível; o segundo pedido só sobe, e se falhar o bot fica no mais fechado.
- **Ruling: o grupo entra junto,** porque o perfil de capacidades do grupo só é aplicado na criação; antes o bot do arquivo não o recebia.
- **Não muda:** arquivo sem `approval` segue o padrão do servidor, hoje acesso total, e o arquivo não tem campo para apps nem MCP.

## Quem edita sem `connectors.manage` (2026-12-28)

- **Ruling: só a tela e o texto.** O servidor lista os apps e os servidores MCP da organização só a quem os gerencia; para os outros a recusa não é falha. A ficha (`bot-panel/pages.tsx`) e o Acesso (`AccessSection.tsx`) dizem isso uma vez, sem alerta nem “tentar de novo”.
- **Ruling: a linha “Apps” da ficha fica sem valor quando a lista não pôde ser lida,** para todos: “Nenhum ainda” seria uma afirmação sem base.
- **Não mudou:** a rota e a matriz de permissões. O que falta decidir está em “Liberação da organização na hora do uso”.

## App sem lembrança no Studio (2026-12-28)

- **Antes:** desbloquear um app de que nada se lembrava (nunca ligado, desligado antes da religação, ou lembrança perdida) dava só leitura em TODAS as contas. O bot podia ganhar conta que não tinha.
- **Ruling: volta em só leitura e em nenhuma conta.** `accounts: { app: [] }` passa a ser um limite válido: a decisão central recusa tudo, a ficha pede as contas e o cartão diz isso. Preferido a mandar a pessoa à ficha antes de desbloquear, porque vale também para quem pede sem estar no Studio e não depende da T6.
- **Exceções:** e-mail do servidor e apps que cada pessoa liga com a própria conta não têm conta da empresa a escolher; seguem sem limite. App lembrado como “em todas as contas” volta assim.
- **Leitores de lista vazia:** `proactive.ts` nomeia uma conta que não existe, para a leitura ser recusada em vez de cair na única conta; o aviso ao bot diz que ninguém escolheu.
- **Vermelho antes:** `unreleased-by-patch.e2e` em servidor real: o Studio devolvia o Slack sem limite; agora a chamada é recusada até a escolha e passa depois.
- **Na tela:** Chrome, duas contas de Slack: a ficha explica, pede as contas e grava só a escolhida.
- **Não mudou:** no Avançado, ligar um app sem lembrança pelo nível ainda o liga em todas as contas, marcadas à vista logo abaixo.

## Desfazer no Studio só devolve o que a pessoa poderia dar (2026-12-28)

- **Defeito, provado em servidor real:** outro editor desfazia o corte de app, de servidor MCP e de skill feito por quem gerencia ou por outro responsável (6 de 6), sem sim e sem ler o texto da skill.
- **Ruling: a trava fica em `server/studio/apply.ts`,** para toda família. Quem tirou app ou servidor do bot desfaz o próprio corte por 60 s, contados no servidor; depois disso, ou se foi outra pessoa, só com `connectors.manage`. Os 60 s cobrem o aviso de 10 s, que fica mais tempo sob o ponteiro.
- **Ruling: quem não é o autor não desfaz o que, feito direto, mostraria um texto para ler:** religar skill própria ou importada, e reabrir canal a desconhecidos sob um mandato.
- **Conferidos e certos:** mover, coordenar, arranjar, trabalho e pessoas do grupo, liberar recurso e pausar leem a permissão de quem desfaz, como na ação direta. O desfazer do cartão do bot já era só de quem pediu.
- **Continua livre:** desfazer o que só deu acesso, porque isso restringe.
- **Falta, com a exec-85b:** o “desbloquear” direto e o PATCH ainda deixam qualquer editor ampliar; e o piso do gerente valer para o desfazer do autor.

## Seções de acesso, memória e skills divididas (2026-12-28)

- **Para quê:** a parte de T6, T7 e T8 que tira os controles de dentro das seções, para os nós do mapa os usarem. Sem mudar comportamento.
- **Acesso:** `WorkingFolder`, `AppsCard`, `ConnectorScopesControl`, `ConnectorToolsGrants`, `McpServersCard`. **Memória:** `MemoryEditor`, `MemoryFileRows`, `MemoryJournalList`, `MemoryUpkeepCard`. **Skills:** `use-managed-skills.ts`, `SkillList`, `SkillReading`, `AddSkill`.
- **Conferido:** as linhas que saíram e as que entraram, comparadas em conjunto: só mudam as costuras (propriedades e chamadas).
- **Única diferença de execução:** a lista de apps é lida pelo cartão de apps, e não mais pela seção inteira; quem abre uma parte sem apps deixa de pedi-la.
- **Testes:** mesmas asserções. Mudam os caminhos importados e dois percursos de árvore sem renderização, que agora entram em `AppsCard` e em `SkillList`.

## T5 — moldura, item, cartão e modal (2026-12-28)

- **Trilhas** (Chefe, 2026-12-28): A = T10, T11, T12 (exec-86a); B = T6, T8, T7, T9 (exec-86b); T13–T16 em sequência. Catálogos, uma entrega por vez: o que a exec-86b tinha pronto, T5, T10, T6, T8, T11, T7, T12, T9; a tela de “restringir sim, ampliar não” entra depois da T5, conforme ficar pronta. As divisões de `AccessSection`, `MemorySection` e `SkillsSection` ficam com a exec-86b.
- **Lacuna para a T6:** o mapa não tem gesto para deixar um app fora do bot nem devolvê-lo; `set_bot_app` só existia no servidor. A peça está em `useItemChanges`.
- **Como uma família desenha o corpo:** `StudioTreeView` recebe `config` (`createStudioConfig()`) e `renderOpen(place)`. A moldura (`OpenNode`) é do mapa; a família entrega só o corpo, com `ItemRow` + `useItemChanges({ hold })`, `ReadingCard` e `NodeModal steps`. `bot` é o id do nó (`bot:led`).
- **Ruling: nada em `StudioPage.tsx`.** O plano a lista, mas a P4 deixa nó e ficha só na página de prévia até a T13. É lá que `useEscapeLayers({ ...useConfigLayers(config) })` e `useUnsavedGuard` entram na página. Se errado, custa três linhas na T13.
- **Ruling: um lugar por grupo.** `tools` toma o nó de `mcp` ou de `app`, o que vier antes, e os do mesmo grupo somem enquanto está aberto; família sem nada ganha um nó só enquanto aberta, também no simples. Com a ficha aberta as famílias do bot não são desenhadas.
- **Ruling: a folga entre colunas segue a altura do nó normal** (`gapBy` em `layout.ts`): pela do nó aberto, abrir um afastava as colunas em centenas de px.
- **Ruling: o canto do nome é o que não sai do lugar,** e o nó sobe só se cobrir o pé do mapa (minimapa e barra de mensagem) havendo espaço.
- **Ruling: a câmera segue o nó até o primeiro gesto da pessoa,** para acompanhar o conteúdo que carrega depois de abrir.
- **Ruling: Esc fecha o nó e devolve o foco** à árvore num toque só. Num passo do modal, Esc volta um passo.
- **Ruling: como resumo o corpo não fica montado;** voltam o que estava aberto, a rolagem e os rascunhos. Cartão de leitura e escolha não aplicada se perdem.
- **Rascunho:** nome do campo por `draftField(what, nome)`; é por ele que o nó da família, ou o bot quando ela não está desenhada, diz “Rascunho”.
- **`shown` da prévia** (o texto inteiro de uma skill) passou a ser desenhado, porque o sim o cobre.

## Linha de base: criar bot (2026-12-28, sem alvo escrito)

Com a VM carregada (40–48), só para comparar depois: rota com 5 bots, mediana de 113 ms; com 40, 52 ms. Tela, “New bot”: 477 e 471 ms; por modelo, 506 e 681 ms. Falta repetir com a VM livre, junto dos 251 ms de abrir um ramo com 300 nós (alvo 200, suspeita).

## Avançado: app sem lembrança (2026-12-28, exec-86b)

- **Decisão do Chefe, para qualquer pessoa:** ligar pelo nível um app de que nada se lembra o põe em nenhuma conta, e as contas são pedidas logo abaixo. Antes ele ligava em todas.
- **Sem mudança:** e-mail do servidor e app que cada pessoa liga com a própria conta, que não têm conta da empresa a escolher.
- **Consequência:** ligar o interruptor de limite tira todos os apps sem guardar o que tinham, como já fazia; ao religá-los um a um, cada um pede as contas.
- **Depois desta:** a exec-85b recusa na rota o pedido que ligaria um app assim sem dizer as contas.

## T6, primeira fatia: o que a ficha também usa (2026-12-28, exec-86b)

- **Controles de um app** (`AppLevel`, `AppAccounts`, `AppTools`) saíram das telas de hoje para arquivos próprios, sem mudar comportamento.
- **`useBotField`** (`open/use-bot-field.tsx`): grava campos de um bot pela rota dele, com Desfazer de 10 s, recusa no próprio campo e um envio por vez em cada campo. O texto digitado fica em `config.drafts` quando o servidor recusa, e também quando a pessoa digitou mais durante o envio.
- **Ruling: `manage_bot` no `can` do nó do bot.** Não é operação, como `receive_bot`. Sem isso, a tela não sabe quem gere o bot e mostraria aberto um campo que a rota recusa a quem só edita. A regra é a da rota (`bots.manage`, ou responder pelo setor do bot); o e2e compara os nove perfis com a linha da pasta na matriz. O menu e a barra de seleção não devem mostrá-la.
- **Texto falso corrigido:** com a chave geral de apps desligada, o motivo no lugar da chave dizia “Você não tem permissão para isto”. Agora diz que os apps do bot estão desligados.

## T5 — lacuna de tela achada nos roteiros: destino vazio enquanto carrega (2026-12-28)

- **Lacuna, sem correção agora (Chefe, 2026-12-28):** uma tela carregada na hora devolve `null` até o código chegar (`lazyScreen`, em `src/components/lazy-screens.tsx`). Quem toca em Automações no celular vê a área vazia, sem “carregando”, e o canto já virou “Voltar”. Se tocar nele, a lista de bots volta por cima da página, que abre por baixo sem aviso.
- **Medida:** 4,0 s do toque até o título, a 390 px; 11 a 12 s do clique até o painel do computador, dos quais 9,4 s só do código. Tudo com a VM em carga de cerca de 40 e o Vite de desenvolvimento. O número com o build e a VM livre falta; está no roteiro de medição.
- **Quem alcança:** pela rede o app só adianta essas telas 5 s depois de abrir; um toque antes disso espera.
- **Nos roteiros:** `automations-journey.ui` apertava o canto a cada volta até a página responder, e assim desfazia a própria navegação. Agora espera quando o canto já diz “Voltar”.

### Trilha A — passo pequeno em aberto: destino que carrega (Chefe, 2026-12-28)

- **Quando:** junto de um passo da trilha A que já toque `lazyScreen` ou a moldura; não na T10.
- **Critério:** em até 150 ms o destino mostra estado de carregando, e o canto não desfaz a navegação em curso.
- **Teste vermelho:** reproduz o toque duplo — tocar em Automações e, antes de a página chegar, tocar no canto.

## T6 — nós Ferramentas e Pastas (2026-12-28)

- **O que há:** `nodes/ToolsNode.tsx`, `nodes/AppModal.tsx`, `nodes/FoldersNode.tsx`, com `NodeBody` em `nodes/body.ts`. Nenhuma página os monta ainda: isso é da T13 (P4).
- **Ruling: a pasta só se edita com `manage_bot` e `bots.trust`,** como na rota. Os demais que a leem veem o caminho e o motivo. Se errado, custa um campo que o servidor recusaria.
- **Ruling: um aviso por item.** O que se faz no interruptor tira o aviso das contas, e o contrário o cobre.
- **Achado no Chrome, corrigido (85):** o servidor não avisava o mapa quando só `connectorScopes` mudava; o app religado seguia “Bloqueado aqui” até outra escrita. O campo faltava em `OF_BOT` (`server/studio/live.ts`).
- **Achado no Chrome, corrigido:** lista de MCP, limites de app, pasta e comandos sempre permitidos limpos no servidor continuavam na tela, porque o quadro os omite e a fusão guardava o valor velho (`src/lib/bot-config-seen.ts`).
- **Sem vermelho prévio:** os testes dos nós nasceram junto com o código. As duas correções acima tiveram vermelho antes; o aviso único por item, não.
- **Provado no Chrome** (servidor real, motor e Composio falsos, página ligada só para a prova): dono e pessoa dona do bot sem permissões; inglês e português. **Não provado:** largura de celular, onde a abertura cai na conversa, sem mapa; ver na T13.
- **Falta, com a regra “restringir sim, ampliar não”:** para quem não gere conexões o nó ainda oferece “Usar todos” e “Leitura e escrita”. Entra com a ficha, depois de `GET /api/bots/:id/resources`.
- **Dívidas da T6, a pagar na T13** (Chefe, 2026-12-28): prova dos nós em largura de celular; e retirar as proteções principais dos nós uma a uma, conferindo que os testes pegam.
- **Trava da T13:** nenhuma página abre os nós antes de a ficha “restringir sim, ampliar não” tirar “Usar todos” e “Leitura e escrita” de quem não tem `connectors.manage`.

## T8 — nó Skills (2026-12-28, exec-86b)

- **O que há:** `nodes/SkillsNode.tsx`, `SkillCard.tsx`, `AddSkillModal.tsx` e `use-wide-skill.ts` (o que passa do bot aberto). Nenhuma página o monta até a T13.
- **Ruling: duas chaves, uma por item.** A chave é deste bot (`set_bot_skill`) sempre que o servidor a oferece. É a da biblioteca, que muda todos os bots, só na skill dada a este bot ou quando a biblioteca a tem desligada: ali a do bot não faria nada. O item diz qual é, e sem `server.manage` mostra o motivo. A do setor ou de todos os bots se desliga para todos pelo menu. Se errado, o alcance dito no item engana.
- **Ruling: desfazer o desligamento da biblioteca só se ela não alcança mais ninguém e o texto é o mesmo.** Se mais bots a têm, passou a ser de todos ou o texto mudou, não grava e diz. A conferência é do servidor, na mesma etapa da gravação (seção seguinte).
- **Ruling: ligar relê antes de gravar.** Se alcança mais bots ou o texto mudou desde a prévia, pergunta de novo.
- **Ruling: o “Ligar” do cartão de leitura abre a pergunta no item,** onde o sim cobre o texto mostrado; não há segundo caminho para ligar.
- **Remover:** a pergunta de hoje, num só lugar (`skillRemoval`), usado também pela tela de Skills. “Remover de todos os bots” da importada passa a existir com a pasta de origem ainda lá, para `bots.manage`, que a rota já aceitava.
- **“Usar em todos os bots”** não tem Desfazer no nó; a prévia diz isso.
- **Peças comuns tocadas:** `ItemRow` ganha `label` e `menu`; `InlinePreview` volta à vista quando o texto chega (achado no Chrome: “Aplicar” ficava escondido).
- **Testes:** vermelho antes nos 22 primeiros, contra um componente vazio. As 15 proteções principais foram retiradas uma a uma: 12 pegas de início, e as 3 que passaram ganharam teste.
- **Provado no Chrome:** quem gere o servidor e pessoa dona do bot sem permissões; inglês e português. **Não provado:** celular; importação por endereço no servidor real (no teste, resposta falsa); importada, nativa, de projeto e do setor na tela.

## Biblioteca: conferir ao gravar (2026-12-28, exec-86b)

- **Pedido do Chefe:** a janela entre conferir e gravar, no desfazer da biblioteca, é a mesma classe do desfazer que não conferia o autor.
- **Como ficou:** `PATCH /api/skills-library/:name` com `enabled: true` aceita `seen` `{ stamp, everyBot, groups, bots }` e recusa com 409 (`serverError.skill.changedSince`) se os arquivos são outros ou se ela alcança alguém que não alcançava. Alcançar menos passa. `GET /api/skills-library/:name` passa a trazer `stamp`. Sem espera entre a conferência e a gravação.
- **`seen` com qualquer outro pedido é 400:** aceitar e não conferir enganaria quem o manda.
- **Vale também para o “Ligar” do nó,** não só para o desfazer.
- **Fora daqui:** as telas de hoje (Skills do bot e Configurações) ligam sem mandar `seen`, como antes. O nó as substitui na ficha; Configurações continua.
- **Mutação:** as quatro conferências e o 400 retirados um a um; os cinco pegos.

## T10 — ficha: casca, quem é, como trabalha (2026-12-28, exec-86a)

- **Onde:** `src/components/studio/card/`. Só na página de prévia até a T13 (P4), com `?as=owner|editor|viewer|manager`.
- **Ruling: um adaptador só.** Dentro da ficha, a loja que as peças reaproveitadas leem manda `updateBot` e `setModel` deste bot por `useBotField`. Assim elas ganham Desfazer e recusa na própria linha sem mudar nas telas de hoje. Custo se errado: campo novo de peça reaproveitada precisa entrar em `FIELDS` de `card-hold.tsx`; fora dela, segue pela loja, como hoje.
- **Ruling: modelo pela ficha muda só o padrão do bot.** A conversa que tem modelo próprio fica com ele (`keepThreadModels`). Custo se errado: uma linha em `card-hold.tsx`.
- **Ruling: quem configura (dono ou quem gere) se sabe pela lista da equipe.** A cópia do bot não distingue dono de quem edita. Até a lista chegar, resumo, histórico e prévia não são pedidos, para não haver 403.
- **Ruling: instruções gravam ao salvar, não a cada tecla.** O texto espera como rascunho, inclusive acima do limite. Se as instruções salvas mudaram enquanto a pessoa escrevia, o modal avisa.
- **“O que falta”** leva também ao que espera um sim, para quem conversa com o bot.
- **Corrigido na peça:** `PackageProvenance` pedia a biblioteca da organização a quem o servidor recusa; agora só pede quem gere o servidor.
- **Corrigido na loja:** conferência, modelo de imagem e cache limpos no servidor saíam do quadro e continuavam na tela; a chave ficaria ligada depois de desligar. É o caso que a T6 achou nas listas, em campos que todos veem.
- **Esc num campo aberto** segue a ordem da spec: fecha o nó, e o rascunho espera.
- **A 390 px** o nó passa da borda no mapa da prévia. No celular a ficha é página cheia (T14).

### T10, condição do Chefe sobre o modelo (2026-12-28)

- **Sem linha única:** a ficha diz junto do campo quantas conversas usam outro modelo, com “trocar também”. Já existia pela peça de hoje; ganhou teste.
- **Ruling: com `features.singleLine` ligada, o modelo da ficha vale também para a linha da pessoa** (`mainThreadId`), mesmo que ela tivesse modelo próprio ou que outra conversa esteja aberta. Quem não lê as conversas muda só o padrão. Teste contra rota falsa; a linha voltar a seguir o bot foi lido em `bot-patch.ts`, não exercitado num servidor.
- **Desfazer devolve também o modelo próprio que a linha tinha** (pedido do Chefe, feito na T11), com uma segunda gravação na conversa. Se ela falhar, a ficha diz. Efeito colateral: para quem gere o bot, essa rota faz do modelo devolvido também o das próximas conversas (`newThreadModel`).
- **Corrigido:** `keepThreadModels` ia como se fosse campo do bot e entrava na comparação do Desfazer. Agora vai à parte (`along`, em `useBotField`).

## T11 — ficha: onde trabalha, o que faz sozinho, voz (2026-12-28, exec-86a)

- **Onde:** `WhereBlock`, `AloneBlock` (com `ApprovalRows` e `VaultRow`) e `VoiceBlock`, em `src/components/studio/card/`. Só na prévia até a T13.
- **Corrigido na matriz e na spec:** “Enviar em seu nome” é `outbound`, que só quem gere o bot muda; a matriz conferia outro campo. Confirmado pelo Chefe. No servidor real, o dono que não gere recebe 403; na ficha ele vê a linha sem botão.
- **Prévia e sim:** nível de aprovação mais livre, “Enviar sem perguntar”, ligar capacidade num perfil e restaurar o perfil. O contrário vale na hora.
- **Ruling: restringir a aprovação alcança todas as conversas, e o Desfazer só o bot.** Outra conversa podia já ser mais restrita; devolver a todas abriria essa também. A ficha diz isso ao salvar. Desfazer uma ampliação para acesso total volta todas ao nível anterior do bot. Custo se errado: `undoAlong` em `ApprovalRows.tsx`.
- **Ruling: sem Desfazer onde o servidor o recusaria.** Sair de acesso total ou de regra própria, e tirar uma ferramenta de “sempre permitidas”, sem `bots.trust`.
- **Ruling: quem só edita o bot vê e muda as capacidades**, sem os números de uso e sem a chave de memória, que a rota lhe recusa. A matriz separa ver (dono e quem gere) de mudar (também quem edita).
- **Limite conhecido:** a rota não limpa `outbound`. O Desfazer grava por extenso a política que valia; se depois o bot ganhar acesso total, os envios continuam seguindo essa regra.
- **Durante o turno:** navegador e provedor de nuvem ficam travados e dizem por quê.
- **Cofre:** o valor nunca vai ao DOM (testado com valor plantado na resposta). Apagar é um passo do mesmo modal. Guardar e alterar segredo só aparece a quem gere o servidor, também na tela de hoje.
- **Muda também nas telas de hoje:** chave do navegador travada durante o turno; sites com sessão só pedidos por quem gere conexões e servidor; edição dos arquivos da equipe, velocidade e nota de voz em toda resposta limpas no servidor deixam de ficar na tela; linhas do painel alinhadas em RTL.
- **Vermelho antes:** 48 dos 84 testes da ficha; na loja, os 2 dos campos limpos.
- **Provado no Chrome:** quem gere, dono e quem só vê; Marinho e Marfim; 1440 e 1024; RTL. **Não provado, fica para a T14:** ficha com servidor real, só teclado, movimento reduzido, 390 px.

### T11, intermitente anotado (2026-12-28, exec-86a)

- `scripts/testing/get-side-effect-ratchet.test.ts` falhou uma vez em `6bf8e8aa59`, em 2026-12-28 por volta das 17h30, com a VM em carga acima de 40: `GET wrote: /api/bot-defaults -> a file`. Passou na rodada anterior e em três repetições sozinho. Causa não achada; a T11 não muda código do servidor. Se voltar, guardar qual arquivo foi gravado (Chefe).

## T12 — ficha: quem usa, de fora para dentro, o que fez (2026-12-28, exec-86a)

- **Onde:** `WhoUsesBlock`, `OutsideBlock` e `DoneBlock`, em `src/components/studio/card/`. Só na prévia até a T13. `BotCard` passa a exigir `hold`, que segura a leitura do mapa enquanto uma mudança de setor espera o sim.
- **Prévia e sim:** dar mais acesso (a uma pessoa ou a todos), novo operador, mudar de setor e abrir aos subsetores (as duas últimas com a prévia do servidor, da 86). Tirar acesso e tirar operador valem na hora, com Desfazer.
- **Ruling: a lista de acesso e a de operadores vão inteiras, mas montadas sobre o que há no servidor na hora de gravar.** Com a prévia esperando, outra pessoa podia tirar alguém e o “Aplicar” o devolveria. Entre a leitura e a gravação continua havendo um instante descoberto, como em todo campo da ficha. Custo se errado: `keep`, em `WhoUsesBlock.tsx`. A tela de acesso de hoje continua gravando sobre o que ela mostra.
- **Ruling: quem edita e não gere bots lê quem usa**, só com quem recebeu acesso e o nível de todos. É a matriz (ver: quem edita; mudar: `bots.manage`).
- **Ruling: sem webhook, sem linha.** Webhook se cria nas automações; aqui a linha só lista os do bot, ou a falha de leitura. O servidor já filtra a lista por pessoa.
- **Entregas:** no cartão de leitura, só de webhook que a pessoa vê inteiro (`contentHidden` as esconde). O interruptor aparece a quem edita com `webhooks.create`; a recusa do servidor aparece no próprio webhook.
- **Chave da API:** só no estado da janela; fechar a tira do DOM (testado com chave plantada). Trocar confirma na própria janela.
- **“Não compartilhados”:** a regra da T1 é a da biblioteca de hoje: só o que saiu das conversas que a pessoa recebe. A linha mostra os três mais novos entre páginas, apps e arquivos compartilhados; os não compartilhados não têm data comum e ficam na janela, marcados.
- **“De todos os bots”** é o filtro da mesma janela, nos dois modos.
- **Histórico:** a volta das instruções é um passo da janela, e a recusa aparece nela, não no aviso da página.
- **Peças comuns mexidas, sem mudar a tela de hoje:** `PersonAccessSection` (`taker`), `OperatorsList` e `BotLibraries`/`LibraryFilter` extraídas, `BotApiCard` (`titled`), `useBotHistory` (`onRefused`), `useBotField` (`write`), `useStudioChanges` (`move`).
- **Vermelho antes:** 35 testes da ficha pelas linhas que não existiam (outros 3 caíram por defeito do meu mock, corrigido) e, depois, o da lista antiga gravada.

## T7 — nó Memória (2026-12-29, exec-86b)

- **O que há:** `nodes/MemoryNode.tsx`, `MemoryEditor.tsx` (cartão e janela), `MemoryChanges.tsx`, `MemoryUpkeep.tsx` e `memory-files.ts`. Nenhuma página o monta até a T13. Impacto visual proposto: D2.
- **Para a T13:** `NodeBody.chatOpen` diz que a conversa deste bot está aberta ao lado. Sem ele, as notas da conversa não aparecem.
- **Ruling: o nó lê os arquivos pela rota da memória, não pela leitura do Studio.** A do Studio não traz diário, tamanho nem data. Custo se errado: um pedido a mais ao abrir.
- **Ruling: o rascunho guarda a versão sobre a qual foi escrito.** O conflito aparece ao salvar, ao reabrir a janela e no fim de um turno. “Recarregar” guarda o texto da pessoa como rascunho à parte até ela dispensar, mesmo com a janela fechada. Na tela de hoje ele some ao fechar.
- **Ruling: as notas da conversa abrem no mesmo cartão e janela.** O campo de hoje grava sozinho e, se o bot escreveu antes, troca o texto da pessoa pelo dele; aqui ela escolhe. Custo se errado: um clique a mais.
- **Ruling: sem “abrir no Obsidian” e “abrir na pasta”.** A rota responde 403 a todos neste servidor. O nó mostra o caminho, com copiar. Custo se errado: duas ações de menu.
- **Ruling: tópico novo que já existe abre o que existe,** sem modelo por cima.
- **Ruling: a manutenção fica no topo, recolhida, e a capacidade em uma linha.** No Chrome, abertas, elas escondiam os arquivos. O aviso de bot pesado fica à vista. Custo se errado: um clique para chegar à manutenção.
- **Peças separadas da tela de hoje, sem mudar comportamento:** `LendingReviewNotice`, `topicTemplate` (em `lib/memory.ts`).
- **Testes:** vermelho antes em 39 dos 40 primeiros. 23 proteções retiradas uma a uma: 17 pegas de início; cinco ganharam teste e a sexta era código sem efeito, retirado.
- **Defeito achado assim:** fechar a janela durante o “Salvar” e reabri-la fazia a resposta fechar a nova e acusar conflito com o próprio texto. Corrigido, com teste.
- **Rascunho das notas (condição do Chefe):** aparece mesmo com a conversa fechada, e o de outra conversa vem com o título dela. A rota já recusa com 409 por `expectedHash`. Vermelho antes: 2 testes.

## Nó Ferramentas: restringir sim, ampliar não (2026-12-29, exec-86b)

- **De onde vem o que a pessoa vê:** sem `connectors.manage`, a lista de apps é recusada. Nível e contas vêm de `GET /api/bots/:id/resources`, que só nomeia as contas que o bot usa; o Email vem da rota própria.
- **Ruling: primeiro limite num bot sem limites leva todos os apps que essa leitura diz, mais o Email,** como faz `set_bot_app`. Resposta sem nenhum app pode ser falha de leitura: aí o Email não se limita, para não tirar os outros. Custo se errado: `known` em `AppModal.tsx`.
- **Ruling: sem “Desfazer” no que passa pela rota do bot.** O PATCH recusa a volta a quem não gerencia as conexões. Por isso desligar todos os apps pergunta antes. Desligar um app ou servidor segue com “Desfazer”, pela operação do Studio.
- **Ruling: a última conta e a última ferramenta não se desmarcam.** Nenhuma é o app desligado, que tem chave própria.
- **Ruling: ferramentas só se tiram de uma lista que já existe.** Sem lista, a pessoa não recebe os nomes das ferramentas.
- **Testes:** vermelho antes em 10 dos 11 novos. 24 proteções retiradas uma a uma: 20 pegas de início; três ganharam teste e uma, sem efeito, saiu.

## Antes da T13: destinos, busca e “Conversas” (2026-12-29, exec-86a)

- **Destinos e busca:** `lib/studio/config/targets.ts` e `find-setting.ts`, ainda sem tela. As 17 seções e todas as páginas de `PageId` têm destino, com teste.
- **Ruling: `configTarget` não devolve o bot,** ao contrário do plano: quem abre já sabe qual é, e a função não o recebe. Se errado, custa um parâmetro.
- **Ruling: “Celular Android” cai em “Onde trabalha”.** A página não tem controle próprio hoje (`phoneApps` não é gravado por rota nenhuma).
- **Falha minha nas T10 a T12:** a ficha não tinha “Conversas”, que a spec pede. O teste da matriz lia a spec só até a seção 17, e a linha está em “Só no painel simples”. Agora ele lê também essa tabela.
- **Spec × matriz, linha a linha:** as 98 linhas das seções 1 a 17 são iguais. Das 6 de “Só no painel simples”, só “Conversas” faltava na ficha.
- **`tasks` na lista de bots não prova quem lê conversa:** vem para todos. A linha é provada por `GET /api/threads/:id/messages`.

## T9 — nós Rotinas e Ligações (2026-12-29, exec-86a)

- **Rotinas, feito:** `RoutinesNode`, `RoutineCard`, `use-routine-switch`. A lista vem da loja, que já traz o que o servidor deixa a pessoa ver, e não dos itens da leitura do Studio.
- **Linha comum:** `open/NodeRow.tsx` sai de `ItemRow`, porque rotina e ligação não têm `can` nem origem na leitura.
- **Ruling: a rotina abre primeiro para ler, e “Editar” sai do cartão,** como memória e skills. As execuções ficam no mesmo cartão. Se errado, custa um toque a mais para editar.
- **Ruling: sem mandato, quem responde pela rotina escolhe no diálogo de hoje, e ela liga em seguida,** sem segunda prévia: a escolha acabou de ser feita. Com mandato, a prévia mostra o que ela pode fazer.
- **De outra pessoa,** a prévia diz quem responde e não supõe o que a rotina pode fazer.
- **Provado retirando:** oito proteções, cada uma com teste que falha sem ela.
- **Ligações, feito:** `LinksNode` e `LinkModal`. Limites, arquivos, trocas, histórico e desfazer são passos de uma janela só; o conteúdo saiu dos diálogos de hoje (`LinkDialogs`), que continuam iguais.
- **Ruling: pausar vale na hora, com desfazer; retomar, aceitar e aprovar mostram antes o que a ligação permite.** É a regra dos outros nós: tirar é imediato, dar é conferido. Se errado, custa um toque a mais.
- **Ruling: limites recusados deixam a janela aberta com o que foi marcado,** e o erro aparece nela. No diálogo de hoje a janela já fechou quando o erro chega.
- **Provado retirando:** nove proteções.
- **Aceite novo da T13 (exec-86b, pelo Chefe):** percurso no navegador de “restringir sim, ampliar não” no nó Ferramentas, junto da troca de tela.
- **Impacto visual: D2.** Os dois nós compõem peças que já existem: moldura do nó, linha (`NodeRow`), prévia, aviso, cartão de leitura e janela com passos. Nenhum componente novo.
- **Visto no Chrome, na prévia:** lista, prévia de ligar, cartão com execuções, editor, prévia de aceitar, janela da ligação, limites e “Quem pode pedir”; Midnight e Daylight, 1440 e 390 px. As fotos acharam o título repetido na janela “Quem pode pedir”, corrigido com teste.
- **Prévia:** `?fails=links` faz um nó falhar; antes era o próprio nó Ligações.
- **Pendência da T15 (exec-88, pelo Chefe):** o aviso “Sem bot de recurso”, em `src/components/studio/AssemblyNote.tsx` (Entrega B da 88), ainda não leva a lugar nenhum. Quando o controle do bot de recurso entrar na tela, o aviso ganha o destino.

## “Novo bot com limites…” (2026-12-29, exec-86b)

- **Ruling: a entrada aparece a quem tem `bots.create` e não tem `bots.manage`.** Quem gerencia bots muda tudo depois, e o aviso da janela seria falso para essa pessoa. Custo se errado: uma condição em `NewBotItems.tsx` e outro aviso.
- **Contrato:** `GET /api/new-bot` passa a dizer `personApps` (só nomes) e `engine`. Sem o primeiro, limitar um app tiraria o Gmail, como na 2026-12-29-02; sem o segundo, a janela ofereceria um nível que o motor não tem.
- **Ruling: a lista enviada tem só o que a janela mostra.** App ou servidor do padrão que a pessoa não pode ver sai quando ela limita algum. Fica mais fechado, nunca mais aberto. Custo se errado: um administrador religa.
- **Ruling: app pessoal e Email aparecem mesmo sem conta conectada.** A conta pode vir depois, e aí só um administrador mudaria o limite.
- **Ruling: contas de um app não se escolhem aqui;** as que o padrão limita são mantidas. Depois de criado, o nó Ferramentas as restringe. Custo se errado: um campo a mais por app.
- **Recusa:** a janela fica aberta com o motivo, relê o padrão e mantém as escolhas. Enquanto cria, não fecha. O limite de bots tem aviso próprio.
- **Sem lugar para perguntar, nenhum bot:** nunca um aberto no lugar do pedido.
- **Testes:** vermelho antes no servidor real (2), na tela (24) e no Chrome (nomes de app cortados a 390 px em português). 28 proteções retiradas uma a uma: 26 pegas de início; as outras duas se cobriam, e o teste passou a separá-las.

## T19 — nó de canal e ligação (exec-86b, 2026-12-29)

- Componentes novos em `src/components/studio/channels/`; `ChannelOperation` em `src/lib/studio/change-api.ts`; 34 testes em `channels.dom.test.ts`.
- **Provado retirando:** 19 proteções (permissões todas enviadas, aviso da regra de início, sem chave no que o tipo não cumpre e para quem só vê, mandato obrigatório, canal próprio sem desconhecidos, horas fora do limite, quem assume, ações só a quem pode, leitura que não tem o canal, família e regra só do que a leitura traz).
- **Vermelho antes:** não foi lido; o teste foi escrito antes e rodou só depois do código.
- **Não cumprido:** a spec pede “quem conectou” no nó, e a leitura não diz.
- **Espera:** T13 para abrir os nós; a conferência no Chrome vem com ela.
## T17 e T18 (exec-81b)

- **Impacto visual: D2** (aprovado pelo Chefe em 29/12). Quadro e lista compõem peças que já existem: cartão, `Segmented`, `ShowMoreRow`, `ConfirmDialog`.
- **Emenda ao plano, T18, aprovada pelo Chefe por delegação (revisável):** `LineDetail` ganha `can: LineActionName[]`. Uma fonte só (`judge` em `server/work-lines/actions.ts`, a mesma da ação), sem gravar auditoria. Paridade por leitor, ação e estado em `server/work-lines/can.test.ts`.
- **Provado retirando:** com a regra de acesso afrouxada cai o teste do que cada um pode; com o `can` inflado caem os 31 de paridade.
## T13, parte 1 — chegada do link e busca (2026-12-29, exec-86a)

- **Duas partes:** esta não troca porta nenhuma; a janela de hoje continua sendo a única (P4). A troca vem depois da correção da exec-86b no nó Ferramentas.
- **Chegada:** `goToConfig` abre o nó ou a ficha e guarda o pedido em `asks`; `open/use-landing.ts` leva à linha, com o foco no controle, e abre a janela dela quando o destino pede. Espera a linha que carrega depois, e desiste quando a pessoa age.
- **Ruling: linha que a pessoa não vê deixa o foco no nó, sem aviso.** É o que o plano pede: não dizer que a linha existe.
- **Busca:** com um bot em foco, até cinco configurações dele vêm antes dos lugares, com “Configuração de {bot}”. Os apps só são pedidos quando há texto.
- **Ruling: configurações antes dos lugares, no máximo cinco.** O plano só pede que “voz” leve ao campo. Se errado, custa trocar a ordem.
- **Busca × ficha, por perfil:** teste nos dois sentidos, para os nove perfis. Achou que a busca oferecia ao DmzBot pessoal linhas que a ficha dele não tem, e “Operadores” onde o bot não os aceita. Corrigido. Ficam fora da conferência oito linhas que dependem de haver outra coisa (`DEPENDS`, no teste).
- **Provado retirando:** 18 barreiras. Cinco passaram de início e ganharam teste. O teste da busca foi escrito junto com o código, sem vermelho antes; a retirada compensa.
- **Visto no Chrome, na prévia (1440 e 390 px, Midnight e Daylight):** três defeitos que os testes não viam, corrigidos: linhas do mapa por cima da lista da busca (também na página de hoje), ficha encostada na borda ao vir de longe, última linha cortada ao crescer. A lista por cima do mapa não tem teste automático.
- **Falta (parte 2):** subir `config` para `StudioPage`, trocar as portas com um caso por chamador, F2, “Configurar”, nome no chat, “Voltar à conversa”, link para bot que a pessoa não vê, textos do servidor, e os aceites no navegador.
- **Para a T15 (exec-88, pelo Chefe, 2026-12-29; T8 dela ainda fora da main):** no Studio, tirar o coordenador e mudar o bot de recurso ou os tipos de trabalho do grupo pedem prévia. `set_group_work` sem a marca responde 409 com a prévia. O controle do setor tem de mostrar a prévia e mandar a marca.

## T13, parte 2 — troca de tela (2026-12-29, exec-86a)

- **A porta:** `openBotSettings` continua sendo a única e passa a deixar um pedido na loja (`configAsk`, ação `configure`). A moldura traz o mapa para a vista (`mapOver`) e `use-config-ask.ts` leva ao campo. `one-door.test.ts` recusa quem abrir a janela de antes por fora dela.
- **A janela de antes não é mais desenhada** por `App.tsx`; os arquivos ficam até a T16. `toggleSettings` e `settingsOpen` também: reverter este passo devolve a janela.
- **Configurar outro bot não troca mais a conversa.** Antes, “Editar perfil” e “Todas as configurações de voz” abriam primeiro o chat do bot.
- **Onde os dois não cabem,** o mapa vem por cima da conversa, que fica montada, escondida e fora do alcance do teclado, com “Voltar à conversa”. Abrir qualquer conversa também a traz de volta.
- **Bot que ainda não veio na leitura:** lê de novo e espera até 5 s. Bot que a pessoa não vê: não abre nada e diz.
- **Achado: o “⋯” da conversa não existia no modo Simples largo;** ficava só no painel que saiu. A spec (“Só no painel simples”) diz que buscar, começar de novo, copiar, baixar e atividade continuam no “⋯” do chat. Agora ele aparece nos dois modos.
- **Ruling: textos do servidor.** “Nas configurações do bot” continua certo. Mudam só os que citavam um lugar que não existe mais: Acesso (agora Ferramentas, Capacidades ou Sempre permitidas) e “Apps que ele pode usar” (Ferramentas). O passeio do modo Simples também.
- **Fica para a T16:** `aria-expanded` do nome do bot no chat, que lê `settingsOpen` e agora é sempre falso.
- **Roteiros de navegador que abriam a janela de antes, adaptados:** `bot-tools-ui`, `team-canvas-ui`, `usage-details-ui`, `trust-controls-ui`, `thinking-timer-ui`. Novo: `studio-config-ui`.

### Achados do roteiro novo (2026-12-29)

- **Configurar antes de o mapa carregar** mostrava o mapa inteiro: a chegada pendente do “ver tudo” cancelava a viagem até a ficha. Quem abre algo agora desiste da chegada anterior (`giveUp`, em `use-tree-keys`). Teste vermelho antes.
- **Conversa usada ao lado do mapa** continuava marcada como coberta depois de configurar: ao estreitar a janela, o mapa a tapava. Ponteiro ou tecla na conversa a devolve; foco movido por programa não conta. Teste vermelho antes.
- **Ordem do Chefe (2026-12-29):** o typecheck inteiro não roda mais na VM; roda na ponta do Actions.

## T13 — quem só edita e os recursos retidos (2026-12-29, decisão do Chefe, revisável)

Achado da T13: a ficha e os nós retêm os recursos do bot de quem tem acesso "edit" sem ser dono, sem gerir e sem `bots.manage`.
Sonda em servidor real (essa pessoa): 403 em `/api/bots/:id/resources`, `/skills`, `/memory`, `/capabilities`, `/overview` (`bots.manage`), `/api/connectors` e `/api/mcp/servers` (`connectors.manage`); `/api/config` sem `mcpServers`. O registro do bot lhe entrega `cwd`, `mcpServers`, `connectorScopes`; a tela anterior só mostrava a pasta.
Ruling: a opção (a) (abrir os itens no Studio) fica sem efeito; `items.ts` e as rotas não mudam; a ficha ganha a linha da pasta, só de leitura, quando os recursos estão retidos — daria mais do que antes em qualquer outra família — custo se errado: quem só edita não vê apps nem servidores que a matriz (linhas 313-314) prometia; spec emendada.
Já existia e não foi mexido: essa pessoa consegue `PATCH mcpServers: []` (200) — restringir sim.
## “Novo bot com limites…” (2026-12-29, exec-86b)

- **Ruling: a entrada aparece a quem tem `bots.create` e não tem `bots.manage`.** Quem gerencia bots muda tudo depois, e o aviso da janela seria falso para essa pessoa. Custo se errado: uma condição em `NewBotItems.tsx` e outro aviso.
- **Contrato:** `GET /api/new-bot` passa a dizer `personApps` (só nomes) e `engine`. Sem o primeiro, limitar um app tiraria o Gmail, como na 2026-12-29-02; sem o segundo, a janela ofereceria um nível que o motor não tem.
- **Ruling: a lista enviada tem só o que a janela mostra.** App ou servidor do padrão que a pessoa não pode ver sai quando ela limita algum. Fica mais fechado, nunca mais aberto. Custo se errado: um administrador religa.
- **Ruling: app pessoal e Email aparecem mesmo sem conta conectada.** A conta pode vir depois, e aí só um administrador mudaria o limite.
- **Ruling: contas de um app não se escolhem aqui;** as que o padrão limita são mantidas. Depois de criado, o nó Ferramentas as restringe. Custo se errado: um campo a mais por app.
- **Recusa:** a janela fica aberta com o motivo, relê o padrão e mantém as escolhas. Enquanto cria, não fecha. O limite de bots tem aviso próprio.
- **Sem lugar para perguntar, nenhum bot:** nunca um aberto no lugar do pedido.
- **Testes:** vermelho antes no servidor real (2), na tela (24) e no Chrome (nomes de app cortados a 390 px em português). 28 proteções retiradas uma a uma: 26 pegas de início; as outras duas se cobriam, e o teste passou a separá-las.

## T13 — a ponta t87t13 e a porta direta de conceder ferramenta (2026-12-29, exec-86a)

- **Ponta vermelha em oito casos.** Causas: a janela antiga saiu da varredura de pré-carga com a chamada esquecida no `ChatHeadPill`; testes e roteiros ainda procuravam a janela e o painel antigos; a guarda de idioma listava como pendente o `StudioTreeView`, que a branch já tinha consertado.
- **Perda que o roteiro do Studio acusou:** com o nó Ferramentas abrindo no lugar, o item do bot deixou de ser desenhado, e com ele o “Conceder a…” e o arrasto da 88. A busca ainda chegava ao item, mas não é porta direta.
- **Ruling do Chefe:** cada linha do nó ganha “Conceder a…” (mesmo menu e mesma prévia do item no mapa) e é arrastável dali; mesma permissão; botão em linha própria, longe do interruptor. Sem protótipo: interação já aprovada em lugar novo; capturas vão ao usuário no lote.
- **Como:** `open/give.ts` leva do mapa ao nó o lugar do item (`movingOf`) e o menu; soltar sobre o nó aberto não concede nada.
- **Reservas na ficha:** o editor é o do painel simples (`BackupAis`); o texto do editor antigo (“Work that may have run is not replayed… charges may apply”) não aparece na ficha. Para a T16, antes de apagar o `FallbackChain`: confirmar que o texto pode sair.
- **Para a T16:** `preloadOverNetwork` e a exportação `BotSettingsDialog` de `lazy-screens` ficaram sem uso no produto.

- **Ponta t87t13b vermelha em um caso** (`studio-ui`): a linha do servidor “agenda” não apareceu no nó Ferramentas aberto em 15 s. Não reproduzido na VM; a causa na ponta segue sem prova. O roteiro girava a roda enquanto a linha não existia, o que corta a animação do nó: agora espera a linha até 60 s sem tocar no mapa e, se faltar, imprime o conteúdo do nó. A 1440 o setor de destino fica acima do mapa assentado, e o roteiro o traz pela roda antes de arrastar. Três rodadas verdes.

## T14 — celular (exec-86a, 2026-12-30)

- `card/BotCardPage.tsx`: abaixo de 768 px, o que está aberto no mapa vira página cheia; no mapa não há nó flutuante, e o pedido de configurar não troca a lista pelo mapa. A família é uma linha que abre na própria página, uma por vez.
- `lib/phone-layers.ts`: o voltar do aparelho fecha um nível por vez (janela, cartão de leitura, família, página) e só então sai da tela; quem veio da conversa volta a ela.
- A janela do nó (`NodeModal`) já era de tela cheia abaixo de 640 px; o cartão de leitura ocupa a página.
- A lista (`StudioList`) não mudou: a página vai por cima da lista e do mapa.
- **Provado no Chrome a 390 px** (`studio-config-ui`): a ficha só por teclado, com movimento reduzido e sem nada além da borda; o voltar por nível. Não provado: teclado virtual sobre o campo em edição e girar o aparelho.

## T19 — nó de canal e ligação (exec-86b, 2026-12-29)

- Componentes novos em `src/components/studio/channels/`; `ChannelOperation` em `src/lib/studio/change-api.ts`; 34 testes em `channels.dom.test.ts`.
- **Provado retirando:** 19 proteções (permissões todas enviadas, aviso da regra de início, sem chave no que o tipo não cumpre e para quem só vê, mandato obrigatório, canal próprio sem desconhecidos, horas fora do limite, quem assume, ações só a quem pode, leitura que não tem o canal, família e regra só do que a leitura traz).
- **Vermelho antes:** não foi lido; o teste foi escrito antes e rodou só depois do código.
- **“Quem conectou”** (a spec pede): não saiu na T19; entregue à parte, na seção “Quem conectou” abaixo.
- **Espera:** T13 para abrir os nós; a conferência no Chrome vem com ela.

## T20 — conexão, contatos e conversa de teste (exec-86b, 2026-12-29, em parte)

- Componentes em `src/components/studio/channels/`: `LinkMine`, `ContactsModal`, `ConnectModal`, `TestChat`, abertos pelo `ChannelNode`.
- **Vermelho antes:** em `ConnectModal`, `TestChat` e na ligação ao nó não foi lido; teste e código nasceram juntos. A prova é por retirada: segredo não esvaziado, segredo como texto, campos para quem não administra, recomeçar conta banida, teste em serviço real, botões de conectar e de teste para todos; as sete caíram.
- **Falta:** criar canal pelo modal (tipo e lugar; sem quem o abra até a T15), desconectar, capturas no Chrome contra Telegram e WhatsApp falsos.

## T20b — o grupo do mensageiro no mapa (exec-86b, 2026-12-30)

- Protótipo liberado pelo Chefe (6c9b4725a0). `channels/{GroupNode,GroupDecisionModal,FindGroups}.tsx`; a lista de grupos fica dentro do nó do canal, e o grupo aberto toma o lugar do nó, como a ligação bot × canal. `families.ts` e `StudioTreeView` não mudam.
- `WHOLE_READS` em `shared/messengers.ts` diz a servidor e tela que Acompanha e Atua ainda não existem.
- **Vermelho antes:** `groups.dom.test.ts` rodou vermelho (11 de 12) antes dos componentes. Por retirada: ver só quem administra, procurar sem conexão, parar sem o sim, tirar com o canal caído, listas com bots fora de vista, modo indisponível, bot barrado, nome como marcação; todas caíram.
- **Pergunta aberta ao usuário:** a spec da 96 diz que o responsável do setor vê os grupos; o servidor só os manda a quem administra, e vale o que mostra menos.
- **Falta:** a tela não sabe se o serviço lista grupos (mostra a recusa do servidor); capturas na tela real.

## Acertos depois da T20 (exec-86b, 2026-12-30)

- `NewChannel` (tipo e nome, cria onde quem abre disser e segue para conectar); quem o monta é o nó da empresa e do setor (T15).
- `LinkMine`: o canal pedido no convite vem primeiro, com "Vincular agora"; a pendência avisa que as mensagens passam pela empresa do mensageiro.
- Na lista, o nó de canal diz o estado, e não "0 bots".
- **Vermelho antes:** os três testes rodaram vermelhos antes do código.
## T14, fecho (30/12)
- Junção com a main até o #1223: StudioTreeView usa `pulls()` (sai `LINK_ENDS`); pedir configuração fecha a visão Histórico, pelo chat e pela busca; `studio-config-ui` divide a linha do `studio-ui` em `scripts/ci-scope.mjs` (limite de 1.000 linhas).
- Prova a 390 px no Chrome, só por teclado e com movimento reduzido: achou a página do bot sem cobrir a barra do mapa (`absolute`); agora cobre a tela inteira, e o roteiro cai sem o conserto.
- A linha do bot na lista do celular oferece "Configurar".
- `studio-config-ui`: uma queda em três, linha da habilidade do setor lida antes do interruptor; o roteiro passou a esperá-lo. A main não rodava esse roteiro no CI.
- Verdes em 90383c5501: studio-config-ui e studio-ui; em 859b4bc707: studio-people-ui e usage-details-ui. bot-tools-ui e control-dmz-ui falham e passam sob carga, na T14 e na base.
- Falta, prova do usuário: o teclado virtual de um celular real não cobre o campo em edição.

## T15 — setor, empresa e fechamento (exec-87c, 2026-12-30)

- Nó aberto do setor (nome, pessoas, responsáveis, coordenação, bot de recurso, instruções e padrões) e da empresa (instruções gerais, padrões para novos bots, ligações, alcance entre grupos, política de canais). “Configurar” no menu dos dois, e página no celular.
- **“Padrões gerais” da empresa (spec, “Setor e empresa”) = “Padrões para novos bots” de hoje** (`newBotDefaults`, `server.manage`), pelo mesmo diálogo e a mesma gravação (decisão do Chefe de 2026-12-30). Barreira provada por retirada dos dois lados: sem a condição o botão aparece e três testes caem; sem a permissão na rota, `config-permissions.test.ts` cai.
- Travas de setor e empresa provadas por retirada, uma a uma (8); a das ações em “Pessoas” só caiu depois de o teste ser reforçado.
- Aviso “Sem bot de recurso” (pendência acima) ganhou destino na pergunta do mapa: abre o nó do setor. Em Ajustes → Grupos segue só com as palavras, porque a página não leva ao mapa.
- Lacunas de paridade achadas e fechadas: “procurar skills” com a biblioteca ligada não abria onde o painel abria.
- Paridade (`config-parity.dom.test.ts`): cada linha da matriz tem caso de tela ou motivo declarado; as sem caso por perfil são provadas nas rotas (aceito pelo Chefe). Ficam em Ajustes → Grupos: pausa, memória, computador, skills, modelo de equipe, ajustes dos bots, ligações, recursos, mover pela lista e arquivar (a T16 não retira a página).
- “Criar canal” no nó: PARCIAL, entra com a T19b/T20.
- Perda de função contra o diálogo antigo (pedida pela revisão do PR 1), por dois caminhos: componentes que só a janela antiga alcança (memória, visão geral, linhas de resumo) e chaves de texto que só ela usa, cada candidata conferida no nó ou na ficha. Saem só “abrir no Obsidian” e “abrir na pasta” (emenda da spec de 2026-12-29). “Aprovação desta conversa” fica no compositor. A visão geral vira os blocos da ficha (tabela da spec). Sem teste novo: é leitura, a matriz segue em `config-parity.dom.test.ts`.

### Medições da T15 (exec-87m, 2026-12-30, árvore ac9eea74bf)

- VM de desenvolvimento (16 núcleos, sem placa de vídeo, Chrome 153 sem tela), build de produção da prévia, 300 nós, **sob carga de 12 a 18**: não é a medição na máquina livre que `docs/verification/studio.md` pede.
- **Abrir um nó (alvo: 200 ms): ABAIXO.** Do clique em “Configurar” ao cartão pintado, abertura fria: mediana 423 e 444 ms em duas séries de três rodadas, pior 590 ms. Segunda e terceira aberturas na mesma página: 197 a 408 ms. 30 nós dão o mesmo que 300: o custo é desenhar o cartão, não a árvore. Só o nó de cartão foi medido.
- **Navegar com dez abertos (alvo: 50 quadros/s): ABAIXO quando os dez estão no mesmo setor**, 36 a 46 q/s a 1440×900 e 44 a 50 a 3840×2160. Dez espalhados (0 ou 1 na tela): 50 a 59. Nenhum aberto: 48 a 58.
- Não medido: máquina livre, placa de vídeo, tela real e toque. O Chefe foi avisado; os números completos estão em `orquestracao/medicoes-87-t15.md`, fora do repositório.

### Nota visual

- No celular, “Pessoas” e “Coordenação” do setor mostram fundo de cartão; no mapa, não.
- Perfil da abertura (mesmas medições, build sem minificação): não há `import()` preguiçoso nem rede no caminho. A abertura fria paga ~100 a 120 ms de compilação do código do cartão pelo V8; o cartão é o grosso do commit de montagem e redesenha cerca de cinco vezes por abertura (`Body` em `OpenNode.tsx` não é memorizado). Nada foi mudado por isso.

### Consertos da revisão da T15 (2026-12-30)

- 1 a 5 de `revisao-87-pr1-t15.md` feitos, cada um com o teste vermelho lido antes: Configurar na empresa para quem só tem `server.manage` ou `connectors.manage`; aviso de versão mais nova e normalização no nó do setor (hook comum com a página de Grupos); voltar do celular nas instruções gerais e nos padrões (“Gerenciar ligações” já estava coberto); escritas pelo nó; falha de leitura dos grupos com “tentar de novo”.
- `work` fora da linha única: teste de servidor, que cai sem a condição em `org-setup-host.ts`.
- Perda de função desde a T13, achada pela exec-81b: as notas da própria pessoa sobre o bot (`/memory/mine`) só se editavam na página antiga, já sem porta. Entraram no nó Memória (“Suas notas sobre este bot”), com linha `memory.mine` na matriz de paridade. Quem não vê os recursos do bot ganha na ficha só o chip “Memória”, que abre as notas (decisão do Chefe por delegação, a ir ao usuário no relatório).

### Medições finais do PR 1 (exec-87m, 2026-12-30; `orquestracao/medicoes-87-t15.md`)

- **Linha de base em máquina livre** (06:44–06:47 UTC, carga 3,4 a 6,9, ac9eea74bf): abrir mediana 498 ms, pior 905; dez no mesmo setor 38–41 q/s a 1440×900 e 35–41 a 3840×2160; nenhum aberto 48–52. Menos carga não melhorou: a carga não explica o resultado.
- **Depois do desempenho (a)** (corpo do nó memorizado; 2077299ab6 × c0e4889ba1, intercalado, carga 7–20): abrir ~470 → ~420 ms, dentro de ruído grande; navegar sem ganho demonstrado. O cartão desenha 2 vezes por abertura em vez de 5.
- **Contra a janela antiga** (07:25–07:45 UTC, carga 7–14, ficha em 5fff080181): janela antiga 60–138 ms; ficha 387–490 na abertura fria, 204–325 nas seguintes, 321–387 no segundo bot. A ficha é 3 a 5 vezes mais lenta que o que substitui, com o dobro dos elementos (440 contra 216); a janela antiga foi medida no melhor caso dela (sem a conversa e com o código já carregado). O alvo de 200 ms é alcançável nesta VM.
- A medida da altura do nó voltou a ser feita no desenho na primeira abertura (74df1eed45, depois destas medições): sem isso a câmera pousava no lugar errado.
- Segue para o PR 1b (exec-86a): montagem do cartão em duas etapas.
- A primeira ponta do PR 1 (run 52706498447) e as rodadas locais travaram no `studio-config-ui`: o passo de giro deixava um rascunho em Pastas, e a guarda de rascunho abria o `beforeunload` na navegação seguinte. Era o roteiro, não o produto; o passo devolve o campo ao salvo e o roteiro passou em 221 s. O CSS dos alvos de 40 px foi visto no celular só em Midnight.

## PR 2b — “Novo canal” no nó do setor e da empresa (exec-86b, 2026-12-30)

- Fecha o PARCIAL da T15: `channels/AddChannel.tsx` abre o `NewChannel` nos dois nós, só com `add_channel` permitido pela leitura; o mapa e a página do celular usam o mesmo corpo, e a janela fecha no voltar do celular.
- **Vermelho antes:** `AddChannel.dom.test.ts`, 3 de 5 falharam sem o botão. A barreira do `can` é provada por retirada.
- **Canal do próprio bot** (sim do Chefe): o mesmo botão no nó “Canais” do bot, e o chip “Canais · 0” na ficha de quem a leitura deixa criar nele. Barreiras provadas por retirada no botão e no chip. O de outra pessoa nunca: a leitura só manda `add_channel` ao dono.
- **Defeito achado:** criar pelo setor ou pela empresa sempre recusava (`refused.default`), porque a janela não mandava o bot que responde quando nenhum outro responde. Os testes de tela usavam um servidor falso que aceitava sem ele. A janela passa a pedir a escolha; no bot próprio não há o que escolher. O passo novo do `studio-config-ui` prova contra o servidor real.
## Quem conectou, no nó de canal (exec-87c, 2026-12-30)

- `identity.db` na versão 20, aditiva: `messenger_channels.connected_by` e `connected_at`. A supervisão grava quando abre com sucesso uma conexão que alguém pediu (pareamento incluído), antes de o canal ser dito ligado. A revisão do canal não muda.
- A leitura manda só a quem administra o canal o nome em `connectedBy`; enquanto ninguém conectou, `createdBy`. O nó diz “Conectado por” ou “Criado por”.
- **Vermelho antes:** 19 casos (supervisão, rota, migração e tela). **Por retirada:** com o nome mandado a quem só vê, o caso da rota cai.
- **Limites:** se o servidor reinicia com o pareamento ainda em curso, quem pediu se perde (só está na memória) e vale o que havia. Uma credencial nova que não abre deixa o nome anterior. A quando fica guardada e não é mostrada. Sem conferência no Chrome: é uma linha de texto no nó.

## T21 — responder pelo canal (exec-87c, 2026-12-30; o fecho vai à parte)

- `LinePane`: quem assumiu escreve em `LineReply`, por `POST …/reply`; o `sendId` é o mesmo para o mesmo texto até o servidor responder. Recusa (404 ou 409) dita com as palavras do servidor, com o texto mantido. Resposta que ainda vai ou não saiu é dita (`out`): bloqueio do administrador, pedido de parar e bloqueio pela pessoa à parte das demais falhas. Resposta de operador sem nome aparece como “Alguém da equipe”, e não como dita pelo outro lado.
- Sob 1280 px o painel deixa o pé livre: o botão flutuante de conversa cobria “Devolver”.
- `studio-channels-ui` (novo): conectar, ligar um bot, receber, assumir, responder, devolver, e o painel a 390 px.
- **Vermelho antes:** 8 casos da tela, o do nome e o do botão coberto. **Por retirada:** campo para quem não assumiu e `sendId` novo a cada envio; os dois casos caem.
- **Limites:** o que não saiu só muda na tela quando a linha é relida; o reenvio de `not-sent` com o mesmo `sendId` não tem botão. O roteiro não prova teclado nem direita para a esquerda no painel.
- **Invólucro do contato** (visto no roteiro, desde o #1229): a leitura web da linha entrega só o que o contato escreveu (`unframedContact`), a quem quer que leia pela web; o que está guardado e o que um bot lê não mudam. Uma marca escrita pelo contato não esconde nada. O resumo de repasse, que vinha dentro do invólucro, também sai dessa leitura.

### Consertos da revisão da T21 (2026-12-30)

- O `sendId` de uma resposta perdida é solto quando a releitura mostra a mensagem (o campo esvazia) ou quando a pessoa esvazia o campo; e cada texto não respondido guarda o seu, também depois de outro ter sido tentado. 404 da rota com a linha ainda legível diz que a pessoa não opera mais o bot. Enter envia (respeita a tecla de envio escolhida e a composição do método de entrada). O roteiro mede “Devolver” e o campo a 390, 1024, 1279 e 1280 px, envia pelo teclado e tem peso em `ui-smoke-weights.json`.
- **Vermelho antes:** cinco casos. **Por retirada:** sem comparar com o que a conversa já tinha, o caso do que foi dito antes cai.
- **Resultado de trabalho repassado numa linha de contato** (revisão do invólucro): o operador lia a nota interna do bot como fala do contato. A leitura web agora entrega só o miolo do bloco, marcado como resultado de um bot (`work`), e omite o aviso sem resultado; o que está guardado e o que o bot lê não mudam. O contato não forja a marca: o que ele escreve abre com outra nota. **Vermelho antes:** rota e tela. O e2e de repasse confere a forma gravada de verdade.

## T16 — retirada (exec-86b e exec-81b, 2026-12-30)

- **T16a e T16a2, só testes:** o que só os testes da janela e do painel provavam passou a ser provado nos componentes que ficam, antes de apagar (a tabela do `BotSettingsDialog.simple` está em `orquestracao/t16-casos-simple.md`, fora do repositório).
- **T16b:** saem a janela, o painel, `last-bot-section`, `MemorySection` e `OverviewSection`, com os testes só deles; a loja perde `toggleSettings` e `settingsOpen`; 77 chaves de texto órfãs saem dos catálogos; `ci-scope.mjs` fica com 987 linhas.
- **`source-hashes.json` não foi mexido:** `--record-hashes` gravaria também centenas de hashes que faltam e acusaria duas traduções de `server.studio.link.*` como velhas.
- **Fora da U1:** os nomes que ficaram sem uso não foram apagados; a lista está no `report.md`, à espera do sim do usuário.
- **Instável:** `studio-config-ui` caiu uma vez na linha 163, trecho que a retirada não muda, e passou na repetição.

## Fecho (exec-87c, 2026-12-30)

- O item aberto “no app já liberado, quem só edita desfaz o limite posto pelo dono” foi resolvido pela 2026-12-28-04 (restringir sim, ampliar não, e o piso de quem gerencia).
- Medições finais na `main` com o #1231: no `report.md` e em `orquestracao/medicoes-87-t15.md`.

