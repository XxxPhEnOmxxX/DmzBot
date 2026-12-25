# Spec — canal de entrada plugável (2026-12-22-15)

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-22-15 (feature, Integrações e serviços auxiliares; toca Servidor e conversas, Provedores e ferramentas e Interface e desktop) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-22-15-canal-de-entrada/grilling.md), Q501 a Q547 |
| Decisão duradoura | [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md), aceita em 2026-12-22 |
| Plano | [plano](../plans/2026-12-22-canal-de-entrada.md) |

## Objetivo e experiência

Hoje um sistema externo só alcança um bot por webhook, e cada aviso abre uma conversa nova ou cai na única conversa daquele webhook. O primeiro caso real precisou de um serviço à parte, a ponte, que conhece os campos de um sistema só.

Resultado: uma pessoa, pela tela ou conversando com um bot, liga qualquer sistema a um ou mais bots. Ela diz de onde vêm os eventos, o que identifica cada assunto, o que merece acordar alguém e quem acorda. O bot recebe só o que interessa, na conversa daquele assunto, e age com as ferramentas dele.

Três jornadas:

1. **Pela conversa.** A pessoa pede ao bot para reagir a um sistema. O bot monta o fluxo, testa com uma amostra e pede a aprovação para ligar. A pessoa cola o endereço no sistema.
2. **Pela tela.** A pessoa importa um fluxo pronto ou cria um em lista, testa e liga.
3. **No dia a dia.** Três eventos seguidos do mesmo assunto viram um turno. Um evento que só muda o estado não gasta modelo. Quando o assunto encerra, a conversa também encerra.

Cada escolha pesa três coisas juntas: tokens, qualidade das respostas e latência.

## Escopo

Incluído:

- o documento do fluxo, com fonte por webhook e por sondagem (Q518);
- vários destinos por canal, cada um um bot, uma lista de bots ou um departamento; conversa por assunto, espera e junção;
- tela em lista, ferramenta do bot, amostra e modo de teste;
- importar e exportar;
- registros de tipos, para acrescentar regra, condição, fonte ou nó com pouco código (Q547);
- execução da sondagem e, depois, o quadro por nós, em entregas próprias.

Fora do escopo:

- ação do canal no sistema externo (Q508) e aprovação humana por ação (Q520);
- código, laço, conta ou transformação livre no fluxo; plugin de terceiros; corpo em XML ou `multipart`;
- repetir passos do Skill Burger: depois de acordar, passos fixos são dele;
- converter os gatilhos de aplicativos conectados;
- sala como destino (Q535): o formato aceita o acréscimo depois;
- converter ou retirar o webhook por bot: ele continua, e a conversão é mudança própria (Q530).

### Limites declarados

| Limite | Depende de |
| --- | --- |
| Canal que pertence a um grupo (o dono, não o destino): feito na F6c da 2026-12-13-11 (ver “Canal de um grupo”) | 2026-12-13-11 |
| Bot que precisa agir sem ninguém olhando: o autor responsável tem de ter `bots.trust`, porque sem ela o turno roda em “perguntar” (ADR 0012, item 1.6) | tarefa 6 da 2026-12-14-28, que aplica o nível |
| Criar canal exige `webhooks.create` e, hoje, também `bots.manage` | 2026-12-13-12, que retira o desconto |
| Sondagem que chama servidor MCP do bot | fatia F11 do plano; ver [MCP fora de um turno](#mcp-fora-de-um-turno) |

O formato também não expressa estes casos. Cada um tem um contorno:

| O que não cabe no fluxo | Contorno |
| --- | --- |
| Muitos eventos em pouco tempo (“N em M minutos”); ver o [custo de acrescentar](#prova-três-acréscimos) | alarme no próprio sistema, ou script de sondagem, que guarda estado e devolve um item quando a conta passa |
| Acordar porque algo **não** chegou | script de sondagem, que compara a hora do último item |
| Um evento com vários assuntos sem uma lista no corpo | adaptador externo que manda um evento por assunto |
| Um evento que acorda dois destinos: cada saída de um nó leva a um só nó, então, na primeira entrega, um evento acorda um destino só | nenhum no canal. O bot de destino pode repassar, ou o sistema manda um evento para cada canal, se souber chamar dois endereços |
| Chave de JSON com ponto no nome, que o caminho leria como dois níveis | adaptador |
| Assinatura em esquema fora dos dois de HMAC | adaptador, ou uma entrada nova em `auth` |
| Texto que começa com um valor, como o nome de uma branch | lista dos valores com `in`, quando são poucos; senão, adaptador, ou o bot decide, ao custo de um turno |

Os contornos por script só existem depois da F10.

**Para liberar dois destinos por evento** seria preciso aceitar mais de uma ligação por saída e decidir três coisas: um assunto com uma conversa por destino, o teto e a conta de repetidos por destino, e o que o estado do assunto significa quando só um deles encerra.

## Vocabulário

| Termo | Significa | Exemplo em manutenção | Exemplo em monitoramento |
| --- | --- | --- | --- |
| Fonte | sistema e modo de chegada | sondagem do sistema de ordens | webhook |
| Evento | fato com tipo, id e hora | ordem mudou | alarme disparou |
| Assunto | o que continua entre eventos, dado pela chave | número da ordem | regra e recurso |
| Destino | bot, lista de bots ou departamento escolhido por um valor do evento | por região | por serviço |
| Regra | caso que decide o efeito | | |
| Estado do assunto | aberto, silenciado ou encerrado, com campos guardados | concluída = encerrado | normalizou = encerrado |

Um assunto é aquilo de que os eventos falam ao longo do tempo. No exemplo abaixo, o assunto é a ordem de serviço; num sistema de atendimento, seria o ticket. O fluxo deste exemplo é o de [Documento do fluxo](#documento-do-fluxo).

| Evento que chega | Assunto | O que o canal faz |
| --- | --- | --- |
| ordem 501 criada | ordem 501, novo | escolhe o destino pela região, abre a conversa e acorda o bot |
| ordem 502 criada | ordem 502, novo | abre outra conversa, sem misturar com a 501 |
| ordem 501 mudou de situação duas vezes em 4 s | ordem 501, aberto | junta as duas e acorda o mesmo bot uma vez, na mesma conversa |
| ordem 501 ganhou um responsável humano | ordem 501, silenciado | só atualiza o estado; ninguém acorda |
| anotação na ordem 502 | ordem 502, aberto | acha a mesma ordem, embora o dado venha em outro lugar do corpo, e acorda o bot dela |
| ordem 502 concluída | ordem 502, encerrado | encerra a conversa; ninguém acorda |

“Assunto” é o termo destes documentos. O da tela pode mudar na F8, sem mudar o formato.

Nenhum nó, campo, tela ou texto do produto usa termo de um ramo de negócio. Os nomes de campos de um sistema só aparecem dentro do fluxo dele. Um teste recusa termos de atendimento em `server/event-channels/`, em `shared/event-channel.ts` e nos textos de tradução do canal.

## Documento do fluxo

As chaves são em inglês, como o código; a tela as mostra traduzidas.

```json
{
  "format": 1, "id": "work-orders", "version": "1.0.0", "name": "Ordens de serviço", "perDay": 500,
  "nodes": [
    { "id": "in", "type": "source", "mode": "webhook", "auth": { "kind": "header-secret" },
      "body": "json", "verify": { "kind": "none" },
      "event": { "type": "event", "types": ["OrderChanged", "NoteAdded"], "id": ["eventId"], "at": "sentAt" },
      "fields": {
        "order": { "kind": "id", "path": { "NoteAdded": "note.order.id", "*": "order.id" } },
        "status": { "kind": "choice", "values": ["new", "doing", "closed", "canceled"],
                    "path": { "NoteAdded": "note.order.status", "*": "order.status" } },
        "assignee": { "kind": "id", "path": { "NoteAdded": "note.order.assigneeId", "*": "order.assigneeId" } },
        "region": { "kind": "id", "read": ["lowercase"], "path": { "NoteAdded": "note.order.region", "*": "order.region" } },
        "updated": { "kind": "date", "path": { "NoteAdded": "note.createdAt", "*": "order.updatedAt" } },
        "note": { "kind": "text", "path": { "NoteAdded": "note.text" } } } },
    { "id": "order", "type": "subject", "key": ["order"], "order": "updated",
      "keep": ["status"], "conversation": "per-subject", "idleHours": 168 },
    { "id": "rules", "type": "decide", "cases": [
      { "port": "done", "when": [{ "field": "status", "is": "in", "value": ["closed", "canceled"] }] },
      { "port": "taken", "when": [{ "field": "assignee", "is": "filled" }] },
      { "port": "opened", "when": [{ "field": "status", "is": "equals", "value": "new" }] },
      { "port": "news", "when": [{ "field": "status", "is": "changed" }] },
      { "port": "noted", "when": [{ "field": "note", "is": "filled" }] } ] },
    { "id": "close", "type": "state", "set": "closed" },
    { "id": "mute", "type": "state", "set": "silenced" },
    { "id": "gather", "type": "wait", "ms": 4000 },
    { "id": "call", "type": "wake", "by": "region",
      "to": [{ "value": "north", "slot": "north-team" }, { "value": "south", "slot": "south-team" }],
      "fields": ["order", "status", "note"], "distribute": "least-busy",
      "needs": ["mcp:orders"], "instructions": "Leia a ordem e diga o próximo passo.", "perMinute": 20 } ],
  "links": [["in", "order"], ["order", "rules"], ["rules.done", "close"], ["rules.taken", "mute"],
            ["rules.opened", "gather"], ["rules.news", "gather"], ["rules.noted", "gather"], ["gather", "call"]]
}
```

O documento é a parte que viaja. A **instalação** do canal guarda à parte o que é local: dono, autor, segredo, qual bot ocupa cada vaga (`slot`), ligado ou pausado e revisão. A posição dos nós no quadro é de cada pessoa e fica no navegador dela, fora do documento e do servidor (Q589).

Todo nó aceita `name`, opcional, com até 60 letras (Q590): é como a pessoa chama o passo na tela. Não muda o que o nó faz, não pede cartão e não entra no aviso ao bot.

### Os sete nós

| Nó | Faz | Campos |
| --- | --- | --- |
| `source` | recebe ou busca; diz onde está cada dado | `mode`, `auth`, `body` e `verify`, ou `poll`; `event`; `fields`; `internal`, os [eventos de dentro](#eventos-de-dentro) |
| `split` | separa uma lista do corpo em eventos | `items`; valem os 100 primeiros, e o registro diz quantos ficaram de fora e por quê |
| `subject` | acha o assunto, um por caminho; guarda campos para comparar | `key`, `order`, `keep`, `conversation`, `idleHours`, `perDay`, `internalPerDay` |
| `decide` | casos em ordem; vale o primeiro que casa | `cases` |
| `state` | muda o estado do assunto | `set`: `noted`, `silenced`, `open`, `closed` |
| `wait` | junta eventos do assunto; depois dele só vem `wake` | `ms`, de 0 a 600.000 |
| `wake` | acorda o destino | `by`, `to`, `fields`, `needs`, `instructions`, `perMinute`, `distribute`, `tellAfterMinutes`, `maxWaiting` |

**Os três efeitos da Q503:** chegar a `wake` acorda; chegar a `state` só atualiza; porta sem ligação, ou nenhum caso que case, ignora. Todo ignorado é contado com o motivo.

**Destino único:** sem `by`, `to` tem um item só, sem `value`. Com `by`, todo item tem `value`.

### Campos nomeados

O mesmo dado pode morar em lugares diferentes conforme o tipo do evento (Q540). Por isso a fonte dá um nome a cada dado, e `subject`, `decide` e `wake` usam só o nome.

- **Caminho:** `path` diz onde o dado está em cada tipo; `*` vale para os tipos sem linha própria. São nomes separados por ponto, mais `@header.<nome>` para cabeçalho. Depois de `split`, o caminho parte do item, e `@body.` parte do corpo inteiro. Um caminho nunca é expressão. O id do evento aceita a mesma forma por tipo.
- **Tipos aceitos:** `types` os lista. Outro tipo é ignorado e contado. `types` e `event.type` vêm juntos; sem eles, só `*` vale.
- **Tipo do valor (`kind`):** `id` (até 64 letras, números e `._:-`), `number`, `boolean`, `date`, `choice` (lista de valores do fluxo) ou `text`.
- **Leitura fechada (Q543):** `read` aceita `trim`, `lowercase`, `digits`, `epoch-seconds` e `epoch-ms`, aplicados nessa ordem antes de qualquer uso. Os valores escritos nas regras passam pela mesma leitura.
- **Hora em número:** `epoch-seconds` e `epoch-ms` leem os segundos ou milissegundos desde 1970 como data. Só valem em campo `date`. Uma data já escrita em ISO 8601 passa como está, para a regra continuar legível.
- **Vazio é nulo,** com ou sem `read`: formulário manda vazio o campo que ninguém preencheu.
- **Dado pessoal:** `personal: true` marca o campo uma vez, para todos os usos.

Ausente e nulo são diferentes:

| Situação do campo | O que acontece |
| --- | --- |
| sem caminho para aquele tipo de evento | não se aplica: a condição é falsa, e ele não vai no aviso |
| com caminho, mas ausente no corpo | formato inesperado, quando a chave, o `order`, uma regra ou o destino o usa |
| o mesmo, com `optional` | conta como nulo |
| valor que não cabe no `kind` | formato inesperado na chave, no `order`, na regra ou no destino; no aviso, sai como “omitido: tipo inesperado” |

**Formato inesperado** não acorda ninguém e aparece no registro.

### Regras

Os operadores são uma lista fechada: `equals`, `not-equals`, `in`, `not-in`, `filled`, `null`, `absent`, `changed`, `above` e `below`. `absent` é o único que aceita campo ausente.

- **`changed`** compara com o campo guardado em `keep`. No primeiro evento do assunto não há anterior, e o resultado é falso.
- **`keep`** aceita só os tipos `id`, `number`, `boolean`, `date` e `choice`, nunca `text` nem campo pessoal.
- **`order`** do assunto só aceita `date` ou `number`.
- **`above` e `below` (Q544)** valem para `number` e `date`. A comparação é estrita: “10 ou mais” se escreve com um caso `below` 10 antes.
- **Número** é decimal com ponto. **Data** é ISO 8601, comparada como instante: sem fuso, é UTC; só com o dia, é a meia-noite UTC. Nulo não é maior nem menor.
- **O valor comparado é uma constante do fluxo**, nunca outro campo nem “agora”. Dois campos que deviam ser iguais e não são não viram formato inesperado. Como cada nome tem um só caminho por tipo, a chave e o destino saem sempre do mesmo lugar.
- **A regra olha o valor, não a passagem pelo limite.** Se o sistema manda um evento a cada leitura baixa, cada um acorda, até o teto. Para avisar uma vez, a regra usa um campo de situação com `changed`.

### Eventos de dentro

Além do que chega do sistema, a fonte pode declarar até 10 tipos que nascem no DmzBot, sempre sobre um assunto que já existe (mudança [2026-12-24-15](../../../changes/registro/2026-12-24-15.md)):

| Origem | Quem produz | Leva |
| --- | --- | --- |
| `bot` | o bot acordado, pela ferramenta `channel_event` | os campos cujo caminho cita o tipo, com no máximo um texto, de até 500 caracteres |
| `failed` | o servidor, quando o turno do assunto falha de vez | os últimos valores conhecidos do assunto |
| `unanswered` | o servidor, quando uma pergunta do bot passa do prazo, de 5 minutos a 7 dias; a pergunta é retirada | os mesmos |

- **Caminho:** o evento entra no nó `subject` que criou o assunto e segue pelo mesmo motor. Nunca abre nem reabre assunto. Um pedido externo com o nome de um tipo de dentro conta como tipo não declarado.
- **`@type`:** um campo `choice` com `path: { "*": "@type" }` recebe o nome do tipo, de fora ou de dentro, para as regras. Um evento do servidor só acorda ou muda estado por uma saída do `decide` cuja regra cita o tipo dele.
- **Passagem:** quando um evento de dentro, do bot ou do servidor, acorda outro destino, o assunto fica com esse destino, mesmo que o próximo evento de fora aponte para o antigo. Outra passagem, um evento de fora que aponta para um terceiro destino, o encerramento, o destino que saiu do fluxo ou ninguém ali poder responder a desfazem.
- **Valores guardados:** enquanto o assunto está aberto, o canal guarda cifrado o último valor de cada campo que não é pessoal nem texto. O aviso de um evento de dentro completa com eles os campos que faltam, marcados como “last known”. Uma chave de assunto pessoal não é guardada.
- **Teto:** `internalPerDay`, 10 por assunto em 24 horas se nada for dito, de 1 a 100, soma as três origens. Cheio, o aviso é segurado e o autor é avisado; uma regra que encerra ou silencia vale mesmo assim. Um evento de fora nunca espera por ele.
- **Sem regra que trate,** a falha e a pergunta vencida avisam o autor.
- **Quando o bot pode devolver:** no turno que o canal abriu e, em conversa por assunto, na resposta de uma pessoa a um cartão que esse turno deixou aberto. Uma mensagem escrita na conversa não basta.

Limites: a pergunta que um colega faz em outra conversa, enquanto o bot do canal espera por ele, não tem prazo; e, se o servidor reinicia durante essa espera, o turno retomado não pode devolver evento.

### Assunto opcional

Um formulário ou um relatório avulso não continua nada (Q545).

- Sem o nó `subject`, cada evento é tratado sozinho e abre a própria conversa, que encerra quando o turno termina. É o evento isolado da Q504.
- `decide` e `wake` valem sem `subject`. `state` e `wait` o exigem, e `changed` também.
- Repetidos, tetos, pausa, registro e destino em grupo continuam valendo. No grupo, um evento conta como aberto até o turno terminar.
- **Custo:** todo aviso é uma conversa nova, de cerca de 36 KB. A tela e a ferramenta dizem isso.

### Campos do aviso

- O aviso leva só os campos listados em `wake.fields`, com o tipo conferido.
- Um campo sem `personal` cujo valor parece e-mail ou telefone sai do aviso, com o motivo no registro. É uma rede de proteção, não a classificação: quem configura marca o campo.
- `text` conta como texto de terceiros. Incluir um campo `text` ou `personal` é o caso 3 da Q514.

### Validação

Uma função só, usada pela tela, pela ferramenta do bot e pela importação. Ela recusa com o nó e o motivo:

- nenhuma ou mais de uma fonte, ciclo, saída com duas ligações, nó solto ou mais de 30 nós;
- ligação entre tipos que não se ligam; caminho que não termina em `state`, `wake` ou porta livre;
- `state`, `wait` ou `changed` sem `subject` antes;
- nome de campo desconhecido, tipo fora de `types`, ou chave do assunto sem caminho para algum tipo aceito;
- tipo de dentro sem `subject`, com o nome de um tipo de fora, repetido em `failed` ou `unanswered`, ou cujo trecho no aviso passe de 2.000 bytes;
- tipo, operador, modo ou opção desconhecidos, ou chave a mais;
- documento acima de 64 KB ou de 20 níveis, instruções acima de 20.000 caracteres ou algo com forma de segredo;
- `perMinute` fora de 1 a 120, `perDay` fora de 1 a 10.000, `tellAfterMinutes` fora de 1 a 1.440, `maxWaiting` fora de 1 a 1.000.

Repetidos, estado silenciado, tetos, pausa e registro são do núcleo. Não são nós, e um fluxo não consegue omiti-los.

## Como o canal cresce

Pedido do usuário (Q547): “devemos implementar uma estrutura que seja fácil implementar novas regras, novas condições, novos tipos de integração, novos tipos de nós no canal”.

**Para quem é fácil.** Para quem desenvolve o DmzBot. Os registros são código do produto: não há plugin de terceiros carregado em execução nem nó de código (Q509, Q511). Um tipo novo entra por mudança própria, pequena. O que vem de fora entra como fluxo, que é dado, ou por um adaptador.

### Registros

Cada tipo é uma entrada num registro, em `server/event-channels/registry/`. O motor, o validador, a comparação, o `guide` e a tela percorrem os registros e não citam tipo nenhum pelo nome.

| Registro | Entradas da primeira entrega |
| --- | --- |
| nós | os sete |
| operadores | os dez |
| modos de fonte | `webhook`, `poll` |
| origens de evento de dentro | `bot`, `failed`, `unanswered` |
| listas pequenas | autenticação, verificação do endereço, formato do corpo, leitura, tipo do valor, distribuição, chamada da sondagem e páginas da sondagem |

Nó, operador e modo de fonte têm um arquivo por entrada. Cada lista pequena tem um arquivo só. Toda entrada declara:

| Parte | Serve a |
| --- | --- |
| `name` e `since` | formato e compatibilidade |
| `options` (zod) | validação dos campos |
| `form`: campos, controle de cada um e chaves de tradução | tela em lista e quadro |
| `guide`: uma linha e o detalhe | ferramenta do bot |
| `approval`, por opção: livre, um dos casos, `guard` (pede cartão só onde a entrada decide silenciar ou encerrar) ou uma função de antes, depois e uso | os cinco casos da Q514 |
| `examples`: um válido e um inválido; numa entrada sem opções, o inválido é uma opção a mais | testes e `guide` |
| `samples`, nas listas `body`, `read` e `kinds`: o que a função aceita, devolve e recusa | testes |
| **nó:** `links` (estágio que recebe e entrega, e `ways`, as saídas; nunca o nome de outro nó), `run` ou `unpack`, e `reads`: os campos que lê e para quê | grafo, motor, modo de teste e comparação |
| **nó:** `icon`, de uma lista fechada de ícones do Lucide | quadro e lista |
| **operador:** `kinds`, `needs` e `test` | regras; `needs` diz se exige valor, assunto ou memória |
| **modo de fonte:** `connector` | qual conector entrega o evento |

- **`run` é uma função pura** e devolve uma de quatro coisas: seguir por uma porta, terminar num efeito, **pausar** ou dizer que o formato é inesperado. `wait` usa a pausa. Separar é de `unpack`, que roda antes de o tipo, o id e os campos serem lidos.
- **`memory`, opcional:** a entrada declara o que guarda por assunto e como atualiza a cada evento, antes da decisão. `changed` é o primeiro uso. A regra vê o valor de antes e o de depois. Fica numa coluna só do assunto, com até 8 KB por entrada, sem texto nem dado pessoal: 20 campos de 200 caracteres passam de 4 KB. Acima do limite, fica a memória anterior.
- **`ways` é dado, e não função:** nomes fixos, ou uma saída para cada item de uma opção. O servidor e a tela leem o mesmo. Uma saída de nome fixo tem texto em `en` e `pt-br`.
- **O catálogo diz, de cada nó,** o que ele recebe e entrega, as saídas e o ícone. Com isso a tela oferece só os próximos passos possíveis; quem decide continua sendo o validador.
- **A tela** recebe a descrição em `GET /api/event-channels/catalog`. Um tipo novo aparece na lista e no quadro sem código próprio, desde que use os controles que já existem.
- **O `guide`** sem argumento traz só uma linha por entrada; o detalhe vem por nome. Assim, um tipo novo quase não pesa na conversa.
- **As proteções do núcleo ficam fora dos registros.** Nenhuma entrada as desliga.

### Testes de completude

Um teste percorre todos os registros e falha se uma entrada não tiver:

- esquema, e um controle no `form` para cada campo dele;
- classificação nos cinco casos para cada campo. Em execução, o que não estiver classificado pede cartão;
- texto de `guide`, e rótulos em `en` e `pt-br`;
- exemplo válido que o validador aceita e exemplo inválido que ele recusa;
- `since` com uma versão do DmzBot.

O teste de vocabulário lê também os nomes, os guias e os rótulos.

**O custo real de um operador novo** é um arquivo, o teste dele, uma linha no índice do registro e os textos nos dois catálogos de tradução. Motor, validador, tela e ferramenta não mudam. O índice é uma lista escrita, e não uma varredura de pasta, para a falta de um tipo aparecer na revisão.

### Compatibilidade do formato

- `format` só sobe quando um documento antigo deixaria de valer. Subir exige um conversor do anterior.
- Acrescentar tipo, operador ou opção não sobe. A opção nova é facultativa, e a falta dela mantém o comportamento de antes.
- O significado de um nome publicado não muda. Comportamento diferente ganha nome novo.
- Ao exportar, o servidor grava em `requires` a maior versão `since` entre as entradas usadas. Um DmzBot antigo não teria como saber em que versão um tipo desconhecido surgiu.
- Ao importar, um tipo desconhecido é recusado com o nome dele e a versão de `requires`. Num arquivo escrito à mão, sem `requires`, a recusa traz só o nome.
- Documentos de cada `format` ficam guardados como exemplos nos testes e nunca são editados. Todo DmzBot novo tem de aceitá-los.

### Prova: três acréscimos

| | Operador “N eventos em M minutos” | Fonte por fila de mensagens ou e-mail | Nó “enriquecer”, que busca dados antes de decidir |
| --- | --- | --- | --- |
| Arquivos novos | um em `operators/`, com `memory` dos últimos N horários de chegada | um em `sources/` e o conector que recebe e entrega o evento | um em `nodes/` e o executor da busca, sobre as chamadas da F10 |
| Muda no que existe | índice e traduções | índice, traduções, conferência ao ligar e composição do servidor | índice, traduções e a retomada da pausa, que passa a esperar trabalho e não só tempo |
| Testes | janela, limite, reinício e repetido | conector contra um servidor falso, entrega sem perda e credencial | falha, demora, reinício e modo de teste sem chamar |
| Não muda | motor, validador, tela, ferramenta | motor, regras, conversa | validador, tela, regras |
| Decisão do usuário | contar por assunto ou por canal; avisar uma vez por janela ou sempre | dependência nova, credencial, rede e, no e-mail, anexos e remetente falso | autoridade da busca, se pode chamar ferramenta que escreve, e o que fazer quando falha |

**O que os registros não resolvem.** Só o primeiro caso cabe num arquivo. Uma fonte nova sempre traz um conector, e um nó que sai do servidor sempre traz execução, falha e credencial. Também pedem mudança no núcleo um efeito além dos três da Q503, a memória do canal inteiro e um controle de tela inédito.

## Caminho de um evento

1. **Receber.** O endereço é `POST /hooks/ch_<id>`, no receptor que já existe, pelo encaixe `door` de `server/webhook-ingress.ts`. A autenticação é por segredo em cabeçalho ou por HMAC-SHA256, em `hex` ou `base64`, com cabeçalho e prefixo escritos no fluxo. `hmac-sha256` assina o corpo. `hmac-timestamp` assina hora, separador (`dot` ou `colon`) e corpo, com `v0` ou `v1` na frente quando o sistema usa; a hora vem em `timestampHeader`, em segundos, e a requisição a mais de `toleranceSeconds` de agora (300; de 30 a 900) é recusada. O segredo no caminho do endereço vale para sistemas que não mandam cabeçalho. O corpo é JSON ou formulário (`application/x-www-form-urlencoded`), até 256 KB (Q542). O formulário vira um objeto de um nível, nome repetido vira lista, e todo valor chega como texto, que o `kind` converte ou recusa. A assinatura é conferida nos bytes recebidos.
2. **Normalizar.** `split`, tipo, id, hora e campos nomeados. Sem id, o fluxo pode compor um com vários campos.
3. **Achar o assunto,** se o fluxo tiver um. Sem valor para a chave, é formato inesperado.
4. **Decidir.** O motor é puro: recebe o fluxo, o evento e o estado; devolve o efeito e o caminho percorrido. O modo de teste usa o mesmo motor.
5. **Aplicar numa transação:** repetido, estado, lote em espera e registro.
6. **Responder `202`** depois da gravação e antes do turno, sem dizer o que o evento fez. Num canal nunca ligado, o evento com o segredo certo só vira [amostra](#amostra-e-modo-de-teste), e a verificação do endereço já responde.

| Resposta | Quando |
| --- | --- |
| 401 | segredo errado, ausente ou no lugar errado; canal que não existe; `GET` que não é verificação; verificação recusada. É a mesma resposta, depois da mesma conferência, feita contra um segredo fictício quando o canal não existe |
| 413 | corpo acima do limite, antes da autenticação e em qualquer endereço de canal |
| 503 | a chave do canal se perdeu: em todos os endereços de canal, para o sistema tentar de novo |
| 400 | segredo certo e corpo ilegível; o registro ganha uma linha sem conteúdo, se o canal já foi ligado |
| 500 | falha ao gravar, sem detalhe |

Uma recusa não vai para o banco: só a contagem e a hora da última ficam, na memória.

**Verificação do endereço (Q541).** Alguns sistemas só aceitam o endereço depois de um teste. `verify.kind` diz como responder:

| Modo | O que faz |
| --- | --- |
| `none` | só aceita `POST` de evento; é o padrão |
| `query-echo` | responde a um `GET` com o valor do parâmetro escolhido; pode exigir um token em outro parâmetro |
| `body-echo` | responde a um `POST` com o valor do campo escolhido, quando outro campo tem o valor que marca a verificação |

O risco é devolver o que veio de fora. O eco só sai depois de conferir o segredo, a assinatura ou o token. Ele tem até 256 letras, números e `._~-`, vai como texto puro e não é guardado. A verificação não cria evento, não muda estado e não acorda ninguém. O token é segredo do canal, fora do documento. Um sistema que exige resposta calculada fica com adaptador.

**Repetidos.** O mesmo tipo de evento com o mesmo id, no mesmo canal, em sete dias, não gera aviso novo. Dois itens de um corpo com o mesmo id não são repetidos um do outro. Um repetido que silencia ou encerra ainda aplica o estado, o que é seguro repetir.

**Fora de ordem.** Com `order`, um evento mais velho que o último aplicado não reabre nem altera o estado; fica como “atrasado”. Com `order` nulo, não há o que conferir.

**Silenciado e encerrado.** O núcleo confere o estado antes de todo aviso, na decisão e de novo quando a espera acaba. Silenciar ou encerrar apaga o lote em espera. Um turno em curso termina: o canal não o interrompe.

**Reabrir.** Só um nó `state` com `open` tira o silêncio. Um evento que leve a `wake` num assunto encerrado abre um assunto novo com a mesma chave, em conversa nova. A memória continua: uma ordem encerrada que volta a mudar de situação conta como `changed`.

**Tetos.** O padrão é de 20 avisos por minuto por destino (`perMinute`, no nó `wake`), 500 por dia por canal (`perDay`, no documento) e 50 por dia por assunto (`perDay`, no nó `subject`), todos ajustáveis no fluxo. Se mais de um nó `subject` leva ao mesmo `wake`, vale o menor. O dia são as últimas 24 horas. Passar do teto segura o lote até haver espaço e avisa o autor: um aviso por canal e motivo a cada 24 horas, ou a cada hora no limite por minuto, com a contagem do que foi segurado desde o anterior. O cartão compara o teto por assunto que vale em cada `wake`, seja qual for o nó que o define. Eventos que mudam estado são sempre processados, mesmo no teto e com o canal pausado: perdê-los faria o bot agir num assunto que já saiu das mãos dele.

**Pausa.** Com o canal pausado, ninguém acorda e nenhum campo fica guardado: o lote que esperava é apagado, com a execução que já estava na fila. O assunto fica marcado com quantos avisos perdeu e a hora do primeiro, sem valores, e o canal mostra os marcados. A marca sai quando o próximo turno do assunto começa, que a recebe, ou quando um evento encerra o assunto. Ao retomar, acorda uma vez cada assunto marcado que segue aberto e tem conversa com o bot do destino, dentro dos mesmos tetos; dos demais, o autor recebe só a contagem.

**Destino que muda na espera.** O lote vai para o destino mais novo.

**Laço.** Quando o bot age no sistema, o sistema pode mandar um evento de volta. O fluxo precisa distinguir a origem por um campo. Se a pessoa declara que o sistema não a distingue, ligar exige `perMinute` de no máximo 5.

## Assunto, conversa e fila

### Conversa

- Uma conversa por canal, bot e assunto, reaproveitada a cada aviso (Q504). `conversation: "per-event"` abre uma nova por aviso, que encerra quando o turno termina.
- Encerra por `state: closed` ou depois de `idleHours` sem evento. O próximo aviso abre outra. Também encerra quando o canal ou o histórico é apagado, ou quando a chave de cifra é trocada. Se uma pessoa apaga ou fecha a conversa, o próximo aviso abre outra. Encerrar não arquiva: ela passa para a lista das encerradas do bot.
- Se o destino muda, a conversa anterior encerra e o novo bot abre a dele, sem herdar a outra.
- Lê a conversa quem usa o bot que a recebeu (Q525), como descrito em [Quem lê](#quem-lê).
- Nessas conversas o bot lê a memória comum dele e não grava memória de longo prazo (Q526). A camada de memória seria uma só para todos os assuntos, e o dado de um apareceria em outro.
- **Notas da conversa (Q552):** o bot grava e lê as notas da própria conversa. Elas ficam numa pasta só daquele assunto, fora da camada comum, aparecem na tela para os leitores da conversa e somem com ela. Qualquer outra gravação de memória é recusada, também a que hoje cairia na memória do bot quando o trecho não está na nota.
- Um assunto não alcança outro, como descrito em [Isolamento entre assuntos](#isolamento-entre-assuntos).

### Destino em grupo

Um grupo funciona como fila (Q536 a Q539). O documento continua nomeando vagas; a instalação diz se a vaga é um bot, uma lista de bots ou uma equipe. O nó `wake` escolhe com `distribute`: `least-busy` (padrão) ou `round-robin`.

- **Equipe (Q536)** é o departamento de hoje, citado pela chave estável, que sobrevive a renomear. A lista de bots é lida na hora. Bot oculto e DmzBot próprio ficam de fora.
- **Mudança de composição (Q539):** o bot que entra na equipe passa a receber na hora, com aviso ao autor, e só se o autor tiver acesso a ele. Trocar a equipe ou a lista de bots do canal é o caso 2 da Q514. Um bot sem acesso do autor é pulado, sem pausar o canal.
- **Distribuição (Q537):** cada assunto novo vai a um só bot. Entre os que podem começar um turno, vai ao que tem menos assuntos abertos do canal; empate, rodízio.
- **Todos ocupados:** o lote espera, cifrado, no canal, e a execução só nasce quando há bot. Padrões, ajustáveis no nó `wake`: aviso ao autor em 10 minutos (`tellAfterMinutes`) e até 100 assuntos à espera (`maxWaiting`). Quem espera há mais tempo sai primeiro. Acima disso, o assunto novo não acorda ninguém, e isso é registrado e avisado.
- **Fixação (Q538):** o assunto fica com o bot até encerrar. O bot que sai do grupo termina os abertos e não recebe novos. Se ele é pausado, apagado ou perde o acesso do autor, o próximo aviso vai a outro, em conversa nova, que relê a situação com as ferramentas dele.
- **Leitura:** cada conversa segue o bot que a recebeu, então quem usa só um bot da equipe vê só os assuntos dele.
- **Ao ligar:** pelo menos um bot do grupo tem de cumprir `needs`; a tela lista os que ficam de fora e por quê.
- **Troca de grupo:** só por regra do fluxo, quando o valor de `by` muda. Se o valor novo leva ao mesmo grupo, o bot continua. O bot também pode passar o assunto, por um [evento de dentro](#eventos-de-dentro): ele manda um valor, e a regra escolhe entre os destinos do canal.
- **Custo:** um assunto novo já abre conversa fria, de cerca de 36 KB, com um ou vários bots. O que se perde de cache entre conversas do mesmo bot não foi medido; a F5b mede os bytes.

### Quem lê

Proposta do usuário (Q525): o acesso segue o bot de destino, sem lista separada.

- **Hoje:** uma pessoa lê uma conversa quando lê o bot e a audiência da conversa a inclui (`VisibleSet.thread`, `server/bot-visibility.ts`). A audiência é de uma pessoa ou de uma sala.
- **Novo:** a conversa de assunto não tem pessoa dona e tem a audiência “quem usa o bot”. O nível mínimo é “conversar”. “Ver” não basta, para não levar dado pessoal a quem só enxerga o bot. Quem só tem `bots.manage` não lê.
- **Efeito de privacidade:** todos que usam o bot leem todos os assuntos dele, com os campos do aviso. O cartão de ligar e a tela dizem quem lê, com destaque quando o bot é aberto a todos.
- **Mudança de acesso ao bot** vale na hora, também para as conversas antigas.
- **Vários destinos:** cada conversa segue o bot que a recebeu. Se o assunto troca de bot, a anterior continua com os leitores do primeiro.
- **DmzBot próprio** de uma pessoa não pode ser destino, porque só ela o lê. O editor não o oferece, nem como o bot que consulta o sistema (2026-12-24-07).
- **Chave por assunto (2026-12-23-01):** a audiência é uma por conversa de assunto, e não uma por bot. Quem lê não muda; a separação entre assuntos passa a vir da mesma comparação que já separa pessoas e salas.
- **Navegador por turno (2026-12-23-10):** a aba e o download são do turno que os abriu, e não do assunto, porque um trabalho aberto pelo assunto pode usar o mesmo navegador ao mesmo tempo. No fim do turno as abas fecham, e o download em andamento é cancelado e apagado. O painel ao vivo dessas conversas fica fechado na primeira entrega (Q563); um painel só com as abas do turno foi adiado, e só vira fatia se fizer falta.
- **Trabalho aberto em outro bot** a partir de um assunto: lê quem conversa com o bot do assunto e também lê o outro bot.
- **Perguntas e avisos** do turno vão ao autor do canal, não ao dono do bot. Se ele está desativado ou não lê a conversa, não vão a ninguém.
- **Camadas (Q553):** a conversa não usa a pasta comum do bot. Arquivos e tabelas são de cada assunto. O navegador é um só para os assuntos do bot nos canais, porque guarda o login, e é separado do navegador das conversas privadas e das salas.

### Isolamento entre assuntos

Quem pode **abrir** a conversa e o que o **turno** alcança são perguntas diferentes. Quem usa o bot abre todos os assuntos dele (Q525). O turno de um assunto só alcança o próprio assunto e a parte comum do bot, porque cada assunto traz dado de um terceiro diferente.

| O que | Alcance no turno de um assunto |
| --- | --- |
| Mensagens, notas, títulos e ids de conversas | só os do próprio assunto, em toda busca, leitura, lista e lembrança automática |
| Notas da conversa (Q552) | pasta só do assunto |
| Arquivos e tabelas (Q553) | só os do assunto; o bot não junta numa tabela dados de vários assuntos |
| Processo do motor que atende várias conversas | só a pasta do próprio assunto |
| Memória de longo prazo do bot | lê a comum, não grava (Q526) |
| Navegador (Q553, Q557, Q558) | nenhum até a F5c; depois, o login comum e só as abas e os downloads que o próprio assunto abriu |

A regra fica no servidor, onde a leitura entre conversas é decidida. Esconder uma ferramenta ou avisar no prompt não basta.

**O navegador comum (Q557 e Q558).** Conferido no código em 2026-12-22: hoje, o que um assunto deixa no navegador fica à vista do seguinte.

| O que fica | Dado de outro assunto? |
| --- | --- |
| Abas abertas, com endereço, título e conteúdo | sim, até a aba ou o navegador fechar |
| Histórico de cada aba | sim, enquanto a aba existir |
| Downloads concluídos: nome, origem e caminho | sim, na situação do navegador, enquanto ele estiver aberto. Se o turno abre o arquivo depende da caixa, e isso não foi conferido |
| Cookies e o que cada site guarda no navegador | sim; é o que mantém o login |
| O que o próprio site mostra a quem entrou, como buscas recentes | sim; nenhuma separação no DmzBot evita |

| Alternativa | Custo |
| --- | --- |
| **A, escolhida (Q557):** cada assunto só vê as abas e os downloads que abriu, e eles fecham quando o turno termina | mudança no serviço do navegador; páginas não ficam abertas entre avisos; o que os sites guardam continua comum |
| B: um navegador por assunto | um login por assunto, e cerca de 350 MB por navegador aberto |
| C: aceitar e avisar no cartão de ligar | o dado de um terceiro pode chegar ao assunto de outro |

A alternativa A é a fatia F5c. Até ela ser entregue, o turno de um assunto não recebe o navegador (Q558). O que os sites guardam e mostram a quem entrou continua comum aos assuntos do bot, também depois dela.

### Espera e junção

- O primeiro evento que acorda abre um **lote** do assunto. Cada novo evento entra no lote e reinicia a espera, até 30 segundos no total ou o próprio `ms`, o que for maior.
- Fechada a espera, uma execução entra na fila com a referência do lote. O texto só é montado quando o turno começa, então eventos que chegam com a execução na fila ainda entram nela.
- O que chega durante o turno forma o lote seguinte (Q515), que sai depois do fim real do turno, pelo evento que a fila já recebe. Não há tempo fixo de turno.
- Um lote leva até 20 eventos ou 12.000 bytes. Acima disso ficam os mais novos, e o aviso diz quantos foram omitidos. Um evento que sozinho passa do limite tem o texto mais longo cortado, com a marca de quanto saiu.
- Assuntos diferentes rodam em paralelo; o mesmo assunto, um turno por vez.

### Tempos de cada fluxo

A espera e o tempo parado dependem do sistema, então não há padrão de conversa no núcleo (Q546). Cada fluxo pronto traz os seus. Ao criar outro, a tela e a ferramenta perguntam, com uma sugestão:

| O que a fonte manda | Espera | Encerra parado |
| --- | --- | --- |
| Mensagens de pessoas, por webhook | 4 s | 24 h |
| Mudanças de situação, por webhook | sem espera | 7 dias |
| Sondagem | sem espera: os itens do mesmo assunto na mesma rodada já saem juntos | 7 dias |

- **Sem valor no documento:** sem espera e encerramento após 7 dias. “Nunca encerrar” só vale quando escrito no fluxo.
- **Tokens, sem espera:** três eventos seguidos viram até dois turnos, e não um. O primeiro sai na hora, e os outros se juntam no seguinte (Q515). A latência cai pelo tempo da espera.
- **Tokens, sem encerrar:** a conversa cresce, e um aviso depois de muito tempo pode reenviar todo o histórico sem cache. Assuntos que nunca encerram também distorcem a escolha do bot menos ocupado.

### O que o bot recebe

- A proveniência, as instruções do fluxo e os campos escolhidos num bloco de dados não confiáveis, como no webhook de hoje.
- Depois de uma pausa ou de um silêncio, o aviso diz também quantos avisos não chegaram e desde quando; o que se perdeu num silêncio não vai para a contagem que o autor vê, porque foi o fluxo que o pediu.
- As instruções vão na abertura da conversa, quando mudam e depois de uma compactação de contexto. Hoje elas se repetem inteiras em cada aviso.
- A mensagem que vem depois de um silêncio, de uma pausa ou de eventos omitidos pede que o bot releia a situação com as ferramentas dele. A primeira de uma conversa pede a leitura só se as instruções precisarem de mais do que os eventos dizem (Q639). Nas outras, os campos bastam.

### Falhas

- Num canal que declara `failed` ou `unanswered`, a falha definitiva e a pergunta vencida entram no fluxo como [eventos de dentro](#eventos-de-dentro), e o autor só é avisado se nenhuma regra as tratar. O que segue vale para o resto.
- A fila já refaz o que falha ao começar (`server/routine-recovery.ts`). Falha definitiva avisa o autor, no máximo uma vez por canal a cada 24 horas, com quantas houve, e o assunto continua aberto.
- Turno que termina bem não gera aviso de “concluído” ao autor (Q609): ele ouve de falha, limite atingido e turno parado. Se a resposta termina com uma pergunta à pessoa (`NEEDS INPUT`), ela chega como antes, por decisão do orquestrador. Rotina e evento externo comum não mudam.
- Turno parado em pergunta ou aprovação por 5 minutos avisa o autor, uma vez por espera, e diz qual ferramenta pediu, só pelo nome; o lote seguinte espera.
- Se a conversa do assunto não abre, a execução falha: ela nunca cai numa conversa comum do bot.
- Turno cortado por reinício continua na mesma conversa: se a sessão do motor ainda tem o aviso, recebe só uma nota curta; senão, recebe o aviso de novo com o pedido de conferir o que já foi feito. O texto de um evento nunca conta como `/comando`, nem para decidir isso.
- Reinício: assuntos, lotes e repetidos estão no banco. Um lote cuja execução se perdeu antes de o turno ler o aviso sai de novo.

## Sondagem

Um canal de sondagem liga com `app`, `http`, `script` e `mcp`.

```json
{ "id": "in", "type": "source", "mode": "poll",
  "poll": { "everyMinutes": 5, "as": "reader",
    "call": { "kind": "app", "app": "orders", "tool": "ORDERS_LIST", "args": { "since": "@cursor" } },
    "items": "data", "cursor": "updatedAt", "compare": ["status", "assignee"] },
  "event": { "id": ["id", "updatedAt"], "at": "updatedAt" },
  "fields": { "order": { "kind": "id", "path": { "*": "id" } }, "status": { "kind": "id", "path": { "*": "status" } },
              "assignee": { "kind": "id", "optional": true, "path": { "*": "assigneeId" } } } }
```

- **O que pode chamar (Q519):** `mcp`, `app`, `http` ou `script`, sem lista de permitidos no canal. O script devolve a lista de itens, e não um aviso: `items` é o caminho dela no que ele devolve, ou `@body` quando ele devolve a própria lista. Um `state` ao lado da lista, de até 64 KB, volta a ele na rodada seguinte; é guardado selado, só depois que a rodada foi gravada, e recomeça vazio quando a comparação recomeça.
- **Só leitura:** a sondagem não chama ferramenta de app ou de servidor MCP que faça mais do que ler, também dentro do script, porque o canal não age no outro sistema (Q508). A recusa vem ao salvar, com o nome da ferramenta e o motivo; o nome que o script só monta ao rodar é recusado na hora da chamada. **Limite:** vale o nome da ferramenta, então uma leitura de nome incomum, ou de um app com `_` no próprio nome, pode ser recusada. `shell`, `fetch` e `browser` do script não são julgados.
- **Autor sem permissão:** nada é chamado, também em “só observar”, e a rodada conta como falha.
- **Quem chama:** o bot da vaga `as`, com a autoridade do autor do canal e do dono do bot (ADR 0012). `app` e `script` passam pelas mesmas portas que o script de rotina usa, em `server/host/routine-script-tools.ts`. `http` sai do próprio servidor, por `server/safe-fetch.ts`: só alcança endereço público, também ao ser redirecionada, e não usa a lista de endereços internos liberados pela administração. A política de endereços internos é da mudança 2026-12-23-06.
- **O que comparar:** `compare` lista os campos, pelo nome. O núcleo guarda por item só um resumo com chave (HMAC) desses campos, e gera evento quando ele muda.
- **O que distingue um item:** os campos de `key`. Sem ela, a chave do assunto; num fluxo sem assunto, o id do evento. Dois itens com a mesma chave, ou um item sem ela, são falha visível. Quem não quer um evento a cada atualização não põe a hora da atualização na chave.
- **Repetidos:** a regra dos sete dias não vale aqui, porque um item pode voltar a uma situação anterior. Quem evita a repetição é a comparação, gravada junto com os eventos.
- **O que não aparece mais na lista** continua lembrado por 90 dias, contados da última leitura do canal.
- **Primeira leitura:** guarda a base e não gera evento.
- **Trocar a chamada, quem chama, o que se compara ou a chave** recomeça de uma leitura de base. O que mudou entre a última leitura e ela não é avisado, e quem edita vê esse aviso. Trocar só o intervalo não recomeça.
- **Pausado, não consulta.** Diferente do webhook, que continua recebendo. A retomada traz o estado atual: o que mudou e continua mudado gera evento; mudanças intermediárias que se desfizeram não aparecem.
- **Cursor:** só avança depois que os eventos da rodada foram gravados.
- **Gravação em partes:** uma rodada longa é gravada em partes curtas, e o servidor atende os outros entre elas. Cada parte é uma transação, com os eventos e a comparação dos seus itens. O cursor muda só na última, porque a lista pode vir em qualquer ordem. Se o servidor cai no meio, a mesma consulta é refeita: o que já foi gravado não se repete, e o que faltava gera evento.
- **Lista igual à anterior:** só a hora da rodada é gravada. Uma vez por dia os itens são conferidos um a um, para renovar os 90 dias.
- **Páginas:** `pages`, na chamada `http`, diz onde está a próxima: no cabeçalho `Link` (`link`), num endereço da resposta (`url`), num código da resposta que volta em `@page` (`token`) ou num número que cresce até vir uma página vazia (`number`). Sem ela, só a primeira resposta é lida.
  - São até 10 páginas, e a próxima só é seguida na mesma origem da chamada.
  - Página repetida, em outra origem ou além do limite é falha visível.
  - O mesmo item em duas páginas conta uma vez, como lido por último.
  - A rodada só é gravada depois da última página.
- **Cursor de tempo:** `cursorAs` diz se o cursor é `date`, `epoch-seconds` ou `epoch-ms`; sem ela, é um valor qualquer. Quando é tempo, a leitura de base começa da hora atual, em vez de pedir tudo, e cada consulta volta 5 minutos, para alcançar o que o sistema grava com atraso. Um item anterior à base gera evento na primeira vez que aparece, mesmo que os campos comparados não tenham mudado.
- **Uma rodada por vez.** Falhas seguidas espaçam a próxima, de 15 minutos a 4 horas. Depois de 20 seguidas, perto de três dias, o canal é pausado, com o motivo no canal e no registro. Religar ou editar zera a conta.
- **Sistema ocupado** (429, 503 ou 403 com `Retry-After`): espera o que ele pede, até 24 horas, e nunca menos que o intervalo do canal e o recuo acima.
- **Credencial recusada** (401 ou 403): depois de 3 recusas seguidas, em 45 minutos, o canal é pausado, porque insistir pode bloquear a conta no outro sistema (Q584).
- **Aviso ao autor:** na 4ª falha seguida, perto de 1h45 depois da primeira, e quando o canal é pausado (Q583). Vai para a Caixa de entrada dele: a falha, no máximo uma vez a cada 24 horas por motivo; a pausa, sempre. O texto não traz nada do que o sistema respondeu.
- **No servidor,** até 4 canais consultam ao mesmo tempo. Os que rodam script têm fila própria, um por vez, e os que abrem um servidor MCP por comando têm outra; nenhuma segura as demais.
- **Rodada atrasada é pulada, nunca acumulada.** Um canal está na fila no máximo uma vez, e o intervalo seguinte conta do fim da rodada. Se ele espera a vez por mais que o próprio intervalo, os intervalos que passaram contam como rodadas puladas, e o autor é avisado do atraso, no máximo uma vez a cada 24 horas por canal. Canal pausado e servidor desligado não contam. O cartão de ligar diz quantos outros canais com script estão ligados. Com 50 scripts que levem os 30 s do limite, cada canal consulta a cada 25 minutos, em vez de 5.
- **Resposta que não serve:** mais de 500 itens (Q585), mais de 1 MB, mais de 30 s ou formato inesperado é falha visível, sem avançar o cursor. Os três limites somam todas as páginas da rodada. O registro guarda só um código, nunca um pedaço da resposta nem um cabeçalho.
- **Credencial:** `app` e `mcp` usam a conexão que já existe. `http` pode citar um segredo do canal, guardado selado e posto no cabeçalho pelo servidor; o documento traz só o nome. O segredo é preso à origem para a qual foi dado (protocolo, nome e porta) e não vai a nenhuma outra. Só sai por `https`; por `http`, a rodada falha com o motivo. Chave no endereço ou nos argumentos é recusada ao salvar, com a alternativa na mensagem (Q586).
- **Segredo de saída:** a pessoa que pode mudar o canal o entrega por `PUT /api/event-channels/<id>/call-secret`, com o nome que o fluxo cita. A origem sai do fluxo, nunca do pedido. Nenhuma resposta devolve o valor: a tela só sabe se ele foi dado. Ela diz para qual origem ele vai, pede de novo quando a origem muda e explica como parar de usá-lo. Não há rota para apagar: o valor sai com o canal ou quando outro é dado com o mesmo nome.
- **Motivo da falha:** o registro diz em palavras o código de cada rodada que falhou, sem endereço nem resposta.
- **Ligar:** não pede segredo de entrada, porque o canal não tem endereço.
- **Sem mudança, zero turnos.**

### Limites reais do script hoje

São fatos da rotina com script, que a sondagem herda:

| Limite | Valor | Onde |
| --- | --- | --- |
| Intervalo mínimo | 5 minutos | agenda das rotinas |
| Tempo e memória | 30 s e 128 MB | `server/routine-script.ts` |
| Estado e código | 64 KB e 32 KB | `server/routine-script.ts` |
| Chamadas | 8 ao mesmo tempo, 500 por rodada | `server/routine-script-runner.ts` |
| Scripts ao mesmo tempo no servidor | 4 | `server/routine-script-runner.ts` |
| Busca por endereço | só endereço público | `server/host/routine-script-fetch.ts` |
| Comando | na caixa do bot | `server/host/routine-script-tools.ts` |
| Servidores MCP do bot | **não alcança** | `tools.mcp` é recusado ao salvar |

O script é lido ao salvar, e só as famílias de ferramentas que o código usa são entregues a ele. Isso continua: não é uma lista que o fluxo declara, é o que o cartão mostra à pessoa.

Trocar o script ou a chamada de uma sondagem já ligada pede cartão, como ligar de novo (Q528, caso 1). A [consulta de teste](#amostra-e-modo-de-teste) é a única exceção (Q615), e só para leitura.

### Consulta de um fluxo ainda não salvo

Quem consulta recebe o conteúdo, fluxo e vagas, e não só o canal salvo: a chamada vai como o bot que o rascunho nomeia, com as mesmas recusas de uma rodada. Com `readOnly`, para a chamada a que ninguém disse sim ainda, o script só olha: `shell`, navegador, `fetch` que não seja GET ou HEAD e `fetch` com corpo são recusados nas portas dele, no momento da chamada. O motivo é `only-reads`, mesmo que o script esconda o erro, e vale também para ferramenta de app ou MCP que não seja de leitura. **Limite:** um GET ainda pode mudar algo num sistema que não respeita o método.

### MCP fora de um turno

A prova pedida pela F11 passou em 2026-12-23. A sondagem chama uma ferramenta de um servidor MCP do bot da vaga `as`, em `server/host/event-channel-mcp.ts`:

- **O que pode chamar:** só a ferramenta que o bot usaria sem perguntar, por Acesso total ou “Sempre permitir” salvo, dentro do escopo de ferramentas dele, e cujo nome é de leitura, pela mesma regra dos apps (`server/event-channels/read-only.ts`). O modo em que o provedor revisa sozinho não basta, porque fora de um turno não há quem revise.
- **O que o servidor diz da ferramenta só aperta:** se ele a marca como de mudança, é recusada. Se não marca nada, o nome e a permissão do bot bastam.
- **Quando confere:** o nome, ao salvar; servidor, escopo e permissão, ao ligar e em cada rodada, de novo logo antes da chamada. Ligar não abre o servidor: uma ferramenta que não existe aparece como falha da primeira rodada.
- **Conexão pessoal** nunca é usada. Chave do cofre e entrada da organização valem como num turno.
- **Conexão própria:** cada rodada abre a sua e a fecha no fim, também em falha ou prazo, e com ela o processo que abriu. As páginas do bot continuam com a delas.
- **Fila:** servidor por comando abre um processo, então roda um por vez, em fila própria. Por endereço, vai com `http` e `app`.
- **Resposta:** o conteúdo estruturado ou, sem ele, o texto lido como JSON. Acima de 1 MB é recusada inteira. Nada do que o servidor diz numa falha vai a registro, aviso ou log.
- **Registro de decisões:** uma linha por recusa e uma quando uma pessoa liga o canal com a ferramenta ou a troca com ele ligado. Uma rodada que chamou não gera linha: seriam até 288 por dia e canal, iguais entre si, e o registro do canal já diz como as rodadas falharam.

## Configuração

### Autoridade

- Cria, edita e liga quem tem `webhooks.create` e gerencia os bots das vagas. Com um bot, vale a permissão de quem pediu.
- O autor responsável é quem ligou o canal ou quem mudou o conteúdo dele por último: antes disso, quem o criou. Vale a regra das rotinas e dos webhooks: quem muda assume, com a conferência feita para essa pessoa, ou a mudança é recusada. O autor anterior é avisado na Caixa de entrada. Pausar ou só observar não troca o autor. O canal entra em `server/host/automation-authority.ts` como mais uma espécie: pausa se o autor é desativado, perde a permissão ou o acesso ao bot de uma vaga, e volta ou é assumido como hoje. Antes de voltar sozinho, ele passa de novo pela conferência de ligar: se falta algo, continua pausado, com esse motivo, e o autor é avisado. Numa vaga com grupo, o bot sem acesso é pulado, e o canal só pausa se não sobrar nenhum.
- Um bot só muda um canal numa conversa com uma pessoa. Um turno aberto por evento externo não muda canal nenhum, nem para pausar (Q527). O endereço com segredo já segue essa regra (`server/webhook-address.ts`).

### Os cinco casos

O servidor compara a revisão nova com a atual e classifica a diferença. O modelo não opina, e o acesso total não dispensa o cartão. “Ligado” inclui pausado; senão, pausar, mudar e retomar evitaria o cartão. Na primeira ligação, o cartão traz também cada campo pessoal ou de texto que vai no aviso.

| Caso | O que o servidor considera |
| --- | --- |
| 1. Ligar a um sistema real | gerar o primeiro endereço com segredo, a primeira rodada de sondagem, ou trocar o script ou a chamada de sondagem ligada |
| 2. Mudar o destino de fluxo ligado | vaga que troca de bot, de lista de bots ou de departamento; caminho ou leitura do campo de `by`; valor ou destino novo em `to`, `by` diferente, `wake` novo; saída que passa de um `wake` a outro, mesmo que os dois já existam |
| 3. Incluir dado pessoal ou texto de terceiros | campo novo em `fields` com `personal` ou `text`; campo que passa a ser um deles ou perde a marca `personal`; caminho ou leitura trocados num campo assim |
| 4. Afrouxar proteção | subir `perMinute` ou `perDay`, do canal ou do assunto; subir `maxWaiting` ou `tellAfterMinutes`; tirar, editar ou passar para depois um caso que leva a `silenced` ou `closed`, ou trocar o caminho ou a leitura de um campo que ele usa, ou o que esse campo aceita; pôr um caso antes dele; mudar para onde ele leva; quando afeta o caminho que silencia ou encerra, tirar tipo de evento ou mudar onde o tipo é lido, a chave, a ordem do assunto ou a lista do `split`; trocar a forma de autenticação ou subir `toleranceSeconds`; encurtar `idleHours` num fluxo que silencia, porque o silêncio é esquecido mais cedo; desligar o registro |
| 5. Apagar | fluxo que já tem endereço ou já foi ligado, ou o histórico dele |

- **Canal nunca ligado nem observado** muda sem cartão, também quando já tem endereço e só coleta amostra (Q576): ele não acorda ninguém, e o cartão de ligar mostra tudo. Apagar um canal com endereço continua a pedir. Depois que passou a observar, valem os cinco casos.
- **De só observar para ligado** pede o cartão de ligar, também quando há uma pausa no meio: o banco guarda se o canal pausado estava ligado. Voltar de uma pausa comum é livre.
- **Pedido à espera:** fica no banco do canal, sobrevive a um reinício e vale 7 dias. Guarda a revisão, a configuração pedida e as linhas do caso, sem evento nem segredo. Pedir de novo na mesma conversa substitui o anterior. O sim confere outra vez o que falta para ligar.
- O cartão diz em frases quem acorda, com que campos, os tetos e o que muda, e traz o atalho para a tela. Ele vale para aquela revisão: se o fluxo mudar antes da resposta, o cartão expira.
- As frases que pedem o sim vêm primeiro no cartão.
- Só responde, aceitando ou recusando, uma pessoa que poderia fazer a mudança pela tela. A mudança comum que vier no mesmo pedido espera junto.
- O resto vale na hora, com o cartão de desfazer que os gatilhos já têm (Q523). Desfazer pede a mesma permissão e vale enquanto o canal está como a mudança o deixou; um canal apagado não volta.
- Pela tela, a própria pessoa confirma a mudança num aviso com o mesmo texto.

### Conferência ao ligar

O canal só liga se tudo vale (Q520); senão, diz o que falta:

- cada vaga tem pelo menos um bot ativo que o autor alcança;
- cada item de `needs` está permitido ao bot sem pedir aprovação, e o autor tem `bots.trust` se algum pediria;
- o dono é a organização, ou um grupo não arquivado pelo qual o autor responde (quem tem `bots.manage` serve);
- a fonte por webhook tem o segredo de entrada;
- a fonte por sondagem tem a vaga `as` com um bot ativo que o autor alcança, uma chamada que o servidor já faz e o segredo de saída que ela cita.

Mudar um canal ligado, ou que só observa, repete essa conferência sobre o que ficaria gravado.

Uma conexão de `needs` conta como permitida se o bot aprova sozinho, se tem acesso total (e o autor, `bots.trust`) ou se alguma ferramenta dela está em “sempre permitir”. `needs` não diz qual ferramenta: outra da mesma conexão ainda pode parar o turno para perguntar, e então vale o aviso de 5 minutos. A que cada pessoa conecta com a própria conta conta como ausente: não há pessoa por trás do turno do canal. A que a seleção de ferramentas do bot deixa de fora também (2026-12-24-25). Já a que guarda a chave num gerenciador de senhas ligado, ainda não lida ou esquecida depois de um tempo, conta como presente: o turno lê a chave antes de usar, e a conferência nunca a lê (2026-12-24-25).

**Só observar** exige menos: o que a fonte pede e quem pede ativo e com `webhooks.create`. Dos bots, só o da vaga `as` é conferido, porque é como ele que a sondagem consulta; os outros não, porque ninguém é acordado. O que o canal registra continua lido só por quem vê esses bots.

`needs` só declara. Ele não concede ferramenta nem escolhe perfil de capacidades.

### Amostra e modo de teste

- **Colar uma amostra:** a pessoa ou o bot entrega um corpo de exemplo. O servidor o usa na memória e responde com nomes e tipos dos campos. Um fluxo com vários tipos de evento pede uma amostra por tipo.
- **Coletar do sistema:** com o endereço já aprovado, até 50 eventos entram só como nomes, tipos e presença de campos (Q506). Nenhum valor é guardado, nem o do tipo do evento; os valores das regras vêm da pessoa ou da documentação do sistema. A amostra se separa pelos tipos que já estão escritos no fluxo; um tipo desconhecido entra sem nome. Nome de campo que parece dado de alguém, ou que o fluxo não conseguiria escrever, fica de fora e é contado. Tentativa recusada não entra nem conta. A coleta vale para um canal nunca ligado, exige um fluxo válido, some em 24 horas e é apagada quando o canal é ligado ou passa a só observar.
- **Modo de teste (Q513):** passa a amostra pelo motor e mostra, nó a nó, o nome e o caminho de cada campo, o que casou, o estado, o destino, o que o bot receberia e os bytes. Não grava, não acorda e não gasta modelo. Os valores que ele mostra são só os da amostra colada na própria chamada. Sobre a amostra coletada, que não tem valor, ele mostra onde cada campo do fluxo está, com que tipo e em quantos eventos.
- **Consulta de teste (Q615):** num canal que consulta um sistema, a pessoa pede uma consulta com o que está na tela, salvo ou não. Só ela pede: a ferramenta do bot não tem isso.
  - **Mostra:** quantos itens vieram; nome, tipo e presença de cada campo, sem valor; e os 20 primeiros itens pelo modo de teste, que mostra só os valores que o fluxo lê. A resposta do sistema não chega à tela. Se a lista não está onde o fluxo diz, mostra os nomes que a resposta tem.
  - **Não guarda nada:** nem cursor, nem estado do script, nem registro, nem falha, e não conta para nenhum teto. Ignora o ponto em que o canal parou: busca as últimas 24 horas quando o cursor é tempo, e do início nos outros casos.
  - **Só lê.** Ferramenta de app ou de MCP que não seja de leitura é sempre recusada. Comando, navegador ou `fetch` que não seja GET ou HEAD, que leve corpo ou que peça outro método por cabeçalho, dentro de um script, e chamada `http` que não seja GET só rodam se a chamada inteira, a vaga e o bot dela forem iguais aos salvos num canal que já foi ligado ou só observou. O servidor compara, e barra o script também enquanto ele roda.
  - **Quem pode:** quem pode mudar o canal e editar todos os bots do rascunho.
  - **Ritmo:** uma por vez em cada canal, com 10 segundos entre uma e outra. Usa a mesma fila das rodadas: se um script está rodando, a pessoa é avisada para tentar depois.
- **O que foi ignorado:** ligado ou observando, o canal guarda por 24 horas só o formato dos eventos de fora que não trata, por motivo e tipo, nunca um valor. São até 50 eventos por grupo e 20 grupos. Quem lê o histórico do canal vê e apaga essa lista (`GET` e `DELETE` em `/ignored`); o bot a lê por `sample`. Com o histórico desligado, nada é guardado.
- **Só observar:** o canal decide, lembra do assunto e registra “acordaria” sem acordar, sem lote e sem marca de aviso perdido. Passar de ligado a só observar trata o lote em espera como na pausa. É assim que ele roda ao lado da ponte.

### Ferramenta do bot

- Uma ferramenta, `event_flow`, com `action`: `guide`, `list`, `read`, `change`, `test`, `sample`, `turn_on`, `pause` e `delete`.
- `turn_on` leva um `mode`: `collect` gera o endereço e guarda só o formato do que chega, sem conferir o que falta para ligar; `watch` só observa; `on` liga. `collect` vale para canal por webhook nunca ligado.
- `delete` também leva um `mode`: `channel` apaga o canal; `history`, só o histórico.
- `change` leva a `revision` lida e alterações por nó, ligação, vaga ou canal. Uma alteração errada, e nada é gravado. Revisão velha é recusada, para bot e pessoa não se sobrescreverem.
- O formato dos nós vem de `guide`, montado dos registros, só quando pedido. Para começar a coletar basta uma fonte com um campo e um nó de acordar, com a vaga vazia. A definição no catálogo tem até 700 bytes, ou 425 no corte mínimo, é adiada no Claude e fica na busca da ponte nos outros motores.
- `read` nunca devolve segredo nem endereço com segredo.

### Importar e exportar

- O arquivo é o documento, com `format`, `version` e `requires` ([compatibilidade](#compatibilidade-do-formato)). Não leva dono, autor, segredo, bots nem posições. `requires` entra ao exportar e sai ao importar.
- **Teto:** 64 KB, o mesmo do documento, conferido antes de ler o conteúdo. Um fluxo perto do teto sai sem espaços; se com `requires` ele passar do teto, exportar é recusado.
- **Segredo:** exportar é recusado, com o nó e sem mostrar o valor, quando o fluxo tem algo com forma de segredo ou repete um segredo guardado no canal. **Limite:** uma senha comum escrita à mão nas instruções, que o canal não guarda, não é reconhecida.
- **Valores das regras:** vão no arquivo, também os de campo pessoal, como uma lista de telefones permitidos; sem eles, a cópia decidiria outra coisa. Antes de baixar, a tela avisa, pede para conferir se as instruções não têm senha e diz quais regras e destinos levam valores, com destaque para os de campo pessoal (Q603).
- Importar cria um canal desligado, com as vagas vazias. As instruções e o código de script aparecem inteiros para a pessoa, porque o bot e o servidor os tomarão como texto de confiança. Nada é gravado antes do sim.
- Atualizar um canal a partir de arquivo passa pela mesma comparação dos cinco casos. A confirmação diz também se o arquivo é de outro fluxo e quais bots saem com as vagas que deixam de existir. O segredo não muda, e quem importa passa a ser o autor, como em qualquer mudança.
- **Outro fluxo:** o `id` é diferente. Um canal criado na tela ou pelo bot tem sempre o mesmo `id`; nele, o nome diferente é que diz.
- Os fluxos prontos moram no ToolBox. O repositório do DmzBot só tem exemplos sintéticos nos testes.

## Interfaces e UX

- **Rotas**, em dois arquivos. `server/routes/event-channels.ts`: listar, ler, criar, mudar por revisão, ligar, pausar, apagar, registro, exportar e ler o endereço e o catálogo de tipos, com a conferência e o teste de um rascunho; exportar é da F9. `server/routes/event-channel-tool.ts`: a rota interna da ferramenta do bot. Cada rota tem linha em `server/identity/route-permissions.ts`.
- **Quem vê um canal:** o autor, quem pode conversar com todos os bots das vagas e, com departamento na vaga ou sem bot nenhum, só quem tem `bots.manage` (além do autor). O nível “ver” não basta para a lista, o fluxo nem o arquivo, como na conversa do canal (Q624). Um bot com que a pessoa não conversa esconde o canal, também de quem gerencia; bot apagado não conta. O registro, os números, a amostra e os pedidos de mudança pedem conversar com os bots, até do autor, e um pedido só aparece a quem lê a conversa em que nasceu.
- **Canal de um grupo** (2026-12-13-11, F6c): o dono é opcional e não vai no arquivo; importar não o troca. Vê quem responde pelo grupo (ou por um acima), quem tem `bots.manage` e o autor; muda quem tem `webhooks.create`, edita os bots das vagas e responde pelo grupo (ou tem `bots.manage`). `org.manage` sozinho não basta. Uma vaga aceita também um grupo, pelo id (`unit`), com os bots do próprio grupo, lidos na hora; a vaga de departamento (`team`) segue até a F9. Trocar o dono de um canal conectado pede o mesmo sim de mudar o destino. Grupo dono arquivado, ou autor que deixa de responder por ele, pausa o canal antes de acordar alguém.
- **Quem muda:** quem tem `webhooks.create` e edita todos os bots, os atuais e os do rascunho. Departamento pede `bots.manage`.
- **Ordem da recusa:** 404 de quem não vê, igual ao de canal que não existe e antes de ler o corpo; 403; 409 de revisão velha; 400 do que está errado; 409 com o texto do cartão, quando falta o sim. A página manda só alterações: um fluxo pronto é recusado, menos nas rotas `/file`, que recebem o arquivo e mostram os textos dele antes de gravar.
- **Conferir e testar um rascunho** não grava, não chama ninguém e não acorda bot.
- **Tela em lista (F8):** uma seção “Canais de entrada” na página de Automações, no Simples e no Avançado, com o painel de cada canal: estado, endereço, avisos e ações. “Pausar todas” não inclui canais, e “Apagar histórico” é separado de apagar o canal. A tela relê os canais ao abrir, depois de cada ação e a cada minuto. Editar vem com a F12: cada passo é um cartão em ordem, com “próximo passo” em lista. Há painel de teste, registro com filtros, tetos, pausa e aviso do que falta para ligar.
- **Quadro por nós (F12):** o mesmo documento, com a mecânica do mapa da equipe extraída para um quadro genérico, sem mudar o mapa. Ligar nós funciona com mouse e com teclado. Em tela estreita fica a lista. O quadro não cita tipo de nó: desenha pelo catálogo. As mudanças ficam num rascunho no navegador, por pessoa e canal, até salvar de uma vez (Q587, Q588); salvar, descartar e sair da conta apagam o rascunho. Acima de 256 KiB, ou quando o servidor acha nele algo com forma de segredo, ele não fica guardado, e a tela avisa.
- **Teste na tela:** a pessoa cola um ou mais eventos, na ordem em que chegariam, e vê o que foi lido, o que aconteceria, o que o bot receberia e o caminho aceso no quadro. Usa só as rotas `/test`, com as mudanças ainda não salvas: não acorda bot, não usa modelo e não grava. O evento fica na memória da tela; não vai para o rascunho.
- **Arquivo na tela:** exportar baixa o fluxo salvo e avisa antes quais regras levam valores. Importar cria um canal ou atualiza um, e só grava depois de a pessoa ver tudo o que o servidor devolve: as mudanças do cartão, os textos inteiros, se é outro fluxo e quem deixa de ser acordado.
- **Tempo:** a opção com o controle `duration` é escrita em segundos ou minutos na tela e guardada em milissegundos. A guia do bot continua a pedir o número.
- Textos em `en` e `pt-br`; Midnight e Daylight, tela larga e estreita ([DESIGN.md](../../../../DESIGN.md)).

## Dados

Banco novo, `event-channels.db`, no diretório de dados, com `node:sqlite`, que o projeto já usa. Não há migração de banco existente nem dependência nova.

O arquivo guarda o número do esquema, hoje 3. Se ele foi escrito por um esquema anterior, o servidor o recomeça vazio na partida e diz no log quantos canais se perderam: não há instalação em produção para migrar. Toda mudança nas tabelas, ou no que um valor cifrado guarda, pede um número novo.

| Tabela | Guarda |
| --- | --- |
| canais | instalação, revisão ativa, segredo selado |
| revisões | o documento, quem mudou, quando e por qual cartão; as 50 últimas |
| assuntos | HMAC da chave, estado, dono, campos de `keep`, últimos valores e ordem cifrados |
| conversas | id da conversa, bot, canal, HMAC do assunto, autor e fim; a linha fica até a conversa ser apagada |
| perdidos na pausa | HMAC do assunto, contagem e hora do primeiro |
| lotes | campos em espera, cifrados, e a execução ligada a eles |
| recebidos | HMAC do tipo e do id, por sete dias |
| amostras | nomes, tipos e presença de campos, por 24 horas, num canal nunca ligado |
| ignorados | nomes, tipos e presença de campos do que o canal não trata, por 24 horas |
| perguntas | id da pergunta, conversa, bot, assunto e prazo; sem o texto |
| liberados | destino e hora de cada aviso, por 24 horas, para os tetos |
| pedidos | o que um bot pediu e ninguém respondeu, por 7 dias |
| registro | hora, tipo de efeito, motivo, nó, HMAC do assunto, destino, bytes |

- **Chave de cifra:** 32 bytes aleatórios num arquivo próprio, `event-channels-key`, com permissão 0600, criado com o banco e fora de cópias. É o desenho do `webhook-key` de `server/webhooks.ts`, com arquivo separado. A cifra é AES-256-GCM, de `node:crypto`. As chaves dos HMAC derivam dela por finalidade.
- **Chave perdida ou danificada:** os canais pausam com o motivo, o servidor sobe, e nada é apagado: devolver o arquivo e reiniciar recupera tudo. Quando a pessoa gera o primeiro segredo novo, nasce outra chave, e o que a antiga protegia sai: segredos, assuntos, repetidos e lotes em espera, estes contados no registro. Uma chave válida de outra instalação conta como perdida.
- **Dado pessoal:** os campos do aviso ficam cifrados do recebimento até a execução dele terminar de vez, e aí o lote é apagado. Uma segunda tentativa recebe o mesmo texto. Na partida saem os lotes cuja execução já terminou. `routines.json` guarda só a referência do lote: a resposta do turno e o texto das perguntas dele também ficam fora. Depois disso, o texto existe só na conversa.
- **Registro:** sem valores, por 90 dias; padrão, ajustável. Assuntos encerrados saem no mesmo prazo.
- **Apagar:** apagar o canal remove o canal, os assuntos e o registro; as conversas ficam. Apagar o histórico remove também as conversas dos assuntos. Com a conversa saem as notas, os arquivos e as tabelas do assunto.

## Segurança

- O valor de um evento só escolhe entre os destinos de `to`. Valor fora da lista não acorda ninguém e aparece no registro.
- O segredo é por canal, trocável, guardado só em cópia selada, fora de log, documento, amostra e ferramenta.
- Os campos chegam ao bot no bloco de dados não confiáveis. A política de aprovação de ação de risco é da 2026-12-13-13; o canal só marca a proveniência.
- Turnos do canal não usam a conexão pessoal de ninguém, como os de webhook hoje.
- O turno de um assunto não lê mensagem, nota, arquivo nem tabela de outro, mesmo com o mesmo bot e os mesmos leitores. O navegador só chega a esses turnos com a F5c, e o que os sites guardam [continua comum](#isolamento-entre-assuntos).
- **Firewall:** `/hooks/*` passa pelo firewall de aplicação em bloqueio (`deploy/caddy/Caddyfile.template`). Um texto legítimo barrado ali não chega ao receptor nem ao registro do canal. Um teste com corpos legítimos sintéticos roda antes do piloto (F0). Se algum for barrado, o corpo em `/hooks/*` passa a só ser registrado pelo firewall, e o resto da requisição segue bloqueando (Q529).

## Sobreposições

| Mudança | Como fica |
| --- | --- |
| 2026-12-13-12, catálogo de recursos | o canal é o recurso “gatilho por webhook”, com vários destinos (Q524, [emenda](../../../changes/registro/2026-12-13-12.md)); a concessão é ao canal, por `tipo:id`; nenhuma tabela de permissão aqui |
| 2026-12-14-25, conectores de rede | são saída; a sondagem usa a conexão que existir e não cria cofre |
| 2026-12-13-13, conteúdo não confiável | decide a ação de risco; o canal marca a proveniência |
| 2026-12-13-10, autoridade das rotinas | o canal reusa `automation-authority`; não cria outro conceito de autor |
| 2026-12-16-03, capacidades | `needs` declara; o perfil recorta; nenhum dos dois concede |
| 2026-12-14-02, limites por pessoa | o gasto conta para o autor quando existir; o canal tem o próprio teto de avisos |
| 2026-12-14-17, conexões e upload | nenhum contato |
| Skill Burger | passos fixos depois de acordar são dele |

## Medidas e aceite

Medir na fixture isolada, com motor falso, pelo mesmo método da base. Motor falso não mede qualidade nem latência do modelo.

| Medida | Antes | Critério |
| --- | --- | --- |
| Bytes por aviso, instruções e mensagem | ~36 KB em conversa nova; ~3,2 KB no terceiro aviso da mesma conversa | no terceiro aviso do assunto, no máximo 3,2 KB; meta de 2,0 KB sem repetir as instruções |
| Turnos para três eventos seguidos | 3 | 1 |
| Turnos para evento que só muda estado | 1, se passar no filtro | 0 |
| Turnos em 12 rodadas de sondagem sem mudança | 12 numa rotina sem script | 0 |
| Resposta HTTP | 51 a 64 ms em regime, local | p95 de até 100 ms, com 10.000 assuntos no banco |
| Definição da ferramenta no catálogo | 0 | até 700 bytes; adiada no Claude |
| Dado pessoal em arquivo depois do turno | presente em `webhooks.json` e `routines.json` | ausente dos arquivos do canal e de `routines.json` |

A qualidade se confere no piloto, na fila de teste, com autorização do usuário: respostas comparadas às da ponte nos mesmos assuntos.

### Paridade com a ponte

O ChatPro só cabe num fluxo por causa dos campos nomeados: o ticket, a fila e o atendente moram em caminhos diferentes nos eventos de ticket e de mensagem. As linhas marcadas com Q540 dependem disso.

O fluxo do ChatPro, no ToolBox, passa nesta lista com eventos sintéticos e depois na fila de teste. Esta seção usa os termos daquele sistema.

| Comportamento da ponte | No canal |
| --- | --- |
| Vários setores num endereço; fila sem bot não avisa | `by` e `to`; valor fora da lista ignora (Q540) |
| Só mensagem do cliente acorda; origem desconhecida não | casos de `decide`; formato inesperado não acorda (Q540) |
| Humano no ticket ou ticket finalizado retira o ticket | `state` silenciado e encerrado, até em evento repetido (Q540) |
| Ticket transferido muda de setor | troca de destino, com conversa nova (Q540) |
| Espera de 4 s junta mensagens | `wait`, com o valor no fluxo do ChatPro |
| Um aviso por vez por ticket; mensagem no turno espera | lote seguinte, pelo fim real do turno em vez de 120 s |
| Confere de novo antes de enviar | estado conferido ao fim da espera |
| Repetido em 10 minutos não avisa | sete dias, com o id composto por tipo de evento (Q540) |
| Teto por minuto por fila | `perMinute` por destino |
| Botão de parada | pausar o canal, que continua atualizando o estado |
| Registro com o ticket em hash, sem texto | registro com HMAC |
| Falha de aviso pausa o ticket por 5 minutos | sem salto de rede; a fila refaz e avisa o autor |
| Coleta só de nomes e tipos | amostra |
| Lista opcional de números permitidos | caso de `decide` com `in`, lido só com dígitos (Q540, Q543) |
| O mesmo dado em caminhos diferentes por tipo de evento | campos nomeados (Q540) |
| Recusa mensagem com dois ids de ticket diferentes | não confere; vale o id de um só caminho (Q543) |

A ponte só sai depois que a lista passar na fila de teste, com o canal antes em “só observar”. Os dois nunca acordam bots no mesmo setor ao mesmo tempo.

### Critérios observáveis

1. Um fluxo com dois destinos acorda o bot certo por valor; um valor fora da lista não acorda ninguém e aparece no registro.
2. Dois assuntos têm conversas separadas; o segundo evento do mesmo assunto continua a dele.
3. Três eventos seguidos geram um turno; um evento durante o turno gera um só turno depois dele.
4. Silenciar durante a espera cancela o aviso; o mesmo com o canal no teto.
5. Depois de reiniciar o servidor com um lote em espera, o aviso sai uma vez.
6. Cada um dos cinco casos pede cartão, também em acesso total; as mudanças livres não pedem. Um teste percorre as duas listas.
7. A tela, a ferramenta e a importação recusam o mesmo documento inválido com o mesmo motivo.
8. O modo de teste não grava, não abre conversa e não chama motor.
9. A busca pelo valor sintético de um campo pessoal, depois do turno, só o acha no banco de conversas.
10. Quem conversa com o bot lê a conversa do assunto; quem só o vê, só gerencia bots ou não tem acesso recebe 404; a conversa privada de cada pessoa continua só dela; o turno não grava memória de longo prazo.
11. O turno aberto por evento não consegue mudar o canal.
12. A sondagem sem mudança não abre turno; a primeira leitura não gera evento; uma falha não avança o cursor.
13. Num grupo, cada assunto novo vai a um só bot e continua com ele; com todos ocupados, o lote espera e sai quando um fica livre; com o bot pausado, o próximo aviso vai a outro, em conversa nova.
14. Um fluxo com o mesmo dado em caminhos diferentes por tipo de evento acha o mesmo assunto e o mesmo destino nos dois tipos.
15. Um fluxo sem assunto abre uma conversa por evento e recusa `state`, `wait` e `changed`.
16. Um tipo de teste, registrado só no teste com um arquivo, passa pelo validador, pelo motor, pelo modo de teste, pelo `guide` e pela tela sem mudar nenhum deles.
17. Um documento com tipo desconhecido é recusado com o nome do tipo e a versão de `requires`; os documentos guardados de cada `format` continuam aceitos.
18. O fluxo exportado e importado em outra instalação é igual, sem segredo, bot ou dono.
19. Dois assuntos do mesmo canal e bot, cada um com uma palavra única na mensagem, na nota, num arquivo e numa tabela: por nenhum caminho de leitura o turno de um recebe a palavra, o título ou o id do outro, também com o processo do motor compartilhado.
20. O bot grava e relê a nota do próprio assunto; toda outra gravação de memória é recusada; apagar a conversa apaga a nota.
