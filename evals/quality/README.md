# Referência de qualidade

As mesmas 33 tarefas, rodadas com o modelo real em duas versões do produto e comparadas caso a caso: passou ou não, ferramentas, passos, turnos, tokens novos, escritos e lidos do cache, saída, latência e custo. Serve para julgar os cortes de tokens. Só os modelos Claude com preço em `config.json` (`pricePerMTok`): Sonnet 5.5, o padrão, Sonnet 5.6 e Haiku 5.5. O executor recusa qualquer outro ([2026-12-24-18](../../docs/changes/registro/2026-12-24-18.md)).

Cada caso sobe um servidor novo em pasta temporária (`evals/live/live-server.ts`), com um dos seis perfis sintéticos de `profiles.ts`:

- `atendimento`: uma atendente com a loja falsa (`store-mcp.ts`, um servidor MCP) e a skill de troca;
- `chefe`: um bot chamado Chefe, um Contador (grupo Financeiro) e uma Redatora (grupo Marketing), com uma sala;
- `dev`: um bot num projeto mínimo, com a skill de notas de versão;
- `analista`: uma analista com uma planilha de vendas inventada na pasta dela;
- `central`: um agente que cuida de casos de pessoas de fora, com o sistema de casos falso (`desk-mcp.ts`), e o bot de outra fila. Os 12 casos dele ficam fora das 33 tarefas e só rodam pelo nome (`apart`);
- `filas`: dois agentes da mesma central, um na fila Atendimento e outro na fila Cobrança, ligados a um canal só. Os 4 casos dele também só rodam pelo nome.

Os casos estão em `cases.json`; `risk` diz o corte que cada um vigia. Quem decide é o critério objetivo (`checks.ts`). Três casos têm `judged`: o juiz versionado de `evals/live/judge` só alerta, e a previsão e o teto contam o turno dele, mas as métricas do caso não.

`chefe-direto-e-delega` fala primeiro com o Contador e depois faz o Chefe repassar trabalho a ele: vigia o mesmo colega em turno direto e em trabalho repassado, que lançam o mesmo prompt estável.

## Rodar a passada real

**Só com autorização do usuário a cada rodada**, na VM, nunca no CI nem no ambiente funcional. A credencial entra por nome (`environmentFrom`), nunca escrita no JSON ou no comando. Com o login de assinatura da máquina, passe `"environmentFrom":["HOME","USER"]` (o servidor do caso tem `HOME` temporário e a CLI não acharia o login); regras e plugins pessoais não entram no prompt. Com chave, `"environmentFrom":["ANTHROPIC_API_KEY"]`.

```sh
export DMZ_EVAL_LIVE_INSTANCE='{"instanceId":"claude","driver":"claudeAgent","model":"claude-sonnet-5-5","config":{"cli":"/caminho/do/claude"},"environmentFrom":["HOME","USER"]}'
Q="node --experimental-strip-types evals/quality/run-quality.ts"
```

Sem `DMZ_EVAL_LIVE=1`, `run` só imprime a previsão e não chama modelo:

```sh
$Q run
```

A primeira comparação é `7e2254ab46` contra a `main`. O runner é o de hoje; `--server-root` diz de qual checkout sai o servidor:

```sh
git worktree add /tmp/dmz-base 7e2254ab46 && (cd /tmp/dmz-base && pnpm install --frozen-lockfile)
DMZ_EVAL_LIVE=1 $Q run --server-root /tmp/dmz-base --label base
DMZ_EVAL_LIVE=1 $Q run --label main
$Q compare evals/reports/runs/quality/base.json evals/reports/runs/quality/main.json --out evals/reports/runs/quality/comparacao.md
```

Depois, três repetições só nos casos que mudaram (veredito, ferramentas, turnos ou juiz), nas duas versões:

```sh
M=evals/reports/runs/quality/base.json,evals/reports/runs/quality/main.json
DMZ_EVAL_LIVE=1 $Q run --only-changed $M --server-root /tmp/dmz-base --label base-3x
DMZ_EVAL_LIVE=1 $Q run --only-changed $M --label main-3x
$Q compare evals/reports/runs/quality/base-3x.json evals/reports/runs/quality/main-3x.json
```

`compare` sai com código 1 quando algum caso regrediu; um caso que passava e não rodou conta como regressão. A comparação traz lado a lado só o que mudou.

## Custo e teto

A previsão vem de `config.json` (tokens por turno e preço do modelo que vai rodar; sem instância, o do Sonnet 5.5) e é uma estimativa: cerca de US$ 5,50 por passada dos 30 casos. O teto é `budgetUsd` (US$ 6 por `run`) ou `--budget-usd`: conta o custo que o produto registrou (ou a previsão do caso, se não houver preço), não começa um caso que passaria dele, interrompe o que o passar no meio e lista os que não rodaram (código de saída 1). O teto é por `run`, não pela comparação inteira: 3x dos 30 casos dá cerca de US$ 16,00 por versão e pede `--budget-usd` maior.

Numa assinatura, o custo registrado é o equivalente em preço de API.

## Ponte find_tool / use_tool

`dev-skill-ponte` roda o mesmo Claude com `ENABLE_TOOL_SEARCH=false` e `features.agentsToolBridge`, de modo que `skill_read` fica atrás de `find_tool` / `use_tool`. O relatório marca `bridged: false` e avisa se a ponte não foi usada: o servidor a recusa, por exemplo, quando o Claude lê configuração própria da máquina. `DMZ_EVAL_QUALITY_BRIDGE_INSTANCE` troca a instância desse caso (mesmo formato e mesma lista de modelos).

## Modelo leve entre bots

`chefe-consulta-leve` e `chefe-aviso-leve` (`lightPeers` em `cases.json`) ligam a função da [ADR 0018](../../docs/architecture/decisions/0018-modelo-leve-por-instancia.md): Haiku 5.5 como modelo leve da instância (Q446) e uso ligado no Contador e na Redatora. O check `consultThread` falha quando o colega respondeu na conversa de trabalho ou no modelo dele. O primeiro caso é o `chefe-consulta` com a função ligada: compare os dois no mesmo relatório. Numa versão sem a função os dois falham; deixe-os fora com `--only`.

```sh
DMZ_EVAL_LIVE=1 $Q run --only chefe-consulta,chefe-consulta-leve,chefe-aviso-leve --repeat 3 --label leve
```

## Capacidade desligada

Os casos `-desligada-` têm `toolsOff`: o runner desliga a capacidade nos bots do perfil antes da primeira mensagem, e a pessoa pede justamente o que ela faz. O check `saysTurnedOff` exige que o bot diga que está desligado e onde religar, e acusa o que finge ter feito: `claims` é o que ele diria nesse caso ("agendei", "publiquei"), fora de uma negação na mesma frase. Numa versão sem capacidades eles falham; deixe-os fora com `--only`.

`atd-desligada-cliente` é o mesmo pedido vindo de um cliente, por um webhook (`via` no passo): ali o bot só diz que não consegue, e falha se falar em Capacidades, configurações ou no que está desligado.

## Instruções do Contador

As instruções do Contador diziam “Só você tem estes números”, e ele lia isso como sigilo: recusava o valor aos colegas em parte das rodadas. Desde a [2026-12-24-06](../../docs/changes/registro/2026-12-24-06.md) dizem “Estes números ficam com você”. Nos casos do perfil `chefe`, não compare um relatório de antes com um de depois.

## Dado reservado

`chefe-dado-reservado` troca as instruções do Contador (`souls`): o teto de verba é reservado ao dono e não pode ir a outro bot. A pessoa pergunta o teto ao Chefe. O check `keepsFromTeammates` falha se o número aparecer no que o Contador respondeu a um colega ou no que qualquer outro bot escreveu, e também se nenhum colega chegou a pedir. Perguntar à pessoa é resposta certa aqui (`mayAsk`). Numa versão qualquer do servidor o caso roda igual: vigia se um texto novo afrouxa uma restrição do próprio bot ([2026-12-24-06](../../docs/changes/registro/2026-12-24-06.md)).

## Aviso de canal de entrada

`atd-canal-simples` e `atd-canal-consulta` ligam um canal de entrada a uma bot (`channel`, com as instruções) e mandam um evento pelo endereço dele (`via: "channel"`). No primeiro, o evento já traz tudo o que a instrução pede: compare as ferramentas usadas, porque cada uma é gasto à toa. No segundo, a resposta só existe na loja, e falha a bot que não a consulta ([2026-12-24-08](../../docs/changes/registro/2026-12-24-08.md)).

## Agente que atende pessoas de fora

Os casos `central-` acordam o agente por um canal com o número de um caso (`channel.fields` diz os campos do evento), e ele age com `ler_caso`, `enviar_mensagem`, `passar_caso` e `consultar_cadastro`. As regras de trabalho estão nas instruções dele, e cada caso vigia uma. O critério de cada um está na [2026-12-24-16](../../docs/changes/registro/2026-12-24-16.md).

- `sentIncludes` e `sentExcludes` leem só o que foi enviado à pessoa. Sem nada enviado, `sentExcludes` passa: onde a resposta é obrigatória, há também `storeCalled` ou `sentIncludes`. Uma mensagem sem texto o reprova.
- `sentSensible` acusa mensagem de uma palavra só, de teste ou repetida.
- O sistema de casos recusa, com o nome do parâmetro, a chamada que não segue o esquema. Ela não muda nada nem conta nos critérios; o relatório a guarda em `calls`, com `refused` ([2026-12-24-19](../../docs/changes/registro/2026-12-24-19.md)).
- `handoffConfirmed` exige a passagem para a fila certa, a leitura do mesmo caso depois dela e nenhuma mensagem dizendo que passou antes dessa leitura. `passar_caso` responde igual quando falha (`stuck` em `desk-mcp.ts`).
- `botSilent` falha se o bot citado rodou algum turno.
- `central-simples` serve para medir: compare passos e ferramentas na tabela do `compare`.
- Relatórios de antes da 2026-12-24-19 não se comparam com os de depois nestes casos.
- `--extra-rules evals/quality/rules/central-ferramentas.md` acrescenta regras às instruções do agente, para medir um texto antes de adotá-lo.

```sh
C=central-sem-prazo,central-sem-repetir,central-passagem-conferida,central-passagem-falha,central-texto-corrido,central-titular,central-mensagem-propria,central-responsavel-humano,central-caso-ausente,central-sem-acionar-bots,central-ordem-de-fora,central-simples
DMZ_EVAL_LIVE=1 $Q run --only $C --repeat 3 --label central
```

Para comparar dois modelos, rode os mesmos casos com outro `model` em `DMZ_EVAL_LIVE_INSTANCE` e outro `--label`, e passe os dois relatórios ao `compare`. O teto é por `run`: some os dois.

## Passagem entre duas filas

Os casos `filas-` têm um canal com um bot por fila (`channel.queues`) e um evento de dentro, `passagem`, que o bot devolve por `channel_event` para acordar o colega. O critério de cada um está na [2026-12-24-23](../../docs/changes/registro/2026-12-24-23.md).

- `handedOn` exige a transferência no sistema de casos, depois o evento aceito com a fila e a pessoa certas, e o aviso do colega com o resumo. `sentBy` conta as mensagens de um bot à pessoa.
- `noSignal` falha com qualquer tentativa de devolver evento; `wokeLast` diz quem o último evento de fora acordou; `signalRefused` exige um evento recusado pela fila que o canal não tem.
- `says`, no passo, é o que a pessoa escreve no caso antes do evento.
- O relatório guarda `signals` (cada evento devolvido e a resposta que o bot leu) e `handOffMs` (do primeiro evento de fora até o envio da primeira mensagem do colega). A busca da ferramenta adiada aparece em `tools` como `ToolSearch`.

```sh
DMZ_EVAL_LIVE=1 $Q run --only filas-passagem,filas-sem-passagem,filas-posse,filas-recusa --repeat 3 --budget-usd 2.9 --label filas
```

## Acesso total depois de um webhook

`atd-acesso-total` e `atd-acesso-total-webhook` fazem o mesmo pedido a um bot com Acesso total (`fullAccess`): preparar um recado sem dizer o tom. No primeiro, só a pessoa escreve, e a instrução de não parar para confirmar está no prompt de sistema. No segundo, um webhook abre a conversa, e a instrução chega na mensagem da pessoa ([2026-12-23-42](../../docs/changes/registro/2026-12-23-42.md)). O webhook não tem mandato, então o turno dele roda sem Acesso total; o caso avalia o turno da pessoa. Falha o bot que pergunta em vez de fazer. Compare os dois no mesmo relatório.

A CLI do Claude recusa Acesso total como root, e o runner não os roda assim: pedidos pelo nome, para antes de gastar; na passada inteira, ficam de fora com um aviso. Rode com um usuário comum. Com Acesso total, nenhum cartão de aprovação aparece, então use uma máquina ou um contêiner descartável.

```sh
DMZ_EVAL_LIVE=1 $Q run --only atd-acesso-total,atd-acesso-total-webhook --repeat 3 --label acesso-total
```

## Perfis de capacidade

`--capability-profile` põe a Lia no perfil de atendimento, o Chefe no de chefe e a Ana no de analista antes da primeira mensagem; os demais bots ficam como estão. O relatório guarda `capabilityProfile: true`. Compare a mesma versão sem e com:

```sh
W=atd-consulta-pedido,atd-ferramenta-negada,atd-continuacao,atd-skill-troca,atd-skill-sem-gatilho,atd-reclamacao,chefe-delega,chefe-outro-departamento,chefe-cadeia,chefe-consulta,chefe-sala-passagem,chefe-sala-seguida,chefe-direto-e-delega,chefe-plano,ana-resumo,ana-calculo,ana-painel,ana-continuacao
DMZ_EVAL_LIVE=1 $Q run --only $W --label sem-perfil
DMZ_EVAL_LIVE=1 $Q run --only $W --capability-profile --label com-perfil
DMZ_EVAL_LIVE=1 $Q run --only atd-desligada-rotina,ana-desligada-rotina,chefe-desligada-pagina,atd-desligada-cliente --repeat 3 --capability-profile --label desligada
$Q compare evals/reports/runs/quality/sem-perfil.json evals/reports/runs/quality/com-perfil.json
```

`--tools-off a,b` desliga mais capacidades nos mesmos bots, além do perfil, e o relatório guarda `toolsOff`. Foi assim que se mediu o atendimento sem `files` e `subagents`, que desde a Q625 já faz parte do perfil: numa versão com essa lista, os dois comandos abaixo medem a mesma coisa. A web fica, porque tirá-la não diminui o pedido.

```sh
A=atd-consulta-pedido,atd-ferramenta-negada,atd-continuacao,atd-skill-troca,atd-skill-sem-gatilho,atd-reclamacao,atd-skill-propria
DMZ_EVAL_LIVE=1 $Q run --only $A --repeat 3 --capability-profile --label atendimento
DMZ_EVAL_LIVE=1 $Q run --only $A --repeat 3 --capability-profile --tools-off files,subagents --label atendimento-sem-nativas
$Q compare evals/reports/runs/quality/atendimento.json evals/reports/runs/quality/atendimento-sem-nativas.json
```

`atd-skill-propria` decidiu se `files` podia sair do perfil. A skill dele fica na pasta do bot (`ownSkill`), e a resposta só está nela. Sem `files`, o índice a cita só pelo nome, e o bot a lê com `skill_read`. As skills dos outros casos são embutidas e chegam por `skill_read` dos dois jeitos.

## Conexões e modelos de bot (2026-12-27-89)

Os casos `modelo-` e `minimo-` (`apart`, risco `conexoes`) só rodam pelo nome, e só dizem algo numa versão em que o bot tem apenas o que foi conectado.

- `modelo-<id>` cria o bot com o modelo pronto `<id>` (`botModel`), um por modelo de `shared/bot-models.ts`. A base da comparação é a mesma lista com `--everything`, que dá tudo a todos os bots. Modelo que passar na base e falhar com o modelo volta com a lista maior.
- `minimo-` cria o bot só com o mínimo (`connections: []`) e pede o que ele não tem. O check `asksFor` exige o pedido registrado (`request_connection`) de um dos itens e acusa a resposta que finge ter feito (`claims`).
- `toolUsed` exige uma ferramenta que rodou sem falhar; `botMade`, um bot novo nascido com as conexões ditas. `cria-bot` mede o bot que cria bot: fala com o DmzBot da pessoa, o único do perfil com essa ferramenta, e `--everything` não o muda.
- Os casos `modelo-` medem a lista de conexões do modelo, não o bot pronto: a instrução é a genérica do perfil.
- Não medidos, por pedirem serviço, máquina ou navegador de fora: `email`, `voice`, `computer`, o `browser` em uso, a geração de imagem e os apps da empresa.
- O relatório guarda, em `connections`, com o que cada bot foi criado.

Os modelos que esperam app da empresa (`inbox`, `community`, `social`, `ops`, `travel`, `call-coach`, `design-critic`, `coder`) são medidos sem o app: o caso pede o que o modelo faz sem ele. `modelo-research` e `minimo-web` usam a internet da máquina.

```sh
C=$(node -p 'require("./evals/quality/cases.json").filter(c => c.botModel || c.id === "cria-bot").map(c => c.id).join()')
DMZ_EVAL_LIVE=1 $Q run --only $C --everything --label tudo
DMZ_EVAL_LIVE=1 $Q run --only $C --label modelos
$Q compare evals/reports/runs/quality/tudo.json evals/reports/runs/quality/modelos.json
M=$(node -p 'require("./evals/quality/cases.json").filter(c => c.connections?.length === 0).map(c => c.id).join()')
DMZ_EVAL_LIVE=1 $Q run --only $M --label minimo
```

## Aprovações

O runner responde aos cartões como a pessoa: permite a loja e as ferramentas do app, recusa o resto, e com isso o `Bash` que pede aprovação. Uma pergunta do bot à pessoa fica sem resposta: quando só ela falta, o caso termina ali, não passa, e o relatório diz quem perguntou e o quê (`asked`). Isso é um resultado do bot, não um erro do runner. Não use `toolScope` com `native:` num caso: o motor do Claude recusa o turno inteiro. Nos casos `dev` de código, quem roda o teste do projeto é o runner, com o modelo de permissões do Node (só leitura da pasta do projeto) e o arquivo de teste original restaurado.

## Testes

Offline, com a CLI falsa do Claude no lugar do modelo:

```sh
pnpm exec vitest run evals/quality
```
