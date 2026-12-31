# Pessoas como nós, com os canais delas (2026-12-27-90)

Mudança [2026-12-27-90](../../../changes/registro/2026-12-27-90.md), S6 do Studio. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (citado como **S-Q**) e [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (citado como **C-Q**, ou pela letra: I, L, N). Constrói sobre a [leitura e as operações da 85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md), o [núcleo dos canais da 84](../../integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) e as [telas da 87](../../interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md). [Plano](../plans/2026-12-27-pessoas-como-nos-e-seus-canais.md).

**Situação:** aprovada pelo Chefe em 2026-12-28, por [delegação](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). U1, U2 e U3 foram decididas pelo usuário pela recomendação em 2026-12-29 (não, não e sim); antes disso valia o padrão de cada uma.

## Só o usuário decide

| Nº | Pergunta | Recomendação | Até a resposta |
| --- | --- | --- | --- |
| U1 | Ao criar a pessoa, quem administra pode anotar o número de WhatsApp ou o usuário do Telegram dela? A S-Q16 diz que o número fica preso ao usuário. A I3 mudou só como ele se confirma: convite por e-mail, e a pessoa escreve primeiro. | **Não.** Marca só os canais. Quem administra já tem um caminho para prender o número: o vínculo à mão (C-Q31), pela web (N3), depois que a pessoa escreveu ao canal. Anotado antes disso, o número seria dado pessoal sem confirmação e o convite não precisa dele. | Sem o campo. Um “sim” acrescenta o campo e não refaz o resto. |
| U2 | O mapa pode mostrar pedidos e convites ainda sem resposta? Seriam três coisas: **(a)** `sent`, convite de canal em aberto, sem dizer se a pessoa o abriu; **(b)** `planned`, canal pedido na criação que não saiu, com o motivo; **(c)** o setor pretendido de quem ainda não aceitou. (a) e (b) iriam a toda pessoa ativa com `connectors.manage`, só nos nós de pessoa que ela já recebe; (c), a quem tem `people.manage` e já vê as pessoas daquele setor. Hoje nenhuma tela mostra isso: (a) só aparece na auditoria, com `audit.view`; (b) e (c) ainda não existem. É exceção à S-Q15 e à regra de o Studio não mostrar mais que as telas de hoje. | **Não mostrar.** Quem convidou é avisado do que falhou, e convidar de novo continua possível. O custo é quem administra não ver que já há um convite aberto, e um novo anular o anterior; a tela avisa disso ao convidar. | Não mostra. Um “sim” acrescenta estados à leitura e não refaz o resto. |
| U3 | “Um identificador pertence a um usuário só” (S-Q16) deve valer entre canais do mesmo tipo? Hoje vale por espaço. No Telegram o espaço é um só. No WhatsApp por QR Code há um espaço por canal, então a mesma conta pode ser de uma pessoa num canal e de outra em outro. | **Sim, fechar:** a mesma conta não se vincula a duas pessoas em canais do mesmo tipo. Custa uma coluna e um índice no `identity.db` e um passo do plano (T4b). A confirmação continua por canal. Limite: compara o identificador que o WhatsApp dá, e não está documentado que ele seja igual para dois números; se for diferente, a repetição não é percebida. Se dois números dessem o mesmo identificador a pessoas diferentes, a segunda seria recusada até alguém desfazer o primeiro vínculo. | Fica como a 84 entregou, por espaço, e a spec não promete mais que isso. |

A prova com WhatsApp e Telegram reais é feita com o usuário presente. É um passo do plano, não uma pergunta.

## Objetivo e experiência

**Problema.** A pessoa já aparece no mapa, mas só com nome e papel. Quem monta uma equipe precisa ir a Pessoas para convidar, esperar o aceite, voltar aos Grupos para colocá-la, e o convite do mensageiro só existe como rota, sem tela. O mapa também não mostra a quem o bot de recurso recorre.

**Resultado.** Pelo mapa, quem administra cria a pessoa numa etapa: e-mail, perfil, setor e canais. A pessoa aceita o convite, já entra no setor certo e confirma cada mensageiro. Cada um abre o próprio nó, vê o que falta e cuida dos seus canais.

**Três processos diferentes:**

1. **Compras.** Quem administra cria a pessoa que responde pelo setor, com web e WhatsApp. Ela aceita, vira responsável e confirma o número. Um pedido começado no computador continua pelo celular, na mesma linha.
2. **Turno de manutenção.** O setor tem só bots e uma pessoa. O bot de recurso recorre a ela, e o mapa a mostra ligada a ele. Quando ela é desativada, o lugar passa a mostrar quem responde pelo setor.
3. **Escritório jurídico.** Um sócio usa só a web e outro só o Telegram no dia a dia. Os dois têm conta com e-mail verificado. Quem coordena vê os canais que administra, nunca o Telegram pessoal que um deles conectou.

**Critérios de sucesso:**

1. Criar a pessoa com setor e dois canais é um envio só; depois do aceite, nenhum passo de quem administra é necessário para ela entrar no setor e receber os convites dos canais.
2. Nenhum canal é vinculado sem o sim da pessoa na web, salvo o vínculo à mão por quem administra, que já existe (C-Q31).
3. Web, Telegram e WhatsApp da mesma pessoa caem na mesma linha do bot.
4. Para cada perfil, a leitura do mapa não traz nome, estado nem contagem que as telas e rotas de hoje neguem. Sem exceção, salvo se o usuário a aprovar na U2.

## Escopo

**Já está na `main` e não se refaz:** nó de pessoa, papel no setor, bot pessoal sob o dono, convite por e-mail, vínculo por código, por convite e à mão, identificador de uma pessoa só **por espaço** (U3), e a linha única por pessoa e bot. Esta mudança usa e prova isso de ponta a ponta.

**Entra:** humano de recurso no mapa; canais como itens da pessoa; pessoas convidadas e fora dos setores visíveis; criação com setor e canais; aplicação na chegada; nó da pessoa aberto, no computador e no celular; desfazer vínculo por quem administra o canal; aviso ao vivo.

| Fica fora | Onde |
| --- | --- |
| nó de canal, conexão, contatos, `LinkMine` e as linhas do bot de recurso no setor | [87](../../../changes/registro/2026-12-27-87.md), T15, T19 e T20 |
| histórico e desfazer das mudanças de estrutura | [88](../../../changes/registro/2026-12-27-88.md) |
| canal preferido e silêncio | pela conversa com o bot pessoal (N1, N2), [97](../../../changes/registro/2026-12-27-97.md) |
| desativar, trocar perfil, redefinir senha | tela Pessoas, com atalho no nó |
| conectar um mensageiro próprio | canal do bot pessoal, 87 |

## Design

### 1. Onde a pessoa aparece (S-Q15)

| Lugar | Papel | Quem recebe |
| --- | --- | --- |
| sob o setor | `responsible` ou `member` | como hoje: quem gerencia o setor ou está nele |
| sob o bot de recurso | `resource` | quem recebe `work` do setor e vê o bot |
| dona do bot pessoal | o bot fica sob ela | como hoje |
| sob **Outras pessoas** | nenhum | só quem tem `people.manage` |

- **Humano de recurso** é um lugar a mais, não uma linha: no mapa, linha é permissão (S-Q8), e recorrer a alguém não dá permissão nenhuma. O nó vem do setor onde o bot de recurso foi escolhido. Com `person: null`, é quem `answersFor` devolve. Se essa resposta vem de um setor acima que o leitor não gerencia, o lugar não é criado. Com `features.singleLine` desligada não há `work`, e nada aparece.
- Esse lugar é folha: a tela não repete sob ele o bot pessoal da pessoa, senão a contagem do setor incluiria um bot que não é dele.
- **Outras pessoas** é um nó de tipo `people`, sob a empresa, fechado de início. Traz quem a tela Pessoas lista e nenhum lugar visível mostra: sem setor, em setor que o leitor não vê por dentro, desativada ou convidada. O nome não diz “sem setor”, porque isso poderia ser falso. Não existe quando vazio.
- Quem foi **convidado** aparece com o e-mail no lugar do nome e estado `invited`, só para `people.manage` e sempre em Outras pessoas. O setor pretendido não é mostrado (U2).

### 2. Canais como itens (S-Q16)

A leitura ganha a família `person-channel`, com itens cujo dono é a pessoa. Um item para a web e um por canal de mensageiro, com o nome do canal.

| Estado | Significado |
| --- | --- |
| `active`, `invited`, `inactive` | só na web: a conta |
| `asked` | pedido para ela na criação, disponível e não vinculado |
| `waiting` | alguém abriu o convite ou mandou o código, e falta o sim |
| `linked` | vinculado |
| `again` | a conta do canal mudou; a pessoa confirma de novo |
| `open` | disponível e não vinculado |

**A web é estado, não chave.** Todo usuário tem e-mail verificado (C-Q9), e o sim de cada mensageiro é dado na web. Não se cria usuário sem web.

**Quem vê o quê:**

| Leitor | Recebe |
| --- | --- |
| a própria pessoa | web e os canais que `GET /api/me/messengers` lhe dá, com `asked`, `open`, `waiting`, `again` e `linked`. `asked` só em canal que essa rota já lhe mostra: um que não a atende não aparece |
| quem administra o canal (`mayManage`, canal da organização) | só `linked`, e só quando a pessoa já é contato daquele canal, como em `…/contacts` hoje. Conta a reconfirmar continua `linked` para esse leitor, porque a rota não os distingue |
| `people.manage` | o estado da web |
| os demais | nenhum item, nem a família |

**Por ramo, como os bots (emenda de 2026-12-29, revista no mesmo dia).** A leitura traz os itens inteiros só da pessoa aberta e do nó da própria pessoa. Das outras, o nó leva só quantos itens há, em `counts`, e nada quando não há nenhum. Com os nomes, a leitura cresceria com as pessoas vezes os canais. O número conta os itens que aquele leitor receberia com a pessoa aberta. Por isso a busca do mapa não acha um canal sob uma pessoa fechada, só o nó do próprio canal. A conta convidada ou desativada continua no estado do nó. Pedir os itens de uma pessoa que não se vê responde como se ela não existisse. Convidar para um canal (`invite_to_channel`) é dito uma vez, no nó da empresa.

Medido em 2026-12-29 num servidor real, com 302 bots (de 11 a 18 itens cada), 2.000 pessoas com três canais vinculados cada e a ordem de cada lugar: 735.942 bytes, dentro de 1 MB. A mediana de nove leituras foi de 1,34 s, e de 1,21 s no mesmo servidor sem as pessoas, com a VM em uso por outras sessões. As pessoas somam cerca de 130 ms, já com a correção da 2026-12-29-06. O que passa dos 300 ms sem elas é da medição da 2026-12-27-85.

Canal pessoal de outra pessoa nunca sai, nem para quem administra. Convite em aberto, vencido ou recusado não muda nada para quem administra: sem vínculo, não há item. A leitura não leva telefone, final de telefone, nome no mensageiro nem identificador (85). Se o banco dos canais não abre, a família vai em `unavailable`.

### 3. Criar a pessoa

Botão **Nova pessoa** no menu da empresa, do setor e de Outras pessoas, para quem tem `people.manage`. O modal tem quatro campos:

1. **E-mail.**
2. **Perfil**, só os que quem convida pode dar.
3. **Setor e papel**, opcional. Lista os setores que quem convida gerencia; “responsável” só com `org.manage`. Vem preenchido quando aberto pelo setor. Escolhido um setor, o modal diz que a pessoa passa a usar os bots dele e a ler as conversas de evento, como prevê a [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md).
4. **Canais**, opcional. A web vem marcada e fixa, com a explicação. Os outros são os canais ligados que quem convida administra.

`POST /api/identity/invites` ganha o campo opcional `arrival: { unit?, role?, channels? } | null`. A resposta e a reautenticação `person.invite` não mudam. Campo ausente mantém o pedido anterior de um convite renovado; `null` o apaga. Setor, papel ou canal que quem convida não pode dar recusa o envio inteiro, antes do e-mail.

**Na lista (emenda de 2026-12-31).** A lista do Studio, que é como ele abre no celular e não tem menu de nó, leva **Nova pessoa** no topo para quem pode convidar, com o mesmo convite do mapa: grupo e canais (decisão 17 do Chefe, por delegação do usuário).

**Só pela tela.** A S-Q10 diz que toda ação do Studio serve também ao bot. Aqui prevalece a N3, posterior: toda concessão de permissão e o vínculo de número são feitos só pela web, por quem tem permissão, e criar a pessoa dá um perfil e escolhe canais. Convidar também já exige senha de novo, que nenhum turno pode dar. Incluir num setor quem já é usuário continua disponível ao bot por `add_person`. Isto não muda ADR: nenhum convite passa por bot hoje.

**O envio é o sim.** `add_person` marca a entrada no setor como mudança que pede confirmação. O modal diz a pessoa, o setor, o papel e o que ela passa a alcançar, e o envio, com senha de novo, é esse sim. Ele vale só para o setor e o papel mostrados; na chegada nada mais é perguntado. Se o setor mudou de nome ou de lugar até lá, vale o mesmo setor, pelo id; se foi arquivado, a parte é recusada.

### 4. A chegada

Tabela nova no `identity.db`, só acréscimo, na versão **16**, dada pelo Chefe (a 14 está na `main` e a 15 é da T1 da 88):

```
person_arrivals(person_id PK → people, unit_id, role, unit_state, by, created_at)
person_arrival_channels(person_id → person_arrivals, channel → messenger_channels ON DELETE CASCADE, state, PK(person_id, channel))
```

`state` é `waits`, `done` ou o motivo da recusa. Apagar o convite apaga as linhas na mesma transação.

Quando a pessoa aceita o convite, e só depois de a conta estar gravada:

1. **Setor.** O servidor executa `add_person` pelo executor de estrutura, em nome de quem convidou, com a autoridade de **agora**. Assim a mudança entra no histórico como as outras.
2. **DmzBot da pessoa.** É criado por `ensureForKey`, porque sem ele um canal ligado “ao bot de quem escreve” ainda não a atende.
3. **Canais.** Para cada um, `messengerPeople.invite`, também em nome de quem convidou. O e-mail leva o link que abre a conversa, e quem escreve primeiro é a pessoa (I3).

Cada parte é independente e gravada ao terminar. Se o servidor para no meio, a partida seguinte retoma o que está em `waits`. Repetir não duplica: quem já está no setor fica como está, e canal já vinculado conta como feito. Falha nunca impede o aceite nem a entrada.

**Quando não dá:** quem convidou perdeu a permissão ou foi desativado depois do aceite, o setor foi arquivado, o canal está desligado, nenhum bot dali atende a pessoa, ou o e-mail falhou. O motivo fica gravado, e sai um aviso só por chegada, na caixa de entrada:

| Quem recebe | Conteúdo |
| --- | --- |
| quem convidou, se ainda está ativo e, **agora**, gerencia o setor e vê os canais que falharam | setor, canais e motivos |
| quem convidou, ativo, sem uma dessas condições | que parte do pedido para aquela pessoa não foi feita, sem setor, canal nem motivo |
| se quem convidou não está ativo: quem gerencia o setor **e** vê os canais que falharam | setor, canais e motivos |
| se quem convidou não está ativo: os demais com `people.manage` | que parte do pedido não foi feita, sem setor, canal nem motivo |

O mapa não mostra a falha (U2). Quem administra o canal pode **Convidar** pelo nó, em nome próprio.

Na primeira abertura da web, a pessoa vê em **Meus canais** os que foram pedidos e pode vincular ali mesmo por código, sem esperar o e-mail.

**Erro inesperado (emenda de 2026-12-31).** Um erro que não é um dos motivos acima deixa a parte em `waits`. Quem convidou é avisado na hora, com o texto que não nomeia setor, canal nem motivo (se não está ativo, o aviso vai a quem tem `people.manage`), e o servidor tenta de novo em 1 minuto, 10 minutos e depois de hora em hora. Se terminar em recusa, sai também o aviso do que não foi feito, além do primeiro. Tentativas e “já avisado” ficam na memória: depois de um reinício, um erro que continua avisa de novo (decisão 9 do Chefe, por delegação do usuário).

### 5. O nó aberto

Abre no lugar, na moldura da 87, um por vez. No celular é uma página, a partir da linha da pessoa na lista.

| Leitor | Mostra |
| --- | --- |
| a própria pessoa | nome, papéis e **Meus canais**: o `LinkMine` da 87, com pendências no topo, vincular, desfazer, e “voltar a receber” onde pediu para parar |
| administra o canal | canais em que ela está vinculada e que o leitor administra, com **Desfazer vínculo**; e **Convidar para um canal**, com a lista de canais que ele administra. A tela diz que um convite novo anula o anterior, sem dizer se há um |
| `people.manage` | e-mail, estado do convite, **Reenviar**, **Cancelar convite**, e atalho para a pessoa na tela Pessoas |
| os demais | nome e papéis |

O modo simples mostra os mesmos papéis e, à própria pessoa, o que falta; os itens ficam no modo avançado, como toda família (D2). O estado aparece com palavra, não só com cor. Tirar a pessoa de um setor e trocar o papel continuam nas operações da 85.

### 6. Desfazer por quem administra

A [84](../../integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) já diz que a pessoa e o administrador desfazem o vínculo, e `unbind` já aceita os dois; falta a rota. `DELETE /api/messengers/:id/people/:person` exige `mayManage` num canal da organização e que a pessoa seja contato vinculado ali; do contrário responde “não encontrado”. Desfaz o vínculo do espaço daquele canal, encerra os convites e códigos abertos daquela conta e avisa a pessoa na caixa de entrada.

**Efeito que atravessa canais.** No Telegram o espaço é um só. Desfazer num canal da organização tira o vínculo de todos os canais de Telegram da instalação, inclusive de um que a própria pessoa tenha conectado para o bot dela: ali ela passa a ser desconhecida até se vincular de novo. A confirmação diz isso antes: “Vale para todos os canais do Telegram desta instalação, também os que a pessoa tiver conectado.” O texto é o mesmo tendo ela um canal próprio ou não, para não revelar que existe. No WhatsApp por QR Code o efeito é só naquele canal.

### 7. Ao vivo

Vincular, desfazer, convidar, abrir convite, recusar e aplicar a chegada chamam `studioChanged()` na escrita. O quadro continua sem conteúdo: cada navegador relê o que pode ver. Convite e código que vencem mudam de estado na leitura seguinte.

## Segurança e operação

- Nome, estado e contagem de quem não se pode ver não saem do servidor. A prova é uma matriz por perfil contra as rotas de hoje.
- Autoridade de quem convidou é conferida ao criar e de novo ao aplicar. Nada é aplicado em nome de quem não pode mais.
- Vínculo por código ou convite continua dependendo do sim da pessoa, com senha de novo. O vínculo à mão por quem administra dispensa esse sim, como a C-Q31 decidiu; a 90 não o muda nem o usa. A chegada só envia convites.
- Auditoria na mesma transação: pedido da chegada (setor, papel e canais, por id), partes aplicadas ou recusadas e desfazer pela administração. O e-mail não entra em log.
- Configuração de canal continua só na web (N3): nenhuma operação nova é oferecida a bot.
- Pessoa desativada perde a voz nos mensageiros na mensagem seguinte, como hoje; o vínculo fica guardado e o item diz `inactive`.

## Verificação e mudança

- Unidade e rota em cada passo, com teste vermelho antes. Ponta a ponta com o canal simulado: criar, aceitar, entrar no setor, receber dois convites, confirmar, e uma conversa pela web e pelos dois canais na mesma linha.
- Navegador: criação, nó aberto, celular, teclado, direita para a esquerda e modo escuro.
- Escala: o alvo da 85 (300 ms e 1 MB, com 300 bots e 20 itens cada), medido também com 2.000 pessoas em Outras pessoas.
- **Com o usuário presente:** Telegram e WhatsApp reais.
- Sem conversão de dados. O charter de Identidade e acesso ganha a chegada e o desfazer; o de Interface, o nó da pessoa; `DESIGN.md`, a pessoa no mapa.
- **ADR:** nenhuma nova. Nada aqui contraria a 0014, a 0034 ou a [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md).

## Escolhas técnicas

| Nº | Escolha | Motivo |
| --- | --- | --- |
| E1 | Humano de recurso como lugar | a árvore já aceita vários lugares; linha significaria permissão (S-Q8) |
| E2 | Chegada em tabela própria, e não a pessoa convidada em `org_unit_people` | todo consumidor de setor passaria a tratar gente que ainda não entrou, e membros veriam o convite |
| E3 | Aplicar depois do aceite, retomável | o e-mail e a criação do bot não cabem na transação; falha neles não pode barrar a entrada |
| E4 | Autoridade conferida duas vezes | é o que os dois convites já fazem: o da conta reconfere quem convidou no aceite (`invited`, em `onboarding.ts`: ativo, `people.manage` e perfil que ainda pode dar), e o de mensageiro, ao ser aberto e no sim. A 90 acrescenta a conferência do setor e dos canais, que nenhum dos dois faz |
| E5 | `add_person` pelo executor | mantém uma escrita só da estrutura, que a 88 (T4) exige |
| E6 | Itens na leitura, sem rota nova de detalhe | o detalhe já existe em `/api/me/messengers`, `/api/messengers/:id/contacts` e `/api/identity/people` |
| E7 | Pedidos e convites sem resposta fora da leitura | mostrar seria exceção a decisão do usuário; está na U2, e o T7 prova que não saem |
| E8 | Outras pessoas fechado e num nó só | milhares de pessoas sob a empresa cobririam o mapa |
| E9 | Convite por e-mail e código na web, os dois | a I3 pede o e-mail; quem já está na web não precisa esperá-lo |

## Riscos

| Risco | Resposta |
| --- | --- |
| Um estado de canal revela mais que a tela de hoje | matriz por perfil no servidor, com canal pessoal, canal alheio e responsável de setor |
| Convite do canal sai antes de haver bot que atenda | o DmzBot nasce antes; sem bot, a parte é recusada e avisada |
| Quem convidou perde a gestão do setor ou do canal antes do aceite | recusa daquela parte e aviso; a conta entra sem ela. Se perdeu `people.manage`, o próprio convite deixa de valer, como hoje |
| Desfazer no Telegram tira o canal próprio da pessoa | efeito dito na confirmação e no aviso a ela |
| A mesma conta de WhatsApp em duas pessoas | possível entre canais até a U3; o T7 registra o comportamento |
| Dois administradores mudam o mesmo convite | vale o último pedido, inteiro, com o autor dele |
| `LinkMine` atrasa na 87 | o servidor e a criação entram antes; o nó aberto espera |
| Contagem de bots do setor muda com o humano de recurso | lugar é folha, com teste |
