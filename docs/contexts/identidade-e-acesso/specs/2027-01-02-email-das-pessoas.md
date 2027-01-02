# 2027-01-01-02 — O e-mail das pessoas vai só a quem as administra

**Situação:** aprovada pelo usuário em 2027-01-02.

[Preparo](../../../../.superpowers/sdd/2027-01-01-02-email-no-diretorio/preparo.md), conferido no código em 2027-01-02. Já decidido em 2026-12-31: o e-mail vai a quem tem `people.manage` e à própria pessoa, e a web usa a chave.

## Decisão do usuário

Vale a recomendação das duas. **Citação** (2027-01-02): “Todas recomendações, tem mais alguma coisa pra ser ajustar nas mudanças ?”.

1. **Todas as saídas ou só a lista de pessoas?** Recomendado: todas as da tabela, senão o e-mail continua saindo por outro caminho.
2. **O bot também deixa de receber o e-mail dos membros do grupo?** Recomendado: sim, quando a pessoa por quem ele age não tem `people.manage`.

Não há dependência nova, exclusão de dados, segredo, gasto nem gravação externa.

## Objetivo e experiência

Hoje toda pessoa conectada recebe o e-mail de todos os ativos. Depois, quem não administra pessoas vê o nome, e só o próprio e-mail. Muda à vista:

- some a linha do e-mail em “Responde a”, no acesso por pessoa, nos operadores e em “adicionar pessoa ao grupo”; a busca nessas listas passa a ser só por nome;
- homônimos ficam iguais para quem não administra;
- quem não escolheu nome continua aparecendo com o começo do e-mail (`nameFromEmail`). Fica assim: trocar por outro texto deixaria a pessoa irreconhecível.

## Design

### Saídas

| Saída | Hoje | Depois |
| --- | --- | --- |
| `GET /api/team/people` (`server/routes/team-owners.ts`) | e-mail de todos | `{ key, name, email?, here, managesBots? }`; `email` só com `people.manage` ou na própria linha |
| quadros `team.presence` e `thread.presence` (`server/host/team-presence-host.ts`) | nomeiam pelo e-mail | nomeiam pela chave |
| `GET …/tasks/:thread/owners` e o responsável da conversa (`server/routes/channels.ts`, `server/host/team-owners.ts`) | `{ email, name }` | `{ key, name }`; grava pela chave |
| `GET /api/org`, `candidates` (`server/host/org-host.ts`) | e-mail a quem gerencia um grupo | `email` só com `people.manage` |
| catálogo de grupos do bot (`orgCatalog`, `server/routes/internal-org.ts`) | e-mail dos membros vai ao modelo | só se a pessoa do turno tem `people.manage`; o bot usa o id |
| caixa pessoal e avisos (`server/host/person-inbox.ts`, `team-messages.ts`): `fromEmail`, `from.email`, `relay.email` | e-mail de quem escreveu | a chave de quem escreveu (`person`) |
| quem pôs a conexão (`provenance`, `server/host/connection-health-host.ts`) | `addedBy { email, name }`, sem uso na web | só `name` |
| convite de mensageiro (`server/identity/messenger-people.ts`, dois pontos) | e-mail de quem convidou sem nome | o nome do diretório |

Ficam como estão, porque quem lê administra ou é a própria pessoa: `/api/identity/people`, Atividade (`audit.view`), e-mails que o servidor envia a administradores e `/api/identity/me`.

Escrever um e-mail que a pessoa já conhece continua valendo para convidar, ligar agentes e pôr alguém num grupo. A resposta não devolve o endereço.

### Identidade na web

`/api/identity/me` passa a trazer `person.key`. `TeamPerson` tem `key` obrigatória e `email?`. Toda comparação, chave de lista, id de menção e filtro que usa e-mail passa a usar `personId(person)`, que devolve a chave. Aviso antigo, gravado só com e-mail, aparece pelo nome.

### Página aberta durante a troca de versão

Quadro com nome desconhecido já recarrega a lista. A recarga passa a acontecer no máximo uma vez a cada 10 segundos, para não virar laço.

## Dados

Nenhuma tabela, migração ou exclusão. Responsável de conversa já é guardado pela chave. Item antigo da caixa guarda o e-mail em disco e deixa de enviá-lo à tela; o cartão antigo na conversa continua como foi gravado, e quem o lê já o recebeu.

## Segurança e operação

Reduz exposição de dado pessoal. A permissão é lida a cada pedido, então perder `people.manage` corta na leitura seguinte. Passa por revisão de segurança.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 Ninguém sem `people.manage` recebe e-mail alheio | A1 um membro, um responsável de setor e quem só tem `bots.manage` leem as rotas e quadros da tabela, e nenhum corpo traz o e-mail de outra pessoa |
| R2 Quem administra e a própria pessoa continuam vendo | A2 a lista completa com `people.manage`; o próprio e-mail para todos |
| R3 Nada se perde na web | A3 sem e-mail na lista: “você” marcado, colegas distintos nas menções, presença certa, responsável gravado e dono do bot novo certo |
| R4 O bot age pelo id | A4 sem `people.manage`, o catálogo não traz e-mail, e adicionar pelo id ou por um e-mail escrito pela pessoa funciona |
| R5 Recarga sem laço | A5 dez quadros desconhecidos seguidos causam uma recarga |

## Emendas

Charter de Identidade e acesso: o diretório dá o e-mail só a quem administra pessoas. ADRs: nenhuma.
