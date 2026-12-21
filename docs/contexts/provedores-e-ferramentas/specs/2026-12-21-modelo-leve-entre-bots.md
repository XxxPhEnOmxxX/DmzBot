# Spec — modelo leve para consulta e aviso entre bots (2026-12-21-14)

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-21-14 (feature, Provedores e ferramentas; toca Servidor e conversas e Interface e desktop) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/grilling.md), Q416–Q421 e Q442–Q446, "Todas recomendações" (21/12); [decisões do plano](../../../changes/decisions.md#plano-da-21-14) |
| Decisão duradoura | [ADR 0018](../../../architecture/decisions/0018-modelo-leve-por-instancia.md) |
| Plano | [plano](../plans/2026-12-21-modelo-leve-entre-bots.md) |

## Objetivo e experiência

Uma consulta (`coordinate_bots` com `consult: true`) ou um aviso (`reply: "none"`) entre bots hoje roda no modelo do bot que recebe, na mesma conversa de trabalho que ele tem com quem pediu (`server/index.ts:11542` e `:11561`; `server/host/work-thread.ts:16`). Turnos de bot sem ferramenta somam 18% do custo de bot no funcional, todos no Sonnet; uma consulta de três chamadas em conversa nova custa ≈ US$ 0,12 no Sonnet 5.5 e ≈ US$ 0,007 no Haiku 5.5 (estimativa do grilling).

Resultado: quem administra escolhe, por instância, um **modelo leve** do mesmo motor; cada bot liga ou desliga o uso dele; ligado, a consulta e o aviso que esse bot **recebe** rodam no modelo leve, numa conversa própria e permanente por destinatário, remetente e audiência de origem (Q442), fixa no modelo leve e sem ver o histórico de trabalho. Nada mais muda de modelo.

Critérios de sucesso: o custo da consulta cai sem queda na referência de qualidade (2026-12-21-15); nenhum turno troca de modelo no meio de uma conversa, salvo a queda única descrita abaixo.

## Escopo

Incluído:

- campo `lightModel` por instância, escolhido por quem tem `providers.manage`, entre os modelos do catálogo dessa instância;
- campo `lightPeerTurns` por bot, desligado por padrão, editado por quem edita o bot;
- parâmetro `model_tier` (`light` | `default`) em `coordinate_bots`;
- conversa de consulta: uma por destinatário, remetente e audiência de origem, com `openedBy.kind: "consult"`;
- queda para o modelo do bot, com aviso, quando o modelo leve é recusado ou bate no limite de escopo `model`;
- os dois controles na interface (tela do motor e configuração do bot), com i18n: saíram para a 2026-12-21-22 (Q448); até lá a função se liga pela API.

Fora do escopo (grilling):

- escolher um modelo específico do colega (Q421);
- modelo leve para trabalho, rotina, webhook, sala, meta e a retomada de quem pediu (Q416);
- prompt enxuto de consulta, que vira perfil do catálogo da 2026-12-16-03 depois de medido (Q421);
- ligar a função antes da 2026-12-21-15 (Q420): nenhum padrão a liga;
- consulta e aviso endereçados a uma sala (`group_id` ou remetente em sala): seguem como hoje (Q416, sala).

Dependências: nenhuma mudança precisa entrar antes. O "modelo reserva" da ADR 0017 §6 ainda não existe no código (2026-12-14-27 `aberta`); o modelo leve não depende dele e não o implementa.

## Design

### Quando a rota leve vale

Uma entrega de `coordinate_bots` a um destinatário vai pela **rota leve** quando tudo vale:

1. o modo é `consult` ou `notify` (`server/index.ts:11542`); o aviso entra pela mesma conversa de consulta (Q443);
2. `model_tier` é `light`, explícito ou por omissão; a omissão vale `light` para consulta e aviso;
3. o destino não é sala (`target.groupId` ausente) e `thread` é `standing` ou ausente; `thread: "new"`, um id de conversa, `answers`, `post` e a resposta a quem pediu (`answering`, `work-thread.ts:27-29`) seguem como hoje;
4. o destinatário tem `lightPeerTurns: true`;
5. a instância do modelo do destinatário (`bot.modelSelection.instanceId`) tem `lightModel`, que está no catálogo atual dela, não foi recusado por ela e não está retido por limite de escopo `model` (`limitTakeover.modelHeld`, a retenção que a troca para o reserva já usa).

Fora disso, a entrega segue exatamente como hoje (Q444): conversa de trabalho e modelo do bot. `model_tier: "default"` sempre segue como hoje. A rota leve não muda permissão, nível de aprovação, ferramentas nem prompt.

O aviso que responde a uma pergunta pendente do colega, ou que cabe no trabalho em curso que o remetente lhe deu, segue entregue ali, como hoje (`questionRouting.relay`); só o que sobra vai para a conversa de consulta.

### Conversa de consulta

- Uma conversa permanente por (destinatário, remetente, audiência de origem) (Q417 ajustada pela Q442), com `openedBy = { kind: "consult", botId, name, threadId, at }` e `modelSelection = { instanceId, model: lightModel, effort?, variant? }` gravados ao nascer (`store.createTask`, parâmetro `modelSelection`, `server/store.ts:2122`).
- A audiência entra na chave porque um turno lê só a própria audiência (charter de Servidor e conversas, "Não há conversa de equipe"); o filtro é o mesmo `startedHere` de hoje (`server/index.ts:11561`). `threadId` guarda a conversa do remetente que a abriu, para a regra de leitura (quem lê a origem).
- Ela não vê o histórico da conversa de trabalho: é outra conversa.
- O esforço é o do bot quando o modelo leve o oferece (`offeredEffortLevels`); senão, o padrão do modelo leve.
- **Conversa nova quando a escolha muda:** se o `lightModel` da instância, a instância do bot ou o `lightPeerTurns` mudam, a conversa de consulta viva deixa de servir; a próxima consulta abre outra (a anterior é fechada como as conversas de trabalho terminadas, `closedBy`). Assim a escolha "vale em conversa nova" (Q419) e o modelo de uma conversa nunca muda turno a turno.
- O tipo `kind: "consult"` é novo; o `kind: "pair"`, sem criador hoje, não é reaproveitado, porque o reparo de duplicadas (`server/store.ts:595-615`) junta por remetente sem audiência.

### Queda para o modelo do bot

Decidida pela Q445.


- **Recusa do modelo leve** (mesma regra de `refusesModel`, `server/quick-model-fallback.ts:13`): o turno roda de novo no modelo do bot com o mesmo id de turno, como o modelo rápido faz hoje; a instância guarda o modelo leve como recusado; a conversa de consulta é fechada; uma linha de aviso entra na conversa de consulta e no registro do turno; enquanto a recusa valer, a rota leve não vale para essa instância. Quem administra limpa a recusa ao salvar de novo o modelo leve.
- **Limite de escopo `model`:** o mesmo, sem marcar recusa. A queda cobre as duas formas como o motor o diz: o evento `runtime.error` com `limit: "model"` e a rejeição do `sendTurn` (`TurnUsageLimitRefusedError`), que o driver do Claude usa quando o limite vem antes de qualquer saída. O modelo fica retido por `limitTakeover.holdModel` até o limite acabar; aí a próxima consulta abre conversa nova no modelo leve.
- **Limite `model` depois de qualquer saída, pergunta ou ferramenta:** o turno não roda de novo, para não fazer nada duas vezes. Ele termina como hoje, a conversa de consulta continua aberta e o modelo fica retido; as consultas seguintes vão pela rota de hoje enquanto durar.
- Limite de escopo `engine` ou `credits` não troca de modelo (ADR 0017 §6.2): segue o tratamento de hoje.
- A queda acontece no máximo uma vez por turno; se o modelo do bot também falha, o turno falha como hoje.

### Eventos e dados

- Nenhum evento novo. A linha de aviso é mensagem de atividade na conversa de consulta, com texto do catálogo do servidor.
- `config.json` ganha `instances.<id>.lightModel` (opcional); `bots.json` ganha `lightPeerTurns` (opcional). O modelo leve recusado fica num arquivo do diretório de dados, junto aos modelos rápidos recusados (`refused-quick-models.json`), com chave própria.
- Sem migração (projeto sem instalação em produção; campos ausentes valem "desligado").

## Interfaces e UX

- **`coordinate_bots`** (`server/drivers/agents-catalog.ts:169`): propriedade nova `model_tier`, `enum: ["light", "default"]`, descrição curta em inglês: "consult or reply none: light (default) may use the teammate's lighter model; default, its own." Sem `oneOf`/`const` (invariante do charter). A validação de `server/drivers/agents-call.ts:255-261` aceita a chave; a rota interna (`server/index.ts:11697`) recebe `modelTier`.
- **Recibo:** quando a rota leve vale, o recibo diz "runs on <nome do modelo leve>"; quando não vale com `light` pedido, nada muda no texto (o bot não precisa saber por quê).
- **`PATCH /api/instances/:id`** (`server/routes/instances.ts`): `lightModel: string | null`, só com `providers.manage`; recusa 400 com motivo se o modelo não está no catálogo da instância. O estado da instância devolve `lightModel` e `lightModelRefused?: true`.
- **Bot:** `lightPeerTurns?: boolean` no perfil (`server/bot-profile.ts:43` e `:89`), editável por quem edita o bot.
- **Tela do motor** (`src/components/EnginesSettings.tsx` ou o editor da instância que ele abre): seletor "Modelo leve" com "Nenhum" e os modelos do catálogo; aviso visível quando recusado.
- **Configuração do bot** (`src/components/bot-settings/`, no padrão de `ReplyStyleField.tsx`): chave "Consultas e avisos de colegas no modelo leve", desabilitada com a explicação quando a instância do bot não tem modelo leve.
- Textos em `en` e `pt-br` (ADR 0008), Midnight e Daylight, tela larga e estreita (DESIGN.md).

## Segurança e operação

- Nenhuma credencial nova; a conta é a da instância (ADR 0017 §4).
- A conversa de consulta respeita a audiência: nunca junta conversas de pessoas diferentes.
- Log: uma linha por queda (`light model <id> refused|held on <instance>: <thread> runs on <model>`), sem texto da conversa.
- Registro de uso: o turno leve aparece com o modelo leve, como qualquer turno.

## Verificação e mudança

Medida: o caso `chefe-consulta-leve` e o `chefe-aviso-leve` da referência de qualidade usam o Haiku 5.5 como modelo leve, exceção à Q405 (Q446), com autorização a cada rodada.

Critérios observáveis:

1. Com `lightPeerTurns` desligado, ou sem `lightModel`, `coordinate_bots` com `consult: true` entrega na conversa de trabalho e no modelo do bot, byte a byte como hoje (teste de regressão).
2. Ligado, a consulta abre uma conversa `kind: "consult"` com o modelo leve; a segunda consulta do mesmo remetente, da mesma audiência, reusa a mesma conversa; outra audiência abre outra.
3. A conversa de consulta não contém mensagens da conversa de trabalho.
4. `model_tier: "default"` entrega como hoje.
5. Recusa do modelo leve no CLI falso: um turno só na conversa, rodado no modelo do bot, com a linha de aviso; a consulta seguinte vai pela rota de hoje.
6. Limite `model` no CLI falso: o mesmo, sem recusa gravada; depois de uma resposta, o turno não se repete e o modelo fica retido; `engine` não troca de modelo.
7. Trocar o `lightModel` faz a próxima consulta abrir conversa nova; o modelo de nenhuma conversa existente muda.
8. `tools/list` dos agentes muda só pela propriedade nova (goldens regravados e conferidos).
9. Na fixture isolada, com motor falso, o fluxo 2 e o 5 aparecem pela API e no feed.
10. Ligado, o aviso (`reply: "none"`) com `thread: "standing"` cai na mesma conversa de consulta; o aviso que responde a quem pediu segue na conversa de hoje (Q443).

Charter: na entrega, o de Provedores e ferramentas ganha o termo **Modelo leve** e o índice desta spec e da ADR; o de Servidor e conversas ganha a conversa de consulta na lista "Não há conversa de equipe" e em "Linguagem".
