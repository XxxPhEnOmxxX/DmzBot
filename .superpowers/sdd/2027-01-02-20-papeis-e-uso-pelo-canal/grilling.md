# Grilling — o que é da empresa, do responsável e do membro, e o uso só pelo canal (2027-01-02-20)

**Situação:** fechado em 2027-01-02. Especificações e planos da 20 e da 21 aprovados pelo usuário no mesmo dia: “Aprovo”.

## Pedido

“Como somos uma aplicação que vamos plugar equipe de agentes de IA em uma emrpesa tem muitas funcionalidades que não são de competência de membros da empresa estarem alterando e motor de IA é um deles” (2027-01-02).

## O que se leu no código

- O perfil Membro nasce com `bots.create`, `connections.own`, `mandate.own`, `rooms.create`, `routines.create` e `tokens.create`.
- No próprio bot, o membro muda instruções, modelo e reserva, skills, navegador, memória e aparência (`OWNER_BOT_PATCH_FIELDS`, `server/request-auth.ts`). Ligar ou ampliar ferramenta já pede `connectors.manage`.
- Vínculo de canal: com o sim da pessoa na web, ou pela mão de quem administra o canal; sempre com e-mail comprovado. A conta exige e-mail único. O bot pessoal nasce na primeira requisição autenticada.
- Link de uso único já existe para convite e redefinição, com o token no fragmento da URL (`server/identity/links.ts`).

## Decisões

| Pergunta | Decisão |
| --- | --- |
| Q107 | A IA de cada bot é escolha da administração. O responsável escolhe, para os bots do setor, entre as liberadas a ele. O membro não vê o seletor, nem no bot pessoal nem na conversa. |
| Q109 | Três papéis: a administração decide o que existe; o responsável monta o setor com o que foi liberado; o membro usa, pela web ou pelos canais. |
| Q110 | Membro não cria bots, e o bot pessoal também não. Ele pode usar subagentes, se a conexão estiver ligada no Studio. |
| Q111 | No bot pessoal, a pessoa muda nome, aparência, jeito de responder, o que ele sabe sobre ela e avisos. |
| Q112 | Apps próprios (e-mail, agenda), só os que a administração liberar. |
| Q113 | Automações pessoais e salas, sim. Agir sozinho, só com liberação. Tokens, não. |
| Q114, Q124 | O responsável cuida do setor, também pelo bot pessoal. A administração dá um nível por tipo de ação: não pode, pede confirmação (padrão) ou faz direto. Só no setor dele e a pedido dele. Dar acesso, remover alguém e arquivar sempre pedem confirmação. |
| Q115 | O que o membro não pode, ele pede ao bot pessoal, que leva o pedido a quem pode. |
| Q116 | Padrão de fábrica ajustável por perfil; contas de IA, chaves e segurança nunca vão ao perfil Membro. |
| Q117 | Web e canal fazem as mesmas coisas: mesmo bot, memória, conversa e permissões. |
| Q118 | Na web, o membro vê Conversas, Caixa de entrada e a conta; o mapa fica a um clique, só para consulta. |
| Q119 | A administração diz quais canais existem e quem os usa; a pessoa vincula a conta e escolhe onde é avisada. |
| Q121 | Ao nó Humano se ligam subagentes, ferramentas e skills liberadas, recursos do setor, bots e setores, automações e canais. O administrador vê o que a empresa deu, nunca o uso. Computador remoto, não. |
| Q122 | Subagentes são temporários, com no máximo os acessos do bot; o nó mostra quantos trabalham. Com Codex não se desligam, e o nó avisa. |
| Q123 | Empresa e setor têm um padrão para pessoas, herdado; no nó ficam as exceções. |
| Q125 | Exceção à Q110: o responsável pede ao bot pessoal um bot novo para o próprio setor, que nasce incompleto e passa pelo teste. |
| Q126 | Cada pessoa usa web e canal, só web ou só canal. O padrão vem do perfil. No só canal, o bot pessoal nasce no cadastro. |
| Q127 | Sem web, a identidade se prova por convite de uso único, de 24 horas, enviado pelo canal. Número igual ao cadastrado vincula; outro ou ausente pede o sim do administrador. A administração pode exigir também validação por e-mail. |
| Q128 | No modo só canal, o e-mail é opcional; identificam nome e matrícula. |
| Q129 | O que é sensível pelo canal é configurável, com links seguros e efêmeros. |
| Q130 | O link abre uma ação só: guardar senha ou chave no cofre pessoal, ou conectar uma conta própria. Nunca mostra o que está guardado, e o bot só recebe “feito”. **Aprovar ou recusar por link, ainda não:** fica no canal. |
| Q131 | PIN pessoal, trocável por código por e-mail ou somado a ele, a critério da administração. Cinco erros cancelam o link e ficam só na Auditoria, sem aviso a ninguém. Não pode atrapalhar o uso prático (Q135). |
| Q132 | 10 minutos, ajustável de 5 a 60; um uso; só em conversa direta; abrir a página não conclui nada. |
| Q133 | Aprovação pelo canal é em linguagem natural, conversando com o bot. Substitui o código curto da 2027-01-02-14. Por tipo de ação, a administração escolhe web ou conversa; de fábrica, web. |
| Q134 | Papéis na fase 3, antes da 02. Nó Humano configurável, autonomia do responsável, modo só canal e links na fase 5, com a 14. |
| Q135 | O aparelho é lembrado por 30 dias, ajustável. |
| Q136 | Aprovação só pela web ou pelo canal, as duas em linguagem natural, nunca por link. Só vale a resposta da própria pessoa àquele pedido; na dúvida, o bot pergunta; tudo na Auditoria. Quem só usa o canal nasce aprovando por ele, menos pagamento, exclusão e acesso. |

**Citações** (2027-01-02): “Q109 sim e sobre o membro vão ter 2 opções dele realizar esse uso que será via web ou via os canais de interação”; “q110 O bot pessoal não pode criar bots más devemos dar o poder dele criar sub agentes nas tarefas inclusive esse tipo de permissão seria concedida por meio de conexão no studio”; “Q114 inclusive um resposável pelo setor devemos também ter a possibilidade de configurar a autonomia”; “Q120 deve dar sim isso é definido pelo administrador”; “restante todas recomendações”; “Q127 sim e podemos utilizar email também como validação opcional pela administração”; “Q129 […] eu quero que isso seja configurável inclusive por exemplo para o vault pessoal da pessoa poderiamos criar links seguros efêmeros”; “Restante todas recomendações”; “Q130 aprovação e recusa de decisão ainda não isso podemos deixar no canal”; “Q131 não precisa avisar a administração isso pode ficar na auditoria registrado somente, vamos ver uma forma de não prejudicarmos a experiência de uso pratico”; “Q133 quando não for escolhido o link seguro, deve disponibilizar a possibilidade de aprovação pratica com liguagem natural interagindo com o bot”; “Restante as recomendações”.


**Citação** (2027-01-02): “Q136 aliás eu vou querer que aprovação tenha somente 2 formas sem possibilidade de link. Via web ou via canal de interação as 2 com a experiência de aprovação de linguagem natural conforme oque ficou recomendado”; “restante todas recomendações”.

## Muda regra vigente

ADR 0035, itens 4 e 8 (vínculo sem a web, e-mail provado), a exigência de e-mail na conta e os poderes de fábrica do perfil Membro.
