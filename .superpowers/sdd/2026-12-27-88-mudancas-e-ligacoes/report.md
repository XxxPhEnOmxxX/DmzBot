# 2026-12-27-88 — relatório (RASCUNHO)

Studio S4: mudanças com consequência e ligações no mapa. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-88.md) · [spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md) · [plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-mudancas-com-consequencia-e-ligacoes.md).

Rascunho sobre `mudanca/2026-12-27-88` em 447db690a8. **Ainda não entraram:** T12b (aviso ao dono e ao leitor, pedido de retirada, `agent_link`), T12c (operações da ligação da administração no Studio, tela e e2e de leitura) e o cartão atrasado da ferramenta `studio` (em revisão, depende também da 91). Este arquivo se completa quando entrarem.

## Resultado

| Parte | O que está na branch |
| --- | --- |
| Base (T1 a T4) | `identity.db` 15; conferir dentro do gravar; desfazer uma a uma pelo que cada mudança tocou; toda mudança de estrutura pelas operações |
| Montagem (T5 a T7) | grupo novo nasce em montagem, não inicia trabalho por nenhum caminho, lista o que falta e se ativa com prévia e sim |
| Prévia e arraste (T8, T9) | ganhos e perdas nos três significados; setor dentro de setor; conceder ferramenta arrastando |
| Ligações (T10, T11) | criar, mudar, pausar, retomar e encerrar são operações com histórico; puxar a linha no mapa e “Link to…” no menu |
| Entre bots pessoais (T13, T14) | recado entregue pelo servidor, com hora e tarefa por cartão; só “avisar” e “perguntar”, nada liberado |
| Administração (T12a) | regras do servidor: quem cria, quem lê e quem age. Nenhuma rota ou tela ainda cria |
| Histórico (T15, T16) | visão Histórico com desfazer; o cartão de grupo atrasado leva à linha |
| Ferramentas sobre bot (T17) | soltar sobre um bot concede o recurso a ele; “conexão que falta” na lista do grupo |

## Testes e gate

- Cada entrega rodou o focado na VM; o placar está no corpo de cada uma e no ledger.
- **Gate completo:** @@GATE@@ (run @@RUN@@).
- **Rodada no Chrome nos três papéis e nos dois idiomas (T18):** pendente, espera a T12.

## Conferência

- Capturas lidas pelo Chefe nas entregas de tela (montagem, puxar a linha, ferramenta sobre bot e “conexão que falta”, cartão atrasado, Histórico).
- O arraste da ferramenta sobre o bot só foi capturado em 2400 px (Midnight em inglês, Daylight em português).

## Desvios

- Os nomes das operações de ligação ganharam `agent_` (`change_link` já era dos canais); spec e plano emendados.
- T17: soltar sobre um bot é `release_resource` no nó dele, não `connect_bot` (ferramenta arrastável é recurso liberado, não conexão). Spec (P10) e plano emendados.
- Setor como destino da ligação da administração: emenda na spec (ver “Para confirmar”).
- A recusa tardia do desfazer no cartão leva à visão Histórico, não mais à página dos grupos.

## Decisões de 31/12

**Do usuário**, citação literal “Todas recomendações” (preparo da 88):

| Nº | Decisão | Situação na branch |
| --- | --- | --- |
| 1 | No Histórico, o responsável do grupo tocado também vê a linha de um bot apagado, como “um bot apagado” | **não feito** (`server/studio/history.ts`: só quem fez ou `org.manage`) |
| 2 | Ligação da administração entre setores: leitor é um responsável do destino, fixado na criação | feito (T12a) |
| 3 | Soltar ferramenta sobre um bot é `release_resource` no nó dele | feito (T17) |
| 4 | “Conexão que falta” na lista do grupo, só a quem o gerencia e de bot que vê | feito (T17) |
| 5 | A prévia do mapa não oferece “pedir trabalho” entre pessoas | **não feito**; é da T12c |
| 6 | Bot antigo sem “Trabalho entre bots” não envia; a ligação diz por quê e oferece conectar | o não enviar está feito (T13); **o motivo e o “conectar” não** |
| 7 | T12c: a escolha “pedir” × “ligar pela administração” fica no cartão de prévia; sem cobertura no DESIGN.md, protótipo | T12c |

**Do Chefe, por delegação de 31/12**, citação literal “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”:

- **Cartão com o prazo do desfazer vencido:** a frase `server.org.undoLate` e o botão “Open in history” nos dois cartões (grupo e `studio`); o “Desfazer” sai.
- **T12b:** pedir a retirada é uma ação nova do bot (`ask_removal`), que só pede; “encerrar” continua recusando. Um pedido aberto por ligação, reaberto quando a administração muda a ligação. Mudança, pausa e fim feitos pelo administrador avisam os dois lados.
- **Ligação da administração pelo bot:** depois da troca de leitor, a conversa do anterior fica para ele ler, mas nada escrito nela age na ligação nem avisa o novo. O bot de um administrador corta, pausa e encerra; ampliar, assumir e retomar são recusados pelo bot e feitos no mapa. Ligações combinadas não mudam.
- **Textos de “conexão que falta”:** “{bot} is missing a connection it asked for” e “Open its card”, sem dizer qual conexão.
- **Tarefa aberta de um recado:** guarda o texto depois de apagada a conversa da caixa, com a marca de conteúdo de fora.

## Com o usuário

- Testar no ambiente funcional (estado “verificada”).
- Rever o que o Chefe decidiu por delegação, acima, e as capturas.
- **Novidades em relação ao protótipo do puxar a linha (T11):** ponto de puxar também em grupo e pessoa; os termos na prévia; o motivo sob cada destino recusado no menu; os textos de carregando, falha e sem destino; o “⋯” nas linhas da lista.
- O recado fica na caixa de entrada da pessoa; a tarefa aberta a partir dele leva o texto como título (sem o nome) e continua depois de apagada a conversa.
- O cartão “Abrir como tarefa” só aparece com `features.singleLine`, hoje desligada no ambiente: só o teste o prova.
- **Função que saiu** (entregue na 2026-12-13-14): entre bots pessoais não se pede trabalho nem se libera app, memória, arquivo ou escrita.

## Para confirmar

Decidido pelo Chefe e marcado como revisável pelo usuário:

- **Setor como destino da ligação da administração:** a leitura é dos responsáveis, como na T12a. A visão de trocas mostra os pedidos antigos a qualquer responsável atual dos dois setores, inclusive ao administrador se for um deles.
- `dmzbot team apply --activate` ativa só os grupos que a própria execução criou, em nome do `--as`.
- Cartão do bot: o que só tira desfaz direto; o que devolve acesso, só no prazo curto.

## Limites declarados

- Os destinos de “puxar a linha” custam uma prévia por nó; com centenas de bots a resposta demora.
- O histórico não mostra a ligação encerrada ao dono de uma ponta; `undoable` não confere mudanças posteriores (a prévia diz).
- Ferramentas, apps e a liberação de um recurso são um fato inteiro no desfazer: bloquear duas e desfazer a primeira recusa até a segunda ser desfeita.
- Ordem no mapa compara o vizinho anterior.
- Mensageiro e turno que parte sozinho num grupo em montagem ficam pela porta única de `startTurn`, sem e2e próprio. `deploy/e2e/run.sh` (restauração real) só roda no gate.
- “Conexão que falta”: quem gerencia por `org.manage` pode não editar o bot, e “Open its card” abre sem os pedidos (por leitura).
- T12a: o novo responsável do setor ainda vê, das conversas do anterior, estados, horas, contagens e o nome da ferramenta recusada; o antigo leitor continua com a conversa que era dele; pelo `agent_link` o bot de um administrador ainda muda, encerra e assume (a decisão de 31/12 sobre isso é da T12b).
- A tarefa aberta de um recado: a marca de fora é da conversa de origem.

## Defeitos achados

- O cartão “Abrir como tarefa” não era respondido por rota nenhuma (corrigido antes de entrar).
- A lista de ligações daria a um novo leitor o id e a data da conversa do anterior (corrigido; nunca esteve na `main`).
- O aviso “sem bot de recurso” contava bot que a pessoa não vê (corrigido).
- O botão “Add MCP server” nascia liberado e desligava no primeiro carregamento, perdendo o clique (corrigido).

## Anotado, sem conserto aqui

- **Roteiro a vigiar no gate:** `scripts/testing/control-dmz-ui.e2e.test.ts`, “saves a key on Enter”, falha igual na base com a VM carregada (4 de 4); classificado como prazo curto.
- O minimapa cobre cerca de 23 px do pé de um nó aberto em janela baixa (1280×577); rolar o nó ou arrastar o mapa resolve.
- Sete chaves antigas de ligação dizem “agente”, e a palavra de tela é “bot”: `server.links.news.invited`, `.accepted`, `.added`, `agentLinks.empty`, `agentLinks.note`, `agentLinks.writesChange`, `server.automations.linkPausedNotice`.
- No celular, o aviso de Desfazer cobre por alguns segundos o nome do primeiro grupo da lista.

## Pendências

- T12b e T12c; cartão atrasado da ferramenta `studio`; decisões 1, 5 e 6 acima.
- T18: rodada no Chrome, registro, ledger final, avisar a 99.

## Rastreabilidade

Cenários são os critérios de sucesso da spec. “Teste” cita o arquivo que o prova; nenhum foi rodado de novo para este rascunho.

| Requisito | Aceite | Tarefa | Teste | Resultado |
| --- | --- | --- | --- | --- |
| 1 | mudança de acesso, audiência ou encaminhamento no mapa tem prévia | T8, T9, T11 | `server/studio/operations.test.ts` | verde nas entregas |
| 2 | grupo novo não começa trabalho antes da ativação | T5 | `server/identity/assembling-team.e2e.test.ts` | verde na entrega (mensageiro e turno próprio sem e2e) |
| 3 | um teste por célula de “quem pode ligar o quê” | T10, T12 | `server/agent-links/policy.test.ts`, `administration.test.ts` | **parcial**: falta a T12b/c, e as células não foram conferidas uma a uma |
| 4 | permissão perdida entre a prévia e o gravar não grava nada | T2 | `server/studio/operations.test.ts` | verde na entrega |
| 5 | administrador nunca lê conversa de bot pessoal | T12a | `server/agent-links/administration.test.ts`, `server/host/agent-link-view.test.ts` | verde na entrega; e2e de leitura é da T12c |
| 6 | mudança antiga desfeita mesmo com outras depois | T3, T15 | `server/studio/touched.test.ts`, `server/identity/studio-history.e2e.test.ts` | verde nas entregas |
| 7 | todo gesto tem menu e teclado, a 390, 1024 e 1440 px | T7, T9, T11, T17 | `src/components/studio/StudioLink.dom.test.ts` e roteiros do Studio | **parcial**: a rodada da T18 confere |
