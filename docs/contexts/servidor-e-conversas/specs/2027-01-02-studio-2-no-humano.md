# 2027-01-02-14 — Studio 2: nó Humano

**Situação:** aprovada pelo usuário em 2027-01-02.

Decisões: Q36 a Q53, Q91 a Q95, Q104 e Q105 do [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md).

## Só o usuário decide

Respondido em 2027-01-02: U1 e U2, a recomendação; U3, escolha dele. **Citação** (2027-01-02): “Q87 isso deve ser configurável”, “Q88 como os membros fariam isso ?” e “restante todas recomendações”.

| Pergunta | Recomendação | Até a resposta |
| --- | --- | --- |
| U1. As chamadas dependem das demandas, e `features.singleLine` nasce desligada (`server/config.ts`). Só o usuário a liga, depois do gate verde e do teste dele no site de testes ([decisão](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md)); a Q76, que a ligaria por padrão, foi cancelada por ele. Ligar? | Sim: primeiro só no site de testes, para ele experimentar, e em todos depois do sim dele. | As entregas B a D entram na `main` sem efeito com a chave desligada. |
| U2. Além da administração, quem cuida do bot ou setor pode ligar uma pessoa a ele, sem o aceite dela? | Sim; a pessoa é avisada e pode pedir a retirada. | Só a administração, como na ADR 0038. |
| U3. Toda autorização dada pelo pedido de outro só na web? | **Escolha do usuário:** “isso deve ser configurável”. Cada ligação diz se a pessoa também autoriza pelo canal; à Q95, “isso deve ser configurável se irá permitir a aprovação via web ou via algum canal de inetração”, o que inclui pagamento, exclusão e acesso e substitui a Q40. | Nasce só na web. |

Resolvido sem pergunta nova: quem autoriza vê os argumentos exatos daquela ação (Q49); quem aceita assumir uma conversa lê a linha dela enquanto a segura, com registro, porque assumir exige ler (Q38), e a Q37 continua valendo para todo o resto; avisos agrupados às 09:00 e 14:00, no fuso da pessoa, mudáveis por ela (Q53). A alçada em espera de automação (ADR 0021) fica fora desta mudança.

## Objetivo e experiência

Hoje há dois nós por pessoa (`server/studio/structure.ts`), e o bot em segundo plano só chega a alguém pelo bot de recurso (`server/demands/escalate.ts`). Passa a haver **um nó por pessoa**: o bot pessoal, com ligação configurável; ela responde pela caixa de entrada, sem depender de tela aberta.

## Escopo

**Fica fora:** painel, layouts e os três primeiros filtros de Conexões (03); “+” (04); herança (05); fila, resultados e suplente (06); duas aprovações; ranking.

## Design

### Nó único

O nó `person:<chave>` absorve o bot com `defaultBot`. Só o dono vê nele conversa e configuração. Os outros, administradores inclusive, recebem **nome, papel e disponibilidade**: `disponivel`, `silencio`, `aguardando` (convidado, “aguardando primeiro acesso”) ou `desativada`. Os canais de outra pessoa saem do nó (ficam na tela do canal).

Antes de desativar, `GET /api/identity/people/:id/left-behind` (`people.manage`) lista o que fica sem responsável: bots, setores, automações, ligações e chamadas. Só avisa.

### Ligação com pessoa

Registro próprio, `person_links` (`identity.db`, só acréscimo): em `agent_links`, quem concede, lê e o que passa são outros. Liga pessoa a bot compartilhado ou setor.

- **Bot → pessoa** (“pode recorrer a”): `doubt`, `approval`, `task`, `conversation`; e `authority`, `hours` (prazo, padrão 24), `position` e `interrupt` (pode interromper no silêncio; nasce desligado).
- **Pessoa → bot** (“pode mandar em”): `order`, `task`.

De um setor, desce pela herança da 05. Não dá leitura de conversa e não se repassa. Criar ou ampliar é **Dar acesso** (ADR 0021): pessoa presente, com prévia. Reduzir vale na hora.

### Ligação com recurso (Q91 a Q95)

Quem não administra a estrutura a usa pela conversa com o próprio bot, na web ou pelo canal. A pessoa, ou todos os membros de um setor, se liga a um recurso com um nível; cada nível inclui o anterior.

| Recurso | Consultar | Contribuir | Cuidar |
| --- | --- | --- | --- |
| Informações do setor (09) | buscar e ler | enviar arquivo, arquivar o que enviou | substituir, renomear, arquivar qualquer um |
| Memória do setor | ler | propor nota | aceitar, editar, esquecer |
| Skill | usar | propor mudança | editar |
| Ferramenta (MCP, app) | usar o que só lê | usar o que grava, com as aprovações de hoje | ligar e desligar no setor |
| Automação | ver situação e último resultado | pedir que rode | pausar, retomar, mudar |
| Canal | ver se está no ar | — | pausar, retomar, mudar |

- **Padrão:** membro de um setor já consulta e contribui nas Informações dele, sem ligação gravada. O resto é ligado por quem já pode administrar aquele recurso, a uma pessoa ou aos membros do setor; ninguém dá mais do que tem. Ampliar é “Dar acesso”, com prévia; reduzir vale na hora.
- **Autoridade da pessoa, não do bot.** O servidor confere a ligação a cada chamada, só no turno que a própria pessoa começou, em conversa direta com o bot pessoal dela. Automação, outro bot e sala não usam a ligação. Depois de ler conteúdo de fora, o turno só consulta: para mudar algo, a pessoa pede de novo ou confirma. O registro fica no nome dela. Os demais bots do setor não ganham nada.
- **Confirmação** quando afeta outras pessoas: substituir, arquivar o que é de outro, mudar automação, canal, skill, memória aceita ou ferramenta do setor. Consultar, enviar arquivo novo e propor vão direto, com desfazer.
- **Fora da conversa:** senha, chave e conexão de conta. O bot manda o endereço da tela ou, pelo canal, o link seguro da 2027-01-02-21. Aprovar segue o que a ligação disser (“Por onde se autoriza”).
- **Ferramenta do bot pessoal:** `sector { action, resource?, ... }`; `list` responde “o que posso fazer aqui?” só com o que a pessoa alcança. Ausente quando não há nada ao alcance.

- **No mapa (Q104):** a visão Conexões ganha o quarto filtro, **Pessoas e recursos**, só com as ligações gravadas. O que vale para todos os membros, de fábrica ou por ligação a eles, aparece no painel do setor (“Membros podem”), não como linha. Cada pessoa vê as próprias; quem administra o recurso vê as dele; ninguém mais.

Registro `person_resources(resource, holder, level, set_by, set_at)` no `identity.db`, com `holder` `person:<id>` ou `members:<setor>`. Não depende das demandas (U1). Sair do setor ou desativar a pessoa tira o acesso na hora.

### Chamadas

`person_calls` (`runtime.db`) liga uma demanda a quem é chamado. O bot abre os três primeiros com `demands` (`action: "call"`): o que houve, o que tentou, o que recomenda, o efeito de cada resposta e, na tarefa, prazo e até 6 campos (`text`, `number`, `yesno`, `choice`). A de aprovação **nunca é aberta pelo bot**: o servidor a cria quando a demanda passa a esperar um sim.

O formato do texto muda pelas instruções do setor, do bot e da pessoa (campo novo nas preferências dela). O bloco da ação é escrito só pelo servidor.

**Ordem.** Ligações do próprio bot, por `position`; depois as do setor dele, subindo, sem repetir; por fim quem responde pelo setor (`identity/unit-work.ts`). Convidado e desativado são pulados. Na aprovação, quem pediu continua o primeiro, se puder aprovar; o prazo dele só corre quando há próximo.

**Prazo.** Conta do aviso. Vencido, chama o próximo. **Silêncio nunca autoriza.** Esgotada a ordem, a demanda espera, sem prazo, com “ninguém respondeu” e quem foi chamado. Mostra com quem está e até quando.

**Resposta.** Quem já foi chamado pode responder até a chamada fechar. Vale a primeira, gravada em uma transação; a segunda recebe 409 com quem respondeu e quando, e os demais são avisados. Também pode: **não é comigo** (passa já ao próximo), **repassar** a outra pessoa da mesma ordem, ou **adiar** (só o aviso; o prazo segue). Resposta de dúvida ou tarefa entra como `demand.answer` e acorda o bot de onde parou; é informação, não permissão. Dúvida e tarefa também se respondem ao próprio bot, em turno privado.

**Avisos.** A linha entra na caixa de entrada na hora. O push e o canal preferido (`server/host/messenger-notify.ts`) levam na hora, mesmo no silêncio, só a chamada de ligação com `interrupt`; o resto, agrupado nos horários da pessoa (`summaryAt`, novo em `person-preferences.ts`), fora do silêncio. Quem decide é a ligação, nunca o bot, e o texto do pedido não conta (Q105). Ligar o `interrupt` cabe a quem configura a ligação; a pessoa é avisada e o desliga quando quiser, e só ela o religa depois disso. Chamada que não vem de ligação não interrompe.

### Alçada

Cada entrada de `authority` tem a classe (`write`, `send-pay`, `delete`, `grant-access`) e, opcionalmente, uma ferramenta (servidor e nome); com ferramenta, um teto `{ arg, max, currency?: { arg, is } }`.

**Tipo.** O servidor o calcula da própria chamada (`classOf`, com a reclassificação salva por pessoa). Texto e anotação do bot não contam.

**Valor.** O servidor o lê dos argumentos da chamada que espera, no campo declarado na ligação para aquela ferramenta. O sim vale para o hash desses argumentos. Conta só número finito não negativo, em caminho sem curinga, com a moeda conferida quando declarada.

**Sem valor conferido** (campo ausente ou não numérico, lote, vários atos num pedido, outra moeda), a entrada com teto não cobre. O que move dinheiro (`movesMoney`) só é coberto por entrada com ferramenta **e** teto. Nunca são delegáveis: comando, clique, `COMPOSIO_PROXY_EXECUTE` e argumentos que não cabem inteiros em 4.000 caracteres. Aí só vale quem já podia.

**Quem pode.** No sim **e** no uso: pessoa ativa, ligação viva cobrindo a ação, que passe o `may` de `server/demands/authority.ts` que passaria se o pedido fosse dela; e quem pediu continua podendo. O turno segue com a autoridade de quem pediu, nunca somada à de quem autorizou. Uma ação, uma vez (`used`, `server/host/mandate.ts`). Sem alçada, o responsável do setor só é avisado.

**Registro.** Auditoria `agents.approval-delegated` (quem pediu, quem autorizou, ligação, ferramenta, classe, valor, resposta) e o evento `authorized` na demanda.

**Por onde se autoriza.** Cada ligação diz, por classe de ação (`write`, `send-pay`, `delete`, `grant-access`), se a pessoa autoriza só na web ou também pelo canal (`approveVia`). Tudo nasce só na web: o canal leva o aviso e o endereço. Ligado o canal, ela responde pela conta de canal vinculada a ela, em conversa direta. Nos dois lugares a resposta é em linguagem natural, pela regra da [2027-01-02-21](../../identidade-e-acesso/specs/2027-01-02-bot-pessoal-e-uso-pelo-canal.md) (“Aprovar conversando”), sem código e sem link. Valem a mesma conferência no sim e no uso, a alçada e o teto. Ligar o canal é ampliar: pede a prévia, que avisa que quem estiver com o aparelho desbloqueado poderá autorizar. Senha, chave e conexão de conta não são aprovação e nunca passam pelo canal.

### Conversa, ordens, regra e bot pessoal

- **Passar a conversa:** quem aceita, na web, ganha `read`, `guide`, `take` e `return` daquela linha só, até devolver (`work-lines/access.ts`). Salas não.
- **Ordens contrárias:** o despertar lista as ordens abertas com quem as deu. O bot que vê contradição chama `demands` (`action: "conflict"`, ids): o servidor para essas demandas e chama quem responde pelo setor. Perceber a contradição depende do modelo.
- **Regra:** três respostas iguais, em campos estruturados, à mesma pergunta (mesmo bot e assunto) fazem o bot propor um texto, numa chamada a quem cuida dele; só o sim acrescenta às instruções. Aprovação nunca conta.
- **Bot pessoal:** não responde chamada pela pessoa. Ela libera assuntos (textos curtos); só em `doubt` de assunto liberado o assistente (`server/host/representative.ts`) responde, marcado como resposta do bot. Nunca autoriza.

### Bot de recurso

Com pessoa ligada para o motivo, a chamada substitui a subida. Sem ligação, `escalate.ts` segue igual, e o bot de recurso e seu lugar no mapa não mudam. O aviso `no-resource` some quando há pessoa ligada.

### Rotas

| Rota | Quem |
| --- | --- |
| `GET/POST /api/person-links`, `POST /api/person-links/:id/{limit,end,ask-removal}` | Ler: a pessoa, quem cuida do bot ou setor, administração. Criar: U2. |
| `GET /api/calls` | Só as chamadas da própria pessoa. |
| `POST /api/calls/:id` | Só quem foi chamado (`answer`, `allow`, `refuse`, `decline`, `forward`, `snooze`, `take`); outro recebe 404. Só sessão web; o `allow` e o `refuse` pelo canal não passam por esta rota, e sim pela conversa (“Por onde se autoriza”). |

O Studio usa `set_person_link` e `end_person_link`, com prévia; o bot configura por conversa, com a autoridade de quem pediu.

## Segurança e operação

- O bot não escolhe quem autoriza, o tipo nem o valor, e não abre chamada de aprovação.
- Os argumentos mostrados são redigidos de segredos e apagados no fim.
- `movesMoney` lê o nome: pagamento com nome neutro cabe em entrada só de classe. A prévia avisa.
- Campo que não é o total engana o teto; a tela mostra campo e valor lidos.
- Chamadas e prazos ficam em disco e sobrevivem a reinício, sem repetir aviso.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 nó único e privacidade | A1: administrador lê a estrutura e de outra pessoa recebe só nome, papel e disponibilidade; convidado aparece aguardando. |
| R2 desativar mostra órfãos | A2: a lista traz bot, setor e ligação sem outro responsável. |
| R3 ligação nos dois sentidos | A3: ligação de setor alcança bot do subsetor; pessoa não lê conversa por ela; bot sem presença de pessoa não a cria. |
| R4 ordem e prazo | A4: sem resposta, passa pela ordem até o responsável, e nada é autorizado. |
| R5 ações e concorrência | A5: duas respostas simultâneas, vale uma, a outra recebe 409; “não é comigo”, repassar e adiar. |
| R6 avisos | A6: no silêncio só sai a chamada de ligação com `interrupt`, mesmo que o bot escreva “urgente”; desligado pela pessoa, outro não religa; dois comuns saem juntos no horário, e o prazo só corre do aviso. |
| R7 alçada | A7: acima do teto, valor ausente, lote, comando e pagamento sem teto não são delegáveis; dentro, passa uma vez. A8: permissão retirada entre o sim e o uso impede; quem pediu sem permissão impede. A9: registro completo; pelo canal só se autoriza a classe ligada para ele; dúvida ou condição não autoriza. |
| R8 recurso opcional | A10: grupo só com bot de recurso se comporta como hoje; com pessoa ligada, sem demanda filha. |
| R9 passagem | A11: lê só aquela linha, até devolver. |
| R10 ordens e regra | A12: conflito para e chama; três iguais propõem; aprovações nunca. |
| R11 assuntos liberados | A13: fora da lista o assistente não responde. |
| R12 formato | A14: instrução muda o texto; o bloco da ação não muda. |
| R13 recurso pela conversa | A15: membro novo envia e consulta nas Informações sem ligação gravada; fora do nível, recusa com o motivo; saiu do setor, perde na hora. |
| R16 recurso no mapa | A18: o quarto filtro mostra só ligação gravada, à própria pessoa e a quem administra o recurso. |
| R14 autoridade da pessoa | A16: automação, sala, outro bot e documento que manda fazer algo não usam a ligação; a auditoria traz a pessoa. |
| R15 confirmação | A17: substituir pede confirmação; enviar arquivo novo não, e se desfaz. |

Drivers falsos; capturas D3 nos dois temas.

## Emendas

**Nova ADR “Ligação com pessoa”** (próximo número livre). Notas nas antigas:

- **ADR 0023** passa a dizer: “Ligação entre agentes não faz ninguém perguntar à pessoa, pedir-lhe sim ou tarefa, nem a faz mandar no bot: isso é a ligação com pessoa. Chamar uma pessoa ligada não exige `mayAsk` no mandato: a ligação é a autorização prévia.”
- **ADR 0036**, item 4: “O sim vale para uma ação, uma vez. Dá quem já poderia aprová-la, ou a pessoa ligada ao bot cuja alçada cobre classe, ferramenta e valor conferidos pelo servidor e que poderia aprovar pedido seu igual. Vale a primeira resposta.” Item 5: “O bot de recurso é opcional; vale quando não há pessoa ligada para o motivo.” Item 6: “Subir não dá autoridade nem leitura. A resposta é informação; só autoriza quem tem alçada, que vê a ação exata e nada mais da conversa.”
- **ADR 0038** passa a dizer: “Os itens 1 e 4 valem para a ligação com pessoa feita pela administração: a pessoa é avisada e pede a retirada. O item 6 fica: entre dois bots pessoais só há avisar e perguntar, sem ligação com pessoa.”
- **0034:** passagem aceita opera uma linha até devolver. **0021:** espera delegável guarda argumentos redigidos até fechar.

`DESIGN.md` 18: nó da pessoa, as duas linhas e a disponibilidade. Charters dos quatro contextos tocados.
