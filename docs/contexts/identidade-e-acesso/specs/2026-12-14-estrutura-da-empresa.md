# Spec — Grupos de pessoas e de bots (2026-12-13-11)

> **Aprovada em 2026-12-24** (usuário: “Prossiga com as recomendações”, às perguntas Q697 a Q702, Q704, Q705, Q769, Q771 a Q773 e Q788). Substitui a spec “Estrutura da empresa”, de 14/12. Fontes: [grilling](../../../../.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/grilling.md) e [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md).

## Objetivo e experiência

**Problema.** Hoje não há como dizer quais pessoas usam quais bots, quem cuida deles e quais bots podem pedir coisas uns aos outros. O departamento atual é só um nome e não dá acesso a ninguém.

**Resultado.** Um único modelo, **grupos**, que serve a um time pequeno, a um atendimento, a uma fábrica, a um escritório ou a uma equipe só de bots. Nada depende de nome de cargo, ramo ou sistema.

### Três exemplos do mesmo modelo

1. **Time de cinco pessoas, sem hierarquia.** Ninguém cria grupo nenhum: os bots funcionam como hoje, com acesso individual. Quando quiserem, criam dois grupos (“Vendas”, “Suporte”), lado a lado, sem “empresa” no topo e sem responsável.
2. **Atendimento com filas.** Cada fila é um grupo de bots, com os atendentes como membros e um supervisor como responsável. O canal de entrada entrega cada assunto a um bot da fila. O supervisor vê os atendimentos dos bots da fila, põe atendentes e cuida dos bots, sem ver as outras filas.
3. **Equipe só de bots em segundo plano.** Um grupo com quatro bots e uma responsável, sem membros. Os bots se falam, um coordena, e tudo roda sem ninguém numa conversa. A responsável acompanha o que foi feito e o que foi recusado no lugar de acompanhamento (da 2026-12-14-28). (Q769)

### Jornada

- Olívia (administra a estrutura) cria o grupo “Sul” e, dentro dele, “Financeiro”. Define Gina como responsável por “Sul” e põe Ana e Beto como membros do “Financeiro”. Faz isso pela tela ou pedindo ao DmzBot dela.
- Gina move o bot “Contas” para o “Financeiro”. Ana e Beto passam a conversar com ele na hora. Caio, de fora, não o vê.
- Gina edita o “Contas” e põe Diego no “Financeiro”. Ela não dá acesso avulso a Caio (só o administrador faz isso) e não vê a conversa privada de Ana.
- Beto sai do “Financeiro” e, na hora, perde o acesso que vinha do grupo.

**Critérios de sucesso:** o e2e de privacidade e poder passa; toda configuração de grupo existe na tela e pelo agente; nenhuma automação sem pessoa abre cartão.

## Escopo

**Incluído:** grupos em árvore com rótulo livre; membros e responsáveis; grupo de cada bot; acesso pelo grupo; poder do responsável; alcance entre bots, sala do grupo e coordenador; contexto e padrões herdados; o que seguia o departamento (memória de equipe, habilidades, pausa, computador, atribuição de uso, modelos de equipe, diretório no prompt, canal de entrada); telas; ferramenta do agente; auditoria e atualização na hora; retirada dos departamentos (Q705; a coordenação entre departamentos que existe hoje só sai quando a ligação entre grupos existir, na fatia L10 da 2026-12-13-14, que vem depois da regra de grupo desta mudança).

**Fora:** as ligações entre agentes, inclusive de grupo para grupo (rede de agentes, ADR 0023, mudança 2026-12-13-14); mandato e lugar de acompanhamento (2026-12-14-28); credenciais e recursos por grupo (2026-12-13-12); rotinas de sala (2026-12-13-10); importar organograma; menção a um grupo; papéis personalizados; excluir dados de grupo arquivado; modo local (não existe); limites de gasto ou de tokens.

**Dependências:** 2026-12-13-04 (entregue). Não depende da 2026-12-14-02 (descartada). O comportamento das automações sem pessoa depende do mandato da 2026-12-14-28; sem ele, elas são recusadas, registradas e avisadas.

> **O que só passa a funcionar com a 13-14 (as duas mudanças são um par)**
> - Filas ou setores **com pessoas diferentes** passando trabalho um ao outro. Até lá, os bots deles não se falam, mesmo com o ajuste em “livre”, porque quem lê a conversa precisa ver os dois.
> - A sala de coordenação lida pelos responsáveis dos dois grupos.
> - O ajuste “só por coordenadores e **ligações**”: até lá, vale só pelos coordenadores.
>
> Dentro do grupo tudo funciona, e o DmzBot de cada pessoa continua alcançando os bots com que ela conversa. Grupos lidos pelas mesmas pessoas (por exemplo, equipes só de bots com o mesmo responsável) devem se falar: **não testado**.

## Design

### Dados

`identity.db` sobe para a **próxima versão do esquema** (hoje v3; a 2026-12-13-14, fatia L1, entra primeiro e fica com a v4; esta usa a v5), só com tabelas novas: grupos (`id`, pai, nome, rótulo, nível padrão, arquivado), pessoas do grupo (pessoa, papel), coordenadores e a versão da estrutura. A migração dá `org.manage` ao perfil de administrador e a todo perfil com todas as permissões administrativas. Só `server/identity/` abre o banco; `server/identity/org.ts` lê por um retrato em memória, refeito a cada escrita.

O bot guarda `unitId`; contexto e padrões ficam por id do grupo (24 KB cada e somados). Sem conversão de departamentos.

### Regras

**Quem gerencia** (`managesBot`, `managesUnit`): quem tem `bots.manage`, ou o responsável ativo do grupo do bot ou de um grupo acima. O DmzBot próprio de uma pessoa nunca é gerido por responsável.

**Acesso de uma pessoa a um bot:** o maior entre o acesso individual, o nível padrão do grupo (se membro ou responsável; ou membro de um subgrupo, quando o bot está marcado para isso, Q700) e “editar” (se gerencia).

**Fora do poder do responsável (Q836, 2026-12-25; revê a Q168):** perguntas de bot sem dono, resumo diário e assumir a execução de outra pessoa continuam com quem gerencia todos os bots.

**Poder do responsável:** tudo o que `bots.manage` permite sobre os bots do ramo, mais membros (Q702), coordenador, contexto e padrões do ramo. Acesso individual e troca de dono, só o administrador (Q477).

**Alcance entre bots,** numa função única:
- no mesmo grupo, os bots se falam;
- entre grupos, vale o ajuste da instalação: **livre**, **só por coordenadores e ligações** (padrão) ou **nunca** (Q699). “Nunca” é o padrão entre grupos: uma ligação explícita da 13-14 ainda passa, e quem desliga ligações é o ajuste dela (Q779);
- em qualquer caso, quem lê a conversa precisa ver os dois bots (regra separada, que a rede de agentes pode excepcionar). A função única de alcance é entregue pela 2026-12-13-14 (fatia L2); esta mudança põe nela a regra de grupo.

**Ligação entre grupos:** não é desta mudança (ver a caixa acima).

**Canal de entrada:** a vaga de “equipe” passa a apontar para um grupo (pelo id), lido na hora. Um canal pode ser **de um grupo**, o que a [spec do canal](../../integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) recusa hoje por não haver unidades; quem o vê e muda é o responsável do grupo ou o administrador, mantidas as exigências de hoje (`webhooks.create` e o autor responsável).

**Grupo sem responsável ativo:** passa a quem tem `org.manage`, com aviso (Q772).

### Ferramenta do agente

Estende `list_team_setup` e `propose_team_setup`; **emenda de 2026-12-25 (Q835):** o que ainda falta (contexto, padrões, coordenador) mora numa ferramenta carregada só quando o assunto é grupo, sem aumentar o custo fixo por turno, com os bytes medidos no PR:
- criar, renomear, mover e arquivar grupo; pôr e tirar pessoas, responsáveis e bots; coordenador, padrões e contexto (este como proposta, ver abaixo);
- o DmzBot de um responsável (e de quem tem `org.manage`) passa a ter essas ferramentas; hoje só o de quem tem `bots.manage` as tem (`server/chief-level.ts`);
- a lista de pessoas e grupos devolvida é só do ramo que quem pediu gerencia;
- o servidor confere a autoridade de quem pediu a cada operação; um bot não faz o que a pessoa não faria;
- aplica na hora com desfazer; **Q773:** dar acesso a uma pessoa pede confirmação.

**Custo em tokens:** hoje as duas ferramentas somam 2.690 bytes no catálogo completo (`list_team_setup` 445, `propose_team_setup` 2.245, medidos no golden `server/drivers/agents-catalog-goldens/full.tools-list.json`). Teto proposto: **mais 800 bytes** no total; quem não gerencia nada não recebe nenhum byte.

### Contexto do grupo escrito pelo agente (Q788)

O contexto é um texto que vai para o prompt de todos os bots do grupo e dos grupos de baixo. Em 14/12 decidiu-se que só pessoas o gravam, porque um bot enganado ou errado poderia plantar ali uma instrução que passaria a valer em todos os turnos dos colegas (`server/section-context.ts:2`).

O agente propõe. Com pessoa na conversa, ela vê o texto inteiro e a diferença para o atual, e confirma; o servidor grava exatamente o que ela viu, só se ela gerencia o grupo. Sem pessoa, só com a classe “Gravar e alterar” do mandato. Toda versão fica na Auditoria e pode ser desfeita. **Risco que sobra:** numa automação com essa classe ninguém lê o texto antes; um conteúdo de fora que engane o bot pode virar instrução dos colegas até alguém perceber.

A alternativa recusada foi manter só pessoas, pela tela.

### Sem pessoa olhando

Uma rotina, webhook ou canal que mexa em grupos nunca abre cartão. Vale o mandato (ADR 0021); **Q771:** pôr e tirar pessoas e bots de grupos só se o mandato incluir a classe “Dar acesso”. Sem mandato (ou enquanto ele não existir): recusa, registro e aviso ao responsável.

### Eventos, erros e invalidação

Cada escrita soma à versão da estrutura, na mesma transação, e publica um evento `org`; o cliente que vê um salto relê `GET /api/org`. Mudança de pessoa, grupo, árvore ou perfil invalida a visibilidade e reabre os streams abertos com as permissões novas. Recusas: `403` (gestão negada), `404` (grupo inexistente ou arquivado), `409` (ciclo, profundidade, limite, grupo não vazio ao arquivar, coordenador fora do grupo).

## Interfaces e UX

A web serve para **ver a estrutura de agentes e configurá-la**: grupos têm tela e ferramenta do agente. A conexão com o agente de outra pessoa é feita só pelo agente (2026-12-13-14).

- **Rotas** `/api/org/*`, todas declaradas no portão: ler (toda pessoa ativa), grupos e responsáveis (`org.manage`), membros, coordenador, contexto e padrões (quem gerencia o grupo); `PUT /api/bots/:id/unit` (gerencia o bot, a origem e o destino).
- **Tela “Grupos”** nas Configurações: árvore, criar, renomear, mover, arquivar, rótulo, nível padrão, responsáveis. **Painel do grupo:** membros, bots, coordenador, contexto, padrões. **Mapa** e barra lateral mostram a árvore e só os bots visíveis.
- **Aviso** ao pôr alguém num grupo com nível “conversar”: “esta pessoa passa a ler os atendimentos que chegam aos bots deste grupo”.
- Estados de vazio, carregando, erro com “Tentar de novo”, limite e grupo não vazio. Teclado completo na árvore; 1440 e 390 px; catálogos `en` e `pt-br`.

## Segurança e operação

Invariantes, cada um com teste: nenhum grupo, responsável ou `org.manage` lê conversa privada ou memória pessoal; nada aqui abre exceção à regra de “vê os dois bots”; nenhum agente grava contexto de grupo sem confirmação da pessoa ou mandato; nenhuma rota de bot checa `bots.manage` fora da função única; nenhum turno sem pessoa abre cartão. Mudanças vão à Auditoria (`org.*`), a troca de grupo de um bot à Atividade, sem conteúdo nem e-mail novo. A nova versão do esquema impede voltar o servidor sem cópia da pasta de dados.

## Verificação e mudança

- Testes de unidade das regras, e2e `server/identity/org.e2e.test.ts` (inclusive grupo só de bots e turno sem pessoa), teste que varre rotas de bot, golden do catálogo, testes DOM das telas e a fixture isolada (`verify-dmz`).
- Charters de Identidade e acesso, Servidor e conversas, Integrações e serviços auxiliares e Interface e desktop; ADR 0014 aceita e itens 2.5 e 3.2 da ADR 0011; `DESIGN.md`.
- Sem migração de dados antigos.

**Aceite:** as jornadas e os três exemplos funcionam; os invariantes têm teste; tela e agente fazem o mesmo; catálogo dentro do teto.
