# Spec — leitura única da estrutura e operações para tela e bot (2026-12-27-85)

Mudança [2026-12-27-85](../../../changes/registro/2026-12-27-85.md), Studio S1. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (citado como Q e D) e [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (citado como C-Q, L e N). [Plano](../plans/2026-12-27-leitura-unica-da-estrutura.md). **Aprovada pelo usuário em 2026-12-27:** “Todas recomendações”.

## Decisões tomadas na aprovação

2026-12-27. O grilling não respondia a cinco pontos. À tabela com a recomendação de cada um, o usuário respondeu: “Todas recomendações” (resposta recebida e repassada pelo Chefe).

| Nº | Decisão |
| --- | --- |
| P1 | A trilha é feature. |
| P2 | A migração do `identity.db` está autorizada: duas tabelas novas, só acréscimo, sem alterar nem apagar dado. |
| P3 | Quem não tem `connectors.manage` lê só "herdado", sem o nome do grupo de onde o recurso veio. O tipo da origem aparece a quem já vê o item. |
| P4 | A prévia avisa quem move um bot de que há efeito fora da vista dela, numa frase única, sem dizer o quê, quantos nem de quem. |
| P5 | Mover bot, mudar grupo e liberar recurso continuam também pela conversa (Q10; ADR 0014, item 4). Só a configuração de canal fica exclusiva da tela (N3). |

## Objetivo e experiência

**Problema.** O mapa de hoje junta cinco leituras (`/api/bots`, `/api/org`, `/api/team-map`, `/api/team-computers`, `/api/agent-links`) e não mostra recursos. A tela repete regras do servidor para saber onde um bot pode cair, a prévia de mover só conta o que se ganha, a posição fica no navegador de cada um, e só o que o bot muda pela conversa tem desfazer.

**Resultado.** Quem abre o Studio recebe, numa leitura, a árvore que pode ver: cada nó, o que ele tem, de onde veio e o que pode ser feito com ele. Cada ação é uma operação do servidor, a mesma para a tela e para o bot, com prévia, autoria e desfazer.

**Quem usa.** A tela é da [2026-12-27-86](../../../changes/registro/2026-12-27-86.md) à 88; esta mudança entrega o servidor e o contrato, sem tela nova.

**Três exemplos, de processos diferentes.**

- *Financeiro.* Rui responde por "Contas a pagar" e pede a prévia de levar o bot Conciliador para "Fiscal". Lê que o bot ganha a ferramenta liberada a Fiscal, perde a planilha liberada a Contas a pagar, e que as pessoas de Fiscal passam a conversar com ele. Confirma.
- *Engenharia.* Lia, sem permissão administrativa, vê os grupos, os bots com quem conversa e o próprio bot com os recursos dele. Um bot que ela não alcança não está na resposta, nem como contagem.
- *Manutenção, pela conversa.* Um administrador pede ao bot principal "crie Oficina dentro de Operações". O bot executa a mesma operação da tela; o mapa aberto de outro administrador se atualiza, e a mudança tem desfazer.

**Critérios de sucesso.**

1. Para cada perfil de pessoa, tudo o que está em `GET /api/studio` já está em alguma rota que ela lê hoje, salvo o tipo da origem (P3) e o arranjo. Um teste em servidor isolado prova.
2. Um nó oculto não deixa rastro: nem id, nem nome, nem contagem, nem linha, nem mudança na versão da leitura.
3. Uma operação dá o mesmo resultado, a mesma recusa e o mesmo registro pela tela e pelo bot.
4. Um tipo de nó novo (os canais) entra sem mudar o formato.

## Escopo

**Incluído:** a leitura (Q6, Q9, Q15); origem e significado de cada item (Q11, D6); atualização ao vivo (Q12); o arranjo (Q7, Q7b); o executor único de operações com prévia de ganhos e perdas, confirmação e desfazer (Q10, Q11, Q12).

**Fora:**

- Telas: 86, 87 e 88. O mapa atual continua com as rotas dele até ser trocado.
- Criar ligação no mapa, equipe nova pausada, histórico das mudanças e desfazer de uma mudança antiga (L12): 88. Ver ligações entra aqui.
- Bot que nasce com o mínimo (Q13): 89. Canais: [84](../../../changes/registro/2026-12-27-84.md) em diante. Ferramenta do bot para operação que ainda não tem: [91](../../../changes/registro/2026-12-27-91.md).
- Preferências do bot pessoal (N1, N2). São definidas na conversa; a leitura mostra o bot e o que ele tem, e nenhuma operação desta mudança as altera.
- Atividade ao vivo (quem está trabalhando): segue em `/api/team-map` e nos quadros de bot, porque muda a cada segundo e a estrutura não.
- Rascunho em lote, arranjo por pessoa e bot que reorganiza sem pedido.
- O agente de IA de fora: a leitura não o inclui e nada nele muda; a retirada é decisão pendente do usuário.

## Design

### A leitura

`server/studio/` compõe as funções que já respondem às telas; não cria regra de visibilidade. Cada família de dados é um **leitor** que recebe quem olha e devolve só o que essa pessoa vê.

| Parte | De onde vem | Quem recebe |
| --- | --- | --- |
| Empresa e grupos | `org-host.view` | toda pessoa ativa (ADR 0014, 6.2) |
| Bots | `VisibleSet.bot` e a projeção de `/api/bots` | quem já vê o bot |
| Pessoas | `people` de `org-host.view`, mais a própria pessoa | quem é do grupo ou o gerencia; cada um vê a si |
| Bot pessoal | `VisibleSet.bot` | o dono, com a exceção de hoje para dono desativado |
| Itens do bot (ferramentas, skills, memória, pastas) | as funções de `/api/bots/:id/{resources,skills,memory}`; as pastas, do registro do bot | dono, `bots.manage` ou responsável |
| Liberações de um grupo ou da empresa | `ResourceGrants.list` | `connectors.manage` |
| Rotinas e automações | `automationView` | completo, resumo ou nada (ADR 0027) |
| Ligações | `linkViews` | como hoje (ADR 0023) |
| Canais de evento | `createChannelViews` | como hoje: some por inteiro se tem bot que a pessoa não alcança |

Quem conversa com um bot e não vê os recursos recebe o bot com `items: "withheld"`, sem lista nem contagem. Um leitor que falha não derruba a leitura: a família vem em `unavailable`, e a tela diz que não carregou, em vez de mostrar que está vazia.

Conteúdo nunca entra: texto de memória, instruções, contexto de grupo, endereço de servidor, segredo. A leitura traz nome, estado e tipo; o conteúdo continua na rota dele.

### O formato

Em `packages/phone-protocol/src/studio.ts`:

```ts
interface StudioView {
  version: string;             // resumo da projeção de quem lê; também é o ETag
  root: string;                // nó da empresa
  nodes: StudioNode[];         // cada coisa uma vez
  places: StudioPlace[];       // onde ela aparece na árvore
  items: StudioItem[];         // o que um nó tem
  links: StudioLink[];         // linhas de permissão fora da árvore
  unavailable: string[];       // famílias que não puderam ser lidas
}
interface StudioNode { id: string; kind: string; name: string; state?: string; items?: "withheld"; has?: Record<string, (string | [name: string, key: string])[]>; can: StudioAction[] }
interface StudioPlace { node: string; parent: string; role?: string; side?: "left" | "right"; order?: number }
interface StudioItem {
  id: string; holder: string; family: string; name: string; state?: string;
  meaning: "granted" | "routed" | "assigned";
  origin: { kind: "own" | "inherited" | "blocked"; from?: string };
  can: StudioAction[];
}
interface StudioLink { id: string; from: string; to: string; kind: string; state: string; can: StudioAction[] }
interface StudioAction { op: string; allowed: boolean; reason?: string }
```

- **Ids** levam o tipo: `company`, `unit:<id>`, `bot:<id>`, `person:<chave>`.
- **`nodes` separado de `places`** porque uma pessoa pode estar em dois grupos, e um canal poderá servir a vários bots (C-Q24): a coisa é uma, os lugares são vários.
- **`kind` e `family` são texto aberto.** O cliente mostra o tipo que não conhece como nó comum. Um canal entra como `kind: "channel"`, sob a empresa, o setor ou o bot do dono (C-Q34); a ligação dele com o bot entra em `links`, e as permissões, o modo e o perfil (C-Q18, C-Q26) são itens da ligação, porque `holder` aceita o id de uma ligação. Grupo de conversa pendente (C-Q35) e canal caído (C-Q36) são `state`.
- **`can`** diz o que a pessoa pode fazer ali e, quando não pode, o motivo (D7). Substitui a regra repetida na tela (`src/lib/group-map.ts`). É ajuda de tela: a operação confere de novo.
- **`receive_bot`** (emenda de 2026-12-27, pedida pela 86 e aprovada pelo Chefe) diz, em cada setor e na empresa, se a pessoa pode pôr um bot ali, para a tela acender os destinos ao arrastar. No setor, é de quem tem `bots.manage` ou gerencia o setor (motivo `manages-group`); na empresa, de quem tem `bots.manage`. Só fala da permissão de quem lê, num nó que essa pessoa já vê, e não é uma operação: `move_bot` confere as duas pontas com `mayMoveBot`.
- **Quem não vê uma ponta não recebe a linha.** `from` de uma origem só sai se quem lê pode saber da liberação (P3).
- Bot sem grupo fica sob a empresa.

### Origem e significado

| O que existe hoje | Significado (Q11) | Origem no bot |
| --- | --- | --- |
| Recurso liberado a todos ou a um grupo da linha do bot | concedido | herdado |
| Recurso liberado direto ao bot | atribuído | próprio |
| Skill do grupo; skill de todos os bots | concedido | herdado |
| Skill atribuída ou própria; memória; pastas | atribuído | próprio |
| Computador do grupo | concedido | herdado |
| Coordenação de um grupo | atribuído | próprio |
| Evento de canal que um fluxo entrega a um bot | encaminhado | herdado do canal |

**Bloqueado** é o herdado que o próprio bot deixou de fora. Já existe, por escolha do bot: `mcpServers` sem o nome, `connectorTools` sem o app, a recusa de skill da biblioteca. A leitura só o mostra. Bloquear restringe e nunca dá acesso (Q11).

A leitura mostra o alcance **real**. Skill de grupo vale só para os bots do próprio grupo e não desce (Q854), e computador de grupo também não; os dois não aparecem em bots de subgrupos.

### Ao vivo

- Toda mudança que afeta a leitura emite `{ kind: "studio" }`, sem dizer o quê, salvo as duas da emenda de 2026-12-31 (abaixo). Só sessão de pessoa recebe, como o quadro `org`. Mudanças próximas saem num quadro só (50 ms, a janela que a tela já usa).
- O cliente relê com `If-None-Match`; se a projeção dele não mudou, recebe 304. A versão é o resumo do que aquela pessoa vê, então uma mudança oculta não a altera.
- Quem reconecta ou perde quadros relê (ADR 0014, 6.3).

### Operações

`server/studio/operations.ts` é o único executor. Sai de `run`, em `server/org-setup-requests.ts`, que já faz ensaio, transação, aviso de confirmação e desfazer para o bot. Ferramentas do bot e tela passam a chamá-lo.

Fluxo: **prévia** (ensaia e desfaz) → **aplicar** → **desfazer**. A prévia devolve uma `mark`, resumo do que foi mostrado. Aplicar o que pede confirmação exige essa `mark`; se o resultado seria outro, a resposta é 409 com a prévia nova (Q12).

Cada operação declara nível, quem pode e por onde é chamada. `via` fica no código: uma chamada por caminho não declarado é recusada, e é assim que os canais (N3) entrarão só pela tela.

| Operação | Nível (Q12) | Quem pode | Tela | Bot |
| --- | --- | --- | --- | --- |
| `create_group` | comum | `org.manage` | sim | `group_setup` |
| `change_group` (nome, rótulo) | comum | `org.manage` | sim | `group_setup` |
| `change_group` (lugar, nível de acesso) | prévia e sim, quando dá ou tira acesso | `org.manage` | sim | `group_setup` |
| `archive_group` | prévia e sim | `org.manage` | sim | `group_setup` |
| `add_person` | prévia e sim | quem gerencia o grupo; responsável novo, `org.manage` | sim | `group_setup` |
| `remove_person` | na tela, prévia e sim; no bot, como hoje | como hoje | sim | `group_setup` |
| `move_bot` | prévia e sim | `mayMoveBot`, como hoje | sim | `group_setup` |
| `set_coordinator` | prévia e sim ao nomear; comum ao tirar | quem gerencia o grupo | sim | `group_setup` |
| `set_group_context`, `undo_group_context`, `set_group_defaults` | prévia e sim | quem gerencia o grupo | sim | `group_setup` |
| `release_resource` | prévia e sim | `connectors.manage` | sim | `mcp_server` |
| `withdraw_resource` | na tela, prévia e sim; no bot, como hoje | `connectors.manage` | sim | `mcp_server` |
| `set_bot_servers` (bloquear ou desbloquear ferramenta herdada) | comum ao bloquear; prévia e sim ao desbloquear na tela | quem edita o bot | sim | `propose_team_setup` |
| `pause` (bot ou grupo) | comum | como hoje | sim | na 91 |
| `arrange` | comum | `org.manage`; o responsável, no próprio ramo | sim | `group_setup` |

- **Autoridade no bot:** a de quem pediu, limitada pela do dono do bot (ADR 0012). Turno sem pessoa é recusado, como hoje. O que o mandato já cobre (ADR 0021) não muda.
- **Uma chamada, um tipo de efeito.** As operações de grupo vão juntas numa transação; recurso, pausa e escolha de servidores vão sozinhas, porque gravam em outro lugar e não há transação única entre eles.
- **Bot pessoal** não entra em grupo nem é movido, como hoje.

### Prévia de ganhos e perdas

Ao mover um bot ou um grupo, a prévia compara antes e depois, nos três significados: recursos liberados, skills do grupo, computador, contexto herdado, pausa herdada, coordenação que se perde, grupos cujas pessoas passam a conversar com o bot ou deixam de conversar, ligações de grupo que passam a valer ou deixam. O que é atribuído ao bot vai com ele, e a prévia diz isso.

Falam-se grupos, não pessoas: "quem é de Fiscal passa a conversar com ele". O que quem move não pode ver não é nomeado (P4).

### O arranjo

Um só para a organização (Q7), no servidor: por nó, o pai em que foi arrumado, a ordem entre irmãos e, nos filhos da empresa, o lado. Quem grava diz `{ node, parent, after, side? }`; o servidor calcula a ordem. Vale a última gravação (Q7b).

- Se o nó muda de pai, o registro antigo deixa de valer e ele vai para o fim. Nó nunca arrumado vai para o fim, por nome.
- O arranjo não é estrutura: não dá acesso, não muda `org_version` e por isso não invalida um desfazer pendente. É o que o separa da ADR 0014, 2.5, em que o responsável não mexe na árvore.
- `after` que a pessoa não vê é recusado como inexistente. A leitura envia a ordem renumerada entre os irmãos visíveis, para um buraco não denunciar um oculto.
- Zoom, área e ramos recolhidos ficam no navegador.

### Dados

`identity.db`, versão do esquema seguinte à da 82 (hoje 7), só com tabelas novas:

- `org_layout(node PRIMARY KEY, parent, side, rank, by, at)`.
- `org_changes(id PRIMARY KEY, at, by, via, bot_id, operations, undo, org_version, undone_at, undone_by)`: o que foi feito, por quem, por qual caminho, e o que desfaz. Sem texto de contexto nem de instrução. A 88 lista e desfaz uma a uma a partir dela (L12).

Desfazer segue a regra de hoje: recusa se a estrutura mudou depois, confere a permissão de quem desfaz e vale uma vez. Arquivar grupo e trocar contexto ou padrões não têm desfazer por aqui; o contexto tem o próprio.
- **Emenda de 2026-12-31** (usuário: “Todas recomendações”). Duas mudanças não emitem o quadro e aparecem na próxima leitura: um app conectado no serviço de fora, que não avisa, e um arquivo que o próprio bot grava, que só se veria vigiando o disco de cada bot, ao custo da velocidade da leitura.

## Interfaces e UX

| Rota | O que faz |
| --- | --- |
| `GET /api/studio?open=<nó>,<nó>` | a leitura, com os itens inteiros dos bots pedidos; `ETag` e 304 |
| `POST /api/studio/preview` `{ operations }` | `{ mark, confirm, lines, gains, losses, hidden, undoable }`; não grava |
| `POST /api/studio/apply` `{ operations, mark? }` | aplica; `{ change, undoable }`; 409 com a prévia nova se falta o sim ou algo mudou |
| `POST /api/studio/changes/:id/undo` | desfaz; `{ notice? }`: o que não pôde ser reposto, em palavras, mostrado no lugar de um “desfeito” simples |

Todas na tabela central com regra `base` (ADR 0010): a rota aceita qualquer pessoa ativa, e cada operação confere a permissão dela. Só sessão de pessoa; token de script recebe 403. As recusas têm código e texto nos catálogos `en` e `pt-br`.

## Segurança e operação

- **Vazamento** é o risco principal. A leitura parte do recorte, não de uma lista completa filtrada no fim. O teste de paridade compara com as rotas atuais por perfil: dono, administrador, só `org.manage`, só `connectors.manage`, responsável, membro, pessoa sem grupo e dono de bot pessoal.
  - **Exceção aceita em 2026-12-31** (usuário: “Todas recomendações”): arquivar um setor que só tem bots que a pessoa não vê é recusado dizendo que ele não está vazio, sem nome nem número.
- **Auditoria:** a que cada escrita já faz, mais a linha de `org_changes`. O registro de uma mudança não leva conteúdo.
- **Limites:** os da ADR 0014 (5 níveis, 500 grupos, 2.000 pessoas) e 40 operações por chamada, como hoje.
- **Desempenho:** alvo de resposta em até 300 ms com 100 bots, o máximo que o produto aceita, e 1 MB com 300 bots e 20 itens cada (emenda de 2026-12-31, abaixo; antes os 300 ms eram também com 300 bots). É alvo, não medida; o plano mede com 30, 300 e 1.200 nós, os tamanhos do experimento do canvas. Se passar, os itens de ramos recolhidos passam a vir por ramo, no mesmo formato.
  - **Emenda de 2026-12-31** (usuário: “Todas recomendações”). O tempo se mede com 100 bots; com 302 é só informação. Quando o teto de 100 subir, mede-se de novo.
  - **Acionado em 2026-12-28.** Inteira, a leitura deu 1,76 MB com 300 bots (0,15 MB com 25; 1,59 MB com 270; 6,39 MB com 1.090). O alvo não mudou.
  - **Como ficou:** `GET /api/studio?open=<nó>,<nó>` traz inteiros só os itens dos bots pedidos. O bot não pedido leva `has`, os nomes do que tem por família, para a árvore, a busca e a contagem seguirem completas. Sem `open`, vem tudo. Um bot que a pessoa não vê e um que não existe dão a mesma resposta.
  - **Medida nova, com 20 bots abertos:** 0,12 MB com 25 bots; 0,36 MB com 270; 0,39 MB com 300; 1,17 MB com 1.090.
  - **O trabalho também é por ramo (2026-12-28).** Do bot fechado a leitura pega só os nomes: as skills pelo manifesto, sem abrir nem conferir nenhum `SKILL.md`, e a memória pela lista da pasta. As liberações são lidas uma vez por leitura, com a regra de `granted`. Por bot fechado, 5 chamadas de disco (11 com a biblioteca de skills ligada) e nenhuma consulta; eram 41 e 10. `server/studio/view.work.test.ts` guarda o teto. Fora da conta ficam as skills que vêm da pasta do projeto e do motor, em que o nome só vale depois de ler o arquivo.
  - **Skill alterada depois da revisão:** a conferência do hash impede que ela seja usada, e no mapa a deixa como desligada. Ela nunca tirou o nome da lista, nem quando o arquivo sumiu. O bot fechado diz o nome sem marca nenhuma; o estado aparece quando ele é aberto. O uso da skill num turno continua conferindo o hash.
- **Falha no meio:** mover um bot grava o grupo dele fora do `identity.db`, como hoje; se essa gravação falhar, a mudança não é registrada como feita e a resposta é erro.

## Verificação e mudança

- **Testes:** unidade nos leitores, na origem, no arranjo e no executor; servidor isolado com motor falso para paridade, ao vivo, tela frente a bot, e desfazer.
- **Migração:** a de P2. Sem dado antigo a converter: a posição guardada hoje no navegador é coordenada e não vira ordem.
- **Compatibilidade:** nenhuma rota sai. As de `/api/org` passam a usar o executor só quando a tela for trocada (86 a 88).
- **ADR:** nenhuma ADR aceita é contrariada. A leitura cumpre a 0011, a 0014 (6.2, 6.3), a 0023, a 0025 e a 0027; as operações, a 0010, a 0012 e a 0014 (item 4). A exceção dos canais (N3) ao item 4 da 0014 é da 84, e a ligação feita pelo administrador é da 88: as ADRs delas saem lá.
- **Charter:** na entrega, [Servidor e conversas](../context.md) ganha a leitura e o executor, e Identidade e acesso ganha as duas tabelas.

## Escolhas técnicas

Do agente, dentro do que foi decidido.

| Escolha | Motivo |
| --- | --- |
| Compor as funções das telas, sem regra nova | uma regra copiada diverge; a paridade fica provável por teste |
| Leitura inteira a cada mudança, com 304, em vez de enviar diferenças | um cálculo de diferença por pessoa teria de repetir a visibilidade; a releitura não perde nem vaza |
| Versão pela projeção de quem lê, não um contador global | um contador contaria a mudança que a pessoa não pode ver |
| Quadro `studio` novo, em vez de reusar `org` | `org` leva a versão da estrutura, que recursos e bots não mudam |
| Nós, lugares, itens e ligações em listas separadas | pessoa em dois grupos e canal em vários bots sem nó repetido |
| `kind` e `family` abertos | os canais entram sem versão nova do contrato |
| Extrair o executor do bot, em vez de escrever um para a tela | já ensaia, confirma e desfaz; dois executores divergiriam |
| Ordem calculada no servidor | dois administradores arrumando juntos não gravam posições conflitantes |
| Guardar o desfazer no servidor já aqui | sobrevive a recarregar a página, e a 88 parte da mesma tabela, sem outra migração |

## Riscos

| Risco | Resposta |
| --- | --- |
| A leitura mostrar mais que as telas | teste de paridade escrito antes da leitura, por perfil |
| Extrair o executor mudar o que o bot faz hoje | os testes atuais de `org-setup-requests` e os e2e de grupos passam sem alteração |
| A 82 também muda o esquema do `identity.db` | a 82 toma a próxima versão primeiro; as tabelas desta mudança vêm na seguinte |
| Rajada de releituras numa organização grande | quadros agrupados, 304 e medição antes de fechar |
| Uma escrita futura esquecer de emitir o quadro | os avisos saem das gravações, não das rotas, e um teste percorre as operações |
| O formato não servir aos canais | um teste monta canal, ligação com permissões e grupo pendente com o contrato, sem alterá-lo |
