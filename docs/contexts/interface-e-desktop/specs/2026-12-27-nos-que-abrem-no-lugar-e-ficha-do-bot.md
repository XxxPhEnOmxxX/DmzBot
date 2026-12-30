# Spec — Nós que abrem no lugar e ficha do bot (2026-12-27-87)

Mudança [2026-12-27-87](../../../changes/registro/2026-12-27-87.md), Studio S3. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (Q e D), [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (C-Q, L, N e I) e [grilling da linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) (R). **Aprovada pelo Chefe em 2026-12-27, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md); U1 e U2 respondidas com sim pelo usuário em 2026-12-28.** [Plano](../plans/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md).

Contratos usados: a [leitura e as operações da 85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md), o [Studio da 86](2026-12-27-studio-como-pagina-inicial.md), as [linhas e o operador da 82](../../servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md), as [demandas da 81](../../servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) e os [canais da 84](../../integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md).

## Perguntas

### Já respondidas pelo grilling

| Pergunta | Resposta | Onde |
| --- | --- | --- |
| O que é nó e o que é ficha? | Nó para o que tem estrutura: ferramentas, memória, pastas, skills, rotinas, ligações e canais. Ficha para atributo. | Q9 |
| Quantos abrem juntos? | Um por vez em cada bot. | Q9 |
| Quando abre no lugar e quando abre modal? | No lugar, o rápido e visual. Em modal, vários campos ou lista longa. O modal nasce do nó, e modal não abre modal. | D10 |
| Onde fica a chave de cada item? | No próprio item, com a origem. Cartão ao lado só para ler conteúdo. | D6 |
| O que pede confirmação? | Edição comum tem desfazer. Acesso, audiência e encaminhamento têm prévia e sim. | Q12 |
| A tela pode ter um caminho só dela? | Não: toda ação é uma operação do servidor, que serve à tela e ao bot. A exceção é canal, só pela web. | Q10, N3 |
| Uma exceção no bot pode ampliar o acesso? | Não, só restringe. | Q11 |
| Onde ficam o quadro, a linha de operação e assumir? | São visões do Studio, nesta mudança. | I12, L9 |
| Quando entram o nó de canal e o modal de conexão? | Aqui, com o Telegram (94). | I10 |
| Preferência nova do bot pessoal tem tela? | Não: é dita na conversa. | N1, N2 |

### Decididas na aprovação

O grilling não respondia a estes pontos. O Chefe decidiu todos em 2026-12-27 pela recomendação, por delegação, com quatro emendas: a visão Operação, a ampliação que passa do bot em foco, as células a fechar e o exercício da U2.

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| E1 | Qual é a trilha? | Feature, como a 86. |
| E2 | Onde fica a ficha: painel lateral ou no mapa? | No mapa: é o próprio cartão do bot, aberto. Painel lateral recriaria a janela que sai e tomaria o lugar do chat. |
| E3 | Bloquear app e skill herdados usa as rotas de hoje ou operações? | Duas operações novas no executor da 85, `set_bot_app` e `set_bot_skill`, como `set_bot_servers`. Dão ao bot o mesmo caminho e à tela a mesma prévia. |
| E4 | O que substitui a busca da janela? | A busca do Studio também acha configurações: “voz”, com um bot em foco, leva ao campo dele. |
| E5 | O que o modo simples mostra? | Tudo o que o painel simples faz hoje, nos mesmos lugares. O que hoje só existe no avançado continua só nele. |
| E6 | Como o quadro e a operação aparecem? | Duas visões a mais no seletor do topo, “Demandas” e “Operação”, filtradas pelo nó em foco. |
| E7 | As preferências que o bot pessoal já tem na tela saem, por N1? | Não. N1 vale para as novas (silêncio, canal preferido, apresentação a terceiros). Tirar as de hoje perderia função. |
| E8 | A entrega espera a 81, a 82, a 84 e a 94? | Não: configuração primeiro, quadro e operação depois, canal por último. Cada parte entra quando o contrato dela está na `main`. |
| E9 | As emendas ao `DESIGN.md` estão aprovadas? | Sim, com entrada junto do código, como na P3 da 86. |

### Do usuário

| Nº | Pergunta | Recomendação | Até a resposta |
| --- | --- | --- | --- |
| U1 | **Exclusão de arquivos.** Posso apagar a janela e o painel de configuração do bot na última fatia, depois que o teste de paridade provar que o Studio faz tudo o que eles fazem? Lista em “O que sai”. | Sim. Duas telas para o mesmo ajuste divergem, e o `DESIGN.md` proíbe a segunda. | Os arquivos ficam, sem entrada na tela. |
| U2 | **Segurança.** Hoje, quem só conversa com um bot, ou só o vê, recebe as instruções dele, a pasta de trabalho, os comandos sempre permitidos e as escolhas de ferramentas. O Studio, por outro lado, já esconde dessa pessoa os recursos do bot. O servidor deve parar de mandar esses quatro a quem não edita nem gere o bot? | Sim. Instruções podem trazer regra interna, e essa pessoa não consegue mudar nada ali. | Nada muda: ela vê o mesmo que vê hoje, e nada além. |

### Respondido pelo usuário

Em 2026-12-28 o Chefe apresentou seis perguntas juntas, e o usuário respondeu **“Todas recomendações”**. As duas desta mudança, como foram perguntadas:

- **U1:** “Apagar a janela e o painel de configuração do bot na última fatia da 87, depois da paridade verde? Recomendo sim.” Antes ele foi avisado da correção da lista: `side-panel.ts` fica e `page-registry.ts` entra. A T16 está liberada com a lista do plano; arquivo fora dela volta ao usuário.
- **U2:** “Parar de mandar instruções e configuração do bot a quem não edita nem gere? Foi provado em servidor: quem só conversa ou só vê o bot recebe as instruções inteiras, a pasta, os comandos permitidos e as escolhas de ferramentas. Recomendo sim, como correção agora.” Feita na T2.

A U2 foi exercitada em 2026-12-27; o resultado e o efeito do sim estão em “Segurança e operação”. Não há dependência nova. Nenhum segredo muda de lugar nem ganha leitura.

## Objetivo e experiência

**Problema.** Configurar um bot é navegar: 17 seções numa coluna no modo avançado; no simples, abas, oito páginas e 14 janelas. O mapa mostra o que o bot tem, mas para mudar é preciso sair dele. Origem, efeito e chave ficam em telas diferentes.

**Resultado.** A pessoa abre no mapa a coisa que quer mudar, vê de onde ela vem e muda ali. O que é do bot em si fica na ficha, numa página só, sem abas.

**Três exemplos, de processos diferentes.**

- *Compras.* Rui abre “Ferramentas” no bot Cotações. O servidor `estoque` está “herdado de Compras”; ele desliga a chave, e o item passa a “bloqueado aqui”, com Desfazer. Mais tarde religa: antes, a prévia diz o que o bot volta a alcançar.
- *Jurídico.* Lia abre “Memória”, clica em `prazos.md` e lê o texto num cartão ao lado. Em “Editar”, um modal abre o arquivo. O bot gravou no meio tempo; ela escolhe entre recarregar e sobrescrever, sem perder o que escreveu.
- *Suporte.* Uma linha do bot Atendimento aparece “travada” em Operação. Bia, operadora, abre a linha, assume, responde e devolve. Caio, que só conversa com o bot, vê a própria linha e não vê essa. Nem o dono do bot a veria sem ser operador.

**Critérios de sucesso.**

1. Cada linha das matrizes tem um teste que faz no Studio o que a tela de hoje faz, com quem pode e com quem não pode.
2. Para cada perfil de pessoa, o Studio não mostra campo, item, nome nem contagem que as telas de hoje não mostrem a ela.
3. Do mapa a qualquer atributo do bot: no máximo dois cliques e nenhuma troca de aba.
4. Nenhum rascunho se perde ao fechar o nó, afastar o mapa ou abrir outro bot.
5. Todo link que hoje abre a configuração chega ao campo certo.
6. Tudo funciona por teclado, por toque e com leitor de tela, a 390, 1024 e 1440 px.

## Escopo

**Incluído:** nó que abre no lugar para as sete famílias (Q9); chave por item (D6); cartão de leitura; ficha do bot; modais (D10); links profundos e busca; ficha no celular; controles do setor, inclusive bot de recurso (81); operadores (82); visões Demandas e Operação, com assumir e devolver (I12, L9); nó de canal, ligação, modal de conexão e conversa de teste (I10, L10); retirada da janela e do painel, se a U1 for sim.

**Fora, e onde entra:**

| O quê | Mudança |
| --- | --- |
| Criar ligação puxando uma linha, soltar ferramenta sobre um bot, equipe pausada, histórico geral | 88 |
| Bot que nasce com o mínimo, modelos de bot | 89 |
| Pessoa e os canais dela | 90 |
| Pedido em linguagem natural com destaque no mapa | 91 |
| WhatsApp, grupos, aviso iniciado pelo bot, gatilhos | 95 a 99 |
| Ligar `features.singleLine` | último passo do roadmap |

Também fora: configuração nova de bot; mudar quem pode o quê, salvo a U2; as telas gerais de Apps, Cofre, Skills e Uso, que continuam onde estão.

## Design

### Abrir no lugar (Q9, D10)

- **O que abre.** Um grupo de recursos (“Memória · 4”) ou o próprio bot, que vira a ficha. Abrir outro no mesmo bot fecha o anterior; em bots diferentes, os dois ficam.
- **Tamanho.** 360 px para nó e 440 px para a ficha, medidos na tela. Altura de até 70% do mapa, com rolagem dentro. A árvore abre espaço, e o nó clicado não sai do lugar.
- **Câmera.** Abaixo do zoom 1, abrir aproxima até 1, com o nó inteiro à vista. Fechar não desfaz o movimento. Afastar além de 0,78 mostra o nó como resumo; ao aproximar, ele volta como estava.
- **Fechar.** Esc, o botão do nó ou clicar no título. A ordem do Esc passa a ser: modal, cartão de leitura, barra, nó aberto, prévia, seleção.
- **Rascunho.** Texto não salvo fica guardado por bot e campo enquanto a página está aberta, e o nó fechado mostra “Rascunho”. Recarregar ou sair do app com rascunho pede a confirmação do navegador.
- **Leitura.** O nó desenha o que já veio da 85 e só ao abrir pede o detalhe à rota da família. Relê em cada quadro `studio` e quando um turno do bot termina, porque arquivo gravado pelo bot no disco e app desconectado não geram quadro.
- **Falha.** “Não carregou” e “Tentar de novo” dentro do nó. O resto do mapa continua.

### Três lugares de edição

| Lugar | Para | Exemplo |
| --- | --- | --- |
| no item ou no campo | uma chave, uma escolha curta, uma linha de texto | bloquear ferramenta, nome, modelo |
| cartão ao lado | só ler | arquivo de memória, texto de skill, entregas de webhook |
| modal | texto longo, vários campos, lista longa | instruções, editor de memória, limites de um app, rotina |

- O modal usa `.ui-modal` e `useModalDialog`. Ele nasce do nó que o abriu e devolve o foco a ele.
- Modal não abre modal: a confirmação que hoje é outra janela vira um passo dentro do mesmo modal, com “Voltar”.
- Abrir o cartão de leitura fecha o anterior. “Editar” no cartão troca-o pelo modal.

### Mudar e desfazer (Q12)

| Mudança | Na tela |
| --- | --- |
| atributo, restrição, texto | vale na hora, com “Desfazer” por 10 s |
| devolver acesso a item bloqueado, abrir a mais pessoas, novo operador, modo de aprovação mais livre, enviar em seu nome sem perguntar | prévia no nó, com “Aplicar” e “Cancelar” |
| desligar uma skill da biblioteca, que a tira de todos os bots | vale na hora, com “Desfazer”: é restrição |
| ligar uma skill da biblioteca, ou “pôr em todos os bots” | prévia que diz quantos bots a recebem, com “Aplicar” e “Cancelar” |
| apagar arquivo, skill, rotina ou bot; trocar a chave da API | confirmação, como hoje |

- “Desfazer” grava de volta o valor anterior pela mesma rota, só se o campo ainda tem o valor que a pessoa pôs. Se outra pessoa mudou, diz isso e não grava.
- Uma recusa do servidor devolve o campo ao valor dele e mostra o motivo no próprio campo.
- **Regra geral.** Quando o efeito passa do bot em foco e amplia o que outros bots alcançam, é prévia com sim (Q12). Vale para skill da biblioteca e para o ajuste de um perfil de capacidades. Se passa do bot e só restringe, vale na hora, com o alcance dito antes. O “Desfazer” de uma restrição devolve só o que ela tirou e não pede prévia.
- As confirmações que hoje existem continuam; nenhuma é criada além das da tabela.

### Itens, origem e chave (D6, Q11)

- Cada item mostra nome, origem e chave: “próprio”, “herdado de Compras”, “bloqueado aqui”. De onde vem só é dito a quem a 85 já diz.
- A chave age **neste bot**. Se o efeito passa dele, o texto diz antes: desligar uma skill da biblioteca muda-a para todos os bots.
- Item sem ação permitida não tem chave, e sim o motivo, vindo de `can`.
- `set_bot_app` `{ bot, app, blocked }` e `set_bot_skill` `{ bot, skill, blocked }` seguem `set_bot_servers`: comum ao bloquear, prévia e sim ao desbloquear, com a permissão que a rota de hoje exige. Por ora só pela tela: pelo bot, mudam o catálogo de ferramentas. Desbloquear um app devolve o nível e as contas que ele tinha, ditos na prévia. Desbloquear skill mantém a leitura obrigatória do texto quando a origem é importada.
- Bloquear um servidor num bot que usava “todos” cria a lista. Por isso o nó de ferramentas diz “usa todos” ou “usa uma lista” e oferece “Usar todos”, com prévia.
- `withheld` não abre: “Você não vê os recursos deste bot”.

### A ficha do bot

Uma página, sem abas, em blocos nesta ordem. Bloco sem nada para aquela pessoa não aparece.

| Bloco | Conteúdo |
| --- | --- |
| Topo | avatar, nome, cargo, estado, “Conversar”, “⋯” |
| O que falta | configuração incompleta e o que espera um sim |
| Quem é | descrição, instruções, estilo de resposta |
| Como trabalha | modelo, raciocínio, reservas, conferência, turnos leves |
| Onde trabalha | computador, navegador |
| O que pode fazer sozinho | aprovação, envio em seu nome, sempre permitido, capacidades, rede |
| Voz e avisos | voz, chamada, notificações |
| Quem usa | pessoas, setor, operadores |
| De fora para dentro | API do bot, webhooks |
| O que fez | biblioteca, histórico, uso |

- Cada linha mostra o valor atual e muda ali. Linha que precisa de modal mostra o resumo e abre-o.
- As famílias com nó não se repetem na ficha: uma linha “Ferramentas · 6, Memória · 4…” abre o nó. No simples, onde os itens não estão no mapa, essa linha é o caminho.
- `ProposalStatus` fica na linha do campo que espera o sim, e não só no bloco “O que falta”.

### De onde se chega

- **Pelo mapa:** “Configurar” no menu do bot, ou F2 no nó. O clique continua abrindo o chat, como na 86.
- **Pelo chat:** o nome do bot no cabeçalho. Com o mapa à vista, a ficha abre nele e o chat fica. Com o chat expandido, ou sem espaço para os dois, o mapa volta ao lugar do chat com a ficha aberta, e “Voltar à conversa” retorna.
- **Por link:** `openBotSettings(section, { botId, page, anchor })` continua sendo a única porta. A tabela `SECTION_TARGET` passa a apontar para nó, bloco ou modal, e um teste percorre as 17 seções e todas as páginas.
- **Pela busca:** acha por rótulo, sinônimo e nome de app, com os textos de `sections.ts`.

### Celular

Não há nó flutuante. A ficha é uma página cheia, aberta pela lista ou pelo chat, com os mesmos blocos. Cada família é uma linha que se expande na própria página, uma por vez. Cartão de leitura e modal ocupam a tela. Voltar fecha um nível por vez. Ao girar, o que estava aberto e o rascunho continuam.

### Setor e empresa

- O nó do setor abre com nome, coordenação, responsáveis, contexto e padrões, pelos diálogos e operações de hoje. O de contexto vira o modal do setor.
- **Bot de recurso (81).** Três linhas: bot de recurso, pessoa a quem ele recorre e regra de distribuição (carga, ordem ou tipo). Mudam por `set_group_work`. Regra por tipo tem lista e abre modal. O aviso `no-resource` aparece no setor como “Falta o bot de recurso”.
- O estado vem de `work`, que o servidor só manda a quem gerencia o setor; sem ele, nada aparece. É assim também com `features.singleLine` desligada.
- Empresa: contexto e padrões gerais, “Gerenciar ligações” e a política de canais.

### Demandas e Operação (I12, L9)

As duas visões só existem com `features.singleLine` ligada. Desligada, não aparecem no seletor e nenhuma rota delas é chamada.

- **Demandas** (R4 Q4, R5 Q1). O nó em foco escolhe o quadro: a própria pessoa, um bot, um setor. Sem foco, o da pessoa. Colunas: sem dono, em andamento, esperando, aguardando autorização, parada; as concluídas ficam recolhidas. Cada demanda mostra o que o servidor mandou àquela pessoa: tudo, só tipo e estado, ou nada.
- Ações pela rota de ações da 81: atribuir, pegar, responder, autorizar, concluir, cancelar, reabrir. “Autorizar” mostra qual ação passa, uma vez.
- **Operação** (R1 Q5). Desenha exatamente o que `GET /api/bots/:id/lines` devolve àquela pessoa, com tipo, situação, desde quando e bloqueio. Se nenhum bot em foco devolve linha, a visão não aparece.
- **O que a rota manda** (`server/routes/work-lines.ts`, `shows` em `server/work-lines/access.ts` e `uses` em `server/host/line-access-host.ts`): ao operador, todas as linhas do bot. A quem não é operador, só aquelas de que já é público: a própria (`mine`), a da sala que pode ler, mesmo quem só vê o bot, e o item de processo (`item`) que a D4 da 82 deixa ler a quem conversa com o bot. Linha de outra pessoa, de contato e de grupo, nunca, nem ao dono nem a quem gere. Exercitado em 2026-12-27 com duas pessoas conversando: o dono e quem edita receberam só a própria linha; tornada operadora, quem edita recebeu as três.
- **Contagens** só aparecem quando a rota delas, do P11 da 82, estiver na `main`, a quem ela responder. A rota de linhas não as manda hoje.
- **Uma linha aberta** ocupa o lugar do chat: estado, notas e mensagens. O operador tem orientar, pausar, retomar, cancelar, assumir e devolver; os demais, na própria linha e na da sala, o que a 82 aceita deles. Assumida, uma faixa fixa diz quem assumiu e desde quando, e o campo de texto escreve ao interlocutor. Se for outra pessoa que assumiu, o campo fica fechado.
- Abrir a linha de outra pessoa entra na auditoria da 82; por isso só abre com um clique próprio, nunca por prévia ou foco.
- O bot no mapa mostra a contagem de demandas paradas só a quem o servidor a manda.

### Canais (I10, C-Q24 a C-Q36)

- **Nó de canal**, sob a empresa, o setor ou o bot do dono. Aberto, mostra tipo, estado, bot padrão, quem conectou e os bots ligados. Caído ou recusado muda de estado e diz o motivo (C-Q36).
- **Ligação bot × canal** é a linha. Aberta, mostra o perfil e as seis permissões, uma chave cada. A que a conexão não cumpre fica sem chave, com o motivo (C-Q29). Ampliar permissão ou aceitar desconhecidos pede prévia e o mandato (`change_link`).
- **Modal de conexão:** tipo, lugar, os campos que `GET /api/messengers/kinds` declara, pareamento e resultado, em passos no mesmo modal. Campo secreto só se escreve: nunca volta à tela, e trocar é digitar de novo.
- **Contatos** e **bloqueio** em modal, sem conteúdo de conversa. “Apagar contato” confirma e diz o que some (D8 da 84). Convite por e-mail sai do nó.
- **Conversa de teste** no canal simulado, em modal: escreve-se como contato fictício ou como a própria pessoa (L10).
- **Vincular meu mensageiro**, se oferecido no canal, segue a nota da [90](../../../changes/registro/2026-12-27-90.md): senha de novo, código do e-mail quando pedido, nome de quem enviou antes do sim.
- Canal de evento continua com o editor de hoje, aberto pelo nó dele.
- Na ficha do bot, “Canais” é uma família, com as ligações dele. Quem não vê o canal não vê a linha.

## Matriz da configuração do bot

Hoje são **17** seções, não 16: “Operadores” entrou com a 82. Avançado é a janela em seções; simples é o painel do bot.

**Quem:** **V** vê o bot · **C** conversa · **E** edita · **D** dono · **G** gere (`bots.manage` ou responsável pelo setor) · **B** só `bots.manage` · **+T** exige também `bots.trust` · **K** `connectors.manage` · **R** `routines.create` · **W** `webhooks.create` · **L** tem conversa própria com o bot · **A** autor da rotina ou do webhook. “+” exige também. O dono também edita. Quem gere faz tudo o que E e D fazem; o responsável não muda quem usa, arquivos da equipe nem a marca de bot pessoal.

Gerir um bot abre a configuração, não a conversa: quem só tem `bots.manage` não tem conversa com um bot que não lê. O dono do bot, sozinho, não vê a rotina nem o webhook que outra pessoa fez nele.

A coluna “Vê” é o que a pessoa recebe hoje, tirada das rotas, de `server/request-auth.ts` e das telas; o teste de paridade a confirma, perfil a perfil, antes de qualquer tela nova. As seções aparecem a todos, mas várias falham para quem o servidor recusa: no Studio elas não aparecem para essa pessoa, em vez de abrir com erro.

### 1. Resumo (`overview`, avançado)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Ideias e passos pendentes, com atalho à seção | D, G | — | ficha, “O que falta”; o atalho abre o campo |
| “Configurar com o bot” (`/setup`), se coordena e está livre | V | L | ficha, “O que falta” |
| Quem é, o que faz, o que alcança, o que não fará | D, G | — | a própria ficha, cada fato no bloco dele; “não fará” em “O que pode fazer sozinho” |
| Prévia do prompt por partes, com tamanho | D, G | — | modal “O que o modelo lê”, a partir de “Quem é”; só avançado |
| Mudanças recentes | D, G | — | “O que fez” |

### 2. Identidade (`identity`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Avatar: coleção, cor, imagem, enquadramento | V | C | topo; editor em modal |
| Gerar imagem | D, G | D, G | mesmo modal |
| Nome, cargo | V | E | topo, no lugar |
| Descrição, com contador | V | E | “Quem é”, no lugar |
| Origem do pacote e aviso de retirado | V | — | “Quem é”, uma linha |
| Esconder o DmzBot | dono dele | dono dele | “⋯” |
| Nomes aleatórios, no rascunho de bot novo | — | — | continua na criação (89) |

### 3. Instruções (`soul`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Texto das instruções | E | E | “Quem é”: começo do texto; modal para ler e editar |
| Aviso de arquivo mudado fora, aplicar ou descartar | D, G | D, G | modal, no alto; marca na linha |
| Mudanças com desfazer (simples) | D, G | D, G | modal, “Mudanças” |
| Estilo de resposta | V | E | “Quem é”, no lugar |

### 4. Skills (`skills`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Lista com origem e quando é usada | D, G | — | nó Skills |
| Ligar e desligar | D, G | D, G | chave no item |
| Trazer de volta uma arquivada por falta de uso | D, G | D, G | menu do item: “Restaurar” (2026-12-27-92) |
| Da biblioteca, em que a chave muda todos os bots | D, G | `server.manage` | chave no item: desligar vale na hora, com Desfazer; ligar é prévia com sim |
| Tirar deste bot a que veio do setor | D, G | D, G | `set_bot_skill` |
| Rever o texto antes de ligar | D, G | D, G | cartão de leitura com “Ligar” |
| Ver texto; avisos da varredura; fonte sumida; aguardando revisão | D, G | — | cartão de leitura; estado no item |
| Pôr em todos os bots | D, G | só D | menu do item; prévia com sim |
| Remover deste | D, G | D, G | menu do item, com a confirmação de hoje |
| Remover de todos os bots | D, G | B | menu do item, com a confirmação de hoje |
| Adicionar da biblioteca; importar por endereço | D, G | D, G | “Adicionar”, modal |
| Escrever comando | D, G | D, G | mesmo modal |
| Skills da organização | `server.manage` | `server.manage` | mesmo modal |
| Fluxos salvos (`skillBurger`) e “procurar skills” (simples) | V | salvar: C, no bot da conversa; mudar e remover: quem salvou e B | nó Skills |
| Nativas e do projeto | D, G | nativa tem chave | nó, só leitura no resto |

### 5. Memória (`memory`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Arquivos: principal, tópicos, diário | D, G | — | nó Memória; diário recolhido |
| Ler | D, G | — | cartão de leitura |
| Editar, com conflito, descartar e rascunho | D, G | D, G | modal |
| Criar e apagar tópico; apagar diário | D, G | D, G | “Novo” e menu do item |
| Histórico, diferença e desfazer | D, G | D, G | modal, “Mudanças” |
| Notas desta conversa | L, e só na própria conversa | idem | nó, uma linha, com a conversa aberta ao lado |
| Suas notas sobre este bot, com histórico | V, só as próprias | L, só as próprias | nó, recolhidas |
| Capacidade; aviso de bot pesado | D, G | — | topo do nó |
| Ligar memória | V | D, G | chave no topo do nó; travada durante um turno |
| Manutenção, “arrumar agora”, última vez | D, G | D, G | topo do nó |
| Aprender sobre mim | V | D, G | topo do nó; só avançado |
| Aprender com salas (vale para o servidor todo) | V | `server.manage` | topo do nó, com “vale para todos os bots” |
| Modelo da memória | D, G | G | topo do nó; só avançado |
| Rever memória emprestada | ninguém: a rota não está montada neste servidor | ninguém | faixa no nó |
| Caminho, com copiar | D, G | — | pé do nó |

**Emenda (2026-12-30, do Chefe):** as notas da própria pessoa sobre o bot (`/memory/mine`: texto, tópicos, histórico e desfazer) ficam no nó Memória, em “Suas notas sobre este bot”, fechadas até serem abertas. Quem não vê os recursos do bot tem na ficha só o chip “Memória”, que abre essas notas e nada da memória do bot (decisão do Chefe, por delegação). Quem só vê o bot as lê, e o servidor recusa gravar, como na página antiga.

**Emenda (2026-12-29, aceita pelo Chefe por delegação):** saíram “abrir no Obsidian” e “abrir na pasta”. O produto só tem o modo servidor ([ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md)), e nele a rota que abriria a pasta recusa a todos: a pasta está no servidor, não no computador da pessoa. As notas da conversa também mudam: não são gravadas sozinhas, e a manutenção fica recolhida no topo.

### 6. Biblioteca (`library`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Páginas, apps e arquivos, 20 por grupo e “mostrar tudo” | V, só o que saiu das conversas que a pessoa lê | — | “O que fez”: três mais novos; modal com tudo |
| Ir à mensagem; não compartilhados | V, idem | — | modal |
| De todos os bots (simples) | V, idem, em cada bot que vê | — | mesmo modal, filtro |

### 7. Rotinas (`routines`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Lista, estado, contagem, erro, retidas | A inteira; G em resumo, sem o texto | — | nó Rotinas |
| Ligar (com mandato) e desligar | A e G | A e G, +R | chave no item; ligar mostra o mandato em prévia |
| Criar e editar | A e G | criar: C, +R; editar: A e G, +R | modal com o editor de hoje |
| Registros de execução | só A | — | cartão de leitura |
| Abrir calendário | A e G, como na lista | — | menu do nó |

### 8. Acesso (`access`)

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Onde trabalha: automático, navegador, nuvem, desligado | V | G+T | “Onde trabalha” |
| Tipo de nuvem, servidor VPS, ligar sozinho | V; alias só a G | G+T | “Onde trabalha”; servidor em modal |
| Abrir o computador; usando agora; última tela | última tela e “usando agora”: quem lê a conversa | abrir: C e G, +T | “Onde trabalha” |
| Pasta de trabalho; “fixada em outra” | E | G+T | nó Pastas |
| Apps: chave geral | V | E | topo do nó Ferramentas |
| App: desligado, ler, ler e escrever; por conta | E | E | item; contas em modal |
| Ferramentas de um app, com busca | E | E | modal do app |
| Apps retidos e conectar outro | K | K | item sem chave, com o motivo; “Conectar” |
| MCP: chave por servidor, usar todos, desativado, uso | E | E | nó Ferramentas, `set_bot_servers` |
| Orçamento de ferramentas | G | — | topo do nó Ferramentas |
| Adicionar servidor MCP | K | K | “Adicionar”, abre a tela de hoje |
| Capacidades, com uso e o que se perde | D, G | E | “O que pode fazer sozinho”; modal |
| Perfil de capacidades e ajuste do perfil | B | B | mesmo modal; “vale para N bots”; ligar uma capacidade no perfil é prévia |
| Pesquisa na web paga pela empresa | V | G | mesmo modal |
| Seleção de ferramentas por texto | E | G | mesmo modal, “Lista exata”; só avançado |
| Navegador e gravar passos | V | D, G | “Onde trabalha” |
| Logins do navegador (simples) | K | K | “Onde trabalha”; modal |
| Arquivos da equipe | V | B | “O que pode fazer sozinho” |
| Sempre permitido: ver e remover | E | G | “O que pode fazer sozinho”; lista em modal |
| API do bot: chave, comando, chamadas, agir como dono, assumir | V o estado; chamadas só a E, D e G | E, D e G, +W; agir como dono tem recusa própria | “De fora para dentro”; modal |
| Webhooks: lista e entregas | A inteiro; G em resumo; entregas só A | A e G, +W | “De fora para dentro”; entregas no cartão de leitura |
| Rede do bot | D e G; ou `agents.network` | G; ou `agents.network` | “O que pode fazer sozinho”; modal |

### 9 a 11. Ligações, cofre e modelo

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Ligações, estado e ações | D, G; membro do setor que pede vê a ligação | D, G, pelas `actions` de cada uma | nó Ligações; ações no item |
| Limites, arquivos, trocas, histórico da ligação | D, G; trocas, só responsável de um dos setores | limites: G, só entre setores | modal da ligação |
| Quem pode pedir a este bot | D, G | D, G; só quem a rota lista | nó Ligações, “Adicionar”, modal |
| O que entra de fora | D, G | — | nó Ligações, só leitura |
| Cofre do bot: logins e segredos que ele usa | K; os demais, só os próprios | logins: K; segredo da empresa: K e `server.manage`; os demais apagam os próprios | “O que pode fazer sozinho”, contagem; modal. Valor nunca aparece |
| Modelo padrão; de conversas novas; das conversas | V | E | “Como trabalha” |
| Raciocínio; reservas, até cinco | V | E | “Como trabalha”; reservas em modal |
| Modelo de imagem; conferir trabalho e quem confere | V | G | “Como trabalha” |
| Turnos leves de colegas | V | E | “Como trabalha” |
| Manter cache aquecido | se configurado | D, G | “Como trabalha”; só avançado |

### 12 a 17. Permissões, voz, pessoas e registros

| Hoje | Vê | Altera | No Studio |
| --- | --- | --- | --- |
| Modo de aprovação: perguntar, automático | V | G | “O que pode fazer sozinho” |
| Personalizado e total; total em todas as conversas | V | G+T | idem, com prévia |
| Aprovação desta conversa (simples) | L | L; personalizado e total, +T | fica no chat, em “⋯” |
| Lista de comandos | V, +T | E, +T | modal |
| Envio em seu nome (`outbound`) | V | G | “O que pode fazer sozinho”; passar a enviar sem perguntar, com prévia |
| Voz, velocidade, falar respostas | V | E | “Voz e avisos”; escolha em modal |
| Voz ao vivo | V | G | “Voz e avisos” |
| Serviço de chamada e agente Fish | V | G, + `providers.manage` | “Voz e avisos”; só avançado, ou se já escolhido |
| Notificações | V | E | “Voz e avisos” |
| Quem usa: todos e cada pessoa, com busca | E, D, G | B | “Quem usa”; modal; ampliar pede prévia |
| Setor do bot e valer nos subsetores (simples) | V | G (`mayMoveBot`) | “Quem usa”; `move_bot`, com a prévia da 86 |
| Operadores | V, com a chave ligada | G (`mayChange`) | “Quem usa”; nunca no bot pessoal |
| Histórico; desfazer instruções | D, G | D, G | “O que fez”; modal |
| Uso: turnos, tokens, custo; uso de todos | V, só das conversas que a pessoa recebe; uso de todos: `usage.manage` | — | “O que fez”; só avançado |

### Só no painel simples

| Hoje | No Studio |
| --- | --- |
| Conversas: lista, busca, grupos, pastas, nova | no chat, “⋯”; a ficha tem “Conversas”, que abre a lista em modal |
| “Experimente pedir”, do DmzBot | ficha dele, no topo |
| Fixar, duplicar, copiar id, marcar tudo lido | “⋯” do nó e da ficha |
| Buscar na conversa, começar de novo, tornar principal, compartilhar, copiar, baixar, atividade, inspetor | continuam no “⋯” do chat |
| Arquivar (não o último), apagar | “⋯”, com a confirmação e as regras de hoje |
| Linha para o avançado | sai: a ficha é a mesma nos dois modos |

### O que as frentes anotaram para cá

| De | O quê | No Studio | Quem |
| --- | --- | --- | --- |
| 81 | Bot de recurso, pessoa e regra | nó do setor | quem recebe `work` |
| 82 | Operadores | “Quem usa” | `mayChange` |
| 82 | Ler, orientar, pausar, cancelar, assumir, devolver | visão Operação | operador |
| 84 | Canais do bot | família “Canais” e a ligação | quem vê o canal |
| 84 | Ligar bot, permissões, perfil, política | nó do canal, ligação, empresa | K; no pessoal, o dono |

## Interfaces e UX

- **Rotas:** nenhuma nova. Duas operações novas no executor da 85 (E3), sem migração.
- **Teclado:** Enter num grupo de recursos abre o nó e leva o foco para dentro; Tab anda nele; Esc fecha e devolve o foco ao nó. F2 abre a ficha. Setas voltam a andar na árvore com o foco fora do conteúdo.
- **Leitor de tela:** nó aberto é uma região com o nome “Memória de Cotações”. A chave diz item, origem e estado. “Desfazer” e recusas são anunciados.
- **Toque:** alvos de 40 px. Rolar dentro do nó não move o mapa; roda e dois dedos também não.
- **Estados** de cada nó: carregando, vazio com a primeira ação, falha, sem permissão, travado durante um turno, rascunho e conflito.
- **Modos:** mesmo lugar nos dois; o avançado acrescenta linhas.
- Duas aparências, 1440 × 900, 1024 e 390 px, direita para a esquerda, todos os idiomas de `src/locales`.

## Emendas ao DESIGN.md

No idioma do arquivo; só entram com o código (E9).

| Seção | Emenda |
| --- | --- |
| §2, lugares | No texto que a 86 deixa, trocar "the **bot panel**" por: "the **bot card** (everything about one bot, opened on the Studio map; a full page on phones)." |
| §2 | Trocar "Settings for one bot live in its bot panel" por: "Settings for one bot live in its card, and what it has lives in its nodes. Never in both." |
| §13 | Trocar a regra da página do painel por: "The bot card has the same blocks in both modes; Advanced adds rows." |
| §18 | Acrescentar: "One node open per bot. A switch or a short choice is changed in place, reading opens a card beside it, and long text, many fields or long lists open a modal born from the node. A modal never opens another modal." |

## O que sai

Liberado pela U1; só depois da paridade verde.

- **Janela e painel:** `src/components/BotSettingsDialog.tsx`; em `src/components/bot-panel/`, as cascas (`PanelShell`, `PanelHero`, `DetailsTab`, `SettingsPage`, `SettingPopup`, `AdvancedSettingsRow`, `pages` e o registro delas, `page-registry.ts`); `src/lib/last-bot-section.ts`; e os testes só deles.
- **Ficam:** os componentes de `src/components/bot-settings/`, que viram o corpo dos nós, blocos e modais e que `NewBotDialog` também usa; e os de `bot-panel/` que outras telas importam. A lista exata, arquivo a arquivo, é do plano.

## Segurança e operação

- **Nada a mais que hoje.** O teste de paridade compara, por perfil, o que a ficha e os nós mostram com o que as rotas atuais respondem: dono, `bots.manage`, responsável, quem edita, quem só conversa, quem só vê, `connectors.manage` sem `bots.manage`, operador que não edita e dono de bot pessoal. Escrito antes das telas.
- **A tela não decide.** Ela desenha `can`, `mayChange` e `actions`; toda gravação confere de novo no servidor.
- **Quem gere sem ler conversas** (`settingsOnly`) configura tudo e não vê mensagem, última linha nem notas de conversa.
- **O que o servidor manda a quem não configura (U2).** Exercício de 2026-12-27: servidor isolado, motor falso, um bot com cada campo preenchido e uma pessoa por nível.

  | Quem | Em `GET /api/bots` | Rotas de configuração (`soul`, `overview`, `resources`, `skills`, `memory`, `capabilities`, `history`, `system-prompt`) | No Studio |
  | --- | --- | --- | --- |
  | só conversa | instruções inteiras, pasta, sempre permitidos, MCP, apps, limites, seleção e grupos de ferramentas | 403 em todas | `withheld`, sem instruções |
  | só vê | o mesmo | 403 em todas | não exercitado |
  | edita | o mesmo, e quem tem acesso | 403 em todas | não exercitado |

  `GET /api/bots/:id` também entregou as instruções a todos eles. O servidor as recusa numa rota e as entrega em outra. Os quadros ao vivo passam pelo mesmo `memberBot`, por leitura; não foram exercitados.
- **Desde a T2 (2026-12-28):** para quem não edita nem gere, `memberBot` tira `soul`, `soulHash`, `soulDrift`, `cwd`, `alwaysAllow`, `mcpServers`, `connectorTools`, `connectorScopes`, `toolScope`, `toolsOff`, `toolsOn` e `capabilityProfile`, na lista, na leitura de um bot e nos quadros ao vivo. Continuam nome, cargo, descrição, aparência, estilo de resposta, modelo, modo de aprovação e a pasta da própria conversa, só quando é a área particular dela. Quem perde o nível de edição recebe o bot de novo sem eles, e a web esquece o que tinha. As cópias que cada conversa carrega saem junto: `alwaysAllow` e a pasta do bot, gravada no primeiro turno. O teste é `server/identity/bot-config-seen.e2e.test.ts`, que também varre as leituras do servidor; `bot-config-ways-out.e2e.test.ts` cobre MCP, token, turno e ids reais. Quem tem `bots.trust` sem editar o bot deixa de ver a pasta que escolheu para uma conversa (aceito em 2026-12-28). O cartão de mudança do bot e os registros de decisão seguem a mesma regra: quem não edita lê título, motivo e quais campos mudaram, e só aceita ou desfaz quem lê o cartão inteiro (`server/setup-card-view.ts`).
- **O que o chat perde,** e a resposta. Consumidores que leem esses campos fora da configuração, achados por leitura do código da web; a tela não foi aberta sem eles:
  - `SetupOffer` toma instruções ausentes por bot em branco e ofereceria configurá-lo: passa a valer só para quem edita ou gere.
  - `ComputerFilesPane` mostra a pasta do bot e, com ela, reconhece link relativo a arquivo: sem pasta própria da conversa, não mostra o caminho, e só link absoluto é reconhecido. É a única perda de função encontrada.
  - A lista de `@` de apps (`use-mention-apps`) toma ausência por “tudo liberado”: passa a não oferecer nenhum. Só muda para quem tem `connectors.manage` sem editar o bot; sem essa permissão a lista já vinha vazia. A tela de Apps, para a mesma pessoa, não conta o bot entre os que usam o app.
  - `place-view` segue tomando ausência por “computador permitido”. A spec dizia o contrário, mas negar faria a tela afirmar “ferramentas desligadas” em quase todo bot, o que seria falso.
  - A janela e o painel de hoje diriam “sem instruções” e “pasta particular”: no lugar desses campos aparece “Só quem pode editar este bot vê isto.”
  - “Duplicar” não depende do que a tela recebeu: desde 2026-12-28 o servidor lê a origem e faz a cópia, só para quem tem `bots.manage` (`server/bot-copy.ts`).
- **Conteúdo** de memória, instruções e linhas nunca vai para o armazenamento do navegador, nem como rascunho.
- **Segredos:** chave da API aparece uma vez, como hoje; valor de cofre e credencial de canal, nunca.
- **Bot trabalhando:** o que hoje fica travado durante o turno continua travado, com o motivo; o resto vale no próximo turno e diz isso.
- **Auditoria:** a das rotas e operações de hoje. Nenhuma linha nova leva conteúdo.

## Verificação e mudança

- **Células fechadas em 2026-12-28.** As 23 linhas que diziam “como hoje” ou “quem a rota atende” foram exercitadas num servidor isolado, por perfil, e a matriz acima traz a regra exata. Está em `src/testing/bot-config-matrix.ts`, conferida por `server/identity/bot-config-parity.e2e.test.ts`. Lido na rota e não exercitado ali: abrir o computador e conectar um app de verdade, quem lê as trocas entre setores, “agir como dono” e o uso de todos.
- **Onde a spec diferia da rota, valeu a rota:** a chave de uma skill da biblioteca é de `server.manage`; pôr em todos os bots é só do dono; o orçamento de ferramentas é só de quem gere; quem edita recebe quem usa o bot; todos recebem turnos leves e o setor; mudar a lista de comandos pede também editar o bot; guardar um segredo da empresa pede também `server.manage`; rever memória emprestada não existe neste servidor.
- **Quem só edita** (sem gerir, sem `bots.manage`, sem ser dono): os `E` de Apps, MCP, skills e memória na matriz não valem sozinhos, porque as rotas pedem a permissão de gestão (403) e a tela anterior não os mostrava; a ficha lhe mostra a pasta, só de leitura, e os nós seguem retidos. Decisão do Chefe de 2026-12-29, revisável.
- **Corrigido em 2026-12-28:** a nota que dizia “envio em seu nome é também do dono” saiu do campo trocado. Ela conferia `parkDirectMessages`, que segura mensagens diretas atrás de trabalho delegado e não tem tela. O controle de hoje grava `outbound`, que a rota só aceita de quem gere: o dono que não gere recebe 403 e vê a regra sem poder mudá-la. Voltar a perguntar restringe e vale na hora; enviar sem perguntar amplia e pede prévia e sim.
- **O responsável pelo setor** pode trocar o perfil de capacidades do bot pela rota, mas não recebe a lista de perfis; a tela segue sem lhe oferecer a troca.
- **Testes:** paridade das matrizes, uma linha por caso; unidade em destino de link, busca, ordem do Esc, rascunho e desfazer; servidor isolado com motor falso para conflito de memória, bloqueio e desbloqueio, operador e recusas; navegador para os três exemplos, celular e teclado.
- **Desempenho:** abrir um nó em até 200 ms com 300 nós, sem contar a rede; dez nós abertos em bots diferentes sem derrubar a navegação abaixo de 50 quadros/s.
- **Dependências:** o Studio da 86 na `main`. Demandas pede as rotas do P10 da 81; Operação, o P11 da 82; responder pelo canal, o P15 da 84; o nó de canal, o P14 da 84 e a 94.
- **Migração:** nenhuma. A última seção lembrada no navegador é ignorada.
- **ADR:** nenhuma aceita é contrariada.
- **Charter:** na entrega, Interface troca a janela e o painel do bot por ficha e nós, e ganha Demandas e Operação.
- **Textos** que mandam a pessoa a “Configurações do bot”, inclusive os que o bot diz (`where: "bot-settings"`), passam a dizer onde a coisa mora.

## Riscos

| Risco | Resposta |
| --- | --- |
| Uma função de hoje sumir | matriz como teste de aceite; as telas antigas só saem com ela verde |
| O Studio mostrar mais que as telas | teste por perfil escrito primeiro; nada é inferido |
| A ficha virar a janela antiga em outro lugar | sem abas, um valor por linha, dois cliques como critério |
| Nó aberto pesar no mapa | um por bot, detalhe pedido só ao abrir, e medição |
| Rolar dentro do nó mover o mapa | o nó captura a roda e o toque, com teste no navegador |
| Perder texto ao afastar ou fechar | rascunho fora do componente, com teste de cada saída |
| Quadro, operação e canal atrasarem a configuração | três entregas separadas (E8) |
| Conflito com as frentes nos catálogos e em `App.tsx` | um dono por vez, marcado no plano |
