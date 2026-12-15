# ADR 0014 — Modelo da organização no modo servidor

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): a frase “O modo local continua com os departamentos de hoje”, na abertura da decisão. O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

| Campo | Valor |
| --- | --- |
| Estado | proposed |
| Data | 2026-12-14 |
| Escopo | plataforma (Identidade e acesso, Servidor e conversas, Interface e desktop) |
| Mudança | 2026-12-13-11 |
| Emenda | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md), itens 2.5 e 3.2 |

## Contexto e problema

No modo servidor, a empresa precisa de estrutura: filiais, setores, quem lidera cada um e quais bots pertencem a quem. O código herdado do OpenMausBot tem departamentos, mas eles não servem a isso no modo servidor:

- o departamento é só um nome no registro do bot (`section`), sem id, hierarquia nem dono;
- a lista de pessoas e o Lead são guardados por e-mail em `section-contexts.json`, o que a ADR 0011 (item 1.3) proíbe para dado novo;
- o acesso pela lista só existe no Team Cloud. No modo servidor a fonte é nula, e gerenciar um departamento é só ter `bots.manage`;
- o piso das regras de alcance (`ruleFloor`) vem do portal do Admin do Cloud, que não existe numa instalação própria;
- na 04, todo bot tem dono, e o Chief com dono responde pelos bots do dono, não pelo departamento.

A ADR 0011 previu que a unidade da empresa seria mais uma audiência (item 2.5) e que o Lead poderia ter poder sobre os bots da unidade (item 3.2). As decisões estão no [grilling da 2026-12-13-11](../../../.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/grilling.md) (Q140 a Q179).

## Decisão

Vale só no modo servidor (`DMZ_MODE=server`). Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.5): não há modo local; os departamentos de hoje saem com a 2026-12-13-11, não com a 2026-12-14-26. (Antes: o modo local continuava com os departamentos de hoje.)

### 1. Unidades

1. A estrutura é uma árvore de unidades com uma raiz única, a empresa (a instalação). Cada unidade tem id estável, nome e um tipo só de exibição (filial, setor ou outro). A profundidade máxima é 5, e uma instalação tem no máximo 500 unidades.
2. As unidades, o pertencimento das pessoas, os Leads, as pontes, o Chief de cada unidade (pelo id do bot) e a versão da estrutura moram no `identity.db`, em Identidade e acesso. Os outros contextos leem pela fronteira de `server/identity/`, como já leem pessoas e perfis. O contexto e os padrões de bot novo de cada unidade são conteúdo de prompt e ficam com Servidor e conversas, chaveados pelo id da unidade.
3. A unidade de cada bot fica no registro do bot (`unitId`), que no modo servidor toma o lugar de `section`. Cada bot tem zero ou uma unidade. O DmzBot próprio de uma pessoa nunca tem unidade.
4. A permissão `org.manage`, administrativa e no grupo `people`, cria, renomeia, move e arquiva unidades, define Leads, pontes e Chiefs. Ela não dá acesso a conversas nem a bots.
5. Só se arquiva unidade vazia, sem bots e sem subunidades. Nada é excluído.

### 2. Pessoas, Lead e acesso

1. Uma pessoa ativa pode pertencer a várias unidades, como membro ou Lead, com no máximo 2.000 membros por unidade. O pertencimento é guardado pela pessoa do `identity.db`, nunca pelo e-mail. A pessoa desativada continua listada e não recebe nada pela unidade.
2. O membro de uma unidade recebe nos bots dela o nível padrão da unidade, “ver” ou “conversar” (padrão “conversar”). O acesso individual da ADR 0011 se soma, e vale o maior. O acesso de membro não sobe nem desce pela árvore.
3. **Emenda ao item 3.2 da ADR 0011.** Liberam o acesso a um bot quem tem `bots.manage` e o Lead da unidade do bot ou de uma unidade acima dela. Toda checagem de poder de gestão sobre um bot passa por uma função única, “gerencia este bot?”, que é verdadeira para `bots.manage` global ou para esse Lead. O Lead tem sobre esses bots todas as ações de `bots.manage`, e põe e tira membros nessas unidades. Ele não define Leads, não mexe na árvore e nunca lê conversa privada nem memória pessoal (ADR 0011, item 2.2).
4. O portão de rotas não conhece o bot. As rotas de um bot que exigem `bots.manage` passam a `base` e chamam “gerencia este bot?” no tratamento. Uma catraca recusa rota de bot que volte a checar `bots.manage` direto.
5. Mudar pertencimento, árvore, Leads ou perfil vale na hora: invalida a visibilidade da pessoa e reabre os streams abertos dela com as novas permissões.

### 3. Audiência, alcance e Chief

1. **Emenda ao item 2.5 da ADR 0011.** A unidade não cria um terceiro tipo de camada. Cada unidade tem uma sala própria, mantida pelo servidor, cuja audiência são os membros e Leads atuais. A memória dela é a camada de sala que já existe. Não há sala automática da empresa inteira.
2. Um bot alcança outro só quando quem lê a conversa vê os dois bots, que é o invariante de hoje (“mesma audiência”). Bots de unidades diferentes, inclusive de uma unidade e da que está acima dela, só se falam por ponte.
3. Cada unidade tem no máximo um Chief, opcional, escolhido entre os bots dela. O Chief continua tendo dono, a quem vão as perguntas, e supervisiona a unidade e as de baixo. Um Chief sem unidade continua Chief dos bots do dono, como na 04.
4. Uma ponte liga duas unidades e só os Chiefs delas, numa sala de coordenação lida só pelos Leads das duas unidades. Essa sala é a única exceção ao invariante da mesma audiência. Sem Chief numa das pontas, a ponte fica inativa.
5. O contexto da unidade e os padrões de bot novo descem pela árvore. Só pessoas gravam o contexto (o Lead da unidade ou `org.manage`), nunca um agente, um modelo, um preset ou um pacote.

### 4. Registro e eventos

1. Mudanças na estrutura vão à Auditoria do `identity.db`. A troca de unidade de um bot vai à Atividade do servidor (`bot.update`).
2. A estrutura (unidades, Leads, Chiefs e pontes) é visível a todas as pessoas ativas. Os bots continuam visíveis só a quem tem acesso.
3. Cada mudança gera um evento com a versão da estrutura, crescente e gravada no `identity.db`. O cliente que perde uma versão relê tudo, o que torna seguros os eventos repetidos ou fora de ordem.

## Alternativas

- **Árvore com três níveis fixos** (empresa, filial, setor): não serve à empresa sem filiais nem à que tem subsetores (Q140).
- **Manter os departamentos e acrescentar hierarquia:** o departamento é chaveado por nome e e-mail e depende do Cloud para dar acesso; corrigir isso é o mesmo trabalho de uma estrutura nova, com mais restos (Q141).
- **Estrutura em Servidor e conversas:** a unidade decide permissão, como o perfil, e o `identity.db` já é a fonte de pessoas e permissões (Q142).
- **Herança de acesso de membro pela árvore:** quem está na raiz receberia todos os bots da empresa (Q146).
- **Lead como permissão nova no catálogo:** o poder do Lead é por unidade, não global; uma permissão global o promoveria a gerente de tudo (Q156).
- **Terceiro tipo de camada de memória para a unidade:** a sala com audiência de membros já separa a memória, sem mudar `layerId` (Q148).
- **Ponte em que todos os bots das duas unidades se falam:** quebraria o invariante da mesma audiência (Q152).

## Consequências

- **Benefícios:** a estrutura passa a dar acesso e poder pela pessoa do `identity.db`, sem e-mail nem Cloud. O Lead gerencia a própria área sem receber `bots.manage` global.
- **Custos:**
  - toda checagem de gestão sobre um bot passa a depender da árvore;
  - o portão de rotas de bot passa a `base`, com a checagem no tratamento;
  - a visibilidade e o stream precisam ser invalidados por mudanças no `identity.db`.
- **Riscos:**
  - uma rota que esqueça a função única dá ou nega poder errado, e a catraca mitiga;
  - o custo de ler o pertencimento em caminhos quentes, que os limites de unidades e membros contêm;
  - a migração v3 do `identity.db` impede voltar o servidor sem o backup da pasta de dados, porque a versão anterior recusa um arquivo mais novo.
- **Segurança:**
  - nenhuma unidade, Lead ou `org.manage` lê conversa privada ou memória pessoal;
  - a sala da ponte é a única exceção ao invariante da mesma audiência, e ela é lida só por Leads;
  - nenhum agente grava o contexto de uma unidade.
- **Contratos e dados afetados:**
  - o `identity.db` sobe para a v3, só com tabelas novas;
  - o registro do bot ganha `unitId`;
  - o fio ganha o evento da estrutura, que substitui o `departmentMeta` no modo servidor;
  - o catálogo de permissões ganha `org.manage`;
  - os contextos afetados são Identidade e acesso, Servidor e conversas e Interface e desktop.

## Migração e verificação

- **Migração:** só aditiva. A v3 do `identity.db` cria as tabelas novas e acrescenta `org.manage` ao perfil admin semeado e a todo perfil que hoje tenha todas as permissões administrativas, para ninguém perder o escopo `admin` legado. Não há conversão de departamentos: nenhuma empresa cliente instalou. As salas de departamento e de coordenação já gravadas viram salas comuns.
- **Verificação:**
  - um e2e de privacidade e de poder com duas unidades em árvore, um Lead, um membro, uma pessoa de fora e uma ponte entre Chiefs;
  - a catraca da função “gerencia este bot?” e a do portão de rotas;
  - a fixture isolada em modo servidor;
  - as telas em Marinho e Marfim.
- **Ao ser aceita:** atualiza os charters de Identidade e acesso, de Servidor e conversas e de Interface e desktop, e o texto dos itens 2.5 e 3.2 da ADR 0011, na mesma mudança.
