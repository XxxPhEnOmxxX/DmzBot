# Spec — Configurar a estrutura por linguagem natural (2026-12-27-91)

Mudança [2026-12-27-91](../../../changes/registro/2026-12-27-91.md), Studio S7. Decisões: [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (Q e D) e [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (N e roadmap). **Proposta, à espera da aprovação do Chefe,** por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). Plano: [configurar a estrutura por linguagem natural](../plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md).

**Contratos usados, sem redefinir:** executor, `via` e `org_changes` da [85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md); barra e destino da mensagem da [86](../../interface-e-desktop/specs/2026-12-27-studio-como-pagina-inicial.md); ficha e itens da [87](../../interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md); desfazer por item, ligações e histórico da [88](../../interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md); `connect_bot` da [89](2026-12-27-bot-com-o-minimo-e-conexoes.md); demanda sem pessoa da [81](../../servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md).

## Perguntas

### Só o usuário decide

| Nº | Pergunta | Recomendação | Até a resposta |
| --- | --- | --- | --- |
| U1 | **Prova com modelo real.** Quando fazemos, com você presente, a rodada em que um modelo de verdade recebe pedidos em português e muda a estrutura de um servidor de teste? | Marcar depois do passo T12, num servidor isolado com organização inventada. O motor falso prova regra e permissão; só um modelo real prova que o pedido é entendido. | Todo o resto é entregue com motor falso, e o relatório diz que esta prova falta. |

Nenhuma outra decisão de produto ficou aberta: o grilling respondeu as demais.

### Já respondidas pelo grilling

| Pergunta | Resposta | Onde |
| --- | --- | --- |
| A tela pode ter ação que o bot não tem? | Não, salvo canal e operador, que são só pela web. | Q10, N3; [spec da 82](../../servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md), aprovada pelo usuário |
| Com a autoridade de quem o bot age? | De quem pediu, limitada também pelo dono do bot. | Q10, ADR 0012 |
| O que espera o sim? | O que dá acesso ou não tem volta, com prévia no Studio. | Q10, Q12 |
| Com quem fala a barra sem menção? | Com o bot principal, e leva a seleção. | Q10 |
| Onde aparece o resultado? | No Studio, com desfazer, e na conversa. | Q10, Q4 |
| Um lote fica em rascunho até alguém aplicar? | Não. | Q12 |
| O bot pode reorganizar sem pedido? | Fora desta mudança. | grilling, fora do escopo |
| Uma exceção no bot pode ampliar? | Não, só restringe. | Q11 |
| Preferência nova espera a 91? | Não: cada mudança entrega a sua operação. | N4 |
| Quando entra? | Por último, porque opera sobre todos os nós. | roadmap dos canais, fase 5 |

### Para a aprovação do Chefe

| Nº | Pergunta | Recomendação |
| --- | --- | --- |
| P1 | “Quem usa” o bot passa a poder mudar pela conversa? | Sim, como operação do executor, com sim quando amplia. É o que a Q10 e a ADR 0014 (4.2) mandam, e hoje nenhuma ferramenta o faz. “Operadores” continua só na web, como a 82 decidiu. |
| P2 | Em conversa que leu conteúdo de fora (ADR 0022), a mudança comum vale na hora? | Não: toda mudança pela ferramenta nova espera o sim. Pausar um setor também causa dano, e o pedido pode ter vindo do texto lido. |
| P3 | Quais bots recebem a ferramenta? | O bot principal de cada pessoa e os que já recebem `group_setup`. Os demais não a usam e não pagam por ela. |

## Objetivo e experiência

**Problema.** Pela conversa já se muda grupo, liberação e boa parte da ficha, mas não se pausa um setor, não se bloqueia um app num bot e não se desfaz uma mudança antiga. A barra do Studio manda ao bot só os nomes do que está selecionado, e nomes se repetem. E o que o bot muda aparece no mapa sem que ninguém note onde.

**Resultado.** A pessoa aponta no mapa, diz o que quer e vê acontecer ali: o que é comum vale na hora, em destaque e com desfazer; o que dá acesso mostra antes o que muda e espera o sim.

**Três exemplos, de processos diferentes:**

- *Compras.* Rui seleciona três bots e escreve “tirem o Drive destes”. Os três itens aparecem bloqueados, em destaque, com um só “Desfazer”.
- *Manutenção.* Ana seleciona o setor Oficina e escreve “pausa até eu voltar”. O setor pausa. O bot diz que não marca a volta sozinho e que ela pode retomar pelo mapa ou pedindo.
- *Financeiro.* Lia escreve “o Notas pode usar o servidor de pagamentos”. O mapa mostra a prévia ligada ao bot Notas, e a conversa traz o mesmo cartão. Ela aplica no mapa, e o cartão da conversa se resolve junto.

**Critérios de sucesso:**

1. Toda operação do executor tem uma ferramenta que a faz, ou um motivo escrito para não ter. Um teste falha quando falta um dos dois.
2. A mesma operação, pela tela e pelo bot, deixa o mesmo estado, a mesma recusa e o mesmo registro, mudando só `via` e o bot.
3. O bot nunca faz o que a pessoa não faria na tela, nem o que o dono do bot não poderia.
4. O bot não conta à pessoa nada que a tela não mostre a ela.
5. Com dois bots de mesmo nome, a mudança cai no selecionado.
6. Sem mensagem de uma pessoa no turno, nada muda pela ferramenta, com ou sem mandato.
7. A mudança fica visível no mapa de quem pediu em até 1 s depois de gravada, e o desfazer funciona dali.
8. A ferramenta acrescenta no máximo 400 bytes ao primeiro pedido dos bots que a recebem, e zero aos demais.

## Escopo

**Incluído:** a ferramenta `studio`; a tabela operação → ferramenta, com catraca; a operação `set_bot_audience`; os campos da ficha que faltam em `app_settings`; a seleção do mapa junto da mensagem; a prévia pendente e o destaque no Studio; desfazer pela conversa uma mudança do histórico; liberação e servidores MCP pela conversa entrando no mesmo registro.

**Fora, e onde entra:**

| O quê | Onde |
| --- | --- |
| Bot que reorganiza a estrutura sem pedido, por rotina, evento ou iniciativa | fora por decisão; exige grilling próprio |
| Configurar canal, vínculo de mensageiro e política de canal pela conversa | nunca (N3, ADR 0035) |
| Conceder ou retirar operador | nunca pela conversa: “nenhuma ferramenta concede” (82) |
| Ver ou escrever segredo, chave da API do bot e cofre | nunca pela conversa; o bot diz o lugar na tela |
| Conceder conexão da 89 pela conversa | o pedido é da 89; o sim é só pela web (P7 dela) |
| Rascunho com várias mudanças, aplicado de uma vez | recusado na Q12 |
| Marcar a volta de uma pausa | mudança própria, se pedida |
| Criar e apagar bot, skill, rotina | ferramentas de hoje, sem mudança |

## Design

### Uma ferramenta pequena

`studio` segue o padrão de `group_setup` (`server/drivers/agents-group-tool.ts`): no catálogo ela só tem descrição curta e três campos livres; o esquema das operações vem na resposta, para não pesar em cada turno.

| Chamada | Responde |
| --- | --- |
| sem campos | como usar, o esquema das operações que esta pessoa pode fazer, e o resumo da estrutura: setores que ela vê e quantos bots há em cada um |
| `look`: ids ou palavras | até 30 nós, com id, tipo, nome, setor, itens, origem e o que a pessoa pode fazer em cada um; diz quando há mais |
| `reason` e `operations` | aplica, ou abre o cartão que espera o sim |

- A leitura é a `studioView` da 85 para aquela pessoa. A ferramenta não tem consulta própria.
- **Operação só por id.** Com nome, o servidor recusa e devolve os candidatos que a pessoa vê, cada um com o setor. O modelo não escolhe entre homônimos: pergunta, ou usa o que veio na seleção.
- Cada ação permitida traz a ferramenta que a faz. Para grupo, a resposta aponta `group_setup`; a `studio` não repete o que ele faz.
- Uma chamada leva até 40 operações de uma família, como no executor, e vale inteira ou não vale. Um pedido que cruza famílias vira chamadas em ordem, cada uma com o seu desfazer. Se uma falha, o bot diz o que valeu e o que não valeu.

### Quem faz o quê

A tabela vive no código (`server/studio/bot-tools.ts`), com uma entrada por operação. Operação sem entrada não compila.

| Operação | Ferramenta | Nesta mudança |
| --- | --- | --- |
| grupos, pessoas do grupo, mover bot, coordenador, contexto, padrões, bot de recurso, arranjo | `group_setup` | nada muda |
| `activate_group`, `set_reach` (88) | `group_setup` | conferir que a 88 os entregou; se faltar, entram aqui |
| `pause`, de bot ou setor | `studio` | passa a aceitar o bot |
| `set_bot_app`, `set_bot_skill` | `studio` | passam a aceitar o bot |
| `set_bot_servers` | `studio`, um servidor por vez | passa a aceitar o bot |
| `release_resource`, `withdraw_resource` | `mcp_server` | a ferramenta passa a usar o executor |
| `set_bot_audience` | `studio` | operação nova (P1) |
| ligações (88) | `agent_link` | nada muda |
| `connect_bot`, `disconnect_bot` (89) | as da 89 | nada muda |
| desfazer do histórico (88) | `studio` | operação `undo`, sozinha na chamada |
| canais, ligação de canal, políticas, inícios; operadores, se virarem operação | nenhuma: `web-only` | a recusa diz onde fica no Studio |

**Ficha do bot.** Atributo continua em `app_settings`, que já cobre nome, cor, modelo, aprovação, voz, avisos, memória, navegador, computador, rede e capacidades. Entram em `bots.settings` os que a matriz da 87 mostra e ele não tem: modelos de reserva, modelo de imagem, conferir trabalho e quem confere, turnos leves, pesquisa na web, e envio em seu nome. Da lista “sempre permitido”, só remover: acrescentar nasce de um cartão de permissão, também na tela.

**Um caminho só.** Em turno de pessoa, `mcp_server` (`release`, `withdraw`) e o campo `mcpServers` de `propose_team_setup` passam a chamar o executor, para deixarem histórico, destaque e desfazer. Automação com mandato continua como hoje em `mcp_server`.

### Seleção junto da mensagem

- A barra envia `studioFocus: { nodes: string[] }`, com até 40 ids de nó ou item, ao lado do texto. Precedente: `openPage` e `pointed` (`server/routes/bot-messages.ts`). Ela deixa de prefixar o texto com “Sobre X:”.
- Só vai quando a mensagem é para o bot principal por falta de menção e de bot escolhido (Q10). Com menção ou bot selecionado, nada muda.
- O servidor resolve cada id na leitura daquela pessoa. O que ela não vê é descartado como se não existisse, e a resposta não diz que houve descarte.
- O modelo recebe, naquele turno, um bloco com tipo, nome, id e setor. Nome é texto de terceiros: entra por `recordsBlock`, como dado, nunca como instrução.
- A mensagem guarda os ids e mostra as etiquetas do que estava selecionado. Fila, reenvio e edição mantêm a seleção e a resolvem de novo ao enviar.
- “Este setor” sem seleção: o bot pergunta. O servidor não adivinha pela posição do mapa.

### Autoridade

Quatro limites, todos lidos de novo ao gravar:

1. **a pessoa**, pelo perfil dela agora, com o corte de quem fala por mensageiro (84, D4);
2. **o dono do bot**, ensaiado com a mesma operação (ADR 0012);
3. **o piso do gerente** (2026-12-28-04), dentro das famílias;
4. **a linha de trabalho**: turno de canal ou de grupo com gente de fora não muda estrutura (ADR 0034).

A ferramenta só muda em turno começado por mensagem de uma pessoa, ou na continuação dele. Rotina, webhook, evento, despertar de demanda e trabalho repassado por um deles são recusados como em `group_setup`, sem cartão, mesmo com “Dar acesso” no mandato. O responsável é avisado uma vez, pela regra da 81. Trabalho que uma pessoa pediu e um bot repassou a outro age por ela, com o dono do segundo bot também conferido.

### O sim

- Quem decide se há sim é a família do executor, que já recebe `via`. Pela conversa, valem os casos de hoje: dar acesso, ampliar e o que não tem volta. Restringir vale na hora, com desfazer.
- O cartão guarda as operações, por id, e a `mark` da prévia. Responde só quem pediu. Ao aplicar, tudo é conferido de novo; se algo mudou, o cartão é trocado pela prévia nova e pede outro sim.
- O mesmo pedido aparece no Studio, preso ao nó: fantasma e corpo de prévia da 86 e da 88, com “Aplicar” e “Cancelar”. São duas vistas de um pedido só. O primeiro sim ou não resolve as duas; o segundo recebe “já respondido”.
- Desfazer pela conversa uma mudança antiga segue a 88: prévia, e sim quando devolve ou tira acesso.
- Pausar o próprio bot da conversa, ou um setor que o contém, sempre pede o sim: ele para de responder, e o cartão diz que a volta é pelo mapa.

### Aparecer no Studio

Cada mudança feita por ferramenta gera uma **marca**: id, quem pediu, nós tocados e como desfazer. Vive na memória do servidor por 10 minutos. Perdê-la num reinício tira só o destaque: histórico e cartão continuam.

- Quadro `{ kind: "studio-mark", id }`, só às sessões de pessoa de quem pediu, sem nome nem conteúdo. A tela lê `GET /api/studio/marks/:id`, que devolve só nós que a pessoa vê.
- Os outros veem o mapa se atualizar pelo quadro `studio` de hoje, sem destaque.
- Vale para mudança do executor e para a que vem de cartão aplicado na hora: `app_settings`, `propose_profile`, `propose_model` e troca de skill. A primeira se desfaz por `/api/studio/changes/:id/undo`; a segunda, pelo desfazer do cartão. A tela não precisa saber a diferença.
- Desfeito num lugar, aparece desfeito no outro.

## Interfaces e UX

**No mapa**

| Situação | O que se vê |
| --- | --- |
| mudou | contorno no nó e a palavra “Mudou agora”; aviso com a frase, “Desfazer” e “Ver no mapa” |
| vários nós | um aviso só, com a contagem; contorno em cada um |
| nó fora da tela ou em ramo fechado | contorno no ancestral visível, com a contagem; a câmera só anda se a pessoa tocar “Ver no mapa” |
| espera o sim | fantasma no destino e prévia presa ao nó |
| recusado | nada no mapa; o motivo fica na conversa |
| Studio fechado | nada se perde: a conversa tem o cartão com desfazer |

- O aviso dura 10 s, como na 87, e para enquanto há foco ou ponteiro nele. O contorno sai com ele.
- Uma pergunta aberta na tela não é trocada pela do bot: a do bot espera, com um sinal no nó. Modal não abre modal (D10).
- Nunca só cor (D9): sempre há palavra. O aviso é lido por leitor de tela uma vez; com movimento reduzido, o contorno aparece sem animação.
- Celular e lista: a mesma marca na linha do item; a prévia abre na folha de baixo que a 86 usa.
- Arraste em curso não é interrompido: o destaque espera soltar.

**Na barra:** as etiquetas da seleção continuam, e cada uma pode ser tirada antes de enviar.

**Contratos novos**

| Interface | Para |
| --- | --- |
| ferramenta `studio` `{ look?, reason?, operations? }` | ler e mudar |
| `GET` e `POST /api/internal/studio` | o que a ferramenta chama; `OWN` em `held-actions.ts` |
| `studioFocus` em `POST /api/bots/:id/messages` | a seleção |
| quadro `studio-mark` e `GET /api/studio/marks/:id` | destaque e desfazer |
| `GET /api/studio/asks` | os pedidos pendentes da pessoa, com a prévia refeita |
| `POST /api/studio/asks/:id` `{ behavior, mark? }` | responder pelo mapa, pela mesma função do cartão |

As rotas `/api/studio/*` seguem a regra da 85: só sessão de pessoa, nunca token.

**Quem pode**, pela conversa. Vale o mesmo que na tela; nada aqui amplia.

| Operação | Pessoa | Sim |
| --- | --- | --- |
| pausar ou retomar bot | `bots.manage`, como a rota de hoje | não, salvo se pausa o próprio bot |
| pausar ou retomar setor | quem gerencia o setor | idem |
| bloquear app, skill ou servidor num bot | quem o faz na ficha | não |
| desbloquear | idem, até o piso | sim |
| quem usa o bot | `bots.manage` | ao ampliar |
| liberar recurso | quem administra as conexões | sim |
| retirar recurso | idem | não |
| desfazer do histórico | regra da 88 | quando muda acesso |

## Segurança e operação

- **Instrução injetada:** conversa que leu conteúdo de fora abre cartão em tudo (P2). O cartão mostra a prévia do servidor; o motivo escrito pelo modelo aparece à parte, como palavra do bot.
- **Vazamento:** `look`, candidatos de nome, prévia, marca e pedidos pendentes passam pela visibilidade da 85. Id que a pessoa não vê responde igual a id inexistente.
- **Bot compartilhado:** a leitura feita por ele entra na conversa em que ele está. Em sala, `look` só devolve o que todos os leitores da sala veem, e mudança que espera o sim só a quem pediu.
- **Registro:** `org_changes` com `via: "bot"` e o bot; auditoria pela função que as rotas usam. O motivo não vai ao histórico. Texto de instrução, segredo e nome de terceiro não vão a log.
- **Falhas:** leitura indisponível recusa a mudança; nunca se assume permissão. Falha ao avisar o Studio não desfaz o que gravou.
- **Repetição:** a chamada do motor repetida com o mesmo id de chamada devolve o mesmo resultado, sem segunda mudança nem segundo cartão.
- **Pausa que para o turno:** o recibo é gravado antes de parar o trabalho.
- **Custo:** o esquema só é lido quando se usa. Nenhum limite de gasto é proposto.

## Verificação e mudança

- **Testes:** unidade na tabela, na seleção e nas marcas; servidor isolado com motor falso para cada célula de “Quem pode”, nos dois caminhos, com dono sem permissão e com permissão perdida entre prévia e sim; cada origem de turno sem pessoa; tela em 390, 1024 e 1440 px, teclado, leitor de tela, RTL, claro e escuro.
- **Prova com modelo real:** U1, com o usuário presente.
- **Dados:** nenhuma tabela. A mensagem ganha os ids da seleção. Sem conversão.
- **ADR:** nenhuma nova. A mudança cumpre a ADR 0014, item 4, na Q10, e mantém a exceção de canal da ADR 0035.
- **Charters na entrega:** [Provedores e ferramentas](../context.md) (ferramenta e tabela), Servidor e conversas (rotas, marca) e Interface e desktop (destaque, prévia do bot).
- **Dependências:** 85, 86 e 87 na `main` para a parte principal; 88 (T2, T3 e T15) para desfazer do histórico e conferir dentro do gravar. A 89 e a 90 entram na tabela quando chegarem, pela catraca.

## Riscos

| Risco | Resposta |
| --- | --- |
| Modelo escolhe a operação ou o alvo errado | operação só por id, candidatos em vez de palpite, destaque e desfazer; prova real em U1 |
| Duas ferramentas para a estrutura (`studio` e `group_setup`) confundem o modelo | a leitura diz a ferramenta de cada ação; se a prova real mostrar troca, juntá-las é o próximo passo |
| Catálogo maior em todo turno | teto de bytes no teste e lista só para quem usa |
| Prévia do bot e gesto da pessoa disputam a tela | a pergunta aberta fica; a outra espera |
| A 88 e a 90 mudarem operações durante esta | a tabela não compila sem a entrada nova |
| Mandar `release` pelo executor mudar a resposta de hoje | os testes atuais de `mcp_server` passam sem mudança de expectativa |

## Escolhas técnicas

| Escolha | Motivo |
| --- | --- |
| Uma ferramenta com operações, e não uma por operação | sete ferramentas novas pesariam em cada pedido; o esquema sob demanda já é o padrão de `group_setup` |
| Não absorver `group_setup` agora | ele tem leitura de texto, criação de bot e cartões próprios em uso; trocar tudo junto esconderia regressão |
| Atributo da ficha em `app_settings` | já tem desfazer, piso e níveis; um segundo caminho divergiria |
| Seleção em campo próprio, e não no texto | id não é ambíguo, não aparece na conversa e o servidor confere a visibilidade |
| Destaque por marca em memória, e não por tabela | dura segundos; o que precisa durar já está no histórico |
| Destaque só para quem pediu | os outros não pediram e não podem desfazer por ele |
| Pedido pendente num lugar só, com duas vistas | dois cartões poderiam receber respostas opostas |
| Id obrigatório nas operações | nome repetido mudaria o bot errado sem erro algum |
