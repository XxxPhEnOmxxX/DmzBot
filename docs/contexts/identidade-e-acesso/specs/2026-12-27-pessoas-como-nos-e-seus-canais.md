# Pessoas como nós, com os canais delas (2026-12-27-90)

Mudança [2026-12-27-90](../../../changes/registro/2026-12-27-90.md), S6 do Studio. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (citado como **S-Q**) e [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (citado como **C-Q**, ou pela letra: I, L, N). Constrói sobre a [leitura e as operações da 85](../../servidor-e-conversas/specs/2026-12-27-estrutura-e-operacoes-do-studio.md), o [núcleo dos canais da 84](../../integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) e as [telas da 87](../../interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md). [Plano](../plans/2026-12-27-pessoas-como-nos-e-seus-canais.md).

**Situação:** proposta; aguarda a aprovação do Chefe, por [delegação](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). Sem código até lá.

## Só o usuário decide

| Nº | Pergunta | Recomendação | Até a resposta |
| --- | --- | --- | --- |
| U1 | Ao criar a pessoa, quem administra pode anotar o número de WhatsApp ou o usuário do Telegram dela? A S-Q16 fala do número como atributo; a I3, posterior, diz que a pessoa recebe um convite e escreve primeiro. | **Não.** Quem administra marca só por quais canais a pessoa vai falar. O número aparece quando ela confirma. Anotado antes, seria dado pessoal sem confirmação, poderia estar errado e não aceleraria nada: o convite não precisa dele. | Vale a recomendação. Um “sim” acrescenta um campo e não refaz o resto. |

A prova com WhatsApp e Telegram reais é feita com o usuário presente. É um passo do plano, não uma pergunta.

## Objetivo e experiência

**Problema.** A pessoa já aparece no mapa, mas só com nome e papel. Quem monta uma equipe precisa ir a Pessoas para convidar, esperar o aceite, voltar aos Grupos para colocá-la, e o convite do mensageiro só existe como rota, sem tela. O mapa também não mostra a quem o bot de recurso recorre.

**Resultado.** Pelo mapa, quem administra cria a pessoa numa etapa: e-mail, perfil, setor e canais. A pessoa aceita o convite, já entra no setor certo e confirma cada mensageiro. Cada nó de pessoa mostra o que falta. Cada um abre o próprio nó e cuida dos seus canais.

**Três processos diferentes:**

1. **Compras.** Quem administra cria a pessoa que responde pelo setor, com web e WhatsApp. Ela aceita, vira responsável e confirma o número. Um pedido começado no computador continua pelo celular, na mesma linha.
2. **Turno de manutenção.** O setor tem só bots e uma pessoa. O bot de recurso recorre a ela, e o mapa a mostra ligada a ele. Quando ela é desativada, o lugar passa a mostrar quem responde pelo setor.
3. **Escritório jurídico.** Um sócio usa só a web e outro só o Telegram no dia a dia. Os dois têm conta com e-mail verificado. Quem coordena vê os canais que administra, nunca o Telegram pessoal que um deles conectou.

**Critérios de sucesso:**

1. Criar a pessoa com setor e dois canais é um envio só; depois do aceite, nenhum passo de quem administra é necessário para ela entrar no setor e receber os convites dos canais.
2. Nenhum canal é vinculado sem o sim da pessoa na web, salvo o vínculo à mão que já existe (C-Q31).
3. Web, Telegram e WhatsApp da mesma pessoa caem na mesma linha do bot.
4. Para cada perfil, a leitura do mapa não traz nome, estado nem contagem que as telas e rotas de hoje neguem.

## Escopo

**Já está na `main` e não se refaz:** nó de pessoa, papel no setor, bot pessoal sob o dono, convite por e-mail, vínculo por código, por convite e à mão, identificador de uma pessoa só, e a linha única por pessoa e bot. Esta mudança usa e prova isso de ponta a ponta.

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
- Quem foi **convidado** aparece com o e-mail no lugar do nome e estado `invited`, só para `people.manage`. Fica sob o setor pretendido se o leitor já recebe as pessoas desse setor; senão, em Outras pessoas.

### 2. Canais como itens (S-Q16)

A leitura ganha a família `person-channel`, com itens cujo dono é a pessoa. Um item para a web e um por canal de mensageiro, com o nome do canal.

| Estado | Significado |
| --- | --- |
| `active`, `invited`, `inactive` | só na web: a conta |
| `planned` | pedido na criação; o convite ainda não saiu |
| `sent` | convite do canal em aberto |
| `waiting` | alguém abriu o convite ou mandou o código, e falta o sim |
| `linked` | vinculado |
| `again` | a conta do canal mudou; a pessoa confirma de novo |
| `open` | disponível e não vinculado |

**A web é estado, não chave.** Todo usuário tem e-mail verificado (C-Q9), e o sim de cada mensageiro é dado na web. Não se cria usuário sem web.

**Quem vê o quê:**

| Leitor | Recebe |
| --- | --- |
| a própria pessoa | web e todos os canais que `GET /api/me/messengers` lhe dá, com `open`, `waiting`, `again` e `linked` |
| quem administra o canal (`mayManage`, canal da organização) | `linked` e `again` só quando a pessoa já é contato daquele canal, como em `…/contacts` hoje; `sent` e `planned` daquele canal |
| `people.manage` | o estado da web |
| os demais | nenhum item, nem a família |

Canal pessoal de outra pessoa nunca sai, nem para quem administra. `waiting` é só da própria pessoa. A leitura não leva telefone, final de telefone, nome no mensageiro nem identificador (85). Se o banco dos canais não abre, a família vai em `unavailable`.

### 3. Criar a pessoa

Botão **Nova pessoa** no menu da empresa, do setor e de Outras pessoas, para quem tem `people.manage`. O modal tem quatro campos:

1. **E-mail.**
2. **Perfil**, só os que quem convida pode dar.
3. **Setor e papel**, opcional. Lista os setores que quem convida gerencia; “responsável” só com `org.manage`. Vem preenchido quando aberto pelo setor. Escolhido um setor, o modal diz que a pessoa passa a usar os bots dele e a ler as conversas de evento, como prevê a [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md).
4. **Canais**, opcional. A web vem marcada e fixa, com a explicação. Os outros são os canais ligados que quem convida administra.

`POST /api/identity/invites` ganha o campo opcional `arrival: { unit?, role?, channels? } | null`. A resposta e a reautenticação `person.invite` não mudam. Campo ausente mantém o pedido anterior de um convite renovado; `null` o apaga. Setor, papel ou canal que quem convida não pode dar recusa o envio inteiro, antes do e-mail.

**Só pela tela.** Convidar já exige senha de novo, e nenhum turno tem sessão para isso. A S-Q10 vale para operações de estrutura; incluir a pessoa num setor continua disponível ao bot por `add_person`. Isto não muda ADR: nenhum convite passa por bot hoje.

### 4. A chegada

Tabela nova no `identity.db`, só acréscimo, na próxima versão livre (14 em 2026-12-28):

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

**Quando não dá:** quem convidou foi desativado ou perdeu a permissão, o setor foi arquivado, o canal está desligado, nenhum bot dali atende a pessoa, ou o e-mail falhou. O item fica `planned` com o motivo, e quem convidou recebe um aviso só, com tudo o que ficou pendente. Se essa pessoa não está mais ativa, o aviso vai a quem tem `people.manage`. Qualquer pessoa com a permissão do canal pode **Convidar** pelo nó, em nome próprio.

Na primeira abertura da web, a pessoa vê em **Meus canais** os que foram pedidos e pode vincular ali mesmo por código, sem esperar o e-mail.

### 5. O nó aberto

Abre no lugar, na moldura da 87, um por vez. No celular é uma página, a partir da linha da pessoa na lista.

| Leitor | Mostra |
| --- | --- |
| a própria pessoa | nome, papéis e **Meus canais**: o `LinkMine` da 87, com pendências no topo, vincular, desfazer, e “voltar a receber” onde pediu para parar |
| administra o canal | canais que administra, com **Convidar** e **Desfazer vínculo** |
| `people.manage` | e-mail, estado do convite, **Reenviar**, **Cancelar convite**, e atalho para a pessoa na tela Pessoas |
| os demais | nome e papéis |

O modo simples mostra os mesmos papéis e o que falta; os itens ficam no modo avançado, como toda família (D2). O estado aparece com palavra, não só com cor. Tirar a pessoa de um setor e trocar o papel continuam nas operações da 85.

### 6. Desfazer por quem administra

A [84](../../integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) já diz que a pessoa e o administrador desfazem o vínculo, e `unbind` já aceita os dois; falta a rota. `DELETE /api/messengers/:id/people/:person` exige `mayManage` num canal da organização e que a pessoa seja contato vinculado ali; do contrário responde “não encontrado”. Desfaz o vínculo do espaço daquele canal, encerra os convites e códigos abertos daquela conta e avisa a pessoa na caixa de entrada. No Telegram o vínculo vale para todos os canais do serviço, e a confirmação diz isso sem citar canal pessoal.

### 7. Ao vivo

Vincular, desfazer, convidar, abrir convite, recusar e aplicar a chegada chamam `studioChanged()` na escrita. O quadro continua sem conteúdo: cada navegador relê o que pode ver. Convite e código que vencem mudam de estado na leitura seguinte.

## Segurança e operação

- Nome, estado e contagem de quem não se pode ver não saem do servidor. A prova é uma matriz por perfil contra as rotas de hoje.
- Autoridade de quem convidou é conferida ao criar e de novo ao aplicar. Nada é aplicado em nome de quem não pode mais.
- Um vínculo continua dependendo do sim da pessoa, com senha de novo. A chegada só envia convites.
- Auditoria na mesma transação: pedido da chegada (setor, papel e canais, por id), partes aplicadas ou recusadas e desfazer pela administração. O e-mail não entra em log.
- Configuração de canal continua só na web (N3): nenhuma operação nova é oferecida a bot.
- Pessoa desativada perde a voz nos mensageiros na mensagem seguinte, como hoje; o vínculo fica guardado e o item diz `inactive`.

## Verificação e mudança

- Unidade e rota em cada passo, com teste vermelho antes. Ponta a ponta com o canal simulado: criar, aceitar, entrar no setor, receber dois convites, confirmar, e uma conversa pela web e pelos dois canais na mesma linha.
- Navegador: criação, nó aberto, celular, teclado, direita para a esquerda e modo escuro.
- Escala: o orçamento da leitura da 85 (300 ms e 1 MB com 1.200 nós) com 2.000 pessoas em Outras pessoas.
- **Com o usuário presente:** Telegram e WhatsApp reais.
- Sem conversão de dados. O charter de Identidade e acesso ganha a chegada e o desfazer; o de Interface, o nó da pessoa; `DESIGN.md`, a pessoa no mapa.
- **ADR:** nenhuma nova. Nada aqui contraria a 0014, a 0034 ou a [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md).

## Escolhas técnicas

| Nº | Escolha | Motivo |
| --- | --- | --- |
| E1 | Humano de recurso como lugar | a árvore já aceita vários lugares; linha significaria permissão (S-Q8) |
| E2 | Chegada em tabela própria, e não a pessoa convidada em `org_unit_people` | todo consumidor de setor passaria a tratar gente que ainda não entrou, e membros veriam o convite |
| E3 | Aplicar depois do aceite, retomável | o e-mail e a criação do bot não cabem na transação; falha neles não pode barrar a entrada |
| E4 | Autoridade conferida duas vezes | é a regra que o próprio convite já segue |
| E5 | `add_person` pelo executor | mantém uma escrita só da estrutura, que a 88 (T4) exige |
| E6 | Itens na leitura, sem rota nova de detalhe | o detalhe já existe em `/api/me/messengers`, `/api/messengers/:id/contacts` e `/api/identity/people` |
| E7 | `sent` visível a quem administra o canal | convidar é ato dessa administração e já fica na auditoria; sem isso, um segundo convite anularia o primeiro sem ninguém notar |
| E8 | Outras pessoas fechado e num nó só | milhares de pessoas sob a empresa cobririam o mapa |
| E9 | Convite por e-mail e código na web, os dois | a I3 pede o e-mail; quem já está na web não precisa esperá-lo |

## Riscos

| Risco | Resposta |
| --- | --- |
| Um estado de canal revela mais que a tela de hoje | matriz por perfil no servidor, com canal pessoal, canal alheio e responsável de setor |
| Convite do canal sai antes de haver bot que atenda | o DmzBot nasce antes; sem bot, `planned` com motivo |
| Quem convidou perde a permissão entre o convite e o aceite | recusa daquela parte e aviso; a conta entra sem setor |
| Dois administradores mudam o mesmo convite | vale o último pedido, inteiro, com o autor dele |
| `LinkMine` atrasa na 87 | o servidor e a criação entram antes; o nó aberto espera |
| Contagem de bots do setor muda com o humano de recurso | lugar é folha, com teste |
