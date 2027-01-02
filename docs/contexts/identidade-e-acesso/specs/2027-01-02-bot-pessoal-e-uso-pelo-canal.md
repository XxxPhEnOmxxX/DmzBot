# 2027-01-02-21 — Bot pessoal configurável e uso só pelo canal

**Situação:** aguarda aprovação do usuário. Não autoriza código.

Decisões: Q110, Q114, Q115 e Q119 a Q136 do [grilling](../../../../.superpowers/sdd/2027-01-02-20-papeis-e-uso-pelo-canal/grilling.md).

## Objetivo

A administração configura no Studio o que cada pessoa tem no bot pessoal, e quem não usa a web faz tudo o que pode pelo canal, com segurança.

## Escopo

Depende da 05 (herança), da 20 e da 14 (ligações e chamadas). **Fica fora:** aprovar por link; computador remoto no bot pessoal; duas aprovações.

## O que se liga ao nó Humano

Pelo “+” da 04: subagentes; ferramentas e skills liberadas; recursos do setor, bots e setores (14); automações (`só lembretes` ou `age sozinho`, que é o `mandate.own` daquela pessoa); canais.

- **Padrão para pessoas** na empresa e em cada setor, com a herança da 05. No nó ficam só as exceções. Quem está em mais de um setor soma o que cada um dá; item obrigatório ou bloqueado acima vence.
- Configura quem administra; o responsável, dentro do que o setor dele tem.
- Quem configura vê o que a empresa deu, nunca conversa, memória, conta própria nem uso. A pessoa vê a lista e de onde veio cada item.
- **Subagentes:** a conexão `subagents` que já existe. São temporários e têm no máximo os acessos do bot. O nó mostra quantos trabalham, só a quem já vê a atividade daquele bot. Com Codex não se desligam; o nó diz “vem com a IA”.

## Responsável pelo bot pessoal

Na ligação dele com o setor, um nível por tipo: instruções, ferramentas, skills, pastas, automações, pessoas e bots.

| Nível | Efeito |
| --- | --- |
| Não pode | o bot recusa e diz onde se pede; na web, com a permissão dele, continua podendo |
| Pede confirmação (padrão) | mostra a prévia e espera o sim |
| Faz direto | faz, avisa e oferece desfazer |

Dar acesso, remover alguém e arquivar sempre pedem confirmação. Vale só no setor dele, no turno que ele começou, em conversa direta; depois de ler conteúdo de fora, tudo pede confirmação. O nível nunca dá o que o papel não dá. Ele pode pedir um bot novo para o setor, que nasce incompleto e só ativa depois do teste da 04.

## Pedir o que não se pode

`request_change` no bot pessoal grava a operação pronta, com prévia, e a leva a quem pode fazê-la: o responsável do setor ou, sem ele, a administração. O sim executa com a autoridade de quem aprovou, conferida de novo na hora. Quem pediu é avisado do resultado. Não é pedido o que nunca cabe ao membro (motores, chaves, segurança).

## Modo de acesso

`people.access`: `both`, `web` ou `channel`. O perfil traz o padrão; a pessoa pode ter outro.

- **Só web:** as contas de canal deixam de falar por ela.
- **Só canal:** sem senha e sem sessão web. Não cabe a perfil com permissão administrativa.
- Trocar de modo mantém bot, conversas e memória. Passar a usar a web pede e-mail e convite, como hoje.

### Cadastro só pelo canal

1. A administração informa nome, canal e telefone ou, sem ele, só nome; matrícula e e-mail são opcionais. O bot pessoal nasce aí.
2. O sistema gera um código de uso único, de 24 horas, que ela entrega à pessoa.
3. A pessoa o envia pelo canal. Número informado pelo serviço e igual ao cadastrado: vincula. Ausente ou diferente: espera o sim da administração, que vê o nome e o número recebidos.
4. Opcional, da administração: exigir também um código enviado ao e-mail da pessoa.

Quem prova a identidade aqui é a administração, ao entregar o código; o número só confirma. Cinco códigos errados da mesma conta de canal a fazem esperar, como hoje.

**Sem e-mail:** a conta guarda um endereço interno em `.invalid`, domínio reservado que nunca entrega. Uma função só diz se a pessoa tem e-mail; nenhuma tela o mostra, nenhum envio o aceita e ninguém entra na web com ele.

**Perda do aparelho ou saída:** “Cortar acesso pelo canal” desfaz os vínculos, os links, os aparelhos lembrados e os pedidos abertos, na hora. Um novo código religa ao mesmo histórico.

## Links seguros

Para uma ação só: **guardar uma senha ou chave** no cofre da própria pessoa ou **conectar uma conta própria** liberada (20).

- O servidor o cria quando o bot pede a credencial e só o envia em conversa direta do canal vinculado. O bot nunca recebe o endereço nem o valor, só “feito”, “cancelado” ou “vencido”.
- Dez minutos, ajustável de 5 a 60; um uso; um pedido novo cancela o anterior do mesmo item. Abrir a página não conclui nada.
- A página diz qual item, qual bot pediu e para quê. Nunca mostra o que está guardado, não abre sessão e não dá acesso a outra rota.
- **PIN** de seis números, criado por um link enviado logo depois do vínculo e guardado só como hash. A administração escolhe PIN, código por e-mail ou os dois; quem não tem e-mail usa o PIN.
- **Aparelho lembrado** por 30 dias (1 a 90, ou sempre pedir): um cookie que só serve a estes links, daquela pessoa.
- Cinco erros cancelam o link. Três links cancelados assim em 24 horas suspendem novos links até o dia seguinte ou até a administração trocar o PIN. Só a Auditoria registra; ninguém é avisado, e a pessoa vê o motivo na própria tela.

## Aprovar conversando

Só dois lugares, web e canal, os dois em linguagem natural, e nenhum por link. Substitui o código curto da 14. Na web, os botões do cartão continuam ao lado da conversa.

1. O servidor escreve a ação exata. O texto do bot vem à parte.
2. A resposta conta só se for da própria pessoa, em conversa direta com o bot dela, escrita depois do pedido, sem encaminhamento, anexo nem citação de terceiros.
3. Primeiro a lista fechada de hoje (`answer-words.ts`). Se não bastar, uma leitura isolada: uma chamada de modelo sem ferramentas, que recebe só a ação e aquela mensagem e devolve `sim`, `não` ou `não sei`. O bot da conversa não decide.
4. `Não sei`, dois pedidos abertos sem dizer qual, ou condição (“pode, mas só R$ 1.000”): nada é feito. O bot pergunta ou refaz o pedido com o novo valor.
5. O sim vale para aquela ação, uma vez, com a conferência da 14 no sim e no uso. A Auditoria guarda a ação mostrada, a resposta e como foi lida.

**Onde cada um aprova.** Por ligação e por tipo de ação, como na 14. Quem usa a web nasce aprovando só nela. Quem usa só o canal nasce aprovando por ele o tipo `write`; `send-pay`, `delete` e `grant-access` precisam ser liberados e, até lá, vão para a próxima pessoa. Liberar mostra o aviso: quem estiver com o aparelho desbloqueado pode aprovar.

## Segurança e operação

- Canal não leva permissão administrativa (ADR 0035, item 5).
- Um encaminhamento que o serviço não marca conta como fala da pessoa; limite já aceito no Telegram.
- A leitura isolada pode errar. Por isso ela só lê a mensagem curta da própria pessoa (até 300 caracteres), e os três tipos sensíveis nascem fechados.
- Link aberto por prévia automática do mensageiro não se gasta: só o envio do formulário conclui.
- O que passa pelo canal passa pela empresa dele; a pessoa recebe esse aviso na primeira mensagem.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 nó Humano | A1: padrão do setor chega a todos; exceção só à pessoa; quem configura não lê conversa, memória nem uso. |
| R2 subagentes | A2: sem a conexão, a ferramenta não existe; com ela, nada além do que o bot tem. |
| R3 responsável | A3: os três níveis; fora do setor, recusa; acesso, remoção e arquivo pedem confirmação mesmo em “faz direto”; depois de conteúdo de fora, também. |
| R4 pedido | A4: o sim executa com a autoridade de quem aprovou; sem permissão na hora, nada muda. |
| R5 modos | A5: só web cala o canal; só canal não abre sessão; perfil administrativo recusa só canal. |
| R6 cadastro | A6: número igual vincula; outro ou ausente espera; código vencido ou usado não vincula; com e-mail exigido, só depois dele. |
| R7 sem e-mail | A7: nenhum envio sai, nenhuma tela o mostra, e a entrada na web é recusada. |
| R8 corte | A8: depois do corte, mensagem, link e aparelho lembrado são recusados; o novo código devolve o histórico. |
| R9 link | A9: vencido, usado ou de outra pessoa não abre; o valor não aparece em resposta, log, conversa nem Auditoria; abrir não gasta; o cookie não abre outra rota. |
| R10 PIN | A10: quinto erro cancela; terceiro link cancelado suspende; aparelho lembrado dispensa; nenhum aviso sai. |
| R11 aprovação | A11: “manda ver” aprova; condição, dúvida, encaminhada, anexo, documento e mensagem anterior ao pedido não; dois pedidos pedem qual; o mesmo na web. |
| R12 onde | A12: só canal não aprova os três tipos sem liberação, e o pedido passa adiante. |

Drivers falsos; a leitura isolada se mede também com um conjunto fixo de frases, em que nenhum “não”, condição ou dúvida pode virar sim.

## Emendas

- **ADR 0035**, item 4: o vínculo também se prova por código entregue pela administração, sem a web nem e-mail. Item 8: conta pessoal e credencial se resolvem por link seguro; configurar canal segue na web.
- **ADR 0010:** modo de acesso e conta sem e-mail. **2027-01-02-14:** aprovação em linguagem natural. Nova ADR para links seguros.
