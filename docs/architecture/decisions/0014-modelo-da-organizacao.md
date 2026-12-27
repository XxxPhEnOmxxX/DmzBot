# ADR 0014 — Grupos de pessoas e de bots

> **Emendada pela [ADR 0035](0035-conversa-por-mensageiro-e-caminho-de-saida.md)** (2026-12-27, mudança 2026-12-27-84): a configuração de canal de mensageiro é exceção ao item 4.1 e se faz só pela web, por quem tem permissão. Vale a partir da entrega que a implementa. O texto original não muda.

> Revista e aceita em 2026-12-24 (mudança 2026-12-13-11). Substitui o texto de 2026-12-14, que nunca foi aceito: aquele falava em empresa, filiais e setores, contava com o modo local e usava a migração v3 do `identity.db`. O texto anterior está no histórico do git. O usuário respondeu “Prossiga com as recomendações” às perguntas da revisão ([grilling](../../../.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/grilling.md)).

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-14, revista em 2026-12-24 |
| Escopo | plataforma (Identidade e acesso, Servidor e conversas, Integrações e serviços auxiliares, Interface e desktop) |
| Mudança | 2026-12-13-11 |
| Emenda | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md), itens 2.5 e 3.2 |
| Depende de | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (autoridade do turno); [ADR 0021](0021-mandato-das-automacoes.md), do mandato das automações (mudança 2026-12-14-28) |

## Contexto e problema

O DmzBot é um motor de agentes que se pluga em qualquer negócio e processo. Para isso, pessoas e bots precisam ser organizados: quem usa quais bots, quem cuida deles e quais bots falam entre si. Os casos vão de um time de cinco pessoas a uma operação com filas, e a uma equipe só de bots que trabalha em segundo plano.

O que existe hoje é o departamento herdado:

- é só um nome no registro do bot (`section`), sem id, hierarquia nem responsável;
- a lista de pessoas e o Lead são guardados por e-mail e só davam acesso no Team Cloud; no modo servidor não dão acesso a ninguém;
- gerenciar um departamento é só ter `bots.manage`, que vale para todos os bots.

## Decisão

### 1. Grupos

1. A estrutura é um conjunto de **grupos** em árvore. **Q698:** vários grupos podem estar no topo; não há raiz obrigatória.
2. Cada grupo tem id estável, nome e um **rótulo livre opcional** (“Filial”, “Turno”, “Cliente”). **Q697:** na tela chama-se “Grupos”. Nenhuma regra depende do nome nem do rótulo. No código o nome é `unit`, porque `group` já é a sala.
3. A profundidade máxima é 5, e uma instalação tem no máximo 500 grupos e 2.000 membros por grupo. São tetos técnicos, recusados com motivo.
4. Grupos, pessoas de cada grupo, coordenador (pelo id do bot) e a versão da estrutura moram no `identity.db`. Os outros contextos leem pela fronteira de `server/identity/`. Contexto e padrões de bot novo ficam em Servidor e conversas, pelo id do grupo.
5. O grupo de cada bot fica no registro do bot (`unitId`), que toma o lugar de `section`. Cada bot tem zero ou um grupo (Q701). O DmzBot próprio de uma pessoa nunca tem grupo.
6. Só se arquiva grupo vazio, sem bots nem subgrupos. Nada é excluído.

### 2. Pessoas, responsável e acesso

1. Uma pessoa ativa pode estar em vários grupos, como **membro** ou **responsável**. Um grupo pode ter vários responsáveis, e pode ter **só bots e um responsável, sem membros** (Q769); nesse caso o responsável é obrigatório.
2. A permissão nova `org.manage` cria, renomeia, move e arquiva grupos e define responsáveis e coordenadores. Não dá acesso a conversas nem a bots.
3. O membro recebe, nos bots do grupo, o nível padrão do grupo: “ver” ou “conversar” (padrão). O acesso individual se soma, e vale o maior.
4. **Q700:** o acesso não desce pela árvore, salvo nos bots marcados “vale também para os subgrupos” (desmarcado por padrão).
5. **Emenda ao item 3.2 da ADR 0011.** O responsável tem sobre os bots do seu grupo e dos de baixo as ações de gestão de `bots.manage`. **Q702:** ele também põe e tira pessoas nesses grupos. Ele **não** dá acesso individual e **não** troca o dono de um bot: isso é só de `bots.manage` (Q477). Não define responsáveis nem mexe na árvore. Nunca lê conversa privada nem memória pessoal.
6. Toda checagem de gestão sobre um bot passa por uma função única, “gerencia este bot?”. O portão de rotas não conhece o bot; as rotas de bot passam a `base` e chamam a função no tratamento. Um teste recusa rota de bot que volte a checar `bots.manage` direto.
7. **Q772:** se o único responsável de um grupo é desativado, o grupo passa a quem tem `org.manage`, com aviso. Nada é arquivado sozinho.
   - **Esclarecimento da Q772 (2026-12-24, sessão Chefe, na F1):** sem responsável ativo no grupo nem acima, quem tem `org.manage` gerencia as pessoas e o coordenador do grupo, mas não ganha os bots dele: o item 2 continua valendo, e gerenciar um bot segue sendo de `bots.manage` ou de um responsável.

### 3. Audiência, alcance e coordenador

1. **Emenda ao item 2.5 da ADR 0011.** O grupo não cria um tipo novo de camada. Cada grupo tem uma sala própria, mantida pelo servidor, lida pelos membros e responsáveis do momento; a memória dela é a camada de sala.
2. O alcance entre bots é decidido numa **função única** com fontes de permissão: mesmo grupo, coordenadores e o ajuste da instalação, e é nela que as ligações da ADR 0023 entram como mais uma fonte. **Q699:** o ajuste vale entre grupos diferentes e tem três valores: “livre”, “só por coordenadores e ligações” (padrão) e “nunca”. “Nunca” vale para o padrão entre grupos: uma ligação explícita (ADR 0023) passa, e quem desliga ligações é o ajuste da instalação da Q779, da 2026-12-13-14. Bot sem grupo segue só a regra do item 3.
3. Regra separada da anterior: um bot só alcança outro quando quem lê a conversa vê os dois. Esta ADR não abre exceção a ela; a ADR da rede de agentes (0023) pode abrir.
4. Cada grupo tem no máximo um bot **coordenador**, opcional. Ele supervisiona o grupo e os de baixo, dentro da autoridade do turno (ADR 0012).
5. A ligação entre dois grupos, com a sala lida pelos responsáveis, **não é desta ADR**: é uma ligação grupo→grupo do objeto da ADR 0023 (mudança 2026-12-13-14). Até ela existir, grupos com leitores diferentes não se falam.
6. O contexto do grupo e os padrões de bot novo descem pela árvore. **Q788:** o agente grava o contexto só como proposta: com pessoa na conversa, ela vê o texto inteiro e confirma, e o servidor grava exatamente o que ela viu; sem pessoa, só com a classe “Gravar e alterar” do mandato (ADR 0021). Importar modelo, preset ou pacote nunca o grava. Os padrões não copiam `mcpServers` nem `toolScope` (Q276). **Q704:** podem incluir o id de um perfil de capacidades, que só recorta.

### 4. Quem faz: tela, agente e automação

1. Tudo o que a tela configura, o agente também configura, com a autoridade de quem pediu (ADR 0012): permissões da pessoa ∩ dono do bot ∩ configuração do bot. O servidor decide, nunca o modelo.
2. **Q773:** pelo agente, criar, renomear e mover bot valem na hora, com desfazer; dar acesso a uma pessoa (pô-la num grupo, torná-la responsável, subir o nível padrão, marcar “vale para subgrupos”) pede confirmação dela.
3. Sem pessoa na conversa, nunca há cartão: vale o mandato da ADR 0021. Fora dele, e enquanto ele não existir, o servidor recusa, registra e avisa o responsável. **Q771:** pôr e tirar pessoas e bots de grupos exige que o mandato inclua a classe “Dar acesso” da ADR 0021.

4. A web serve para ver a estrutura de agentes e configurá-la: grupos têm tela e ferramenta. A conexão com o agente de outra pessoa é feita só pelo agente (2026-12-13-14).

### 5. Rede de agentes

O grupo tem id estável, que pode ser alvo de uma conexão, e o alcance tem uma função única onde uma nova fonte de permissão se soma. A ligação entre agentes (pessoal com outro agente, grupo com grupo) é desenhada pela ADR 0023. Esta ADR não cria tabela, tela, ferramenta nem sala de ligação.

### 6. Registro e eventos

1. Mudança na estrutura vai à Auditoria do `identity.db`; a troca de grupo de um bot vai à Atividade do servidor.
2. A estrutura é visível a todas as pessoas ativas. Os bots continuam visíveis só a quem tem acesso.
3. Cada mudança publica um evento com a versão da estrutura, crescente; o cliente que perde uma versão relê tudo.

## Alternativas

- **Empresa, filial e setor como tipos fixos** (texto de 14/12): prende o produto a uma empresa hierárquica.
- **Manter os departamentos e somar hierarquia:** chaveados por nome e e-mail; o trabalho é o mesmo de uma estrutura nova.
- **Raiz única obrigatória:** um time pequeno veria um nó sem sentido.
- **Alcance só por ligação** (texto de 14/12): tira do usuário o ajuste que o produto já tem.
- **Acesso que sempre desce pela árvore:** quem entra num grupo de cima receberia tudo.
- **Bot em vários grupos:** contexto, padrões, sala, coordenador e uso teriam de escolher um; o que serve a dois grupos usa acesso individual, “todos” ou ligação.
- **Papéis e permissões configuráveis por grupo:** sem caso hoje; membro e responsável bastam.
- **Terceiro tipo de camada de memória:** a sala já separa.

## Consequências

- **Benefícios:** o acesso e o poder passam a vir da pessoa do `identity.db`; o responsável cuida do próprio ramo sem poder global; o mesmo motor serve negócios diferentes.
- **Custos:** toda checagem de gestão de bot passa a depender da árvore; o portão de rotas de bot passa a `base`; cerca de 130 arquivos citam `section`.
- **Riscos:**
  - pôr uma pessoa num grupo passa a abrir a ela as conversas de evento dos bots do grupo (ADR 0020, item 7); a tela avisa;
  - uma rota que esqueça a função única dá ou nega poder errado; o teste que varre as rotas mitiga;
  - a migração do `identity.db` impede voltar o servidor sem cópia da pasta de dados.
- **Segurança:** nenhum grupo, responsável ou `org.manage` lê conversa privada; esta ADR não abre exceção à regra dos mesmos leitores; nenhum agente grava contexto de grupo por conta própria (confirmação da pessoa ou mandato, Q788).
- **Contratos e dados:** `identity.db` sobe para a próxima versão do esquema (hoje v3; a 2026-12-13-14, fatia L1, entra primeiro e fica com a v4; esta usa a v5), só com tabelas novas; o registro do bot ganha `unitId`; o fio ganha o evento da estrutura; o catálogo ganha `org.manage`; o canal de entrada passa a aceitar grupo como vaga e como dono.

## Migração e verificação

- Sem instalação em produção: não há conversão de departamentos nem compatibilidade com dados antigos. **Q705:** os departamentos saem da tela e do código. A coordenação entre departamentos, que existe hoje, só sai depois que a ligação grupo→grupo existir (ADR 0023).
- Evidências: e2e de privacidade e poder (grupos em árvore, responsável, membro, pessoa de fora, grupo só de bots, turno sem pessoa); teste que varre as rotas de bot; fixture isolada; telas nas duas aparências e larguras.
- Aceita antes do código, como a ADR 0020: os charters descrevem o estado atual e não mudam agora. Quem os atualiza é a fatia que muda o que eles descrevem. A ADR 0011 ganha a nota de emenda dos itens 2.5 e 3.2, que valem a partir dessa entrega.
