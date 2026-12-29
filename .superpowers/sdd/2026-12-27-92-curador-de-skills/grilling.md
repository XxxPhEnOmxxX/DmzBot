# Grilling — curador de skills por uso (2026-12-29)

As duas rodadas foram respondidas pelo usuário em 2026-12-29. O código espera spec e plano aprovados.

Mudança: [2026-12-27-92](../../../docs/changes/registro/2026-12-27-92.md), parte 2 da [2026-12-27-80](../../../docs/changes/registro/2026-12-27-80.md).

**Citação:** “Todas reomcendações” (grafia do usuário; 2026-12-29, relatada pelo Chefe), a sete perguntas de três mudanças. As cinco primeiras são desta e foram aceitas como recomendadas. Rodada 2: “Todas recomendações” (2026-12-29, relatada pelo Chefe). A P6 e a P7 são de outras mudanças ([2026-12-29-10](../../../docs/changes/registro/2026-12-29-10.md) e [2026-12-27-65](../../../docs/changes/registro/2026-12-27-65.md)).

## Fatos levantados

Lidos na `main` em dba6c2e7b3, em 2026-12-29, sem execução. `<dados>` é a pasta de dados do servidor (`DMZ_DATA_DIR`).

### Onde ficam

| Skills | Arquivos | Estado |
| --- | --- | --- |
| Próprias de um bot | `<dados>/workspaces/<bot>/skills/<nome>/`; as aprendidas, por revisão, em `skills/.revisions/<hash>/` (`server/skills.ts:107`, `:147`, `server/workspace.ts:14`) | `<dados>/skill-state/<bot>/skills.json`, fora da pasta em que o bot trabalha (`server/skills.ts:182-189`) |
| Biblioteca compartilhada | `<dados>/skills-library/skills/<nome>/` (`server/skill-library.ts:289-302`) | `index.json` e `usage.json` na mesma pasta |
| Trazidas de outra ferramenta do computador | `<dados>/imported-skills/<nome>/` (`server/imported-skills.ts:28`) | `<dados>/skill-state/imported-skills.json` |
| “De todos os bots” de uma pessoa | original em `<dados>/skills-for-all-bots/<pessoa>/` e uma cópia entre as próprias de cada bot dela (`server/skills-for-all-bots.ts:1-8`, `:77`) | marca `allBots` na cópia |
| Do motor e do projeto | na pasta do motor ou do projeto; o DmzBot não as copia (`server/native-skills.ts`) | só a chave, por bot |

### Como se distinguem no disco

Nas próprias do bot, pelos campos de `skills.json` (`server/skills.ts:47-69`):

| Tipo | Marca |
| --- | --- |
| Aprendida | `source` começa com `learn:` **e** há `appliedStageId`; é o que a listagem chama `editable` (`:499`). `isLearnedSkill` pede também que não seja “de todos os bots” (`server/skills-index.ts:25`) |
| Aprendida pela revisão automática | como acima, com `source` igual a `learn:automatic review of this conversation` (`server/skill-review.ts:26`, `server/host/skill-review-host.ts:84`) |
| Importada por endereço | `source` é o endereço, sem `appliedStageId`; pode ter `github` (`server/skills.ts:556`) |
| De pacote da organização | `source` começa com `org:` e há `package` (`:565-576`) |
| “De todos os bots” | `allBots` (`:66`) |
| Do servidor MCP de uma pessoa | `owner`; só os turnos dela a recebem (`:68`) |
| Com regra da pessoa | não está em `skills.json`: é a linha `source: person-rule` no cabeçalho do `SKILL.md` (`server/skill-patch.ts:7-12`) |

**A marca de regra da pessoa é mais ampla do que o nome diz.** O servidor a põe em toda skill que o próprio bot corrige numa conversa com `action: "patch"`, mesmo sem `person_rules`, e ela não sai mais (`server/skill-patch.ts:45-49`, `:70-71`). A revisão automática não a põe.

`source` guarda só a última origem: uma atualização a substitui (`server/skills.ts:976`). Uma skill criada pela pessoa e depois reescrita pela revisão passa a parecer da revisão.

### O que `usage.json` conta

- Por nome de skill: `uses`, `lastUsedAt` e `lastBotId` (`server/skill-usage.ts:13-21`). Não há contagem por bot nem data de início.
- Só as da **biblioteca**: a lista de nomes conhecidos sai do índice dela (`server/host/skill-usage-host.ts:31`).
- Só com `features.skillsLibrary` ligada, que vem desligada (`server/skill-library.ts:24`, `server/config.ts:206`; `skill-usage-host.ts:21`, `:55`).
- Uma vez por bot e por turno, ao terminar o turno. Conta a chamada da ferramenta `Skill` do motor com o nome e a leitura de `skills-library/skills/<nome>/SKILL.md` (`server/skill-usage.ts:86-109`), além do fluxo salvo que rodou por `run_workflow` (`ran`).
- Quem lê o contador é só a listagem da biblioteca (`server/routes/bot-skills.ts:187`, `src/components/SkillUsageLine.tsx`).

**Para contar as aprendidas, o reconhecimento de hoje não basta.** O caminho delas é `.revisions/<hash>/SKILL.md`, que não traz o nome e muda a cada atualização; há também o atalho na pasta da tarefa (`server/skill-task-links.ts`), a ferramenta `skill_read` e o comando `/nome`.

### Como uma skill chega ao bot

- **Índice do prompt** (`server/skills-index.ts:32-76`): toda skill própria ligada e íntegra, as aprendidas primeiro, com nome, descrição e caminho; até 100 skills e 32.000 bytes (`server/skills.ts:43-44`). O que passa disso fica fora, com um aviso no prompt e no log.
- **Atalhos na pasta da tarefa**, para o motor que acha skills sozinho: só as ligadas (`server/skills.ts:383-397`).
- **`/nome`**: só skills ligadas (`server/host/skills-library.ts:426-431`).
- **`skill_read`**: para o bot que não abre arquivos. Skill desligada, de outro bot ou inexistente recebem a mesma resposta (`server/own-skill-read.ts:36-39`).
- **`skills_list`** mostra também as desligadas (`server/drivers/agents-skill-tools.ts:153`).

O bot que abre arquivos lê a skill pelo caminho, sem passar pelo servidor. O servidor só sabe o nome pedido em `/nome`, `skill_read`, `skills_list` com busca e `skill_manage`.

### “Desligada pela pessoa”

| Skill | Onde se grava |
| --- | --- |
| Própria | `enabled: false` em `skills.json` (`server/skills.ts:584-597`) |
| Da biblioteca | `<dados>/skill-state/<bot>/library-opt-out.json` (`server/skill-library.ts:387`, `:420`) |
| Trazida do computador | `off` em `<dados>/skill-state/<bot>/imported-skills.json`; retirada, em `imported-skills-removed.json` (`server/imported-skills.ts:31-33`) |
| Do motor | `<dados>/skill-state/<bot>/native-skills.json` (`server/native-skill-choices.ts:12`) |

**`enabled: false` não diz quem desligou nem quando.** O bot grava o mesmo valor por `skill_manage`, e skill importada já nasce assim (`server/skills.ts:561`). Arquivar pelo mesmo campo confundiria os casos.

### Telas

| Tela | O que lista |
| --- | --- |
| Nó Skills do Studio, `src/components/studio/nodes/SkillsNode.tsx` | as skills do bot |
| Configuração do bot, `src/components/bot-settings/SkillsSection.tsx`, e painel, `src/components/bot-panel/pages.tsx:192` | idem; saem com a [2026-12-27-87](../../../docs/changes/registro/2026-12-27-87.md) |
| Ajustes, Bots, `src/components/settings/pages/BotsPage.tsx:46` | a biblioteca, com uso, se ela está ligada |

Veem e mudam as skills de um bot o dono, quem o gerencia, o responsável pelo setor e o dono do bot pessoal (`server/identity/route-permissions.ts:36`, `:491-496`; `src/testing/bot-config-matrix.ts:49`, `:88-95`). **Quem é só editor não as vê**, embora edite instruções (`EDITS`, `:50`). A biblioteca pede `server.manage` (`route-permissions.ts:443`).

### Rotinas

- A rotina guarda um texto (`prompt`, `server/routines.ts:61`), sem lista de skills. Não achamos nenhum campo que ligue uma rotina a uma skill.
- Ela usa skill como qualquer turno: pelo índice ou por `/nome` no começo do texto, aceito em turno agendado, manual e de partida (`server/index.ts:6426`).
- Quem quiser saber de que skill uma rotina depende só acha, com certeza, o `/nome` escrito no texto dela.
- A revisão da conversa de uma rotina só propõe a mudança (`server/routine-review-gate.ts:24-30`).

### Backup, modelo e cópia

- **Backup do servidor** (`deploy/backup.sh:151`): a pasta de dados inteira; skills, estado e contador vão e voltam.
- **Backup de equipe:** não leva o texto nem a lista das skills próprias. Leva o que está desligado da biblioteca, do motor e das trazidas (`skillsOff`, `shared/team-backup.ts:193`; `server/team-backup-beside.ts:33-35`), e não o das próprias. `assignedSkills` fica de fora (`server/team-backup-fields.ts:43`).
- **Modelo de bot ou de equipe:** leva o texto das skills que quem exporta escolheu, até o limite do pacote; nunca as do motor, do projeto ou do servidor MCP de uma pessoa (`server/skill-export.ts:11-45`). Contagem de uso não vai.
- **Modelo importado:** a skill entra pela instalação comum, sem `appliedStageId` (`server/routes/bots-create.ts:286-293`): no destino, deixa de ser aprendida.

### Dias com turno, para o prazo

- `<dados>/usage/<AAAA-MM>.jsonl` tem uma linha por uso, com `at` em UTC e `botId` (`server/usage-ledger.ts:112-131`), e já se agrupa por dia UTC (`:399`). `server/usage-caps.ts:62` também conta o dia em UTC.
- O uso das capacidades tem contador diário à parte, em `capability-usage` (charter de Provedores e ferramentas).

### Atividade

- `GET /api/bots/:id/activity` lê ferramentas, decisões e eventos das conversas do bot (`server/routes/status.ts:210`, `server/activity.ts`).
- A atividade administrativa registra o que o bot muda em si mesmo, como `skill.update` (`server/host/bot-authored.ts:14-15`), mas **não o faz para o bot pessoal** (`:79`), e lê-la pede `audit.view` (`route-permissions.ts:144`).
- Nas duas, não achamos hoje entrada para algo que o servidor faz sozinho com uma skill.

### Não confirmado

- Se toda execução de todo motor deixa linha em `usage/`, inclusive turno que falha antes de gastar.
- Se, em cada motor, a leitura de um `SKILL.md` aparece na conversa com o caminho; só a leitura do código que conta foi feita, sem turno real.
- Quantas skills aprendidas existem no ambiente funcional e quantas têm a marca de regra da pessoa: não foi acessado.

## Decisões

### Rodada 1 (2026-12-29)

| Q | Decisão |
| --- | --- |
| P1 | O curador só age sobre as skills que o próprio bot aprendeu. Ficam fora as importadas, as de pacote, as “de todos os bots” e as com regra escrita pela pessoa. |
| P2 | Prazos fixos: parada com 14 dias sem uso, arquivada com 30. Iguais para todos, sem ajuste por bot nesta versão. |
| P3 | O prazo conta só os dias em que o bot teve algum turno, não dias corridos. |
| P4 | Quem pode editar o bot restaura pela tela. O próprio bot restaura sozinho, sem cartão, quando pede pelo nome uma skill arquivada. |
| P5 | Arquivar não manda mensagem a ninguém. Aparece na atividade do bot e na lista de skills, com data e motivo. |

### Rodada 2 (2026-12-29)

Nasceu do choque da rodada 1 com os fatos acima: a marca de regra da pessoa também cobre o `patch` do próprio bot; o editor não vê skills; o bot pessoal não entra na atividade administrativa; `enabled: false` não diz quem desligou.

| Q | Decisão |
| --- | --- |
| P8 | O curador distingue quem escreveu. Só fica fora a skill com regra escrita por uma **pessoa**; a que o próprio bot corrigiu por `patch` continua sob ele. Pede uma marca nova de autoria, porque a de hoje (`server/skill-patch.ts:70-71`) não distingue. |
| P9 | Conta como dia de uso do bot qualquer dia em que ele teve turno de qualquer origem (conversa, rotina, trabalho repassado), no dia UTC do livro de uso. **Condição:** provar, antes de qualquer arquivamento, que todo turno de todo motor deixa linha nesse livro; sem a prova, nada arquiva. |
| P10 | Skill citada por `/nome` no texto de uma rotina ativa nunca é arquivada. |
| P11 | Restaura pela tela quem hoje já vê as skills do bot: o dono, quem o gerencia e o responsável pelo setor. **Corrige a P4**, que dizia “quem pode editar o bot”. |
| P12 | A arquivada sai do índice. O bot recebe uma linha só: quantas estão arquivadas e como listá-las. Ler ou pedir uma delas conta como uso e a restaura. |
| P13 | No bot pessoal, a arquivada aparece só na lista de skills dele, para o dono, e em nenhuma atividade de administrador. |
| P14 | Arquivar usa marca própria e nunca mexe em “desligada”. Restaurar não religa o que uma pessoa desligou. |
| P15 | Nenhuma skill é parada ou arquivada por tempo anterior ao início da contagem: os 14 e 30 dias começam quando ela passa a ser contada. |

## Fora do escopo

- Ajuste de prazo por bot (P2).
- Apagar skills: arquivar nunca apaga (pedido da mudança).

## Confirmação

2026-12-29, pelas respostas às duas rodadas, citadas no topo. O que as respostas não cobrem vai como pergunta na spec, com padrão fechado.
