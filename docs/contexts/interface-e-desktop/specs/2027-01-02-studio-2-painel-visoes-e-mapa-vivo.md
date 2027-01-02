# 2027-01-02-03 — Studio 2: painel único, visões, nós de conexão, layouts e base do mapa vivo

**Situação:** aprovada pelo usuário em 2027-01-02.

[Grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md) (Q6 a Q8, Q11, Q26 a Q29, Q34, Q35, Q48, Q54 a Q61, Q79 a Q81, Q100, Q101). Depende da 2027-01-02-02 (sem modos).

## Só o usuário decide

Nenhuma pergunta: não há dependência nova, exclusão de dados, segredo, gasto nem gravação externa, e o produto está decidido no grilling.

## Objetivo e experiência

Configurar abre hoje em cinco lugares: o nó que abre no lugar (`src/components/studio/open/OpenNode.tsx`), as janelas dos nós (`studio/nodes/`), a página de ficha no celular (`card/BotCardPage.tsx`), o painel de configurações (`openBotSettings`) e Ajustes → Grupos (`openGroup`). O clique muda conforme o nó (`StudioPage.tsx`). O zoom esconde detalhe (`src/lib/studio/detail.ts`) e o mapa para em 200 nós (`visible.ts`).

Depois: todo nó abre o mesmo painel, a pessoa escolhe o que ver e como arrumar, o zoom só aproxima e o mapa se mexe quando um bot usa um recurso.

## Escopo

Entra o que o Design descreve; expandir e retrair tudo continuam.

Fica fora, com a dona: fim dos modos (02); “+”, conectar, Biblioteca e “Aprendida” (04); herança (05); engrenagem, fila e suplente (06); grafo da memória (07); topo e barra (08); base de documentos (09); ligações com pessoas (14). O movimento próprio de cada tipo vem com o nó dele (04 a 07, 14).

## Design

### Painel

A coluna direita do `StudioShell` passa a ser o painel, com as abas **Conversa** e **Configurar**. A conversa continua montada quando a outra aba está à frente, para não perder o rascunho.

- Bot e o próprio nó da pessoa: as duas abas. Bot abre a conversa principal, como hoje (`useOpenTreeBot`).
- Empresa, setor, outra pessoa, canal, família e item: só Configurar, conforme o `can`.
- Configurar reaproveita os corpos que já existem (`card/`, `nodes/`, `open/`, `channels/`, `people/`). Rotas e permissões não mudam.
- Janela grande (`NodeModal`) só para tarefa longa: texto longo, memória, conectar canal, lista grande. Uma janela nunca abre outra.
- Com mudança não salva, trocar de nó pede confirmação (`useUnsavedGuard`).
- No celular o painel é a página inteira, no lugar de `BotCardPage`.
- Setor tem “Mais do setor” para Ajustes → Grupos, até a 04 e a 08.

Saem o nó que abre no lugar e o `StudioPeek`.

### Visões, chaves e ordem

| Visão | Mostra |
|---|---|
| Estrutura (padrão) | empresa, setores, bots e pessoas; um bot aberto mostra o que tem |
| Só setores | empresa e setores |
| Só bots | todos os bots, direto sob a empresa |
| Conexões | bots e pessoas, com as ligações entre agentes |
| Recursos | setores e bots com o que cada um tem |

Atividade vira chave; Ligações vira Conexões; Demandas, Operação e Histórico não mudam.

Conexões tem três filtros que se somam (o quarto, Pessoas e recursos, vem com a 14): entre bots, bots e pessoas, entre pessoas, pela espécie das duas pontas (bot pessoal conta como pessoa). As linhas são as de `view.links`, já recortadas por `linkViews` (`server/agent-links/view.ts`): quem participa e a administração, nunca o conteúdo.

Chaves por tipo escondem setores, bots, pessoas ou cada um dos seis nós. O escondido continua na busca. Um setor escondido deixa os filhos no lugar dele.

Ordem: **manual** é a de `org_layout`, a mesma para todos; **por nome** e **o que pede ação** são ordenações da tela. Pede ação, nesta ordem: estado “falhou”, “precisa de você”, `asks`, `warnings` e canal com problema, em si ou dentro. Arrastar para reordenar só na manual.

### Layouts

`layoutTree` ganha o tipo:

- `lr`, esquerda para a direita (padrão): uma coluna por nível, tudo à direita;
- `tb`, organograma: de cima para baixo;
- `mm`, mapa mental: o arranjo atual, com os dois lados; só nele vale “passar para o outro lado”;
- `blocks`, blocos: setores como caixas, com o conteúdo dentro, sem linhas de pertencimento.

Arrastar segue a Q11.

### Formato dos nós

Cada nó é uma **bola** ou um **quadrado de cantos arredondados** (raio de 28% do lado), com ícone ou iniciais dentro e o nome fora. Vale para todos, inclusive os seis nós e os itens.

- Três grupos, cada um com o seu formato: empresa e setores; bots e pessoas; recursos (os seis nós e os itens). De fábrica: quadrado, bola e bola.
- Lado em px: empresa 68, setor 58, bot e pessoa 56, nó de recurso 44, item 36.
- Nome **embaixo** em `lr`, `mm`, Conexões e nos setores do `tb`; **ao lado** nas pilhas do `tb` e em `blocks`, que cabem mais.
- A linha encosta na borda da forma, na altura do centro dela; as colunas se alinham pelo centro. “+”, contagem e marca de problema ficam na borda. O balão de atividade não cobre o nome de outro nó.
- O formato nunca é o único sinal da espécie: o ícone e o rótulo acessível a dizem.

Cada pessoa escolhe, no botão **Formato** do mapa, para todos os nós ou por grupo. Quem tem `org.manage` define o padrão da empresa, que vale, grupo a grupo, para quem não escolheu. No mesmo menu, essa pessoa tem “Definir como padrão da empresa”; para todos, “Usar o padrão da empresa” apaga a escolha própria. Trocar o formato não move nenhum nó.

### Preferências de cada pessoa

Visão, layout, ordem, formato, filtros, chaves e atividade ficam no servidor, no campo `studio` de `people/<pessoa>/preferences.json` (`server/person-preferences.ts`), para valer em qualquer aparelho sem tabela nova. Rotas `GET` e `PUT /api/me/studio`, permissão de conta, sempre só a própria pessoa; token de script é recusado. O bot pessoal lê e muda as mesmas preferências pelo registro de ajustes (`server/app-settings/registry-preferences.ts`), como a tela. O padrão de formato da empresa é o ajuste `studio.nodeShapes`, no registro de ajustes, com `org.manage`, como `org.botReach`; `GET /api/me/studio` o devolve ao lado das preferências. Arquivo ilegível vale como padrão e recusa a gravação, como hoje. Ramos abertos, zoom e área continuam no navegador (`opened.ts`, `kept-area.ts`).

### Nós de conexão

Seis famílias sob o bot (e sob setor e empresa, só com o que a leitura já dá): **Ferramentas** (`mcp`, `app`, `capability`, `computer`), **Skills** (`skill`, mais as capacidades de escrever skills e as skills embutidas), **Memória** (`memory`), **Informações** (`folder`), **Canais** (os nós de canal e de evento, que passam a ficar agrupados) e **Automações** (`routine`, `webhook`, `app-event`, esperas). Aparecem só com conteúdo, retraídos, com a contagem. O agrupamento é só da tela.

Capacidades (Q79 a Q81): `server/studio/items.ts` já emite `capability` para o que está conectado (`packages/phone-protocol/src/connections.ts`). Falta emitir, com estado `engine` (“vem com a IA”), o que o motor não deixa tirar, pela mesma regra de `server/host/bot-connections.ts` (extraída para uma função só). `data` e `pages` viram os itens Dados e Páginas e apps. `automations` vai para Automações; `teamwork` aparece como linha; `setup` fica no painel. A chave da memória fica no nó Memória.

Herdado aparece mais claro, com a origem no painel. Bot fechado hoje manda só nomes (`foldBranches`, em `branches.ts`); o nó passa a trazer também `inherited`, as chaves herdadas por família, sem dizer de onde.

Expandir tudo abre famílias e itens. Com mais de 50 bots abertos, a tela pede a leitura inteira, sem `open`, para não montar URL enorme.

### Desenho sem teto

Um tamanho por nó, em qualquer zoom. Saem os quatro níveis, o teto de 200 e a escolha “seguir o zoom”. Até 350 nós visíveis, DOM; acima, um canvas com a mesma geometria, marcas e ícones, sem biblioteca. Abaixo de 16% de zoom, pinta por lotes de cor. O nó em foco continua em DOM por cima do canvas, para teclado, menu e leitor de tela. Balões seguem no DOM; no canvas, só a marca de estado.

Protótipo, Chrome sem placa de vídeo, mapa inteiro: 2.269 nós, 9,6 ms por quadro; 11.336 nós, 43 ms com os lotes; de perto, 3 ms. Com os nós em bola e quadrado: 7 ms e 31 ms. Nessa escala o mapa inteiro é ilegível. Por isso: abrir onde a pessoa estava (ou nos bots dela), expandir sem mover o nó em foco (`carried`) e manter minimapa, busca e “ver tudo”.

A **lista** é a forma acessível: passa a ter famílias e itens, com a mesma visão, ordem, chaves e atividade, e abre o mesmo painel. Acima de 350 nós, o mapa oferece “Ver em lista” ao leitor de tela.

### Mapa vivo

Fato: `item.started`, `item.completed` e `turn.completed` (`runtime-events.ts`). O quadro `runtime` leva conteúdo e não diz o nó, então o mapa não o usa.

Um módulo novo, `server/studio/activity.ts`, assina o barramento e traduz cada chamada em `StudioAct`:

- servidor MCP (`mcpServer` ou o prefixo `mcp__nome__`) ou app → item de Ferramentas;
- ferramentas próprias (web, terminal, dados, e-mail e demais) → a capacidade, por uma tabela;
- skill e nota de memória, reconhecidas no servidor entre as que o bot tem → o item; sem reconhecer, o nó da família;
- rotina ou gatilho que abriu o turno, e canal dele → Automações ou Canais;
- pedido a outro bot (`coordinator.liveEdges`) → a linha;
- o que não se reconhece → só o bot acende.

O quadro leva ids de nó, fase, êxito e um nome curto (`describeTool`, `server/activity.ts`). Nunca argumento, resultado, caminho ou texto.

Envio: quadro `studio-act` pela corrente ao vivo, em lote: o primeiro ato sai na hora, os seguintes a cada 250 ms, com até 50 atos por lote; iguais se juntam com contagem; o que sobra vira “bot trabalhando”. Não entra no `replayBuffer` nem em log. Sem pessoa conectada, nada é montado; nenhum bot espera por isso.

Quem recebe (Q59), conferido por cliente no servidor: precisa ver o bot; o ato num recurso só vai a quem a leitura entregaria aquele item; o de um canal ou ligação, a quem vê o nó ou a linha; de bot pessoal alheio, nada; token de script, nada.

Tela: a luz vai do bot ao recurso, o recurso fica aceso, a volta é verde ou vermelha, com o nome curto. Ramo retraído anima o visível mais próximo acima; só anima o que está na tela; mapa parado quer dizer que nada acontece. O painel mostra “Agora” com os últimos atos recebidos (Q61). A atividade é **completa** (padrão), **discreta** (só cores e estado) ou **desligada**. Com `prefers-reduced-motion` ou `data-reduced-motion`, cor e texto, sem movimento.

### Erros e concorrência

Item que some leva o painel ao dono. `PUT /api/me/studio` é o último que vale. Ato sem começo conhecido é ignorado; `turn.completed` apaga os do turno; um ato sem fim some em 10 minutos.

## Segurança e operação

Nenhuma leitura ganha destinatário novo. O quadro de atividade tem testes negativos por perfil e token, e um de que nenhum campo carrega entrada de ferramenta. Sem log novo com conteúdo.

## Verificação

| Requisito | Aceite |
|---|---|
| R1 Um painel | A1 clicar em cada espécie de nó abre o painel; a conversa volta com o rascunho |
| R2 Visões e chaves | A2 cada visão mostra só o da tabela; os três filtros somam; membro não vê ligação alheia |
| R3 Layouts e ordem | A3 os quatro sem sobreposição; `mm` mantém os lados; por nome não muda a ordem dos outros |
| R9 Formato | A9 os dois formatos nos quatro layouts sem sobreposição, em DOM e canvas; a escolha da pessoa vence o padrão da empresa, grupo a grupo; sem `org.manage` o padrão não muda |
| R4 Preferências por pessoa | A4 voltam em outro navegador; uma pessoa não lê nem grava as de outra |
| R5 Nós de conexão | A5 seis nós só com conteúdo, com contagem; item do motor diz “vem com a IA”; herdado mais claro |
| R6 Zoom e escala | A6 nada muda com o zoom; 2.269 nós abertos, todos alcançáveis; lista e teclado chegam a cada um |
| R7 Fato e sigilo | A7 chamada real acende o recurso certo; quem não vê o item não recebe; nada de conteúdo no quadro |
| R8 Volume e movimento | A8 200 bots agindo respeitam o teto; desligada e movimento reduzido não animam |

## Emendas

- `DESIGN.md` 10: a luz de atividade ao vivo é repetição permitida enquanto o fato dura; cada viagem em até 450 ms, como no protótipo; só o que está na tela; reduzir movimento troca por cor e texto.
- `DESIGN.md` 2 (onde se configura) e 18: saem o nó que abre no lugar, a pessoa que abre no lugar, um aberto por bot e o nível de balão; entram painel único, visões, layouts, formato dos nós, seis nós e atividade.
- Charters: Interface e desktop (Studio, ficha, nós); Servidor e conversas (`/api/me/studio`, `inherited`, `studio-act`).
- ADRs: nenhuma.
