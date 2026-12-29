# Spec — Demanda com ciclo de vida, despertar pelo servidor e quadros (2026-12-27-81)

**Aprovada pelo Chefe em 2026-12-27, por delegação do usuário** ([decisão](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md)). A U1, que emenda uma ADR aceita, foi decidida no mesmo dia, depois da resposta do usuário. Grillings: [linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) (R3, R4 Q1 a Q4 e Q6, R5, R6 Q1 a Q3b) e [canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (L6, I2, I7, I8, I9, I11, I12, N1 a N4). ADR: [0036](../../../architecture/decisions/0036-demanda-retomada-pelo-servidor.md), aceita. Plano: [2026-12-27-demandas-e-despertar](../plans/2026-12-27-demandas-e-despertar.md). Construída sobre a [spec da 82](2026-12-27-chave-de-isolamento-e-operador.md) e a [spec da 85](2026-12-27-leitura-unica-da-estrutura.md), sem redefinir os contratos delas.

## Decisões tomadas na aprovação

Pontos que o grilling não respondia. A U2 a U5 foram decididas pelo Chefe em 2026-12-27, pela recomendação e por delegação do usuário. A trilha feature foi confirmada no mesmo ato.

A U1 esperou o usuário. **Citação** (2026-12-27, repassada pelo Chefe): “Em relação às minhas decisões pendentes, prossiga com as decisões mais eficientes.” A resposta vale para as decisões pendentes em geral e não cita a U1; o Chefe aplicou a ela a recomendação que havia apresentado.

| Nº | Decisão | Situação |
| --- | --- | --- |
| U1 | Quando o servidor acorda o bot para continuar o pedido de uma pessoa, ele age com a autoridade dela, conferida na hora, e com o nível do bot. O que abriria cartão não é feito, e a demanda fica “aguardando autorização”. O sim vale só para aquela ação. A R3 Q6 pede “dentro do mandato, sem cartão”; a ADR 0021 (item 7.2) deixa hoje o retorno marcado por pessoa abrir cartão. | decidida |
| U2 | Só autoriza uma demanda que subiu ao bot de recurso quem já poderia: a pessoa do pedido ou o responsável pela automação. O humano do bot de recurso responde perguntas e orienta; o sim dele só libera a ação se ele for uma dessas pessoas. | decidida |
| U3 | O humano do bot de recurso é um campo opcional ao lado do bot (Q15 do Studio). Vazio, vale quem responde pelo grupo. | decidida |
| U4 | Entre as três perguntas: 1 dia até a segunda, 3 dias até a terceira e 3 dias até parar. Ajustável por bot. | decidida |
| U5 | Quem não definiu horário de silêncio tem o das 22h às 7h, no fuso da pessoa. Vale só para o que o bot inicia sobre demandas; aviso com hora marcada pela própria pessoa sai na hora. Ela muda ou desliga conversando com o bot. | decidida |

## Objetivo e experiência

Hoje um pedido vive enquanto a conversa anda. Se o turno acaba, se a resposta não vem ou se o servidor reinicia num mau momento, ninguém volta ao assunto. A pessoa precisa cobrar.

Depois desta mudança:

- todo pedido que um bot recebe é uma **demanda**, que sobrevive à conversa;
- o servidor acorda o bot na data certa, e o bot continua, pergunta ou encerra;
- quem pede vê num quadro só o que está com quem;
- o que trava sobe pela estrutura de bots até quem pode resolver, sem depender de alguém olhando.

**Critérios de sucesso.** Nenhuma demanda aberta fica sem quem deve o próximo passo nem sem data de verificação. Reinício não perde nem repete um despertar. Um pedido resolvido na hora não deixa rastro no quadro nem ocupa o prompt. Nenhum título de uma chave aparece a quem não tem acesso a ela. O código não tem palavra nem regra de um processo específico.

## Escopo

**Entra:** registro de demandas; estados, vínculos, evidência; despertar; perguntas e parada; retomada sem cartão; bot de recurso; demanda de grupo; compromisso dito de passagem; demanda de rotina; quadros por rota, por ferramenta e no prompt; contagens; preferências de silêncio e canal.

**Fica fora:** telas do quadro, que são da [87](../../../changes/registro/2026-12-27-87.md) (I12); envio por mensageiro ([84](../../../changes/registro/2026-12-27-84.md) e [97](../../../changes/registro/2026-12-27-97.md)); modelo de mensagem do canal oficial (I9, [98](../../../changes/registro/2026-12-27-98.md)); juiz de término; estimativa e etapas; teto de gasto; política nova de retenção; agente externo. Conversas existentes não são migradas.

**Quando aparece.** A linha única chega ao usuário no último passo do roadmap, depois do P15 da 82 e do P15 da 81; a [86](../../../changes/registro/2026-12-27-86.md) entra na `main` com a chave desligada ([decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md) de 2026-12-27, que emenda o I11). A 81 fica atrás da mesma chave da 82, `features.singleLine`. Desligada, nada é gravado nem despertado, e o prompt e as ferramentas são os de hoje. Assim esse último passo liga tudo de uma vez, sem uma pilha de demandas velhas para acordar.

## Design

### 1. O que é a demanda

O ciclo de vida entre bots (`runtime.db`) já registra cada **execução**: um turno ou um repasse, com começo, espera e fim. Ele vence em 72 horas e é apagado em 30 dias. A demanda é o registro acima dele: diz **o que** se deve, por quantas execuções for preciso. Fica no mesmo banco e na mesma transação. O contrato de `Assignment` não muda.

| Campo | Conteúdo |
| --- | --- |
| identificador | opaco e curto, usado na conversa e nas ferramentas |
| linha | a chave a que a demanda pertence (82); a do grupo sem dono não tem linha ainda |
| dono | um bot, ou ninguém (R5 Q3) |
| grupo | quando foi endereçada a um grupo (R5 Q2) |
| quem pediu | pessoa, bot, canal ou rotina, com a origem do ciclo atual |
| linha de origem | a linha por onde o trabalho entrou (item, contato, grupo ou nenhuma), herdada pelo que for repassado e nunca alterada; as proteções dessa linha valem também no turno despertado |
| quem deve o passo | `bot`, `person` ou `outside` (R3 Q2) |
| título e “o que falta” | até 120 e 400 caracteres; conteúdo da chave |
| nota | o “o que falta” inteiro, até 3.200 caracteres, quando não cabe em 400; dito ao bot ao despertar, fora das telas; conteúdo da chave |
| tipo | rótulo curto, vindo da configuração do processo, como na 82 (R4 Q6) |
| estado e motivo | seção 2 |
| prazo e urgência | prazo opcional; normal ou urgente (R5 Q5) |
| próxima verificação | obrigatória enquanto aberta (R3 Q4) |
| perguntas feitas | contagem e hora da última |
| origem literal | a frase da pessoa, até 400 caracteres |
| evidência | até 200 caracteres, no fechamento (R4 Q2) |

Cada mudança grava uma linha de histórico, só acréscimo, com autor (pessoa, bot ou servidor) e sem título nem texto.

### 2. Estados

| Estado | Quem deve | Sai quando |
| --- | --- | --- |
| sem dono | o grupo | alguém é atribuído ou pega |
| em andamento | o bot | muda o passo, fecha ou falha |
| esperando | pessoa ou alguém de fora | chega a resposta ou a verificação |
| aguardando autorização | quem pode autorizar (U2) | vem o sim ou o não |
| parada | ninguém cobra mais | alguém responde, retoma ou cancela |
| concluída | — | reaberta |
| concluída sem confirmação | — | reaberta |
| cancelada | — | reaberta |

Uma demanda parada guarda o motivo: sem resposta, falha ou limite. “Parada” não some: fica no quadro e na linha de operação.

### 3. Abrir e fechar (R3 Q1, R4 Q2)

**Abre** em todo pedido: mensagem de pessoa, pedido de outro bot, evento de canal e execução de rotina. A abertura entra na transação que começa a execução.

**A mesma demanda continua** quando a mensagem responde a uma pergunta ou autorização dela, quando vem de um repasse dela ou quando o bot diz, pela ferramenta, que é a mesma. Fora disso, é uma nova.

**Ao fim do turno**, o servidor decide pelo que aconteceu, sem perguntar ao modelo:

| O turno terminou | A demanda |
| --- | --- |
| com resposta, sem nada pendente | fecha em silêncio e não aparece no quadro |
| com pergunta ou cartão aberto | espera a pessoa |
| com trabalho entregue a outro bot | espera a filha |
| com o passo e a data declarados pelo bot | segue o que ele declarou |
| recusado por falta de autorização | aguarda autorização |
| com falha ou limite | continua em andamento, com nova verificação; na segunda falha seguida, para |

A resposta que promete voltar (“amanhã eu confirmo”) sem declarar o passo seria fechada por engano. Três barreiras, sem chamada de modelo a mais:

- a instrução do turno pede ao bot que declare o que fica para depois;
- em sessão de trabalho, o estado curto da 82 que ainda tem item em “pendente” mantém a demanda em andamento;
- na conversa de uma pessoa, a leitura em lote que já captura memória aponta também a promessa do bot, com a frase literal, e a demanda reabre. Ela chega minutos depois, e não roda com a manutenção de memória desligada.

**Fechar é de quem deve o passo.** O bot fecha a dele com evidência curta. A da pessoa fecha pela palavra dela, citada, ou pelo gesto dela no quadro. A de fora fecha com o evento que chegou. Sem evidência, fecha como “concluída sem confirmação”.

Fechada a última demanda aberta de uma sessão de trabalho, a sessão encerra (R6 Q2). Reabrir começa sessão nova na mesma linha, com o estado final e as notas, pelo mecanismo da 82. A conversa principal da pessoa nunca encerra por isso. A de um contato externo num canal também não (decisão do Chefe, 2026-12-28, por delegação; mudança 2026-12-27-84): é conversa, e não evento, e a mensagem seguinte depende do que acabou de ser dito.

### 4. Despertar (R3 Q4)

Um relógio só olha a próxima verificação mais cedo. Na hora:

1. escolhe as demandas vencidas e livres e junta as da mesma linha que têm a mesma pessoa e a mesma origem: cinco assim geram um turno, com até dez demandas. Pessoa ou origem diferentes vão em turnos separados, um depois do outro, porque um turno age por uma pessoa só: juntar daria a um pedido a autoridade de outra pessoa, ou marcaria como de fora o que não é;
2. começa o turno na sessão da linha, ou abre uma;
3. grava o início da execução e o despertar na mesma transação, então um reinício não perde nem repete;
4. o turno recebe id, título, estado, o que falta e a pergunta pendente, e a instrução de conferir o que já foi feito antes de refazer.

Não desperta a demanda que tem execução viva, nem a de bot pausado, linha pausada ou assumida (82). Ela espera, e desperta quando isso acaba. Verificação atrasada roda uma vez. O despertar é trabalho: conta nas 20 sessões, com a urgência e o prazo da demanda na fila da 82.

Se o bot não disser a próxima data, valem 24 horas. Se três despertares seguidos terminam sem nenhuma mudança, a demanda para, com o motivo “limite”. É o que evita um bot acordar para sempre à toa.

A resposta de quem devia, o fechamento de uma dependência e a mudança feita por alguém no quadro despertam na hora.

**Um relógio, não três.** Com a chave ligada, `check_back` passa a gravar a próxima verificação da demanda do turno, e o lembrete de 24 horas do ciclo atual não dispara para execução que tem demanda. As esperas por condição (`wait_until`) continuam, e quando vencem despertam a demanda. O arquivo antigo de retornos só se esvazia. Tirá-lo do código é remoção, com plano próprio.

**Emenda de 2026-12-28, decidida pelo Chefe: o lembrete de 24 horas não some, passa a ser a pergunta da demanda.** O relógio não acorda demanda com execução em curso, e a execução parada na pessoa (`needs_input`) conta como em curso. Calar o lembrete deixaria a pessoa sem aviso até o trabalho fechar, às 72 horas. A intenção é um lembrete, não dois, e não nenhum. Por isso, na execução que tem demanda, o lembrete sai às 24 horas e conta como a próxima pergunta: `asked` sobe um, e a data seguinte segue os espaços do bot e o horário de silêncio da pessoa. Quando o máximo de perguntas já foi atingido, o lembrete não sai, e o trabalho segue o seu prazo de fechar. A execução sem demanda continua como era.

### 5. Perguntar e parar (R3 Q5, L6, I8)

Quando a pessoa deve o passo, o bot pergunta no máximo três vezes, com os espaços da U4. Conta a primeira pergunta. Depois da terceira sem resposta, para de perguntar. O máximo e os espaços são ajustáveis por bot.

Perguntas de várias demandas à mesma pessoa, na mesma linha, saem juntas numa mensagem. Num destino que só admite uma pergunta por vez (I8), as outras esperam sem contar tentativa.

O horário de silêncio segura a **pergunta**, não o trabalho. A pergunta sai no fim do silêncio, e o espaço conta de quando ela saiu.

Qualquer resposta da pessoa zera a contagem. Uma demanda parada volta com uma palavra dela.

### 6. Retomar sem cartão (R3 Q6, U1)

Um turno que o servidor começa por causa de uma demanda não tem ninguém presente. Por isso:

- pedido de uma pessoa: vale a autoridade dela agora, dentro do dono e da configuração do bot (ADR 0012);
- pedido de automação: vale o mandato dela (ADR 0021);
- demanda sem pessoa e sem automação: não faz nada que dependa de autorização, em nenhum nível, nem com comando em “sempre permitir”; quem responde pelo grupo recebe um aviso na caixa de entrada, uma vez por demanda, sem o texto dela;
- demanda que um bot abre no turno de uma automação: herda a automação, e com ela o mandato, conferido a cada ação;
- pedido de outro bot: vale a origem dele, sem crescer.

O que precisaria de aprovação não abre cartão. O servidor recusa a ação, guarda qual era, pelo resumo e sem os argumentos, e põe a demanda em “aguardando autorização”. O pedido fica à vista na conversa e no quadro, sem prazo de motor. O sim abre um turno novo, em que só aquela ação passa, uma vez. O não encerra o caminho, e o bot segue sem ela ou fecha.

Cada demanda tem uma pergunta de autorização por vez: enquanto uma espera, outra ação é recusada sem abrir nova, para o sim ser sempre da ação mostrada. O que só existe em cartão da pessoa (excluir bot, importar skill, vínculo entre agentes) não é feito no despertar: o bot pede que ela escreva na conversa.

No e-mail, o pedido ao mandato leva a mensagem inteira, para o sim de um e-mail não servir a outro. Isso vale para toda automação, também com `features.singleLine` desligada, por ser aperto de segurança.

A regra de conteúdo de fora (ADR 0022) continua: uma demanda aberta por um turno marcado desperta marcada.

### 7. Bot de recurso (R6 Q3 a Q3b)

Cada grupo de bots tem um **bot de recurso**: o que tem acesso a um humano. Quando uma demanda de um bot do grupo para, falha ou aguarda autorização, o servidor abre uma **demanda filha** no bot de recurso, e a original espera.

- O campo fica na configuração do grupo, com o humano opcional (U3). Um grupo sem campo usa o do grupo acima.
- As instruções de cada bot do grupo dizem quem é o bot de recurso. O servidor escreve essa linha a partir do campo, então as duas coisas não divergem.
- A equipe sem bot de recurso é avisada na montagem: na resposta da operação, na conversa e na leitura do Studio. O aviso não impede.
- A filha leva tipo, estado, motivo e o que o bot escreveu em “o que falta”. O texto passa pela guarda da 82 que barra dados da chave; se ela barrar, vai sem o texto. O conteúdo da original só se lê sendo operador.
- O bot de recurso resolve ou pergunta ao humano, na conversa dele com essa pessoa, pelas regras da seção 5. O que ele responder volta à original e a desperta.
- O humano também escreve ali sobre outras coisas. Só vale como resposta a mensagem que o bot de recurso disser que responde àquela demanda. Outra mensagem abre o seu próprio pedido, e a filha continua esperando, com a contagem como estava (decisão do Chefe, 2026-12-28, por delegação).
- Quem já foi perguntado não é perguntado de novo por outro bot. Se a pessoa do pedido é também o humano do bot de recurso, a demanda que espera a resposta ou o sim dela não sobe: fica com o próprio bot e, sem resposta, para. A falha, que ninguém perguntou a ela, sobe (decisão do Chefe, 2026-12-28, por delegação; antes, a regra produzia a pergunta dobrada).
- Sem resposta depois das três perguntas, as duas ficam paradas e visíveis na linha de operação. Não há segundo salto, e a demanda do próprio bot de recurso não sobe para ele mesmo.
- O bot pessoal não está em grupo: a demanda parada dele fica só no quadro do dono.

Uma rotina que falha toda hora não enche o bot de recurso. Enquanto houver uma filha aberta da mesma automação pelo mesmo motivo, a nova ocorrência se junta a ela, com contagem.

### 8. Vínculos e demanda entre bots (R4 Q1, Q3)

| Vínculo | Efeito |
| --- | --- |
| é parte de | a mãe mostra quantas partes faltam; a última concluída a desperta |
| depende de | não desperta por data enquanto a outra está aberta; quando ela fecha ou é cancelada, desperta |
| tem relação com | nenhum, só mostra |

Ciclo é recusado. Vínculo entre chaves só por quem opera os dois bots.

Pedir trabalho a outro bot (`coordinate_bots`) abre a demanda filha por conta própria. A execução continua no ciclo atual, com os limites de hoje. Se a execução vence, a filha continua e desperta depois. Quem pediu vê o estado da filha; o resultado chega como hoje, pelo relatório.

**Emenda de 2026-12-28: a linha do trabalho repassado por um canal** (aprovada pelo Chefe, por delegação do usuário: é lacuna preenchida com regras que a spec já tem). Medido em servidor real: a demanda filha abria, mas na linha de pessoa do autor da automação com o bot que recebeu, e o `open` da ferramenta dava 404, porque a conversa do repasse não era sessão de linha alguma.

- **Origem num item:** o trabalho continua na linha do mesmo item, no bot que recebe, e a conversa do repasse é uma sessão dela.
- **Origem em contato ou grupo de fora:** linha própria e fechada (`group`), uma por bot e linha de origem, nunca a do contato. O bot que ajuda não conta como quem atende e não escreve ao contato.
- **Origem guardada:** a sessão grava `rootLine`, a linha onde o trabalho entrou. Repasse do repasse aponta para a primeira. Continua legível depois que ela é apagada.
- **Memória:** é da linha nova. O mandato, as proteções e o que um bot lê da conversa do outro continuam pela linha de origem.
- **Quem lê:** quem lê a linha nova e também a de origem. Operar só o bot que recebeu não basta. Origem apagada: ninguém, na tela.
- **Apagar a origem** apaga também a memória das linhas que só tinham trabalho vindo dela.
- **Sala:** o trabalho continua na linha da sala. Um registro ao lado guarda a linha de origem e o id do trabalho.
- **Outra conversa do mesmo bot:** num item, é sessão da mesma linha. Num contato, continua com a memória que o bot já tem dele e entra no mesmo registro ao lado.

### 9. Demanda do grupo (R5 Q2, Q3)

Entra sem dono. Com líder, ele é despertado numa sessão própria, fora da sala, com o título, o que falta, o tipo, o prazo e os bots aptos, e atribui. Sem líder, o servidor escolhe entre os membros aptos, pela regra do grupo:

- `load` (padrão): quem tem menos demandas abertas;
- `order`: quem espera há mais tempo;
- `type`: os bots indicados para aquele rótulo e, entre eles, a carga.

Apto é o membro sem pausa e com quem pediu alcança. Sem nenhum, a demanda segue sem dono e o servidor tenta de novo quando o grupo muda ou na próxima verificação. Líder que não atribui até a verificação seguinte perde a vez para a regra. Trocar o dono passa a demanda à linha do novo dono; a memória não vai junto, só o que falta e a frase de origem.

**A sessão do líder** (decisão do Chefe de 2026-12-28, por delegação; antes a spec dizia “na linha do grupo”). O que o líder responde na sala, a sala lê, e os membros só podem saber tipo, estado e dono. Por isso:

- ela abre sem as ferramentas do motor (arquivos e terminal, web, subagentes) e sem servidor MCP além do que o DmzBot usa para receber a resposta; onde o motor não sabe tirá-las, ou carrega servidores da própria máquina, o líder recebe só o tipo da demanda; se outro motor assume o turno depois de o texto estar escrito, o turno não começa e vale a regra do grupo (decisão do usuário de 2026-12-28);
- só quem opera o bot líder lê essa sessão, com registro; na sala, o quadro mostra tipo, estado e novo dono;
- ali o líder só lê e atribui: o servidor recusa qualquer outra ferramenta do DmzBot, para o texto não sair por ela;
- se o pedido nasceu na linha de um contato, de um item ou de um grupo de fora, ou se o texto repete algo que não pode sair da conversa de origem, o líder recebe só tipo, prazo e urgência;
- o que a conversa de origem leu de fora vai marcado, ao líder e a quem recebe a demanda;
- o turno não age em nome de quem pediu.

A demanda sem pessoa ganha, com o novo dono, uma linha própria e fechada do mesmo modo.

### 10. Compromisso dito de passagem (R3 Q3)

“Até sexta eu mando a planilha” vira demanda da pessoa. O bot o registra na hora pela ferramenta; o que ele deixar passar, a leitura em lote da memória aponta depois. Nos dois casos, o servidor só aceita se a frase está literalmente na mensagem dela e passa na proteção de hipótese da [78](../../../changes/registro/2026-12-27-78.md). Uma linha na conversa mostra o que foi anotado, com Desfazer. Vale só na conversa privada da pessoa. O que vem de fora nunca vira compromisso (I2).

### 11. Rotinas (R6 Q1)

Cada execução abre uma demanda, e a conversa dela é a sessão de trabalho. O resultado da execução é registrado como hoje. Se ela termina esperando uma resposta, a execução vence no prazo atual e a demanda continua esperando; quando a resposta vem, o bot retoma na mesma sessão. A pessoa que deve é o responsável pela rotina. Execução nova da mesma rotina não fecha a demanda da anterior.

### 12. Quadros (R4 Q4, R5 Q1, Q6, Q7)

Todos são filtros do mesmo registro.

| Quadro | Mostra | Quem vê |
| --- | --- | --- |
| da pessoa | o que ela pediu ou deve, em todos os bots que usa | só ela, na web e pelo bot pessoal dela |
| do bot | as demandas dele | por linha, quem a 82 deixa ler; as demais só com tipo, estado e dono |
| do grupo | sem dono, e as dos bots do grupo | quem é do grupo, com tipo, estado e dono |
| do setor | a soma dos grupos abaixo | quem responde por ele ou tem `org.manage`, com a mesma regra |

Título e conteúdo só para quem tem acesso à chave ou opera o bot. Demanda de bot pessoal só existe para o dono, em qualquer quadro.

**No prompt do bot**, na parte variável, vão as abertas em ordem de urgência e prazo, até 30 linhas e 3.000 bytes: identificador, título, estado e prazo. Sem demanda, zero byte. Na sessão de uma chave isolada entram só as dessa chave. Na frente do operador, as de outras chaves vão sem título, como no quadro da 82; o título vem pela ferramenta, com registro. O líder, na sala do grupo, recebe também as do grupo, só com tipo, estado e dono (seção 9). O bot pessoal, na conversa que só a pessoa lê, recebe também o que é dela com outros bots. A sessão que já aparece por uma demanda não se repete no quadro da 82, e os dois somam 30 linhas.

### 13. Contagens (R4 Q6)

Abertas, fechadas, paradas, duração e custo, por tipo e estado, para quem já vê as contagens da 82. O servidor calcula a partir do histórico e do livro de uso, pelas execuções da demanda. Nenhum título entra.

### 14. Preferências da pessoa (L6, N1 a N4)

Horário de silêncio e canal preferido são da pessoa, valem para todos os bots e não têm tela. Ela os define conversando, na conversa privada com um bot, pela ferramenta de configurações que já existe. Só em turno dela mesma, e nunca em turno que leu conteúdo de fora. O fuso é o da última visita; sem ele, o do servidor.

O canal preferido aceita os destinos cadastrados na 82. Hoje só há a web, e o bot diz isso. A 84 cadastra os outros e a 97 envia. A 97 usa a mesma função de silêncio.

## Interfaces e UX

- **Um caminho para mudar** (R5 Q4): `server/demands/commands.ts`. Tela e bot chamam os mesmos comandos, com a mesma autoridade e o mesmo registro: criar, atualizar, atribuir, pegar, vincular, responder, autorizar, concluir, cancelar, reabrir, desfazer.
- **Rotas:** `GET /api/demands/mine`, `GET /api/bots/:id/demands`, `GET /api/bots/:id/demands/counts`, `GET /api/org/units/:id/demands`, `GET /api/demands/:id`, `POST /api/demands`, `POST /api/demands/:id/actions`. Quem não pode recebe 404. Listas têm página de 50. O quadro ao vivo `{ kind: "demands" }` só diz que mudou.
- **Ferramenta:** uma, `demands`, até 1.500 bytes, carregada sob demanda onde o motor permite. O bot não autoriza a si mesmo: a ação `authorize` não existe nela.
- **Studio:** `state` e `items` da leitura da 85 comportam a contagem de abertas e paradas por bot; a 87 as desenha. O bot de recurso é uma operação do executor da 85, por tela e por bot.
- **Textos** da conversa em todos os idiomas de `src/locales`.

## Segurança e operação

- **Isolamento.** Uma função só decide o que cada leitor recebe de uma demanda: tudo, só tipo e estado, ou nada. A dúvida nega.
- **Autoridade.** Conferida a cada despertar, nunca gravada. Pessoa desativada ou sem acesso ao bot: a demanda para, com o motivo.
- **Conteúdo de fora** chega cercado como dado e não vira título de demanda de outra chave.
- **Dados.** Tabelas novas no `runtime.db` e uma no `identity.db`, só acréscimo. Fechadas somem em 30 dias, como as execuções; abertas nunca são podadas. Apagar a linha ou o bot apaga as demandas dela.
- **Reinício.** O início do despertar está na transação da execução. Um banco ilegível impede o serviço de começar, como hoje, com o motivo.
- **Nada depende de alguém olhando.** Sem resposta, sem líder ou sem bot de recurso, a demanda para e continua visível.

## Verificação e mudança

- **Testes:** unidade por regra com relógio falso; invariantes conferidas depois de cada cenário (toda aberta tem devedor e data; nenhum despertar com execução viva; toda mudança tem histórico); de ponta a ponta com motor falso e dois processos sem relação, um pedido e um lote, com reinício no meio.
- **Documentos na entrega:** charters de Servidor e conversas, Provedores e ferramentas e Identidade e acesso; `docs/runtime-contract.md`; `docs/proactive-routines.md` (horário de silêncio); nota de emenda na ADR 0021.

## Escolhas técnicas

| Escolha | Motivo |
| --- | --- |
| Tabelas novas no `runtime.db`, ligadas às execuções | é o ciclo existente estendido, como apresentado no grilling, e o mesmo banco dá início exato após reinício, o que um arquivo à parte não daria |
| `Assignment` não muda | ele é validado por esquema que descarta campo desconhecido, e o prazo dele é o de uma execução |
| O servidor decide o fim do turno; o bot só declara o que só ele sabe | não depende de o modelo lembrar, e o pedido simples não gasta ferramenta |
| Promessa e compromisso esquecidos saem do estado curto da 82 e da leitura de memória | nenhuma chamada de modelo a mais; a leitura de memória não cobre rotina nem linha isolada, e o estado curto cobre |
| Vencidas da mesma linha, pessoa e origem num turno só | menos turnos e uma mensagem em vez de cinco |
| Três despertares sem mudança param a demanda | limite pelo progresso, não por gasto |
| A autorização guarda só o resumo da ação | mesma regra do mandato; os argumentos já estão na conversa |
| Linha das instruções gerada do campo | R6 Q3b pede os dois, e gerar evita que divirjam |
| Regra de escolha reaproveita `pickBot` dos canais | já existe, é pura e testada |
| Mesma chave de recurso da 82 | uma liberação só, com registro vazio no dia |
| Nome `demands`, e não `board` | `packages/phone-protocol/src/board.ts` é sobra de outro recurso, sem implementação |

## Riscos

- **Fechar cedo demais** o que não estava resolvido. Resposta: as três barreiras da seção 3 e a reabertura com uma palavra. Com a manutenção de memória desligada, resta a instrução; medir no ambiente funcional.
- **Demandas demais.** Mensagens seguidas sobre o mesmo assunto podem abrir várias. Resposta: a que fecha no turno não aparece, e o bot pode juntar; medir quantas ficam abertas por conversa.
- **Refazer o que já foi feito** ao despertar. Resposta: o turno recebe o estado e os últimos passos, e a regra do ciclo atual para ação externa cortada continua.
- **Cobrança incômoda.** Resposta: três no máximo, juntas, fora do silêncio.
- **Vazamento pela demanda filha.** O bot escreve o que falta com as próprias palavras. Resposta: guarda determinística e envio sem texto na dúvida; ela não pega um nome próprio que não seja valor da chave.
- **Custo de prompt** das 30 linhas. Resposta: parte variável, teto em bytes, medida no plano.
- **Dependência da 82 e da 85.** Contratos que mudarem na implementação delas mudam os passos daqui. O plano diz quais.
- **Colisões:** versão do `identity.db`, `server/index.ts`, catálogo e idiomas.
