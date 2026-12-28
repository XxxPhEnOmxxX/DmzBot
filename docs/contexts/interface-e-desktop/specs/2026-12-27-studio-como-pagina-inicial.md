# Spec — Studio como página inicial (2026-12-27-86)

Mudança [2026-12-27-86](../../../changes/registro/2026-12-27-86.md), Studio S2. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (Q e D), [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (I, L e N) e [grilling da linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) (R). [Plano](../plans/2026-12-27-studio-como-pagina-inicial.md). **Aprovada em 2026-12-27 pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).**

Contratos usados, sem alteração: a [leitura e as operações da 85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) e as [linhas da 82](../../servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md).

## Decisões tomadas na aprovação

2026-12-27. O grilling não respondia a cinco pontos. O Chefe decidiu todos pela recomendação, por delegação; o usuário não respondeu a cada um, e as decisões são relatadas a ele na entrega. A exceção é a P2, que ele confirmou no mesmo dia.

| Nº | Decisão |
| --- | --- |
| P1 | A trilha é feature. |
| P2 | As telas do mapa atual (`TeamMapPage`, `TeamCanvas`, os módulos só delas e os testes; lista no plano, S15) saem na S15, só com a matriz de paridade abaixo cumprida (S13 verde). Dois mapas divergiriam, e a Q1 já diz que o Studio é o mapa evoluído no lugar. **Confirmada pelo usuário em 2026-12-27.** Pergunta do Chefe: “posso apagar os arquivos do mapa antigo na penúltima fatia da 86, depois que o teste de paridade provar que o Studio cobre tudo o que o mapa faz hoje?” Resposta: “Sim, pode.” |
| P3 | O texto da seção "Emendas ao DESIGN.md" está aprovado. Ele entra junto com o código, não antes. |
| P4 | O simples mostra empresa, setores, bots e pessoas, com as visões Estrutura e Atividade; os recursos aparecem como resumo no bot em foco. O avançado mostra tudo, com as quatro visões. |
| P5 | Com o Studio, o "+" sai do cabeçalho do chat. "Nova conversa" e "Outras conversas" ficam no menu "⋯", nos dois modos; ⌘T continua. Quem ligou as abas de conversa em Recursos continua com elas. |

**Emenda de 2026-12-27, chave da linha única.** Ligar `features.singleLine` liga também a [81](../../../changes/registro/2026-12-27-81.md), que não estava pronta. O usuário escolheu a opção A: o Studio entra na `main` com a chave desligada, e ligá-la e retirá-la é o último passo do roadmap, depois da 82 e da 81. Em consequência, o Chefe decidiu que só "Em andamento" obedece à chave; abrir na conversa principal e as conversas no "⋯" são da tela e entram com o Studio. Por isso a P5 diz "Com o Studio" onde dizia "Com a linha única". Pergunta e resposta estão no plano.

**Emenda de 2026-12-28, linha do repasse.** A matriz de paridade prometia as linhas de repasse na visão Atividade; a regra das visões dizia que linha é sempre permissão. A paridade contra servidor real mostrou o efeito: repasse no mesmo setor, ou entre coordenadores sem ligação, ficava só na lista. Decisão do Chefe, pelo critério de paridade: na visão Atividade o repasse em andamento e o que está na fila são desenhados, com traço próprio e legenda; fora dela, linha continua sendo só permissão.

## Objetivo e experiência

**Problema.** O app abre numa conversa; a organização fica numa tela à parte, com setores em cartões soltos, linhas que só mostram atividade e posições guardadas em cada navegador. Abrir um chat pelo mapa sai do mapa.

**Resultado.** A pessoa entra e vê a organização: quem existe, onde está, o que está fazendo e o que pede a atenção dela. Aproxima para ver mais, encosta para entender as ligações e conversa ao lado, sem perder o mapa.

**Três exemplos, de processos diferentes.**

- *Financeiro.* Rui abre o DmzBot e vê "Contas a pagar" com um bot marcado "Precisa de você". Clica; a conversa abre ao lado, ele responde, e o cartão passa a "Trabalhando".
- *Engenharia.* Lia seleciona três bots, escreve "qual o estado da versão?" e envia. O painel mostra uma linha por bot, que se preenche conforme respondem.
- *Pessoa com um bot só.* Ana abre o app e a conversa com o bot dela já está aberta.

**Critérios de sucesso.**

1. Do app aberto à conversa com um bot visível: um clique. Com um bot só: nenhum.
2. Nada que o mapa e a barra atuais fazem se perde (matriz abaixo).
3. Com 300 nós, navegar e aproximar ficam fluidos no navegador sem placa de vídeo do experimento.
4. Tudo funciona por teclado, por toque e com leitor de tela.
5. Em repouso, nada se mexe além do gesto raro do mascote (D1).

## Escopo

**Incluído:** página inicial (Q1); canvas novo com árvore automática (Q6, Q14), detalhe por zoom (Q8), foco e contexto (D5), quatro visões (D8) e ligações para ver; chat ao lado (Q2); barra em ícones e lista sob demanda (Q3); barra de mensagem e resposta (Q3b, Q4); estado, balões e gestos (Q5, D9); arrumar e mover (Q7, D7); minimapa, busca e teclado; celular (Q3); "Em andamento", atrás da chave da linha única (I11).

**Fora, e onde entra:**

| Do protótipo ou do grilling | Mudança |
| --- | --- |
| Nó que abre no lugar, chave de cada item, cartão de leitura de memória, ficha do bot, modais de configuração (Q9, D6, D10) | 87 |
| Quadro de demandas, linha de operação, assumir e devolver (I12, L9); nó e modal de canal (I10) | 87 |
| Puxar ligação, soltar ferramenta sobre um bot, equipe nova pausada, histórico e desfazer antigo (D7, Q12, Q17, L12) | 88 |
| Bot que nasce com o mínimo e criação pelo "+" do setor (Q13) | 89; até lá, o "+" abre a criação de hoje |
| Cadastro de pessoa e canais dela (Q16) | 90; aqui a pessoa é só mostrada |
| Pedido que muda a estrutura, com destaque no mapa (Q10) | 91 |

Também fora: preferências do bot pessoal (N1, N2), arranjo por pessoa, rascunho em lote, retirar a conversa manual. Nada muda no agente de IA de fora.

## Design

### A página inicial e o chat (Q1, Q2)

- O app abre no Studio, sem chat. Quem conversa com um bot só abre com o chat dele ao lado. Recarregar a mesma aba mantém o que estava na tela; um link ou aviso de conversa abre o Studio com ela.
- O chat ocupa 440 px à direita, a largura mínima do `DESIGN.md` §6, e expande para a tela inteira por um botão. A escolha fica no navegador.
- O mapa precisa de 480 px. Se não cabem os dois, ou se abre um painel lateral do chat (configurações, computador, arquivo, sala), o chat toma o lugar do mapa; ao fechar, o mapa volta onde estava.
- Fechar o chat volta ao mapa, com o bot selecionado. Sala e grupo de conversa abrem no mesmo painel.
- **Internamente**, o chat aberto continua sendo `activeView: "chat"`, e o mapa sem chat passa a ser `activeView: "studio"`, no lugar de `team-map`. Assim marcação de lido, presença, avisos e anexos seguem certos sem mudar os módulos que perguntam se há conversa na tela.
- Abrir um bot abre sempre a conversa principal dele, nos dois modos. Outra conversa só abre por escolha, aviso ou link.
- "Nova conversa" e "Outras conversas" ficam no menu "⋯" do chat, nos dois modos (P5).
- Os dois itens acima valem com a chave da linha única ligada ou desligada.

### O canvas (Q14)

Novo, em `src/components/studio/` e `src/lib/studio/`. O de hoje (`src/components/node-canvas/`) fica como está, porque o editor de fluxo dos canais o usa. Nenhuma dependência nova.

- **Câmera fora do React.** Mover e aproximar mudam só a transformação de uma camada. O React redesenha quando muda o conjunto de nós visíveis ou o nível de detalhe.
- **Árvore automática** (Q6). Função pura: da leitura e do que está aberto saem posições e linhas. Os filhos da empresa ficam dos dois lados; sem lado gravado, vão para o lado mais curto. Um nó com vários lugares (pessoa em dois setores) aparece em cada um e acende em todos.
- **Só o que se vê.** Entra no DOM o nó dentro da área visível, com margem de uma tela pequena. Nunca mais de 200 nós ao mesmo tempo; passou disso, o nível de detalhe desce.
- **Abertura.** A empresa e os setores abrem até somar 60 nós; os demais ramos vêm recolhidos, com a contagem. O nó da própria pessoa também abre, num só dos lugares dela e com o caminho até ele, para o dono ver o próprio bot (emenda de 2026-12-27, ajuste aprovado pelo Chefe na entrega da S3). Itens de bot vêm sempre recolhidos. O que a pessoa abre ou fecha prevalece sobre o zoom (Q8) e fica no navegador, com a área e o zoom (Q7b).
- **Gestos.** Arrastar o fundo, roda, pinça, dois dedos; zoom de 0,26 a 1,7. "Ver tudo", "Expandir tudo", "Retrair tudo" e "Seguir o zoom", que esquece o aberto à mão.

### Detalhe por zoom (Q8, D4)

| Nível | Zoom | O que aparece |
| --- | --- | --- |
| 1 | até 0,5 | empresa e setores, com contagem de bots e de pendências |
| 2 | 0,5 a 0,78 | bots com nome, cor e ponto de estado |
| 3 | 0,78 a 1,16 | bots com mascote, palavra de estado e a última linha |
| 4 | acima de 1,16 | grupos de recursos do bot e, abertos, os itens com a origem |

Uma folga de 0,03 nas trocas evita que o nível oscile. O ponto sob o cursor fica parado quando o nível muda. Cada nível dimensiona o texto para ter ao menos 12 px na tela no menor zoom dele; o protótipo usa menos, e aqui vale o `DESIGN.md` §4.

Bot é cartão forte, com a cor dele; setor é rótulo discreto com área sombreada; recurso é quase texto (D4). Item mostra origem por palavra (próprio, herdado, bloqueado), sem chave: mudar é da 87. `items: "withheld"` vira "Você não vê os recursos deste bot". Família em `unavailable` diz "Não carregou" e oferece tentar de novo. Tipo desconhecido é um nó comum com nome.

### Foco, visões e linhas (D5, D8, Q8)

- Encostar mostra a prévia; selecionar fixa. O caminho até a empresa, os filhos e os bots ligados ficam acesos; o resto esmaece sem sumir. O topo mostra o caminho, e cada parte dele é clicável.
- **Estrutura:** a árvore. **Recursos:** abre os grupos de recursos. **Ligações:** todas as ligações. **Atividade:** o que está em andamento; o que está parado esmaece.
- Linha é permissão; só na Atividade há também a do repasse (item abaixo). De longe, as ligações entre dois setores viram uma, com a contagem; de perto se desdobram. Fora de Ligações aparecem só as do nó em foco e a que está em uso, que "corre" (D9).
- **Repasse, só na Atividade.** Uma linha de contas, com seta para quem recebe: juntas e correndo no que está em andamento; espaçadas, paradas e com "Trabalho na fila" escrito no que espera. O topo traz a legenda "Trabalho em andamento" (quem está trabalhando para quem), "Trabalho na fila" e, quando há uma, "Ligação em uso" (por onde o trabalho tem permissão para passar). De longe os repasses entre dois setores viram um, com a contagem; dentro de um setor fechado não há linha. O que já corre por uma ligação em uso entre os mesmos dois nós fica com a linha dela, que passa a dizer "Trabalho em andamento"; o que espera tem sempre a linha de contas. Só entra o que `/api/team-map` já manda à pessoa e cujos dois bots estão na leitura. Com movimento reduzido nada corre. Quem não vê a linha tem os mesmos pares e estados em "Quem repassa a quem".
- A contagem soma só o que a leitura trouxe. O que o servidor ocultou não deixa rastro na tela.

### Estado, balões e gestos (Q5, D9)

Estado é ponto, palavra e expressão: Pronto, Pensando, Escrevendo, Trabalhando, Esperando outro bot, Precisa de você, Concluiu, Parou com erro, Pausado. Sai dos sinais que o cliente já recebe (`src/state/ipe-activity.ts`, `src/state/turn-status.ts`); nenhuma leitura nova de conversa. O cartão mostra só atividade que a pessoa já pode ver hoje.

| Acontecimento | Balão | Duração |
| --- | --- | --- |
| começou a escrever a resposta | três pontinhos | enquanto escreve |
| resposta pronta na conversa da pessoa | a primeira linha | 6 s, depois vira a linha do cartão |
| terminou um trabalho | "Concluído" | 4 s |
| precisa da pessoa | "Preciso de você" | até ela abrir |
| passou trabalho a outro bot | "Passei para" e o nome | 4 s |
| parou com erro | "Não consegui terminar" | até ela abrir |

O catálogo é fixo; nem modelo nem sorteio escolhem balão. No máximo três balões à vista, na ordem: precisa da pessoa, erro, resposta, demais. Só do nível 3 em diante; antes, a marca fica no ponto. Em repouso, um só bot visível por vez pisca ou olha em volta, a intervalos de 20 a 40 s; nunca com a aba escondida. O protótipo usa de 5 a 11 s, o que contraria o "raros" da Q5. Com movimento reduzido nada se move e o balão aparece sem transição.

### Barra de mensagem e resposta (Q3b, Q4, Q10)

Abre pelo botão "Falar com um bot" ou por "Conversar" sobre nós selecionados. Sem atalho de teclado que a abra. Some com Esc, ao clicar fora com o campo vazio ou depois do envio; com texto, clicar fora não perde nada.

- Destino: o que está mencionado; senão, os bots selecionados; senão, o bot principal da pessoa. O destino aparece escrito na barra antes do envio.
- Sem menção e com seleção que não é de bots, vai ao bot principal com os nomes dos nós selecionados no texto, visíveis e removíveis (Q10).
- Um bot: o painel abre na conversa dele. Vários: abre o resumo do envio, com uma linha por bot (enviado, na fila, escrevendo, primeira linha, falhou e tentar de novo).
- Bot com quem a pessoa não conversa não é oferecido. Mantém `@everyone` e "parar" como hoje.

### Barra lateral, lista e celular (Q3)

- Coluna de 56 px com Studio, Lista de bots, Automações, Arquivos da equipe, Apps e Conta. O que hoje está no menu de ferramentas continua nele.
- "Lista de bots" abre a lista atual ao lado, com pastas, fixados, arquivados e busca, e fica aberta até ser fechada; a escolha é lembrada. Fechada, o botão tem um ponto quando há algo não lido ou pendente, sem número.
- Abaixo de 768 px a inicial é a lista por equipe, com estado e não lido, e "Ver mapa" a um toque. O chat ocupa a tela, e voltar retorna de onde se veio. "Ver lista" existe em toda largura.

### Arrumar e mover (Q7, Q7b, D7)

Mover um bot já existe no mapa, então entra aqui, sobre as operações da 85; o resto dos gestos é da 88.

- Soltar entre irmãos arruma (`arrange`), vale na hora e tem desfazer. Soltar em outro setor pede a prévia (`move_bot`).
- Durante o gesto acendem os destinos que `can` permite; os outros esmaecem e dizem o motivo. A tela não repete regra do servidor, e `src/lib/group-map.ts` sai.
- A prévia é um fantasma no destino, com ganhos, perdas, o aviso de efeito oculto e "Aplicar" e "Cancelar". 409 troca a prévia pela nova, sem aplicar. Depois de aplicar, "Desfazer" fica à vista por 10 s.
- O mesmo por teclado e toque: "Mover para…" e "Subir" ou "Descer" no menu do nó.
- Uma leitura nova que chega durante o gesto só entra quando ele termina.

### Linha única (I11, R2 Q6)

- O Studio entra com `features.singleLine` desligada. Desligada, a tela não mostra nada da linha única nem chama as rotas `/lines`.
- No último passo do roadmap, depois do P15 da 82 e do P15 da 81, a chave passa a valer sempre e sai do código: quadro, `lines`, `line_act`, a seção "Operadores" e o que a 81 pôs atrás dela ficam ligados.
- Com a chave ligada, "Em andamento" aparece no topo do chat quando a linha da pessoa tem sessões de trabalho, e se expande com objetivo, situação e bloqueio de cada uma (`SessionState`), com "Abrir". Sem sessões, não ocupa espaço.
- Conversas antigas não são migradas nem apagadas.

## Matriz de paridade do mapa atual

Fora das 16 seções do bot, que são da 87.

| Hoje no mapa | No Studio |
| --- | --- |
| Cartão por grupo, "Sem grupo" | setor na árvore; bot sem grupo sob a empresa |
| Visão "Grupos" em árvore | a própria árvore e "Ver lista" |
| Abrir chat e configurações do bot | clique; "Configurar" no menu do nó |
| Trocar o modelo pelo cartão | menu do nó, com o seletor de hoje |
| Mover com ganhos e confirmação | prévia com ganhos e perdas |
| Ordem dos bots, por navegador | arranjo da organização, por quem pode (Q7); os outros deixam de ordenar |
| Posição livre dos cartões | sai: a disposição é automática (Q6) |
| Linhas de repasse e "quem repassa a quem" | visão Atividade, com ou sem ligação entre os dois bots; a lista abre pelo topo dela |
| Ligações entre agentes | "Gerenciar ligações" no menu do bot e no da empresa, nos dois modos, e na visão Ligações do avançado; abre o diálogo de hoje, para quem está identificado, como hoje |
| Telas dos computadores ao vivo e a chave que as liga | visão Atividade, nível 4, no cartão do bot, com a mesma chave |
| Computadores da equipe: ver, adicionar, atribuir | botão na visão Atividade abre o painel de hoje; o atalho "Adicionar" do mapa vira o botão de criar desse painel |
| Computador do bot, no cartão selecionado | "Configurar" no menu do nó, na página de computador do bot |
| Site em que o bot navega (`bots.manage`) | linha do cartão, na visão Atividade |
| Contexto e memória do grupo e gerais | menu do setor e da empresa, com os diálogos de hoje |
| Barra de mensagem e destaque do envio | barra sob demanda; o cartão acende ao enviar |
| Contagem de bots | no nó da empresa |

Nota da S13 (2026-12-27): a P4 tira do simples a visão Ligações, não a função; por isso ela está também no menu do nó.

## Interfaces e UX

- **Rotas novas:** nenhuma. Lê `GET /api/studio` ao abrir e a cada quadro `studio`, com `If-None-Match`; `/api/team-map` a cada 3 s, só com o mapa à vista.
- **Teclado:** a árvore é uma parada de Tab. Setas andam entre pai, filhos e irmãos; Enter abre o chat do bot ou o ramo; Shift+Enter abre e fecha o ramo de qualquer nó (emenda aprovada pelo Chefe em 2026-12-27: sem ela, os recursos de um bot não se fecham pelo teclado); Espaço seleciona; Home e End vão às pontas; `+`, `-` e `0` controlam o zoom com o foco no mapa; Esc fecha barra, prévia e seleção, nessa ordem. O nó focado sempre entra na área visível.
- **Leitor de tela:** `role="tree"`, nível, posição e total; o nome inclui estado e pendência. Mudança de estado só é anunciada no nó em foco.
- **Busca:** um campo no topo acha nó por nome, abre o ramo e centraliza. **Minimapa:** no canto, só quando a árvore não cabe na tela; fora do celular.
- **Estados:** carregando, sem bots, só a empresa, leitura parcial, falha ao ler (mantém a última e avisa) e sem conexão.
- Duas aparências, 1440 × 900, 1024 e 390 px, `en` e `pt-br`. "Setor" para o agrupamento de bots, "grupo" para o de conversa.

## Emendas ao DESIGN.md

Texto aprovado, no idioma do arquivo. Só entra com o código (P3).

| Seção | Emenda |
| --- | --- |
| §1.1 | Acrescentar: "In the Studio, life comes from real work. At rest one visible mascot at a time may make a small idle gesture, 20 to 40 seconds apart." |
| §2, abertura | "The app has four places: the **Studio** (the organisation, and home), the **bot list**, the **chat** and the **bot panel**." |
| §2, cabeçalho | Trocar a exceção de New thread por: "New conversation and other conversations live in the chat's ⋯ menu; ⌘T still starts one. With Thread tabs on, the tabs keep their plus." |
| §2, confirmações | Acrescentar: "In the Studio, a change of access shows a ghost preview with Apply and Cancel in place; it is not a dialog." |
| §4 | Acrescentar: "On the Studio canvas the 12px floor is measured on screen: a detail level only shows text that clears it at that level's smallest zoom." |
| §6 | Substituir a regra da barra aberta: "The rail is 56px. The bot list opens beside it at 280px and stays until closed. The chat keeps 440px and the map 480px; when both don't fit, the chat takes the map's place." |
| §8 | Acrescentar às superfícies que flutuam: a barra de mensagem, o minimapa e os balões do Studio, com `popover-surface`. |
| §10 | "No loops": acrescentar a ligação em uso e o repasse em andamento. "Mascots hold still at rest": acrescentar a exceção do §1.1. Movimento da câmera e da árvore: até 260 ms. |
| §13 | Acrescentar: "The Studio is the same in both modes; Simple shows fewer kinds of node." |
| Nova §18 "Studio" | Os três pesos (D4), estado em três sinais (D9), foco e contexto (D5), catálogo fixo de balões (Q5) e linha é permissão (Q8), menos a de contas, que é trabalho e só aparece na Atividade. |

"Settings for one bot live in its bot panel" (§2) só muda na 87.

## Segurança e operação

- A tela mostra o que a leitura trouxe e não infere o resto. Esconder ou esmaecer não é proteção: a operação confere de novo.
- No navegador ficam só ids de nós abertos, zoom e área, por ambiente e por pessoa. Nome e conteúdo, não.
- Balão e última linha usam a conversa que a pessoa já lê, com a mesma limpeza de segredos da lista. Bot em `settingsOnly` não mostra linha.
- Falha da leitura não derruba o chat: o painel e a lista funcionam sem o mapa.
- Mapa escondido (chat expandido ou aba em segundo plano) não consulta atividade nem anima.

## Verificação e mudança

- **Testes:** unidade em árvore, disposição, níveis, foco, catálogo e destino da mensagem; de tela em teclado, gestos, painel e lista; de ponta a ponta no navegador para abrir, conversar, enviar a vários, mover, desfazer e celular.
- **Medição:** 30, 300 e 1.200 nós, no mesmo tipo de navegador do experimento. Alvos: navegar a 50 quadros/s com 300 e 45 com 1.200; abrir ramo em até 200 ms com 300. O teste guarda o número de nós no DOM, que não oscila com a máquina.
- **Não coberto pela medição:** toque em aparelho real, outros navegadores e leitor de tela real. Ficam para o ambiente funcional.
- **Migração:** nenhuma. As chaves antigas de posição e ordem no navegador são ignoradas.
- **ADR:** nenhuma aceita é contrariada, então não há ADR nova. O canvas próprio está decidido na Q14.
- **Charter:** na entrega, Interface muda "Sidebar", "Grupos na interface" e "Ligações entre agentes" e ganha "Studio".

## Escolhas técnicas

Do agente, dentro do que foi decidido.

| Escolha | Motivo |
| --- | --- |
| `activeView: "chat"` continua sendo "há conversa na tela" | mais de dez módulos dependem disso para lido, presença e avisos; trocar o significado em cada um erraria em silêncio |
| DOM e SVG, não Canvas 2D | texto, foco, leitor de tela e o mascote já funcionam em DOM; o experimento mediu essa base |
| Câmera fora do estado do React | o redesenho a cada movimento é a causa da lentidão de hoje |
| Lista atual reaproveitada, não refeita | pastas, fixados e arquivados não podem se perder (Q3) |
| Painel lateral do chat toma o lugar do mapa | três colunas não deixam 440 px ao chat em 1440 |
| Mover entra na 86 | o mapa atual já faz; esperar a 88 tiraria função |
| Sem chave de recurso para o Studio | as fatias entram sem ligação com o app até a S8; uma chave manteria dois inícios |

## Riscos

| Risco | Resposta |
| --- | --- |
| O chat deixar de ser marcado como lido, ou ser marcado sem estar à vista | `activeView` preservado e testes de lido, presença e avisos com o chat ao lado e expandido |
| Quem vive no chat perder a lista sempre à vista | a lista fica aberta quando aberta, e a escolha é lembrada |
| Organização grande ficar lenta | teto de nós no DOM, ramos recolhidos e medição antes de ligar como página inicial |
| Leitura da 85 passar a vir por ramo acima do alvo dela | a árvore aceita ramo sem itens carregados e os pede ao abrir |
| A rota de linhas da 82 não devolver a linha da própria pessoa | conferir ao começar a S14; se não devolver, parar e levar ao Chefe, sem criar rota paralela |
| Balões cansarem | teto de três, catálogo fechado e nenhum som |
| Conflito com a 84 e as correções em `App.tsx`, `store.tsx` e catálogos | um dono por vez, marcado no plano |
| A retirada do mapa antigo levar junto algo em uso | matriz de paridade como teste de aceite antes da S15 |
