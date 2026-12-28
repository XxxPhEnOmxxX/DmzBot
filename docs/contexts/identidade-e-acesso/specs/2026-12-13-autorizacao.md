# Spec — Autorização: perfis, permissões e portão das rotas no modo servidor

Mudança 2026-12-12-08 (feature). Grilling: [Q66 a Q77](../../../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md), sobre o [grilling da 07](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md) (Q1 a Q65). Decisões: [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md) e [ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md). Mockups: [mockups/](mockups/2026-12-13-autorizacao/README.md).

## Objetivo e experiência

**Problema.** A 07 deu contas às pessoas, mas só três papéis provisórios. Quem administra uma parte da instalação recebe acesso a tudo, e nenhuma rota diz o que exige.

**O que a 08 entrega:** perfis com permissões selecionáveis, um portão que nega toda rota sem permissão declarada e as páginas Pessoas, Perfis e Auditoria. É a primeira de três entregas ([ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md)).

**Pessoas:**
- **Owner:** tem todas as permissões e é o único fora das regras de delegação.
- **Quem gerencia pessoas ou perfis:** convida, escolhe perfis e monta perfis novos, sempre até o limite do que também pode fazer.
- **Demais pessoas:** veem só o que o perfil permite.

**Jornadas:**
1. **Montar um perfil.** Quem gerencia perfis abre Perfis, duplica Membro, chama de “Financeiro”, marca “Consumo e limites” e salva. O app avisa que o perfil passa a exigir código por e-mail.
2. **Dar um perfil.** Em Pessoas, abre uma pessoa e escolhe “Financeiro”. As sessões dela são encerradas, e ela entra de novo com o código.
3. **Mudar um perfil em uso.** Antes de salvar, o app diz quantas pessoas têm o perfil. A mudança vale na ação seguinte de cada uma.
4. **Investigar.** Quem vê a auditoria filtra por pessoa, tipo e período. Os eventos de acesso e contas não têm exportação (decisão do usuário de 2026-12-13, em [decisions.md](../../../changes/decisions.md)); a Atividade do servidor mantém o CSV dela.

**Resultado observável:**
- Uma pessoa com o perfil “Financeiro” abre Consumo e recebe 403 em qualquer outra rota de administração.
- Uma rota nova sem linha na tabela é negada a todos e faz o teste falhar.
- Sem `DMZ_MODE`, o app funciona como hoje.

## Escopo

**Incluído:**
- Catálogo de 19 permissões em `shared/identity/`.
- Perfis Owner, Administrador e Membro, perfis criados pela empresa e a migração dos papéis da 07.
- Regras de delegação (Q66) e a garantia de que sobra alguém que gerencie pessoas e perfis (Q8.2).
- Tabela de permissões por rota, portão que nega por padrão e catraca.
- Troca das checagens de “é admin?” por permissões.
- Permissões escolhidas em cada token de script (Q60).
- Páginas Pessoas, Perfis e Auditoria, e as demais páginas mostrando só o que a pessoa pode usar.
- Seção 17 do `DESIGN.md` e o charter do contexto.

**Excluído:**
- **Na 2026-12-13-04:** conversas, memória, bots e conexões separados por pessoa, dono de bot e a chave estável da pessoa. **Até lá, quem tem todas as permissões administrativas vê as conversas de todos.**
- **Na 2026-12-13-05:** autoridade de turnos, rotinas e webhooks, fim da confiança `service`, sandbox obrigatório, limites por pessoa e rede dos agentes.
- **Na 2026-12-13-06:** a remoção do código que só serve ao Cloud.
- Mais de um perfil por pessoa, exclusão definitiva de uma pessoa, OIDC e TOTP.

**Restrições:**
- O modo local não muda de comportamento, de arquivos nem de rotas.
- Nenhum pacote npm novo e nenhum serviço novo.
- A implementação começa com a 2026-12-12-19 já na `main`.

## Design

### Catálogo de permissões

Fica em `shared/identity/permissions.ts`, com identificador estável em inglês e textos no catálogo de idiomas. A empresa combina itens, mas não cria itens (Q8.1). Conversar, ver os bots disponíveis e cuidar da própria conta não são permissões: toda pessoa ativa pode.

**Administrativas.** Um perfil com qualquer uma delas exige código por e-mail (Q59).

| Identificador | Nome na tela | O que libera |
| --- | --- | --- |
| `people.manage` | Gerenciar pessoas | Convidar, escolher o perfil, desativar, desbloquear e encerrar sessões |
| `profiles.manage` | Gerenciar perfis | Criar, editar, duplicar e excluir perfis |
| `security.manage` | Segurança do servidor e SMTP | Domínio de convites e servidor de e-mail |
| `audit.view` | Ver auditoria | Página Auditoria, atividade de administração e exportação. De um bot que a pessoa não edita, mostra quem mudou, quando e qual campo; o valor, só do que diz quem acessa o bot, nunca da configuração dele (decisão do usuário de 2026-12-28, [2026-12-28-04](../../../changes/registro/2026-12-28-04.md)) |
| `agents.network` | Gerenciar a rede dos agentes | A que endereços os agentes chegam |
| `providers.manage` | Provedores de IA e chaves | Provedores, modelos, chaves e serviços de voz e imagem |
| `connectors.manage` | Conectores da organização | Apps, servidores MCP, caixas de e-mail e cofres compartilhados |
| `usage.manage` | Consumo e limites | Consumo, custos e tetos |
| `server.manage` | Configurações e backup do servidor | Configurações gerais, atualização, diagnóstico, armazenamento e backup |
| `bots.manage` | Gerenciar bots de todos | Ver, editar e excluir qualquer bot, sem ler conversas nem memória pessoal. O limite que fecha num bot de outra pessoa é um piso: o dono fecha mais, e não abre além dele (decisão do usuário de 2026-12-28, [2026-12-28-04](../../../changes/registro/2026-12-28-04.md)) |
| `bots.trust` | Liberar acesso total e computadores aos bots | Nível de aprovação Total, computadores, pastas e programas que rodam no servidor |

**De uso.**

| Identificador | Nome na tela | O que libera |
| --- | --- | --- |
| `bots.create` | Criar bots | Bots próprios e importar de um pacote. O padrão fechado do administrador vale para eles; na criação, a pessoa pode pedir limites mais fechados que o padrão, nunca mais abertos (decisão do usuário de 2026-12-28, [2026-12-28-04](../../../changes/registro/2026-12-28-04.md)) |
| `content.share` | Compartilhar bots e conversas | Dar acesso ao que é da pessoa |
| `rooms.create` | Criar salas | Salas com vários bots e pessoas |
| `routines.create` | Criar rotinas | Tarefas agendadas |
| `connections.own` | Conectar apps pessoais | Contas da própria pessoa |
| `tokens.create` | Criar tokens de script | Tokens em Minha conta |
| `webhooks.create` | Criar webhooks e API de bot | Endereços que recebem chamadas de fora |
| `publish.create` | Publicar páginas e apps | Conteúdo acessível fora do servidor |

**Quando cada uma passa a valer.** As 19 aparecem no editor desde já, e o perfil guarda a escolha. Sete só têm efeito completo nas entregas seguintes, porque dependem de dono por pessoa ou de agentes limitados:
- na 2026-12-13-04: `bots.create`, `content.share`, `connections.own` e `webhooks.create` para quem não gerencia bots de todos, e a parte “sem ler conversas” de `bots.manage`;
- na 2026-12-13-05: `agents.network` e `publish.create` pedida a um agente.

Até lá, o servidor recusa o que ainda não pode garantir. Como nenhuma instalação vai à internet antes das três entregas, nenhum cliente vê esse intervalo.

**Catálogo que cresce.** Uma permissão acrescentada numa versão futura começa desligada em todos os perfis, menos no Owner. A spec que a criar decide se a migração a liga no Administrador.

### Perfis

- **Cada pessoa tem um perfil** (Q8.3).
- **Owner:** fixo, com todas as permissões. Não aparece para atribuir nem para editar, e só a linha de comando o concede.
- **Administrador e Membro:** de fábrica, editáveis e duplicáveis, mas não excluíveis. O Administrador nasce com as 19. O Membro nasce com as de uso, menos `webhooks.create` e `publish.create`.
- **Perfis da empresa:** até 50, com nome de 1 a 40 caracteres, único sem diferenciar maiúsculas. Duplicar abre o editor preenchido.
- **Código por e-mail:** todo perfil tem a opção “Pedir código ao entrar”. Com alguma permissão administrativa, ela fica ligada e travada. Nos demais, é uma escolha. O Membro nasce com ela desligada.
- **Exceção por pessoa** (“Seguir o perfil”, “Sempre pedir”, “Nunca pedir”): continua como na 07, só para quem tem um perfil sem permissão administrativa.
- **Excluir** exige que ninguém tenha o perfil, contando convidados e desativados. A recusa diz quantas pessoas são.

O interruptor “Pedir código também para membros” sai da página Segurança, porque a regra passa a ser de cada perfil. A migração leva o valor dele para o perfil Membro.

### Regras de delegação

Valem no servidor, dentro da transação que faz a mudança. O owner fica livre das três primeiras.

1. **Conceder.** Uma pessoa só atribui um perfil cujas permissões ela também tem todas. Vale para convite e para troca de perfil.
2. **Agir sobre alguém.** Uma pessoa só muda, desativa, desbloqueia, encerra sessões ou gera link de redefinição de quem não tem nenhuma permissão a mais que ela.
3. **Editar perfil.** Uma pessoa só edita ou exclui um perfil cujas permissões ela tem todas, antes e depois da mudança.
4. **Em si mesma.** Ninguém troca o próprio perfil, a própria exceção de código nem o próprio estado.
5. **Sobra alguém (Q8.2).** O servidor recusa a mudança que deixaria a instalação sem nenhuma pessoa ativa, além do owner, com `people.manage` e `profiles.manage` ao mesmo tempo. Vale para trocar o perfil de alguém, desativar alguém e editar um perfil. Como na 07, a recusa não se aplica quando o owner ativo é a única pessoa ativa que resta, nem quando já não havia ninguém assim antes da mudança.
6. **Owner.** Nenhuma rota o alcança.

Um convite ou link de redefinição pendente só funciona se quem o criou continua ativo e ainda poderia criá-lo. Assim, tirar a permissão de alguém invalida o que a pessoa deixou aberto.

### Efeito das mudanças

| Mudança | Efeito |
| --- | --- |
| Permissões de um perfil | Valem na próxima requisição de cada pessoa. Os streams de eventos abertos dessas pessoas são cortados e reconectam com as permissões novas. |
| Perfil passa a exigir código | Encerra as sessões abertas sem código de quem está nele. Uma pessoa com exceção “Nunca pedir” só é afetada se o perfil ganhou permissão administrativa. |
| Perfil de uma pessoa | Encerra as sessões, os tokens de script, os códigos e os links de redefinição dela (Q27, Q60). |
| Pessoa desativada | Como na 07. Conta, conversas e memória ficam (Q71); as conexões pessoais (apps, chaves e logins MCP), o login do GitHub e as caixas de e-mail da pessoa são apagados (`revoke` em `server/host/team-connections-host.ts`). Rotinas e webhooks pausam a partir da 2026-12-13-05. |

### O principal da requisição

`RequestAuth`, quando vem de uma sessão do modo servidor, ganha:
- `personId`;
- `profile` (id e tipo);
- `permissions` (conjunto já calculado do perfil);
- `credential` (`browser` ou `token`).

As permissões são lidas do banco a cada requisição, como os papéis na 07. Uma pessoa sem perfil, ou com um perfil inexistente, fica sem nenhuma permissão.

**`may(auth, permission)`** é a única pergunta que o código novo faz:
- com `permissions`, responde por elas;
- sem elas (modo local), responde pelo que hoje é `ownerOrAdmin(auth)`.

**Escopos.** O modo servidor continua preenchendo `scopes` para o código ainda não convertido: `client` para todos, e `admin` só para quem tem **todas** as permissões administrativas. O erro possível é negar demais.

### O portão

`server/identity/route-permissions.ts` guarda a tabela. `server/identity/route-gate.ts` decide, e `resolveRequestAuth` o consulta no lugar de `requiredScope()` quando o modo servidor está ligado.

**Uma linha da tabela:** métodos, padrão do caminho e uma regra.

| Regra | Quem passa | Recusa |
| --- | --- | --- |
| `public` | qualquer um; substitui `server/identity/public-routes.ts` para as rotas `/api` | — |
| `account` | sessão de pessoa no navegador ou no app; nunca token de script | 403 |
| `base` | qualquer pessoa autenticada | 401 sem sessão |
| permissão, ou lista “qualquer uma destas” | quem a tem | 403 com o nome da permissão |
| `service` | só a confiança `service` e o token de capacidade, como hoje | 403 |
| `off` | ninguém | 404 com `code: "server_mode"` |
| *(ausente)* | ninguém, nem o owner | 403 com `code: "route_undeclared"` e uma linha de log |

**Regras de leitura:**
- Um caminho e um método casam com uma linha só. A catraca falha quando duas linhas disputam o mesmo par.
- `HEAD` vale como `GET`. Um método não listado é negado.
- A tabela é o mínimo. O handler pode exigir mais, conforme o bot, a conversa ou o campo.
- Uma linha pode ser marcada também como `service`. É assim que a lista `SERVICE_ALLOW` de hoje continua valendo para rotas que pessoas usam, como a leitura de bots.
- Um upgrade de WebSocket passa pelo mesmo portão.
- `/hooks/*` e as páginas fora de `/api` seguem como na 07.

**Como as rotas de hoje se distribuem.** A tabela completa é feita na implementação, rota por rota, com estas regras:

| Área | Regra |
| --- | --- |
| Tudo o que `CLIENT_ALLOW` já abre a um membro: conversas, salas, anexos, busca, caixa de entrada, leitura de bots e modelos, temas próprios, vídeo do navegador do bot | `base`, menos os itens de uso abaixo |
| `identity/me`, `identity/reauth`, sair | `account` |
| Criar token de script | `tokens.create`, só por `account` |
| `identity/people`, `identity/invites` | `people.manage` |
| `identity/profiles` | ler: `people.manage` ou `profiles.manage`; mudar: `profiles.manage` |
| `identity/policy`, `identity/smtp` | `security.manage` |
| `identity/audit`, `admin-activity`, `decisions` | `audit.view` |
| `instances`, `keys`, `media`, `images`, `videos`, `decider`, `opencode`, `live`, `limit-resets`, `plan-usage`, vozes novas | `providers.manage` |
| `connectors`, `mcp/servers`, `network-connectors`, `postiz`, `email`, `logins`, `remote-teammates` | `connectors.manage` |
| `usage`, `usage/caps`, `seats` (também `service`) | `usage.manage` |
| `config`, `workspace-backup`, `updates`, `diagnostics`, `attachment-storage`, `caches`, `settings/custom-domain`, `paused`, `turns/stop`, `bot-defaults`, `org-library`, biblioteca de skills do servidor, `teams/import` e `teams/export` | `server.manage` |
| Configurar e excluir bots; memória e histórico de bots; departamentos; skills de um bot | `bots.manage` |
| `computers`, `local-computer`, computadores e VMs de um bot, `desktop-viewer`, `command-allowlist`, `cli-test` | `bots.trust` |
| `POST /api/bots`, importar pacote de bot | `bots.create` |
| Acesso de um bot, compartilhar conversa | `content.share` |
| `POST /api/groups` | `rooms.create` |
| Criar, editar, rodar e excluir rotina | `routines.create` |
| `team/my-connections`, `github/sign-in`, `own-auth` de provedor | `connections.own` |
| Criar, girar e excluir webhook; `app-triggers`; API de um bot | `webhooks.create` |
| Publicar app ou página, e tirar do ar | `publish.create` |
| `internal/*`, `messages/guarded`, `requests`, `health/engines` | `service` |
| Pareamento, login por código antigo, `cloud*`, `sync`, `shared-computers`, `bot-link`, `bot-moves`, `boat`, `box`, `fleet`, `slack/team`, `team-move-in`, `team/phone*`, `phones`, `usb-phones`, `setup-import` | `off` |

- **Nenhuma rota que hoje exige admin passa para `base`.** Na dúvida entre duas permissões, vale a mais restrita, e a rota sem área clara fica em `server.manage`.
- A tabela registra, em cada linha que muda em relação a `CLIENT_ALLOW`, o motivo.

**Permissões por campo.** Em algumas rotas a permissão depende do que muda:
- **`PATCH /api/bots/:id`:** os campos de aparência continuam em `base`, como hoje. Os demais exigem `bots.manage`. Os de aprovação Total ou Personalizada, computador, pasta, VM e confiança local exigem também `bots.trust`, inclusive quando chegam por um pacote ou um time importado.
- **`/api/config`:** as chaves e os modelos exigem `providers.manage`; os conectores, `connectors.manage`; os tetos, `usage.manage`; o resto, `server.manage`. Um pedido com campos de duas áreas exige as duas. A leitura devolve só as partes que a pessoa pode mudar, além do que `configForAccess` já mostra a todos.
- **Comandos no servidor:** gravar ou testar o executável de um provedor, ou um servidor MCP por comando, exige `bots.trust` além da permissão da área (ADR 0010, item 3).

**Stream de eventos.** O evento com dados de administração vai só para quem tem a permissão da área dele. Os demais recebem a versão que hoje vai para um membro.

**Atividade de administração.** `server/admin-audit-plan.ts` decide o que registrar pela regra da tabela, no modo servidor: toda mudança feita com uma permissão administrativa.

### Tokens de script

- Ao criar, a pessoa escolhe o que o token pode fazer, entre as permissões **de uso** do perfil dela. Nenhuma vem marcada, e sem nenhuma o token só conversa.
- `tokens.create` não pode ir num token.
- O que o token pode, a cada requisição, é a interseção entre a escolha e o perfil atual da pessoa.
- Os tokens que já existem ficam sem nenhuma permissão marcada e passam a só conversar. Quem precisa de mais cria outro.

### Dados: `identity.db` versão 2

Migração aditiva numa transação, na primeira partida:

| Mudança | Conteúdo |
| --- | --- |
| Tabela `profiles` | `id`, `kind` (`owner`, `admin`, `member`, `custom`), `name`, `requires_code`, `created_at`, `updated_at`; um perfil por tipo de fábrica; nome único entre todos |
| Tabela `profile_permissions` | `profile_id`, `permission`; chave dupla |
| Coluna `people.profile_id` | referência a `profiles` |
| Coluna `script_tokens.permissions` | lista, vazia nos tokens existentes |

- **Conversão:** `owner`, `admin` e `member` ganham os perfis de fábrica. `settings.mfa_for_members` vira `requires_code` do Membro, e a linha antiga fica, sem uso.
- **`people.role` continua:** marca só o owner. Para as outras pessoas, a 08 grava `member` e não lê mais o valor. A remoção da coluna é mudança futura.
- **Nome vazio** num perfil de fábrica quer dizer “usar o nome traduzido”.
- **Permissão desconhecida** no banco é ignorada na leitura e preservada na gravação, para que uma volta de versão futura não apague escolhas.
- **Concorrência:** a edição envia o `updatedAt` lido. Se outra pessoa salvou antes, a resposta é 409 `profile_changed`, e nada é gravado.
- **Versão anterior:** a build da 07 recusa o arquivo da versão 2 e diz por quê. Exceção registrada (Q74).
- **Import da 07** (`signIn`, `team-people.json`): grava o perfil de fábrica no lugar do papel.
- **`dmzbot owner create`:** quando troca um owner pendente, devolve o perfil que a pessoa tinha.

### Auditoria e eventos

- **Eventos novos:** `profile.created`, `profile.changed` (com as permissões acrescentadas e retiradas e a regra do código) e `profile.deleted`. `person.changed` passa a registrar o perfil.
- Cada um é gravado na mesma transação que a causa.
- **Aviso aos clientes:** o `broadcast` `{ type: "identity", reason }` da 07 ganha o motivo `profiles`. A interface recarrega `/api/identity/me`, e as páginas aparecem ou somem.

### Destino dos módulos deixados pela ADR 0005

| Módulo | Destino | Mudança |
| --- | --- | --- |
| `server/team-people.ts` | Substituído pelas pessoas do `identity.db` e retirado | 2026-12-13-04 |
| `server/workspace-people.ts` | Absorvido em `server/identity/`, com a pessoa pelo id | 2026-12-13-04 |
| `server/cli-pairing.ts` | Fica em Distribuição e operação, só no modo local | — |
| `server/workspace-backup*`, `server/workspace-banner.ts` | Ficam; exigem `server.manage` | esta |
| `server/team-backup*`, `team-library*`, `team-manifest`, `team-templates` | Ficam; exigem a permissão da tabela | esta |
| `server/team-memory*`, `team-mentions`, `team-presence`, `team-connections`, `team-setup-requests` | Ficam em Servidor e conversas e passam a receber a pessoa do `identity.db` | 2026-12-13-04 |
| `server/team-computers.ts` | Fica; exige `bots.trust` | esta |
| `server/team-move-in`, `team-slack`, `team-tiers`, `team-welcome`, `team-coordination-rules` | Retirados: só servem ao Cloud ou ao Admin dele | 2026-12-13-06 |

## Interfaces e UX

### HTTP

Só no modo servidor. Os tipos ficam em `shared/identity/`, validados por zod.

| Rota | Regra | Notas |
| --- | --- | --- |
| `GET /api/identity/profiles` | `people.manage` ou `profiles.manage` | permissões, regra do código, quantidade de pessoas e se quem pergunta pode editar e atribuir |
| `POST /api/identity/profiles` | `profiles.manage`, sensível | nome, permissões e regra do código |
| `PATCH /api/identity/profiles/:id` | `profiles.manage`, sensível | leva `updatedAt` |
| `DELETE /api/identity/profiles/:id` | `profiles.manage`, sensível | recusa perfil de fábrica ou em uso |
| `GET /api/identity/people` | `people.manage` | `role` sai; entra `profile` e se quem pergunta pode agir |
| `POST /api/identity/invites`, `PATCH /api/identity/people/:id` | `people.manage`, sensível | `profileId` no lugar de `role` |
| `GET /api/identity/me` | `account` | `profile` e `permissions` no lugar de `role` |
| `PATCH /api/identity/policy` | `security.manage`, sensível | só o domínio de convites |
| `GET /api/identity/audit` | `audit.view` | filtros `person`, `type`, `from` e `to`, com o cursor da 07 |
| `GET /api/identity/audit/people` | `audit.view` | id e nome, para o filtro |
| `POST /api/identity/me/tokens` | `tokens.create` | ganha `permissions` |

O catálogo de ações sensíveis ganha `profile.create`, `profile.change` e `profile.delete`.

**Recusas novas**, com frase e chave `serverError.identity.*`:
- faltou permissão;
- perfil com permissão que você não tem;
- pessoa com mais permissões que você;
- perfil em uso;
- nome repetido;
- perfil alterado por outra pessoa;
- não sobraria ninguém para gerenciar pessoas e perfis.

### Telas

Ficam em `src/identity/`, na janela de Configurações (Q38). Aparecem também no modo Simple para quem tem a permissão (Q41). `SettingsContext` ganha `can(permission)`, e `when(ctx)` passa a usá-la no modo servidor.

**Pessoas** (`people.manage`):
- **Lista** (`DataList`): nome, e-mail, perfil, estado e último acesso, com busca a partir de 10 pessoas.
- **Convidar pessoa:** e-mail e perfil. O seletor traz só os perfis que quem convida pode dar.
- **Painel da pessoa:** perfil, exceção de código, quando se aplica, e as ações da 07. A troca de perfil só vale com “Salvar perfil”, e o efeito aparece antes, embaixo do seletor: “Diego sai de todos os dispositivos e entra de novo com código por e-mail.”
- **Quem não pode ser alterado** abre só para leitura, com o motivo numa linha: “Esta pessoa tem permissões que você não tem.”

**Perfis** (`profiles.manage`):
- **Lista:** nome, resumo (“Todas as permissões” ou “7 permissões”), quantidade de pessoas e se pede código. O Owner aparece fixo, sem ação. A ação é “Novo perfil”.
- **Editor:** abre na mesma página, com a volta “Perfis”. Não é um diálogo, porque a lista de permissões é longa.
  - **Nome** e “Pedir código ao entrar”.
  - **Permissões** em quatro grupos: Pessoas e segurança, Servidor, Bots e Uso do dia a dia. Cada linha tem nome, explicação de uma frase e interruptor.
  - Os três primeiros grupos trazem a nota “Exige código por e-mail”. Marcar a primeira permissão administrativa liga e trava o interruptor do código, com o motivo embaixo.
  - **Rodapé fixo** enquanto há mudança: “12 pessoas têm este perfil. A mudança vale na próxima ação delas.”, Cancelar e Salvar.
  - **Bloqueios explicados:** a permissão que quem edita não tem aparece desabilitada, com “Você não tem esta permissão”. Se o perfil já a inclui, ele abre só para leitura. A mudança que trancaria a instalação é recusada com “Alguém além do owner precisa gerenciar pessoas e perfis.”
  - **Duplicar** e **Excluir** ficam no menu do editor. Excluir em uso aparece desabilitado, com a quantidade de pessoas.
  - Sair sem salvar mantém o rascunho enquanto a janela de Configurações está aberta. Não há confirmação.

**Auditoria** (`audit.view`): deixa de ser parte de Dados e vira página.
- **Filtros:** Pessoa, Tipo e Período (7 dias, 30 dias, 12 meses ou intervalo). Os tipos são Entradas e sessões, Pessoas e convites, Perfis, Segurança e e-mail, Tokens e Linha de comando.
- **Lista:** frase legível no lugar do código do evento (“Ana Souza mudou o perfil Financeiro”), data, prefixo do IP e detalhes que se abrem na linha.
- **Sem exportação** dos eventos de acesso e contas (decisão do usuário de 2026-12-13, em [decisions.md](../../../changes/decisions.md)).
- **Atividade do servidor:** a lista que já existe (`ActivitySection`), como segundo grupo.

**Minha conta:** mostra o nome do perfil. Criar token ganha a escolha de permissões.

**Segurança:** perde o interruptor de código para membros.

**Demais páginas e controles:**
- O que a pessoa não pode usar não aparece (Q36). `AdminOnly` e os controles de administração passam a perguntar pela permissão da área.
- Um link direto para uma página sem permissão mostra “Você não tem acesso a esta página.” e a volta para Visão geral.
- Se a permissão some com a página aberta, a próxima resposta 403 ou o aviso do servidor recarrega `/api/identity/me`, e a página dá lugar a essa mensagem.

**Estados:** carregando com espaço reservado, vazio, erro com “Tentar de novo”, salvando, salvo, conflito (“Outra pessoa mudou este perfil. Recarregue para ver.”), só leitura e bloqueado.

**Acessibilidade e conteúdo:**
- cada interruptor tem o nome e a explicação ligados a ele;
- o motivo de um controle desabilitado é texto visível, não dica;
- o rodapé anuncia a contagem uma vez;
- no estreito, cada linha vira um bloco, com alvos de 44 px;
- nomes de 40 caracteres e e-mails longos quebram sem empurrar o controle.

**Mockups (Q37):** Pessoas e o editor de Perfil, em Marinho e Marfim, larga e estreita, em [mockups/2026-12-13-autorizacao/](mockups/2026-12-13-autorizacao/README.md). Na implementação, a galeria `identity-preview.html` cobre todos os estados e gera os screenshots do PR (Q43).

**DESIGN.md §17:** entram as páginas Perfis e Auditoria, o editor dentro da página, a regra do controle bloqueado com motivo visível e a regra de esconder o que a pessoa não pode usar.

## Segurança e operação

- **Negar por padrão em três camadas:** rota sem linha, pessoa sem perfil e checagem não convertida negam.
- **Escalada de privilégio:** as regras de delegação cobrem conceder, editar, redefinir senha e convidar. Há um teste para cada caminho, inclusive os links pendentes de quem perdeu a permissão.
- **Riscos aceitos, escritos na explicação da permissão:**
  - Quem tem `security.manage` pode apontar o e-mail para um servidor próprio e ler códigos e links. Por isso a mudança exige reautenticação e avisa as outras pessoas que gerenciam segurança e o owner, como na 07.
  - Quem tem `bots.trust` pode chegar aos arquivos do servidor até o sandbox virar obrigatório, na 2026-12-13-05. O editor diz “Só para quem administra o servidor.”
- **Recuperação de senha:** quem tem alguma permissão administrativa não recebe link por e-mail. É a regra da 07 para admins, agora pela permissão.
- **Avisos por e-mail** que iam “aos admins” vão para o owner e para quem tem a permissão do assunto: `people.manage` para contas, `security.manage` para SMTP.
- **Logs:** uma recusa do portão registra método, padrão da rota e regra, sem corpo, e-mail nem token.
- **Desempenho:** as permissões vêm na mesma consulta da sessão. A tabela é compilada uma vez, na partida.
- **Falha:** se a migração falha, a transação é desfeita e o servidor não sobe, com o motivo.

## Verificação e mudança

- **TDD** em todas as regras. Testes focados:
  - catálogo, perfis, delegação e “sobra alguém”, com cada caminho de recusa;
  - migração a partir de um `identity.db` da versão 1 com os três papéis, sessões, tokens e owner pendente, e a recusa pela build antiga;
  - tabela: toda rota `/api` do código tem regra, nenhuma linha disputa com outra e nenhuma rota de admin virou `base`;
  - cada regra contra Owner, Administrador, Membro, “só Ver auditoria” e pessoa sem perfil;
  - a lista de arquivos que ainda consultam o escopo `admin`, que só diminui;
  - stream de eventos cortado e reaberto quando o perfil muda;
  - interface: páginas por permissão, editor, bloqueios, conflito e perda de permissão com a página aberta.
- **e2e no modo servidor:** montar um perfil, convidar, entrar, ser recusado fora dele, editar o perfil e ver a mudança valer.
- **Modo local:** os testes de `request-auth`, pareamento e desktop passam sem alteração.
- **Conferência na tela:** Pessoas, Perfis, editor e Auditoria em Marinho e Marfim, larga e estreita, por teclado e nos estados acima. Smoke do modo servidor pelo roteiro de [identity.md](../../../verification/identity.md), atualizado.
- **Gate:** lint, typecheck, build, testes, empacotamento e os checks do CI.
- **ASVS nível 2 (Q21):** a seção de controle de acesso entra em [asvs-l2.md](../asvs-l2.md), com teste ou evidência por item.
- **Documentos na entrega:** charters de Identidade e acesso e de Servidor e conversas, `DESIGN.md` §17, `docs/verification/identity.md` e o registro.
- **Efeitos externos:** nenhum até o PR. Não há serviço, segredo nem dependência nova.
- **Rollout:** não há instalação em funcionamento. Quem testa o modo servidor com um `identity.db` da 07 é migrado na partida e não volta à versão anterior.

**Critérios de aceite:**
1. As 19 permissões podem ser combinadas num perfil, e cada uma abre só o que a tabela diz.
2. Ninguém além do owner concede, edita ou alcança mais do que tem.
3. Nenhuma rota `/api` responde no modo servidor sem regra declarada.
4. Sempre sobra alguém além do owner que gerencie pessoas e perfis, com a exceção da 07.
5. A mudança de um perfil vale na requisição seguinte, inclusive no stream aberto.
6. O modo local passa nos mesmos testes de antes.

## Decisões desta spec

Vão além do grilling e são aprovadas com esta spec:
1. Programas que rodam no servidor exigem também `bots.trust`.
2. O código por e-mail passa a ser regra de cada perfil, e o interruptor da página Segurança sai.
3. O token de script nasce sem nenhuma permissão marcada.
4. Os eventos de acesso e contas não são exportados. A aprovação da spec previa um CSV registrado; a decisão do usuário de 2026-12-13, em [decisions.md](../../../changes/decisions.md), o retirou. O CSV da Atividade do servidor continua.
5. As 19 permissões aparecem no editor desde esta entrega, inclusive as que só têm efeito completo nas próximas duas.
6. Um perfil aberto por quem não tem todas as permissões dele fica só para leitura.
7. O editor de perfil abre na própria página, e não num diálogo.
