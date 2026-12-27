# Grilling — DmzBot Studio (2026-12-27)

Pedido do usuário, com um briefing próprio (fora do repositório) e esta instrução:

> “Analise a arquitetura atual do DmzBot e conduza um grilling aprofundado para decidirmos como construir essa feature. Questione minhas premissas, identifique lacunas e apresente alternativas com vantagens, desvantagens e recomendações fundamentadas no código existente. Vamos tomar as decisões juntos, uma por vez, antes de elaborar a especificação e o plano de implementação. Não implemente nada nesta etapa.”

Mudanças relacionadas: [2026-12-27-85](../../../docs/changes/registro/2026-12-27-85.md) a [2026-12-27-91](../../../docs/changes/registro/2026-12-27-91.md), que são as partes S1 a S7; [2026-12-27-83](../../../docs/changes/registro/2026-12-27-83.md), absorvida; [2026-12-27-81](../../../docs/changes/registro/2026-12-27-81.md), [2026-12-27-82](../../../docs/changes/registro/2026-12-27-82.md) e [2026-12-27-84](../../../docs/changes/registro/2026-12-27-84.md), do [grilling da linha única](../2026-12-27-81-demandas-e-linha-unica/grilling.md).

O usuário aceitou as recomendações, com as escolhas próprias marcadas abaixo, e fixou um critério para todas as perguntas: “não se preocupe o que é difícil, o que é fácil de desfazer. Vamos se preocupar sempre com a eficiência, com a qualidade da entrega.”

## Fatos levantados

Lidos na `main` em #805, sem execução.

- O mapa já move um bot entre grupos com confirmação e prévia de ganhos (`pendingMove` e `loadGains` em `src/components/TeamMapPage.tsx`), e repete no cliente a regra do servidor (`mayDropOnGroup` em `src/lib/group-map.ts`). A prévia não mostra perdas.
- O canvas é próprio: `src/components/TeamCanvas.tsx` sobre `src/lib/node-canvas.ts` e `src/components/node-canvas/`, base também do editor de fluxo dos canais. Escala de 0,3 a 1,5. Não há biblioteca de grafo no `package.json`.
- Os grupos são uma árvore no servidor (ADR 0014) e as concessões descem por ela (`server/unit-grants.ts`, ADR 0025); o mapa desenha os grupos como cartões soltos numa grade.
- As linhas do mapa são só atividade (`buildTeamMapEdges` em `src/lib/team-map.ts`). As ligações autorizadas, com sentido, estado, rodadas, validade, leitura e escrita, aparecem num modal (`src/lib/agent-links.ts`, `server/routes/agent-links.ts`).
- Posição dos cartões e ordem dos bots ficam no `localStorage`.
- O mapa é uma das telas da aplicação (`activeView === "team-map"` em `src/App.tsx`); o botão de chat do cartão sai do mapa (`openBot`). A barra lateral tem modo recolhido em ícones.
- Já existe uma barra de mensagem no mapa, com menção a bot, equipe e `@everyone` (`src/components/MapComposer.tsx`); a resposta chega na conversa de cada bot.
- `BOT_SECTIONS` tem 16 seções, cada uma um componente (`src/components/bot-settings/`).
- O mascote tem estados de ciclo de vida, reações e gestos (`src/lib/mascot.ts`, `src/components/mascot-beat.ts`).
- Os bots já têm ferramentas de estrutura (`create_bot`, `propose_team_setup`, `propose_profile`, `propose_model`, `skill_manage`, `mcp_server` em `server/drivers/agents-catalog.ts`); mudança de grupos pela conversa aplica na hora com desfazer e pede confirmação quando dá acesso (`server/org-setup-requests.ts`).
- Um grupo pode ser pausado (`saveGroupPause` em `src/lib/org-api.ts`).
- Classificação dos recursos do briefing: memória de bot, sala e grupo, skills por grupo, MCP e apps, automação externa, ligações e navegador existem; conjuntos de skills, bloqueio de recurso por bot e computador existem com lacunas não conferidas; base documental consultável e mensageiros são capacidade nova.
- “Kinema”, citado pelo usuário como framework local de animação, não está nesta máquina e não foi avaliado.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | O Studio é o mapa atual evoluído no lugar. **Escolha do usuário:** “eu quero que esse Studio seja a pagina principal e atráves dele possamos abrir chats com os bots também”. |
| Q2 | O chat abre num painel ao lado do mapa, expansível para a tela inteira. Em tela estreita ocupa a tela. Quem tem um bot só abre a página inicial já com o chat dele. |
| Q3 | A barra lateral fica em ícones, com navegação e conta; a lista de bots abre por um botão e mantém pastas, fixados e arquivados. O cartão mostra não lido e pendências. No celular a página inicial é a lista por equipe, com o mapa a um toque. |
| Q3b | **Escolha do usuário.** A barra de mensagem não é fixa (“somente quando está havendo interação”) e não tem atalho de teclado (“Não preciso de opção de atelho de teclado”). Aparece por um botão discreto ou a partir de nós selecionados; some com Esc, ao clicar fora com o campo vazio ou depois do envio. |
| Q4 | A resposta aparece no cartão (estado e uma linha) e no painel (conteúdo). Com um bot, o painel abre na conversa dele; com vários, abre um resumo do envio, uma linha por bot. |
| Q5 | Balões e expressões saem de um catálogo fixo de acontecimentos reais, não de escolha do modelo nem de sorteio. O balão de três pontinhos só quando o bot escreve. Gestos de repouso raros e só no que está visível. Parados para quem ativou reduzir movimento. O usuário pediu balões “como se estivesse digitando”, não presos ao turno. |
| Q6 | A estrutura é uma árvore de nós com disposição automática, no modelo de mapa mental pedido pelo usuário: empresa, grupos, bots, pessoas e recursos são nós com ramos que abrem e fecham. Substitui a contenção proposta antes. |
| Q7 | **Escolha do usuário:** “Deve ser um arranjo unico da organização”, guardado no servidor. Com a árvore automática, o arranjo guarda ordem e lado dos ramos, não coordenadas. |
| Q7b | Arruma o todo quem tem `org.manage`; o responsável arruma o próprio ramo. Gravação por nó, vale a última. Zoom, área visível e ramos recolhidos são pessoais, no navegador. |
| Q8 | Um canvas só. Cada nó mostra o detalhe que cabe no tamanho com que aparece; abrir e fechar à mão prevalece. Linha é sempre permissão, somada de longe e desdobrada de perto. Expandir tudo, retrair tudo, filtro por tipo de nó, prévia ao passar o mouse. |
| Q9 | O nó abre no próprio lugar, em tamanho legível, com a visualização do tipo e edição direta, um por vez em cada bot. Nó para o que tem estrutura (ferramentas, memória, pastas, skills, rotinas, ligações, canais); ficha do bot para o que é atributo. O usuário: “não navegação entre painéis, entre abas, botões, campos de seleção o tempo todo”. |
| Q10 | Toda ação do Studio é uma operação do servidor que serve à tela e ao bot. O bot age com a autoridade de quem pediu (ADR 0012); o que dá acesso ou não tem volta espera o sim, com prévia no Studio. A barra sem menção fala com o bot principal e leva a seleção. O Studio mostra a mudança com desfazer. |
| Q11 | Três significados de ligar um recurso a um grupo: concedido (herda, inclusive futuros membros), encaminhado (um bot elegível assume), atribuído (não se herda). Exceção só restringe. Quem decide o acesso é o servidor. A prévia de mover mostra ganhos e perdas. |
| Q12 | Mudanças valem na hora em três níveis: edição comum com desfazer; mudança de acesso, audiência ou encaminhamento com prévia e confirmação; equipe nova nasce pausada, com lista do que falta. O mapa atualiza ao vivo, e a prévia se refaz se algo mudou. Sem rascunho publicado em lote. |
| Q13 | Ideia do usuário: “um bot quando criado ele pode começar sem nenhum recurso e for adicionando as capacidades sob demanda com as conexões”. O bot nasce com identidade, modelo, linha de conversa e memória própria; o resto é conexão. Entrar num grupo é uma conexão. Modelos de bot aplicam conjuntos de conexões; o bot pessoal nasce por um modelo. O bot diz o que falta em vez de falhar em silêncio. |
| Q14 | Base própria do canvas, com biblioteca só onde o problema já é resolvido, confirmada por um experimento descartável antes do plano (30, 300 e mais de mil nós, base própria frente ao React Flow). Animações sobre o que o mascote tem; o Kinema entra na medição quando houver acesso. |
| Q15 | Pessoas são nós de tipo próprio: responsável ligado ao grupo, humano de recurso ligado ao bot de recurso, bot pessoal ligado ao dono. O servidor envia a cada pessoa só o que ela pode ver; nó que ela não pode ver não chega ao navegador. |
| Q16 | **Escolhas do usuário.** O canal direto com o humano é WhatsApp ou Telegram, e a web continua disponível (“também possam ter pessoas que queiram acessar o seu bot pela interface web”). “Uma pessoa, ela sempre vai estar atrelada ao usuário dela”, com número de telefone ou chat ID do Telegram presos a ele. Quem monta cria o usuário no Studio; o WhatsApp se confirma respondendo à primeira mensagem; o chat ID do Telegram se prende quando a pessoa abre o link de início. Um identificador pertence a um usuário só. Todos os canais caem na mesma linha do bot. Amplia a R4 Q7 do grilling da linha única. |
| Q17 | **Escolha do usuário.** “Eu preciso que esse estúdio tenha essa possibilidade de conectar diretamente um bot a outro. Mas sim, mantendo a premissa que a partir da conexão vinda da intenção do usuário, pessoal do bot, deve se manter esse ciclo de solicitação e permissão”. Substitui a decisão de 2026-12-24 de ligação entre agentes pessoais só pela conversa. |
| Q17b | Ligação feita pelo administrador vale na hora. O dono é avisado pelo canal dele e vê a ligação marcada como da administração. O dono não pausa. |
| Q17c | **Escolha do usuário.** Entre dois bots pessoais a ligação é só interação: “Eu não quero que tenha a possibilidade de um bot pessoal compartilhar memória ou ferramentas próprias com outro bot pessoal.” O que chega é tratado como vindo de fora; o recado é sempre entregue, o registro como tarefa depende do dono, e sem resposta o bot avisa na hora marcada. Quem pediu recebe só a confirmação de entrega. |
| Q18 | Sete partes, S1 a S7 (mudanças 85 a 91), que absorvem a 2026-12-27-83. Ordem: 78, 79 e 80 em paralelo; o experimento do canvas; S1 a S4 como primeira entrega, em paralelo com a 81; a 82, com quadro e linha de operação entrando no Studio; S5, S6 com a 84, e S7. |

## Fora do escopo

- Base documental consultável.
- Emote escolhido pelo modelo.
- Bot reorganizando a estrutura sem ninguém pedir.
- Retirada da lista de bots e das pastas.
- Clientes próprios de desktop e de celular.
- Arranjo do mapa por pessoa.
- Rascunho publicado em lote.

## Pendências de fato, para a especificação

- Matriz de paridade das 16 seções e do que o mapa tem fora delas.
- Conjuntos de skills, bloqueio de recurso por bot, quem observa e assume um computador, e o que um bot carrega por padrão hoje.
- Avaliação do Kinema.
- ADR nova para as regras de ligação entre agentes (Q17, Q17b e Q17c frente à ADR 0023).

## Confirmação

2026-12-27. Ao resumo final das decisões, com o pedido de duas confirmações (o entendimento do Studio e o da linha única, sessões e demandas), o usuário respondeu: “Sim”. A confirmação do entendimento não é aprovação de plano: cada parte tem especificação e plano próprios.

## Design

2026-12-27. Pedido do usuário: “Precisamos planejar o design desse estúdio. Deve ser algo bem vivo e bem claro visualmente, intuitivo e dinâmico.” Às três perguntas abaixo ele respondeu “Prossiga”; às melhorias de visualização e de uso, “Prossiga com as recomendações”; ao protótipo na segunda versão, “O prototipo final está bom”.

| Nº | Decisão |
|---|---|
| D1 | O Studio fica dentro da identidade visual atual (cores e tipos de `src/styles.css`). A vida vem de atividade real, da personalidade dos nós e de movimento espacial. Em repouso nada se mexe, salvo um gesto raro do mascote, que pede emenda ao `DESIGN.md`. |
| D2 | O mesmo Studio serve aos modos simples e avançado; o simples mostra menos tipos de nó. |
| D3 | A referência de design é um protótipo navegável com dados fictícios, que não toca o servidor: `prototipo.html`, nesta pasta. |
| D4 | Três pesos visuais: bots são os cartões fortes, com a cor de cada um; setores são rótulos discretos, com uma área sombreada em volta do que pertence a eles; recursos são quase texto. |
| D5 | Foco e contexto: ao encostar ou selecionar um nó, o caminho até a empresa, os filhos e os bots ligados ficam acesos e o resto esmaece, sem sumir. O topo mostra o caminho do nó em foco. O bot cresce e mostra um resumo do que tem. |
| D6 | Recursos se desdobram em nós-filhos na própria árvore, cada item com a origem (próprio, herdado, bloqueado) e a chave nele. Cartão ao lado só para conteúdo de leitura. |
| D7 | Manipulação direta: arrastar um bot para outro setor e puxar uma linha de um bot a outro. Durante o gesto os destinos válidos acendem, os inválidos esmaecem e dizem o motivo. Todo gesto termina numa prévia em fantasma, com aplicar e cancelar. |
| D8 | Quatro visões nomeadas no lugar de filtros soltos: Estrutura, Recursos, Ligações e Atividade. Fora da visão Ligações aparecem só as ligações do nó em foco e a que está em uso. |
| D9 | Estado do bot nunca só por cor: ponto, palavra e expressão do mascote. Balões curtos marcam acontecimentos; a ligação em uso “corre”. |

O protótipo é referência de aparência e de comportamento, não de código: o mascote dele é um desenho simplificado, e a base do canvas segue a Q14.

Ficaram de fora do protótipo e seguem para a especificação: soltar uma ferramenta sobre um bot, ramos dos dois lados da empresa, minimapa e busca, desfazer depois de aplicar, criar bot pelo “+”, pedido em linguagem natural (S7), navegação por teclado e emendas ao `DESIGN.md` (calmo por padrão, três lugares, configuração no painel do bot, prévia no lugar de diálogo de confirmação).

## Depois do design

2026-12-27.

**Experimento do canvas (Q14).** Feito fora do repositório, com 30, 300 e 1.200 nós, base própria frente ao React Flow, cinco repetições, em navegador sem placa de vídeo. Confirma a base própria.

| Situação | Base própria | React Flow |
| --- | --: | --: |
| 300 nós, navegar (quadros/s) | 60 | 53 |
| 300 nós, arrastar um nó (quadros/s) | 44 | 17 |
| 300 nós, abrir um ramo (ms) | 150 | 283 |
| 1.200 nós, navegar (quadros/s) | 54 | 13 |
| 1.200 nós, arrastar um nó (quadros/s) | 22 | 4 |
| 1.200 nós, abrir um ramo (ms) | 431 | 821 |

Com 30 nós as duas empatam; o React Flow acrescenta cerca de 60 KB comprimidos. Ressalvas para o plano da [2026-12-27-86](../../../docs/changes/registro/2026-12-27-86.md): o canvas é novo, não o atual esticado (o de hoje redesenha a cada movimento e não trata pinça); com 1.200 nós nem a base própria é fluida em foco, arrasto e abertura de ramo, o que pede ramos recolhidos por padrão, menos conteúdo de longe e desenho só da área visível de perto; minimapa, pinça, puxar ligação e teclado em árvore ficam por nossa conta. Não medido: computador com placa de vídeo, outros navegadores, leitor de tela, toque em aparelho real.

**Modais.** O usuário: “sempre entendo que vão ter momentos em que vão precisar abrir um modal para configurar algo, selecionar algo. Isso pode ser aberto sem nenhum problema.”

| Nº | Decisão |
|---|---|
| D10 | O nó abre no lugar para o que é rápido e visual; configuração com vários campos ou lista longa abre em modal sobre o mapa. O mapa continua visível atrás e o modal nasce do nó ou da ligação que o abriu; modal não abre outro modal; o que ele muda aparece no mapa ao fechar, com prévia em fantasma quando cria ou remove ligações. As três regras são proposta do agente, sem objeção do usuário. |

**Canais.** Números de WhatsApp, bots do Telegram e canais de evento são nós da família “Canais”, configurados só pelo Studio; ver o [grilling dos canais](../2026-12-27-84-canais/grilling.md). A Q16 fica restrita pela Q9 de lá: todo usuário tem e-mail verificado.

**Kinema.** O usuário esclareceu que é um conjunto de ferramentas de vídeo num repositório dele, para motion graphics se necessário; não é o motor de animação do mapa.

**Ordem.** A Q18 é substituída pelo roadmap do grilling dos canais.
