# Spec — Bot nasce com o mínimo e ganha capacidades por conexão (2026-12-27-89)

Mudança [2026-12-27-89](../../../changes/registro/2026-12-27-89.md), Studio S5. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (Q e D). O que um bot carrega hoje está no [levantamento](../../../../.superpowers/sdd/2026-12-27-89-bot-com-o-minimo/ledger.md). **Aprovada em 2026-12-28:** pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), e pelo usuário nos cinco pontos que esperavam por ele (P1, P5, P7, P8 e P9). [Plano](../plans/2026-12-27-bot-com-o-minimo-e-conexoes.md).

## Perguntas

### Já respondidas pelo grilling

| Pergunta | Resposta | Onde |
| --- | --- | --- |
| Com o que o bot nasce? | Identidade, modelo de IA, linha de conversa e memória própria. O resto é conexão. | Q13 |
| Entrar num grupo é o quê? | Uma conexão, que traz o que foi concedido ao grupo. | Q13, Q11 |
| O que foi concedido alcança bot futuro? | Sim: o concedido se herda, inclusive por futuros membros. | Q11 |
| Uma exceção no bot pode ampliar? | Não, só restringe. | Q11 |
| O que pede confirmação? | Mudança de acesso tem prévia e sim. Edição comum tem desfazer. | Q12 |
| A tela pode ter caminho só dela? | Não: toda ação é uma operação do servidor, com a autoridade de quem pediu. | Q10 |
| O que o bot faz sem uma capacidade? | Diz o que falta, em vez de falhar em silêncio. | Q13 |

### Decididas pelo Chefe em 2026-12-28

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| P2 | Como gravar o mínimo? | Um campo novo com o que está conectado. Os limites de hoje ficam por cima e vencem. Campo ausente é lista vazia: há um regime só. |
| P3 | E nos motores que não são o Claude? | Sem terminal onde o driver declara que sabe tirá-lo. Nos demais, a ficha diz “vem com o motor”, sem prometer que está desligado. |
| P4 | Quando passa a valer numa conversa aberta? | No turno seguinte, ao ligar e ao desligar. O plano mede o custo de recomeçar a sessão do motor. |
| P6 | O grupo traz capacidade, navegador e computador próprios? | Não. Traz o que já se concede hoje ([ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md), Q276 e Q704). |

Premissas aceitas: o nível de aprovação é atributo, não conexão, e fica como está; a cópia leva as conexões da origem; a lista do que falta de uma equipe pausada é da 88, e a de cada bot é daqui; o plano mede a qualidade com modelo real.

### Decididas pelo usuário em 2026-12-28

As cinco ficaram como recomendadas. **Citação** (repassada pelo Chefe): “Prossiga com as recomendações”.

| Nº | Pergunta | Decisão, em uma linha | Seção |
| --- | --- | --- | --- |
| P1 | O que fica no mínimo? | Memória, conversas e cartões, mais o pedido de conexão | [P1](#p1--o-que-fica-no-mínimo) |
| P5 | O dono sem `bots.manage` conecta ao próprio bot? | Sim, capacidade e navegador, até o piso e o padrão | [P5](#p5--o-que-o-dono-conecta-sozinho) |
| P7 | Como o bot diz o que falta, e quem conecta? | Pedido registrado; conecta quem pode, por um sim conferido no servidor | [P7](#p7--como-o-bot-diz-o-que-falta) |
| P8 | O que é um modelo de bot? | Textos mais uma lista de conexões; pacote nunca concede sozinho | [P8](#p8--modelo-de-bot) |
| P9 | O que traz o modelo do bot pessoal? | O que ele tem hoje, dentro do padrão do administrador | [P9](#p9--modelo-do-bot-pessoal) |

O restante da spec cita essas seções e não repete o que elas dizem. As linhas da [tabela de quem pode](#quem-pode-conectar-o-quê) trazem o número da decisão de que dependem.

## Objetivo e experiência

**Problema.** Um bot novo nasce com tudo o que a instalação tem: 17 capacidades, navegador, computador automático e 10 skills embutidas. Ninguém pediu nada disso. O mapa não consegue mostrar o que o bot é, porque tudo está nele. Cada pedido ao modelo leva a descrição de ferramentas que ele não usa, e quem quer um bot restrito precisa lembrar de desligar.

**Resultado.** O bot tem o que alguém conectou, e o mapa mostra isso. Quando falta algo, ele diz o quê e para quê, e quem pode conectar o faz num passo.

**Três exemplos.**

- *Compras.* Rui cria “Cotações” no setor Compras, sem modelo. O bot recebe o servidor `estoque`, concedido ao setor. Rui pede uma planilha. O bot responde que não tem “Dados e extração” e mostra o cartão. Rui conecta, e o turno seguinte da mesma conversa faz a planilha.
- *Operação sem ninguém na tela.* Uma rotina da Lia precisa do navegador, que o bot dela não tem. A execução termina dizendo o que faltou, e a Lia é avisada uma vez. Ela abre a ficha, vê o pedido em “O que falta” e conecta. A execução seguinte passa.
- *Jurídico.* Caio só conversa com o bot Contratos e pede um áudio. O bot diz que não tem “Voz” e que registrou o pedido. O cartão não dá a Caio o botão de conectar. Quem responde pelo setor vê o pedido na ficha.

**Critérios de sucesso.**

1. Bot criado sem modelo recebe, no primeiro turno, só o mínimo da P1 e o que lhe foi concedido. O teste lê a lista de ferramentas que foi ao motor, não o registro.
2. Capacidade acrescentada ao produto depois não aparece em nenhum bot que já existia.
3. Nenhum caminho da tabela “quem pode” conecta mais do que ela diz. Há um teste por célula, com quem pode e com quem não pode.
4. Conexão feita numa conversa aberta vale no turno seguinte dela, sem perder a conversa.
5. Num trabalho sem pessoa, a falta de uma capacidade nunca deixa a execução esperando.
6. Os testes da 2026-12-28-04 passam sem mudança de expectativa, salvo onde a P8 diz. Os que precisam de um bot com ferramentas passam a pedi-las na criação.
7. Um modelo que declara suas conexões faz, com modelo de IA real, o mesmo que o bot com tudo ligado faz nos casos dele.

## Escopo

**Incluído:** campo de conexões e a função única que o lê; operações de conectar e desconectar; pedido de conexão e o cartão; “O que falta” na ficha; modelos de bot; criação pelo “+” do setor; validade no turno seguinte; terminal fora no Codex.

**Fora, e onde entra:**

| O quê | Onde |
| --- | --- |
| Equipe nova pausada, lista do que falta dela, soltar ferramenta sobre um bot | 88 |
| Ligação entre bots | 88 |
| Conectar canal pela conversa | nunca: canal é só pela web (N3) |
| Pedido em linguagem natural que muda a estrutura | 91 |
| Nível de aprovação de fábrica | não muda |

Também fora: conceder capacidade por grupo (P6), preencher a lista de bots que já existem, e mudar quem libera servidor MCP ou app.

## Design

### Conexão, limite e concessão

São três coisas, e a ficha as mostra com nomes diferentes:

| | O que diz | Quem põe | Ausente quer dizer |
| --- | --- | --- | --- |
| **Conexão** (novo) | “este bot tem isto” | a [tabela](#quem-pode-conectar-o-quê) | não tem |
| **Limite** (de hoje) | “este bot não pode isto” | como hoje, com o piso da 2026-12-28-04 | não há limite |
| **Concessão** ([ADR 0025](../../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md)) | “este recurso da empresa é deste bot, do grupo ou de todos” | `connectors.manage` | não concedido |

O alcance real de uma capacidade é **conexão ∩ limites ∩ o que a instalação e o motor têm**. O de um servidor MCP ou app continua sendo concessão ∩ limites: ele não entra no campo novo.

### O campo (P2)

`connections?: ConnectionId[]` no registro do bot. `ConnectionId` é uma lista fechada: os ids do catálogo de capacidades, `browser`, `computer` e as duas skills embutidas sem capacidade, `dmzbot-docs` e `social-posts` (emenda de 2026-12-30, Chefe, por delegação; revisável: [registro](../../../changes/registro/2026-12-27-89.md)). O mínimo da P1 não é gravado: vale para todos.

- **Um regime só.** O bot tem o mínimo e o que está na lista. Campo ausente é o mesmo que lista vazia. Não há bot “anterior”, nem leitor que trate dois casos.
- **Bots que já existem ficam com o mínimo** quando a regra passar a valer, inclusive os do ambiente de testes. Não há instalação em produção, e não se converte nada: quem os usa conecta o que precisa.
- **Computador:** `computer` na lista diz que há um. Qual é continua no campo de hoje.
- **`toolScope`, `toolsOff`, perfil, `browser: false`, `xResearch: false` e os demais limites** vencem a conexão. Conectar não os tira, e a resposta diz qual deles ainda fecha. **Uma exceção** (2026-12-29, Chefe, por delegação; revisável): quem recua o piso, na [tabela](#quem-pode-conectar-o-quê), ao conectar um item reabre o limite que está no piso para aquele item, e nenhum outro. A prévia diz qual antes do sim, a resposta repete, e a Auditoria o grava junto da conexão.

**Uma função só** (`server/connections.ts`) devolve o bot efetivo: soma a `toolsOff` o que não está conectado e fecha navegador e computador. Todo leitor desses campos passa por ela. Hoje `bot.browser !== false` se repete em vários pontos de `server/index.ts`. Uma catraca recusa leitura direta nova.

**O que cada módulo da 2026-12-28-04 responde sobre o campo.** Os tipos deles já obrigam a resposta:

| Onde | Regra |
| --- | --- |
| `neverWiderThan` | interseção das listas; os outros limites do criador ou da origem valem como hoje |
| Carga do disco | valor que não é lista vira lista vazia; id desconhecido sai; os dois com aviso na atividade |
| Cópia | leva a lista da origem; `computer` só com `bots.trust`, como hoje |
| Backup | leva a lista; ao restaurar, volta o que quem restaura pode conectar, e o resto vai para [“O que falta”](#restaurar-um-backup) |
| Auditoria | cada id ligado ou desligado, com quem fez; quem audita sem editar o bot vê só o nome do campo |
| Recorte de quem não edita (`memberBot`) | o campo não sai |
| Piso (`managerLimits`) | não inclui o campo: nascer sem não é limite posto por alguém |

**Desligar.** O dono, ou quem edita, desconecta. Quem gere um bot que não é seu, ao desligar, grava também o limite de hoje, que vira piso pela regra que já existe. Sem isso, o dono o religaria em seguida. Nas duas skills embutidas não há esse limite: o que o gerente desliga, o dono pode religar, porque são só texto e não dão ferramenta nem acesso (emenda de 2026-12-30).

### Restaurar um backup

Quem restaura a própria equipe não deve perder função, e o arquivo não deve dar o que a pessoa não poderia dar. Vale a regra de aplicar um modelo:

- O servidor conecta, da lista de cada bot, só o que quem restaura pode conectar a ele, pela [tabela](#quem-pode-conectar-o-quê). O resto vira pedido aberto em “O que falta”, com o motivo “estava no backup”.
- **Nunca mais do que havia no arquivo, nem acima do piso e do padrão do administrador.** Os limites entram primeiro, no mesmo gravar, e vencem.
- O resumo antes de confirmar mostra, por bot, o que volta conectado e o que vai faltar. Confirmar é o sim. Se a permissão mudar no meio, vale a da hora de gravar. **Emenda de 2026-12-29** (Chefe, por delegação; revisável): a web não tem tela de restaurar, então o resumo é uma resposta da API (`POST /api/teams/import?preview=1`), que não grava nada. A tela fica com a U1 da [2026-12-29-10](../../../changes/registro/2026-12-29-10.md).
- Servidores MCP e apps continuam sem viajar. Um computador específico também não: `computer` volta como automático, se quem restaura pode, e só se a origem não o tinha desligado.
- Bot sem a lista no arquivo volta com o mínimo. Id desconhecido recusa o arquivo, como já se faz com limite.
- `browser: false` deixa de ser escrito em todo bot restaurado: sem conexão, já não há navegador. Se era limite da origem, volta como limite.

### O que já é conexão e não muda

Servidores MCP, apps, skills da biblioteca, computador da equipe, pastas, rotinas, webhooks, canais e ligações já só existem quando alguém os concede ou cria. A 89 não lhes dá outro caminho.

- Um bot recém-criado recebe o que foi concedido “a todos os bots” (Q11).
- **Entrar num grupo** traz os servidores, apps e skills concedidos, o computador da equipe, o contexto e o alcance a colegas. A prévia de mover, da 85, já mostra ganhos e perdas. Sair tira o que era do grupo. As conexões próprias ficam.
- **Skill embutida** aparece quando as capacidades de que precisa estão conectadas. O destino das duas que não precisam de nenhuma está na P1.

### Quando passa a valer (P4)

Hoje cada conversa guarda o recorte com que começou (`server/host/conversation-capabilities.ts`), e a mudança espera uma conversa nova ou uma hora sem pedido. Na linha única não há conversa nova.

- **Conectar e desconectar valem no turno seguinte** de toda conversa aberta do bot. O turno em curso termina como começou.
- A sessão do motor recomeça uma vez, com a conversa refeita pelo caminho que já existe quando o contrato da sessão muda. A sessão da linha não se encerra, e as mensagens não mudam.
- O mesmo vale para `toolsOff` e exceções mudadas num bot. **Ajuste de um perfil**, que alcança muitos bots de uma vez, continua como hoje.
- **Isto toca a frente de custo de tokens.** O recorte guardado por conversa existe para não invalidar o cache do prompt: mudar as ferramentas muda o começo do pedido, e tudo o que vem depois é lido de novo pelo preço cheio. Com a regra nova, cada mudança custa uma releitura por conversa em uso. Conversa parada há mais de uma hora já não tem cache e não paga a mais.
- Várias mudanças entre dois turnos custam uma releitura só, porque o recorte é lido quando o turno parte. Nenhum pedido é feito só para refazer o cache.
- **A medida do plano compara custo e latência, e não só se funciona:** tokens lidos do cache, escritos nele e novos, custo do turno e tempo até a primeira palavra, com a regra de hoje e com a nova, em conversa curta e longa, no Claude e no Codex. O Chefe decide com os números, antes de a regra ser ligada. Ela vale para `toolsOff` também, então muda o comportamento de hoje mesmo sem o campo novo.

### Motores (P3)

| Motor | Terminal e arquivos, web, subagentes não conectados |
| --- | --- |
| Claude | saem, como hoje (`builtInsOff`) |
| Provedores por API | não têm terminal próprio; a web do provedor segue o que o driver souber desligar |
| Codex | terminal e web saem pelas opções que o turno confinado já usa (`GUEST_CONFINED_CODEX_ARGS`), se a prova passar |
| Demais | “Vem com o motor”: aparece na ficha, sem chave, e não é contado como desligado |

- **Só o corte do terminal, não a regra de visitante.** O turno confinado de hoje traz mais: volta para “perguntar” e, no Codex, deixa os arquivos só para leitura. Num bot que trabalha sozinho, isso abriria cartões sem ninguém para responder. O driver passa a declarar o que sabe tirar, e o turno pede só isso.
- **A prova é o primeiro passo do plano:** com o terminal fora, um turno comum do Codex usa ferramentas do DmzBot e servidores MCP, responde, não abre cartão e não executa comando. Se falhar, o Codex fica na linha “Demais”.
- Trocar o bot de motor não muda a lista. A ficha passa a dizer o que o motor novo traz.

### Operações

`connect_bot` `{ bot, items }` e `disconnect_bot` `{ bot, items }`, no executor da 85 (`server/studio/`), pela tela e pelo bot. São o único caminho que grava o campo num bot que existe; a rota `PATCH` o recusa.

- **Conectar** é mudança de acesso: prévia, `mark` e sim (Q12).
- **Desconectar** é restrição: vale na hora, com desfazer.
- A permissão é conferida na prévia e de novo ao aplicar, item a item. Um item recusado recusa a chamada inteira e é nomeado.
- `app_settings`, quando liga um grupo de ferramentas ou o navegador, passa por `connect_bot`: o pedido da pessoa abre a prévia, não aplica direto.
- Desfazer uma conexão a desliga. Desfazer uma desconexão segue a regra de hoje para o que se devolve (`givenBackBy`).

### Criar um bot pelo Studio

O “+” do setor abre um modal pequeno (D10): nome, modelo de bot, setor já escolhido e a lista de conexões, cada uma com sua origem: “do mínimo”, “do modelo”, “concedido a Compras”. O que a pessoa não pode conectar aparece como “ficará em O que falta”, com o motivo.

- Nome aleatório, visual e ajustes finos continuam disponíveis; o editor completo abre por “Mais opções”.
- **Um pedido só, já fechado**, como na 2026-12-28-04: conexões, limites, setor e textos entram antes de o bot aparecer. Uma falha não deixa bot para trás.
- No celular, o modal ocupa a tela.
- `POST /api/bots` ganha `connections` e `model`. Sem eles, vale o modelo “Bot novo” (P8). `memberBotCreateViolation`, `onlyNarrows`, padrão do administrador, piso e `neverWiderThan` são aplicados como hoje, e as conexões passam por eles.

## Os cinco pontos decididos pelo usuário

### P1 — O que fica no mínimo

| Fica | Por quê |
| --- | --- |
| Memória (`memory`) | “memória própria” (Q13) |
| Conversas e busca (`conversations`) | é a linha de conversa |
| Cartões e formulários (`cards`) | é como o bot pergunta algo à pessoa |
| Ler skill e resultado cortado, anexar arquivo, responder ao canal que o acordou, linhas e demandas | são do trabalho da própria linha; nenhuma capacidade as tira hoje |
| Pedir uma conexão (novo, P7) | sem ela, o bot só diria “não consigo” |

As três ferramentas de computador, que hoje também nenhuma capacidade tira, passam a acompanhar a conexão `computer`. As skills `dmzbot-docs` e `social-posts`, que não dependem de nada, passam a vir só por modelo ou por escolha na ficha. Memória pode ser desligada, como hoje.

### P5 — O que o dono conecta sozinho

O dono sem `bots.manage` conecta capacidades e navegador ao próprio bot. Ele já faz isso hoje, por `toolsOff` e `browser`. Dois tetos valem, conferidos no servidor:

1. **O piso do gerente:** o que quem gerencia fechou, o dono não conecta. A recusa diz que o limite é de quem gerencia, e o pedido pode ir a ele (P7).
2. **O padrão do administrador:** o que ele tira dos bots de membro continua tirado, ao nascer e depois, porque nasce como piso.

Nascer sem uma capacidade não é limite de ninguém, então conectá-la não contraria “restringir sim, ampliar não”. Essa regra continua inteira onde foi decidida: limite posto por outro, apps e servidores MCP.

### P7 — Como o bot diz o que falta

**No prompt.** Uma linha lista o que não está conectado e o que está bloqueado, com os nomes do nosso catálogo. Substitui o aviso de hoje, que manda a pessoa às configurações. O bot sabe que pode pedir o que não está conectado, e que o bloqueado é decisão de alguém.

**A ferramenta** `request_connection` `{ item, reason }`. `item` é um id do catálogo ou o nome exato de um servidor ou app da empresa; `reason`, até 200 caracteres. Ela só registra: nunca conecta. A resposta ao bot diz que está pedido e manda seguir com o que dá.

**O registro.** Um pedido aberto por bot e item, com motivo, data, conversa de origem e quem pediu o trabalho. Repetir atualiza o motivo, sem aviso novo. Fecha quando o item é conectado, quando alguém recusa ou quando o bot é apagado. Um item recusado não gera outro aviso por 30 dias, mas a ficha o mostra. São no máximo 20 abertos por bot. Motivo e conversa são sempre do mesmo pedido, o último, e saem quando ele fecha; a exceção: um pedido de alguém de fora não substitui nada do que uma pessoa de dentro pediu. De alguém de fora guarda-se só “de fora”, nunca quem.

**O que acontece, conforme quem está na conversa:**

| Situação | O que se vê |
| --- | --- |
| Pessoa que pode conectar o item | cartão com “Conectar” e “Agora não” |
| Pessoa que não pode | cartão sem “Conectar”: diz quem pode e que o pedido foi registrado |
| Turno sem pessoa | nenhum cartão; o trabalho termina dizendo o que faltou; o responsável é avisado uma vez por item |
| Alguém de fora, por canal, API ou ligação | o bot só diz que ali não consegue, sem nomear configuração; o pedido é registrado |
| Pessoa do time num mensageiro | o bot diz o que falta e manda o link do pedido; o sim é dado na web |

**Aviso a quem:** o dono, se ele pode conectar o item; se não, o responsável pelo grupo; se não houver, quem tem a permissão do item.

**Por qual meio:** a caixa de entrada da pessoa (`server/host/person-inbox.ts`), que já avisa de rotina que falhou e de canal caído. É uma linha na conversa dela com o próprio bot, com a notificação de sempre. Nenhum canal novo, nem mensagem por mensageiro.

- **Sem conversa com o bot que pediu, nada muda:** a linha chega na conversa da pessoa com o bot *dela*, que o servidor cria se ainda não existe. Ela não ganha acesso à conversa de origem, e a linha só a liga se a pessoa já podia lê-la.
- A linha diz o bot e o item, e leva à ficha. Não traz o motivo nem o título da conversa.
- Uma vez por item enquanto o pedido estiver aberto (`tellOnce`). Conectado ou recusado, a linha é dada como resolvida (`over`).
- Se a pessoa não tem caixa de entrada, porque saiu ou não tem bot próprio, o aviso passa à seguinte na ordem acima. Se não sobrar ninguém, o pedido fica na ficha e no mapa.

**Apagar de verdade** ([2026-12-28-05](../../../changes/registro/2026-12-28-05.md)). O pedido guarda a conversa de origem e um motivo que pode citá-la. Apagar a conversa tira dele os dois, antes de a conversa sair, no mesmo ponto que já limpa a execução (`server/host/deleted-runs.ts`). Se essa limpeza falhar, nada é apagado, e a ação pode ser repetida. Apagar contato, bot, sala e a retenção dos canais passam pelo mesmo ponto. O pedido continua aberto, sem texto: a ficha mostra o item e “motivo apagado com a conversa”. O cartão sai com a conversa.

**O que o cartão mostra antes do sim.** Nesta ordem, tudo escrito pelo servidor, menos o motivo:

1. O bot e o item, com o nome do catálogo: “Conectar **Navegador** a **Cotações**”.
2. O que o bot passa a poder fazer, em uma frase do nosso catálogo. Em servidor ou app: o nome, o nível de leitura ou escrita e as contas.
3. O motivo, entre aspas e atribuído: “Cotações escreveu: …”. É texto do bot, numa linha, com segredos cobertos.
4. Se a conversa leu conteúdo de fora ([ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md)): “Esta conversa leu conteúdo de fora. Confira se o pedido é seu.”
5. Quem passa a contar com isso: “Quem é de Compras e outras 2 pessoas conversam com este bot”.
6. O nível de aprovação do bot, em palavras: “Ele usa sem perguntar antes”.
7. O que continua fechado mesmo com o sim, se houver: “A pesquisa continua desligada por quem gerencia”.
8. Quando vale: “A partir da próxima mensagem, em todas as conversas dele. A próxima mensagem pode demorar alguns segundos a mais”.

O sim conecta só esse item, a esse bot, em definitivo, até alguém desligar. O cartão diz onde.

**Quem confere é o servidor.**

- O sim chama `connect_bot` com a `mark` do que foi mostrado. O servidor lê de novo a sessão, a permissão, o piso, o padrão e o estado do bot **naquele momento**.
- **O sim de quem não pode não conecta.** A resposta é 403, nada muda, a recusa vai para a auditoria e o pedido continua aberto para quem pode. Isso vale também quando a pessoa podia ao ver o cartão e deixou de poder, e quando o pedido é montado à mão, sem a tela.
- Se algo mostrado mudou, a resposta é 409 com o cartão refeito.
- Só uma sessão de pessoa dá o sim. Texto na conversa (“pode conectar”), token de script, turno de bot e botão de mensageiro não valem.
- O cartão não expira nem segura o turno.

**Automação.** Nenhum turno sem pessoa conecta algo ao próprio bot, nem com “Dar acesso” no mandato ([ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md)). A classe vale para grupos e recursos: conceder um servidor MCP já concedível por ela continua como hoje.

### P8 — Modelo de bot

**Um conceito:** um modelo é um conjunto de textos (cargo, descrição, instruções, notas, skills, rotinas pausadas), um visual e uma **lista de conexões**: ids do campo novo e, à parte, apps e servidores que ele espera encontrar.

| Hoje | Passa a ser |
| --- | --- |
| Bots prontos (`ready-bots.ts`) | modelos do produto, com a lista declarada e medida |
| Preset de pacote ou da organização | modelo de terceiro, com a lista declarada no arquivo |
| Padrão de bot novo, no que dá | o modelo “Bot novo” da organização; sem nada salvo, é o mínimo |
| Padrão de bot novo, no que tira | não muda: teto e piso da 2026-12-28-04 |
| Padrões do grupo | não mudam: modelo de IA, nível, instruções e perfil |
| Perfil de capacidades | não muda: só tira, e vence a lista |

**Aplicar.** O servidor conecta, da lista, só o que quem cria pode conectar àquele bot, pela [tabela](#quem-pode-conectar-o-quê). O resto vira pedido aberto em “O que falta”, com o motivo “pedido pelo modelo X”. Apps e servidores do modelo nunca são concedidos por ele: ou já estão concedidos, ou ficam em “O que falta”. Mudar o modelo depois não muda bots já criados.

**Pacote nunca concede sozinho.** Importar mostra a lista, item a item, e a pessoa confirma uma vez. Sem confirmação, o bot nasce com o mínimo e tudo fica em “O que falta”. O limite que o autor pôs entra como hoje. Uma versão nova do pacote que peça mais conexões gera pedidos, nunca conexões.

**A lista de um pacote é dado de terceiro.**

- Os ids vêm de uma lista fechada. Um id que esta versão não conhece recusa o arquivo, como já se faz com limite desconhecido. Não há campo de texto livre na lista.
- Nomes de apps e servidores, com o rótulo e o motivo que o formato já traz (`requirements.apps`), são só mostrados à pessoa, como texto e atribuídos: “O pacote diz: …”. Um nome que não casa com um recurso desta empresa não vira concessão nem sugestão de instalar.
- **Nada disso entra no prompt.** A linha do que falta usa só nomes do nosso catálogo e de recursos que já existem na empresa; dos demais, o prompt diz apenas quantos são. Se o bot lê o pedido por uma ferramenta, o texto do pacote vem marcado como conteúdo de fora e a conversa fica marcada (ADR 0022), com uma fonte nova, `package`.
- As instruções e skills do pacote seguem as regras de importação de hoje, que esta mudança não toca.

**Bot que cria bot** (`create_bot`, `propose_team_setup`, `group_setup`). Ganham `connections` e `model`.

- O bot criado recebe o pedido ∩ o que o criador tem ∩ o que a pessoa do turno pode conectar ∩ o padrão do administrador. `neverWiderThan` vem por cima, como hoje.
- Sem dizer nada, nasce o mínimo. A resposta lista o que foi conectado e o que falta, para o criador completar ou pedir.
- **Muda:** apps e servidores do criador deixam de ser copiados sem pedido (`appsFromCreator`). O bot novo recebe os concedidos a ele, ao grupo ou a todos. Dos concedidos só ao criador, o que ele nomear vira pedido a quem tem `connectors.manage`. É mais fechado que a 2026-12-28-04, nunca mais aberto.
- **Em automação:** criar o bot segue a classe de hoje (“Gravar e alterar”). Dar-lhe conexões além do mínimo exige também “Dar acesso”; sem ela, o bot nasce com o mínimo e o resto fica em “O que falta”.
- Copiar um bot leva as conexões da origem, dentro das do criador.

### P9 — Modelo do bot pessoal

O bot pessoal nasce pelo modelo “Bot pessoal”, que de fábrica traz tudo o que ele tem hoje: todas as capacidades, o navegador, o computador automático e as skills embutidas. O padrão do administrador tira dele o que tira hoje, e o que tirou é piso.

- **Por quê:** ninguém perde função, e as preferências dele se ajustam pela conversa (N1), sem depender de uma tela.
- Quem tem `server.manage` edita esse modelo. A mudança vale para os próximos bots pessoais.
- Capacidade nova do produto entra no modelo de fábrica, não nos bots já criados. O bot a oferece pelo pedido da P7.
- Não entra em grupo, como hoje: recebe só o concedido a ele ou a todos, mais as conexões próprias da pessoa.
- Poderes de quem gere bots continuam vindo da pessoa, no momento do uso (`server/team-powers.ts`), e não da lista.

## Quem pode conectar o quê

Vale para a tela, para o pedido em conversa e para a API: quem decide é a operação. “Até o piso” quer dizer também até o padrão do administrador. **Desconectar** é de quem pode conectar, e de quem edita o bot.

| Quem | Capacidade do catálogo | Navegador | Computador | Servidor MCP e app da empresa | Depende de |
| --- | --- | --- | --- | --- | --- |
| **Dono**, sem outra permissão | sim, até o piso | sim, até o piso | não | não concede; só deixa de fora o concedido | P5 |
| **Editor**, que não é dono | sim, até o piso | não | não | não concede; só deixa de fora o concedido | — |
| **Responsável pelo grupo** do bot | sim; recua o piso | sim; recua o piso | só com `bots.trust` | só com `connectors.manage` | — |
| **`bots.manage`** | sim; recua o piso | sim; recua o piso | só com `bots.trust` | só com `connectors.manage` | — |
| **`bots.trust`** sozinho | não | não | não: precisa também gerir o bot | não | — |
| **`connectors.manage`** sozinho | não | não | não | **sim**, a qualquer bot que vê, a um grupo ou a todos | — |
| **Automação** (turno sem pessoa) | não, ao próprio bot nem a outro que já existe | não | não | como hoje: “Dar acesso” no mandato, dentro do responsável | P7 |
| **Bot criador**, no bot que cria | sim, das que ele tem e a pessoa pode; em automação, só com “Dar acesso” | o mesmo | não | não | P8 |
| **Quem só conversa ou só vê** | não; o pedido é registrado | não | não | não | P7 |
| **Token de script** | só ao criar, no que a pessoa dele pode | o mesmo | o mesmo | como hoje | — |

**Coerência com a 2026-12-28-04:**

- As linhas de dono, editor e responsável repetem as listas de hoje (`OWNER_BOT_PATCH_FIELDS`, `EDITOR_BOT_PATCH_FIELDS`, `mayManageBot`, `TRUST_FIELDS`). A diferença entre dono e editor no navegador já existe.
- Hoje o dono com `bots.trust` e sem gerir o bot recebe 403 ao mudar o computador. Continua assim.
- Voltar atrás num app ou servidor que a própria pessoa deixou de fora segue a regra da 2026-12-28-04 sem mudança: quem não tem `connectors.manage` restringe e não amplia, salvo o desfazer recente.
- Um bot num turno com pessoa age com a autoridade dela (ADR 0012), limitada à do dono do bot. Não há linha própria para ele.
- Quem gere e é o dono: o que fecha continua dele, sem virar piso, como hoje.

## Interfaces e UX

| Interface | O que faz |
| --- | --- |
| `POST /api/studio/preview`, `apply`, `changes/:id/undo` | ganham `connect_bot` e `disconnect_bot` |
| `POST /api/bots` | ganha `connections` e `model`; a resposta traz `missing`, o que não foi conectado e por quê |
| `GET /api/bot-models` | modelos que a pessoa pode usar, com a lista de cada um |
| `PUT /api/bot-models/:id` | “Bot novo” e “Bot pessoal”; `server.manage` |
| `GET /api/bots/:id/connections` | o que tem, de onde vem, o que falta e quem pode; quem configura o bot |
| `POST /api/bots/:id/connection-requests/:item/dismiss` | recusa um pedido; quem poderia conectá-lo |
| `request_connection` | ferramenta do bot, no mínimo (P7) |

- **Na ficha (87):** o bloco “O que pode fazer sozinho” mostra as conexões com a chave de cada uma, e “O que falta” mostra os pedidos. Cada linha diz a origem: do mínimo, própria, vem com o motor, bloqueada por quem gerencia.
- **No mapa:** a família “Ferramentas” lista também as capacidades conectadas (`family: "capability"` na leitura da 85), com `can` por item. O que não está conectado não é nó.
- **Pedido aberto** aparece no nó do bot como estado, com palavra, só para quem configura o bot.
- **Textos** em `en` e `pt-br`, recusas com chave. Tudo por teclado e leitor de tela, a 390, 1024 e 1440 px. Cor nunca é o único sinal.
- **`DESIGN.md`:** o modal curto de criação e o cartão de conexão entram como emenda, aprovada com o plano.

## Dados

- `connections` no registro do bot. Sem migração nem segundo regime: ausente é vazio.
- `connection-requests.json`, no diretório de dados, modo 0600, gravação atômica: os pedidos, com bot, item, motivo, conversa de origem, datas e quem pediu. Não entra no backup de equipe. Se o arquivo não puder ser lido, a ficha diz que não carregou, e nenhuma conexão muda.
- O modelo “Bot novo” continua em `newBotDefaults`; “Bot pessoal” ganha uma chave ao lado.

## Segurança e operação

- **Invariante:** nenhum caminho põe um id em `connections` sem passar por `connect_bot` ou pela criação, e as duas chamam a mesma conferência. O teste varre as escritas do campo.
- **Texto de modelo nunca autoriza.** O pedido do bot não aumenta nada. Conversa marcada não muda quem pode, só o que o cartão avisa.
- **Vazamento:** o pedido de alguém de fora é visto por quem configura o bot, com o motivo escrito pelo bot e segredos cobertos, nunca a mensagem original.
- **Auditoria:** conectar, desconectar, recusar um pedido e tentativa negada. Sem o motivo.
- **Excesso de avisos:** um por item, com o teto de 20 pedidos por bot.
- **Falha ao conferir** permissão, piso ou padrão é não.

## Verificação e mudança

- **Testes:** unidade na função efetiva, em `neverWiderThan`, na carga e na cópia; backup restaurado por quem pode tudo, por quem pode parte e com lista maior que o piso; conversa e contato apagados tiram id e motivo do pedido, os bytes do arquivo não os contêm, e uma falha ali não apaga nada; aviso a quem não tem conversa com o bot, sem o motivo, uma vez só; servidor isolado com motor falso para cada célula da tabela, para o cartão (sim de quem não pode, sim montado à mão, permissão perdida no meio, 409), para trabalho sem pessoa, para pacote com id desconhecido e com texto hostil no motivo, e para o turno seguinte na mesma conversa.
- **Lista enviada ao motor:** o teste lê o que o motor falso recebeu, para cada caminho de criação.
- **Medidas do plano:** prova do Codex; custo e latência de recomeçar a sessão, contra a regra de hoje; bytes do primeiro pedido antes e depois; qualidade com modelo real do bot mínimo (pede o que falta em vez de fingir ou desistir) e de cada modelo do produto contra o bot com tudo ligado, no método da [medida dos perfis](../../../changes/decisions/2026-12-23-qualidade-dos-perfis.md). Modelo do produto que piorar não sai com a lista reduzida.
- **Ordem com outras mudanças:** depende do piso do gerente (2026-12-28-04) na `main`. A ficha e o “+” dependem da 87. A equipe pausada, da 88, consome `missing`.
- **ADR nova**, com o próximo número livre: a conexão como terceiro conceito ao lado de limite e concessão, e “ausente quer dizer não tem” para o campo novo. Não contraria a 0014, a 0021 nem a 0025.
- **Charters na entrega:** [Provedores e ferramentas](../context.md) (o recorte deixa de valer só em conversa nova), Servidor e conversas (criação e pedidos) e Interface e desktop.

## Riscos

| Risco | Resposta |
| --- | --- |
| Bot recém-criado parecer incapaz | modelos com lista pronta na criação, pedido num passo, medida de qualidade |
| Pessoas aprovarem cartões sem ler | só quem pode vê o botão; um item por cartão; texto fixo do servidor |
| Um leitor de `browser` ou `toolsOff` escapar da função única | catraca e o teste da lista enviada ao motor |
| Terminal do Codex não sair, ou sair com efeitos | prova antes de tudo; se falhar, a ficha diz “vem com o motor” |
| Recomeçar a sessão custar caro em conversa longa | custo e latência medidos antes de ligar; o Chefe revê a P4 se o número surpreender |
| Testes que dependiam do bot aberto passarem sem provar nada | pedem as ferramentas por um ajudante explícito; o plano os levanta cedo |
| Automação que cria equipe deixar bots sem ferramentas | `missing` na resposta e na ficha; “Dar acesso” no mandato resolve antes |
