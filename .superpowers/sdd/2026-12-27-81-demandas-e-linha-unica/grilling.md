# Grilling — linha única por bot, sessões isoladas e ciclo de vida de demandas (2026-12-27)

Pedido do usuário, em três falas:

> “a ideia de interagir sempre com uma sessão só sem precisar ficar vizualizando e gerando novas sessões para interagir isso vai ser importante quando implementarmos os canais de interação com os bots via whatsapp com waha e com telegram e também isso seria interessante até mesmo para observabilidade para os bots autonomos da organização, só que precisamos estruturar como seria essa gestão de sessões nos bastidores da aplicação de forma que fique estruturada sem perder a qualidade das respostas”

> “termos um ciclo de vida de tarefas e demandas para os bots autonomos e os pessoais […] onde toda e qualquer demanda que qualque bot receba tem um ciclo de vida facilitando a continuação posteriormente ou até mesmo a sensação de proatividade do bot”

> “como que poderiamos ter um quadro de tarefas do grupo ou até mesmo um quadro de tarefa do bot”

Mudanças relacionadas: [2026-12-27-79](../../../docs/changes/registro/2026-12-27-79.md) (pré-requisito), [2026-12-27-81](../../../docs/changes/registro/2026-12-27-81.md), [2026-12-27-82](../../../docs/changes/registro/2026-12-27-82.md), [2026-12-27-83](../../../docs/changes/registro/2026-12-27-83.md) e [2026-12-27-84](../../../docs/changes/registro/2026-12-27-84.md). A [2026-12-27-78](../../../docs/changes/registro/2026-12-27-78.md) e a [2026-12-27-80](../../../docs/changes/registro/2026-12-27-80.md) são citadas em decisões.

O usuário aceitou todas as recomendações, com duas escolhas próprias (R6 Q3 e R6 Q5) e uma restrição geral: “não devemos engessar a solução para o atendimento, qualquer implementação deve manter a capacidade de acoplamento com diferentes processos”.

## Fatos levantados

Lidos na `main` em #803, sem execução.

- Todo bot já tem uma conversa principal, onde abre com as conversas ocultas e onde rotinas e resumos reportam (`server/main-thread.ts`).
- Cada execução de rotina, cada passagem entre bots e cada assunto de canal abre uma conversa própria; o limite é de 16 simultâneas por bot (`server/bot-thread-limits.ts`).
- Tudo o que é guardado tem um público: `team`, `room:<id>`, `member:<pessoa>` ou `subject:<conversa>`. Um turno só lê o que é do time ou do próprio público e só escreve no próprio; nem administrador é exceção (`server/audience.ts`, ADR 0011 e ADR 0020).
- Os canais de entrada agrupam eventos por assunto e dão a cada assunto conversa e público próprios (`server/event-channels/`). O público do assunto é nomeado pela conversa, então o mesmo assunto em outra conversa começa do zero.
- O canal de entrada atende eventos de sistemas e não liga número de telefone a pessoa; a conversa de pessoa por mensageiro ficou como mudança irmã sem registro (decisão de 2026-12-23).
- Sessão do motor, cache, compactação e notas de conversa são por conversa. O resumo da dobra do servidor é curto (menos de 500 palavras).
- Existe ciclo de vida completo só para trabalho passado de um bot a outro: `queued`, `running`, `needs_input`, `waiting`, `completed`, `failed`, `cancelled`, com eventos somente de acréscimo (`server/runtime/`). Para o que uma pessoa pede não há registro que sobreviva à conversa; há um resumo do trabalho das últimas 48 horas (`server/recent-work.ts`).
- Instinct, por engenharia reversa de terceiros: quadro de tarefas sempre à vista do modelo, só com identificador, dono e título, detalhe por ferramenta; falhas relatadas de lembrete que não chegou e de laço de verificação.

## Decisões

| Q | Decisão |
| --- | --- |
| Base | Várias sessões de trabalho por trás de uma linha única, com isolamento onde o processo pede. O isolamento é imposto pelo servidor, como já é hoje, não por instrução no prompt. |
| R1 Q2 | A linha é o par bot × chave. A chave vem do processo acoplado (pessoa, contato, pedido, chamado, lote), declarada na configuração do bot ou do canal, reaproveitando o mecanismo de assunto e de público. O servidor não conhece “atendimento”. |
| R1 Q3 | A memória isolada pertence à chave, não à conversa. O processo escolhe se a chave é contínua (padrão) ou descartável. |
| R1 Q4 | Mantém-se a regra atual: a sessão lê o que é do bot e da organização e escreve só na própria chave. Nada sobe sozinho. |
| R1 Q5 | Quem acompanha um bot autônomo vê uma linha de operação com acontecimentos por chave (aberta, em andamento, concluída, repassada, falhou, custo), sem conteúdo. |
| R1 Q6 | Chegando algo novo numa chave com trabalho em andamento, o bot responde na hora e o trabalho segue por baixo. O processo pode pedir fila estrita. |
| R2 Q1 | A frente única é uma sessão leve que só existe quando alguém conversa com o bot (pessoa ou outro bot). Evento de processo vai direto à sessão da chave. |
| R2 Q2 | A frente conhece as outras sessões em dois níveis: quadro de trabalho sempre à vista, sem conteúdo; detalhe sob demanda, por ferramenta. |
| R2 Q3 | A frente só alcança as chaves que quem pergunta pode ler. Cria-se uma permissão explícita de operador por bot, dada pelo admin da organização ou do setor, para pessoa ou bot conectado; toda consulta através de chaves fica registrada. Muda a regra absoluta de hoje. |
| R2 Q4 | Cada sessão de trabalho mantém um estado curto e estruturado (objetivo, feito, pendente, travado em quê), atualizado pelo servidor ao fim de cada turno, no formato do resumo da 2026-12-27-79. |
| R2 Q5 | Quem opera o bot pode, pela frente, orientar, pausar, retomar e cancelar uma sessão, com registro na linha de operação. O interlocutor comum só age na própria chave. |
| R2 Q6 | A web abre cada bot numa linha única, com as sessões de trabalho como atividade que se expande. A conversa manual deixa de ser o padrão e continua disponível por enquanto. |
| R3 Q1 | Todo pedido que um bot recebe abre uma demanda (pessoa, bot, canal, rotina). A que se resolve no mesmo turno fecha em silêncio e não aparece no quadro. |
| R3 Q2 | Toda demanda aberta diz quem deve o próximo passo: o bot, a pessoa ou alguém de fora. |
| R3 Q3 | Compromisso dito de passagem pela pessoa vira demanda dela, com a frase literal como origem, visível e desfazível, com a proteção de hipótese da 2026-12-27-78. |
| R3 Q4 | Toda demanda aberta tem data de próxima verificação, definida pelo bot a cada mudança de estado. É o servidor que acorda o bot quando a data chega. |
| R3 Q5 | Depois de três perguntas espaçadas sem resposta (ajustável por bot), o bot para de perguntar e a demanda fica parada. Há horário de silêncio por pessoa. |
| R3 Q6 | O bot retoma sozinho o que está dentro do mandato. Fora dele, a demanda fica “aguardando autorização”, sem depender de cartão. |
| R4 Q1 | Vínculos entre demandas: é parte de, depende de, tem relação com. Concluir uma demanda acorda a que dependia dela. Vínculo entre chaves só para quem opera. |
| R4 Q2 | Quem deve o passo fecha com evidência curta. A que não pode ser verificada fecha como “concluída sem confirmação”. O juiz de término fica para depois. |
| R4 Q3 | Bot que precisa de outro abre demanda filha nele; a original espera. A origem vê o estado da filha, não o conteúdo. |
| R4 Q4 | A pessoa tem um quadro só, com as demandas dela em todos os bots que usa, consultável em qualquer bot pessoal. |
| R4 Q5 | De uma chave isolada só sobe o procedimento, nunca o dado da chave. A revisão de fundo da 2026-12-27-80 extrai, uma guarda determinística barra identificadores da chave, e o operador pode reverter. Sem aprovação prévia. |
| R4 Q6 | Quem opera tem contagens por tipo, estado, duração e custo, calculadas pelo servidor sobre todas as chaves. O tipo é um rótulo curto definido pelo processo. |
| R4 Q7 | No mensageiro, o número só vira pessoa conhecida quando ela o vincula pela web, com código. Não vinculado: recusado no bot pessoal; no bot da organização vira chave própria, se o processo aceitar desconhecidos. |
| R5 Q1 | Os quadros da pessoa, do bot, do grupo e do setor são visões de um único registro de demandas. |
| R5 Q2 | Demanda endereçada ao grupo entra sem dono. Atribui o líder do grupo, quando há; sem líder, um membro apto a pega pela regra do processo (tipo, carga ou ordem). |
| R5 Q3 | Um dono por vez. Mais de um bot, por demandas filhas. |
| R5 Q4 | O quadro é gerido por conversa com o bot e pela tela, com os mesmos comandos e o mesmo registro. |
| R5 Q5 | Prazo opcional e prioridade simples (normal ou urgente). Nada de estimativa, esforço ou etapas personalizadas. |
| R5 Q6 | Cada bot tem à vista as próprias demandas abertas (identificador, título, estado, prazo), até 30 linhas por urgência e prazo; o resto por ferramenta. O líder vê também o quadro do grupo. |
| R5 Q7 | Demanda de chave isolada aparece ao grupo com tipo, estado e dono; título e conteúdo só para quem opera ou tem acesso à chave. |
| R6 Q1 | Cada execução de rotina abre uma demanda, e a conversa dela passa a ser a sessão de trabalho. |
| R6 Q2 | A sessão de trabalho encerra quando a demanda fecha. Demanda reaberta começa em sessão nova, que herda o estado final e as notas da chave. |
| R6 Q3 | **Escolha do usuário.** A recomendação era o servidor avisar os operadores no bot pessoal de cada um. O usuário: “geralmente na estrutura de bots sempre vai ter um bot que vai ter acesso a um humano a quem recorrer sempre vai ser explicito nas intruções quando construir a equipes de bots”. A demanda parada, com falha ou aguardando autorização sobe pela estrutura de bots. |
| R6 Q3a | Ela abre uma demanda filha no bot de recurso da equipe, e a original espera. O bot de recurso resolve ou leva ao humano. Sem resposta após as três perguntas, fica parada e visível na linha de operação. |
| R6 Q3b | O bot de recurso fica dito nas instruções da equipe e também num campo da configuração dela, que o servidor lê para encaminhar e para avisar, na montagem, a equipe que não tem nenhum. |
| R6 Q4 | A sala do grupo é a linha única do grupo, com o líder de frente. |
| R6 Q5 | **Escolha do usuário.** Limite de sessões de trabalho simultâneas por bot em 20 (“podemos deixar até 20 sessões”; hoje são 16), com o excedente na fila por urgência e prazo. É limite de capacidade, não de gasto. |
| R6 Q6 | Cinco mudanças, nesta ordem: 2026-12-27-79, 81, 82, 83, 84. A 78 e a 80 correm em paralelo. |

Escolhas de construção do agente, apresentadas ao usuário sem objeção: estender o ciclo de vida que já existe para a passagem entre bots em vez de criar outro registro; a demanda pertence à chave de isolamento, como a memória; sem migração das conversas existentes, pois não há instalação em produção; a retenção segue a regra atual.

## Fora do escopo

- Moldar qualquer parte do desenho a atendimento ou a outro processo específico.
- Retirar de vez a conversa manual da web: seria remoção, com plano próprio, depois de usar a linha única.
- Juiz de término.
- Teto de gasto ou de tokens.
- Estimativa, esforço e etapas personalizadas no quadro.
- Política nova de retenção.
- A conexão técnica com WAHA e Telegram, além da regra de como o contato vira chave (R4 Q7), fica para a especificação da 2026-12-27-84.

## Confirmação

2026-12-27. Ao resumo final do grilling do Studio, que pedia em separado a confirmação deste entendimento, o usuário respondeu: “Sim”. Duas decisões foram alteradas depois, no [grilling do Studio](../2026-12-27-85-studio/grilling.md): a R4 Q7 foi ampliada (Q16 de lá) e a R2 Q6, com a mudança 2026-12-27-83, foi absorvida pelo Studio (Q18 de lá). A confirmação do entendimento não é aprovação de plano.
