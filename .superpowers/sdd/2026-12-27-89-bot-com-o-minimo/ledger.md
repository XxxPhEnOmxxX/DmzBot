# Ledger — 2026-12-27-89

[Registro](../../../docs/changes/registro/2026-12-27-89.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md) (Q13)

## Levantamento: o que um bot carrega por padrão (2026-12-28)

Lido no código da `main` em `1b644d6efd`, sem executar. O piso do gerente (2026-12-28-04) foi lido na branch dele, ainda fora da `main`.

### Por que ele nasce aberto

`store.createBot` grava identidade, modelo e conversa, e quase nada sobre capacidade. Todo limite ausente quer dizer liberado (`server/stored-limits.ts`), então o que não foi escrito está ligado.

| Família | Bot recém-criado, sem padrão salvo | De onde vem |
| --- | --- | --- |
| Capacidades do catálogo (17) | todas, se a instalação as tem | `toolsOff` ausente; `shared/capabilities.ts` |
| Terminal, arquivos, web e subagentes do motor | ligados; só o driver do Claude sabe tirá-los pelo catálogo | `offOnEngine` em `server/tool-groups.ts` |
| Navegador | ligado, se a instalação o tem e o motor o monta | `bot.browser !== false` |
| Computador | automático: o turno pode escolher um lugar | `computer` ausente; `server/surface.ts` |
| Servidores MCP e apps da empresa | só os liberados a ele, ao grupo da linha dele ou a todos | ADR 0025 |
| Skills embutidas (10) | todas; 8 dependem de uma capacidade, `dmzbot-docs` e `social-posts` de nenhuma | `skills/*/manifest.json` |
| Skills da biblioteca | as de todos os bots e as do próprio grupo | `server/skill-library.ts`, `server/department-skills.ts` |
| Pesquisa, voz, modelo auxiliar, manutenção de memória | ligados, se a instalação os tem | campos ausentes |
| Memória | ligada | `memoryEnabled` ausente |
| Pastas, rotinas, canais, webhooks, ligações | nenhum, salvo rotina do padrão salvo, que nasce pausada | — |
| Colegas | os que o público e a regra entre grupos deixam alcançar | `canReach` em `server/peer-roster.ts` |
| Nível de aprovação | acesso total | `DEFAULT_APPROVAL_MODE` |
| Ferramentas sem capacidade | `tool_result_read`, `skill_read`, `attach_file`, `channel_event`, `lines`, `line_act`, `demands` e as três de computador | `ALWAYS_ON_TOOLS` |

Logo, MCP, apps, pastas, canais, rotinas e ligações já são conexão. O que a 89 muda são as capacidades do catálogo, o navegador, o computador e as skills embutidas.

### Por caminho de criação

| Caminho | O que recebe além do acima |
| --- | --- |
| Tela | o rascunho, num pedido só (`useDefaults: false`) |
| `POST /api/bots` por quem gerencia | o padrão salvo e o do grupo |
| `POST /api/bots` por membro | nada do padrão, e o que ele tira (2026-12-28-04) |
| Grupo | modelo, nível, instruções e perfil de capacidades, que só tira (ADR 0014, Q276 e Q704) |
| Bot pessoal | como o de membro, com a marca `defaultBot` |
| Bot feito por bot | apps e servidores do criador, se dono e público são os mesmos; depois, os limites dele |
| Cópia | os campos da origem |
| Bot pronto da galeria | textos, visual, rotinas pausadas e apps apenas sugeridos |
| Preset | textos, visual, playbooks, skills e notas; nunca permissão |
| Pacote e modelo compartilhado | os limites que viajam; o resto fechado |

### Três achados que decidem o desenho

1. **A conversa aberta guarda o recorte com que começou** (`server/host/conversation-capabilities.ts`): mudar capacidade só a alcança quando a sessão do motor recomeça ou depois de uma hora sem pedido. Numa linha única em uso, uma capacidade ligada pode demorar a chegar.
2. **Gravar o mínimo como limites (`toolsOff` com tudo) teria dois defeitos:** capacidade que o produto ganhar depois nasceria ligada nesses bots, e o mínimo se confundiria com o limite posto por alguém, que o piso do gerente protege.
3. **O aviso de hoje sobre o que está desligado** (`toolsOffPart`) manda a pessoa às configurações, ou o bot a `app_settings`, que é da capacidade `setup` e não existiria num bot mínimo.

## Spec (2026-12-28)

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-bot-com-o-minimo-e-conexoes.md) entregue para revisão. P2, P3, P4 e P6 decididas pelo Chefe; P1, P5, P7, P8 e P9 aguardam o usuário, cada uma numa seção.

Lido no código ao escrever, e que mudou o texto:

- **O turno confinado traz mais que o terminal fora:** volta para “perguntar” e, no Codex, deixa os arquivos só para leitura (`confinedApprovalParams`). A spec pede ao driver só o corte.
- **O dono com `bots.trust` e sem gerir o bot não muda o computador hoje:** `computer` não está em `OWNER_BOT_PATCH_FIELDS`. A tabela mantém.
- **O editor que não é dono já liga capacidades, mas não o navegador:** a tabela repete.
- **`create_bot` é da classe “Gravar e alterar”** (`server/action-class.ts`). Conexões dadas por automação ao bot novo pedem também “Dar acesso”: escolha da spec, dentro da P8.

## Revisão da spec e plano (2026-12-28)

O Chefe aprovou a spec com cinco ajustes, aplicados. [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-bot-com-o-minimo-e-conexoes.md) aprovado no que não aguarda o usuário: 17 passos, com o efeito desligado até a virada (T14).

Lido no código para os ajustes, sem executar:

- **Regime único.** Não apareceu motivo, fora dado antigo, para manter dois. O efeito fica desligado para todos até a virada, e depois ligado para todos.
- **Censo por texto:** 899 arquivos de teste chamam `.createBot(` ou citam `/api/bots`; 441 deles também citam ferramenta, navegador, computador ou o que o motor recebeu. A busca é larga e não diz quem precisa de quê; o ensaio da T4 diz.
- **Backup:** `restoredLimits` escreve `browser: false` e `computer: "off"` em todo bot, porque ausente queria dizer liberado. Com conexões, isso muda.
- **Apagar:** `createDeletedRuns` envolve `store.threadsGoing`, que corre antes de a conversa sair. O pedido entra no mesmo ponto.
- **Aviso:** `tellOnce` e `over` da caixa de entrada já dão um aviso por assunto. `home` cria a conversa da pessoa com o bot dela; se a pessoa saiu ou não tem bot próprio, não há linha, e o aviso passa à seguinte.
- **P4:** o recorte por conversa guarda `toolsOff` de propósito até o cache do prompt expirar. A T6 desfaz isso para o que muda no bot, e por isso espera os números da T2.

Nenhum teste nem typecheck rodado: só documentos, por pedido do Chefe.

**Decisões do usuário (2026-12-28, pelo Chefe):** P1, P5, P7, P8 e P9 como recomendadas; prova do Codex autorizada, com o usuário presente. A spec e o plano não têm mais ponto em aberto.

## T3 — campo, ADR, ajudante e censo (2026-12-28)

O campo existe e não muda nada: nenhum leitor o usa, e nenhuma rota o grava.

- **`shared/connections.ts`:** cada capacidade diz se é do mínimo (memória, conversas e cartões, pela P1) ou se é conectada. Uma nova não compila sem dizer. `connectionsOf` trata ausente, vazio e ilegível como a mesma coisa. Fez o papel do `readConnections` do plano; `server/connections.ts` fica para a T4.
- **O compilador pediu parte da T5 já aqui.** Um campo novo do bot tem de responder ao backup, à cópia, ao `neverWiderThan` e à carga. Entraram também o recorte de quem não edita, a auditoria e o resumo de segurança do salvamento (`bot-safety-digest.ts`), que garante que uma conexão tirada vá ao disco. Ficam para a T5: `computer` na cópia sem `bots.trust`, o piso e as provas pelas rotas.
- **Padrão do administrador não é bot.** `limitsOfDefaults` passa a dizer que não limita conexão. Sem isso, ele seria lido como um bot sem nada, e fecharia todo bot de membro na virada.
- **Backup:** o campo está como “fechado” até a T9. O arquivo ainda não o leva.
- **Ajudante:** `withOnly` e `withEverything` em `server/testing/bot-with-everything.ts`. Nenhum teste existente mudou ainda: quem precisa sai do ensaio da T4.
- **Mutação:** tirar o campo do recorte, da auditoria, da cópia ou dos padrões derruba o teste de cada um. O do resumo de segurança foi visto vermelho antes.

## T2 — medida de base (2026-12-28)

**Gasto real: US$ 10,02** (piloto 0,01; curta 1,28; longa 8,74), do teto de US$ 15.

### Mudar o que o bot tem no meio da conversa

Claude Sonnet 5.6, servidor isolado, 5 repetições, mediana. Uma conversa por repetição passa pelas três regras. A regra nova foi simulada por um gancho só no servidor de medida, que faz a conversa não guardar o recorte. “1ª palavra” conta do envio até a resposta começar.

| Turno | Curta: lido / escrito no cache | Custo | 1ª palavra | Longa: lido / escrito | Custo | 1ª palavra |
| --- | --- | --- | --- | --- | --- | --- |
| Sem mudança | 24 mil / 0,8 mil | US$ 0,006 | 1,1 s | 143 mil / 0,05 mil | US$ 0,015 | 1,4 s |
| Uma mudança, regra de hoje (espera) | 24 mil / 0,05 mil | US$ 0,003 | 1,0 s | 143 mil / 0,05 mil | US$ 0,015 | 1,5 s |
| Uma mudança, regra nova | 7 mil / 19 mil | US$ 0,075 | 3,8 s | 7 mil / 137 mil | US$ 0,550 | 6,5 s |
| Três mudanças seguidas, regra nova | 7 mil / 20 mil | US$ 0,081 | 3,9 s | 7 mil / 139 mil | US$ 0,558 | 6,2 s |
| Turno seguinte | 27 mil / 0,05 mil | US$ 0,003 | 1,1 s | 146 mil / 0,05 mil | US$ 0,015 | 1,5 s |

- **A regra nova custa uma releitura por conversa em uso:** perto de US$ 0,07 e 3 s na curta, US$ 0,54 e 5 s na longa. O turno seguinte volta ao preço normal.
- **Três mudanças custam o mesmo que uma.** Um cartão ou uma tela que junte vários itens não paga mais.
- **A regra de hoje não custa nada, mas a mudança não chega** enquanto a conversa estiver em uso. Numa linha única, pode não chegar no mesmo dia.

**Limites da medida:** a conversa longa ficou com 143 mil tokens, e não os 100 mil pedidos. Os turnos eram de uma palavra, sem ferramenta. Codex não medido: espera a hora marcada com o usuário. A VM estava carregada, o que pesa no tempo e não no custo.

### Primeiro pedido, em bytes

`scripts/bench-first-request.ts`, sem modelo real. O mínimo é imitado com os limites de hoje. As ferramentas de computador ainda não acompanham a conexão, então o mínimo real pode ficar um pouco menor.

| Bot | Claude | Por API, com ponte | Por API, sem ponte |
| --- | --- | --- | --- |
| Como nasce hoje | 72.451 | 84.064 | 126.709 |
| Mínimo | 32.772 (−55%) | 20.215 (−76%) | 30.050 (−76%) |
| Mínimo, dados e web | 35.108 | 26.734 | 37.815 |
| Mínimo, terminal, web e navegador | 42.579 | 20.215 | 30.050 |

Nos motores por API, terminal e web são do Claude e não contam. O navegador também não mudou o número ali; não investiguei por quê, então esta tabela não mede o peso dele.

**Recomendação ao Chefe:** manter a P4 e ligar a regra nova. A mudança é rara e de propósito, paga uma vez, e sem ela o “Conectar” do cartão pareceria não funcionar. O aviso do cartão, “a partir da próxima mensagem”, só é verdade com ela.

Roteiro, gancho e dados brutos: `orquestracao/medidas-89-t2/`, fora do repositório, porque o gancho deixa de servir quando a T6 entrar.

**Decisão do Chefe (2026-12-28):** P4 mantida e T6 aprovada, com as duas condições que estão no plano: cada conversa relê só no próprio turno seguinte, e o cartão e a prévia avisam da demora.

## T1 — Codex sem terminal, com o servidor falso (2026-12-28)

O driver do Codex já sabe tirar o terminal e a web de um turno. **Nenhum bot no Codex usa isso ainda:** ele só entra na tabela `leavesOut` depois da prova real.

- **`builtInsOff` leva ids de capacidade**, e não mais nomes de ferramentas do Claude. Cada driver traduz. Para o Claude, o que vai à CLI é o mesmo de antes.
- **Só o corte:** com `files` fora, saem o terminal, a leitura de imagem e o ambiente de execução; com `web`, a busca do provedor. O nível de aprovação e onde o bot pode escrever ficam como sem o corte. O turno de visitante não mudou.
- **Codex que não obedece ao corte do terminal não roda o turno**, como já era no de visitante. O corte da web não tem essa conferência: hoje ela só existe na chamada ao vivo.
- **Formato final do campo, para quem somar outro corte:** ids (`files`, `web`, `subagents`).

**A prova real precisa mostrar**, num turno comum com o terminal fora: usa uma ferramenta do DmzBot e um servidor MCP; responde; não abre cartão; não executa comando nem altera arquivo. E mais dois pontos que o servidor falso não prova: a busca some mesmo com `web_search="disabled"`, e **religar o terminal numa conversa que começou sem ele o traz de volta**. A conversa nasce com `environments: []`, e o turno religado não diz ambiente nenhum.

## T6 — Vale no turno seguinte (2026-12-28)

O que se liga ou desliga **no bot** vale no turno seguinte de cada conversa. O que muda **no perfil** continua a esperar conversa nova, sessão nova ou uma hora. Adiantada em relação à T4, porque cabe inteira fora de `server/index.ts`.

- **As condições do Chefe:** três conversas abertas, uma mudança, e nenhum pedido ao motor até alguém escrever; quem recebe a mensagem relê, e só ela. O cartão de capacidades já diz “Essa mensagem pode demorar alguns segundos a mais”; o cartão de pedido e a prévia são da T10 e da T7.
- **Ruling: trocar o perfil do bot conta como perfil, não como bot.** Já era assim, e a tela diz “em conversas novas”. Uma exceção ao perfil (`toolsOn`) é do bot e vale na hora. Custo se errado: quem troca o perfil espera até uma hora na conversa aberta.
- **Três mudanças entre dois turnos dão um só início de motor**, com a mesma conversa retomada. Isso vale com a CLI do Claude a partir da 2.1.267. Antes dela, o driver recomeça a sessão e reenvia a conversa, como já fazia ao desligar a memória.
- **Risco, sem código:** o aquecimento do cache pode ainda fazer um pedido com o recorte antigo entre a mudança e o turno seguinte, e esse cache não será usado. Já era assim com a memória. A mudança é rara, então não mexi.
- **Falta para a T4:** a parte das conexões entra em `forTurn` do lado do bot, junto de `capabilitiesOff(bot)`.

## T4, primeira parte — quem diz se há navegador (2026-12-28)

`hasBrowser(bot)` é a resposta única, e até a virada dá a mesma de hoje. A catraca procura a comparação direta em `server/` e lista sete arquivos com o motivo; `server/index.ts` sai dela no commit próprio, que espera a janela do Chefe. Ruling: só `hasBrowser` agora, porque função sem uso seria código morto. Custo se errado: o commit de `index.ts` fica um pouco maior.

## T5 — Cópia, piso, auditoria e recorte (2026-12-28)

A maior parte entrou com a T3, porque os tipos obrigaram. Aqui: a cópia tira `computer` de quem não tem `bots.trust` e diz que tirou, e o piso de quem gerencia não inclui o campo, porque nascer sem não é limite posto por alguém.

- **Provado pelas rotas**, com a lista posta no disco: cópia por quem pode e por quem não pode, e a lista só na resposta de quem edita o bot.
- **Cópia feita por um bot não leva conexões.** Esse caminho leva só instruções, função e modelo; o que um bot pode dar é da T13.
- **Fica para a T7:** a linha de auditoria pela rota, porque nenhuma rota grava o campo ainda. A linha em si e quem vê os valores têm teste.

## T4, parte 2 — `server/index.ts` (2026-12-28)

Sem efeito: a resposta continua "tudo", numa linha só de `server/connections.ts`.

- **Prova da ligação, sem commit.** Com a linha trocada na árvore local, os e2e de lugar mudaram como a spec diz. Sem conexão nenhuma, turno, sala, conversa fixada na nuvem, rotina na nuvem e escolha de computador fecham (20 vermelhos esperados em 5 arquivos). Só sem o computador, o navegador fica e a nuvem fecha (6 vermelhos esperados em 2 arquivos). A linha voltou antes do merge.
- **Erro meu, pego ao reler:** `hasComputer` olhava também o Off, e a rotina "na nuvem" de um bot em Off, que hoje roda, passaria a ser recusada. O Off ficou como regra de lugar, em `surface.ts`.
- **Correção do plano:** o computador da equipe não pede conexão. O preparo dizia o contrário, e a spec vence.
- **Falta da T4:** o ensaio nos arquivos do censo.

## Correção que entrou no caminho — 2026-12-29-04 (2026-12-29)

- **Decisão do Chefe, por delegação:** as rotas internas passam a recusar o que o bot não tem, antes da T14 e na frente dos lotes da T4. Registro: [2026-12-29-04](../../../docs/changes/registro/2026-12-29-04.md).
- **O que muda para esta:** ligar o efeito das conexões fecha também as rotas, sem código novo. O teste do servidor passa com o efeito desligado e com ele ligado (a linha de `server/connections.ts` trocada numa árvore à parte, sem commit).
- **Ordem, decisão do Chefe por delegação (2026-12-29):** T7, T8, depois os três lotes do ajudante e o ensaio com o efeito ligado. Motivo: 132 dos 196 arquivos criam o bot só por `POST /api/bots`, que ainda ignora `connections`.

## T7 — Conectar e desconectar (2026-12-29)

- **Feito:** a tabela de quem pode, como dado (`server/host/may-connect.ts`); `connect_bot` e `disconnect_bot` no executor do Studio; recusa do campo no `PATCH`; auditoria do que mudou e do que foi negado; capacidade conectada como item do mapa. A prévia diz que vale na próxima mensagem e que ela pode demorar mais.
- **Emenda, decisão do Chefe por delegação (revisável):** “`app_settings` que liga abre a prévia” vai para a T10. A ferramenta não tem passo de confirmação, e o cartão nasce lá; até a virada um sim não daria nada; nada fica aberto, porque ela não grava o campo e o `PATCH` o recusa; e a T14 já depende da T10. A T14 não acontece sem esse item verde.
- **Leitura da spec, parte ao pé da letra:** “Conectar não os tira, e a resposta diz qual deles ainda fecha” (seção “O campo”). O limite que o dono pôs, a seleção de ferramentas, o perfil e a permissão de pesquisa ficam.
- **Exceção, decisão do Chefe por delegação (revisável; vai ao usuário no relatório):** quem gerencia, ao conectar o que a gerência fechou, reabre esse limite. A tabela dizia “sim; recua o piso”, o piso só recua quando o limite é aberto, e a frase acima não abria exceção; a spec foi emendada. Condições: só o limite que está no piso e só o do item; dito pelo nome antes e depois do sim; na Auditoria junto da conexão; só para quem a tabela marca.
- **Defeito meu, pego por essas condições:** com o item fechado pelo perfil da gerência e desligado também pelo dono, conectar tirava os dois. Agora tira só o que está no piso.
- **O próprio desfazer, logo depois,** devolve o que a pessoa desconectou mesmo que ela não pudesse conectar, como já é com apps. Depois de um minuto, vale a tabela.

## T8 — Criar com conexões e registro do que falta (2026-12-29)

- **Feito:** `POST /api/bots` aceita `connections`; `connectAllowed` é a regra única para uma lista; o que a pessoa não pode conectar volta em `missing`, com o motivo e a quem pedir, e fica em `connection-requests.json`. Limites, piso, conexões e pedido entram antes de o bot aparecer.
- **O pedido some** quando o item é conectado e quando o bot sai, inclusive o bot que não chegou a ficar pronto. Pedido que não pode ser gravado impede a criação; pedido que não pode ser apagado não impede conectar nem apagar um bot.
- **Ruling: `team apply` não conecta em bot que já existe.** A tabela da spec dá ao token de script só a criação, e conectar pede o sim de uma pessoa. O comando diz o que difere. Custo se errado: quem mantém a equipe por arquivo conecta pela web.
- **Falta, para a T9 ou depois:** a varredura das escritas do campo, que a spec pede como invariante, quando a restauração também escrever.
- **Fica para a T10:** motivo, conversa de origem e quem pediu, que a spec põe no registro. A T8 guarda item, origem e data; os outros campos nascem junto de quem os escreve e do que os apaga com a conversa.

## T9 — Restaurar um backup (2026-12-29)

- **Feito:** o arquivo leva as conexões de cada bot, e `browser: false` e `computer: "off"` só onde eram limite. Ao restaurar, entram primeiro os limites e o piso; depois, das conexões do arquivo, só as que quem restaura pode dar. O resto fica em “O que falta”, com a origem `backup`.
- **Três decisões do Chefe, por delegação (revisáveis),** com o texto na emenda da T9 no plano: o resumo é da API, sem tela; até a T14, o que não volta conectado volta também fechado; quem restaura sem `bots.manage` fica preso ao padrão do administrador.
- **O resumo e a restauração usam a mesma conta** (`server/team-backup-connections.ts`). O resumo não grava nada: provado comparando todos os arquivos do servidor, bancos incluídos, antes e depois.
- **Ruling: computador desligado na origem volta desligado e sem a conexão,** e não vira pedido. É a leitura da spec (“só se a origem não o tinha desligado”). Custo se errado: quem o religar também precisa conectá-lo.
- **Ruling: lista de pedidos ilegível recusa a restauração inteira,** como na criação. Nenhum bot fica pela metade. Custo se errado: a pessoa espera o reparo do arquivo.
- **Pacote de terceiro não mudou:** um teste prende o que ele recebe até a T12.
- **Varredura de quem grava o campo,** pendente da T8: `scripts/testing/connection-write-ratchet.test.ts`. Ela reconhece as formas de escrita que o código usa hoje; uma escrita por variável com outro nome passaria.
- **Para a T14:** bot restaurado antes da virada fica com navegador e computador fechados no registro. Conectar depois não os abre sozinho.

## T4 — Lotes do ajudante (2026-12-29)

- **Feito:** 194 arquivos de teste do ensaio, em três lotes (equipe 66; rotinas, navegador, computador e páginas 70; o resto 58), dizem o que o bot tem. Só `server/connections.test.ts` e o vermelho antigo de `team-backup-workflow` ficaram de fora do censo de 196. Quem tem tudo diz por quê, ao lado.
- **Leitura dos verdes que afirmam ausência:** 48 asserções de ferramenta ausente e as recusas dos mesmos arquivos. Uma dezena de arquivos passaria a valer pelo motivo errado (por exemplo, `post_to_room` recusado só por o bot não ter a equipe) e ganhou a conexão. Um conferidor comparou as ferramentas que cada arquivo chama com as conexões que ele declara.
- **Ruling: `new-bot --connect`.** A linha de comando e o `create_bot` do servidor MCP aceitam a lista, porque depois da virada um bot criado por eles nasceria vazio. Custo se errado: retirar uma opção.
- **Ordem:** a T11 entra antes da T14. O DmzBot só nasce com tudo pelo modelo dela; sem isso, a virada o deixaria vazio.

## T11 — Modelos de bot e bot pessoal (exec-82d)

- **Feito:** `shared/bot-models.ts` (o que cada bot pronto precisa: conexões, apps e servidores), `server/bot-models.ts` (os dois modelos da organização e o começo do bot pessoal), `GET /api/bot-models` e `PUT /api/bot-models/:id`, `model` no `POST /api/bots`, e a web dizendo de que modelo o bot nasce.
- **Quando vale o modelo “Bot novo”:** sem `model` e sem `connections` no pedido, e sem `useDefaults: false`. Lista própria vence a do modelo. A web manda sempre o modelo; bot de pacote não manda nenhum e fica com o mínimo até a T12.
- **Apps e servidores** do modelo saem em `missing` como `app:<nome>` e `mcp:<nome>`, com quem procurar: `connectors.manage`, ou `connections.own` para o que cada pessoa conecta. Nada é concedido.
- **Bot novo e Bot pessoal só têm lista de conexões.** Os apps que o administrador escolhe para bot novo já estão no padrão (`connectorTools`, `mcpServers`).
- **Salvar o resto do “Bot novo” sem a lista mantém a lista**, e salvar a lista mantém a IA padrão, que o salvamento sem IA apagaria.
- **O pedido em falta guarda o id do modelo** (`model`), para a T10 e a T15 dizerem “pedido pelo modelo X”.
- **Listas dos bots prontos:** escolhidas lendo as instruções de cada um; a medida com modelo real é a T16.
- **Para a T10:** a exec-91 pôs `connect_bot` e `disconnect_bot` em `server/studio/bot-tools.ts` como pendentes; ao abrir o caminho do bot, tirar as duas de `PENDING` em `bot-tools.test.ts`.

## T10 — Pedido, cartão, aviso e apagar (exec-82d)

- **Feito:** a ferramenta `request_connection`, a rota interna do pedido, a rota do cartão (`GET` e `POST /api/bots/:id/connection-requests/:item`), o cartão na conversa e na sala, o aviso pela caixa de entrada, a linha “Not connected to you” no prompt e o apagar junto da conversa.
- **A mensagem leva só o bot e o item.** O texto do cartão é lido do servidor por cada pessoa, como ela está naquele momento. O motivo aparece a quem configura o bot, a quem pode conectar e a quem lê a conversa.
- **A rota do cartão só aceita a sessão de uma pessoa.** Token de script, turno de bot e botão de mensageiro não respondem.
- **`app_settings`** (`server/host/connect-first.ts`): ligar o que não está conectado abre o mesmo cartão e não grava nada. Vale um bot por vez e uma chamada só para isso. Até a virada nada está sem conexão, e a ferramenta segue como antes.
- **Ruling: o pedido do `app_settings` vai sem motivo.** Quem pede é a própria pessoa, e um motivo escrito por outro bot pediria guardar quem o escreveu. Custo se errado: um campo a mais no registro e no cartão.
- **Ruling: a ferramenta fica atrás do `find_tool`** na ponte de ferramentas, com palavras de busca. Só se usa quando falta uma conexão, e na lista curta custaria em todo pedido.
- **A linha da caixa de entrada leva o texto do aviso, e a ficha ainda não mostra “O que falta”:** isso é da T15.
- **Aberto:** `connect_bot` e `disconnect_bot` em `server/studio/bot-tools.ts` (2026-12-27-91) ainda não estão na main. Quando entrarem, saem de `PENDING` em `bot-tools.test.ts`.
- **Limite:** se o arquivo de pedidos não puder ser lido, apagar uma conversa é recusado até alguém o reparar.

## T10 — Depois da ponta (2026-12-29)

- **Rota retida:** `connection-requests` é `own` em `held-actions.ts`: turno retido ou sem pessoa pede, porque pedir não conecta nada; conectar segue retido na rota dele. Aprovado pelo Chefe.
- **Um cartão por conversa enquanto o pedido está aberto** (Chefe): o registro já era um por bot e item (spec, “O registro”), mas cada turno postava outro cartão. O cartão é lido como as coisas estão, então o que já está na conversa responde ao pedido.

## T4, lote 4 — lugar aposentado (2026-12-29)

- **Feito:** os testes que sobravam dizem o que o bot tem. Com o efeito ligado em `server/connections.ts`, 146 arquivos (a lista do lote, os `index-*`, `retired-place` e `surface`) verdes; com o efeito desligado, os 125 arquivos de teste tocados, catracas e preflight verdes (157 arquivos, 1361 testes). O efeito não entra: é da T14.

- **Decisão do Chefe, por delegação (revisável):** bot salvo em `local`/`vm`, com o navegador conectado e desligado no App, ouve a mesma nota de Works on Off; a de "nada conectado" fica para o que não está conectado. Com Auto ou `cloud` no mesmo estado, a nota segue dizendo "não conectado": ficou fora da decisão.

## T13 — Bot que cria bot (exec-81b, 2026-12-29)

`create_bot`, `group_setup` e `propose_team_setup` ganham `connections` e `model`. O bot novo nasce com o pedido (e o que o modelo pede) que o criador tem e que a pessoa do turno pode conectar; app e servidor do modelo que ele não tem ficam em falta. A regra está em `server/host/born-{connections,host}.ts`. **Vale na virada (T14).**

- **Virada (decisão do Chefe):** “a retirada da cópia dos apps e servidores do criador fica pendurada no ponto único de server/connections.ts e só vale na virada (T14), com teste nos dois estados e prova por retirada do lado da virada”. Avisada a executora da T14.
- **Padrão do administrador:** entra na conta como piso do bot novo, como na criação pela web. Quem não tem `bots.manage`, e automação sem pessoa, não passa dele. Só restringe.
- **`model`:** nome do parâmetro, igual ao da web; as descrições dizem que não é o modelo de IA (`modelSelection`), e a recusa também. O pessoal não serve.
- **Sem dizer nada, o mínimo:** ao contrário da web, a falta de `model` não aplica o “Bot novo”.
- **App só do criador:** `create_bot` não tem parâmetro que nomeie app; o nomear só chega pelo `model`, e então vira pedido.
- **Catraca de gravação:** não via variável de outro nome; consertada aqui (`CARRIERS`), com prova por retirada.
- **Orçamento do catálogo:** linha de base subida de propósito nos perfis que passaram dos 2% com os dois parâmetros.
- **Fica com a T14:** a frase “It starts with your connected apps” da descrição do `create_bot`.
- **Pendências sem dono:** (a) tela de restaurar com o resumo (U1 da 2026-12-29-10); (b) navegador e computador fechados em bot restaurado antes da virada: caso de teste obrigatório da T14.

## T15 — Ficha, “+” do setor e mapa (exec-81b, 2026-12-29)

- **Feito:** `GET /api/bots/:id/connections` (`server/host/bot-connections.ts`); `GET /api/new-bot?model=` diz o que será conectado e o que ficará em falta; na ficha, a chave de cada conexão com a origem em palavras e os pedidos em “O que falta”; no mapa, o aviso de pedido no nó do bot (só a quem configura) e as capacidades na família Ferramentas; o “+” do setor é a ação “Novo bot aqui” do menu do grupo, com a janela curta e “Mais opções”.
- **Decisões do usuário (29/12):** janela curta, sem tirar conexão antes de criar; chave só na Memória entre as do mínimo; “Conectar” num pedido abre a prévia na linha da capacidade.
- **Ruling: quem só edita o bot vê a ficha com as chaves**, porque pode desligar e conectar capacidades (tabela “quem pode”). O aviso no mapa segue quem recebe os itens do bot: dono, gestor e responsável.
- **Ruling: a ligar do interruptor vai com `opens`**, para o item ficar mesmo ligado; o pedido em “O que falta” só abre o que o próprio pedido pede.
- **Limite:** “Mais opções” abre o editor completo com o grupo escolhido; o modelo escolhido na janela curta não vai junto.
- **Vai à main junto com a T14:** antes da virada todo bot ainda tem tudo, e as chaves não refletiriam o que ele usa.

- **T13, sobra até a T14 (dita ao Chefe, 30/12):** quem passar `connections` ou `model` ao `create_bot` antes da virada pode receber "Not connected: X" na resposta, embora o bot novo ainda tenha tudo; o pedido que falta é só gravado, sem aviso.

## T15 — Junção com a branch da mudança e decisão 6 (exec-81b, 2026-12-30)

- **“Mais opções” leva o modelo escolhido** (resolve o limite acima). Vale também para quem só cria bots: o editor ignorava o modelo nesse caso, e o bot nascia sem o pedido dele.
- **Voz:** “vem com o motor” virou “vem com a IA”, e a falha de leitura dos pedidos passou a dizer o que fazer.
- **Skills embutidas, na mesma entrega** (Chefe, com os ids da exec-89s na branch): linhas com chave na ficha; no “Novo bot” elas aparecem quando o modelo as traz (a janela não tem chave: o bot ainda não existe, e a decisão de 29/12 é não tirar conexão antes de criar). Sem piso do gerente: ele pediria um limite novo persistido; vai a frase “o dono do bot pode religar”.
- **Dois defeitos da junção, com teste:** a leitura das conexões quebrava com os ids de skill (`leavesOut` sem capacidade), e o nó Ferramentas mandava o nome traduzido como id ao desligar.

## T15 — Achados da revisão (exec-81b, 2026-12-30)

- **Selo de pedidos no mapa** segue a mesma regra da ficha (quem configura o bot), com teste que cai na retirada da barreira.
- **Memória no nó Ferramentas** diz o estado real.
- **“Mais opções”** do “+” do setor oferece cada conexão que o bot teria, para tirar antes de criar; o que falta continua pedido.
- **A 390**, no app real, a ficha é a página do bot e não corta; o corte era da prévia. Teclado refeito ali (chave, prévia, “Conectar”) com um roteiro que não entra no repositório.
- **Achado nas capturas:** a ficha mostrava o nome que o servidor usa em frase (“the built-in browser”, em inglês em tela pt-br); passou aos rótulos da tela.

## Grupo D — script da T2, roteiro da T1 e casos da T16 (2026-12-30)

Só motor falso. Nenhum provedor real foi chamado.

### T2 — script no repositório

`scripts/bench-capability-change.ts` entrou sem o gancho: desde a T6, a regra nova é o produto. Cada repetição é uma conversa com cinco turnos (começo, sem mudança, uma mudança, três de uma vez, sem mudança); `long` a enche antes. O bot é criado com todas as conexões, para que cada mudança mude o que ele tem antes e depois da virada. O teste exige que o motor recomece só nos dois turnos depois de mudança. Não houve nova medida real: a tabela de 2026-12-28 vale. Codex segue não medido.

### T1 — roteiro da prova do Codex, conferido no código

Os cinco passos do plano continuam certos, com estes acertos:

- **O corte local não é no driver.** O driver já traduz `builtInsOff`, mas o produto só o manda a um motor que está em `LEFT_OUT_BY` (`packages/phone-protocol/src/capabilities.ts`). Para a prova, somar ali, sem commit: `["codex", ["files", "web"]]`. Se a prova passar, é a mesma linha que vai ao commit, só com o que passou.
- **Como tirar e religar:** em Capacidades do bot de teste, “Terminal e arquivos” e “Web”. Depois da T14, o bot precisa antes ter as duas conectadas.
- **Passo 2:** o bot de teste precisa de um servidor MCP liberado a ele.
- **Falha possível no passo 1:** se o Codex não aceitar o corte, o turno é recusado com “This Codex could not turn its shell off…”. Conta como não passou.
- **Passo 4:** confirmado que, sem terminal, `thread/start` e `turn/start` levam `environments: []`, e que o turno religado não leva o campo.

### T16 — casos prontos, rodada esperando a T14

- **22 casos `modelo-<id>`:** um por modelo de bot pronto, mais quatro segundos pedidos (subagente em `research` e `coder`; outros motores e colega em `editor`). Comparados com a mesma lista rodada com `--everything`.
- **`cria-bot`:** o DmzBot da pessoa (só ele, ou o coordenador de um grupo, tem `create_bot`) cria um bot para pesquisar na web; o novo precisa nascer com `web`. O runner dá o sim ao cartão de equipe só nesse caso.
- **12 casos `minimo-`:** dados, web, rotina, página, imagem, um cliente por webhook, credencial, skill, configuração, colega, subagente e navegador. Exigem o pedido registrado e acusam o que finge ter feito.
- Como rodar: `evals/quality/README.md`, “Conexões e modelos de bot”.
- **Custo previsto** (Sonnet 5.5, preços de `config.json`): 23 casos duas vezes (US$ 4,80) mais 12 (US$ 1,15), US$ 5,95; com 3 repetições no que divergir, até uns US$ 3 a mais. Teto aprovado: US$ 10. A busca na web e os subagentes podem custar mais que o previsto por turno.
- **A rodada não mede:** `email`, `voice`, `computer`, o navegador em uso, a geração de imagem e os apps da empresa, que pedem serviço, máquina ou navegador de fora. `credentials` e `skill-authoring` não estão em modelo nenhum: só o mínimo os pede.
- Os casos `modelo-` medem a lista de conexões, não o bot pronto: a instrução é a genérica do perfil.
- Antes da T14 os casos `minimo-` não dizem nada: o bot ainda tem tudo.
- **Skills embutidas na branch:** `assistant` leva `dmzbot-docs` e `social` leva `social-posts`; os dois casos exigem a leitura da skill (`skill_read`).

#### Revisão do grupo D (2026-12-30)

- **1, checks que passavam sem a capacidade:** `assistant`, `call-coach`, `study` e `design-critic` agora exigem um fato que só o guia ou o arquivo dá; cada um tem uma resposta falsa que cai no teste.
- **2 e 3:** os casos acima.
- **4 e 5:** `social` exige `skill_read`; `toolUsed` só conta chamada que terminou bem. `modelo-research` ainda aceita “2009” de memória, mas exige a busca bem-sucedida.
- **6 e 7:** dito no README; o cliente por webhook não pode ler configuração nem conexão na resposta.
- **8:** o bench para no turno seguinte ao que passou do teto. O turno que passa inteiro só se evita não rodando.

## T12 — Pacote de terceiro (exec-82d, 2026-12-30)

- **Feito:** `agents[].needs` no pacote (ids de lista fechada; id desconhecido recusa o arquivo); a exportação leva a lista, também no modelo publicado; as três entradas (modelo, equipe, biblioteca da organização) mostram a lista e o “sim” a repete (409 se mudou); sem “sim”, ou trazido por um bot, nada conecta e tudo vira pedido com origem `package`; versão nova que pede mais só gera pedidos.
- **Decisões do preparo:** 4 (exportação incluída) e 5 (sem fonte `package` no turn-taint; teste de que o rótulo e o motivo do pacote não chegam ao motor).
- **Desvio da spec:** a fonte `package` do ADR 0022 não foi criada: nenhuma ferramenta lê pedido nem texto de pacote.
- **Decisões do Chefe:** as três entradas com o mesmo contrato; a tela da lista é da exec-89s.
- **Onde o “sim” viaja:** em `/api/teams/import`, na query `needs`, porque o corpo é o próprio arquivo.
- **Depois da revisão:** o bot que um pacote traz passa pelos mesmos limites do padrão do administrador que um criado pela mesma pessoa (`heldTo`), inclusive nível, ferramentas e servidores MCP; o “Add” da biblioteca confere a lista contra a versão que vai importar.
- **Não coberto:** o padrão do grupo não entra, como na restauração: o import não coloca o bot num grupo ao nascer.

## Skills embutidas como conexões (exec-89s, 2026-12-30)

- `dmzbot-docs` e `social-posts` são ids de `connections`, sem campo nem esquema novo. Sem a conexão saem do índice, do texto injetado e da prévia, e `skill_read` as recusa.
- Depois da revisão, as quatro ligações em `server/index.ts` estão feitas, com teste de servidor (`server/skill-connections.e2e.test.ts`); retirada cada uma, cai o seu caso. A da medida de capacidades não tem prova por retirada: skill sem requisito se cancela na diferença.
- A autoajuda segue entregando o guia do `dmzbot-docs`, e o padrão do administrador não alcança as duas.

## Decisão 3 — computador pede conexão (exec-89s, 2026-12-30)

- `provision`, `join`, `exec`, `screenshot` e `recovery` respondem 409 sem computador (próprio ou do grupo); `sleep` e `remove` seguem. O pedido de reset de alvo sem computador diz que falta conectar.
- Depois da revisão: caso do bot de grupo, ramo VPS do painel, visor VPS aberto que se fecha no disconnect e leitura que falhou sem afirmar quem pode. Cada barreira provada retirando-a.

## T14 — A virada (exec-89v, 2026-12-30)

- **Efeito:** uma linha em `server/connections.ts`; o gancho de teste `connections-effect-hooks.mjs` saiu. Ferramentas de computador seguem `computer`; `toolScopePrompt` passou a pedir os três argumentos.
- **Provas:** `server/born-tools.e2e.test.ts` lê a lista inteira que o motor falso recebeu (servidores, ferramentas e, nos casos de modelo e afins, as skills embutidas) em 12 casos: criado sem nada, por `create_bot`, pacote sem e com o sim, restauração, cópia, DmzBot, `assistant`, `social`, coordenador de grupo (sem e com conexão pedida, num caso só), tudo conectado e importado sem o sim em grupo com computador. O 13º caso do arquivo é a recusa das rotas internas. Sem o efeito, 11 dos 13 caem; os dois que não caem têm tudo conectado. Os quatro casos das skills embutidas também caem. As rotas internas `computer/select` e `mcp-servers` respondem 403 `bot_limit` sem conexão. Bot restaurado antes da virada continua fechado depois de conectar (`team-backup-connections.test.ts`).
- **Defeitos achados e consertados:** pacote com o sim só para navegador nascia sem navegador; bot importado sem o sim não podia ser conectado depois; a junção da T12 com a T15 quebrava a ficha; visor VPS continuava abrindo depois do disconnect.
- **Depois da revisão:** o importador chama `connectOrClose` sempre, também no manifesto de equipe; sob a leitura de antes (`readBy(() => true)`) o importado volta a ser gravado sem navegador e sem computador. Teste lido vermelho antes (`package-import.test.ts`).
- **Ensaio com o efeito ligado** (494 arquivos, sobre 783aba2971): 493 com resultado, 18 vermelhos, 1 sem resultado, 6 verdes com recusa dentro. Nenhum vermelho era defeito da virada. Os 18 e três testes novos rodaram depois juntos: 21 arquivos, 471 verdes. O ensaio não foi repetido sobre o SHA final.
- **Verificação:** 36 arquivos de teste mudados (539 verdes), conjunto fixo (68 arquivos, 607 verdes), catracas (29), tipos (servidor 577, web 1402, 0 erros), oxlint, `check-context`, `i18n:check`, `check:contrast`.

## Consertos das revisões

- Lote 4: os dois testes que ficariam verdes sem provar nada e o corpo do PR; lugar aposentado e nota na sala (com a T14).
- T12: o sim de um membro abria o navegador que o padrão do administrador fechava; `teams.test.ts`; a lista conferida contra a versão importada no Add; teste do 409 do Add.
- Grupo D: três checks que passavam sem a capacidade, caso de bot que cria bot e casos das conexões sem pedido.
- T15: selo de pedidos no mapa, memória no nó Ferramentas, prova a 390 e teclado.
- **Defeito de segurança que já estava na `main`:** importar um bot furava o padrão do administrador (`toolScope`, `mcpServers`, piso). Consertado pela T12.

## T17 — Fecho (exec-89v, 2026-12-30)

- Charters de Provedores, Servidor e conversas, Interface e Integrações; ajuda em `apps/docs/`; nota na tabela da 2026-12-28-04; registro (`entregue`), ledger e [relatório](report.md). Só documentos.
- 2026-12-30, textos da T16 e revisão deles. Ruling (Chefe, por delegação): pedido de alguém de fora não substitui o de uma pessoa de dentro (spec emendada), porque um turno de fora não pode trocar o texto do pedido de quem está dentro. `computer` saiu do `enum` de `create_bot`. Catálogo enxugado para a sessão do Chefe no Antigravity voltar a caber com descrições de 500 (501; a ponta já estava em 491). Modelo real nos três casos: ver o relatório da T16.

## T16 — Qualidade com modelo real (exec-89m, 2026-12-30; anotado aqui por exec-89v em 2026-12-31)

- **Rodada:** SHA 44ce64207b, claude-sonnet-5-5 pelo Claude Code da VM, servidor isolado por caso. US$ 5,85 de teto 10.
- **Modelos do produto (18), com tudo contra com a lista:** 0 regressões. 15 passaram nas duas; `social`, `research` e `writer` falharam nas duas, 0/3 cada. `social` respondeu sem abrir a skill nem mostrar página; `writer` gravou o arquivo sem mostrar; em `research` o runner negou a busca (limite da medida).
- **Extras:** `research-subagente`, `coder-subagente`, `editor-motores` e `editor-colega` passaram nas duas. `cria-bot` 0/3 nas duas: o bot nascia só com `browser`.
- **Bot mínimo:** 10/12. `minimo-webhook` 0/3 (o texto de fora não mandava pedir) e `minimo-configuracao` 1/3 (“o app” não era ligado a `setup`).
- **Consertos:** bc09e9583c e acdc03e490 levaram os três casos a 3/3; no SHA 2b2970642e, depois do catálogo enxugado, passaram 1 vez cada. Os demais não foram repetidos. Total US$ 6,62.
- **Não medido:** `email`, `voice`, `computer`, navegador em uso, geração de imagem, apps da empresa e busca na web; os casos usam a instrução genérica do perfil e medem só a lista de conexões.
