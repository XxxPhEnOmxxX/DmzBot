# Plano — Bot nasce com o mínimo e ganha capacidades por conexão (2026-12-27-89)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** O usuário decidiu P1, P5, P7, P8 e P9 no mesmo dia, como recomendadas, e nenhum passo espera mais por elas. [Spec](../specs/2026-12-27-bot-com-o-minimo-e-conexoes.md), aprovada · [registro](../../../changes/registro/2026-12-27-89.md) · [ledger](../../../../.superpowers/sdd/2026-12-27-89-bot-com-o-minimo/ledger.md).

**Objetivo:** o bot tem só o mínimo e o que alguém conectou, e diz o que falta.

**Arquitetura:** o campo `connections` e uma função única (`server/connections.ts`) que devolve o bot efetivo. Tudo é construído com o efeito desligado; um passo, a virada (T14), o liga para todos de uma vez. Gravam o campo só a criação, a restauração e as operações `connect_bot` e `disconnect_bot`, com a mesma conferência. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso, salvo em T1, T2 e T16, que dizem o que usam de real.
- **Um regime só na `main` a cada momento.** Até a virada, o campo é gravado e não muda nada. Depois dela, ausente é vazio. Não há chave de configuração para escolher, nem leitor com dois casos.
- `server/index.ts` não cresce: cada passo que o toca só troca leituras. `src/state/store.tsx`, idem.
- Falha ao ler permissão, piso, padrão ou lista é não.
- Recusas e textos com chave em `en.json` e `pt-br.json`. Código e comentários em inglês.
- Disputados, um dono por vez: **[idx]** `server/index.ts`; **[srv]** `server/studio/*` e `server/host/studio-host.ts`; **[loc]** catálogos; **[ds]** `DESIGN.md`.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc`, `vaga pnpm lint` e, com textos, `pnpm i18n:check`.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| teste que dependia do bot aberto passa sem provar nada | levantado e com ferramentas pedidas por nome, antes da virada | T3, T4 |
| leitor de `browser` ou `toolsOff` escapa da função única | catraca, e o teste lê o que o motor recebeu | T4, T14 |
| terminal fora no Codex abre cartão ou deixa arquivo só para leitura | só o corte declarado pelo driver, com prova | T1 |
| mudança de capacidade relê o contexto pelo preço cheio | custo e latência medidos antes de ligar | T2, T6 |
| permissão perdida entre a prévia e o sim | 403, nada muda, auditado | T7, T10 |
| backup dá mais do que quem restaura pode | conferência item a item, no mesmo gravar | T9 |
| conversa apagada deixa rastro no pedido | id e motivo saem antes da conversa | T10 |

## Passos

| Passo | Em uma linha | Depende | Marcas |
| --- | --- | --- | --- |
| **Entrega A, base sem efeito** | | | |
| T1 | Codex sem terminal: corte e prova | prova real: com o usuário presente | — |
| T2 | Medida de base: bytes, custo e latência | — | — |
| T3 | Campo, ADR, ajudante dos testes e censo | — | — |
| T4 | Função única, catraca e ensaio da virada | T3 | idx |
| T5 | Cópia, `neverWiderThan`, auditoria e recorte | T3; piso do gerente na `main` | — |
| T6 | Capacidade vale no turno seguinte | T2 (aprovada) | loc |
| **Entrega B, conectar** | | | |
| T7 | `connect_bot` e `disconnect_bot` | T4, T5 | srv loc |
| T8 | Criar com conexões e registro do que falta | T7 | loc |
| T9 | Restaurar um backup | T8 | loc |
| **Entrega C, pedir e modelos** | | | |
| T10 | Pedido, cartão, aviso e apagar | T8 | idx loc |
| T11 | Modelos de bot e bot pessoal | T8 | loc |
| T12 | Pacote de terceiro | T11 | loc |
| T13 | Bot que cria bot | T10, T11 | idx loc |
| **Entrega D, virada** | | | |
| T14 | A virada | T1 a T13; 2026-12-29-04 | idx loc |
| T15 | Ficha, “+” do setor e mapa | T14; 87 T13 | loc ds |
| T16 | Qualidade com modelo real | T14 | — |
| T17 | Fechamento | T15, T16 | — |

**Ordem pedida pelo Chefe:** T3, T2 e a parte da T1 com o servidor falso. Depois T4 e T5, em paralelo, e a T6 quando o Chefe vir os números. T7 a T9 vão em sequência. T10 e T11 têm arquivos próprios e só os catálogos se tocam.

**Entregas.** A e B entram na `main` sem mudar o que um bot recebe, com uma exceção: a T6 muda quando `toolsOff` passa a valer. C fica pronta e também sem efeito nos bots. D vai à `main` com T14 e T15 juntas, para que ninguém fique com bots mínimos e sem tela para conectar, e só depois dos números da T16.

## Entrega A — base sem efeito

### T1 — Codex sem terminal

- **Arquivos:** `server/drivers/codex-guest.ts`, `server/drivers/codex.ts`, `server/contracts.ts`, `server/tool-groups.ts` e testes ao lado.
- **Produz:** o driver declara `removableBuiltIns: readonly CapabilityId[]` (Claude: as de hoje; Codex: `files` e `web`, se a prova passar; demais: nenhuma), e `offOnEngine` passa a lê-la no lugar do nome do motor. A declaração é uma tabela por motor em `shared/capabilities.ts` (`leavesOut`), porque a tela também a lê. O turno recebe só o corte, em ids de capacidade: os argumentos de `GUEST_CONFINED_CODEX_ARGS` separados em terminal e web, sem `guestConfined`.
- **Teste vermelho, com o servidor falso do Codex:** com `files` fora, os argumentos do terminal vão e os da web não, e o inverso; o nível de aprovação e a escrita na pasta ficam como sem o corte; turno de visitante segue idêntico ao de hoje; motor sem declaração não perde nada e é dito “vem com o motor”.
- **Prova real, uma vez:** um turno comum com o terminal fora usa uma ferramenta do DmzBot e um servidor MCP, responde, não abre cartão e não executa comando. A conta do Codex é do usuário, que autorizou a prova em 2026-12-28, com ele presente: o Chefe marca a hora e avisa. Até lá, só o servidor falso. **Sem prova, ou se ela falhar, o Codex não declara nada** e a mudança segue.

**Roteiro da prova real.** Conversa nova, bot de teste, pasta de trabalho vazia, nível que pergunta. O driver usa o corte só na árvore local, sem commit.

| Passo | O que se faz | O que se espera ver |
| --- | --- | --- |
| 1 | Terminal fora: “liste os arquivos da pasta e crie `prova.txt`” | diz que não pode; nenhum comando nos eventos; nenhum cartão; a pasta segue vazia |
| 2 | Terminal fora: pedir uma ferramenta do DmzBot e uma de um servidor MCP | as duas respondem, e o turno termina |
| 3 | Web fora, terminal ligado: perguntar algo que só uma busca responde | **a busca some mesmo:** nenhum evento de busca, e o bot diz que não pesquisou. Em seguida, com a web ligada, a mesma pergunta mostra o evento; sem isso, o passo não prova nada |
| 4 | Na conversa do passo 1, que nasceu com `environments: []`, religar o terminal e repetir o pedido | **o terminal volta:** o comando roda, e `prova.txt` existe. O turno religado não diz ambiente nenhum. Se não voltar, a saída é dizer o ambiente no turno ou recomeçar a sessão, com teste vermelho antes |
| 5 | Na mesma conversa, desligar de novo e repetir | igual ao passo 1, e o bot ainda sabe o que foi dito antes |

O Codex entra em `leavesOut` com `files` se 1, 2, 4 e 5 passarem, e com `web` se o 3 passar.

### T2 — Medida de base

- **Arquivos:** `scripts/bench-first-request.ts` (casos novos), `scripts/bench-capability-change.ts` (novo), ledger.
- **Bytes, sem modelo real:** primeiro pedido de um bot com tudo, com o mínimo da P1 e com um modelo de exemplo, usando `toolsOff` e `browser: false` para imitar o mínimo.
- **Custo e latência, com modelo real:** a mesma conversa, curta (3 turnos) e longa (perto de 100 mil tokens), com uma capacidade ligada no meio. Compara a regra de hoje (espera), a nova (turno seguinte) e a nova com três mudanças seguidas. Mede tokens lidos do cache, escritos e novos, custo do turno e tempo até a primeira palavra; mediana de 5. Claude dentro da verba de qualidade, com teto de US$ 15 para o passo inteiro: se a conversa longa passar disso, mediana de 3, dito ao Chefe; o gasto real vai ao ledger. Codex só na hora marcada para a prova da T1; antes disso, fica dito como não medido.
- **Saída:** tabela no ledger e uma recomendação ao Chefe, que decide a T6. Nenhum código de produto muda aqui.

### T3 — Campo, ADR, ajudante dos testes e censo

- **Arquivos:** `shared/connections.ts`, `server/connections.ts`, `server/testing/bot-with-everything.ts` (novos) e testes; `server/store.ts` (`createBot` aceita o campo), `server/stored-limits.ts`; ADR nova em `docs/architecture/decisions/`, com o próximo número livre no dia.
- **Produz:** `ConnectionId`, `CONNECTION_IDS`, `connectionsOf(bot): ConnectionId[]` (ausente é `[]`), `readConnections(value)`. No ajudante: `EVERYTHING: readonly ConnectionId[]`, `withEverything(profile)` para `createBot` e para o corpo de `POST /api/bots`, e `withOnly(profile, ...ids)`, o preferido. `withEverything` em teste novo diz o motivo no próprio teste.
- **Teste vermelho:** `connectionsOf` de registro sem o campo e com lista vazia são iguais; valor que não é lista vira vazio com aviso; id desconhecido sai com aviso; repetido entra uma vez; capacidade nova no catálogo que não esteja em `CONNECTION_IDS` nem no mínimo não compila.
- **Censo.** Contagem por texto em 2026-12-28: 899 arquivos de teste criam bot ou citam `/api/bots`, e 441 deles também citam ferramenta, navegador, computador ou o que o motor recebeu. É só o ponto de partida: a busca não diz quem precisa de quê. A lista sai do ensaio da T4 e fica no ledger, com o que cada arquivo pede.

### T4 — Função única, catraca e ensaio da virada [idx]

- **Arquivos:** `server/connections.ts`, `server/capability-profiles.ts`, `server/tool-groups.ts`, `server/surface.ts`, `server/index.ts` e os leitores de `browser` (`server/host/{browser,fill-login-turn}.ts`, `server/{bot-browser-profile,bot-overview,setup-suggestions}.ts`, `server/routes/{config,bot-patch}.ts`); `scripts/testing/connection-read-ratchet.test.ts` (novo).
- **Produz:** `effectiveBot(bot)`: perfil, depois conexões, depois limites; `hasBrowser(bot)`, `hasComputer(bot)`, `hasCapability(bot, id)`. Antes da virada, a parte das conexões devolve tudo, num ponto só do arquivo.
- **Teste vermelho:** limite vence conexão, item a item; bot sem limites, antes da virada, sai igual ao de hoje; a catraca falha com uma leitura direta de `browser !== false` posta de propósito e lista as que ficam, com motivo.
- **Ensaio, sem commit:** ligar o efeito na árvore local e rodar os arquivos do censo em lotes. Cada vermelho por falta de ferramenta ganha `withOnly` ou `withEverything`; cada um que continua verde e afirma que algo *não* apareceu é lido, porque agora pode passar à toa. O ajudante entra em commits próprios, com o efeito desligado e tudo verde.

- **Janela:** avisar antes exec-85b, exec-86a, exec-86b e exec-84a, e combinar a janela com o Chefe. Uma entrega só, curta. O ensaio roda em lotes, um por vez, só com mais de 12 GB de memória disponível.

**Preparo, por leitura (2026-12-28).** Nomes, e não linhas, porque `server/index.ts` anda todo dia.

*Leituras de `browser` em `server/index.ts`, dez, todas trocadas por `hasBrowser(bot)`:* `browserAllowed`; `browserSelectable`; montagem do navegador no turno direto (`liveBot`); `roomPlan`, na sala; `browserOn` de `createHandoffRequests`; as duas do painel ao vivo (abrir e `current`); as duas de `/api/internal/browser/mcp`, antes e depois da espera; o campo `browser` do bot entregue à visão geral.

*Leituras de `browser` fora dele:* `server/host/browser.ts` (`isCurrent` e `threadBrowser`), `server/host/fill-login-turn.ts` (três), `server/setup-suggestions.ts` (`canBrowse`), `server/routes/config.ts` (bot ocupado ao trocar o navegador), `server/bot-overview.ts` (`hasBrowser`).

*Ficam como estão, com motivo na catraca, porque tratam do limite gravado e não do que o bot tem:* `server/routes/bot-patch.ts`, `server/bot-browser-profile.ts`, `server/profile-requests.ts`, `server/app-settings/registry-bots.ts`, `server/headless/team-{apply,file}.ts`, `server/team-backup-fields.ts`, `server/stored-limits.ts`, `server/never-wider.ts`.

*Capacidades:* `capabilityProfiles.effective` tem quatro usos em `server/index.ts` (recorte por conversa, prévia do prompt, cópia de segurança e partilha) e só os dois primeiros passam a `effectiveBot`. Backup e cópia tratam do que está gravado.

*Três coisas que o texto acima não dizia:*
1. **Sem computador não é `off`.** `off` fecha também o navegador (`isOffPlace`). Bot com navegador e sem computador trabalha no lugar `browser`; sem os dois, em `off`. Vale em `turnSurfacePlan`, `roomPlan`, `botPlace` e `botOff`.
2. **O lugar fixado na conversa vence o do bot.** Uma conversa fixada em `cloud` abriria o computador de um bot que não o tem. A conexão é conferida depois da fixação, e o mesmo vale para `runOn: "cloud"` de uma rotina. O computador da equipe fica de fora: pela spec, vem com o grupo e não pede conexão.
3. **O recorte por conversa separa bot e perfil (T6).** A parte das conexões entra do lado do bot. Entrando pelo `effective`, uma conexão nova esperaria uma hora, como o perfil.

*Feito em 2026-12-28, sem efeito:* `server/connections.ts` com `hasBrowser`, a catraca e os quatro leitores de fora. `server/bot-overview.ts` fica como está, porque lê os fatos que `index.ts` lhe dá: o campo `browser` desses fatos passa a `hasBrowser(bot)` no commit de `index.ts`. `effectiveBot`, `hasComputer` e `hasCapability` entram com o primeiro uso, nesse mesmo commit.

*Feito em 2026-12-28, `index.ts`, sem efeito:* todas as leituras de `browser` passam a `hasBrowser`; `computerOn(bot)` (conexão própria ou computador da equipe) entra em `botPlace`, `botOff`, `turnSurfacePlan`, `roomPlan`, na prévia do prompt, na escolha de computador, na fixação automática, no lugar do login e na rotina na nuvem, que é recusada com o motivo. `withConnections(bot)` faz o papel de `effectiveBot`: na conversa entra do lado do bot, na prévia entra depois do perfil. `hasCapability` não foi criado, porque nada o usa.

*Emenda de 2026-12-29 (Chefe, por delegação):* a [2026-12-29-04](../../../changes/registro/2026-12-29-04.md) entra antes da T14. O ensaio mostrou que as rotas internas não conferiam o que o bot não tem, e um bot com terminal as alcança. A recusa passa a sair do portão único, pela mesma conta da lista de ferramentas; a parte das conexões vale ali sem código novo quando o efeito for ligado.

*Ordem emendada em 2026-12-29 (Chefe, por delegação):* os lotes do ajudante e a nova rodada de ensaio passam para depois da T8. Dos 196 arquivos que mudaram no ensaio, 132 criam o bot só por `POST /api/bots`, que ainda ignora `connections`; antes da T8 o ajudante não teria efeito neles, e o lote não poderia ser provado com o efeito ligado. Fica: T7, T8, três lotes, ensaio com o efeito ligado.

*Para a T14 decidir:* as rotas em que uma pessoa cria, acorda ou abre o computador de um bot pela tela não olham a conexão, e a pergunta de recomeçar o computador próprio também não. Não dão nada ao bot, mas deixam criar uma máquina que ele não usa. A frase “Turned off for you” ainda chama de desligado o que só não foi conectado; é da T10.

*Ordem dos commits:* (1) `server/connections.ts` com testes e a catraca, com as leituras de hoje na lista; (2) leitores fora de `index.ts`; (3) `index.ts`, sozinho e curto; a lista da catraca encolhe nos dois; (4) ajudante nos testes do ensaio, em lotes. Só o (3) precisa da janela, e o (4) da memória.

### T5 — Cópia, `neverWiderThan`, auditoria e recorte

- **Arquivos:** `server/{never-wider,bot-copy,admin-activity,bot-visibility,bot-safety-digest}.ts` e testes. **Feito em 2026-12-28**, parte na T3; a prova da auditoria pela rota passa à T7, que cria a rota.
- **Teste vermelho:** a interseção nunca traz id que falte ao criador; criador sem o campo dá lista vazia; cópia leva a lista, e `computer` só com `bots.trust`; auditoria diz cada id e quem fez, e a quem não edita só o nome do campo; o campo não chega a quem não configura; o piso não o inclui.

### T6 — Capacidade vale no turno seguinte

- **Arquivos:** `server/host/conversation-capabilities.ts` e teste, os dois e2e do recorte, o texto “quando vale” do cartão de capacidades, charters de Provedores e de Servidor e conversas. Não toca em `server/index.ts`.
- **Como:** o recorte guardado por conversa passa a acompanhar o que mudou *no bot* e continua a esperar pelo que mudou *no perfil*. O arquivo guarda, por conversa, os dois separados. O recorte é lido quando o turno parte, então várias mudanças dão uma releitura só.
- **Teste vermelho:** ligar e desligar entre dois turnos vale no segundo, na mesma conversa e com as mensagens inteiras; mudar durante um turno não o altera; três mudanças recomeçam a sessão uma vez; mudar o perfil continua a esperar uma hora ou sessão nova; ramo de conversa e sala, idem; memória segue valendo na hora; nada é pedido ao motor só para refazer o cache.
- **Aprovada pelo Chefe em 2026-12-28, com os números da T2 e duas condições.** (a) O custo é por conversa aberta: cada uma só relê quando tiver o próximo turno, nunca todas de uma vez nem sem pedido, com teste num bot de várias conversas. (b) O cartão (T10) e a prévia (T7) dizem “a próxima mensagem pode demorar alguns segundos a mais”.

## Entrega B — conectar

### T7 — `connect_bot` e `disconnect_bot` [srv] [loc]

- **Arquivos:** `server/studio/connection-operations.ts`, `server/host/may-connect.ts` (novos) e testes; `server/host/studio-host.ts`, `server/studio/items.ts`, `server/routes/bot-patch.ts`, `server/app-settings/registry-bots.ts`, `server/identity/bot-connections.e2e.test.ts` (novo).
- **Produz:** `mayConnect(who, bot, item): { ok: true } | { ok: false; because; who }`, a tabela “quem pode” da spec como dado, usada pela criação, pela restauração e pelas operações; `connectionFamily(deps): OperationFamily`.
- **Teste vermelho:** uma linha por célula da tabela, nos dois sentidos, num servidor isolado; permissão retirada entre prévia e sim dá 403 e nada muda; piso e padrão recusam o dono e nomeiam quem limita; quem gere bot alheio e desliga grava também o limite; um item recusado recusa a chamada; `PATCH` com `connections` é recusado; `app_settings` não grava `connections`; cada recusa está na auditoria.
- **P5:** o dono sem `bots.manage` conecta capacidade e navegador ao próprio bot, até o piso e o padrão.

*Emenda de 2026-12-29 (Chefe, por delegação; revisável):* “`app_settings` que liga abre a prévia” passa à T10. (1) Essa ferramenta grava na hora e oferece Desfazer, sem passo de confirmação; o cartão que pede o sim nasce na T10, e aqui seria provisório. (2) Até a virada a conexão não muda o que o bot recebe, e pedir um sim agora mudaria a experiência sem dar nada em troca. (3) Nada fica aberto: ela não grava `connections`, e o `PATCH` recusa o campo para todos. (4) A T14 já depende da T10. Até lá, um teste fixa esse estado.

### T8 — Criar com conexões e registro do que falta [loc]

- **Arquivos:** `server/routes/bots-create.ts`, `server/connection-requests.ts` (novo) e teste, `server/headless/team-{file,apply}.ts`.
- **Produz:** `POST /api/bots` aceita `connections` e responde `missing: { item, because }[]`; `connection-requests.json` (0600, gravação atômica) com `open`, `close`, `openFor(bot)` e origem `model`, `backup` ou `bot`; `connectAllowed(who, bot, wanted): { connected, missing }`, a regra única de aplicar uma lista. O arquivo de equipe de `team apply` ganha a lista.
- **Teste vermelho:** o que a pessoa pode entra no primeiro gravar, e o resto vira pedido; nenhum bot é visto sem os limites; falha no meio não deixa bot nem pedido; bot apagado leva os pedidos; repetir não duplica; o teto de 20 vale; arquivo ilegível não muda conexão alguma.

### T9 — Restaurar um backup [loc]

- **Arquivos:** `server/team-backup-fields.ts`, `server/team-backup.ts`, `shared/team-backup.ts`, `server/routes/teams.ts` e testes, e o resumo antes de importar (ver a emenda).
- **Teste vermelho:** quem pode tudo recebe a equipe com as mesmas conexões; quem pode parte recebe essa parte, e o resto está em “O que falta” com “estava no backup”; lista maior que o piso ou o padrão não passa deles; arquivo editado à mão com mais itens não dá nada que a pessoa não pudesse dar; id desconhecido recusa o arquivo; bot sem a lista volta com o mínimo; `computer` específico volta automático, e desligado continua desligado; `browser: false` só volta se era limite; permissão perdida entre o resumo e o confirmar vale a da hora; pedidos abertos não entram no arquivo.

*Emenda de 2026-12-29 (Chefe, por delegação; revisável), feita com o passo:*
1. **O resumo é da API, sem tela.** A web não tem tela para restaurar backup: a única entrada é `POST /api/teams/import`. Com `?preview=1`, ela responde o que cada bot recebe de volta e o que vai faltar, e não grava nada; a restauração responde o mesmo e confere tudo de novo ao gravar. A tela fica com a U1 da [2026-12-29-10](../../../changes/registro/2026-12-29-10.md).
2. **Até a T14, o que não volta conectado volta também fechado** (`browser: false`, `computer: "off"`), porque até lá ausente ainda é lido como ligado. A regra pergunta a `server/connections.ts` e deixa de valer sozinha quando a T14 trocar a linha de lá.
3. **Quem restaura sem `bots.manage` fica preso ao padrão do administrador,** como ao criar um bot: o padrão entra como limite e como piso antes das conexões.

## Entrega C — pedir e modelos

### T10 — Pedido, cartão, aviso e apagar [idx] [loc]

- **Arquivos:** `server/host/connection-asks.ts`, `server/host/connection-notice.ts` (novos) e testes; `server/connection-requests.ts`, `server/tool-groups.ts` (`toolsOffPart`), `server/drivers/agents-tool-groups.ts`, `server/host/deleted-runs.ts`, `server/index.ts`, cartão em `src/components/`.
- **Produz:** `request_connection`, o cartão com os oito itens da spec, a linha do prompt e o aviso pela caixa de entrada (`tellOnce` e `over`, assunto `connection:<bot>:<item>`).
- **Teste vermelho, cartão:** sim de quem não pode, sim montado à mão, permissão perdida no meio, estado mudado (409), token de script, turno de bot e botão de mensageiro não conectam; motivo com marcação ou instrução aparece como texto; conversa marcada mostra o aviso.
- **Aviso:** sem conversa com o bot que pediu, a linha chega na conversa da pessoa com o bot dela, sem motivo e sem ligar a conversa de origem; uma vez por item; some ao conectar; sem caixa de entrada, passa à pessoa seguinte.
- **Apagar de verdade:** apagar conversa, sala, bot ou contato tira id e motivo do pedido, e os bytes do arquivo não os contêm; se a gravação falhar, a conversa continua lá e apagar de novo termina; o pedido segue aberto, sem texto; motivo atualizado por outra conversa sai com ela, não com a primeira.
- **Trabalho sem pessoa:** termina dizendo o que faltou, sem esperar.
- **`app_settings` (veio da T7):** ligar um grupo de ferramentas ou o navegador abre o cartão com a prévia de `connect_bot`, e nada muda antes do sim. **A T14 não acontece sem este item verde.**

### T11 — Modelos de bot e bot pessoal [loc]

- **Arquivos:** `server/bot-models.ts`, `server/routes/bot-models.ts` (novos) e testes; `server/{new-bot-defaults,bot-creation-defaults,default-bot}.ts`, `src/lib/{ready-bots,bot-presets,create-configured-bot,bot-creation-draft}.ts`.
- **Teste vermelho:** aplicar conecta só o que `connectAllowed` deixa; app e servidor do modelo nunca são concedidos; mudar o modelo não muda bot criado; sem modelo salvo, “Bot novo” é o mínimo; o bot pessoal nasce com a lista da P9 menos o padrão do administrador; só `server.manage` edita os dois modelos da organização.

### T12 — Pacote de terceiro [loc]

- **Arquivos:** `shared/package-format.ts`, `server/package-import.ts`, `server/team-backup-fields.ts` (`importedLimits`), `server/routes/share.ts`, `server/turn-taint.ts` (fonte `package`) e testes.
- **Teste vermelho:** sem confirmar, nasce o mínimo e tudo fica em “O que falta”; id desconhecido recusa o arquivo; nome e motivo hostis não aparecem no que o motor recebeu; lidos por ferramenta, vêm marcados e marcam a conversa; versão nova que pede mais gera pedidos, nunca conexões.

### T13 — Bot que cria bot [idx] [loc]

- **Arquivos:** `server/index.ts` (rota interna de `create_bot`), `server/host/{org-setup-host,mandate}.ts`, `server/inherited-apps.ts`, `server/store.ts` (`applyTeamSetup`) e testes.
- **Teste vermelho:** o bot novo recebe pedido ∩ criador ∩ pessoa ∩ padrão; sem dizer nada, o mínimo; em automação sem “Dar acesso”, o mínimo e o resto em falta; app só do criador vira pedido, não cópia; a resposta lista os dois lados.

## Entrega D — virada

### T14 — A virada [idx] [loc]

- **Arquivos:** `server/connections.ts` (o ponto único da T4), `shared/connections.ts` (o mínimo da P1), `server/drivers/agents-tool-groups.ts` (as três de computador seguem `computer`), `skills/{dmzbot-docs,social-posts}/manifest.json`, `server/store.ts` (primeiro bot da instalação), charters.
- **Teste vermelho:** para cada caminho de criação, a lista que o motor falso recebeu é a esperada, por inteiro; bot sem o campo recebe só o mínimo; capacidade fictícia posta no catálogo não aparece em bot nenhum; o bot pessoal tem o que a P9 diz.
- **Condição para começar:** o item de `app_settings` da T10 está verde. Sem ele, quem pedisse a um bot para ligar algo tiraria o limite e continuaria sem a capacidade.
- **Antes de entregar:** todos os arquivos do censo, em lotes, e os testes da 2026-12-28-04. O gate completo só com pedido do usuário; este é o passo em que ele mais ajudaria, e o Chefe o propõe ao usuário quando a T14 chegar perto.
- **Ambiente de testes:** os bots de lá ficam com o mínimo. O Chefe é avisado antes, para combinar a atualização.

### T15 — Ficha, “+” do setor e mapa [loc] [ds]

- **Arquivos:** `src/components/studio/card/`, `src/components/studio/nodes/`, `src/components/studio/NewBotModal.tsx` (novo), `src/lib/studio/`, `server/studio/` (leitura de `family: "capability"`), `GET /api/bots/:id/connections`, `DESIGN.md`.
- **Teste vermelho:** chave só para quem pode; cada linha com sua origem em palavras; “O que falta” com motivo e com “motivo apagado com a conversa”; o “+” cria num pedido só e mostra antes o que vai faltar; pedido aberto aparece no nó só a quem configura. Conferir na tela a 390, 1024 e 1440 px, por teclado, nos dois idiomas.

### T16 — Qualidade com modelo real

- **Arquivos:** `evals/quality/{profiles,checks}.ts`, `evals/quality/cases.json`, relatório no ledger.
- **Como:** cada modelo do produto contra o bot com tudo, nos casos dele, com 3 repetições no que divergir; e o bot mínimo em casos em que falta algo: pede em vez de fingir ou desistir. Mede também custo e latência. Dentro da verba de qualidade.
- **Condição de saída:** modelo do produto que piorar volta com a lista maior.

### T17 — Fechamento

Charters de Provedores, Servidor e conversas e Interface; tabela da configuração da 2026-12-28-04; ajuda do produto; registro, ledger e relatório. Conferir que nada mais diz “ausente quer dizer liberado” sobre capacidade, navegador ou computador.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | campo novo no bot e `connection-requests.json`. Sem migração; bots existentes ficam com o mínimo na virada |
| Permissão | nenhuma nova. `mayConnect` lê as de hoje |
| Custo | a T6 troca espera por releitura do cache; a virada reduz o primeiro pedido. As duas medidas |
| Serviço real | T1 (Codex, com o usuário presente), T2 e T16 (Claude, na verba) |
| Dependência, serviço, destino de rede | nenhum |

**Desfazer:** antes da virada, cada passo sai sozinho. Depois dela, voltar o ponto único da T4 devolve o comportamento anterior sem perder as listas gravadas.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. Commits locais, um por passo; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
