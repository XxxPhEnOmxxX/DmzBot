# Ledger — 2026-12-27-91

[Registro](../../../docs/changes/registro/2026-12-27-91.md) · [Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md)

```text
Mudança: 2026-12-27-91
Responsável: exec-91; server/studio/{bot-tools,bot-look,thread-readers}.ts e, passo a passo, os arquivos que o plano marca
Base: 2026-12-29, dev/2026-12-29-exec-91-inicio, sobre e9ea98a357
Autorização: plano aprovado pelo Chefe em 2026-12-28; goal de 2026-12-29; commits locais apenas
Progresso: T1 e T2 escritas
Evidência: 314 testes de server/studio e das duas famílias de mensageiro verdes em 2026-12-29; typecheck inteiro não rodado (vai na ponta)
Bloqueios: T13 espera a T15 da 88; T14 aguarda a prova do usuário (U1); T8 e T10 pedem aprovação visual do usuário
Próxima ação: juntar a origin/main e dizer ao Chefe os arquivos da T3 antes de escrevê-la
```

## Execução (2026-12-29)

**T1, tabela.** Vermelho lido: módulo inexistente. Diferenças do plano:

- `set_reach` está como `app_settings`, não `group_setup`: é por ela que o bot já a muda (`server/host/org-setup-host.ts`), e o esquema de `group_setup` a recusa de propósito.
- `action` e `only` do plano: só `only` ficou no tipo, e ninguém o usa até a T12. A ação de `mcp_server` se lê no nome da operação.
- A recusa de operação repetida já existia. O nome da família entrou, porque a chave da tabela precisa dele.
- Pendentes, numa lista que só encolhe: as quatro da T3 e as duas da T11.

**T2, leitura.** Vermelho lido junto com o código da T1: os testes foram escritos antes do código, mas a primeira execução deles já foi com ele. A prova é a retirada de cada barreira.

- `sharedViewer`, além do plano: a mudança é ensaiada por quem pede, vendo só os bots que todos os leitores veem. É o que recusa o efeito que alguém não vê (T3).
- **Bot que opera outro,** aceito pelo Chefe em 2026-12-29: restringe; conta também quem lê a conversa do bot operador, pela ADR 0034. Na prática, quem vê esse bot. Contar alguém não lhe abre a conversa: só tira da resposta. Dois testes fixam: um leitor a mais nunca acrescenta nada, e o nome de setor que ele não vê não sai.
- Estado, aviso e origem de um nó só saem quando são os mesmos para todos os leitores.

## Levantamento, spec e plano (2026-12-28)

Lido no código, sem executar nada: nenhum teste de produto, typecheck, lint ou servidor, por ordem da tarefa.

- **O executor já aceita o bot** (`apply(..., { via: "bot", botId })`), mas `pause`, `set_bot_app`, `set_bot_skill`, `set_bot_servers`, `release_resource` e `withdraw_resource` declaram só a tela.
- **`mcp_server` já libera a setor,** com `group:` nos nomes (`server/routes/internal-mcp-release.ts`), por um caminho que não passa pelo executor.
- **A barra manda só nomes,** no próprio texto (`StudioComposer.tsx`, `studio.talk.aboutText`).
- **O aviso com desfazer é local à tela** (`use-studio-changes.ts`): mudança feita por bot só atualiza o mapa.
- **Operador fica fora da conversa.** A spec da 82, aprovada pelo usuário, diz que “nenhuma ferramenta concede”, e a rota repete. Uma primeira versão desta spec o incluía; foi corrigida.
- **A 88 tem spec e plano, sem código na `main`.** T4, T10 e T13 daqui estão bloqueadas por ela.

## Revisão do Chefe (2026-12-28)

Devolvida com dez achados, todos corrigidos. Decisões dele: P1 só reduz; P2 no executor; P3 como recomendada; P4, repasse só lê e só restringe.

**Conferido no código na correção:**

- Pausar bot pede `server.manage`; desbloquear app ou servidor pede também `connectors.manage`, salvo no próprio DmzBot (`bot-floor.ts`).
- **Conteúdo de fora:** a porta de `held-actions.ts` já segura `app_settings` e `mcp_server`, com `withdraw` (classe “Dar acesso”). Só `team-setup-requests` está como `OWN` e, em `internal-org.ts`, não consulta a marca: é `group_setup` que aplica na hora.
- **Erros da primeira versão que a revisão não citou:** pausar, bloquear, liberar e retirar são `alone`, então “três bots” são três mudanças; e retirar recurso pede sim no executor, mas não em `mcp_server`.
- **Envio em seu nome, pesquisa paga e “sempre permitido”** passam a só restringir pela conversa, pelo mesmo motivo da P1.

**Aviso à 88 e à 96:** `change_group` e `activate_group` já são operações de grupo de mensageiro (`server/messengers/group-operations.ts`). O executor escolhe a família só pelo nome. A família ainda não está montada.

**A conferir na execução:** se a 88 entregou `activate_group` e `set_reach` pela conversa (T1).

**Pergunta aberta:** U1, ao usuário (hora da prova com modelo real).

## Aprovação (2026-12-28)

Spec e plano aprovados pelo Chefe, com a U1 pendente do usuário. A T3 precisa chamar de verdade as três rotas em conversa marcada: a conclusão de que só `group_setup` muda veio de leitura.
- **T2 fechada (2026-12-29), sobre a main junta:** seis provas de retirada, cada uma derrubou o seu teste (`zz-mut-*` em cópia, apagada); `server/studio` e as famílias de mensageiro, 316 testes verdes; catracas de camada, tamanho, escrita e leitura e os cinco do preflight, 365 verdes; oxlint limpo.
- **T3, vermelho lido:** `Cannot find module './requests.ts'`, e quatro testes do executor recusados com `wrong-path`.
- **T3, dono do bot:** cruzar as permissões da pessoa e do dono não bastaria, porque quem responde pelo bot e quem gerencia o setor se conferem pela pessoa. O executor planeja a mesma operação com o dono, sem gravar, no instante em que grava a da pessoa. Bot sem dono recusa, como em `turn-authority.ts`.
- **T3, desfazer do recibo:** depois de 60 s, o que devolve acesso pede a prévia; a linha manda ao Studio, e não à página dos grupos.
- **Nome:** a operação da 88 que ativa setor é `activate_unit`. Quem entrar depois põe a linha na tabela.
- **T3, duas pessoas no mesmo turno:** o turno não tem ator, logo conta como de ninguém e é recusado. É mais estrito que o “conta como repasse” do plano.
- **T3, `callId`:** vira hash da geração do turno, do número e do corpo. O motor pode recomeçar a contagem dentro do turno, e o mesmo número com outro pedido não é repetição.
- **T3, vermelho da rota e da origem:** lido pelos tipos (`internal-studio.ts` e `beganBy` inexistentes); o de `group_setup` em conversa marcada, pelo teste (`expected … applied: false`). A rodada própria dos três foi cancelada na fila, porque o código entrou antes da vaga.
- **Para a T4:** `connectors.manage` ao devolver um app ou servidor (`heldToFloor`) só é conferido ao salvar. Não aparece na prévia nem na conferência do dono.
- **T3, defeito achado pelo servidor isolado:** pausar ou bloquear pela conversa dava 500. A pessoa que age por um bot não tem sessão, e a auditoria lia `session.label`. Ela agora leva o nome da pessoa (`studio-host.ts`). Os testes de unidade não o viam.
- **T3, provas de retirada (12):** nove derrubaram o seu teste. Das três que passaram: a prévia pelo dono repetia o que o executor confere ao gravar, e saiu; a marca de fora na prévia é segunda barreira, provada retirando as duas; a visão comum dos leitores não tinha teste, e ganhou um.
- **T3, servidor isolado:** `studio-tool` 4 de 4 e `studio-tool-origins` 3 de 3. O segundo chama de verdade `team-setup-requests`, `app-settings`, `mcp-servers` com `withdraw` e `studio` em conversa marcada: nada muda antes do sim.
- **T3, as duas provas repetidas:** cada uma derrubou o seu teste. Nenhuma barreira da T3 no servidor está sem teste.
- **T3, falta para fechar:** a 2026-12-29-04 na main; refazer sobre ela a linha de `internal-route-permissions.ts`, conferir o limite do bot na rota, com prova de retirada; catálogo, goldens, bytes, `action-class`, `activity`, `PENDING`.
- **T3, conferência do commit 7cb09f0074:** duas catracas caíram e foram corrigidas no commit da T5: o endereço montado no motor era lido como outra rota (`studiox`), e faltava listar os testes novos em `scripts/ci-scope.mjs`. O resto passou; `studio-tool*` 7 de 7.
- **T5, vermelho lido:** os dois módulos inexistentes, a fila sem o bloco, a edição sem a seleção.
- **T5, só os ids que a pessoa vê são guardados.** O plano mandava descartar na leitura; descartar já no envio dá a mesma resposta e não deixa id alheio no registro.
- **T5, leitura imediata:** a fila resolve no instante de rodar, sem espera, para nada entrar no meio. Por isso a leitura não traz os apps, que vêm de fora: item de app na seleção é ignorado. Servidor, skill e os demais itens entram.
- **T5, aviso ao vivo:** o quadro da mensagem sai sem ids e sem etiquetas; elas vêm na resposta do envio, na página da conversa, na reação e na exportação. A T6 precisa manter as do envio e pedir as da leitura inicial (`/api/bots`), que vem sem elas.
- **T5, vazamento achado na própria revisão:** a exportação em JSON e a resposta da reação devolviam os ids crus.
- **T3 fechada sobre a 2026-12-29-04 (2026-12-29).** `GET` e `POST studio` entraram em `ROUTE_USES` como `tools("studio")`: com a ferramenta desligada ou fora da seleção do bot, a rota recusa com `bot_limit`.
- **T3, quem recebe (P3):** uma chave própria, `DMZ_STUDIO`, e só em modo servidor, para o bot principal de cada pessoa. Quem já tinha `group_setup` é sempre um bot principal, então a regra cobre os dois. A lista não é barreira: quem pode o quê se confere em cada chamada.
- **T3, custo medido:** 302 bytes a mais na lista. Os goldens ganharam dois perfis novos; nenhum dos existentes mudou.
- **T3, `callId`:** o número que o Claude Code manda em `_meta`, ou o `id` do pedido.
- **T3, classe da ação:** consultar é leitura; mandar operação é escrita. Sem isso, a consulta contaria como mudança.
- **T5 num ramo próprio** (`dev/2026-12-29-exec-91-t5`), para a ponta levar só a entrega A.
- **Main com a 89 junta (2026-12-29):** a família `connections` ganhou nome e linha na tabela. Pela spec da 89, `connect_bot` e `disconnect_bot` vêm pela conversa em `app_settings`, mas hoje só aceitam a tela: ficam em `PENDING`, e a ferramenta `studio` não as anuncia. Quem abrir o caminho do bot tira as duas da lista.
- **T3, provas de retirada do catálogo e da rota (7):** seis derrubaram o seu teste. A sétima, “só em modo servidor”, passou porque o caso usava um bot sem poder nenhum; o teste passou a usar o bot principal com todos, e agora cai.
- **Main com a 88, a 96 e a 97 junta (2026-12-29):** `activate_unit` entrou na tabela como `group_setup`; as operações de grupo de mensageiro levam os nomes novos da 96 e seguem só na tela. Em conversa de grupo de mensageiro a rota `studio` fica fechada pela cerca da 97, sem linha própria. A marca de `activity.tool.team.studio` saiu de `source-hashes.json`: chave nova não leva marca.
- **Ponta o91a vermelha (run 52529571878), consertada em 2026-12-29:** (1) a 99 trouxe as famílias `event-channels` e `triggers` sem `name`; ganharam nome e linha na tabela, só na tela. O `tsc` não roda na VM, e nenhum focado importava essas famílias na tabela. (2) `GET` e `POST studio` entraram em `GROUP_ROUTES` como fechadas, por decisão do Chefe; com elas abertas, três testes caem.
- **T5, vazamento achado pelo e2e (2026-12-29):** a página sem limite (`GET /api/bots` e a leitura de uma conversa sem `?messages=`) devolvia as mensagens cruas, com os ids da seleção. A `messagePage` agora os tira nos dois casos; vermelho lido no teste de unidade.
- **T6 (2026-12-29):** vermelho lido (11 testes em 5 arquivos). `about` passa a levar o lugar; `placeOf` abre a família no bot dela e nos itens. Além do plano: `GET /api/bots` etiqueta as mensagens do bot principal (sem isso a etiqueta sumia ao recarregar), e o cliente mantém os `studioNodes` quando o quadro ou o remendo vêm sem eles. Mensagem na fila só mostra a etiqueta depois de recarregar. A checagem de “pare” por causa do prefixo saiu com o prefixo. Conferência visual em Midnight e Daylight da etiqueta: pendente.
- **T6, quem lê a etiqueta (2026-12-29):** o registro guarda só ids, e cada resposta resolve o nome na leitura de quem pede. Caso novo no servidor isolado: quem perde o acesso ao bot deixa de receber o nome na página, no estado, na exportação e na reação. Retirado o filtro de visibilidade, o caso cai. Uma aba já aberta mantém a etiqueta que recebeu até recarregar. Capturas em Midnight e Daylight (1100 e 390 px) feitas: em 390 px o nome longo é cortado em uma linha, como as notas vizinhas, e o segundo nome não aparece.
- **T7 (2026-12-29):** vermelho lido (módulos ausentes, rota inexistente, quadro indo a script). A marca nasce no executor, só pelo caminho do bot (`markingApply`); hoje quem passa por ali é a ferramenta `studio`. Os cartões aplicados na hora ficam na T9. Provas por retirada (5): quadro sem destinatário, marca de outra pessoa, nó oculto na resposta, quadro a script e marca de mudança da tela; a primeira passou na primeira versão do e2e, que conferia antes de o quadro poder chegar, e o teste foi corrigido. Para a T8: `/api/studio/changes/:id/undo` não marca o cartão da conversa como desfeito; “desfazer no mapa marca o cartão” pede servidor.
- **T8 (2026-12-29):** vermelho lido em três rodadas (módulos, depois a página). “Várias mudanças do mesmo turno”: a marca não diz o turno; o aviso junta as marcas enquanto ele está na tela. O aviso espera quando há pergunta ou aviso do próprio mapa. Sem a frase do que mudou (“pausado”): a marca traz só ids. “Ver no mapa” mostrou um defeito que já existia em `use-tree-keys`: o foco da chegada voltava à parada anterior; corrigido ali, o que vale também para a busca. Falta: o recibo da conversa aparecer desfeito quando se desfaz no mapa (gancho em `server/studio/requests.ts`, arquivo da T4), e as capturas.
- **T9 (2026-12-29):** vermelho lido (módulo ausente; as cinco origens sem aviso). As origens dizem `noteCard`, e a marca é feita por quem observa (`server/studio/card-marks.ts`), ligado em `studio-tool-host.ts`: `server/index.ts` não mudou. Quem pediu vem de `turnActors.latestTurn`: rotina, demanda despertada e turno de ninguém não marcam. A marca do cartão é desfeita pelo recibo (`{ threadId, requestId }`, sem `change`), e desfazer um cartão na conversa tira só o aviso dele. `org-setup` leva os nós das operações, e não só bots. Do `app_settings` marca o que nomeia bot; o resto não. Das habilidades, só a troca aplicada na hora (`skill-switch-host`), como no plano.
- **T8, mudança sem nó visível (2026-12-30, decisão do Chefe):** o protótipo tinha o aviso “algo que você não vê” (`destaque-hidden`), e a spec não define esse estado; ele saiu. Marca sem nó visível não gera aviso, contorno, contagem nem desfazer no mapa; o cartão da conversa segue com o desfazer. A rota continua respondendo a quem pediu com `nodes: []` e o id da mudança dela, sem nome, tipo nem id de nó (`server/routes/studio.test.ts`). O aviso de uma mudança só espera o nó chegar à leitura para dizer o nome.
- **T4 (exec-91b, SHA 8a789d9286, linha ditada pelo Chefe):** o que pede sim abre cartão `studioRequest`, respondido só por quem pediu; no sim tudo é conferido de novo. `opens` (piso e `connectors.manage`) passa a ser perguntado na prévia em via bot, para valer ao dono. Cartão aceito sem Desfazer (histórico desfaz). T10: a forma do pedido pendente está em `server/studio/requests.ts` (`answer`).
- **T9, desfazer no mapa marca o cartão (2026-12-30):** o recibo nasce depois da marca, e `carded` (em `requests.ts`) entrega à marca o fio e o pedido; o desfazer pela marca passa pela rota do cartão.
- **T9, a palavra da marca (2026-12-30, decisão do Chefe: o protótipo vale):** “Mudou agora” fica dentro do cartão do nó, numa linha própria embaixo, e não sobre a moldura.
- **T8 sobre os nós que abrem no lugar (2026-12-30):** junção com a 87 em `StudioList`, `StudioPage` e `StudioTreeView`, com os dois lados. “Ver no mapa” fecha antes o histórico e a visão de trabalho, que tomam o lugar do mapa; a linha de canal da lista também leva a marca.
- **Decisões 9, 10 e 12 (2026-12-31, decisão do Chefe por delegação de 31/12:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): o Chefe libera a marca pelas capturas; fica sem o aviso do que a pessoa não vê; a palavra fica dentro do nó e desfazer no mapa marca o cartão. A 11 (frase e pedido na marca) e a 13 (Desfazer no cartão aceito e etiqueta em linhas) vão em entregas próprias, depois desta.
- **T13 (2026-12-31):** vermelho lido (11 testes de `requests.test.ts`). `look: "changes"` é a leitura da visão Histórico da pessoa, cortada ao que todo leitor do fio lê com o mesmo texto; `{ op: "undo", change }` vai sozinha, só no turno da própria pessoa. Desfaz pelo bot só o que ele faz pelo próprio caminho: canal, conexões, ligações e, até a T11a, liberação de recurso ficam no Studio. Sim sempre que devolve ou tira acesso, também para o autor, e o dono do bot é conferido na prévia e ao gravar. Em fio com mais leitores, recusa o que cita nó que um deles não vê e o que mostraria texto inteiro. Desfazer pela conversa não acende destaque no mapa. O catálogo da ferramenta não mudou (sem goldens). Provas por retirada no executor (4): caminho do bot, dono na prévia, dono ao gravar, sim do próprio autor. Na conversa (8): o que a pessoa lê no Histórico, a interseção dos leitores, canal, nó citado fora, nome na recusa, sim de quem dá ou tira acesso, turno próprio, texto inteiro.
- **Respostas do usuário (31/12, ~00:05 UTC):** "Todas recomendações" às decisões em aberto e "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"; nada muda na T13.
- **T13, revisão (2026-12-31, exec-rev: 1 conserto):** o cartão confirmado passa a dizer o que o desfazer não repôs. **Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): também os anotados 2 (a palavra “changes” só é comando quando quem pede não vê bot nem setor com esse nome) e 3 (com mais leitores, a lista volta páginas até encher). Vermelho lido nos três. O 4 (prévia nova trocada no cartão não repassa por `hidden`/`shown` na janela entre a prévia e a gravação) fica anotado.
- **T13, ajustes (2026-12-31, decisão do Chefe por delegação de 31/12:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): “changes” é nome quando todo leitor vê o bot ou o setor (bot escondido dos outros: em fio com outro leitor a busca devolve vazio, também por id; só o acha por id quem o vê, em fio em que todos o veem); a lista para em 10 páginas e diz que há mais. Vermelho lido nos dois. Fica anotado: com mais leitores, `more` pode ser verdadeiro sem haver mais mudança que todos leiam.
- **Decisões 9 e 11 e o texto do aviso (2026-12-31, decisão do Chefe por delegação de 31/12:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”):
  - 9: a marca está liberada, com três ajustes: o contorno do nó aberto abraça o cartão, com a palavra dentro e junto dele; o aviso não cobre o título do cartão aberto; “Mudou agora, dentro” alinhada ao texto do nó, com respiro embaixo.
  - 11, um pedido com uma mudança: o aviso diz só as linhas do Histórico, lidas na hora com o que a pessoa vê; com duas ou mais, segue a contagem.
  - 11, cartão aplicado na hora sem linha no Histórico: segue “Seu DmzBot mudou {nome}.”.
  - 11, outro pedido com o aviso na tela: o novo toma o lugar do aviso e dos contornos; o anterior segue desfazível na conversa.
  - A marca guarda só ids (turno e mudança); a frase é montada na rota `GET /api/studio/marks/:id`.
- **Anotação 2 da revisora (2026-12-31, texto aprovado pelo Chefe por delegação de 31/12):** “{done} de {total} desfeitas. O restante não se desfaz por aqui.” / “{done} of {total} undone. The rest can't be undone from here.”.
- **11 e anotações 1 a 3 (2026-12-31):** a marca guarda o turno e a mudança; a rota devolve as linhas do Histórico de quem pede (retirado o filtro de leitura, o teste cai). O aviso junta só o mesmo pedido; a marca que chega durante o desfazer fica. A pessoa da marca de cartão vem do turno da chamada em curso (`studio/call-turn.ts`, gravado pelo portão interno), nunca do último turno da conversa; automação, também sem item conhecido, não marca.
- **Ajustes da marca (decisão 9, 2026-12-31):** a palavra começa onde começa o texto do nó, lido do nó desenhado, com respiro embaixo. O contorno do nó aberto no lugar e o afastamento do aviso no “Ver no mapa” esperam o SHA da exec-90a, dona de `OpenNode`, `use-tree-keys` e `StudioPage`; a função `clearOfNotice` (`ChangeMark.tsx`) está pronta e testada, sem chamada.
- **Decisão 13 (2026-12-31):** o cartão de studio respondido com sim, quando a mudança se desfaz, vira a linha do aplicado na hora, com “Desfazer” (textos já existentes). O desfazer é o do recibo: só quem pediu, tudo conferido de novo, mudança que já não bate é recusada, e o que pede sim para voltar manda ao Studio. O desfazer pelo mapa marca esse cartão. A etiqueta da seleção quebra em linhas. Retiradas: sem “quem pediu” caem 2 casos de `requests.test.ts`; sem a condição da conversa em `card-marks.ts` cai 1. Anotações 1 e 2 da revisão da frase consertadas; a 3 (`clearOfNotice`) espera o nó aberto.
- **T11a PARCIAL (2026-12-31):** liberar e retirar recurso pela conversa passam pelo executor. **Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): aceita exigir `connectors.manage` (5); “retirar de todos” é uma retirada por nó, igual à da tela (6); o cartão de “sim quando atinge várias pessoas ou bots” vai em entrega própria junto da T12, com emenda da spec (4); com nó que quem pede não vê, a resposta diz o que foi retirado e a linha `server.studio.impact.hidden`, sem nomear nem contar. Turno sem pessoa retira direto, como na main. Desfazer pela conversa o que foi retirado pede o sim.
- **T10, protótipo liberado (2026-12-31, decisão do Chefe por delegação do usuário de 31/12:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”), capturas em `orquestracao/capturas-91-t10-proto/`: mesmo desenho para studio, group_setup e release; com a prévia sem carregar, o painel diz que nada foi mudado e o nó fantasma não aparece; no celular o nó fica visível acima da folha. A frase “Concedido: vem do grupo…” é texto comum do `PreviewBody` e fica como está.
- **T10, servidor, parte 1 (pedidos da ferramenta studio): PARCIAL.** `GET /api/studio/asks`. **Desvio do plano (decisão do Chefe por delegação de 31/12,** mesma citação): não há `POST /api/studio/asks/:id`; o mapa responde pela rota de resposta de cartão da conversa, sem `mark` (prévia que mudou troca o cartão). Barreiras provadas por retirada: dono do pedido, leitura da conversa, prévia com parte escondida. Faltam `group_setup` e o `release` do `mcp_server`.
- **Decisão 7 (2026-12-31): defeito de permissão achado na main, consertado.** O “montar equipe” ligava servidor MCP num bot sem `connectors.manage`, sem cartão (inclusive em Ask) e pelo sim do cartão. **Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): vale a regra da tela (`heldToFloor`) sobre quem pediu o turno e sobre quem responde; turno sem pessoa não amplia; servidor não liberado ao bot não entra na lista; desfazer que devolve servidores ou conexões também pede `connectors.manage`, mesmo de quem estreitou. Diferença para a tela: lá, quem acabou de estreitar pode voltar sem a permissão (possível ajuste).
- **Frase do “retirar de todos” (2026-12-31, decisão do Chefe por delegação de 31/12:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): no lugar de `server.studio.impact.hidden`, que dizia o contrário do que acontece, a chave própria `server.studio.resource.unseenKeeps` (“Outros bots, que você não pode ver, podem continuar com ele.”). Só sai quando um bot ou grupo que existe fica com o recurso; concessão órfã não conta.
- **Contorno do nó aberto e “Ver no mapa” (2026-12-31, sobre a 90):** o nó aberto no lugar desenha o contorno no próprio cartão, com a palavra no cabeçalho junto do título, e não um segundo contorno na caixa do nó fechado. “Ver no mapa” chama `clearOfNotice` depois que o mapa pousa: cartão aberto não fica sob o aviso. Fecha a anotação 3 da revisão da frase.
- 2026-12-31, anotado 2 da revisão da decisão 13: o cartão aceito passa a “Desfeito” por qualquer caminho (identity.db 21, `org_changes.origin`). Decisão do Chefe por delegação de 31/12.
