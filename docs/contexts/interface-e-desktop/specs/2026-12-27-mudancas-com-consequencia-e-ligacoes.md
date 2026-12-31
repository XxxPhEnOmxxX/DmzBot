# Spec — Mudanças com consequência e ligações no mapa (2026-12-27-88)

Mudança [2026-12-27-88](../../../changes/registro/2026-12-27-88.md), Studio S4. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (Q e D) e [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (L). **Aprovada pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** Os seis pontos que cabiam ao usuário (U1 a U6) foram decididos por ele no mesmo dia, em resposta relatada pelo Chefe. Emendada de 2026-12-29 a 2026-12-31; cada emenda está marcada no ponto, com quem a decidiu. [Plano](../plans/2026-12-27-mudancas-com-consequencia-e-ligacoes.md).

Contratos usados: a [leitura e as operações da 85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md), o [Studio da 86](2026-12-27-studio-como-pagina-inicial.md), os [nós e a ficha da 87](2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md), as [conexões da 89](../../provedores-e-ferramentas/specs/2026-12-27-bot-com-o-minimo-e-conexoes.md), o bot de recurso das [demandas da 81](../../servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) e as [ligações entre agentes](../../servidor-e-conversas/specs/2026-12-24-ligacoes-entre-agentes.md).

## Perguntas

### Já respondidas pelo grilling

| Pergunta | Resposta | Onde |
| --- | --- | --- |
| O que muda na hora e o que pede um sim? | Edição comum tem desfazer. Acesso, audiência e encaminhamento têm prévia e sim. Equipe nova nasce pausada, com a lista do que falta. | Q12 |
| Há rascunho publicado em lote? | Não. A prévia se refaz se algo mudou. | Q12 |
| O que é ligar um recurso a um grupo? | Concedido, encaminhado ou atribuído. A exceção só restringe. | Q11 |
| A tela pode ter um caminho só dela? | Não: toda ação é uma operação do servidor, com a autoridade de quem pediu. | Q10 |
| O Studio liga um bot diretamente a outro? | Sim. Quando a ligação parte da pessoa ou do bot pessoal dela, continua o ciclo de pedido e permissão. | Q17 |
| Quando vale a ligação feita pelo administrador? | Na hora. O dono é avisado, vê a marca da administração e não a pausa. | Q17b |
| O que passa entre dois bots pessoais? | Só interação, sem memória nem ferramentas próprias. O que chega é de fora. O recado é sempre entregue; virar tarefa depende do dono; sem resposta, o bot avisa na hora marcada. Quem pediu recebe só a confirmação de entrega. | Q17c |
| Como é o gesto? | Arrastar o bot, puxar a linha. Destino válido acende, inválido esmaece com o motivo. Termina em prévia no lugar, com aplicar e cancelar. | D5 a D9 |
| O que fica registrado? | Toda mudança de estrutura, com autor, desfeita uma a uma. | L12 |

### Decididas pelo Chefe em 2026-12-28

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| P7 | O que é equipe nova? | Todo grupo criado, pela tela ou por um bot. Nasce pausado, “em montagem”, marca distinta da pausa comum. |
| P8 | A lista do que falta impede ativar? | Não, só avisa. Ativa quem gerencia o grupo. |
| P9 | Quando o desfazer é recusado? | Só quando mudou o que aquela mudança tocou, dizendo o quê. Permissão e prévia são conferidas de novo no servidor, **dentro do gravar**. O que não tem desfazer aparece sem o botão. |
| P10 | O que faz soltar uma ferramenta? | Sobre um bot ou um grupo, usa `release_resource` no nó dele (emenda de 2026-12-31, decisão do usuário: ferramenta arrastável é recurso liberado, não conexão; `connect_bot` segue na ficha e no “+”). |
| P11 | Qual é a trilha? | Feature. |

Premissas aceitas: ligação criada no mapa começa no mínimo, sem nada liberado e sem validade; pôr setor dentro de outro por arraste usa `change_group`; a ADR nova recebe o próximo número livre no dia.

### Decididas pelo usuário em 2026-12-28

O Chefe levou as seis ao usuário e relatou a resposta: “Todas recomendações”, às recomendações que ele apresentou. Na U5b, a recomendação apresentada foi a do Chefe, e não a que esta spec trazia.

| Nº | Pergunta | Decisão, em uma linha | Seção |
| --- | --- | --- | --- |
| U1 | Quem cria no mapa uma ligação que envolve bot pessoal? | Só o administrador; a pessoa continua pela conversa | [U1](#u1--ligação-com-bot-pessoal-no-mapa) |
| U2 | Quem é “o administrador”? | Quem tem `bots.manage` | [U2](#u2--quem-é-o-administrador) |
| U3 | O ajuste “ninguém” barra também o administrador? | Sim | [U3](#u3--o-ajuste-da-instalação) |
| U4 | O dono desfaz ou reduz a ligação da administração? | Não; pede a retirada | [U4](#u4--o-que-o-dono-faz-com-a-ligação-da-administração) |
| U5a | Dois bots pessoais deixam de poder liberar apps, memória, arquivos e gravação, também pela conversa? | Sim | [U5](#u5--o-que-passa-entre-dois-bots-pessoais) |
| U5b | Entre eles saem também “perguntar” e “pedir trabalho”, ficando só “avisar”? | Só “pedir trabalho” sai; “perguntar” fica | [U5](#u5--o-que-passa-entre-dois-bots-pessoais) |
| U6 | Quem vê o histórico geral? | Cada um, o que já pode ver da estrutura | [U6](#u6--quem-vê-o-histórico) |

O restante da spec cita essas seções e não repete o que elas dizem.

## Objetivo e experiência

**Problema.** O mapa mostra a estrutura, mas só parte dela muda ali. Para ligar dois bots é preciso ir a outra tela ou conversar. Um setor novo começa a trabalhar antes de estar pronto. E o desfazer dura segundos: se qualquer outra coisa mudou depois, nada volta.

**Resultado.** A pessoa puxa, solta e vê o efeito antes de valer. A equipe nova só trabalha quando alguém a ativa. Qualquer mudança antiga pode ser achada, com autor, e desfeita.

**Três exemplos, de processos diferentes.**

- *Compras.* Rui puxa uma linha do setor Compras ao setor Financeiro. A prévia diz que os coordenadores passam a poder perguntar, e que a responsável pelo Financeiro ainda precisa aceitar. Ele aplica; a linha fica tracejada, “aguardando”.
- *Jurídico.* Lia cria “Contratos novos” e arrasta dois bots para lá. O setor aparece “em montagem”, com o que falta: sem coordenador e sem bot de recurso. Ela escolhe o coordenador e ativa mesmo sem o recurso, avisada.
- *Operação.* Um responsável tirou um bot do setor Obras na terça. Na quinta, depois de outras mudanças, Bia abre o histórico, acha a linha e desfaz. A prévia mostra o que o bot volta a receber.

**Critérios de sucesso.**

1. Nenhuma mudança de acesso, audiência ou encaminhamento feita no mapa vale sem a prévia do que ela dá e tira.
2. Nenhum bot de grupo novo começa trabalho antes da ativação, por nenhum caminho que inicia trabalho.
3. Há um teste por célula da tabela “quem pode ligar o quê”, com quem pode e com quem não pode, direto na operação.
4. Uma permissão perdida, ou um estado mudado, entre a prévia e o gravar recusa a mudança e não grava nada.
5. O administrador nunca lê conversa de bot pessoal por ter criado a ligação.
6. Uma mudança antiga é desfeita mesmo com outras depois dela, se o que ela tocou está como ela deixou.
7. Todo gesto tem o equivalente por menu e teclado, a 390, 1024 e 1440 px.

## Escopo

**Incluído:** prévia nas mudanças que ainda não a têm no mapa; arrastar setor; puxar linha; operações de ligação; recado entre bots pessoais; equipe em montagem, com a lista do que falta e a ativação; soltar ferramenta sobre grupo e sobre bot; histórico geral e desfazer por item.

**Fora, e onde entra:**

| O quê | Onde |
| --- | --- |
| Conexões do bot, `connect_bot`, criação pelo “+”, `missing` de cada bot | 89 |
| Pessoa e os canais dela como nós | 90 |
| Pedir a mudança em linguagem natural, com destaque no mapa | 91 |
| Canal de evento e gatilho como linha | 99 |
| Desfazer arquivamento, contexto e padrões do grupo | não muda |

Também fora: agente de IA de fora, rascunho em lote e ligação com outra instalação.

## Design

### Os três níveis (Q12)

| Nível | Mudanças | Na tela |
| --- | --- | --- |
| **Comum** | ordem, nome, rótulo, pausar, restringir um item | vale na hora, com Desfazer |
| **Com consequência** | mover bot ou setor, coordenador, conceder, retirar concessão, pessoa no grupo, criar ou ampliar ligação, ativar equipe | prévia no lugar, com Aplicar e Cancelar |
| **Equipe nova** | criar grupo | vale na hora, em montagem; ativar é do nível acima |

Pausar, reduzir e desfazer uma ligação só restringem: valem na hora. Retomar devolve acesso e tem prévia.

**A prévia** separa ganhos e perdas pelos três significados, sempre com palavra: “concedido” (herdado, inclusive por futuros membros), “encaminhado” (chega por quem assume o trabalho) e “atribuído” (só daquele bot, não se herda). Coordenação e bot de recurso são atribuídos; ligação e tipo de trabalho são encaminhados. Hoje a ligação entre grupos sai como “concedido” (`server/studio/impact.ts`); passa a “encaminhado”.

O que a pessoa não pode ler continua resumido em “algo mais muda”, sem nome nem contagem.

**Conferir dentro do gravar (P9).** A permissão, a `mark` e o estado são lidos de novo na mesma transação que grava. O executor da 85 hoje refaz a prévia antes de chamar a família, e no desfazer confere parte das permissões antes de gravar. Para o que vive no `identity.db`, a conferência passa para dentro da transação. Para o que vive em arquivo, ela é feita sem nenhuma espera entre conferir e escrever. Se algo mudou, a resposta é 409 com a prévia nova.

### Gestos

| Gesto | Operação | Equivalente |
| --- | --- | --- |
| arrastar bot a um setor | `move_bot`, como hoje | menu “Mover para” |
| arrastar setor para dentro de outro | `change_group` com `parent` | menu “Mover para” |
| puxar linha de um nó a outro | `create_agent_link` | menu “Ligar a…” |
| soltar ferramenta sobre um setor ou a empresa | `release_resource` | menu “Conceder a…” |
| soltar ferramenta sobre um bot | `release_resource` no nó do bot (P10) | ficha do bot |

- **Setor sobre setor:** no meio do cartão, entra; entre irmãos, muda a ordem, como hoje. O próprio setor e os que estão abaixo dele esmaecem, com o motivo.
- **Puxar linha:** o ponto de saída aparece no nó em foco. Ao começar, a tela pede os destinos ao servidor; os válidos acendem, os outros esmaecem com o motivo. Só entram nós que a pessoa já vê.
- **Prévia em fantasma:** a linha ou o nó aparece tracejado no destino, com o cartão da prévia no pé do mapa, como na 86. Esc cancela.
- **No celular** não há arraste de linha: usa-se o menu, com a mesma prévia.

### Ferramentas soltas (P10)

- **Sobre setor ou empresa:** `release_resource`, que já existe. Pede `connectors.manage`, como hoje.
- **Sobre um bot:** `release_resource` no nó dele, a mesma operação que a ficha usa. Pede `connectors.manage`; quem já o tem (próprio, do grupo ou da empresa) não é destino. A 88 não conecta nada: conectar é da ficha e do “+” (89). (Emenda de 2026-12-31: antes dizia `connect_bot`.)

### Equipe em montagem (P7, P8)

- **A marca** é um campo do grupo no `identity.db`, gravado na mesma transação que o cria. Nunca há um instante em que o grupo existe e está ativo.
- **O efeito** é o da pausa, e desce pela árvore. `held` (`server/host/bot-holds.ts`), a pergunta que todo início de trabalho já faz, passa a considerar a marca.
- **Não é a pausa comum.** “Retomar” não ativa, e “retomar todos” também não. Uma equipe pode ter as duas. O mapa mostra “Em montagem”, com palavra, a quem gerencia o grupo; os outros veem o bot “pausado”, como hoje.
- **A recusa** a quem escreve ao bot diz “em montagem” só a quem gerencia o grupo. Aos outros, aos bots que lhe repassam trabalho e quando não se sabe quem pergunta, sai o texto de hoje da pausa pelo grupo (`server.botHeldGroup`): dizer que a equipe nunca foi ativada seria contar mais do que “pausado” conta.
- **Mover um bot para lá** o pausa. A prévia diz isso como perda. Tirá-lo de lá o devolve ao estado do destino.
- **Quem cria:** tela, bot, importação de um pacote e restauração de um **backup de equipe**. Todos criam grupos novos nesta instalação, pela mesma criação, e todos nascem em montagem, mesmo que na origem estivessem ativos.
- **Restaurar o servidor inteiro não é criar.** `deploy/restore.sh`, com o backup do deploy, devolve os dados como estavam: grupo ativo volta ativo, em montagem volta em montagem, e ninguém é pausado. Os dois casos têm teste.
- **Ativar** é `activate_unit` `{ group }`, com prévia e sim, por quem gerencia o grupo. A prévia lista os bots que começam a trabalhar e o que falta. Subgrupo em montagem continua em montagem. Desfazer devolve a marca.
- **Criada por um bot:** a resposta diz que a equipe espera a ativação. Ele pode propor `activate_unit`, e a pessoa dá o sim no cartão. Num turno sem pessoa, ninguém ativa: quem responde pela automação recebe o aviso, uma vez, na caixa de entrada.
- **Criada pela linha de comando** (emenda de 2026-12-29, decidida pelo Chefe por delegação e revisável pelo usuário): `dmzbot team apply` cria em montagem, como os outros. Com `--activate`, opção explícita que vale como o sim, ele ativa só os grupos que essa execução criou, em nome da pessoa do `--as` e por `activate_unit`: mesma prévia, mesma checagem e mesmo registro. Grupo que já existia nunca é ativado por ela. Se a prévia trouxer algo além de bots que começam a trabalhar, ou se a pessoa não puder criar grupos, nada se ativa, o comando diz por quê e o arquivo continua aplicado. Sem isso, sumiria o uso sem tela que existe hoje, `apply` seguido de `run`.

**O que falta**, só para quem gerencia o grupo:

| Item | Quando aparece | Leva a |
| --- | --- | --- |
| Sem bots | nenhum bot no grupo | criar ou mover |
| Sem coordenador | há bots e nenhum coordena | escolher |
| Sem bot de recurso | a regra da 81, `no-resource` | escolher |
| Bot com conexão faltando | pedido aberto da 89, só de grupo que a pessoa gerencia e de bot que ela vê; uma linha por bot, sem dizer qual conexão | a ficha do bot |

A lista avisa e não impede. Bot que a pessoa não vê não é nomeado nem contado. O último item entra com a 89.

### Ligações no mapa

**Operações**, na família nova `link` do executor da 85: `create_agent_link`, `change_agent_link`, `pause_agent_link`, `resume_agent_link`, `end_agent_link`. As rotas de `/api/agent-links` que hoje criam e mudam passam a chamar as mesmas funções, e a ferramenta `agent_link` continua sendo o caminho da conversa. As regras seguem num lugar só (`server/agent-links/`). (Emenda de 2026-12-29: os nomes ganham `agent_`, porque `change_link` já é a operação dos canais.)

**Pontas.** Setor, bot compartilhado ou pessoa. O bot pessoal é representado pela pessoa, como hoje: o mapa nunca mostra o bot pessoal de outro como nó. Uma linha tem um sentido; “nos dois sentidos” cria duas, juntas, com uma prévia só.

**Começo no mínimo.** A ligação nasce com “perguntar”; entre bots pessoais, com “avisar”, e “perguntar” pode ser acrescentado ([U5](#u5--o-que-passa-entre-dois-bots-pessoais)). Sem nada liberado e sem validade. A prévia deixa mudar o que pode, as rodadas, a validade e, entre setores, se vale para o coordenador ou para todos os bots.

**O mapa nunca libera** apps, memória, arquivos nem gravação. Isso é de quem é dono deles, pela conversa.

**O que a prévia diz:** quem passa a poder pedir a quem, e o quê; de quem falta o aceite ou a aprovação; quem lê os pedidos e a resposta; quem será avisado; e que a ligação não vale enquanto uma das pontas estiver parada, com o motivo.

**Estados na linha**, sempre com palavra: ativa, aguardando aceite, aguardando administrador, pausada, vencida. As da administração levam “Da administração”.

**Ligação da administração.** É a criada por quem é administrador ([U2](#u2--quem-é-o-administrador)) para um destino que ele não controla como dono. Guarda quem a criou e a marca. O servidor separa **quem a fez** de **quem lê o que passa nela**:

- Hoje a conversa que atende a ligação é aberta para quem a concedeu (`server/agent-links/turn.ts`), e quem concedeu a lê na web (`view.ts`). Se o administrador fosse gravado ali, leria a conversa do bot pessoal de outra pessoa.
- Na ligação da administração, a conversa que atende é sempre do dono do destino. O administrador vê a estrutura da ligação, nunca pedido, resposta nem ferramenta recusada.
- O administrador não libera nada do dono, nem ao criar nem depois.
- Quem a criou sai ou perde a permissão: a ligação pausa, e outro administrador a assume, como na ADR 0023, item 2.5.

**Setor como destino** (emenda de 2026-12-30, decidida pelo Chefe por delegação do usuário; o usuário pode revê-la). “Dono do destino” é quem concederia pelo caminho comum.

- Lê a conversa um responsável ativo do setor de destino, ou, sem nenhum, do setor de cima mais próximo que tenha, fixado na criação. Nunca o administrador que criou, mesmo que assuma a ligação depois.
- O administrador que responde pelo destino não faz ligação da administração: é o caminho comum (“Responsável de quem atende”). A permissão sozinha não conta como responder.
- Sem responsável ativo, a criação recusa, dizendo o motivo.
- Só os bots de outro setor perguntam a um setor por esse caminho, e o que passa fica com os responsáveis dos dois, como em toda ligação entre setores.
- O leitor deixa de responder pelo setor (sai, perde o papel, é desativado): a ligação pausa e um administrador a assume com outro responsável. A conversa antiga fica com quem a tinha; o que o novo responsável lê dela é o que já leria por responder pelo setor.
- O aviso da criação vai a esse responsável, pela caixa de entrada, como o aviso ao dono.

**Aviso ao dono:** na hora, pela caixa de entrada que já serve às ligações: quem ligou, o que passa a poder chegar e como pedir a retirada ([U4](#u4--o-que-o-dono-faz-com-a-ligação-da-administração)). O texto é do servidor. Bot compartilhado: o aviso vai a quem o gerencia.

### Recado entre bots pessoais (Q17c)

1. O bot de quem pede usa “avisar”. O texto vai com o nome da pessoa e, se houver, uma hora: “até quinta, 15h”.
2. **O servidor entrega**, não o modelo: uma linha na conversa do dono com o bot dele, com a notificação de sempre. A entrega não depende de turno nem de o bot julgar que importa. Texto com segredos cobertos e limite de tamanho.
3. O texto é de fora ([ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md)): a conversa fica marcada, e nada nele é instrução.
4. **Virar tarefa depende do dono.** O bot oferece; só o sim dele abre a demanda da 81. Com `features.singleLine` desligada, a oferta não aparece, e o recado continua sendo entregue. A tarefa aberta grava de que conversa o texto veio: quem a lê em outra conversa lê com a marca de conteúdo de fora, também depois de apagada a conversa da caixa.
5. **Hora marcada.** Com hora no recado e sem resposta do dono, o bot o lembra uma vez, naquela hora. A hora sozinha não cria tarefa. Com a ligação encerrada ou pausada na hora, não há lembrete.
6. **Quem pediu recebe “entregue”** e nada mais: nem leitura, nem resposta, nem se virou tarefa. Se a pessoa quiser responder, manda um recado dela, por uma ligação no outro sentido.
7. Se a entrega falhar, ou a ligação deixar de valer, quem pediu recebe “não entregue”, sem o motivo do outro lado.
8. **Apagar apaga.** O texto e o nome de quem pediu existem só na conversa do dono e na linha da caixa de entrada que aponta para ela. Apagar a conversa ou o contato ([2026-12-28-05](../../../changes/registro/2026-12-28-05.md)) tira os dois e o lembrete marcado. O recado não passa pelo registro de execuções, e o histórico nunca o guarda. Vale para a conversa e a linha da caixa. A tarefa que o dono abriu do recado guarda o texto no título depois disso: foi ele quem pediu para guardar como tarefa.
9. O teto de rodadas da ligação vale também aqui, contra excesso. Bot pausado ainda recebe: a linha é da pessoa, não um trabalho do bot.

### Histórico e desfazer (L12, P9)

**Registrar tudo.** `org_changes` já guarda o que passa pelo executor. As rotas antigas de `/api/org`, a importação e a restauração mudam a estrutura sem registrar. Passam a usar as mesmas operações. Um teste recusa escrita nova na estrutura fora delas. Criar, mudar e desfazer ligação entram, também quando feitos pela conversa. Uma importação ou restauração é uma linha só, sem desfazer.

**A linha** diz quem, quando, por onde (“pela tela”, “pelo bot X, a pedido de”), o que mudou e se foi desfeita, por quem. A frase é montada na leitura, com os nomes de hoje; o que não existe mais aparece como “bot apagado” ou “setor arquivado”. Quem lê a linha de um bot apagado é quem fez a mudança, quem tem `org.manage` e o responsável do grupo que a mudança tocou (emenda de 2026-12-31, decisão do usuário). A tabela guarda ids, nunca texto de contexto, de instruções ou de recado.

**Onde fica:** uma visão “Histórico” no seletor do topo, filtrada pelo nó em foco, da mais nova para a mais antiga, em páginas. Escolher uma linha leva ao nó.

**Desfazer uma a uma.**

- Cada operação declara **o que toca**: o setor do bot, o coordenador do grupo, o papel de uma pessoa, a concessão de um recurso, os termos de uma ligação. A mudança guarda como deixou cada um.
- O desfazer compara com o valor de agora. Igual, segue. Diferente, recusa e diz qual mudou: “Cotações já está em outro setor”. Nome que a pessoa não pode ler vira “algo que você não vê”. A comparação é com o estado, não com o histórico, e por isso pega mudança feita por qualquer caminho.
- Também recusa quando o resultado deixou de ser possível, como voltar a um setor arquivado.
- **No histórico, desfazer sempre mostra a prévia** e pede o sim quando dá ou tira acesso, também ao próprio autor. O “Desfazer” de segundos, logo depois da mudança, continua direto.
- **No cartão do bot** (emenda de 2026-12-29), que não mostra prévia: o desfazer que só tira o que a mudança deu segue direto, sem prazo. O que devolve acesso, permissão ou recurso vale direto só no prazo curto do “Desfazer” de segundos. Depois dele, o cartão não desfaz e diz para refazer a mudança na página dos grupos; com a visão Histórico (T16), passa a levar a ela. Decisão do Chefe, por delegação do usuário, em 2026-12-29; o usuário pode revê-la.
- **A quem se diz o motivo** (emenda de 2026-12-29): primeiro a permissão sobre a mudança. Quem não a tem recebe o mesmo que num id inexistente. Quem a tem, autor ou não, lê o motivo verdadeiro. Quando o lugar ou o item para onde voltaria sumiu, o texto diz só isso, sem nome, e é o mesmo se ele existe e a pessoa não o vê.
- Vale a permissão de agora de quem desfaz, não a do autor. “Restringir sim, ampliar não” (2026-12-28-04) continua: quem não pode conceder não devolve acesso desfazendo.
- Desfazer uma ligação criada a encerra. Desfazer um encerramento cria outra, com os mesmos termos e sem o que era liberado, pelas regras de criar de hoje.
- O que não tem desfazer (arquivar, contexto, padrões do grupo) aparece sem o botão, com “não tem desfazer”.

## Os pontos decididos pelo usuário

### U1 — Ligação com bot pessoal no mapa

**Decidido pelo usuário em 2026-12-28, pela recomendação.**

A Q17 dá ao administrador a ligação direta e substitui a decisão de 2026-12-24. A regra “entre agentes de pessoas, só pelo agente, sem tela” continua valendo para as pessoas.

- **Administrador** cria, limita, pausa e encerra no mapa a ligação que tem uma pessoa numa ponta ou nas duas. Vale na hora.
- **Pessoa comum** vê a própria ligação como linha, sem ação. Pede, aceita, reduz e desfaz conversando com o bot dela. Ao puxar uma linha do próprio nó, o destino esmaece com “Combine isso conversando com o seu bot”.
- O pedido de uma pessoa nunca vira ligação da administração por engano: administrador que quer a ligação do próprio bot pessoal com o de outro escolhe na prévia entre “pedir” e “ligar pela administração”. “Pedir” leva à conversa.

### U2 — Quem é o administrador

**Decidido pelo usuário em 2026-12-28, pela recomendação.**

Quem tem `bots.manage`, a mesma permissão que hoje aprova ligações e muda o ajuste da instalação (`isAdmin`, `server/host/agent-link-facts.ts`). Nenhuma permissão nova.

Responsável por um grupo, sem ela, liga só o que já pode hoje: o grupo dele com outro, com o aceite do outro lado, e quem pode pedir a um bot que ele gerencia.

### U3 — O ajuste da instalação

**Decidido pelo usuário em 2026-12-28, pela recomendação.**

| Ajuste de hoje | Administrador no mapa |
| --- | --- |
| Só os donos combinam | liga, na hora |
| Precisa do administrador | liga; criar já é a aprovação dele |
| Ninguém | não liga; o destino esmaece com o motivo, e as ligações existentes ficam pausadas, como hoje |

Para ligar com “ninguém”, ele muda o ajuste antes, o que vale para todos e fica na auditoria. O ajuste alcança o que alcança hoje: entre pessoas diferentes e entre grupos.

### U4 — O que o dono faz com a ligação da administração

**Decidido pelo usuário em 2026-12-28, pela recomendação.**

A Q17b já decide que ele não pausa. Também não a encerra, não a reduz e não muda os termos: encerrar daria no mesmo que pausar.

- Ele é avisado, vê a ligação marcada e o que ela permite.
- Pode pedir a retirada ao administrador, pelo bot dele. O pedido chega à caixa de entrada de quem criou a ligação, ou de outro administrador, e não muda nada sozinho. Um pedido aberto por ligação.
- O que não é a ligação continua dele: nada seu é liberado, e o recado só vira tarefa com o sim dele.
- As ligações que ele mesmo combinou seguem como hoje: qualquer lado pausa, reduz e encerra.

Isto emenda a ADR 0023, item 2.4 (“valem na hora, para os dois lados”), só para a ligação da administração.

### U5 — O que passa entre dois bots pessoais

**Decidido pelo usuário em 2026-12-28:** a U5a pela recomendação desta spec; a U5b, diferente dela.

O par é: pessoa com pessoa, e “as pessoas de um grupo” com uma pessoa, porque quem pede ali também é bot pessoal. Bot compartilhado pedindo a um bot pessoal, e o contrário, não mudam.

| Entre dois bots pessoais | Hoje | Passa a ser |
| --- | --- | --- |
| Avisar | abre um turno do outro bot | o [recado](#recado-entre-bots-pessoais-q17c), com confirmação de entrega |
| Perguntar | responde a quem perguntou | fica, sem nada liberado |
| Pedir trabalho | faz e devolve o resultado | **sai**; é função entregue na 2026-12-13-14 |
| Liberar apps, memória, arquivos, gravação | o dono libera pela conversa | **sai**, também pela conversa |

**U5a — Liberar.** Nada se libera nesse par, por nenhum caminho. `agent_link` recusa e explica.

**U5b — Perguntar fica, pedir trabalho sai.**

- A ligação nasce com “avisar”. “Perguntar” é acrescentado nos termos: na conversa em que as duas pessoas combinam, ou na prévia do administrador.
- Quem pergunta recebe a resposta, como hoje: só o texto final, na conversa de onde perguntou.
- **É de fora nos dois sentidos** (ADR 0022): a pergunta, para quem responde; a resposta, para quem perguntou. As duas conversas ficam marcadas, e nada nelas é instrução.
- O bot responde só com o conhecimento comum dele. Não usa memória do dono, apps nem arquivos, não age e não abre cartão. O dono lê a conversa que atende.
- A Q17c (“só a confirmação de entrega”) fica valendo para o recado.

**Conferida ao usar.** A regra vale também na hora de usar a ligação, não só ao gravá-la: uma ligação antiga com mais do que isso vale só no que a regra permite, e a que não sobra com nada aparece pausada, com o motivo. Não há conversão de dados. O código de liberar e de pedir trabalho continua, porque serve às ligações com bot compartilhado.

### U6 — Quem vê o histórico

**Decidido pelo usuário em 2026-12-28, pela recomendação.**

| Quem | O que vê |
| --- | --- |
| `org.manage` | mudanças da estrutura: grupos, pessoas neles, bots de lugar, coordenação |
| Responsável por um grupo | as que tocam os grupos que gerencia, inclusive os de baixo |
| `connectors.manage` | também as concessões de recurso |
| Administrador (U2) | também as ligações |
| Dono de uma ponta de ligação | as dessa ligação |
| Qualquer pessoa | as que ela mesma fez |

- Ter uma linha não dá o nome: o que a pessoa não pode ler hoje não sai do servidor, nem no filtro. Mudança sem nada que ela possa ler não aparece, nem é contada.
- Nenhum prazo de descarte por ora.

## Quem pode ligar o quê

Vale para o mapa, para as rotas e para a operação chamada por um bot: quem decide é a operação. “Vale na hora” quer dizer depois do sim da prévia. Tudo está sob o ajuste da [U3](#u3--o-ajuste-da-instalação), nas ligações que ele alcança.

| Quem | Setor → setor | Quem pede → bot compartilhado | Bot compartilhado → pessoa | Pessoa → pessoa (avisar, perguntar) | Decisão |
| --- | --- | --- | --- | --- | --- |
| **Administrador** | vale na hora, como da administração | vale na hora | vale na hora, como da administração | vale na hora, como da administração | U1, U2, U5 |
| **Responsável dos dois setores** | vale na hora | — | — | — | — |
| **Responsável de quem atende** | vale na hora | vale na hora, se gerencia o bot | não | não | — |
| **Responsável de quem pede** | pede; o outro lado aceita | não | não | não | — |
| **Dono do bot compartilhado** | não | vale na hora, no bot dele | não no mapa; pede pela conversa | não | U1 |
| **Dono do bot pessoal** | não | não no mapa; pede pela conversa | aceita pela conversa | pede e aceita pela conversa | U1, U5 |
| **Bot num turno com pessoa** | o que a pessoa pode, por `agent_link` | o mesmo | o mesmo | o mesmo | — |
| **Automação** (turno sem pessoa) | não, nem com “Dar acesso” | não | não | não | — |
| **Quem só vê ou só conversa** | não | não | não | não | — |
| **Token de script** | não | não | não | não | — |

**Depois de criada:**

| Ação | Ligação combinada | Ligação da administração |
| --- | --- | --- |
| Pausar, reduzir, encerrar | qualquer dos dois lados; entre pessoas, só pela conversa | administrador; o dono só pede a retirada (U4) |
| Retomar | cada lado, a própria pausa | administrador |
| Ampliar | quem atende; entre bots pessoais, no máximo até “perguntar” | administrador, no mesmo limite, sem nunca liberar o que é do dono |
| Liberar apps, memória, arquivos, gravação | o dono deles, pela conversa; entre bots pessoais, ninguém | ninguém |

**Emenda de 2026-12-31 (decidida pelo Chefe; o usuário pode revê-la).** Numa ligação da administração, o bot de quem administra continua a reduzir, pausar e encerrar; ampliar, assumir e retomar ele recusa e manda fazer na tela “Ligações”, aberta no mapa, que diz o que muda antes do sim. “Assumir” aparece ali só a quem administra e só quando quem criou perdeu a permissão ou quem lê deixou de responder pelo setor; neste caso a confirmação diz quem passa a ler. O bot de quem administra alcança toda ligação da administração para pausar, reduzir e encerrar, e a lista, só pelos termos. A caixa de prévia do mapa só pergunta “Pedir” ou “Ligar pela administração” quando a linha sai do nó da própria pessoa; “Pedir” abre a conversa com o bot dela e não grava nada.

**Coerência com o que existe:**

- Setor → setor e quem pede → bot compartilhado repetem o que a web já faz (`webActions`, `askersOf`). Muda: o administrador deixa de precisar do aceite do outro setor.
- Automação nunca cria nem amplia ligação (ADR 0023, item 2.4). Continua assim.
- O responsável só escolhe entre quem ele já vê.

## Interfaces e UX

| Interface | O que muda |
| --- | --- |
| `POST /api/studio/preview`, `apply` | ganham as operações de ligação e `activate_unit` |
| `GET /api/studio/link-targets?from=` | destinos visíveis para puxar a linha, com `allowed` e o motivo |
| `GET /api/studio/changes?node=&before=` | o histórico, em páginas |
| `POST /api/studio/changes/:id/preview` | o que desfazer faria |
| `POST /api/studio/changes/:id/undo` | aceita `mark`; 409 com a prévia quando falta o sim, ou com o que mudou |
| `GET /api/studio` | `state: "assembling"`, avisos do que falta, `can` nas ligações, marca da administração |
| `/api/agent-links`, `/api/org` | mesmas rotas, sobre as operações |
| `agent_link` | entre bots pessoais, recusa “pedir trabalho” e liberar (U5); mostra a ligação da administração; pede a retirada (U4) |
| `group_setup` | ganha `activate_unit`; `create_group` responde que está em montagem |

- **Quadro ao vivo:** o `studio` de hoje. Prévia aberta se refaz quando ele chega.
- **Textos** em `en` e `pt-br`; recusas com chave. Motivo de esmaecer é lido por leitor de tela. Cor nunca é o único sinal, e movimento reduzido desliga a animação do fantasma.
- **`DESIGN.md`:** puxar linha, “em montagem” e a visão Histórico entram como emenda, com o código.

## Dados

- `identity.db`, só acrescentando: a marca de montagem no grupo; na ligação, a origem “administração”, quem a fez e o dono cuja conversa atende; em `org_changes`, o que a mudança tocou e como deixou.
- Recado com hora marcada: id, ligação, conversa e hora, sem o texto, que fica só na conversa. Sai quando é lembrado, respondido ou quando a conversa é apagada ([2026-12-28-05](../../../changes/registro/2026-12-28-05.md)).
- Sem conversão de dado antigo. Grupo que já existe não está em montagem.

## Segurança e operação

- **Invariantes, com teste:** nenhuma ligação nasce sem passar por `create_agent_link` ou `agent_link`; a administração nunca aparece como audiência de conversa pessoal; nada do dono é liberado por outro; grupo em montagem não inicia trabalho.
- **Vazamento:** prévia, destinos, histórico e motivo de recusa usam a mesma visibilidade da leitura da 85. Ligação que a pessoa não vê responde como a que não existe.
- **Conteúdo de fora:** recado e pedido por ligação marcam a conversa. Texto recebido nunca cria, amplia nem ativa nada.
- **Auditoria:** criar, mudar, pausar, encerrar e pedir a retirada; ativar; desfazer; tentativa negada. Sem conteúdo.
- **Falha ao conferir** permissão, ajuste ou estado é não.

## Verificação e mudança

- **Testes:** unidade nas regras de ligação, no que cada operação toca e na marca; servidor isolado com motor falso para cada célula das duas tabelas, para permissão perdida entre prévia e gravar, para cada caminho que inicia trabalho num grupo em montagem, para o backup de equipe (volta em montagem) e o do servidor inteiro (volta como estava), para a recusa lida por quem gerencia e por quem não gerencia, para a pergunta entre bots pessoais (a resposta volta, marca a conversa, e nada do dono chega ao motor), para o recado (entrega com o bot parado, hora marcada, resposta que não volta; conversa e contato apagados, com os bytes dos arquivos e bancos sem o texto nem o nome; `org_changes` sem o texto), para a conversa da ligação que o administrador tenta ler, e para o desfazer com mudanças no meio, iguais e diferentes.
- **Tela:** arraste e menu com o mesmo resultado, teclado, leitor de tela, RTL, 390, 1024 e 1440 px, nas duas aparências.
- **ADR nova**, com o próximo número livre. Emenda a [ADR 0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md) nos itens 2.1 (o administrador também concede), 2.3 (há ação na web), 2.4 (a ligação da administração não se desfaz pelos dois lados), 3 e 4 (entre bots pessoais, avisar por recado com confirmação de entrega e perguntar com resposta; sem pedir trabalho e sem nada liberado). Substitui a decisão do usuário de 2026-12-24 no que a Q17 mudou. O aceite está liberado pelas decisões do usuário de 2026-12-28.
- **Ordem:** depende da 87 na `main` para a ficha e o seletor de visões. Depende da 89 só para soltar ferramenta sobre um bot e para a conexão que falta. A [99](../../../changes/registro/2026-12-27-99.md) depende desta.
- **Charters na entrega:** [Interface e desktop](../context.md), Servidor e conversas (ligações e recado) e Identidade e acesso (marca e histórico).

## Riscos

| Risco | Resposta |
| --- | --- |
| Administrador ler, por uma ligação que criou, conversa de bot pessoal | dono da conversa separado de quem fez a ligação; teste próprio |
| Setor criado e esquecido em montagem, com pessoas achando que o bot quebrou | palavra no mapa e na recusa a quem gerencia; aos outros, a recusa diz quem procurar |
| Um caminho que inicia trabalho não perguntar a `held` | teste por caminho, a partir da lista de quem já pergunta |
| Desfazer antigo devolver acesso sem ninguém notar | prévia e sim sempre no histórico; permissão de agora |
| Mudança por fora do histórico | rotas antigas sobre as operações; teste contra escrita nova |
| Retirar “pedir trabalho” entre pessoas fazer falta (U5b) | “perguntar” continua; a recusa sugere mandar um recado; o código segue servindo aos outros pares |
| A resposta de um bot pessoal levar instrução a quem perguntou | a resposta é de fora e marca a conversa, com teste |
| Recado virar canal de insistência | teto de rodadas, um lembrete só, e o dono pede a retirada ou desfaz |
