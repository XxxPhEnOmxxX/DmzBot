# Grilling — canal de entrada plugável (2026-12-22)

**Pedido do usuário:**

- “temos um sistema de atendimento que utiliza um webhook para atualizar sobre o estado de atendimento e as filas ... temos uma solução provisoria chamada de ponte ... precisamos entender como que foi resolvido e como podemos fazer com que todas essa solução para o Chatpro seja algo modulável e não engessado no dmzbot pois o dmzbot deve ser um motor de agentes que deve ser plugavel em qualquer sistema e qualquer negocio”
- “Vamos seguir um fluxo grilling para planejarmos como vamos implementar isso”
- “Eu não quero que isso seja engessado para atendimento isso deve servir até mesmo para qualquer tipo de sistema que utilize webhook inclusive se não me engano temos também o polling na ponte e precisamos ver como podemos deixar isso facilmente configurável por meio de agentes ou interface”
- “a montagem desse canal de eventos poderia seria por nós por exemplos bem parecido com o n8n e bem intuitivo e com uma ferramenta que pode permitir por exemplo um bot configurar isso a gosto do usuário”

**Mudanças relacionadas:** 2026-12-13-12, 2026-12-13-11, 2026-12-13-13, 2026-12-13-10, 2026-12-14-02, 2026-12-14-17, 2026-12-14-25, 2026-12-14-28 e 2026-12-16-03.

**Recomendações:** aceitas, salvo Q512 e Q519, em que o usuário escolheu outra opção, e Q525, em que a proposta dele virou a recomendação. O orquestrador conduziu as rodadas em 2026-12-22.

## Fatos levantados

Lidos no código em `482e8e4227` ou medidos na fixture isolada, com motor falso e dados sintéticos.

- O webhook de hoje leva a um bot só e conhece conversa nova ou uma conversa por webhook. Dois assuntos com `sameConversation` caíram na mesma conversa (medido).
- O tipo e o id do evento vêm só de cabeçalhos (`server/webhook-ingress.ts:87-97`). Repetido com id só no corpo abriu duas execuções (medido).
- A fila já sabe quando o turno acabou, segura uma execução até uma hora marcada (`retryAt`) e junta eventos do mesmo gatilho (`server/routines.ts:766`).
- Um aviso em conversa nova manda cerca de 36 KB de instruções e mensagem; o terceiro na mesma conversa, cerca de 3,2 KB (medido, sem os esquemas de ferramentas).
- `webhooks.json` e `routines.json` guardam a prévia e o prompt, com o dado pessoal do corpo (medido).
- A ponte **não tem sondagem**: as únicas esperas dela são o laço interno e as novas tentativas de envio. Sondar é pedido novo.
- A rotina com script já verifica sem modelo: em quatro rodadas com uma mudança, dois turnos (a primeira leitura e a mudança) (medido). Ela não alcança os servidores MCP do bot.
- O mapa da equipe tem deslocar, zoom, arrastar e teclado, mas ninguém cria ligação nele.
- As unidades da empresa (2026-12-13-11) não existem no código.
- `webhooks.ts` está em 1.000 linhas e `routines.ts` em 1.529 de 1.531; o que entrar pede extração antes.

## Decisões

Rodada 1. Citação: “Q5212 um bot pode ter autonomia para configurar por completo solicitando permissões para decisões importantes” e “restante todas recomendações” (Q5212 é a Q512).

| Q | Decisão |
| --- | --- |
| Q501 | Mecanismo único para qualquer sistema, sem termo de atendimento no núcleo. Vocabulário: fonte, evento, assunto (chave), destino, regra, estado do assunto. O ChatPro é só o primeiro fluxo pronto. |
| Q502 | Fonte por webhook ou por sondagem produz o mesmo evento, com as mesmas regras e proteções. Na sondagem, a comparação com o último estado é sem modelo, e o bot só acorda quando algo mudou. |
| Q503 | Cada regra escolhe um de três efeitos: acordar o destino, só atualizar o estado do assunto, ignorar. |
| Q504 | Conversa por assunto, reaproveitada a cada evento e encerrada por regra da fonte ou por tempo parado. É o padrão, e o fluxo pode desligá-lo: evento isolado abre conversa nova. |
| Q505 | O aviso leva os campos que o fluxo escolher, marcados como dado não confiável. Dado pessoal pode ficar de fora campo a campo. |
| Q506 | Dois jeitos equivalentes de configurar: a tela e a conversa com um bot, que monta a partir de uma amostra. A amostra guarda só nomes e tipos de campo. |
| Q507 | As regras de destino ficam no canal e valem na hora. |
| Q508 | O canal é só de entrada. Para agir no sistema externo, o bot usa as ferramentas dele (MCP). |
| Q509 | O fluxo é só dado, nunca código. Sistema que não couber usa um adaptador externo que entrega no formato padrão. A ponte roda até o canal fazer o mesmo na fila de teste. |
| Q510 | O canal é um fluxo de nós guardado só como dados; a tela e a ferramenta do bot editam o mesmo documento. |
| Q511 | Poucos tipos de nó, fixos, sem nó de código, laço ou transformação livre. Tipos novos entram depois, um a um. |
| Q512 | **Escolha do usuário:** o bot configura o canal por completo (cria, edita, testa e liga) e pede permissão só nas decisões importantes. Não há etapa fixa de rascunho nem de “uma pessoa liga”. |
| Q513 | Modo de teste: passa uma amostra pelo fluxo e mostra, nó a nó, o que aconteceria, sem acordar bot. |

Q514. Citações, em sequência: “Q514 pode deixar o modelo decidir qual precisa de aprovação”, “Na verdade não” e “Pode colocar o recomendado”.

| Q | Decisão |
| --- | --- |
| Q514 | Lista fixa. O bot pede a aprovação de uma pessoa com permissão em cinco casos e em nenhum outro: (1) ligar o fluxo a um sistema real pela primeira vez, ao gerar endereço com segredo ou começar a sondar com credencial; (2) mudar o destino de um fluxo já ligado; (3) passar a incluir no aviso campo com dado pessoal ou texto escrito por terceiros; (4) afrouxar proteção: subir teto, tirar regra de silêncio, desligar auditoria; (5) apagar fluxo ligado ou o histórico dele. A aprovação é um cartão na conversa. Criar, ajustar filtro, testar, apertar proteção e pausar são livres. |

Rodada 2. Citações: “Q519 pode chamar oque quiser” e “Restante todas recomendações”.

| Q | Decisão |
| --- | --- |
| Q515 | O evento que chega durante um turno espera e entra junto no turno seguinte do mesmo assunto. |
| Q516 | O canal pertence à organização ou ao setor, com teto e visibilidade próprios, e mantém um autor responsável. |
| Q517 | O fluxo é arquivo importável e versionado, com alguns prontos no ToolBox. |
| Q518 | O formato já prevê a fonte por sondagem desde a primeira entrega; a execução dela vem em entrega própria, logo depois. |
| Q519 | **Escolha do usuário:** a sondagem pode chamar o que quiser (ferramenta MCP, API ou script), sem lista declarada. Consequências ditas a ele: roda com a autoridade e o isolamento da rotina com script, que hoje não alcança os MCPs do bot, e isso terá de mudar; o nó ganha um campo que diz o que comparar entre uma sondagem e outra. |
| Q520 | O canal só liga se as ferramentas de que o bot precisa já estiverem permitidas a ele, e avisa se alguma pediria aprovação. Não há aprovação humana por ação. |
| Q521 | O editor por nós sai do quadro que o DmzBot já tem (mapa da equipe), sem biblioteca nova. |
| Q522 | Primeira entrega: fluxo como documento único, ferramenta do bot e tela em lista. O quadro vem na entrega seguinte, sobre o mesmo documento. |
| Q523 | A edição de fluxo ligado vale na hora, exceto os cinco casos da Q514. |
| Q524 | “Um bot por gatilho” (Q269 da 2026-12-13-12) é trocado por “um canal pode ter vários destinos”, e o canal passa a ser o gatilho de entrada por webhook que a 13-12 previa. |

Rodada 3, com as perguntas que a spec deixou e um pedido novo. Citação: “Todas recomendações”, em resposta à lista das pendências com a recomendação de cada uma. Antes, o usuário tinha dito:

- sobre a Q525: “Na verdade isso vai depender de quem tem acesso ao bot né ?”;
- pedido da fila: “Podemos também mandar eventos para uma equipe também ou distribuir para determinados bots e tratar esses 2 cenarios como uma fila por exemplo”;
- “Oque seria assunto ?”. A spec ganhou uma tabela de exemplo no vocabulário, e o termo da tela pode mudar.

| Q | Decisão |
| --- | --- |
| Q525 | **Proposta do usuário:** lê as conversas do canal quem pode conversar com o bot de destino. Não há sala própria nem lista de leitores. A ADR 0020 emenda a 0011. |
| Q526 | Nas conversas do canal, o bot lê a memória comum e não grava nela. |
| Q527 | O bot só muda o canal numa conversa com uma pessoa, nunca num turno aberto por evento externo. |
| Q528 | Trocar o script ou a chamada de uma sondagem ligada pede cartão: conta como ligar de novo (caso 1 da Q514). |
| Q529 | Se o teste mostrar que o firewall barra mensagem legítima, em `/hooks/*` o corpo passa a só ser registrado, e o resto segue bloqueando. |
| Q530 | O webhook por bot de hoje continua. A conversão para canal é mudança própria. |
| Q535 | Sala como destino fica para depois; o formato aceita o acréscimo. A primeira entrega tem como destino um bot, uma lista de bots ou um departamento. |
| Q536 | Lista de bots e equipe funcionam como fila: cada assunto vai a um só bot do grupo e fica com ele até encerrar. Equipe é o departamento de hoje. |
| Q537 | Entre os bots prontos, recebe o que tem menos assuntos abertos do canal; empate, rodízio. Com todos ocupados, o assunto espera no canal, com aviso ao autor em 10 minutos e até 100 assuntos à espera (padrões ajustáveis). |
| Q538 | Bot pausado, apagado ou sem acesso do autor: o próximo aviso vai a outro bot do grupo, em conversa nova. Bot que só sai do grupo termina os abertos e não recebe novos. |
| Q539 | Bot que entra num departamento que é destino recebe na hora, sem cartão, com aviso ao autor. Trocar a lista de bots ou o departamento do canal pede cartão (caso 2 da Q514). |

Na mesma resposta: transferir por regra do fluxo está dentro; transferir por ação do bot sobre o canal está fora.

Rodada 4, da revisão do orquestrador contra o código da ponte. Citação: “Aprovo todas as recomendações. Inclusive, devemos implementar uma estrutura que seja fácil implementar novas regras, novas condições, novos tipos de integração, novos tipos de nós no canal.”

| Q | Decisão |
| --- | --- |
| Q540 | A fonte tem uma tabela de campos nomeados, com um caminho por tipo de evento. Os outros nós usam só o nome. |
| Q541 | A fonte tem três modos de verificação do endereço: nenhum, eco de parâmetro da consulta e eco de campo do corpo. |
| Q542 | O corpo pode ser JSON ou formulário. XML continua com adaptador. |
| Q543 | Cada campo nomeado pode ser lido com aparar espaços, minúsculas ou só dígitos. Comparar um campo com outro fica de fora. |
| Q544 | As regras ganham `above` e `below`, para número e data, sempre contra um valor fixo do fluxo. |
| Q545 | O assunto é opcional: sem ele, cada evento abre a própria conversa. |
| Q546 | A espera e o tempo parado deixam de ter padrão de conversa. Cada fluxo pronto traz os seus, e a tela e a ferramenta perguntam ao criar. Sem valor: sem espera e encerramento após 7 dias parado. |
| Q547 | **Pedido do usuário**, na citação acima: a estrutura torna fácil acrescentar regra, condição, tipo de integração e tipo de nó. Cada tipo é uma entrada de registro no código do DmzBot, com testes de completude e regra de compatibilidade do formato. Continua sem plugin de terceiros e sem nó de código (Q509, Q511). |

Decisão do orquestrador, no nível delegado: a spec declara como limites do formato a contagem de eventos por período, o aviso por algo que não chegou, o evento com vários assuntos sem lista e o texto que começa com um valor, com o contorno de cada um.

Rodada 5, sobre o isolamento entre assuntos, a partir da conferência feita na 2026-12-22-01. Citação: “Prossiga com todas as recomendações.”

| Q | Decisão |
| --- | --- |
| Q552 | As notas da própria conversa ficam permitidas nos assuntos, em pasta só daquele assunto, fora da camada comum. A memória de longo prazo continua fechada (Q526). |
| Q553 | Arquivos e tabelas são de cada assunto. O navegador continua comum aos assuntos do bot, por causa do login. |

Decisão do orquestrador, coerente com a Q526: no turno de um assunto, nenhuma busca ou leitura entre conversas alcança outros assuntos, nem mensagens nem notas, também quando o motor atende várias conversas num processo só. Entra na F5a.

Rodada 6, sobre o navegador comum. As duas perguntas levavam a recomendação “sim”. Citação: “Prossiga com as recomendações.”

| Q | Decisão |
| --- | --- |
| Q557 | Alternativa A da spec: cada assunto só vê as abas e os downloads que abriu, e tudo fecha ao fim do turno. O login continua comum ao bot. Fatia própria, F5c, depois da F5a. |
| Q558 | Até a F5c ser entregue, o turno de um assunto do canal não recebe o navegador. |

**Aprovado pelo orquestrador em 2026-12-22, no nível delegado:** os campos em espera ficam cifrados no SQLite do canal e são apagados quando o turno começa. São padrões ajustáveis: 20 avisos por minuto por destino e 500 por dia por canal. A espera de 4 s e o encerramento após 24 h, aprovados antes, deram lugar à Q546. O registro sem dado pessoal fica 90 dias, e os cinco casos pedem cartão mesmo em acesso total.

## Fora do escopo

- Ação do canal no sistema externo (Q508); código, laço e transformação livre no fluxo (Q509, Q511).
- Aprovação humana por ação do bot durante a execução (Q520).
- Sala como destino, nesta primeira entrega (Q535).
- Transferência de um assunto por ação do bot sobre o canal.
- Biblioteca de quadro ou de fluxo (Q521).
- Migrar os gatilhos de aplicativos conectados (`server/app-triggers.ts`) para o canal.

## Confirmação

2026-12-22: “restante todas recomendações”, “Pode colocar o recomendado”, “Restante todas recomendações”, “Todas recomendações” e “Aprovo todas as recomendações”, com as escolhas próprias da Q512, da Q519 e da Q525.

Aprovação final, em 2026-12-22: “Prossiga com as recomendações.” O usuário respondeu a duas perguntas do orquestrador:

1. “Aprovar a spec, o plano e a ADR 0020 (PR #257)”: aprovados, e a ADR passa a aceita.
2. A ordem de execução: a recomendada, com o quadro por nós (F12) logo depois da tela em lista (F8), ao lado da F10.
