# Spec — Estrutura da empresa no modo servidor (2026-12-13-11)

Fonte das decisões: o [grilling](../../../../.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/grilling.md) (Q140 a Q179) e a [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md), que emenda a [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md). Base: o código da 2026-12-13-04, da 2026-12-13-05, da 2026-12-14-02 e da 2026-12-13-06, que vêm antes na [ordem](../../../changes/decisions.md#ordem-depois-da-04). O levantamento do código está no inventário (`.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/inventario.md`, scratch).

## Objetivo e experiência

**Problema.** No modo servidor não há como dizer que um bot é do setor Financeiro da filial Sul, quem lidera o setor e quem o usa. Os departamentos herdados são nomes soltos e listas por e-mail, e no modo servidor não dão acesso a ninguém: só `bots.manage` gerencia. Um coordenador de setor precisa receber `bots.manage` global, e com ele passa a gerenciar todos os bots da empresa.

**Usuários:**
- quem desenha a empresa (`org.manage`);
- o Lead de uma unidade;
- os membros;
- quem não pertence à unidade.

**Jornadas e resultado observável.**
- Olívia, com `org.manage`, cria em “Estrutura da empresa” a filial Sul e, dentro dela, o setor Financeiro. Define Gina como Lead da filial Sul e Ana e Beto como membros do Financeiro.
- Gina move o bot “Contas” para o Financeiro. Ana e Beto passam a conversar com ele na hora. Caio, de fora, não o vê.
- Gina, sem `bots.manage`, edita o “Contas”, libera acesso individual a Caio e põe Diego no Financeiro. Ela não vê a conversa privada de Ana com o bot e não consegue editar um bot da filial Norte.
- O “Contas”, Chief do Financeiro, e o Chief do Comercial se falam pela ponte que Olívia criou, numa sala de coordenação que só os Leads das duas unidades leem.
- Beto sai do Financeiro. Na hora, perde a sala da unidade e o acesso que tinha pela unidade, e mantém o acesso individual, se tiver.
- O mapa mostra a todos a árvore, os Leads, os Chiefs e as pontes. Cada pessoa vê só os bots que pode ver.

**Critério de sucesso:**
- o e2e de privacidade e de poder passa;
- nenhuma rota de bot decide gestão sem a função “gerencia este bot?”;
- o modo local passa na bateria de departamentos sem mudar nenhuma expectativa.

## Escopo

**Incluído:**
- Unidades em árvore no `identity.db`, com membros, Leads, pontes, Chief por unidade e versão da estrutura (Q140, Q142, Q144, Q150, Q152, Q175, Q177).
- `org.manage` (Q143, Q176).
- A unidade de cada bot no registro do bot (Q145, Q164) e a troca de unidade (Q157).
- O acesso pelo pertencimento (Q146) e a função única “gerencia este bot?” com o poder do Lead (Q147, Q156, Q167 a Q169).
- A sala da unidade e a sala da ponte (Q148, Q152, Q172).
- O alcance entre bots (Q151, Q171).
- O Chief da unidade (Q150, Q170).
- O contexto e os padrões herdados (Q149, Q173, Q179).
- Arquivar (Q154) e mover com limites (Q158).
- Auditoria, Atividade e o evento com versão (Q159, Q163, Q175).
- Invalidação na hora (Q178).
- Telas: “Estrutura da empresa”, mapa e painel da unidade (Q153, Q160, Q162).
- O que dependia do departamento passa a seguir a unidade (Q165), e as salas antigas viram salas comuns (Q166).
- A ADR 0014, a emenda da ADR 0011 e os charters.

**Fora:**
- credenciais e recursos por unidade (2026-12-13-12);
- conexão entre bots de pessoas diferentes (2026-12-13-14);
- rotinas da equipe (2026-12-13-10);
- excluir dados de unidades arquivadas;
- importar organograma;
- menção a uma unidade (Q174);
- comportamento novo para memória de equipe, habilidades, pausa, computador, uso e modelos além da troca de chave (Q165);
- ponte entre todos os bots;
- o modo local.

**Dependências:**
- 2026-12-13-04, com merge: chave da pessoa, audiência, acesso individual e dono;
- 2026-12-13-05: interseção de autoridade do turno, que passa a usar a função única;
- 2026-12-13-06: retirada do código do Cloud que encosta nos departamentos (`department-access` pelo Cloud, `ruleFloor`, `cloud-team-policy`, `team-mentions`); esta spec parte do que a 06 deixar.

## Design

### Dados

**`identity.db` v3**, migração só com tabelas novas, no padrão de `server/identity/db.ts` (`BEGIN IMMEDIATE`, versão relida sob o lock):
- `org_units`: `id`, `parent_id` (nulo só na raiz), `name`, `kind` (`company`, `branch`, `sector`, `other`), `default_level` (`view` ou `chat`, padrão `chat`), `archived_at`, `created_at`. A raiz é criada na migração, com o nome da empresa das configurações ou “Empresa”.
- `org_members`: `unit_id`, `person_id`, `role` (`member` ou `lead`), `added_at`; chave (`unit_id`, `person_id`).
- `org_bridges`: `id`, `unit_a`, `unit_b`, `created_at`; par sem ordem, único, entre unidades distintas.
- `org_chiefs`: `unit_id`, `bot_id`, único por unidade.
- `org_meta`: `version`, inteiro crescente, gravado na mesma transação de cada mudança.
- A migração acrescenta `org.manage` a `profile_permissions` do perfil admin semeado e de todo perfil que tenha todas as permissões administrativas (Q176).

Nenhum módulo fora de `server/identity/` abre o `identity.db`. Um módulo `server/identity/org.ts` expõe a leitura e a escrita, e a leitura usa um retrato em memória invalidado a cada escrita, para não reler a cada checagem (risco de custo do inventário, seção 3).

**Registro do bot:** campo `unitId` no modo servidor. `section` deixa de ser lido ali. No modo local nada muda.

**Contexto e padrões:** o arquivo de contexto do servidor (`section-contexts.json`) guarda, no modo servidor, as entradas pelo id da unidade. Cada unidade tem até 24 KB.

**Emenda (Q276 da 2026-12-13-12, 2026-12-14):** no modo servidor, os padrões de bot novo da unidade não copiam `mcpServers` nem `toolScope`; o acesso a recursos externos vem da concessão à unidade, pelo catálogo da 2026-12-13-12.

### Regras

**Função única** `managesBot(person, bot)`, em Identidade e acesso:
- é verdadeira se a pessoa tem `bots.manage` efetiva, ou se é Lead ativo da unidade do bot ou de uma unidade acima dela, não arquivada;
- o DmzBot próprio de uma pessoa nunca é gerido por Lead, só por `bots.manage`, como hoje;
- `managesUnit(person, unit)` aplica a mesma regra a uma unidade e às de baixo.

**Onde a função entra:** os pontos do inventário, seção 2.1:
- visibilidade (`viewerFor`, `VisibleSet.level` e `bot`), acesso individual, edição do bot e troca de dono;
- exclusão, revisão de memória comum, parar turno, perguntas de bot sem dono e frame de bot inteiro no stream;
- API do bot, pedido de setup, modelo padrão, skill-burger por bot e mover de unidade.

As rotas de bot que o portão manda a `bots.manage` (`/api/bots/*`, `DELETE /api/bots/:id`, `PUT /api/bots/:id/access` e `PUT /api/team/reports-to`) passam a `base`, e o tratamento chama a função antes de qualquer efeito (Q167). Com isso o `viewer` deixa de ter um `manages` global: o nível `edit` passa a ser decidido por bot.

**Acesso de membro.** Na visibilidade, o nível da pessoa num bot com unidade é o maior entre:
- o acesso individual;
- o `default_level` da unidade, se a pessoa é membro ou Lead dela;
- `edit`, se `managesBot`.

**Sala da unidade:**
- é uma sala com `defaultKind: "unit"` e o `unitId`;
- é criada quando a unidade nasce e tem como membros os bots da unidade, como a sala de departamento de hoje;
- é lida por quem é membro ou Lead da unidade no momento da checagem;
- não existe sala “Everyone” no modo servidor (Q148, Q166).

**Alcance entre bots:** `canReach` passa a exigir duas coisas:
- os dois bots estão na mesma unidade, ou há ponte ativa entre as unidades e os dois são os Chiefs delas;
- quem lê a conversa vê os dois bots (Q151, Q171).

O muro de departamento e o `ruleFloor` não são lidos no modo servidor.

**Ponte:**
- fica ativa quando as duas unidades têm Chief;
- a sala de coordenação, `defaultKind: "bridge"`, tem os dois Chiefs e é lida só pelos Leads das duas unidades (Q152, Q172);
- arquivar uma unidade exige que ela esteja vazia, e a ponte de uma unidade arquivada fica inativa.

**Chief:**
- o Lead da unidade ou `org.manage` escolhe o Chief entre os bots da unidade;
- `chiefScope` passa a ser `unit:<id>` quando o bot é Chief de uma unidade, e `hasAuthority` vale para os bots da unidade e das de baixo;
- o Chief sem unidade mantém o escopo do dono (Q170);
- o DmzBot de um Lead tem os poderes de Chief só sobre os bots que o Lead gerencia, dentro da interseção da 05 (Q169).

**Contexto herdado:**
- o turno lê o contexto da unidade do bot e o das unidades acima, nessa ordem de prioridade, até 24 KB somados;
- o excesso sai das unidades mais altas (Q173);
- só `PUT` pela rota da unidade, por quem gerencia a unidade, grava o contexto. Modelos, presets e pacotes não gravam (Q179).

**Padrões de bot novo:** são os da unidade escolhida, completados campo a campo pelos da unidade acima mais próxima e, por fim, pelos do servidor (Q149).

**O que seguia o departamento** passa a usar o `unitId` como chave no modo servidor, com o mesmo comportamento (Q165): memória de equipe, habilidades, pausa, computador de equipe, atribuição de uso e modelos de equipe.

**Bot novo e troca de unidade:**
- quem cria o bot só pode pôr uma unidade que gerencie (Q157);
- mover um bot exige gerenciar a origem e o destino;
- o acesso de membro da origem cai na hora, e o acesso individual fica.

**Árvore:**
- só `org.manage` move uma unidade;
- o servidor recusa ciclo, profundidade acima de 5, mais de 500 unidades e mais de 2.000 membros, com motivo;
- arquivar exige unidade vazia (Q154, Q158).

### Eventos e invalidação

- Cada escrita da estrutura incrementa `org_meta.version` na mesma transação e publica um evento `org` com a versão e o retrato da estrutura (unidades, Leads, Chiefs, pontes). Ele vai a todas as sessões ativas (Q153, Q159, Q175).
- O cliente aplica só versão maior que a sua e relê `GET /api/org` quando vê um salto. Repetição e fora de ordem são inofensivos.
- Uma mudança de pertencimento, Lead, árvore, unidade de bot ou perfil:
  - invalida os `VisibleSet` em cache;
  - reavalia os streams abertos das pessoas afetadas, fechando-os com um código de “permissões mudaram” para o cliente reconectar com o novo `viewer` e o novo `may` (Q178).

  A mudança de perfil, que hoje não chega a um stream aberto, usa o mesmo caminho.
- No modo servidor, o `departmentMeta` não é enviado. O modo local continua com ele.

### Erros

| Situação | Resposta |
| --- | --- |
| Gestão negada | `403` com o motivo de catálogo |
| Unidade arquivada ou inexistente | `404` |
| Ciclo, profundidade, limite, unidade não vazia ao arquivar ou Chief fora da unidade | `409`, com o motivo |

Toda escrita é uma transação. Duas escritas concorrentes não perdem versão.

## Interfaces e UX

### Rotas novas

Todas com portão `base` e checagem no tratamento, salvo onde está indicado:

| Rota | Quem pode |
| --- | --- |
| `GET /api/org` | Toda pessoa ativa. Devolve a estrutura e a versão, e os bots só como contagem por unidade. |
| `POST /api/org/units`, `PATCH /api/org/units/:id` (nome, tipo, pai, nível padrão, arquivar) | `org.manage` no portão |
| `PUT /api/org/units/:id/leads` | `org.manage` no portão |
| `PUT /api/org/units/:id/members` | `managesUnit`. Só pessoas ativas que já existem. |
| `PUT /api/org/units/:id/chief` | `managesUnit`. O bot precisa ser da unidade. |
| `POST /api/org/bridges`, `DELETE /api/org/bridges/:id` | `org.manage` no portão |
| `GET/PUT /api/org/units/:id/context` e `/defaults` | `GET`: quem vê a unidade. `PUT`: `managesUnit`. |
| `PUT /api/bots/:id/unit` | `managesBot` do bot e `managesUnit` da origem e do destino |

### Contrato

O contrato fica em `shared/` e `packages/phone-protocol`:
- `OrgSnapshot` e `OrgUnit`;
- o frame `org` do stream;
- `unitId` em `WireBot` e `WireGroup`;
- `defaultKind` `unit` e `bridge`.

Os campos de departamento continuam no fio para o modo local.

### Telas

Seguem o `DESIGN.md`:
- **“Estrutura da empresa”:** página nova nas Configurações do modo servidor, na web e no desktop, só para `org.manage` (Q162). Tem a árvore com criar, renomear, mover, arquivar, nível padrão, Leads e pontes, e o aviso de ponte inativa.
- **Painel da unidade:** abre pelo mapa e pela árvore, e quem gerencia a unidade o usa para editar membros, Chief, contexto (com o medidor do contexto herdado) e padrões.
- **Mapa** (`TeamMapPage`): no modo servidor desenha a árvore de unidades, os Leads, os Chiefs e as pontes, e os bots visíveis. Quem tem `org.manage` edita por ele.
- **Fora do modo servidor:** `DepartmentPeopleDialog`, `DepartmentDefaultsDialog`, `InterDepartmentDialog` e a escolha de departamento no bot novo saem da tela no modo servidor. No bot novo entra a escolha de unidade entre as que a pessoa gerencia.
- **Estados:** vazio (só a raiz), carregando, erro com “Tentar de novo”, limite atingido e unidade não vazia ao arquivar.
- **Acesso:** teclado completo na árvore, com setas, Enter e Esc. Foco visível que volta ao item depois de cada diálogo, e anúncio da mudança.
- **Tamanhos:** 1440 e 390 px sem rolagem lateral. Textos em catálogo (en e pt-br), com `pnpm i18n:check`.

## Segurança e operação

- **Invariantes, cada um com teste:**
  - nenhum caminho de unidade, Lead ou `org.manage` lê conversa privada ou memória pessoal de outra pessoa;
  - a sala da ponte é a única exceção à mesma audiência, e é lida só por Leads;
  - nenhum agente grava contexto de unidade;
  - nenhuma rota de bot checa `bots.manage` sem passar pela função única.
- **Catracas:**
  - toda rota `/api/org/*` tem linha no portão;
  - os pontos da seção 2.1 do inventário chamam `managesBot`, e um grep proibido acusa `may("bots.manage")` sobre um bot fora de `server/identity/`;
  - o escopo `admin` continua com quem o tinha.
- **Auditoria:**
  - eventos novos na lista fechada de `audit-events.ts`, com quem pediu: `org.unit.create`, `org.unit.update`, `org.unit.archive`, `org.unit.move`, `org.lead.update`, `org.member.update`, `org.bridge.create`, `org.bridge.delete`, `org.chief.update` e `org.context.update`;
  - a troca de unidade de um bot vai à Atividade (`bot.update` com `unitId`).
- **Logs:** sem nomes nem e-mails além do que o `identity.db` já registra.
- **Limites:** 500 unidades, profundidade 5, 2.000 membros por unidade e 24 KB de contexto por unidade e somados. O retrato em memória evita ler o banco a cada checagem.
- **Recuperação:** a migração v3 impede voltar o servidor sem o backup da pasta de dados, e a nota da release diz isso (Q177).

## Verificação e mudança

**Testes:**
- **Migração:** v2 para v3 com dados existentes. O admin mantém o escopo. A raiz é criada. O `db.test.ts` deixa de usar 3 como “mais nova”.
- **Unidade:** `managesBot` e `managesUnit` na árvore (Lead acima, Lead de irmã, arquivada, DmzBot), limites, ciclo, profundidade e versão.
- **e2e de privacidade e poder** (`server/identity/org.e2e.test.ts`), com Olívia (`org.manage`), Gina (Lead da filial), Ana e Beto (membros do setor), Caio (de fora) e duas unidades ligadas por ponte. Prova:
  - acesso de membro e saída na hora, inclusive com stream aberto;
  - o poder do Lead só no seu ramo;
  - a conversa privada invisível ao Lead;
  - a sala da unidade;
  - o alcance só pela ponte entre Chiefs;
  - a sala da ponte lida só pelos Leads;
  - o contexto herdado e cortado;
  - nenhum agente gravando contexto;
  - Auditoria e Atividade;
  - o evento com versão.
- **Catracas:** portão de rotas, função única e escopo `admin`.
- **Modo local:** a bateria de departamentos passa sem mudar nenhuma expectativa.
- **Interface:** testes DOM da árvore, do painel, do mapa e do bot novo; a galeria e o app real em Marinho e Marfim, a 1440 e 390 px, com teclado; a fixture isolada (`verify-dmz`) em modo servidor.

**Mudança:**
- é feature, com `full-ci`;
- a ADR 0014 passa a `accepted`;
- a emenda dos itens 2.5 e 3.2 da ADR 0011;
- charters de Identidade e acesso (unidades, `org.manage`, v3, eventos de auditoria), de Servidor e conversas (unidade do bot, alcance, salas, contexto) e de Interface e desktop (telas);
- `DESIGN.md` para a árvore e o painel;
- a release que levar a v3 avisa da volta sem backup.

**Critérios de aceite:**
1. As jornadas da primeira seção, todas no e2e.
2. Nenhuma rota de bot sem a função única, na catraca.
3. Os admins existentes mantêm o escopo depois da migração.
4. O modo local passa sem alteração.
5. As telas conferidas nos dois temas e nas duas larguras.
