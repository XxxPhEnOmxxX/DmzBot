# Grilling — Estrutura da empresa no modo servidor (2026-12-14)

Pedido do usuário: “Sim, todas as recomendações”, à proposta do orquestrador de abrir o grilling da 2026-12-13-11 em paralelo com o fechamento da 2026-12-13-04 ([decisão](../../../docs/changes/decisions.md#plano-da-14-10)). Escopo registrado: unidades em árvore (empresa, filiais e setores), acesso e Lead por unidade pela pessoa do `identity.db`, pontes entre unidades (inclusive salas de coordenação entre bots chefes) e o mapa da equipe, no lugar dos departamentos e do piso vindo do Admin do Cloud, com uma ADR do modelo da organização ([ampliação](../../../docs/changes/decisions.md#grilling-da-04)).

Mudanças relacionadas:
- 2026-12-13-04 (dados por pessoa), base desta: chave da pessoa, audiência, acesso por pessoa e dono do bot (ADR 0011);
- 2026-12-13-05 (autoridade e rede dos agentes): a interseção de autoridade do turno;
- 2026-12-13-06 (retirar o Cloud): leva o código do Cloud que sobrar;
- 2026-12-13-12 (catálogo de recursos) e 2026-12-13-14 (conexão entre bots), que dependem desta.

A numeração continua a do grilling da 2026-12-14-13 (a última usada foi Q139). O usuário aceitou todas as recomendações das três rodadas.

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

## Fora do escopo

- Credenciais e recursos por unidade (2026-12-13-12).
- Conexão entre bots de pessoas diferentes (2026-12-13-14).
- Rotinas da equipe (2026-12-13-10).
- Excluir dados de unidades arquivadas.
- Importar o organograma de outro sistema (AD ou planilha).
- Ponte em que todos os bots das duas unidades se falam.
- Qualquer mudança no modo local.

## Confirmação

2026-12-14: “Confirmo”, ao resumo das decisões Q140 a Q161.
