# Grilling — Estrutura da empresa no modo servidor (2026-12-14)

Pedido do usuário: “Sim, todas as recomendações”, à proposta do orquestrador de abrir o grilling da 2026-12-13-11 em paralelo com o fechamento da 2026-12-13-04 ([decisão](../../../docs/changes/decisions.md#plano-da-14-10)). Escopo registrado: unidades em árvore (empresa, filiais e setores), acesso e Lead por unidade pela pessoa do `identity.db`, pontes entre unidades (inclusive salas de coordenação entre bots chefes) e o mapa da equipe, no lugar dos departamentos e do piso vindo do Admin do Cloud, com uma ADR do modelo da organização ([ampliação](../../../docs/changes/decisions.md#grilling-da-04)).

> **Revisão de 2026-12-24 no fim do arquivo.** Várias decisões abaixo foram substituídas; a revisão diz quais.

Mudanças relacionadas:
- 2026-12-13-04 (dados por pessoa), base desta: chave da pessoa, audiência, acesso por pessoa e dono do bot (ADR 0011);
- 2026-12-13-05 (autoridade e rede dos agentes): a interseção de autoridade do turno;
- 2026-12-13-06 (retirar o Cloud): leva o código do Cloud que sobrar;
- 2026-12-13-12 (catálogo de recursos) e 2026-12-13-14 (conexão entre bots), que dependem desta.

A numeração continua a do grilling da 2026-12-14-13 (a última usada foi Q139). O usuário aceitou todas as recomendações das três rodadas e da rodada complementar (Q162–Q179), aberta pelo inventário.

## Fatos levantados

Leitura feita pelo orquestrador no worktree da 2026-12-13-04 (`bb77514811`); nenhum teste rodado.

- O departamento é só um nome no bot (`section`), sem hierarquia, id nem dono no `identity.db` (`packages/phone-protocol/src/departments.ts`, `departmentSectionKey`).
- Cada departamento tem:
  - uma lista de pessoas com a marca `lead` (`DepartmentPerson`);
  - padrões de bot novo: modelo, aprovação, MCP e instruções (`DepartmentBotDefaults`, `server/department-defaults.ts`);
  - um contexto que agentes não gravam (`server/section-context.ts`);
  - Chiefs of Staff com `managedSections` (`server/department-grants.ts`, `shared/department-reach.ts`);
  - salas que seguem o Chief (`server/host/chief-rooms.ts`) e uma sala automática por departamento e da equipe toda (`server/default-groups.ts`).
- Entre departamentos há uma regra de alcance `open`, `chiefs` ou `closed`, com pares ligados (`DepartmentCoordination`), e um piso, o `ruleFloor`, vindo do portal do Admin do Cloud (`server/department-wall.ts`).
- O acesso pela lista de pessoas só existe no Team Cloud (`server/department-access.ts`). No modo servidor a fonte é nula e os departamentos não dão acesso a ninguém.
- Invariante de hoje: bots só se alcançam e dividem sala com a mesma audiência (`server/department-access.ts`, `audienceOf`).
- A interface tem o mapa (`TeamMapPage`, `TeamCanvas`, `TeamCanvasDeptLinks`), os diálogos `DepartmentPeopleDialog`, `DepartmentDefaultsDialog` e `InterDepartmentDialog` e a página `OrganizationSettings`.
- A ADR 0011 prevê a unidade como mais uma audiência (item 2.5) e o Lead com poder sobre os bots da unidade (item 3.2). A camada de memória por sala (`<bot>--room-<sala>`, `server/audience.ts`) já existe.
- O catálogo de permissões (`shared/identity/permissions.ts`) não tem permissão de organização. `people.manage` está no grupo `people`.
- Inventário só de leitura do #4 (`inventario.md` nesta pasta, scratch), em `bb77514811`, que abriu a rodada complementar:
  - no modo servidor, o acesso e o Lead por lista não valem (fonte nula sem `CLOUD_TEAM`); gerenciar um departamento é só ter `bots.manage`. A regra de alcance, as salas automáticas, `chief-rooms`, os padrões, o contexto, `team-memory` e `department-skills` rodam sempre;
  - na 04 todo bot tem dono, e `inChargeOf`, `hasAuthority` e `chiefScope` tratam o Chief com dono como Chief do dono; pela leitura, a regra `chiefs` cai em `no-chief` no modo servidor;
  - cerca de 18 pontos checam `bots.manage` sobre um bot, e o portão (`route-gate.ts`) exige `bots.manage` em `/api/bots/*`, `DELETE /api/bots/:id`, `PUT /api/bots/:id/access` e `PUT /api/team/reports-to` antes de saber o bot;
  - o `VisibleSet` só é refeito por mudança do store, e o stream fixa `may` e `viewer` ao conectar: mudança no `identity.db`, inclusive de perfil, não chega;
  - `scopesForPermissions` dá o escopo `admin` legado só a quem tem todas as permissões administrativas;
  - nenhuma mudança de departamento vai à Auditoria nem à Atividade; o `identity.db` está na v2 e a versão publicada recusa um arquivo mais novo;
  - `OrganizationSettings` é a inscrição do desktop numa organização gerenciada, não trata de departamentos e não aparece pela web.

## Decisões

| Q | Decisão |
|---|---|
| Q140 | A árvore de unidades é genérica, com uma raiz única, a empresa (a instalação). Cada unidade tem nome e um tipo só de exibição (filial, setor ou outro). A profundidade máxima é 5. |
| Q141 | No modo servidor, a unidade substitui o departamento (`section`) dos bots. Departamentos, regra de alcance e `ruleFloor` do Cloud deixam de valer ali, sem migração. O modo local continua com os departamentos de hoje. O código do Cloud que sobrar sai na 2026-12-13-06. |
| Q142 | Unidades e pertencimento moram em Identidade e acesso (`identity.db`). Servidor e conversas consome para o acesso aos bots, a audiência e as salas. A fronteira nova fica registrada na ADR do modelo da organização. |
| Q143 | A permissão nova `org.manage`, no grupo `people`, cria, renomeia, move e arquiva unidades e define os Leads. Não dá acesso a conversas nem a bots. |
| Q144 | Uma pessoa ativa pode pertencer a várias unidades, como membro ou Lead. Uma unidade pode ter vários Leads. A pessoa desativada continua listada e não recebe nada pela unidade. |
| Q145 | Cada bot pertence a no máximo uma unidade. Sem unidade, vale só o acesso individual da 04. O DmzBot próprio de cada pessoa nunca entra numa unidade. |
| Q146 | O membro de uma unidade recebe, nos bots dela, o nível padrão da unidade: “ver” ou “conversar”, sendo “conversar” o padrão. O acesso individual da 04 se soma, e vale o maior. Membros não herdam acesso pela árvore, nem de cima nem de baixo. |
| Q147 | O Lead tem o `bots.manage` restrito à sua unidade e às subunidades: vê e edita os bots e a configuração, libera o acesso individual, troca o dono por uma pessoa ativa e põe e tira membros, entre pessoas que já existem. Não define Leads, não mexe na árvore e nunca lê conversa privada nem memória pessoal. |
| Q148 | Cada unidade tem uma sala própria, criada e mantida pelo servidor, lida só pelos membros e Leads atuais. A memória usa a camada de sala que já existe. O pertencimento é lido no momento da checagem: quem sai da unidade perde a sala na hora. Não há sala automática da empresa inteira. |
| Q149 | Padrões de bot novo e contexto ficam por unidade. O bot novo herda os padrões da sua unidade e, onde faltar algum, os da unidade acima mais próxima. O turno lê o contexto da sua unidade e o das unidades acima. Só o Lead da unidade ou `org.manage` grava o contexto, nunca um agente. |
| Q150 | Cada unidade tem no máximo um Chief, opcional, escolhido entre os bots da unidade pelo Lead ou por `org.manage`. O Chief supervisiona os bots da unidade e das subunidades (`managedSections` passa a apontar para a unidade), dentro da autoridade do turno da 2026-12-13-05. |
| Q151 | Bots da mesma unidade se falam livremente. Bots de unidades diferentes, inclusive de uma unidade e da que está acima dela, só se falam por ponte. Nenhuma regra limita as mensagens das próprias pessoas. |
| Q152 | `org.manage` cria uma ponte entre duas unidades. A ponte liga só os Chiefs, numa sala de coordenação criada automaticamente e lida só pelos Leads das duas unidades. Sem Chief numa das pontas, a ponte fica inativa e o mapa mostra isso. Não há modo em que todos os bots se falam. |
| Q153 | No modo servidor, o mapa mostra a todos a árvore de unidades, os Leads, os Chiefs e as pontes. Dos bots, cada pessoa vê só os que pode ver. Pelo mapa, `org.manage` edita a árvore, as pontes e os Leads, e o Lead edita os membros da sua parte da árvore. |
| Q154 | Só se arquiva unidade vazia, sem bots e sem subunidades. A sala dela sai da lista e ninguém a lê, mas os dados ficam intactos. |
| Q155 | Verificação: e2e de privacidade e de poder com duas unidades em árvore, um Lead, um membro, uma pessoa de fora e uma ponte entre Chiefs. Mais a fixture isolada (`verify-dmz`) em modo servidor, o mapa e os diálogos em Marinho e Marfim a 1440 e 390 px e uma catraca que falha se uma rota nova da organização não declarar permissão. |
| Q156 | O Lead é um escopo por unidade, gravado no pertencimento, sem permissão nova no catálogo. Toda checagem de `bots.manage` sobre um bot passa por uma função única, “gerencia este bot?”, verdadeira para `bots.manage` global ou para o Lead da unidade do bot ou de uma unidade acima dela. A mesma função vale na interseção de autoridade do turno da 05. Uma catraca impede que uma rota volte a checar `bots.manage` diretamente sobre um bot. |
| Q157 | Quem cria um bot pode colocá-lo numa unidade em que é Lead; o membro comum cria o bot sem unidade. Para mover um bot entre unidades, é preciso gerenciar a unidade de origem e a de destino. Tirar um bot da unidade remove na hora o acesso que os membros recebiam por ela, mas não o acesso individual. |
| Q158 | Só `org.manage` muda uma unidade de lugar na árvore. O servidor recusa ciclos e profundidade acima de 5. O poder dos Leads de cima segue a árvore na hora. Os limites são 500 unidades por instalação e 2.000 membros por unidade, com recusa explicada. |
| Q159 | Vão para a Auditoria, com quem pediu: criar, mover, renomear e arquivar unidades, Leads, membros, pontes, Chief e a troca de unidade de um bot. Cada mudança na estrutura gera um evento a todos os clientes ativos, com a versão da estrutura; o cliente que perder uma versão relê tudo, então eventos repetidos ou fora de ordem são seguros. As listas de bots afetadas saem filtradas por pessoa. |
| Q160 | A árvore se edita numa página “Estrutura da empresa” em Configurações, só para `org.manage`, sobre `OrganizationSettings`, e pelo mapa. O Lead mexe nos membros pelo painel da unidade. No modo servidor, `DepartmentPeopleDialog`, `DepartmentDefaultsDialog` e `InterDepartmentDialog` dão lugar a essas telas; o modo local continua com eles. |
| Q161 | A ADR nova é a 0014, do modelo da organização, e emenda a ADR 0011 nos itens 2.5 e 3.2. |
| Q162 | A página “Estrutura da empresa” é uma página nova nas Configurações do modo servidor, na web e no desktop, e não fica sobre `OrganizationSettings`. Corrige a Q160. |
| Q163 | Mudanças em unidades, membros, Leads, pontes e Chief viram eventos novos na Auditoria do `identity.db` (`audit.view`). A troca de unidade de um bot vai à Atividade do servidor (`bot.update`). Detalha a Q159. |
| Q164 | A unidade de cada bot fica no registro do bot (`unitId`, que no modo servidor toma o lugar de `section`). O `identity.db` guarda as unidades e o pertencimento das pessoas. Detalha a Q142 e a Q145. |
| Q165 | No modo servidor, memória de equipe, habilidades, pausa, computador de equipe, atribuição de uso e modelos de equipe passam a seguir a unidade do bot, com o mesmo comportamento e só a chave trocada. |
| Q166 | No modo servidor, a sala “Everyone” deixa de ser criada. As salas de departamento e de coordenação já gravadas viram salas comuns, com os mesmos membros e sem automatismo, sem migração. |
| Q167 | As rotas de um bot que exigem `bots.manage` no portão passam a `base`, e cada uma chama “gerencia este bot?” no início do tratamento; uma catraca confere que nenhuma esqueceu. |
| Q168 | Sobre os bots da sua parte da árvore, o Lead ganha todas as ações de `bots.manage`: excluir o bot, memória comum do bot, modelo padrão, parar o turno de outra pessoa, revisar a memória comum e receber as perguntas de um bot sem dono. Nunca lê conversa privada nem memória pessoal. |
| Q169 | O DmzBot de um Lead sem `bots.manage` tem poderes de Chief só sobre a parte da árvore do Lead, dentro da interseção de autoridade da 05. |
| Q170 | No modo servidor, o Chief da unidade continua tendo dono, e as perguntas dele vão ao dono; ele supervisiona a unidade e as de baixo, não os bots do dono. Um Chief sem unidade continua Chief dos bots do dono, como na 04. Detalha a Q150. |
| Q171 | Um bot só alcança outro quando quem lê a conversa também vê os dois bots. Na conversa privada de quem só tem acesso individual a um deles, a passagem é recusada com explicação. Detalha a Q151 e mantém o invariante da mesma audiência. |
| Q172 | No modo servidor, “só os Leads das duas unidades leem” substitui o critério `crossDepartment` para a sala da ponte. É a única exceção ao invariante da mesma audiência, escrita na ADR 0014. |
| Q173 | Cada unidade tem até 24 KB de contexto. No prompt, a soma herdada também fica em até 24 KB, com prioridade para a unidade do bot; o excesso sai das unidades mais altas, e a tela de edição mostra quanto do herdado entra. |
| Q174 | No modo servidor, a menção `@Departamento` sai; a menção a uma unidade fica para uma mudança futura. |
| Q175 | O evento da estrutura leva uma versão própria, crescente e gravada no `identity.db`, separada do `seq` do stream. No modo servidor substitui o `departmentMeta`; o modo local continua com ele. |
| Q176 | `org.manage` é administrativa e pede código. A migração acrescenta `org.manage` ao perfil admin semeado e a todo perfil que hoje tenha todas as permissões administrativas, para ninguém perder o escopo `admin` legado nem as sessões abertas. |
| Q177 | A migração v3 do `identity.db` cria só tabelas novas (unidades, membros, pontes, Chief e versão). Como a versão publicada recusa um arquivo mais novo, voltar o servidor depois de migrar exige o backup da pasta de dados; o risco vai para a nota da release. |
| Q178 | Mudar pertencimento, árvore ou perfil invalida a visibilidade da pessoa e reavalia os streams abertos dela, fechando-os e reabrindo-os com as novas permissões. A mudança de perfil entra junto. |
| Q179 | No modo servidor, importar modelo, preset ou pacote não grava o contexto de nenhuma unidade; só a rota do Lead da unidade ou de `org.manage`. |

## Fora do escopo

- Credenciais e recursos por unidade (2026-12-13-12).
- Conexão entre bots de pessoas diferentes (2026-12-13-14).
- Rotinas da equipe (2026-12-13-10).
- Excluir dados de unidades arquivadas.
- Importar o organograma de outro sistema (AD ou planilha).
- Ponte em que todos os bots das duas unidades se falam.
- Menção a uma unidade nas salas (Q174).
- Comportamento novo para memória de equipe, habilidades, pausa, computador de equipe, uso e modelos por unidade além da troca de chave (Q165).
- Qualquer mudança no modo local.

## Confirmação

2026-12-14: “Confirmo”, ao resumo das decisões Q140 a Q161.

Rodada complementar (Q162–Q179): “Sobre o grilling acima será todas recomendações” (2026-12-14).

Spec e ADR 0014: “Aprovo tudo” (2026-12-14).

Plano: “Aprovo sim.” (2026-12-14).

## Revisão de 2026-12-24 — grupos

Pedido do usuário (24/12, citado nos princípios da orquestração): “basicamente a ideia do negocio é ser um motor de agentes uma arquitetura multi ou sigle agents que pode plugar em qualquer negocio e em qualquer processo.” A revisão do plano de 14/12 (sessão plan-1311) mostrou que ele não se executava e propôs “grupos em árvore”. O usuário respondeu em 24/12, depois de ler a lista: “Prossiga com as recomendações”.

Mudanças relacionadas: 2026-12-14-28 (autor, mandato e acompanhamento, ADR 0021), ADR 0023 (rede de agentes), 2026-12-22-15 (canal de entrada).

### Fatos levantados

Na `main` em b62961a020, só leitura, sem teste:

- nada da 13-11 existe no código (`git grep -E 'unitId|org\.manage|org_units'` não acha nada);
- `identity.db` já está na v3 (`server/identity/db.ts:8`), pela credencial de operador;
- não há modo local (ADR 0016); a 2026-12-14-02 foi descartada;
- a Q477 (22/12) tira do responsável o acesso individual e a troca de dono;
- a spec do canal de entrada recusa ligar canal de um setor enquanto não houver unidades;
- hoje o DmzBot de uma pessoa só tem as ferramentas de Chief se ela tem `bots.manage` (`server/chief-level.ts`);
- as ferramentas de montar equipe somam 2.690 bytes no catálogo completo.

### Decisões anteriores que mudam

| Anterior | Agora |
|---|---|
| Q140 (raiz única “empresa”, tipos filial/setor) | rótulo livre e vários no topo (Q697, Q698) |
| Q141 (modo local continua) | não há modo local |
| Q146 (acesso nunca desce) | opção por bot (Q700) |
| Q147 (líder libera acesso individual e troca dono) | só o administrador (Q477, decidida) |
| Q151, Q152 (só ponte entre bots chefes) | ajuste da instalação (Q699); a ligação entre grupos passa à 2026-12-13-14 (ADR 0023) |
| Q161, Q177 (migração v3) | a próxima versão do esquema: a 13-14 L1 fica com a v4 e esta com a v5 |
| Q141, Q165 (departamentos) | saem (Q705); o que os seguia passa ao grupo |

As demais (Q142 a Q145, Q148 a Q150, Q153 a Q160, Q162 a Q176, Q178, Q179) valem com “grupo” no lugar de “unidade” e “responsável” no lugar de “Lead”.

### Decisões

Todas decididas na opção recomendada (usuário, 2026-12-24).

| Q | Pergunta | Decisão |
|---|---|---|
| Q697 | Como a tela chama a estrutura? | “Grupos”, com rótulo livre por grupo |
| Q698 | Há um topo obrigatório? | não; vários no topo |
| Q699 | Bots de grupos diferentes conversam? | ajuste da instalação: livre; só coordenadores e ligações (padrão); nunca. “Nunca” vale para o padrão entre grupos; ligação explícita passa, e quem desliga ligação é o ajuste da Q779 (13-14) |
| Q700 | Membro de um grupo usa bots de outro nível? | opção por bot “vale para subgrupos”, desligada |
| Q701 | Um bot pode estar em vários grupos? | não |
| Q702 | O responsável põe pessoas no grupo e dá acesso? | sim; acesso individual e dono só o administrador |
| Q704 | Perfil de capacidades por grupo? | só como padrão de bot novo |
| Q705 | Os departamentos saem da tela e do código? | sim, sem migração; a coordenação entre departamentos, que existe hoje, só sai depois que a ligação grupo→grupo existir (13-14 L10, que depende da F5) |
| Q769 | Grupo só de bots, com responsável e sem membros? | sim |
| Q771 | Automação sem pessoa mexe em grupos? | só com mandato que inclua a classe “Dar acesso” (ADR 0021); sem ele, recusa, registra e avisa |
| Q772 | Único responsável desativado? | o grupo passa a quem tem `org.manage`, com aviso |
| Q788 | O agente pode gravar o contexto do grupo? (revê Q149 e Q179 de 14/12) | sim, como proposta que a pessoa confirma; sem pessoa, pela classe “Gravar e alterar” do mandato |
| Q773 | Pelo agente, na hora ou com confirmação? | na hora com desfazer para criar, renomear e mover bot; confirmação ao dar acesso a pessoa; sem pessoa, o mandato |

Também decidido pelo usuário em 24/12: a web serve para ver a estrutura de agentes e configurá-la; a conexão com o agente de outra pessoa é só pelo agente (13-14). Grupos são estrutura e têm tela e ferramenta.

A execução da F9 (apagar o código dos departamentos) continua pedindo o sim do usuário na hora.

### Fora do escopo

Ligações entre agentes, inclusive grupo→grupo e a sala dos responsáveis (2026-12-13-14); mandato e acompanhamento (14-28); recursos e credenciais por grupo; menção a grupo; papéis personalizados; importar organograma; limites de gasto ou tokens.

### Confirmação

2026-12-24, o usuário, depois de ler a lista completa das perguntas: “Prossiga com as recomendações” (transmitido pela sessão Chefe). Vale para as perguntas acima, a ADR 0014, a spec e o plano.
