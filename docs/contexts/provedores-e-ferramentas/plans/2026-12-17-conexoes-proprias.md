# Conexões próprias da pessoa no modo servidor (2026-12-17-21)

Só o plano; o código espera aprovação ([decisão](../../../changes/decisions.md#planos-de-paridade)). Causas lidas no código; nada testado nem tentado com conta real.

## Achado que define o tamanho

O código de conexão por pessoa já existe, herdado do time do Cloud, e está desligado porque `server/index.ts:1228` cria o host com `team: null`: instalação por pessoa (`server/team-connections.ts`), uso só na conversa privada e nova conferência a cada chamada (`server/host/team-connections-host.ts`, `server/host/acting-person.ts`), rotas (`server/routes/team-connections.ts`), tela (`src/components/MemberApps.tsx`). O trabalho é ligar isso no servidor e fechar o que as regras de hoje não cobrem.

## O que a pessoa fazia no modo local

| Uso | Onde | Volta em |
| --- | --- | --- |
| Conectar, ver e desconectar apps | `server/routes/connectors.ts:59-126` | PR 1 |
| Usar os apps em conversas | pontes em `server/index.ts:7520,9364`; relé em `:13769-13929` | PR 1 |
| Cartão de conexão na conversa | `server/host/connector-cards.ts:26` | PR 1 |
| Código de login lido do próprio e-mail | `server/host/login-mail-codes.ts:66` | PR 1 |
| Servidor MCP com login ou chave própria (inclui Postiz) | `server/routes/team-connections.ts:3-9`; `src/components/PostizCard.tsx` | PR 2 |
| Rotinas que leem os apps | `server/host/proactive.ts`; `server/host/routine-checks.ts`; regra em `server/host/own-routine.ts` | PR 3 (feito) |
| Resumo do dia com e-mail e agenda | `server/host/brief.ts`; `server/host/person-briefs.ts` | PR 3 (feito) |
| GitHub próprio no git dos bots | `server/routes/github-sign-in.ts:23` | PR 4 |

**Gatilhos de evento de app não são perda:** não há serviço de eventos ligado, também no modo local (`server/app-trigger-host.ts:1-2`). Webhooks não usam conta de app e ficam fora.

Defeito provável no GitHub, a confirmar no PR 4: a tela grava o login como `owner` (`github-sign-in.ts:23-25`, `team: false`), mas o git de uma conversa privada procura o da pessoa (`server/host/cloud-team-host.ts:62`).

## Quem guarda a credencial

- **Apps:** os tokens ficam na Composio. O servidor guarda a chave de projeto da empresa e, por pessoa, um id de usuário da Composio e a sessão, em `DATA_DIR/people-connections/` (0600).
- **MCP:** token ou chave da pessoa no disco do servidor, na mesma pasta; nunca são lidos de volta pela tela.
- O vínculo é a chave `p_` do `identity.db` (ADR 0011 §1). O id na Composio é um resumo de id da instalação e chave; nunca o e-mail (Q270).
- O processo do bot recebe só a ponte do relé com capacidade do turno (ADR 0012 §4). A caixa não pode montar `people-connections/`: o PR 1 prova isso.
- **Limite honesto:** quem controla a conta Composio da empresa (painel e chave de projeto) alcança as conexões de todos, por fora do DmzBot. "O administrador não vê" vale dentro do produto. A tela diz isso a quem conecta.

| Acontecimento | Efeito proposto |
| --- | --- |
| Desconectar | remove a conta na Composio; o turno em curso é recusado na chamada seguinte |
| Sair da sessão | a conexão fica, como hoje o app segue conectado |
| Desativada | nada roda por ela (ADR 0012 §1.3 e §6); a conexão é revogada na Composio (pergunta 3) |
| Reativada | conecta de novo |
| Composio fora do ar na revogação | a remoção fica pendente e é repetida na subida (`finishRemovals`) |

## Quando o bot usa a conexão

Já decidido:

- só em turno que age pela própria pessoa e em conversa privada dela (Q268; ADR 0011 §2 e §3);
- trabalho pedido em sala pelo dono da conexão é repassado à conversa privada dele, e a sala recebe só a linha de onde está o resultado (`acting-person.ts`);
- outra pessoa escreveu ou respondeu um cartão no turno: deixa de valer;
- webhook, API do bot, runtime externo, rotina de sala e bot agindo sozinho: nunca;
- a pessoa concede a conexão aos bots que usa (Q267), e nada vale sem concessão (Q263);
- desativada ou sem acesso ao bot: nada (ADR 0012 §1.3).

Decidido pela linha da 17-21 ("conversas, rotinas e resumo do dia"), com condição proposta: **rotina da própria pessoa**, nascida numa conversa privada dela (ADR 0011 §2.1), rodando como quem a criou (14-28, tarefa 10). O PR 3 abriu só esse caso (`#rotinas-com-a-conta-da-pessoa`): a rotina feita na tela, que roda na conversa privada do autor, e o trabalho que ela repassa a bots só dele usam as conexões dele; a nascida em sala ou chat compartilhado, a de bot compartilhado, webhook, API e o "Executar agora" de outra pessoa não usam as de ninguém. Quem usa é `connectionPerson` (`acting-person.ts`); `requester` segue sendo quem pediu, para memória, "sobre mim" e perguntas. No servidor, e-mail, agenda e Outlook nunca saem da conta da empresa.

Em aberto: bot de outra pessoa (pergunta 1) e e-mail e agenda conectados pela empresa (pergunta 2).

Risco do bot de outra pessoa: o dono escreve as instruções e os servidores MCP do bot, que podem mandar o que o bot leu para fora. O envio segue pedindo aprovação à pessoa da conversa; um MCP do dono pode receber dados sem esse cartão.

## O que os outros não veem nem usam

| Quem | Não pode | Teste |
| --- | --- | --- |
| Outra pessoa | listar, conectar, desconectar ou usar | duas pessoas, mesmo bot: a segunda não lista nem recebe a ponte; chamada do relé com a capacidade dela é recusada |
| Administrador e Owner | idem, e ver estado por pessoa | todas as permissões: 404 ou lista só própria; `connection-health` não traz pessoa |
| Dono do bot | usar no próprio turno ou ler o resultado | dono não abre a conversa privada da outra; turno dele não monta a ponte dela |
| Sala | receber o que veio do app | pedido em sala: a sala só tem a linha do repasse |
| Rotina alheia, webhook, API | usar | cada origem é recusada no relé |
| Memória | levar para camada comum | depois do turno, camada do bot e da sala sem o conteúdo (ADR 0011 §2.3) |
| Resumo, aviso e Auditoria | levar conteúdo a terceiro | notificação só à pessoa; linha da Auditoria sem argumentos nem resposta |
| Arquivos e navegador | herdar anexo ou login feito com o código dela | anexo baixado fica na área da conversa; o perfil do navegador logado não serve a outra |

A última linha e a Auditoria não foram conferidas no código: o teste vem vermelho primeiro, e se falhar entra no PR.

## O que a empresa configura

- Chave de projeto da Composio, por quem tem `connectors.manage` (`docs/composio.md`). Chave pessoal (`uak_`) com escopo não comprovado não serve (`server/composio-session.ts:88`).
- Sem chave: "Minhas conexões" diz que um administrador precisa configurar, e o cartão na conversa diz o mesmo; nada é tentado por outro caminho.
- Login MCP precisa de `DMZ_PUBLIC_URL` no retorno (`/mcp-oauth/callback`; hoje `publicOrigin: null` em `index.ts:11700`).
- GitHub usa o que o servidor já tem, sem Composio.

## O que a 13-12 aproveita e o que refaz

- **Aproveita:** instalação por pessoa, id na Composio, relé com conferência por chamada, tela "Minhas conexões", concessão pessoa→bot, liberação de `connections.own`.
- **Refaz:** a concessão sai do arquivo e vai para o `identity.db` (Q264); os apps da empresa ganham concessão negada por padrão (12a); a marca "app da empresa ou de cada um" (`team-connection-scopes.json`) dá lugar ao catálogo.
- **Q270:** sem a 13-11, o id da instalação é sorteado uma vez e gravado no servidor. A 13-12 o mantém, para ninguém reconectar; emenda a Q270 (pergunta 4).

## Divisão em PRs

| PR | Entrega | Tamanho |
| --- | --- | --- |
| 1 | Host ligado por pessoa; papéis do time trocados por `connectors.manage`; textos sem "Cloud"; "Minhas conexões"; concessão por bot; `connections.own` sem o desconto (`shared/identity/permissions.ts:61`, só ele; `webhooks.create` fica); cartões e código por e-mail; revogação na desativação (`server/identity/people.ts:133`) | G |
| 2 | MCP pessoal: login, chave e retorno público | M |
| 3 | Rotina própria e resumo do dia com a conexão da pessoa | M |
| 4 | GitHub da pessoa; `/api/github/sign-in` para quem tem `connections.own` | P |

Cada PR: teste vermelho com duas pessoas, textos em en e pt-br, revisão de segurança. Sem dependência nem migração. `/api/instances/:id/own-auth/*` continua fora (Q367): com a liberação, segue respondendo 404.

Arquivos principais: `server/host/team-connections-host.ts`, `server/team-connections.ts`, `server/routes/team-connections.ts`, `server/host/acting-person.ts`, `server/identity/route-permissions.ts`, ligação em `server/index.ts`, `MemberApps.tsx`, `PluginsPanel.tsx`, locales.

## Dependências

- **14-28:** tarefa 10 (rotina com autor) antes do PR 3. Os PRs 1, 2 e 4 não esperam. A caixa e o broker obrigatórios da 14-28 reforçam o isolamento; até lá, o teste da caixa no PR 1 é a garantia.
- **17-16 (A):** antes do PR 3. **13-11:** não (pergunta 4). **16-15 e 17-13:** nenhuma. **exec-permissoes:** `route-permissions.ts`.

## Riscos

- Código escrito para o Cloud pode ter premissas de time (papéis, `roster`, links); cada uma vira teste.
- Falha de isolamento expõe e-mail de alguém: o PR 1 não entra sem a tabela de testes acima verde.
- Rotina sem a pessoa presente envia com o nível de aprovação dela; acesso total envia sem perguntar, como no modo local.
- Nada provado com a Composio real; a verificação do usuário com duas contas é parte do aceite.

Tamanho total: **G**.

## Perguntas

1. Sua conexão serve em bot de outra pessoa? Recomendo: nos seus bots e no seu DmzBot, ligada por padrão; em bot alheio, só depois de você liberar aquele bot, com aviso de que o dono o configura. Muda: um passo a mais na primeira vez, e nenhum bot alheio lê seu e-mail sem você saber.
2. Gmail, Outlook e agenda podem ser conectados pela empresa, para todos? Recomendo não: são sempre de cada pessoa. Muda: caixa compartilhada (suporte, por exemplo) só volta com o catálogo da 13-12.
3. Ao desativar uma pessoa, revogar as conexões dela? Recomendo sim. Muda: a empresa não guarda acesso ao e-mail de quem saiu; quem voltar conecta de novo.
4. Usar um id próprio da instalação em vez do id da raiz da 13-11 (Q270)? Recomendo sim. Muda: as conexões não esperam a 13-11 e não precisam ser refeitas depois.
