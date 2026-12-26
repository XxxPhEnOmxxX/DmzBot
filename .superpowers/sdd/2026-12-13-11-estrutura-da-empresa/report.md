# 2026-12-13-11 — report (26/12)

A retirada, a R8-J e o conserto do `section` salvo em disco (#727) entraram; a mudança está **entregue** (#729). O que só se prova com o usuário está no registro, em "Aguarda a prova do usuário".
"Entrou" quer dizer juntado na `main`; a prova de cada fatia é a que o PR dela declara. **Gate completo verde, 26/26 (run 51998581210), sobre a `main` do #728.** Antes houve gates intermediários no Actions; um deles, sobre a `main` do #681, teve 14 arquivos vermelhos, todos de teste atrasado, consertados depois. No ambiente funcional, a validação sobre a `main` do #722 (só por HTTP) passou o que consta em `funcional/resultado-validacao-25f8e53827.md`, fora do repositório, e achou o `section` salvo ainda no fio. Antes, a validação sobre a `main` do #702 (só por HTTP, sem navegador) passou a Q922 e a retirada das rotas de departamento; a Q920 não foi validada (criar token pede reautenticação). Das telas da retirada, só a barra e o mapa têm captura em navegador com motor falso (tiradas nas branches dos cortes, fora do repositório).

## Critério → teste (decisões D1–D9)

Testes existentes na `main`; não foram rodados de novo para este rascunho.

| Decisão | Teste |
| --- | --- |
| D1 pastas pessoais | `server/identity/sidebar-folders.e2e.test.ts`, `src/components/Sidebar.my-folders.dom.test.ts` |
| D2/D3 importar modelo | `server/identity/group-template.e2e.test.ts`, `src/components/ImportDialog.test.ts` |
| D4 coordenador herda o Chefe | `server/unit-chief.test.ts`, `server/identity/coordinator-tools.e2e.test.ts` (um caso de rota por poder), `server/coordinator-prompt.test.ts`, `server/chief-substitutes.test.ts` |
| D5 "também responsável por" | `server/chief-field-retired.test.ts`, `server/group-takes-over.test.ts` (itens do Chefe) |
| D6 `@Grupo` | `server/room-group-mention.test.ts`, `shared/department-mention.test.ts` |
| D7 grupo não copia conectores | `server/unit-defaults.test.ts`, `server/identity/org-defaults.e2e.test.ts` |
| D8 filtros e arquivos | `src/lib/group-filter.test.ts`, `src/components/automations/automations.test.ts` |
| D9 backup de time | `server/identity/org-backup.e2e.test.ts`, `server/team-backup-structure.test.ts` |

## Retirada, fatia a fatia

Testes citados por arquivo e linha na `main` com o #635 (as duas linhas do #639, com o #639); **não foram rodados de novo para este relatório**.

| Fatia | O que saiu | O que fica no lugar | Teste | Perda aceita |
| --- | --- | --- | --- | --- |
| R2 (#574) | pessoas e Lead do departamento | o prompt do bot em grupo diz quem é do grupo e quem responde pelos outros que alcança | `server/departments.test.ts:199,212,239` | cargo vira texto do contexto; `@Departamento` não avisa mais as pessoas |
| R3 e D8 (#600) | herança de padrões, habilidades, memória, computador, pausa e uso; seletor de departamento nos arquivos | a herança vem só do grupo; sem grupo, memória e computador General; `departments/<nome>` é pasta comum | `server/unit-defaults.test.ts:18`; `server/team-memory-scope.test.ts:14,25`; `server/group-skills.test.ts`; `server/identity/computer-mount.e2e.test.ts` | departamento sem grupo perde os seis; conectores por padrão não têm equivalente; bot que entra depois fica fora de uma pausa `--team` |
| R3g (#604) | instruções próprias do departamento | contexto do grupo; sem grupo, instruções General | `server/identity/org-context.e2e.test.ts:42`; `server/section-context.test.ts` | texto gravado num departamento deixa de ser lido; sem `org.manage`, `team apply` não grava brief |
| R4 (#595) | importação, biblioteca e canal criando ou citando departamento | grupo com confirmação; vaga de canal aceita bots ou grupo | `server/identity/group-template.e2e.test.ts:46,102` | restauração e exportação por departamento no backup continuam até a R8 |
| R5a (#603) | sala entre departamentos e sala de departamento | sala comum e sala do grupo; as antigas viram salas comuns | `server/store.test.ts:38` | o atalho de um clique e o acompanhamento de membros para departamento sem grupo |
| R5b (#635) | parede entre departamentos, ajuste de coordenação e a ponte entre públicos; regras mortas do Team Cloud; linhas fixas no mapa | regra entre grupos (`server/unit-wall.ts`); para cruzar públicos, ligação entre grupos (2026-12-13-14) | `server/group-takes-over.test.ts` (item coordenação); `server/unit-wall.test.ts` | bot sem grupo não tem restrição de alcance; grupo sem coordenador não alcança outro; a ligação pede convite, aceite e pessoa ou mandato, e o turno que atende é confinado |
| R6a (#601) | nada (só soma) | coordenador ou DmzBot onde não há Chefe | `server/chief-substitutes.test.ts:29,38,44,51` | — |
| R6b (#616) | item, cartão, coroa, rótulo e falas sobre Chefe nas telas | coordenador, escolhido em Grupos | `src/components/SidebarBotListItem.test.ts:282`; `server/chief-substitutes.test.ts` | o campo e a API seguem até a R6c |
| R6c, partes 1 e 2 (#639) | o Chefe no nascimento do primeiro bot e na adoção do DmzBot; Chefe e departamentos adicionais gravados pelo `team apply` | bot comum; o DmzBot ouve a falha sem dono; `chief: true` nomeia o coordenador | `server/host/chief-notices-dmzbot.test.ts`; `server/host/chief-notices-coordinator.test.ts`; `server/incidents.test.ts`; `server/headless/team-apply.test.ts:367` | `manages` de um arquivo deixa de ter efeito, com aviso |
| R4b (#639) | departamento criado ou gravado pelo `team apply` | cada time é um grupo; o export escreve sob o time a sala feita só de bots de um grupo | `server/headless/team-apply.test.ts:126,355,377,421`; `server/identity/team-apply-groups.e2e.test.ts` | sem `org.manage` os bots entram sem time, com aviso; `--prune` só apaga a sala feita só de bots do grupo |
| R7, parcial (#587, #605, #607, #609, #619) | filtros por departamento; chip de departamento em Automações | filtro e chip por grupo; "Marcar tudo como lido" na pasta; instruções e memória General em Ajustes › Grupos; ajustes dos bots na página do grupo | `src/lib/group-filter.test.ts:11`; `src/components/automations/automations.test.ts:539`; `src/components/SidebarTeamMenu.test.ts`; `src/identity/GroupBotSettings.dom.test.ts` | barra e mapa saíram depois (linhas abaixo) |
| R6c, bloco C (#649) | plano que nomeava Chefe, concessão automática de departamento novo, Chefe no diretório do prompt e no resumo do bot; backup não aplica Chefe | coordenador do grupo; "Coordena o grupo dele" no resumo | `server/chief-substitutes.test.ts`; `server/team-backup.test.ts`; `server/package-export.test.ts`; `server/peer-roster.test.ts` | até o bloco A, departamento criado por `newTeams` fica fora do alcance do Chefe |
| R6c, bloco B parcial (#654) | o Chefe como representante da pessoa na caixa e no compositor | o DmzBot da pessoa; a meta de sala sem responsável vai ao coordenador comum, senão ao primeiro | `server/host/person-inbox.test.ts`; `src/lib/group-routing.test.ts` | — |
| R7, barra (#656, #657) | seções e menu de departamento, "mover para departamento", ordem de departamentos, "Criar departamento" no "+"; destaque do Chefe | listas gerais e pastas pessoais; membros, ajustes, modelo e nome em Ajustes › Grupos; o destaque é o DmzBot da pessoa | `src/components/Sidebar.plus-menu.test.ts`; `src/components/Sidebar.my-folders.dom.test.ts`; `src/components/SidebarPeople.test.ts` | quem tem `bots.manage` sem `org.manage` deixa de criar agrupamento compartilhado (Q915) |
| R7, mapa (#660) | cartões de departamento; criar, renomear e excluir departamento no mapa | cartões por grupo, coordenador à parte e "Sem grupo"; soltar em outro cartão troca o grupo com confirmação | `src/components/TeamMapPage.groups.dom.test.ts`; `src/lib/group-map.test.ts` | — |
| R8-textos (#599, #613, #614) | "Chief of Staff" e "section" em descrições e textos | "um bot que você cuida"; "bots sem grupo" | `server/drivers/agents-catalog-wire.test.ts` | — |
| R8-A (#620) | `/api/section-context?section=` | `/api/general-context` | `src/identity/groups.dom.test.ts`; `server/team-lifecycle.e2e.test.ts` | — |
| R8-B (#618, #625) | `section` do computador do time | `general` (bots sem grupo) | `server/team-computers.test.ts:39,125,139` | registro antigo do computador não é migrado |
| R8-C (#626) | — (soma) | `--team` aceita grupo, que ganha de departamento de mesmo nome | `server/headless/fleet-team.test.ts:21,27,31` | o nome por departamento vale até a R8 |
| R8-D (#612) | textos de guia sobre Chefe onde já há coordenador | coordenador e modelo de grupo | (documentos) | — |
| R6c, blocos A e B (#680, #683) | os campos de Chefe do bot, o "também responsável por" e o que os lia | coordenador do grupo e DmzBot | `server/chief-field-retired.test.ts`; `server/group-takes-over.test.ts` | quem só respondia por outro departamento deixa de alcançá-lo |
| R8-E (#662) | criação e gravação de departamento pelo DmzBot e pelo MCP externo | grupos | `server/mcp-server.test.ts`; `server/headless/commands.test.ts` | — |
| R8-F (#679) | departamento no contrato do agente e no diretório do prompt | só grupos | `server/drivers/agents-catalog-wire.test.ts` | parâmetro `section` e `--team` do token de script deixam de aceitar departamento |
| R8-G (#692) | regras entre bots por departamento (autoridade, nome repetido, `@`) | o grupo; o DmzBot segue com a trava por departamento (até o #701) | `server/peer-roster.test.ts`; `server/team-setup-requests.test.ts` | menção de departamento deixa de marcar |
| R8-H, pacotes (#689) e R8-I (#684, #687) | leitura de departamento em pacote e backup; textos e documentos | grupos | `server/team-backup.test.ts`; `server/package-export.test.ts`; `server/share.test.ts` | restaurar backup antigo não refaz departamento |
| R8-H, rotas e lista (#693, #696) | rotas e store de departamento, ajuste `bots.groups`, "meu departamento" no bot novo, `sections` em `/api/bots` | grupos e pastas pessoais | `server/group-authority.test.ts`; `server/identity/lists-parity.e2e.test.ts` | arquivo ilegível de departamentos não impede mais criar bot |
| Q920 (#697) | — (soma) | token de script lê nome e grupo-pai dos grupos | `server/routes/org.test.ts`; `server/identity/headless-cli-commands.e2e.test.ts` | `new-bot --team` com token segue recusado |
| Q922 (#701) | a trava do DmzBot por departamento (`dmzBotFence`) | o DmzBot gere todo bot que alcança, limitado à pessoa do turno | `server/peer-roster.test.ts`; `server/identity/trigger-target-permission.e2e.test.ts` | onde um registro antigo traz departamentos, o DmzBot passa a configurar bots que ficavam de fora |
| R8-J, web, primeira parte (#705) | nomes internos e comentários de departamento e de Chefe em `src/` | nomes de pasta, grupo e quem lidera | `src/components/SidebarSectionHeader.test.ts`; catraca | — |
| R8, textos e roteiros (#699, #703, #704) | departamento e Chefe nos roteiros; textos de cartão que não batiam | roteiros e cartões em dia | `server/model-requests.test.ts`; `server/team-setup-requests.test.ts` | — |
| R8-H, campo `section` (#714) | o campo de departamento de bot e sala no servidor, no store e no fio | na web, `section` é só a pasta pessoal e o nome do cartão do mapa (conferido: nenhum outro leitor) | `server/store.test.ts`; `server/registry-shape.test.ts` | DmzBot oculto volta à barra só ao ser renomeado |
| R8-J (#705, #716 a #721 e lote 3) | nomes internos, comentários e contratos que diziam departamento ou Chefe | `unit`, `lead`, `coordinator`, "group"/"grupo" na tela | `scripts/testing/department-removal-ratchet.test.ts`; goldens do catálogo | modelo salvo com escopo `department` deixa de ser lido |

## O que muda para quem usa

**Pessoas e contexto**
- Sai "Manage people" do departamento. O bot em grupo diz quem é do grupo (responsável marcado) e quem responde pelos outros que alcança. O cargo vai para o texto do contexto; quem nunca escolheu um nome fica fora; só entra quem tem conta.
- Departamento não tem mais instruções próprias: bot em grupo lê o contexto dos grupos, bot sem grupo lê as instruções General (Ajustes › Grupos › "Sem grupo", só `bots.manage`). Texto já gravado num departamento deixa de ser lido e não tem tela. Um Lead não escreve mais instruções de departamento.
- `@Departamento` não avisa mais as pessoas da lista; `@Grupo` avisa as do grupo.

**Herança (departamento sem grupo perde)**
- Padrões de bot novo, habilidades, memória, computador e pausa de departamento; o substituto é o grupo. Conectores como padrão não têm equivalente. Bot acrescentado depois a uma equipe não entra numa pausa `--team`. Uso já gravado com departamento aparece como "Sem grupo".

**Salas e telas**
- Sai o criador de sala entre departamentos e a sala de departamento (as que existem viram salas comuns, com histórico e membros). A sala do grupo e "Everyone" ficam.
- Automações e "Meu trabalho" filtram só por grupo, com "Sem grupo". Sem nenhum grupo não há filtro. 
- Arquivos da equipe: sai o seletor de departamento; `departments/<nome>` é pasta comum, sem mudar arquivo nem acesso.
- As telas não falam mais de Chefe de departamento (menu, cartão de Permissões, coroa, rótulo, primeiro contato); o Chefe que existe pode ser arquivado. Quem lidera se escolhe em Grupos.
- Sai a parede entre departamentos e o diálogo de coordenação: bot sem grupo fala com quem lê os mesmos; entre grupos vale o alcance do grupo.
- No mapa, só o cartão General recebe computador; o computador de um grupo se escolhe em Grupos. Automações mostra o grupo do bot.
- A pasta pessoal ganha "Marcar tudo como lido"; a página do grupo ganha "Ajustes para todos os bots" (aprovação e modelo).

**Barra e mapa**
- A barra não desenha mais departamentos: bots e salas vão para as listas gerais, e as seções são só as pastas pessoais. Saem o menu do departamento, "mover para departamento" e "Criar departamento" (quem tem `bots.manage` sem `org.manage` deixa de criar agrupamento compartilhado).
- O destaque da barra é o DmzBot da pessoa; bot que ainda traga o campo de Chefe é linha comum e pode ser arquivado.
- O mapa mostra grupos, com o coordenador à parte, e "Sem grupo". Arrastar um bot para outro cartão troca o grupo dele, com confirmação; criar, renomear e excluir grupo ficam em Ajustes › Grupos.

**Chefe**
- Onde os bots têm donos, a pessoa é representada na caixa pelo DmzBot dela, que recebe a cópia do cartão de um trabalho delegado.
- Não há mais plano que nomeie Chefe, nem Chefe no diretório do prompt ou no resumo do bot; um backup antigo com Chefe é aceito e não o aplica. O coordenador configura o bot do próprio ramo mostrado a outras pessoas, sempre com cartão, nunca o DmzBot nem bot arquivado, e sem apagar.
- O primeiro bot de um lugar novo nasce como bot comum; adotar ou criar um DmzBot não nomeia ninguém.
- A falha de um bot sem grupo, sem dono e sem pedido de ninguém vai ao DmzBot do lugar ou, em servidor, ao do dono do servidor; o coordenador do grupo continua na frente.

**Atividade**
- A troca de grupo feita pelo agente passa a aparecer na Atividade (#640).

**Coordenador**
- Herda no próprio grupo e nos de baixo: ferramentas de gestão, incidentes, nível delegado, automações. Cria bot só no próprio grupo. Onde o motor não adia ferramentas, fica sem `create_bot`, `manage_room` e `list_team_library` (Q909 = C).
- Onde não há Chefe: fecha conversas abertas entre colegas do ramo, lidera a meta da sala sem responsável, entra em "Todos" com mais de 8 bots, recebe o `@everyone` do mapa (senão o DmzBot de quem escreveu); a rotina do dia passa ao DmzBot do dono do servidor.
- Conduz a sala do grupo e herda as do anterior, só onde ninguém escolheu quem responde. Compartilha como modelo os bots do próprio grupo.
- Entre dois bots comuns, a autoridade pede o mesmo grupo (ou os dois sem grupo).

**Departamentos e DmzBot**
- A lista de departamentos deixa de existir no servidor e na web; o diálogo de bot novo perde "meu departamento"; a linha "Everyone" antes de aberta aparece a partir de dois bots da equipe.
- O DmzBot pessoal gere todo bot que alcança (Q922), não só os do departamento dele.

**Importar, exportar, backup e linha de comando**
- Modelo importado vira grupo para quem tem `org.manage`, com o brief e o coordenador confirmados; sem isso, bots soltos. Atualização de modelo instalado não grava contexto.
- A vaga de um canal aceita bots ou um grupo (`{team}` saiu). O modelo de um grupo leva coordenador e contexto, mostrado antes de publicar, nunca pessoas.
- `team apply` e `team export` usam grupos; o formato não tem hierarquia. `team apply` não cria nem grava departamento, Chefe nem departamentos adicionais; sem `org.manage` os bots entram sem time, com aviso. Com `--prune`, sala do time é a que só tem bots do grupo (a sala do próprio grupo fica).
- `dmzbot --team NOME` aceita o nome de um grupo, com os bots dos grupos abaixo, também com token de script, que lê id, nome e grupo-pai dos grupos não arquivados e o grupo de cada bot que lista (Q920). `new-bot --team` com token segue recusado.
- O backup de time leva grupos para quem tem `org.manage`, sem pessoas; quem restaura vira responsável.

**Textos das ferramentas**
- Falam de quem você cuida, não de Chefe nem de departamento (−35 bytes no bot comum, −271 no Chefe).

## O que a catraca ainda conta, e por quê

Formato em disco ou nome externo: `chiefOfStaff` e `managedSections` (pacote e descarte na leitura), `chief` do arquivo de equipe e das execuções, `capabilityProfile: "chief"`, o perfil `chief` do catálogo de ferramentas, `met-chief-v1`, sinônimos de busca. Outro sentido da palavra: `section` das telas de Ajustes, Chaves, Plugins e mapa, e das seções de prompt. O número final é o que a catraca tiver depois do lote 3.

## Limites e não conferidos

- A validação final no funcional (só por API: 12 verificações passaram, 1 falhou, o `section`, e 1 não foi validada) é anterior ao conserto (#727). O conserto foi conferido depois: conferido pela sessão Chefe em 2026-12-26, com o funcional na `main` `6580403499` (#728): `GET /api/bots` (10 bots) não traz `section`, `chiefOfStaff`, `managedSections` nem `department`. As capturas das telas de grupos foram refeitas sobre a `main` do #723, com motor falso; não há captura do ambiente funcional.
- O DmzBot de uma pessoa gere todo bot que alcança, do mesmo público, sempre limitado ao que a pessoa do turno pode no alvo (Q922 = A).
- Depois disso, em 2026-12-26, um agente conferiu as telas no funcional (versão `229d5dc75d`, navegador real; não é teste do usuário). O que passou, o que não foi conferido e as observações estão no [registro](../../../docs/changes/registro/2026-12-13-11.md), em "Aguarda a prova do usuário".
- O rótulo do compartilhamento com o nome do grupo não existe no modo servidor, onde o compartilhamento é pelo painel do bot > Acesso, sem o nome do grupo na frase sobre quem o usa. Decisão do usuário em 2026-12-26: "Corrigir o registro (Recomendado)"; o fato está no mesmo registro e não há o que conferir no funcional.
