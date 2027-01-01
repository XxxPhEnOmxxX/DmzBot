# 2026-12-27-88 — relatório

Studio S4: mudanças com consequência e ligações no mapa. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-88.md) · [spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md) · [plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-mudancas-com-consequencia-e-ligacoes.md).

Conferido sobre `mudanca/2026-12-27-88` em 33d763ac1b. O cartão atrasado da ferramenta `studio` (548d9b972a) entra na integração, não nesta branch, porque depende da 91.

## Resultado

| Parte | O que está na branch |
| --- | --- |
| Base (T1 a T4) | `identity.db` 15; conferir dentro do gravar; desfazer uma a uma pelo que cada mudança tocou; toda mudança de estrutura pelas operações |
| Montagem (T5 a T7) | grupo novo nasce em montagem, não inicia trabalho por nenhum caminho, lista o que falta e se ativa com prévia e sim |
| Prévia e arraste (T8, T9) | ganhos e perdas nos três significados; setor dentro de setor; conceder ferramenta arrastando |
| Ligações (T10, T11) | criar, mudar, pausar, retomar e encerrar são operações com histórico; puxar a linha no mapa e “Link to…” no menu |
| Entre bots pessoais (T13, T14) | recado entregue pelo servidor, com hora e tarefa por cartão; só “avisar” e “perguntar”, nada liberado |
| Administração (T12a a T12c) | quem cria, quem lê e quem age; avisos aos dois lados; um lado pede a retirada (`agent_link`, `ask_removal`). Criar no mapa e mudar na janela “Ligações” (T12c): assumir, pausar, retomar, limites, encerrar, com a marca no mapa |
| Histórico (T15, T16) | visão Histórico com desfazer; o cartão de grupo atrasado leva à linha |
| Ferramentas sobre bot (T17) | soltar sobre um bot concede o recurso a ele; “conexão que falta” na lista do grupo |

## Testes e gate

- Cada entrega rodou o focado na VM; o placar está no corpo de cada uma e no ledger.
- **Gate completo:** verde em `dfa51e91e5`: as 25 partes e a conferência final passaram (01/01/2027, 15h54 UTC). Depois dele entram só documentos (run 53159736012).
- **Rodada no Chrome da janela “Ligações” (T18, 31/12, sobre 33d763ac1b):** servidor isolado, quem administra, em português, Midnight e Daylight, 1440 e 360 px: assumir (com cancelar), pausar, retomar, ampliar (com confirmação), reduzir (sem), encerrar, desfazer pelo Histórico (volta como da administração) e a marca no mapa. Sem rolagem lateral em nenhuma captura.
- **Os outros dois papéis e o inglês (T18, 31/12, sobre cd679caa9a):** quem gerencia o grupo que pede, quem gerencia o que atende (e lê) e quem só conversa, em pt-BR e inglês, 1440 e 360 px, Midnight e Daylight, numa ligação da administração ativa. Os três chegam à janela pelo menu do nó da empresa. Quem gerencia um dos grupos **vê** a ligação, os termos, “Pedidos e respostas” e “Histórico”; **não vê** “Assumir”, “Mudar limites”, “Pausar”, “Retomar” nem “Desfazer” (U4). Quem só conversa **não vê** ligação nenhuma, só “Peça ao seu agente para ligar com alguém.” e o fechar. Sem rolagem lateral.
- **Confirmação do “Assumir” numa ligação pausada à mão** (quem administra, pt-BR, 1440, dois temas): recapturada com o texto novo; depois do sim segue “Pausada” e “Retomar” a ativa.

## Conferência

- Capturas lidas pelo Chefe nas entregas de tela (montagem, puxar a linha, ferramenta sobre bot e “conexão que falta”, cartão atrasado, Histórico).
- O arraste da ferramenta sobre o bot só foi capturado em 2400 px (Midnight em inglês, Daylight em português).

## Desvios

- Os nomes das operações de ligação ganharam `agent_` (`change_link` já era dos canais); spec e plano emendados.
- T17: soltar sobre um bot é `release_resource` no nó dele, não `connect_bot` (ferramenta arrastável é recurso liberado, não conexão). Spec (P10) e plano emendados.
- Setor como destino da ligação da administração: emenda na spec (ver “Para confirmar”).
- A recusa tardia do desfazer no cartão leva à visão Histórico, não mais à página dos grupos.

## Decisões de 31/12: onde está cada uma

Conferido por leitura contra `mudanca/2026-12-27-88` em 33d763ac1b e as branches citadas; nenhum teste rodado só para esta tabela. 

**Do usuário**, citação literal “Todas recomendações” (preparo da 88, §5):

| Nº | Decisão | Onde está (código / teste) | Estado |
| --- | --- | --- | --- |
| 1 (G14) | Responsável do grupo tocado vê a linha de um bot apagado | `server/studio/history.ts` / `history.test.ts` | na branch |
| 2 (G15) | Manter: leitor da ligação setor → setor é um responsável do destino, fixado na criação | `server/agent-links/policy.ts` (`readsExchange`) / `administration.test.ts` | na branch |
| 3 (G20) | Soltar sobre um bot é `release_resource` no nó dele | T17, citado no ledger | na branch |
| 4 (G21) | “Conexão que falta” a quem gerencia o grupo | `server/studio/unconnected.ts`, `shared/group-missing.ts` | na branch |
| 5 (G22) | A prévia não oferece “pedir trabalho” entre pessoas | `src/components/studio/LinkPreview.tsx` | na branch |
| 6 (G23) | Bot sem “Trabalho entre bots” não envia | `agent-links-notes.e2e.test.ts` | na branch |
| 6 (G23) | A ligação diz o motivo e oferece “conectar” | `LinkPreview.tsx` | na branch |
| 7 (G24) | Escolha “pedir” × “ligar pela administração” | `LinkPreview.tsx` | na branch |

**Do Chefe, por delegação de 31/12**, citação literal “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”:

| Decisão | Onde está (código / teste) | Estado |
| --- | --- | --- |
| Frase do desfazer vencido e “Abrir no histórico” no cartão de grupo | `server/org-setup-requests.ts`, `ApprovalCard.tsx` / `ApprovalCard.org.dom.test.ts` | na branch |
| O mesmo no cartão da ferramenta `studio` | `server/studio/requests.ts` (6b470e9da0) | entra na integração (depende da 91) |
| Cartão atrasado não mostra “Desfazer” | `ApprovalCard.tsx` | grupo: na branch; `studio`: com o item acima |
| Cartão de `studio` cujo desfazer tira acesso: frase própria | c192e03c5d | entra na integração (depende da 91) |
| Tarefa aberta de um recado guarda o texto e leva a marca de fora | `agent-links-notes.e2e.test.ts` | na branch |
| A rodada do recado só é gasta quando a entrega acontece | `server/agent-links/note.ts` / `note.test.ts` | na branch |
| O lembrete não dispara com a ligação encerrada ou pausada | `server/host/link-notes.ts` / `link-notes.test.ts` | na branch |
| “Conexão que falta”: os textos e uma linha por bot, sem dizer qual | T17 | na branch |
| `ask_removal`, um pedido por ligação; mudança, pausa e fim avisam os dois lados | `server/agent-links/tool.ts` / `tool.test.ts` | na branch |
| Depois da troca de leitor a conversa antiga não age nem avisa o novo leitor | `LinkWork.silent`, ledger (T12b) | na branch |
| O bot de administrador não amplia, não assume nem retoma ligação da administração | `server/agent-links/tool.ts` | na branch |
| Quem responde pelo grupo que pede é avisado; sem ver, “A administração” e “uma pessoa” (os bots das pontas saem pelo nome) | `server.links.news.*` | na branch |
| Ampliar, assumir e retomar pela janela “Ligações”, com confirmação; textos | `AgentLinksList.tsx` | na branch |
| “Assumir” também quando quem lê saiu; o bot do administrador pausa, reduz e encerra as da administração | `server/agent-links/links.ts`, `tool.ts` | na branch |
| Desfazer com grupo arquivado: devolver liberação recusa; retomar ligação recusa dizendo por quê | `resource-operations.ts`, `link-operations.ts` / `resource-operations.test.ts`, `studio-history.e2e.test.ts` | na branch |

As decisões por delegação anteriores a 31/12 (`team apply --activate`, cartão do bot, quem vê cada linha do Histórico, setor como destino) estão no [ledger](ledger.md).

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
- Grupo arquivado: mudar ou retomar direto uma ligação com ponta nele continua aceito (não dá acesso a ninguém).
- Grupo arquivado: a linha de uma ligação viva com ele não aparece no Histórico, e o desfazer dela só existe pela API.
- T12a: o novo responsável do setor ainda vê, das conversas do anterior, estados, horas, contagens e o nome da ferramenta recusada; o antigo leitor continua com a conversa que era dele.
- A tarefa aberta de um recado: a marca de fora é da conversa de origem.

## Defeitos achados

- O cartão “Abrir como tarefa” não era respondido por rota nenhuma (corrigido antes de entrar).
- A lista de ligações daria a um novo leitor o id e a data da conversa do anterior (corrigido; nunca esteve na `main`).
- O aviso “sem bot de recurso” contava bot que a pessoa não vê (corrigido).
- O botão “Add MCP server” nascia liberado e desligava no primeiro carregamento, perdendo o clique (corrigido).

## Anotado, sem conserto aqui

- **Assumir uma ligação também pausada à mão — resolvido (31/12).** A confirmação dizia que o lado que pede “volta a poder mandar”, mas ela seguia pausada até “Retomar” (visto na rodada no Chrome). Agora diz “Você passa a responder por ela. Ela continua pausada até você retomar.”; “Assumir” continua sem desfazer a pausa. No caso espelho (revisão da exec-rev3), “Retomar” numa ligação que ainda pede quem assuma diz “A pausa sai, mas … só volta a mandar … depois que alguém assumir esta ligação.” Sem ninguém que possa ler (não há “Assumir”), diz que o grupo precisa antes de um responsável que possa assumi-la.
- A marca da ligação no mapa só se vê na visão “Ligações”, que é do modo avançado. No celular, a janela “Ligações” se abre pelo mapa, não pela lista.
- **Fora da frente:** a introdução da janela (`agentLinks.note`, desde a 2026-12-13-14) diz “agentes” onde a tela diz “bots”.

- **Roteiro a vigiar no gate:** `scripts/testing/control-dmz-ui.e2e.test.ts`, “saves a key on Enter”, falha igual na base com a VM carregada (4 de 4); classificado como prazo curto.
- O minimapa cobre cerca de 23 px do pé de um nó aberto em janela baixa (1280×577); rolar o nó ou arrastar o mapa resolve.
- Sete chaves antigas de ligação dizem “agente”, e a palavra de tela é “bot”: `server.links.news.invited`, `.accepted`, `.added`, `agentLinks.empty`, `agentLinks.note`, `agentLinks.writesChange`, `server.automations.linkPausedNotice`.
- A confirmação de “Assumir” (sem pausa) ainda promete que o bot volta a poder mandar quando há outra trava: sem grupo, sem coordenador ou política da instalação.
- No celular, o aviso de Desfazer cobre por alguns segundos o nome do primeiro grupo da lista.

## Pendências

- Cartão atrasado da ferramenta `studio` (548d9b972a) na integração, depois da 91.
- Gate completo, no fim.

## Rastreabilidade

Cenários são os critérios de sucesso da spec. “Teste” cita o arquivo que o prova; nenhum foi rodado de novo para este rascunho.

| Requisito | Aceite | Tarefa | Teste | Resultado |
| --- | --- | --- | --- | --- |
| 1 | mudança de acesso, audiência ou encaminhamento no mapa tem prévia | T8, T9, T11 | `server/studio/operations.test.ts` | verde nas entregas |
| 2 | grupo novo não começa trabalho antes da ativação | T5 | `server/identity/assembling-team.e2e.test.ts` | verde na entrega (mensageiro e turno próprio sem e2e) |
| 3 | um teste por célula de “quem pode ligar o quê” | T10, T12 | `server/agent-links/policy.test.ts`, `administration.test.ts` | verde nas entregas; as células não foram conferidas uma a uma |
| 4 | permissão perdida entre a prévia e o gravar não grava nada | T2 | `server/studio/operations.test.ts` | verde na entrega |
| 5 | administrador nunca lê conversa de bot pessoal | T12a | `server/agent-links/administration.test.ts`, `server/host/agent-link-view.test.ts` | verde na entrega; leitura em `server/identity/studio-links.e2e.test.ts` |
| 6 | mudança antiga desfeita mesmo com outras depois | T3, T15 | `server/studio/touched.test.ts`, `server/identity/studio-history.e2e.test.ts` | verde nas entregas |
| 7 | todo gesto tem menu e teclado, a 390, 1024 e 1440 px | T7, T9, T11, T17 | `src/components/studio/StudioLink.dom.test.ts` e roteiros do Studio | **parcial**: a rodada da T18 confere |
