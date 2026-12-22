# Spec — canal de entrada plugável (2026-12-22-15)

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-22-15 (feature, Integrações e serviços auxiliares; toca Servidor e conversas, Provedores e ferramentas e Interface e desktop) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-22-15-canal-de-entrada/grilling.md), Q501 a Q539 |
| Decisão duradoura | [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md), proposta |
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
- execução da sondagem e, depois, o quadro por nós, em entregas próprias.

Fora do escopo:

- ação do canal no sistema externo (Q508) e aprovação humana por ação (Q520);
- código, laço, conta ou transformação livre no fluxo; corpo em XML;
- repetir passos do Skill Burger: depois de acordar, passos fixos são dele;
- converter os gatilhos de aplicativos conectados;
- sala como destino (Q535): o formato aceita o acréscimo depois;
- converter ou retirar o webhook por bot: ele continua, e a conversão é mudança própria (Q530).

### Limites declarados

| Limite | Depende de |
| --- | --- |
| Canal que pertence a um setor (o dono, não o destino): o formato aceita, mas ligar é recusado enquanto não houver unidades | 2026-12-13-11 |
| Bot que precisa agir sem ninguém olhando: o autor responsável tem de ter `bots.trust`, porque sem ela o turno roda em “perguntar” (ADR 0012, item 1.6) | tarefa 6 da 2026-12-14-28, que aplica o nível |
| Criar canal exige `webhooks.create` e, hoje, também `bots.manage` | 2026-12-13-12, que retira o desconto |
| Sondagem que chama servidor MCP do bot | fatia F11 do plano; ver [risco aberto](#risco-aberto-mcp-fora-de-um-turno) |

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
| ordem 502 concluída | ordem 502, encerrado | encerra a conversa; ninguém acorda |

“Assunto” é o termo destes documentos. O da tela pode mudar na F8, sem mudar o formato.

Nenhum nó, campo, tela ou texto do produto usa termo de um ramo de negócio. Os nomes de campos de um sistema só aparecem dentro do fluxo dele. Um teste recusa termos de atendimento em `server/event-channels/`, `shared/event-channel.ts` e nas chaves de tradução do canal.

## Documento do fluxo

As chaves são em inglês, como o código; a tela as mostra traduzidas.

```json
{
  "format": 1, "id": "work-orders", "version": "1.0.0", "name": "Ordens de serviço", "perDay": 500,
  "nodes": [
    { "id": "in", "type": "source", "mode": "webhook", "auth": { "kind": "header-secret" },
      "event": { "type": "event", "id": ["eventId"], "at": "sentAt" } },
    { "id": "order", "type": "subject", "key": ["order.id"], "order": "order.updatedAt",
      "keep": ["order.status"], "conversation": "per-subject", "idleHours": 24 },
    { "id": "rules", "type": "decide", "cases": [
      { "port": "done", "when": [{ "field": "order.status", "is": "in", "value": ["closed", "canceled"] }] },
      { "port": "taken", "when": [{ "field": "order.assigneeId", "is": "filled" }] },
      { "port": "opened", "when": [{ "field": "order.status", "is": "equals", "value": "new" }] },
      { "port": "news", "when": [{ "field": "order.status", "is": "changed" }] } ] },
    { "id": "close", "type": "state", "set": "closed" },
    { "id": "mute", "type": "state", "set": "silenced" },
    { "id": "gather", "type": "wait", "ms": 4000 },
    { "id": "call", "type": "wake", "by": "order.region",
      "to": [{ "value": "north", "slot": "north-team" }, { "value": "south", "slot": "south-team" }],
      "fields": [{ "path": "order.id", "kind": "id" }, { "path": "order.note", "kind": "text" }],
      "needs": ["mcp:orders"], "instructions": "Leia a ordem e diga o próximo passo.", "perMinute": 20 } ],
  "links": [["in", "order"], ["order", "rules"], ["rules.done", "close"], ["rules.taken", "mute"],
            ["rules.opened", "gather"], ["rules.news", "gather"], ["gather", "call"]]
}
```

O documento é a parte que viaja. A **instalação** do canal guarda à parte o que é local: dono, autor, segredo, qual bot ocupa cada vaga (`slot`), ligado ou pausado, revisão e posições dos nós na tela.

### Os sete nós

| Nó | Faz | Campos |
| --- | --- | --- |
| `source` | recebe ou busca; diz onde estão tipo, id e hora | `mode`, `auth` ou `poll`, `event` |
| `split` | separa uma lista do corpo em eventos | `items`, até 100 por corpo |
| `subject` | acha o assunto; guarda campos para comparar | `key`, `order`, `keep`, `conversation`, `idleHours` |
| `decide` | casos em ordem; vale o primeiro que casa | `cases` |
| `state` | muda o estado do assunto | `set`: `noted`, `silenced`, `open`, `closed` |
| `wait` | junta eventos do assunto | `ms`, de 0 a 600.000; padrão, ajustável: 4.000 |
| `wake` | acorda o destino | `by`, `to`, `fields`, `needs`, `instructions`, `perMinute`, `distribute` |

- **Os três efeitos da Q503:** chegar a `wake` acorda; chegar a `state` só atualiza; porta sem ligação, ou nenhum caso que case, ignora. Todo ignorado é contado com o motivo.
- **Caminhos:** nomes separados por ponto, mais `@header.<nome>` para cabeçalho. Um caminho nunca é expressão.
- **Operadores, lista fechada:** `equals`, `not-equals`, `in`, `not-in`, `filled`, `null`, `absent`, `changed`. Ausente e nulo são diferentes. Se uma condição usa um campo ausente sem ser `absent`, o evento sai como **formato inesperado**: não acorda ninguém e aparece no registro.
- **`changed`** compara com o campo guardado em `keep`. No primeiro evento do assunto não há anterior, e o resultado é falso.
- **`keep`** aceita só os tipos `id`, `number`, `boolean`, `date` e `choice`, nunca `text` nem campo pessoal.

### Campos do aviso

Cada campo tem um tipo que o núcleo confere: `id` (até 64 letras, números e `._:-`), `number`, `boolean`, `date`, `choice` (lista de valores do fluxo) ou `text`. Ele pode levar `personal: true`.

- Valor que não cabe no tipo sai do aviso e vira “omitido: tipo inesperado”.
- Um campo sem `personal` cujo valor parece e-mail ou telefone também sai, com o motivo no registro. É uma rede de proteção, não a classificação: quem configura marca o campo.
- `text` conta como texto de terceiros, e com `personal` entra no caso 3 da Q514.

### Validação

Uma função só, usada pela tela, pela ferramenta do bot e pela importação. Ela recusa com o nó e o motivo:

- mais de uma fonte, ciclo, nó solto ou mais de 30 nós;
- ligação entre tipos que não se ligam; caminho que não termina em `state`, `wake` ou porta livre;
- `decide`, `state`, `wait` ou `wake` sem `subject` antes;
- chave desconhecida, documento acima de 64 KB, instruções acima de 20.000 caracteres ou algo com forma de segredo;
- `perMinute` fora de 1 a 120, `perDay` fora de 1 a 10.000.

Repetidos, estado silenciado, tetos, pausa e registro são do núcleo. Não são nós, e um fluxo não consegue omiti-los.

## Caminho de um evento

1. **Receber.** O endereço é `POST /hooks/ch_<id>`, no receptor que já existe, pelo encaixe `door` de `server/webhook-ingress.ts`. A autenticação é por segredo em cabeçalho ou HMAC-SHA256 com cabeçalho e prefixo escolhidos numa lista. O segredo no caminho do endereço vale para sistemas que não mandam cabeçalho. O corpo vai até 256 KB.
2. **Normalizar.** `split`, tipo, id e hora. Sem id, o fluxo pode compor um com vários campos.
3. **Achar o assunto.** Sem chave, é formato inesperado.
4. **Decidir.** O motor é puro: recebe o fluxo, o evento e o estado; devolve o efeito e o caminho percorrido. O modo de teste usa o mesmo motor.
5. **Aplicar numa transação:** repetido, estado, lote em espera e registro.
6. **Responder `202`** depois da gravação e antes do turno.

**Repetidos.** O mesmo id no mesmo canal, em sete dias, não gera aviso novo. Um repetido que silencia ou encerra ainda aplica o estado, o que é seguro repetir.

**Fora de ordem.** Com `order`, um evento mais velho que o último aplicado não reabre nem altera o estado; fica como “atrasado”.

**Silenciado e encerrado.** O núcleo confere o estado antes de todo aviso, na decisão e de novo quando a espera acaba. Silenciar ou encerrar apaga o lote em espera. Um turno em curso termina: o canal não o interrompe.

**Reabrir.** Só um nó `state` com `open` tira o silêncio. Um evento que leve a `wake` num assunto encerrado abre um assunto novo com a mesma chave, em conversa nova.

**Tetos.** O padrão é de 20 avisos por minuto por destino (`perMinute`, no nó `wake`) e 500 por dia por canal (`perDay`, no documento), ambos ajustáveis. Passar do teto segura o lote até haver espaço e avisa o autor. Eventos que mudam estado são sempre processados, mesmo no teto e com o canal pausado: perdê-los faria o bot agir num assunto que já saiu das mãos dele.

**Laço.** Quando o bot age no sistema, o sistema pode mandar um evento de volta. O fluxo precisa distinguir a origem por um campo. Se a pessoa declara que o sistema não a distingue, ligar exige `perMinute` de no máximo 5.

## Assunto, conversa e fila

### Conversa

- Uma conversa por canal, bot e assunto, reaproveitada a cada aviso (Q504). `conversation: "per-event"` abre uma nova por aviso.
- Encerra por `state: closed` ou depois de `idleHours` sem evento; padrão, ajustável: 24 horas. O próximo aviso abre outra.
- Se o destino muda, a conversa anterior encerra e o novo bot abre a dele, sem herdar a outra.
- Lê a conversa quem usa o bot que a recebeu (Q525), como descrito em [Quem lê](#quem-lê).
- Nessas conversas o bot lê a memória comum dele e não grava memória de longo prazo (Q526). A camada de memória seria uma só para todos os assuntos, e o dado de um apareceria em outro.

### Destino em grupo

Um grupo funciona como fila (Q536 a Q539). O documento continua nomeando vagas; a instalação diz se a vaga é um bot, uma lista de bots ou uma equipe. O nó `wake` ganha `distribute`: `least-busy` (padrão) ou `round-robin`.

- **Equipe (Q536)** é o departamento de hoje, citado pela chave estável, que sobrevive a renomear. A lista de bots é lida na hora. Bot oculto e DmzBot próprio ficam de fora.
- **Mudança de composição (Q539):** o bot que entra na equipe passa a receber na hora, com aviso ao autor, e só se o autor tiver acesso a ele. Trocar a equipe ou a lista de bots do canal é o caso 2 da Q514. Um bot sem acesso do autor é pulado, sem pausar o canal.
- **Distribuição (Q537):** cada assunto novo vai a um só bot. Entre os que podem começar um turno, vai ao que tem menos assuntos abertos do canal; empate, rodízio.
- **Todos ocupados:** o lote espera, cifrado, no canal, e a execução só nasce quando há bot. Padrões, ajustáveis: aviso ao autor em 10 minutos e até 100 assuntos à espera. Acima disso, o assunto novo não acorda ninguém, e isso é registrado e avisado.
- **Fixação (Q538):** o assunto fica com o bot até encerrar. O bot que sai do grupo termina os abertos e não recebe novos. Se ele é pausado, apagado ou perde o acesso do autor, o próximo aviso vai a outro, em conversa nova, que relê a situação com as ferramentas dele.
- **Leitura:** cada conversa segue o bot que a recebeu, então quem usa só um bot da equipe vê só os assuntos dele.
- **Ao ligar:** pelo menos um bot do grupo tem de cumprir `needs`; a tela lista os que ficam de fora e por quê.
- **Troca de grupo:** só por regra do fluxo, quando o valor de `by` muda. Se o valor novo leva ao mesmo grupo, o bot continua. Transferir por ação do bot fica fora: ele transfere no sistema externo, e o evento de volta move o assunto.
- **Custo:** um assunto novo já abre conversa fria, de cerca de 36 KB, com um ou vários bots. O que se perde de cache entre conversas do mesmo bot não foi medido; a F5b mede os bytes.

### Quem lê

Proposta do usuário (Q525): o acesso segue o bot de destino, sem lista separada.

- **Hoje:** uma pessoa lê uma conversa quando lê o bot e a audiência da conversa a inclui (`VisibleSet.thread`, `server/bot-visibility.ts`). A audiência é de uma pessoa ou de uma sala.
- **Novo:** a conversa de assunto não tem pessoa dona e tem a audiência “quem usa o bot”. O nível mínimo é “conversar”. “Ver” não basta, para não levar dado pessoal a quem só enxerga o bot. Quem só tem `bots.manage` não lê.
- **Efeito de privacidade:** todos que usam o bot leem todos os assuntos dele, com os campos do aviso. O cartão de ligar e a tela dizem quem lê, com destaque quando o bot é aberto a todos.
- **Mudança de acesso ao bot** vale na hora, também para as conversas antigas.
- **Vários destinos:** cada conversa segue o bot que a recebeu. Se o assunto troca de bot, a anterior continua com os leitores do primeiro.
- **DmzBot próprio** de uma pessoa não pode ser destino, porque só ela o lê.
- **Perguntas e avisos** do turno vão ao autor do canal, não ao dono do bot.
- **Camadas:** a conversa não usa a pasta comum do bot. Arquivos, navegador e tabelas têm uma camada própria do bot para os canais, comum aos assuntos dele.

### Espera e junção

- O primeiro evento que acorda abre um **lote** do assunto. Cada novo evento entra no lote e reinicia a espera, até 30 segundos no total ou o próprio `ms`, o que for maior.
- Fechada a espera, uma execução entra na fila com a referência do lote. O texto só é montado quando o turno começa, então eventos que chegam com a execução na fila ainda entram nela.
- O que chega durante o turno forma o lote seguinte (Q515), que sai depois do fim real do turno, pelo evento que a fila já recebe. Não há tempo fixo de turno.
- Um lote leva até 20 eventos ou 48.000 caracteres. Acima disso ficam os mais novos, e o aviso diz quantos foram omitidos.
- Assuntos diferentes rodam em paralelo; o mesmo assunto, um turno por vez.

### O que o bot recebe

- A proveniência, as instruções do fluxo e os campos escolhidos num bloco de dados não confiáveis, como no webhook de hoje.
- As instruções vão na abertura da conversa, quando mudam e depois de uma compactação de contexto. Hoje elas se repetem inteiras em cada aviso.
- A primeira mensagem de uma conversa, e a que vem depois de um silêncio ou de eventos omitidos, pede que o bot releia a situação com as ferramentas dele. Nas outras, os campos bastam.

### Falhas

- A fila já refaz o que falha ao começar (`server/routine-recovery.ts`). Falha definitiva avisa o autor, e o assunto continua aberto.
- Turno parado em pergunta ou aprovação por 5 minutos avisa o autor; o lote seguinte espera.
- Reinício: assuntos, lotes e repetidos estão no banco. Um lote cujo aviso não chegou à conversa sai de novo.

## Sondagem

O formato entra na primeira entrega; ligar um canal de sondagem é recusado, com o motivo, até a execução existir (F10).

```json
{ "id": "in", "type": "source", "mode": "poll",
  "poll": { "everyMinutes": 5, "as": "reader",
    "call": { "kind": "app", "app": "orders", "tool": "ORDERS_LIST", "args": { "since": "@cursor" } },
    "items": "data", "cursor": "updatedAt", "compare": ["status", "assigneeId"] },
  "event": { "type": "status", "id": ["id", "updatedAt"], "at": "updatedAt" } }
```

- **O que pode chamar (Q519):** `mcp`, `app`, `http` ou `script`, sem lista de permitidos no canal. O script devolve a lista de itens, e não um aviso.
- **Quem chama:** o bot da vaga `as`, com a autoridade do autor do canal e do dono do bot (ADR 0012). A chamada passa pelas mesmas portas que o script de rotina usa, em `server/host/routine-script-tools.ts`.
- **O que comparar:** `compare` lista os campos. O núcleo guarda por item só um resumo com chave (HMAC) desses campos, e gera evento quando ele muda.
- **Primeira leitura:** guarda a base e não gera evento.
- **Cursor:** só avança depois que os eventos da rodada foram gravados.
- **Uma rodada por vez.** Falhas seguidas espaçam a próxima, de 15 minutos a 4 horas. Mais de 500 itens é falha visível, sem avançar o cursor.
- **Credencial:** `app` e `mcp` usam a conexão que já existe. `http` pode citar um segredo do canal, guardado selado e posto no cabeçalho pelo servidor; o documento traz só o nome.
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

Trocar o script ou a chamada de uma sondagem já ligada pede cartão, como ligar de novo (Q528, caso 1).

### Risco aberto: MCP fora de um turno

Os servidores MCP do bot são montados pelo motor para um turno. Chamá-los sem turno, com a credencial, o escopo de ferramentas e o registro certos, **não está provado**. A F11 começa por essa prova. Se ela falhar, a sondagem fica com `app`, `http` e `script`, e a alternativa volta ao usuário. Nada nesta spec depende da F11.

## Configuração

### Autoridade

- Cria, edita e liga quem tem `webhooks.create` e gerencia os bots das vagas. Com um bot, vale a permissão de quem pediu.
- O autor responsável é quem ligou o canal. O canal entra em `server/host/automation-authority.ts` como mais uma espécie: pausa se o autor é desativado, perde a permissão ou o acesso ao bot de uma vaga, e volta ou é assumido como hoje. Numa vaga com grupo, o bot sem acesso é pulado, e o canal só pausa se não sobrar nenhum.
- Um bot só muda um canal numa conversa com uma pessoa. Um turno aberto por evento externo não muda canal nenhum, nem para pausar (Q527). O endereço com segredo já segue essa regra (`server/webhook-address.ts`).

### Os cinco casos

O servidor compara a revisão nova com a atual e classifica a diferença. O modelo não opina, e o acesso total não dispensa o cartão.

| Caso | O que o servidor considera |
| --- | --- |
| 1. Ligar a um sistema real | gerar o primeiro endereço com segredo, a primeira rodada de sondagem, ou trocar o script ou a chamada de sondagem ligada |
| 2. Mudar o destino de fluxo ligado | vaga que troca de bot, de lista de bots ou de departamento, valor ou destino novo em `to`, `by` diferente, `wake` novo |
| 3. Incluir dado pessoal ou texto de terceiros | campo novo em `fields` com `personal` ou `text`; campo que passa a ser um deles ou perde a marca `personal` |
| 4. Afrouxar proteção | subir `perMinute` ou `perDay`; tirar, editar ou passar para depois um caso que leva a `silenced` ou `closed`; desligar o registro |
| 5. Apagar | fluxo ligado, ou o histórico dele |

- O cartão diz em frases quem acorda, com que campos, os tetos e o que muda, e traz o atalho para a tela. Ele vale para aquela revisão: se o fluxo mudar antes da resposta, o cartão expira.
- Só responde uma pessoa que poderia fazer a mudança pela tela. A mudança comum que vier no mesmo pedido espera junto.
- O resto vale na hora, com o cartão de desfazer que os gatilhos já têm (Q523).
- Pela tela, a própria pessoa confirma a mudança num aviso com o mesmo texto.

### Conferência ao ligar

O canal só liga se tudo vale (Q520); senão, diz o que falta:

- cada vaga tem pelo menos um bot ativo que o autor alcança;
- cada item de `needs` está permitido ao bot sem pedir aprovação, e o autor tem `bots.trust` se algum pediria;
- o dono é a organização;
- a fonte é webhook, até a F10.

`needs` só declara. Ele não concede ferramenta nem escolhe perfil de capacidades.

### Amostra e modo de teste

- **Colar uma amostra:** a pessoa ou o bot entrega um corpo de exemplo. O servidor o usa na memória e responde com nomes e tipos dos campos.
- **Coletar do sistema:** com o endereço já aprovado, até 50 eventos entram só como nomes, tipos e presença de campos (Q506). Nenhum valor é guardado, nem o do tipo do evento; os valores das regras vêm da pessoa ou da documentação do sistema. Nome de campo que parece telefone ou e-mail é trocado por “campo omitido”.
- **Modo de teste (Q513):** passa a amostra pelo motor e mostra, nó a nó, o que casou, o estado, o destino, o que o bot receberia e os bytes. Não grava, não acorda e não gasta modelo.
- **Só observar:** um canal ligado pode decidir e registrar “acordaria” sem acordar. É assim que ele roda ao lado da ponte.

### Ferramenta do bot

- Uma ferramenta, `event_channel`, com `action`: `guide`, `list`, `read`, `change`, `test`, `sample`, `turn_on`, `pause` e `delete`.
- `change` leva a `revision` lida e alterações por nó (adicionar, alterar, ligar, remover). Revisão velha é recusada, para bot e pessoa não se sobrescreverem.
- O formato dos nós vem de `guide`, só quando pedido. A definição no catálogo tem até 1.000 bytes, é adiada no Claude e fica na busca da ponte nos outros motores.
- `read` nunca devolve segredo nem endereço com segredo.

### Importar e exportar

- O arquivo é o documento, com `format` e `version`. Não leva dono, autor, segredo, bots nem posições.
- Importar cria um canal desligado, com as vagas vazias. As instruções aparecem inteiras para a pessoa, porque o bot as tomará como texto de confiança.
- Atualizar um canal a partir de arquivo passa pela mesma comparação dos cinco casos.
- Os fluxos prontos moram no ToolBox. O repositório do DmzBot só tem exemplos sintéticos nos testes.

## Interfaces e UX

- **Rotas**, em `server/routes/event-channels.ts`: listar, ler, criar, mudar por revisão, testar, ligar, pausar, apagar, amostra, registro, exportar e ler o endereço. Leitura para quem gerencia os bots de destino; mudança também com `webhooks.create`. Cada rota tem linha em `server/identity/route-permissions.ts`.
- **Tela em lista (F8):** uma seção “Canais” na página de gatilhos. Cada passo é um cartão em ordem, com “próximo passo” em lista. Há painel de teste, registro com filtros, tetos, pausa e aviso do que falta para ligar.
- **Quadro por nós (F12):** o mesmo documento, com a mecânica do mapa da equipe extraída para um quadro genérico, sem mudar o mapa. Ligar nós funciona com mouse e com teclado. Em tela estreita fica a lista.
- Textos em `en` e `pt-br`; Midnight e Daylight, tela larga e estreita ([DESIGN.md](../../../../DESIGN.md)).

## Dados

Banco novo, `event-channels.db`, no diretório de dados, com `node:sqlite`, que o projeto já usa. Não há migração de banco existente nem dependência nova.

| Tabela | Guarda |
| --- | --- |
| canais | instalação, revisão ativa, segredo selado |
| revisões | o documento, quem mudou, quando e por qual cartão; as 50 últimas |
| assuntos | HMAC da chave, estado, campos de `keep`, ordem, conversa, bot |
| lotes | campos em espera, cifrados, e a execução ligada a eles |
| recebidos | HMAC do id, por sete dias |
| registro | hora, tipo de efeito, motivo, nó, HMAC do assunto, destino, bytes |

- **Chave de cifra:** 32 bytes aleatórios num arquivo próprio, `event-channels-key`, com permissão 0600, criado na primeira gravação e fora de cópias. É o desenho do `webhook-key` de `server/webhooks.ts`, com arquivo separado. A cifra é AES-256-GCM, de `node:crypto`. As chaves dos HMAC derivam dela por finalidade.
- **Chave perdida ou danificada:** os canais pausam com o motivo, o servidor sobe, e a pessoa gera segredos novos. Os lotes em espera se perdem e são contados.
- **Dado pessoal:** os campos do aviso ficam cifrados do recebimento até a mensagem entrar na conversa, e aí o lote é apagado. `routines.json` guarda só a referência do lote. Depois disso, o texto existe só na conversa.
- **Registro:** sem valores, por 90 dias; padrão, ajustável. Assuntos encerrados saem no mesmo prazo.
- **Apagar:** apagar o canal remove o canal, os assuntos e o registro; as conversas ficam. Apagar o histórico remove também as conversas dos assuntos.

## Segurança

- O valor de um evento só escolhe entre os destinos de `to`. Valor fora da lista não acorda ninguém e aparece no registro.
- O segredo é por canal, trocável, guardado com hash e cópia selada, fora de log, documento, amostra e ferramenta.
- Os campos chegam ao bot no bloco de dados não confiáveis. A política de aprovação de ação de risco é da 2026-12-13-13; o canal só marca a proveniência.
- Turnos do canal não usam a conexão pessoal de ninguém, como os de webhook hoje.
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
| Definição da ferramenta no catálogo | 0 | até 1.000 bytes; adiada no Claude |
| Dado pessoal em arquivo depois do turno | presente em `webhooks.json` e `routines.json` | ausente dos arquivos do canal e de `routines.json` |

A qualidade se confere no piloto, na fila de teste, com autorização do usuário: respostas comparadas às da ponte nos mesmos assuntos.

### Paridade com a ponte

O fluxo do ChatPro, no ToolBox, passa nesta lista com eventos sintéticos e depois na fila de teste. Esta seção usa os termos daquele sistema.

| Comportamento da ponte | No canal |
| --- | --- |
| Vários setores num endereço; fila sem bot não avisa | `by` e `to`; valor fora da lista ignora |
| Só mensagem do cliente acorda; origem desconhecida não | casos de `decide`; formato inesperado não acorda |
| Humano no ticket ou ticket finalizado retira o ticket | `state` silenciado e encerrado, até em evento repetido |
| Ticket transferido muda de setor | troca de destino, com conversa nova |
| Espera de 4 s junta mensagens | `wait` |
| Um aviso por vez por ticket; mensagem no turno espera | lote seguinte, pelo fim real do turno em vez de 120 s |
| Confere de novo antes de enviar | estado conferido ao fim da espera |
| Repetido em 10 minutos não avisa | sete dias |
| Teto por minuto por fila | `perMinute` por destino |
| Botão de parada | pausar o canal, que continua atualizando o estado |
| Registro com o ticket em hash, sem texto | registro com HMAC |
| Falha de aviso pausa o ticket por 5 minutos | sem salto de rede; a fila refaz e avisa o autor |
| Coleta só de nomes e tipos | amostra |
| Lista opcional de números permitidos | caso de `decide` com `in` |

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
14. O fluxo exportado e importado em outra instalação é igual, sem segredo, bot ou dono.
