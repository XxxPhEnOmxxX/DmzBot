# Ledger — 2026-12-27-88

[Registro](../../../docs/changes/registro/2026-12-27-88.md) · [Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md)

## Levantamento e spec (2026-12-28)

Lido no código, sem executar nada: nenhum teste, typecheck, lint ou servidor, por ordem da tarefa.

- **Conversa da ligação é de quem a concedeu.** `turn.ts` a abre com a chave de `grantedBy`, e `view.ts` mostra a conversa a `grantedBy`. Gravar ali o administrador lhe daria a conversa do bot pessoal de outro. A spec separa quem fez de quem lê.
- **Desfazer hoje compara a versão inteira da estrutura** (`apply.ts`): qualquer mudança depois o impede. A conferência de permissão do desfazer acontece antes do gravar.
- **O histórico tem buracos.** `/api/org` (`server/routes/org.ts`), importação (`org-setup-host.ts`) e restauração (`team-backup-structure.ts`) mudam a estrutura sem `org_changes`.
- **A pausa vive num arquivo** (`paused-bots.json`), fora da transação que cria o grupo. Por isso a marca “em montagem” fica no `identity.db`.
- **Perda de ligação ao mover** sai como “concedido” em `impact.ts`; pela Q11 é encaminhamento.
- **Entre pessoas, a web não faz nada hoje** (`webActions`), e o ajuste “ninguém” pausa as ligações existentes.

**Perguntas:** 11 ao Chefe. Decididas por ele em 2026-12-28, pela recomendação: P7 a P11. Levadas ao usuário: U1 a U6; a U5 foi dividida em liberar (a) e perguntar ou pedir trabalho (b).

## Revisão do Chefe (2026-12-28)

Spec aprovada no que não aguarda o usuário.

- **Confirmado:** um lembrete só, na hora que vem no recado; turno sem pessoa não ativa equipe; a ligação da administração pausa se quem a criou perde a permissão, e outro administrador a assume; “as pessoas de um grupo” pedindo a uma pessoa entram no par da U5 (o Chefe diz isso ao usuário); aumento de escopo do histórico.
- **Ajustado:** importação e backup de equipe nascem em montagem, e a restauração do servidor inteiro não muda o estado; apagar a conversa ou o contato apaga o recado.
- **Conferido, texto da recusa:** `server.botHeldGroup` diz hoje o bot, o grupo e quem retoma. “Em montagem” contaria a mais que a equipe nunca foi ativada. Fica só para quem gerencia; `text()` e `handoff()` (`server/host/bot-holds.ts`) não recebem a pessoa hoje, então, sem ela, vale o texto da pausa.
- **Achado:** a linha da caixa de entrada (`person-inbox.json`) guarda um trecho do texto. Apagar o recado precisa alcançá-la.

## Plano (2026-12-28)

Aprovado pelo Chefe no que não aguarda o usuário. Nenhum código começado: espera vaga na VM para a Entrega A.

## Respostas do usuário (2026-12-28, relatadas pelo Chefe)

- **U1 a U4, U5a e U6:** pela recomendação da spec.
- **U5b, diferente da spec:** fica “perguntar” entre bots pessoais, com a resposta voltando a quem perguntou, e sai só “pedir trabalho”. Foi a recomendação que o Chefe levou.
- **Consequência:** a ligação nasce com “avisar” e pode ganhar “perguntar”; a resposta é conteúdo de fora para quem perguntou; “só a confirmação de entrega” (Q17c) vale para o recado. Mudaram a U5, a tabela de quem pode, a T14 e os itens da ADR. O aceite da ADR está liberado.
- **Ruling: T13 e T14 na mesma entrega,** para as duas formas mudarem de uma vez.

## Código

- **T2 (2026-12-28).** Vermelho lido: 11 testes. Verde nas quatro famílias do Studio e nas duas dos mensageiros.
  - **Quem pede é relido** depois da última espera (`asNow`): fica o que o pedido trouxe e o perfil ainda dá. Conta desativada recusa.
  - **Achado e corrigido:** criar um grupo e mover um bot para ele na mesma chamada nunca aceitava o sim. O aviso “sem bot de recurso” levava o id do grupo novo, outro a cada ensaio, e a marca mudava.
  - **Colisão de nomes:** o executor acha a família só pelo nome da operação, e `org_changes` guarda só esse nome. Duas famílias com o mesmo nome agora impedem o servidor de montar o executor. `server/messengers/group-operations.ts`, ainda sem ligação, declara `change_group`, que já é a do setor: precisa de outro nome antes de ser ligada. A ativação de setor será `activate_unit`.
  - **Fica como está:** `resume_link_starts` e `release_starts` escrevem depois da transação, no mesmo passo e sem espera; se essa escrita falhar, sobra a linha no histórico, e repetir funciona.
- **T1 (2026-12-28).** `identity.db` 15: `org_units.assembling`, `agent_links.origin`, `made_by` e `reader_id`, `org_changes.touched`. Vermelho lido: 19 testes. Nada ainda grava os campos novos: T3 (`touched`), T5 (`assembling`) e T12 (ligação da administração).
  - **Mais fechado que o plano:** o plano dizia que ligação sem `readerId` é lida por `grantedBy`. Isso vale só para a combinada; a da administração sem leitor não é lida por ninguém.
- **T3 (2026-12-28).** Vermelho lido: 12 testes. Cada operação declara o que toca (`touches`, obrigatório no tipo) e cada família diz o valor de agora (`valueOf`); `org_changes.touched` guarda o que a mudança deixou. A comparação da versão da estrutura saiu, na tela e no cartão.
  - **Prazo do autor:** o próprio autor, em até 60 s, desfaz direto. Depois disso, ou sendo de outra pessoa, vale a prévia com o sim quando dá ou tira acesso. `back` agora vem do executor e só vale nesse prazo.
  - **Achado e corrigido:** desfazer um nome devolvia também rótulo, nível e lugar do grupo. Sem a trava da versão, apagaria mudanças feitas no meio. Agora volta só o campo que mudou.
  - **Muda:** texto de skill ou mandato desligado por outra pessoa podia só ser recusado; agora quem pode fazê-lo direto vê o texto na prévia e dá o sim.
  - **Muda:** o cartão de um pedido que não mudou nada (já era assim) não oferece mais Desfazer.
  - **Limite:** ferramentas e apps de um bot, e a liberação de um recurso, são um fato inteiro. Bloquear duas ferramentas no mesmo bot e desfazer a primeira recusa, até a segunda ser desfeita. É o que já valia, e o plano dá uma chave por recurso.
  - **Limite:** ordem no mapa compara o vizinho anterior; pôr outro item entre os dois recusa o desfazer.
  - **Cartão do bot (2026-12-29):** decisão do Chefe, por delegação: o que só tira segue direto; o que devolve acesso, só em 60 s. Emenda na spec. A tela do cartão trocava a frase do servidor por uma genérica; no cartão dos grupos agora mostra a do servidor.
  - **A junção da T3 falhou (2026-12-29):** `POST /api/studio/changes/:id/preview` não tinha linha em `route-permissions.ts`. O lote de ponta levava os `*.guard.test.ts` e não as catracas de `scripts/testing`; agora leva as duas.
  - **Recusa única:** quem não pode desfazer a mudança de outra pessoa recebe o mesmo que num id inexistente, viva, velha, desfeita ou sem desfazer. A permissão é conferida antes do estado; a política de canais comparava o estado antes e foi invertida.
  - **Motivo certo a quem pode (2026-12-29, pedido do Chefe):** `OrgError` e `LayoutError` levam `gone` quando a permissão passou e só o destino falta; o desfazer responde 409 `gone`. Um grupo arquivado não tem responsável: para o responsável que não é o autor, vale o 404. Quem tem `bots.manage` ou `org.manage`, conforme a mudança, lê o motivo.
- **T4 — toda mudança de estrutura pelas operações (2026-12-29):** `server/studio/structure-writes.ts` é a porta sem prévia: rotas antigas, alcance, bot novo em grupo, template e backup de equipe. Uma linha por ato, na mesma transação.
  - Ordem de 403 e 404 das rotas mantida; grupo só por id nelas. Diferença de borda: quem tem só `org.manage`, num grupo que já tem responsável, recebe 404 (era 403) ao pôr uma pessoa que não existe.
  - `set_reach` pela tela e pela ferramenta de ajustes (`via: bot`, sem o id do bot); o plano de um bot não o aceita.
  - Template: o grupo nasce junto com os bots; `drop` saiu, porque a falha não deixa grupo. Antes ficava um grupo arquivado.
  - `born` (bots criados no mesmo ato) e `as` (nome do grupo novo dentro da lista) só o servidor escreve.
  - Backup de 400 grupos e 400 bots: 12 a 13 s. O anterior, 6,6 s sem gravar os bots, que sozinhos levam 4,6 s. A leitura da estrutura em transação agora vale até a próxima escrita.
  - O papel anterior de uma pessoa vinha da visão de quem pede, e quem não via a lista gravava o desfazer errado; agora vem da estrutura.
- **T5 — marca, efeito e ativação (2026-12-29).** Vermelho lido antes do código nas unidades; a prova no servidor real veio depois dele. A marca nasce no `INSERT` do grupo e segura a árvore em `held`.
  - **Quem inicia trabalho e onde pergunta** (`server/index.ts`): mensagem na web, mensageiro, API do bot, turno que o servidor começa sozinho e reenvio passam por `startTurn`, que usa `text`; repasse, por `handoff`; rotina, webhook e gatilho de app, por `pausedText`/`held` da fila; canal de entrada, por `botState`/`botPaused`; sala, por `held` antes de escolher quem fala; demanda, por `held` do relógio e da distribuição; motor aberto antes da hora, memória e retomada depois de limite, por `held`/`text`. Nenhum lê a marca direto.
  - **Provado no servidor real:** web, sala, rotina, webhook, API do bot, repasse, canal e demanda (`server/identity/assembling-team.e2e.test.ts`). Mensageiro e turno que parte sozinho ficam pela porta única de `startTurn`, sem e2e próprio.
  - **Quem lê “em montagem”:** a mensagem na web, a resposta da sala e a pergunta de lado sabem quem pergunta; os outros caminhos recebem o texto da pausa.
  - **Ativação é um movimento da prévia** (`impact.ts`): a tela e o cartão do bot dizem o mesmo. Bot que uma pausa ou outro grupo em montagem ainda segura não é listado.
  - **Turno sem pessoa:** sem mandato, a porta do mandato recusa (409); com “Dar acesso”, a dos grupos recusa (403). Um aviso por execução nos dois casos.
  - **Telas avisadas:** mudar a estrutura não dizia às telas quem ficou parado; agora diz quando muda.
  - **Linha de comando:** `team apply` cria grupos em montagem e diz que faltam ser ativados.
  - **Testes:** as montagens dos testes de servidor ativam o grupo que um teste cria pela rota, salvo com `assembling: true`. `deploy/e2e/run.sh` confere a restauração real e só roda no gate; não foi rodado.
  - **Verificação da T5:** 68 arquivos de servidor que criam grupo, 24 falhas lidas (clientes de teste sem ativação e três expectativas); corrigidas, os 11 arquivos que falhavam e o de `team apply` passam (12 arquivos, 150). Catracas, guardas, Studio e grupos: 60 arquivos, 484. Lint do que mudou e `check-context` limpos. Typecheck da versão final e telas ficam com a ponta.
  - **Linha de comando (decisão do Chefe por delegação, 2026-12-29, revisável pelo usuário):** `team apply --activate`, com as condições dele: só os grupos criados na execução, pela operação do Studio, em nome do `--as`; o que a prévia trouxer além do início de trabalho vai à web. `team apply` não tem `--yes` nem pergunta nada hoje, então `--activate` é o próprio sim. Antes de aplicar, o plano nomeia os bots pelo arquivo; a prévia do servidor só existe depois que o grupo existe, e é lida e conferida logo antes de ativar. Grupo pedido e não ativado sai com código 5, com o arquivo aplicado.

- **T6 — o que falta (2026-12-29).** `server/studio/missing.ts` é a regra única, usada pelo mapa, pela prévia de ativar e pela resposta a um bot que cria um grupo.
  - Fora da montagem só se diz `no-resource`, a regra da 81, para não cobrar coordenador de grupo que já funciona sem um.
  - “Sem bots” e “sem coordenador” não aparecem juntos: o segundo pede que haja bots, como na tabela da spec.
  - **Achado:** o aviso `no-resource` do mapa contava bot que a pessoa não vê, porque `visible.groupOf` não filtra. Corrigido, com teste.

- **T7 — tela da montagem (2026-12-29).** Impacto visual **D2**: compõe o cartão da prévia, o aviso com Desfazer, o menu do nó e as linhas de Ajustes, todos vigentes (DESIGN.md, seção 18, que ganhou uma regra).
  - “Em montagem” sai em palavra no mapa, na lista, na página do grupo e no bot, com marca própria. O servidor só manda esse estado a quem gerencia o grupo.
  - Ativar parte do menu do nó, de um botão na lista (no celular não há menu) e da página do grupo. Os três usam a mesma prévia e o mesmo Desfazer.
  - “Sem bots” e “sem coordenador” levam ao bloco certo da página do grupo. **“Sem bot de recurso” só avisa:** o controle dele é da [87](../../../docs/changes/registro/2026-12-27-87.md) e ainda não existe na tela; quando chegar, basta dar o destino em `AssemblyNote.tsx`.
  - A regra do que falta mudou de `server/studio/missing.ts` para `shared/group-missing.ts`, porque a página do grupo também a usa.
  - **Tela olhada na VM, a pedido do Chefe:** `studio-ui.e2e` com navegador obrigatório, em 1440 px (Midnight), 1024 e 390 px (Daylight), com RTL nos dois maiores. A rodada mostrou e corrigiu: o cartão de ativar repetia a frase de mover bot (“o que foi dado ao próprio bot vai com ele”); e o roteiro abria a lista em vez do mapa, não vestia o tema claro e fotografava no meio da animação. O leitor de tela foi conferido só por papéis e nomes, nos testes de DOM.
  - **Sobra para a rodada de polimento:** no celular, o aviso de Desfazer cobre por alguns segundos o nome do primeiro grupo da lista. A posição é anterior a esta mudança; o Chefe pediu para não mexer agora.

- **T8 — prévia nos três significados (2026-12-29).** Impacto visual **D2**: o cartão da prévia ganha um subtítulo por significado; nenhum componente novo.
  - Concedido vem do grupo; encaminhado chega com o trabalho (ligação e tipo de trabalho); atribuído é só daquele bot (coordenação, bot de recurso e ferramenta liberada direto a ele).
  - Trocar coordenador, bot de recurso ou tipos e pôr ou tirar pessoa mostram ganhos e perdas. **Por isso, no Studio, tirar o coordenador e mudar o trabalho do grupo passam a pedir confirmação.** As rotas antigas seguem sem sim novo.
  - Tipo de trabalho só conta quando o grupo escolhe por tipo, como em `server/demands/assign.ts`.
  - Com a prévia aberta, um quadro `studio` a refaz e a tela avisa que algo mudou; o sim leva a marca do que está na tela.
- **T9 — arrastar setor e conceder ferramenta (2026-12-29).** Impacto visual **D2**: mesmos fantasma, marca de destino, menu e cartão.
  - O meio do cartão (metade da altura) entra; a borda ordena. O próprio setor e os de baixo recusam com motivo.
  - Um gesto curto dentro do setor onde a ferramenta já está não concede nada: ali, só soltando sobre o cartão do setor.
  - O bot esmaece como destino de ferramenta até `connect_bot`, da 89, estar na main (T17).
- **T10 — ligações como operações (2026-12-29).** Impacto visual **D0**: nenhuma tela nova; as linhas do mapa passam a trazer as ações.
  - `create_agent_link`, `change_agent_link`, `pause_agent_link`, `resume_agent_link` e `end_agent_link`. Os nomes ganham `agent_` porque `change_link` já é dos canais (o servidor recusa subir com dois); emenda na spec e no plano.
  - A família roda as regras de `server/agent-links/` sobre uma cópia da loja para a prévia, e pede o sim só quando dá (criar, ampliar, retomar).
  - O que as rotas e a conversa fazem entra no histórico. Aceite, aprovação e o que deixou de estar liberado ficam sem desfazer.
  - Como a web: quem pede a um bot compartilhado precisa administrar o destino e ver o bot que pede.

- **T11 — puxar a linha (2026-12-29).** Impacto visual **D3 já prototipado e aprovado** (protótipo do Studio de 27/12, D7 do [grilling](../2026-12-27-85-studio/grilling.md)), conferido pelo Chefe. Servidor com teste vermelho antes; os testes de DOM da tela vieram depois do código e foram provados retirando o gesto e o botão da lista.
  - `GET /api/studio/link-targets?from=` (`server/studio/link-targets.ts`): cada destino é a prévia da própria ligação, sem regra repetida; só nós da leitura de quem pede. Bot pessoal nunca é destino. As duas barreiras foram provadas por retirada.
  - “Nos dois sentidos” é o campo `bothWays` de `create_agent_link`: duas ligações, uma prévia, uma linha do histórico e um desfazer. Se um sentido não pode, nenhum vale.
  - “Ligar a…” fica no fim do menu do nó, para não deslocar “Mover para”. O nome e o lugar são os do protótipo do P18 da 99.
  - **Novidades em relação ao protótipo, para o usuário:** o ponto de puxar também em grupo e pessoa; os termos na prévia (o que pode, rodadas, dias, todos os bots, nos dois sentidos); o motivo sob cada destino recusado no menu; os textos de carregando, falha e sem destino; o botão “⋯” nas linhas da lista (a lista não tinha menu).
  - **Limite:** os destinos custam uma prévia por nó. Com centenas de bots, a resposta demora.

- **T13 e T14 — recado e limite entre bots pessoais (2026-12-29).** Impacto visual **D1**: uma linha na caixa de entrada e o cartão de escolha que já existe; uma frase nova de estado na lista de ligações.
  - Recado: `server/agent-links/note.ts` (regra) e `server/host/link-notes.ts` (lembrete, cartão, limpeza). Sai pelo envio de um aviso (`coordinate_bots` com `reply: "none"`) antes do coordenador: sem turno e sem registro de execução.
  - **Onde fica:** a conversa do dono é a caixa de entrada dele (`personInbox.deliver`); apagar essa conversa tira a linha, o trecho em `person-inbox.json` e o lembrete, e nada é apagado se eles não puderem sair.
  - **Hora:** campo novo `remind_at` em `coordinate_bots` (ISO 8601 com deslocamento). Um lembrete, sem o texto; não sai se o dono escreveu ali, respondeu o cartão ou marcou como feito.
  - **Tarefa:** o cartão “Abrir como tarefa?” só com `features.singleLine`; o sim abre a demanda com o bot da caixa de entrada. O título é o texto do recado sem o nome de quem pediu, e **a demanda fica** depois de apagada a conversa, como a demanda que vive em outra (2026-12-28-05): é trabalho que o dono aceitou.
  - Entre bots pessoais (U5): `allowedBetween` em `policy.ts`; quem grava (`links.ts`, ferramenta, Studio) recusa o resto, e quem usa (`coveringLink`, `turn.ts`) só deixa o que sobra. Ligação sem nada que sobre aparece pausada (`personal`). Reduzir uma ligação antiga segue livre.
  - A ligação feita pela conversa entre bots pessoais nasce com `notify` (antes `ask`).
  - **A prévia do mapa** ainda oferece as três capacidades nos termos; escolher uma que não vale responde com a frase da recusa. Hoje o mapa não cria ligação entre pessoas (chega na T12).
  - **Função que sai, testes que mudaram de expectativa:** `links.test.ts` (quem não detém o app, alargar o que se pode), `tool.test.ts` (as seções que liberavam apps, escrita, exclusão, eventos e arquivos passam ao par bot compartilhado → pessoa). Nos de ponta a ponta (`agent-links`, `-apps`, `-story-a`), quem pede onde há liberação passa a ser um bot compartilhado; o convite entre pessoas que pergunta diz `can: ["ask"]`.
- **T15 — ler o histórico (2026-12-29, exec-85b).** Impacto visual **D0**: nenhuma tela. `GET /api/studio/changes?node=&before=`, 30 linhas por página, pela ordem em que as mudanças foram gravadas.
  - **Quem vê (decisão do Chefe por delegação, sobre a U6):** cada operação só é contada se a pessoa vê hoje todos os nós que ela nomeia e pode ler aquele tipo de mudança; mudança sem operação assim não sai, nem autor, nem hora, nem contagem. “Algo que você não vê” nunca é emitido aqui. Nó que sumiu de vez (“um bot apagado”) só para quem fez a mudança ou tem `org.manage`.
  - **De onde sai o que a pessoa vê:** da própria leitura do Studio (`server/studio/history-reader.ts`): nós, linhas e itens. Pessoas de um grupo, só a quem o gerencia; concessões de recurso, só com `connectors.manage`, também ao autor; configuração de bot, mapa, canais e gatilhos, só ao autor.
  - **Limites:** ligação encerrada aparece só a quem a mudou ou tem `bots.manage`, não ao dono de uma ponta; mudança em grupo ou bot que a pessoa deixou de ver some também para quem a fez; `undoable` não confere se algo mudou depois, o que a prévia do desfazer diz.
  - Vermelho lido antes do código: o leitor e a rota. Barreiras provadas por retirada: nó não visto, mudança sem operação visível, nó apagado.
- **Grupo A — T13, T14 e ajustes da T11 sobre a base da 89 (2026-12-31, exec-88a).** Impacto visual **D1**, o já descrito acima; nada novo na tela.
  - Junção de `origin/mudanca/2026-12-27-88` (e1d85f98af). O envio do recado saiu do `index.ts` para `handOff` em `server/host/link-notes.ts`; o `index.ts` fica com o tamanho da base.
  - **`teamwork`:** quem pede precisa da conexão “Trabalho entre bots” (89). Sem ela, avisar e perguntar respondem 403; provado em `agent-links-notes.e2e` com um bot pessoal desconectado, e por retirada da barreira do turno. Os bots compartilhados que pedem nos e2e passaram a ter a conexão.
  - **Quem responde não usa memória, app nem arquivo** (base da 89): o caso que já existia segue verde, e há um novo com uma ligação antiga entre duas pessoas que ainda nomeia memória e arquivo. Retirada a barreira no uso (`personalPair`), o diário da pessoa perguntada entra no prompt e o teste cai.
  - A decisão 6 do preparo (a ligação dizer por que o bot sem `teamwork` não envia e oferecer “conectar”) não é deste grupo e não foi feita.
- **Grupo A, revisão (2026-12-31, exec-rev3; decisões do Chefe pela delegação de 31/12).** Ponta final da 89 juntada (6b6826a65f).
  - **Obrigatório:** o cartão do recado não era respondido por rota nenhuma, porque a cadeia do `answerOrgCard` parava na promessa do mensageiro. `linkTurns.notes.answer` passou para antes; e2e responde o cartão pelas duas rotas, “abrir” e “agora não” (vermelho antes).
  - **Procedência da tarefa:** `runDemand` aceita do servidor a conversa de onde o texto veio (`demand_heard`); provado no e2e e por retirada.
  - **Texto na tarefa:** fica depois de apagada a conversa da caixa; “apaga apaga” vale para conversa e linha da caixa. Dito na spec.
  - **Rodada e lembrete:** a rodada só é gasta quando o recado chega; ligação encerrada ou pausada não lembra.
  - **“Nenhum byte sobra”:** o e2e procura também as formas que dizem quem mandou; o nome sozinho é da própria pessoa que mandou e fica nos registros dela.

- **T16 — o cartão dos grupos leva à linha do histórico (2026-12-31, exec-88c).** Impacto visual **D1**. PARCIAL: o cartão da ferramenta `studio` fica para a entrega seguinte.
  - Passado o prazo, a recusa do desfazer que devolve acesso marca o cartão (`orgRequest.undoLate`), e o cartão passa a ter “Abrir no histórico”, que abre a visão Histórico na linha da mudança. A visão larga o filtro do nó, procura a linha em até dez páginas e não mostra nada que a leitura do histórico não mostre: linha que a pessoa não lê fica de fora, e a lista aparece como está.
  - `history.set(false)` depois da junção com a 87: `useConfigAsk` e `onSetting` passam por `toMap()`; o primeiro tem teste (`StudioPage.dom.test.ts`).
  - **Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): textos aprovados (frase de `server.org.undoLate` e o botão `approval.applied.openHistory`); os dois cartões ganham o botão, em duas entregas, o de `studio` depois da T13 da 91.
  - **Decisão do Chefe por delegação de 31/12** (mesma citação): o cartão atrasado não mostra “Desfazer”, só “Abrir no histórico” e “Detalhes”; botão que só sabe recusar não fica na tela. O Studio não tem porta de permissão (`/api/studio/changes` é de todos), então não há quem veja o cartão e não abra o Histórico.
  - **Cartão da ferramenta `studio` (2026-12-31):** passado o prazo, a mesma regra: marca `studioRequest.undoLate`, o botão “Desfazer” sai, entra “Abrir no histórico”, e a recusa usa `server.org.undoLate` (a frase `server.studio.undoLate` saiu dos catálogos). Vem da revisão da decisão 13 da 91 (anotado 1) e depende da 88 e da 91 juntas.


## T12a — regras do servidor da ligação da administração (2026-12-30, exec-85b)

- **Como se pede:** `agentLinks().request` com `administration: true`. Só vale quando quem pede não concede pelo destino; sem o campo, ser administrador não basta (U1).
- **O que grava:** `origin: administration`, `madeBy` e `readerId`. O esquema exige `granted_by` em ligação ativa, então `grantedBy` guarda o administrador; todo leitor de conversa, ferramenta recusada e responsável passou a usar `linkReader`.
- **Quem age:** só quem tem `bots.manage` pausa, retoma, muda, assume e encerra; dono recusa com `administration` (U4). Nada se libera, nem ao ampliar.
- **Setor como destino** — decisão do Chefe por delegação, revisável pelo usuário. Base: spec, seção “Ligação da administração” (a conversa que atende é do dono do destino; o administrador nunca lê pedido, resposta nem ferramenta recusada). Emenda escrita na mesma seção.
- **Pergunta aberta ao usuário (vai no relatório):** a leitura da ligação da administração entre setores é a dos responsáveis, como fixado acima?


## T12a — verificada (2026-12-31, exec-88a)

- Sobre `f914e4794b` (grupo A e 89). Impacto visual **D0**.
- **Conserto de isolamento:** a lista de ligações dava ao novo leitor de uma ligação da administração o id e a data da conversa do leitor anterior (a última usada). Agora só conta a conversa aberta para quem lê hoje (`host/agent-link-view.ts`; uma linha no `index.ts`, cedida pelo Chefe). Vermelho lido antes do código.
- **Barreiras provadas por retirada:** `linkReader` na visão e no turno; dono não pausa, não encerra, não muda; leitor nunca é quem criou; só os termos a quem só administra; pedidos do bot compartilhado; ações só ao administrador (a retirada não derrubava teste nenhum: caso novo em `administration.test.ts`); nada se libera ao criar nem ao mudar; criar exige `bots.manage`; conversa do leitor anterior não é reaproveitada nem listada.
- Falta: T12b (aviso ao dono e ao leitor, pedido de retirada, `agent_link`) e T12c (operações do Studio, tela, e2e de leitura).

- **T17 — soltar ferramenta sobre um bot e conexão que falta (2026-12-31, exec-88d).** Impacto visual **D2** (mesmo arraste; uma linha a mais na lista do que falta).
  - **Decisão do usuário, 31/12** (“Todas recomendações”): preparo decisão 3, soltar sobre um bot é `release_resource` no nó do bot (spec P10 e plano emendados); decisão 4, “conexão que falta” é item de `group-missing` a partir dos pedidos abertos, só a quem gerencia o grupo e só de bot que ele vê.
  - **Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): marca por `org-setup-host` e `studio-host` (commits isolados); textos “{bot} está sem uma conexão que pediu” / “{bot} is missing a connection it asked for”, botão “Abrir a ficha” / “Open its card”, linha do servidor “{group}: {bot} está sem uma conexão que pediu.” / “{group}: {bot} is missing a connection it asked for.”. Não diz qual conexão. Uma linha por bot.
  - A regra de quem é contado fica em `server/studio/unconnected.ts`; barreiras (gerenciar, ver, marca da página) provadas por retirada.
  - A recusa `tool-to-bot` e o texto dela saíram.

## T12b — aviso, pedido de retirada e conversa do leitor anterior (2026-12-31, exec-88a)

Impacto visual **D1** (textos na caixa de entrada). Decisões do Chefe por delegação de 31/12 (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”):

- Retirada: ação nova `ask_removal` em `agent_link`; `end` segue recusando com o motivo (U4). Só por um lado da ligação ou o leitor, pelo bot próprio ou um bot da ligação; pede e não muda nada. Um pedido aberto por ligação: `claimNotice` com a ligação e `updatedAt`, sem coluna. Vai a quem a criou, se ainda administra, ou a outro administrador.
- Textos aprovados (`server.links.news.administered`, `administeredOwn`, `administeredGroup`, `administeredGroups`, `removalAsked`). “Seu bot”, a palavra de tela do produto; as chaves antigas de ligação que dizem “seu agente” ficam, como achado de vocabulário para o relatório.
- Mudança, pausa e fim feitos por quem administra avisam os dois lados.
- Conversa do leitor anterior: a spec só diz que fica com quem a tinha. Fica para ler; uma recusa ali não conta na ligação nem avisa o novo leitor.
- **Limite:** grupo que pede a uma pessoa, pela administração: o lado que pede não recebe aviso (não há texto aprovado; o aviso da spec é ao dono do destino).
- **Para a T12c:** pelo `agent_link`, numa ligação da administração, o que só estreita continua; ampliar, assumir e retomar passam a ser recusados e mandam fazer no mapa, onde há a prévia com o sim (spec, “Quem pode ligar o quê”, a emendar com essa linha). Entra junto com a T12c, para o administrador não ficar sem caminho. Texto: “Isso amplia uma ligação feita pela administração: faça no mapa, onde você vê o que muda antes de confirmar”.

## T12b — conserto depois da revisão (2026-12-31, exec-88a)

- Revisão da exec-rev3, dois itens e um limite (`revisao-88-t12b.md`). Vermelho lido antes: 3 casos do caminho do bot e 2 da porta do mandato.
- **Pelo bot:** mudança, pausa, retomada e fim de uma ligação da administração avisam os dois lados, em nome de quem administra, como pela tela.
- **Porta do mandato:** a conversa do leitor anterior continua recusada, mas nada dela é gravado na ligação (`LinkWork.silent`). Retiradas: cada uma das três portas (turno, uso de app, mandato) derruba o teste dela.
- **Grupo que pede a uma pessoa ou bot:** quem responde pelo grupo que pede é avisado. Texto aprovado pelo Chefe: “texto do item 3 APROVADO, pt e en como você mandou”.
- **Quem é nomeado** — Chefe: “APROVADO — "A administração"/"The administration", "uma pessoa"/"a person", "um bot"/"a bot" […] regra de quem vê: person-sight.ts para pessoa, o "sees" do agent_link para bot” e “o aviso não pode esconder de um lado o que a lista do agent_link já mostra a esse mesmo lado”. Como a lista nomeia sempre as duas pontas, o aviso também; só o administrador e quem pede a retirada saem sem nome para quem não os encontra no mapa. Por isso “um bot” não entrou no catálogo.

## Bot apagado no Histórico (2026-12-31, exec-88c)

- **Decisão do usuário, 31/12** (“Todas recomendações”), preparo decisão 1: “Somar o responsável do grupo tocado pela mudança, lendo “um bot apagado”: a spec (U6) lhe dá as mudanças dos grupos que gerencia, e hoje ele perde a linha quando o bot é apagado. Não vaza nome. Amplia leitura: é do usuário.”
- Vale para as operações que nomeiam o bot sob a estrutura (`move_bot`, `set_coordinator`); o que só o autor lê do bot continua só dele. Outro grupo que a pessoa não vê continua fora. Vermelho lido antes do código.

## T12c — operações do Studio, mapa e janela Ligações (2026-12-31, exec-88a)

- **Mapa:** pessoas viram destino só para quem administra e só como ligação da administração; a linha entre setores pede pela administração primeiro (a permissão sozinha não conta como responder). Entre pessoas começa em avisar e não oferece “pedir trabalho” (G22). Desfazer o fim de uma ligação da administração recria como da administração.
- **Escolha (G24):** só quando a linha sai do nó da própria pessoa; começa em “Pedir”, que abre a conversa e não grava.
- **Caminho de ampliar, assumir e retomar** — Chefe, decisão 1 (a): “o caminho é a janela "Ligações" (aberta do nó da empresa). Entra ali "Assumir", só quando quem criou perdeu a permissão e só a quem administra.” Condições: confirmação que diz o que muda; “Assumir” provado por retirada; componentes que a janela já usa.
- **Textos** — Chefe aprovou T1 a T6 e C1 a C3 (“textos C1, C2 e C3 da janela Ligações APROVADOS como vieram”; no C2, o prazo só quando mudou, no singular com 1 dia).
- **Delegação de 31/12 (L1)** — Chefe: “"Assumir" também quando a ligação parou porque quem LÊ deixou de responder pelo setor [...] a confirmação tem de dizer QUEM passa a ler (nome, se quem confirma pode vê-lo; senão "quem responde por {to}")”.
- **Delegação de 31/12 (L2)** — Chefe: “o bot do administrador alcança as ligações de origem administração para pausar, reduzir e encerrar (só os três verbos que ESTREITAM [...])”. Para ter o id, `list` passa a mostrá-las a quem administra, só pelos termos.

- **C1 e A1 da revisão (exec-rev2):** testes prendem que só `move_bot` e `set_coordinator` guardam o lugar do bot apagado (e só de bot); linha que nomeia bot apagado não oferece desfazer. Retiradas lidas.

- **Desfazer com grupo arquivado (2026-12-31, exec-88c; decisões do Chefe pela delegação de 31/12).** Desfazer a retirada de uma liberação recusa como liberar (a linha não oferece “Desfazer”); desfazer a pausa de uma ligação com ponta arquivada recusa com o motivo, em vez de responder que desfez. Limites conhecidos, para o relatório: mudar ou retomar essa ligação direto continua aceito (não dá acesso); a linha de uma ligação viva com grupo arquivado não aparece no Histórico, e o desfazer só existe pela API. Vermelho lido antes.

## T18 — fecho, parte sem a T12c (2026-12-31, exec-88c)

- Relatório, registro, cabeçalhos da spec e do plano, charter de Servidor e conversas e tabela de decisões, conferidos por leitura sobre fa64b3741c. Nenhum teste de produto rodado.
- **Achado:** o cartão atrasado da ferramenta `studio` (6b470e9da0, c192e03c5d, 548d9b972a) não está em `mudanca/2026-12-27-88` nem em `integracao/2026-12-30`.
- **Falta:** T12c no relatório, charters e ajuda; rodada no Chrome; ledger final; avisar a 99.

- **Textos aprovados depois (31/12, Chefe):** a variante do C1 quando outra pessoa passa a ler (“{reader} passa a ler o que passa”, com “Quem responde por {to}” para quem não a vê) e a linha da ligação parada sem quem leia. Em inglês a linha diz “someone responsible” (o guarda recusa “responsible” como substantivo) e a conexão chama-se “Work between bots”, como no catálogo.
- Verificação sobre 5ee39ed6af: focados 126 arquivos/2003, conjunto fixo 65/554 (3 todo), tipos de servidor e web sem erro, i18n, contraste, contexto e oxlint sem erro.
- **Conserto da revisão (exec-rev3, 31/12):** rodadas comparadas pelo que vale (o da ligação, ou o da instalação): acima disso é ampliar, pelo bot de quem administra, pelo lado que pede numa combinada e na prévia do Studio.

## T18 — fecho com a T12c (2026-12-31, exec-88c)

- Sobre `33d763ac1b`, que traz L1 (assumir quando quem lê saiu), L2 (o bot de quem administra reduz, pausa e encerra), o conserto das rodadas pela conversa (acima do padrão da instalação é ampliar) e o desfazer com grupo arquivado, descritos acima.
- **Rodada no Chrome** (servidor isolado, motor falso, quem administra, pt-BR, Midnight e Daylight, 1440 e 360): janela “Ligações” de ponta a ponta, desfazer pelo Histórico e marca no mapa (visão Ligações, modo avançado). Chrome fechado em `finally`, nenhum processo restante (`pgrep`). Os outros dois papéis e o inglês não foram percorridos.
- **Achado, resolvido:** ligação pausada à mão e sem quem leia: “Assumir” não tira a pausa, e a confirmação dizia que volta a poder mandar.
  - **Decisão (31/12, por delegação, “88 T12c, assumir uma ligação pausada à mão”):** “assumir não desfaz a pausa que alguém pôs; a confirmação diz "Você passa a responder por ela. Ela continua pausada até você retomar." (antes prometia que o bot voltava a poder mandar, e a ligação seguia pausada).”
  - Código em `cd679caa9a` (`AgentLinksList.tsx`, chaves `agentLinks.takeOver.bodyPaused` e `bodyPausedReader`), com teste vermelho lido antes (2 casos). Recaptura no Chrome, dois temas.
  - **Revisão (exec-rev3, 31/12):** “Retomar” na ligação sem quem responda por ela e pausada à mão prometia o que não dava. Texto decidido pelo Chefe: “A pausa sai, mas {from} só volta a mandar a {to} depois que alguém assumir esta ligação.” (`agentLinks.resume.bodyAwaitingTakeOver`). Teste vermelho antes, nos dois casos. Teste de servidor novo: assumir mantém `fromPausedBy`/`toPausedBy`, provado por retirada.
  - **Termo (Chefe, 31/12):** os seis avisos pt-BR `server.links.news.administered*` passam de “setor” a “grupo”.
- **Os outros dois papéis e o inglês (31/12, sobre `cd679caa9a`):** rodados; o que cada um vê e não vê está no relatório. Chrome fechado em `finally`, nenhum processo restante.
- O cartão atrasado da ferramenta `studio` entra na integração, depois da 91.
- **Fora da frente:** `agentLinks.note` diz “agentes” onde a tela diz “bots”.

