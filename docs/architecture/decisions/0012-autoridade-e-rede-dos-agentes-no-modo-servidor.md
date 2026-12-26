# ADR 0012 — Autoridade e rede dos agentes no modo servidor: interseção no turno, nenhum loopback confiável, caixa e broker obrigatórios

> **Emendada pela [ADR 0024](0024-provedores-por-declaracao-e-caixa-obrigatoria.md)** (2026-12-24, Q710), itens 3.1 e 3.2: a caixa é obrigatória por padrão, o servidor liga mesmo onde ela falha e não roda agente com programa próprio. Vale quando a 2026-12-14-27 for entregue.

> **Emendada pela [ADR 0023](0023-ligacoes-entre-agentes.md)** (2026-12-24, mudança 2026-12-13-14): o item 1 ganha, por ligação entre agentes, o modo em que quem atende age com o que o dono do destino liberou, nunca além do que ele pode. Vale quando a mudança for entregue.

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): no Windows e no macOS não há cliente desktop: a pessoa usa a interface web de um servidor que roda em Linux com a caixa. O texto original fica onde é história.

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): o item 3.2 (“o app local continua funcionando em todos eles”). O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

> **Emendada em 2026-12-18** (mudanças 2026-12-17-44, 2026-12-17-49 e 2026-12-17-54): o item 5.1 ganha duas exceções por endereço exato e a prévia do bot na própria caixa (itens 5.5 a 5.8). Origem: [endereços internos liberados](../../changes/decisions.md#enderecos-internos-liberados) e [prévia do bot](../../changes/decisions.md#previa-do-bot).

> **Emendada pela [ADR 0025](0025-catalogo-de-recursos-e-enderecos-internos.md)** (2026-12-24, mudança 2026-12-13-12), itens 5.5 e 5.6: a lista ganha as finalidades **Servidores MCP** (`mcp`: os servidores MCP por endereço que a empresa configurou, menos o `postiz` do cartão, cada um só no endereço configurado, com a chave da empresa ou a de cada pessoa, nas buscas do servidor e no broker) e **Consultas de canais** (`poll`: a sondagem de um canal, por chamada `http` ou script, nunca uma rotina). Cada finalidade aceita `http` e `https`, e nenhuma abre porta de banco. Uma finalidade não vale para outra.

> **Emendada pela [ADR 0031](0031-enderecos-internos-na-carga-de-dados.md)** (2026-12-25, mudança 2026-12-23-06), itens 5.1, 5.3, 5.5 e 5.6: a carga de dados alcança o endereço liberado para dados e obedece à política de rede.

> **Emendada pela [ADR 0021](0021-mandato-das-automacoes.md)** (2026-12-24, Q787): o item 1.6 ganha uma exceção para o que roda sozinho no agente pessoal da própria pessoa, que autoriza por mandato o que ela mesma pode fazer. Vale quando a 2026-12-14-28 for entregue.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-14 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-05; base para 2026-12-13-06, 2026-12-13-10, 2026-12-13-13, 2026-12-13-14 e 2026-12-12-09 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md), Q103 a Q105, Q108 e Q110 a Q125, sobre Q62, Q63 e C1 do [grilling da 07](../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md) |
| Spec e plano | [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-13-autoridade-dos-agentes.md) · [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) |
| Complementa | [ADR 0005](0005-identidade-e-acesso-e-cliente-servidor.md) (itens de sandbox, broker e rede), [ADR 0010](0010-portao-de-permissoes-por-rota.md) (item 1.1, a terceira das três entregas) e [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) (a chave da pessoa e a audiência, que a autoridade do turno usa) |

## Contexto e problema

A ADR 0005 promete um servidor compartilhado em que cada pessoa age com as próprias permissões. A ADR 0010 fechou as rotas das pessoas e deixou para esta mudança o que os agentes alcançam. A ADR 0011 separou os dados por pessoa e deixou o loopback e a confiança `service` para esta. Fatos levantados em 2026-12-13, na `main` em `8ccdd19f7a`, e confirmados no código da 04:

- Um agente age com a configuração do bot, e não com as permissões de uma pessoa. Quem não pode publicar uma página publica pedindo ao bot.
- O shell do bot é chamador `service` do loopback. Sem sessão, ele lê conversas, anexos e a abertura de conversas em qualquer bot (`SERVICE_ALLOW` em `server/request-auth.ts`, `/api/internal/*` com a regra `service` em `server/identity/route-permissions.ts`).
- A caixa Linux (`server/bot-box/`) e o broker de credenciais são opcionais. As chaves de provedor chegam ao ambiente dos processos do bot, e o login por assinatura fica montado e legível.
- O broker cobre as chaves da Anthropic, da OpenAI e do Gemini, os cabeçalhos de MCP por URL e o GitHub. Não cobre provedores sem endereço base, e não conhece pessoa nem mede gasto.
- A internet dos agentes não tem política. Rotinas e webhooks não registram quem os criou.
- A chave de API que “age como o dono” está disponível num servidor recém-instalado, porque `oneOwner` lê só `config.signIn`, que o `identity.db` não atualiza.

Hipótese, verificada na primeira tarefa do plano: nem todo driver declara hoje como a instância se autentica, e o inventário dirá quais provam chave via broker.

## Decisão

Vale só no modo servidor (`DMZ_MODE=server`). O modo local não muda.

### 1. Autoridade do turno

1. Cada turno tem quem pediu (`actor`), gravado no início, a partir dos registros do servidor e nunca do texto do modelo: a pessoa que enviou a mensagem; o `createdBy` da rotina ou do webhook; quem pediu no turno de origem, no repasse entre bots. Em qualquer outro caso, ninguém.
2. A cada chamada interna, o conjunto efetivo é a interseção de três conjuntos: **permissões de quem pediu ∩ permissões do dono do bot ∩ o que a configuração do bot permite**. Os dois primeiros são lidos do `identity.db` a cada chamada, e uma permissão tirada no meio do turno vale na chamada seguinte.
3. Negar quando falta informação: sem `actor`, sem dono resolvido ou com a pessoa desativada, o conjunto é vazio e só passam as rotas que usam o que conversar já permite (`chat`). Um bot sem dono tem as permissões de uso do catálogo.
4. Nenhuma autoridade cresce ao longo de uma cadeia. O turno filho de um repasse é a origem ∩ o dono do bot de destino ∩ a configuração do bot de destino, e roda no menor nível de aprovação entre o dele e o da origem.
5. O token da capacidade continua estável por bot, conversa e concessões; o registro do turno guarda a chave da pessoa, não as permissões. O token permanente de um runtime externo só o identifica: a autoridade vem do turno que ele executa.
6. Quem não tem `bots.trust` no conjunto efetivo roda em “perguntar”, mesmo num bot em Full, e as concessões lembradas do bot não valem para ele.
7. Quando falta a permissão, a ferramenta recusa com o motivo; a pessoa vê o aviso; a Auditoria registra a recusa sem o conteúdo da conversa, com as repetições do mesmo turno numa linha só.

### 2. Nenhum loopback confiável

1. A regra `turn` substitui `service` na tabela de rotas do modo servidor. Cada rota de `/api/internal/*` declara a permissão que exige, ou `chat`. Uma rota sem declaração é negada, e uma catraca falha quando ela surge.
2. O portão `turn` aceita só um bearer que resolve para uma capacidade viva. A origem da conexão não conta, e nenhuma sessão de pessoa passa por ele.
3. No modo servidor, `loopbackTrust()` não devolve confiança nenhuma. Uma requisição de loopback sem sessão e sem bearer vale como anônima, e só as rotas públicas respondem. `SERVICE_ALLOW` e a confiança `service` existem só no modo local.
4. O atalho do token de dono do CLI em `/api/auth/pairing` deixa de existir no modo servidor. A chave de API que “age como o dono” fica desligada. As rotas do Cloud (`guarded`, `requests`, `interrupt`) e os conectores de rede ficam `off`.
5. `GET /api/health/engines` passa a ser público e devolve só a contagem, de modo que os scripts de atualização seguem sem credencial. A decisão da revisão de 2026-12-14 substitui o token de script da Q121.

### 3. Caixa e broker obrigatórios, só em Linux

1. O servidor não abre a porta sem as quatro condições: plataforma Linux; a detecção da caixa a liga e o autoteste passa; a caixa está em `required` (o modo servidor assume `DMZ_BOT_BOX=required` e recusa `0`, `off` e `--no-sandbox`); o broker abre. A primeira que falha encerra a partida com o motivo.
2. Daí decorre que Windows, macOS, Node sem caixa e Podman sem caixa não sobem no modo servidor. Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.1 e §3.3): não há app local nem modo local; no Windows e no macOS o desktop era só cliente (retirado no passo 6 da 2026-12-14-26; hoje só a interface web) de um servidor que roda em Linux com a caixa, e o desenvolvimento no Windows usa o gancho de build de teste do item 3.4, a partir da 2026-12-14-28. (Antes: o app local continuava funcionando em todos eles.)
3. Todo processo de bot passa pela caixa. Os provedores por API, que rodam no processo do servidor, ficam como estão, e só os MCP deles vão para a caixa. Uma caixa que cai faz cada novo processo ser recusado, nunca solto.
4. Um gancho que só existe em build de teste injeta caixa e broker falsos, para a fixture e os e2e do modo servidor. Um build de release o recusa.

### 4. Credenciais dos agentes: só chave de API pelo broker

1. Nenhum processo de bot recebe uma credencial que não seja o token do broker, nem lê um arquivo de login. Isso vale no plano do processo, mesmo que a declaração do driver erre, e um teste-catraca o prova com valores de teste em todo lugar onde uma credencial poderia estar.
2. Cada driver declara como a instância se autentica: sem credencial, chave coberta pelo broker, chave que o broker não cobre ou login por assinatura. **Sem declaração, a instância é recusada por padrão.**
3. O servidor recusa usar as instâncias com chave que o broker não cobre e as de login por assinatura, mostra o motivo na própria instância e sobe sem elas. Cada provedor volta quando o broker passar a cobri-lo, em mudança própria. Ficam recusados o Grok Build e a ponte de token do Codex.
4. `identity.db`, sessões, `config.json`, `workspace-credentials.json`, `external-runtimes.json` e backups não estão em nenhum caminho montado na caixa, nem numa pasta pai montada.

### 5. Rede dos agentes

1. Um agente nunca alcança loopback, rede privada, link-local, metadados de nuvem ou endereço reservado, no egress-gate da caixa, no gate do navegador e nas URLs que o servidor busca por pedido de conteúdo de fora. Nenhuma política abre um bloqueio fixo; só os itens 5.5 a 5.8 abrem, e só o que descrevem.
2. A política “Acesso à internet dos agentes” tem dois modos, **Livre** (padrão, com registro dos destinos por 90 dias) e **Só destinos permitidos**, e exige `agents.network`. A lista por bot só restringe, e uma lista nunca amplia.
3. A política vale para o que o agente faz. As buscas do servidor têm só os bloqueios fixos.
4. A mudança da política e cada negação vão para a Auditoria, no grupo novo `agents`.
5. Quem tem `agents.network` pode liberar um **endereço exato** (esquema, host e porta), sem faixa nem curinga, em uma de duas listas, ambas vazias no começo. Cada inclusão, troca e retirada vai para a Auditoria, no grupo `agents`. Ao salvar, o servidor resolve o nome e grava os endereços IP; a cada conexão e a cada redirecionamento, todos os endereços resolvidos têm de estar entre os gravados, senão a conexão é recusada até alguém salvar a entrada de novo. A lista é lida a cada conexão.
   - **Aplicativos:** vale só para a entrada `postiz` que o cartão do administrador gerencia, com o login ou a chave de quem for, no endereço configurado nela, nas buscas do servidor e no broker. Nunca vale para outro servidor MCP, inclusive o próprio de uma pessoa no mesmo endereço, nem para o navegador, o e-mail ou o vídeo.
   - **Sites para o navegador dos bots:** vale só no portão do navegador. O portão é SOCKS e vê host e porta, não o esquema; o esquema da entrada só é conferido em Aplicativos.
6. A exceção abre apenas as classes rede privada, loopback e própria máquina. Nunca se liberam: metadados de nuvem, link-local, endereços reservados, `fdaa::/16` (a rede privada de outros clientes do Fly), as portas do próprio DmzBot e as portas 2375, 2376 (Docker), 5432, 3306, 6379, 27017, 9200 (bancos de dados) e 2019 (Caddy). Um banco em porta incomum não se detecta; a proteção é o endereço exato.
7. O egress-gate da caixa (o shell do bot) não recebe exceção nenhuma.
8. **Prévia do bot** (2026-12-17-54): no portão do navegador, `localhost:porta` alcança a caixa do próprio bot, pela conversa do turno ou do visor de quem tem o controle, por um canal interno. Nunca alcança o servidor nem a internet, não abre porta no host, só vale para as portas 1024 a 65535 menos as que a caixa usa, e fica de fora do navegador dividido entre bots e do OpenCode usado por várias pessoas. Uma entrada da lista de Sites do mesmo `localhost:porta` vale mais que a prévia.

### 6. Rotinas e webhooks têm autor

Rotinas e webhooks gravam `createdBy` (a chave `p_` da ADR 0011) e rodam com a autoridade dele. Um item sem autor nasce pausado. Pausam também quando o autor é desativado ou perde a permissão da área, e voltam sozinhos quando o mesmo autor volta a poder. Reativar um item pausado é assumi-lo.

## Alternativas

- **Dar ao turno a autoridade da pessoa só.** Mais simples, mas ignora o dono do bot e a configuração do bot: o bot de um Administrador faria, para um Membro, o que o Membro não pode.
- **Gravar as permissões no token ao abrir o turno.** Mantém o motor aquecido, mas uma permissão tirada no meio do turno só valeria no turno seguinte. Recusada pela Q117.
- **Manter o loopback confiável e filtrar por rota.** Uma lista de rotas permitidas ao `service` continua dando a qualquer shell de bot, mesmo fora da caixa, as rotas da lista, sem pessoa. Contradiz a C1 da 07.
- **Caixa opcional no modo servidor, com aviso.** Deixaria o shell do bot ler `identity.db` e as chaves. Contradiz a Q62.
- **Servidor em Windows e macOS, sem caixa.** Recusada pela Q62: sem a caixa não há como separar as pessoas que usam o mesmo servidor.
- **Aceitar login por assinatura na caixa.** O arquivo de login é legível pelo shell do bot, e a conta é de uma pessoa usada por todas. Recusada pela Q115.
- **Uma lista única de endereços liberados.** Abriria o Postiz a qualquer página e a qualquer conector. Recusada na decisão de 2026-12-17.
- **Publicar o Postiz num endereço público com login, sem exceção.** Continua possível, mas obriga a expor um serviço interno.
- **Política de rede só por lista, sem modo Livre.** Quebraria os bots de quem ainda não sabe o que precisa alcançar. O modo Livre registra os destinos para que a lista possa ser feita depois.
- **Migrar rotinas e webhooks sem autor para o dono do bot.** Daria a um item antigo a autoridade de quem nunca o pediu. Como não há instalação no modo servidor (Q122), nasce pausado e alguém o assume.

## Consequências

- **Benefícios:** a autoridade de um agente é verificável por teste e nunca excede a de uma pessoa; o shell de um bot que escape da caixa só chama o servidor com o bearer do próprio turno; nenhuma credencial de provedor chega a um processo de bot; o gasto e a rede dos agentes deixam de ser invisíveis.
- **Custos:**
  - uma tabela de permissões para as 106 rotas internas, mantida a cada rota nova;
  - o modo servidor deixa de rodar fora de Linux com a caixa, o que inclui a máquina de quem só queria testar;
  - provedores com chave que o broker não cobre e todo login por assinatura ficam indisponíveis no servidor até mudanças próprias.
- **Riscos:**
  - O token do broker vale à vontade para o shell do próprio bot até o fim do processo ou do turno. O limite por pessoa é da 2026-12-14-02.
  - Uma recusa acumulada no turno se perde se o processo morrer antes de gravar a linha.
  - No modo Livre, um agente alcança qualquer endereço público.
  - Uma página pública aberta no navegador de um bot pode mandar requisições a um site liberado na lista de Sites (CSRF). O usuário aceitou o risco em 2026-12-17.
  - Um bot induzido pode agir no site liberado; uma entrada em loopback fica aberta a quem ocupar a porta depois; um site https de CA interna é recusado sem `NODE_EXTRA_CA_CERTS`.
  - O conteúdo de fora que induz uma ação é da 2026-12-13-13. Até lá, o limite é a autoridade do turno e o cartão de aprovação.
  - Um cliente que lia o servidor pelo loopback sem sessão deixa de ler. O único conhecido é o conector DmzBot de `GET /api/seats`, cuja retirada é da 06.
- **Segurança:** fecha os riscos que a ADR 0010 deixou para a 05 (a regra `service` e a escalada pelo agente) e a C1 da 07. A Auditoria ganha o grupo `agents`, sem conteúdo de conversa, chave, e-mail nem caminho de URL.
- **Contextos afetados:** Provedores e ferramentas (autoridade, caixa, broker, rede, instâncias), Identidade e acesso (regra `turn`, grupo `agents`, permissão `agents.network`) e Servidor e conversas (`actor` na capacidade, autor de rotinas e webhooks).

## Migração e verificação

- **Sem migração de dados.** Não há instalação no modo servidor. Os campos novos de `routines.json`, `webhooks.json`, bots e `config.json` são aditivos, a versão anterior lê o que a nova grava, e o `identity.db` não muda de versão. Quem testa o modo servidor numa máquina sem a caixa passa a ver a recusa de partida.
- **Evidências, no relatório da 2026-12-13-05:**
  - a catraca das rotas internas e a ausência de linhas `service` na tabela do modo servidor;
  - a interseção, com cada combinação de pessoa, dono, bot, repasse e turno sem pessoa;
  - a catraca das credenciais e dos caminhos montados, com a mutação do plano que a faz falhar;
  - a recusa de partida (plataforma, detecção, `required`, broker) e o gancho de teste recusado em release;
  - nenhuma requisição de loopback sem sessão alcança rota não pública;
  - o e2e do modo servidor com a Ana, o Diego e a Carla, e o autoteste da caixa em Linux no GitHub Actions.
- **Na entrega:** o `context.md` de Provedores e ferramentas, o de Identidade e acesso e o de Servidor e conversas, a ADR 0010 (a regra `service` trocada por `turn` e os riscos da 05 fechados), `docs/bot-box.md`, `docs/verification/identity.md` e o item de controle de acesso do `asvs-l2.md`. Com a ADR aceita, o estado vira `accepted` na branch da mudança.
