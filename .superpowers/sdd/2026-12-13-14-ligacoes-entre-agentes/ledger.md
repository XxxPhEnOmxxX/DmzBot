# Ledger — 2026-12-13-14

## L1 — Tabela e regras (2026-12-24, #350)

- `identity.db` v4, `agent_links` (commit próprio, base da v5 dos grupos).
- `shared/agent-link.ts`, `server/identity/agent-links.ts`, `server/agent-links/{policy,links}.ts`, eventos `agents.link-*` na Auditoria.
- Teste vermelho antes: `db.test.ts` com `no such table: agent_links`; os três arquivos novos com módulo ausente.
- Fora da L1: nenhuma rota, ferramenta, tela ou mudança de alcance; a ligação calculada do DmzBot é da L2; validar que a ponta existe é de quem chamar (L4 e L5b); o limite de rodadas é aplicado na L3; "quem entra" num grupo como ponta é casado na L9 e L10.

## L2 — Porta única (2026-12-24, #356)

- `server/agent-links/reach.ts`, `server/host/agent-link-facts.ts`; `list_bots` marca “by link”.
- Teste vermelho antes: os dois arquivos novos com módulo ausente.
- Pendente para a L3: a conversa de quem atende e o envio; `servingLink` (não repasse) no turno atendido.
- `isAdmin` das regras é quem tem `bots.manage` (o diretório de pessoas não expõe o papel).

## L3 — Atender o pedido (2026-12-24, #358)

- `server/agent-links/turn.ts`, `server/host/agent-link-turns.ts`; cerca da API do bot reusada por `botApiThread`; camada comum por `commonOnly` em `cloud-team-host.ts`; `openedBy.kind "link"` + `linkId`.
- Teste vermelho antes: `turn.test.ts` com módulo ausente e 7 casos de `reach.test.ts`; e2e `agent-links.e2e.test.ts` com motor falso, sem mudar o motor falso.
- Costura para a 13-13 F1: `markOutside?(threadId, { kind: "link", name })` em `createLinkTurnsHost`, ainda sem quem ligar; chamada no texto que chega e no que volta.
- Fora da L3: arquivos (L6), pedido sem pessoa (L4 e L7), grupo como ponta (L9 e L10).

## L4 — Ferramenta, convite e aceite (2026-12-24, #378)

- `server/agent-links/tool.ts`, `server/host/agent-link-tool.ts`, `server/drivers/agents-link-tool.ts`; rota interna `POST /api/internal/agent-links` (declarada em `internal-route-permissions.ts`); `agent_link` em `action-class.ts` e na capacidade de equipe.
- Depende da 13-13 F1 (branch `dev/2026-12-13-13-f1-marca`, mesclada aqui): `markOutside` e `readOutside` ligados.
- `manages` exposto pelo serviço de identidade; bots ainda não têm grupo, então hoje quem gerencia um bot é quem tem `bots.manage` ou o dono.
- Teste vermelho antes: `tool.test.ts` com módulo ausente e depois `FOREIGN KEY`; e2e com 403 `route_undeclared`.

## Ajustes (antes da L6a) (2026-12-24, #387)

- Ação `settings` do `agent_link` (política e rodadas), e2e em `server/agent-links/agent-links.e2e.test.ts`. Vermelho antes: 4 testes em `tool.test.ts` e `turn.test.ts`.

## L6a (ler app liberado) (2026-12-24, #404)

- `server/agent-links/apps.ts` (lista do que passa), `releases`/`appRefusal`/`opensRoute` em `turn.ts`, exceção `linkRead` no host das conexões, ação `use` do `agent_link`. E2e: `server/agent-links/agent-links-apps.e2e.test.ts`.

## L5a (a rede na web, só leitura) (2026-12-25, #431)

- `server/agent-links/view.ts`, `server/routes/agent-links.ts`, `server/host/agent-link-view.ts`, `src/components/agent-links/`. Vermelho antes: `view.test.ts`, `routes/agent-links.test.ts` e `AgentLinks.dom.test.ts` com módulo ausente.
- Telas conferidas em servidor isolado com motor falso, 1440 e 390 px nas duas aparências.

## L5b (configurar pela web) (2026-12-25, #438)

- `webActions` em `server/agent-links/view.ts`, rotas `PUT …/settings` e `POST …/:id/{pause,resume,end}`, `AgentLinkSettings.tsx` em Segurança. Vermelho antes: 5 casos de view e rota, e os dom com componente ausente.

## L9 — Grupo como ponta (pessoas) (2026-12-25)

- `groupsOf`/`groupLives`/`leadsGroup` em `server/host/agent-link-facts.ts`; pontas de grupo em `server/agent-links/reach.ts`; recusa de grupo como destino, `isGoverned` e `no-group` em `policy.ts`/`links.ts`; `from_group` em `tool.ts` e `agents-link-tool.ts`; conversa por agente que pede em `turn.ts`; web em `view.ts`, `src/lib/agent-links.ts`.
- Teste vermelho antes: 15 casos de unidade; 1 de dom; e2e em `agent-links.e2e.test.ts` que parava em “No bot with id” depois de a ferramenta dizer “It holds now” (a porta sem `manages`).
- Fora da L9: bots do grupo como ponta, grupo→grupo e sala (L10); criar pela tela (L6h); painel do grupo.


## L10a — Bots de um grupo como ponta (2026-12-25)

- `botGroup` e `groupHasCoordinator` em `server/host/agent-link-facts.ts`; pontas de bots em `server/agent-links/reach.ts`; grupo→grupo e `all_bots` em `server/agent-links/tool.ts` e `server/drivers/agents-link-tool.ts`.
- Teste vermelho antes: 14 falhas em `reach.test.ts`, `tool.test.ts` e `agent-link-facts.test.ts`. O e2e em `agent-links.e2e.test.ts` foi escrito depois e conferido vermelho com o `reach.ts` anterior (403 de plateia).
- Fora da L10a: leitura dos responsáveis e ações na web (L10b).

## L6e (memória do dono, só leitura) (2026-12-25)

- Fonte `memory` em `server/agent-links/apps.ts`; `ownerMemory` e `memoryNotesOptions` em `turn.ts`; `topics: false` em `memoryNotesPrompt`; aviso `chat.notice.linkMemory`.
- Teste vermelho antes: 2 casos de `turn.test.ts`, 2 de `tool.test.ts`, 1 de `agent-link-facts.test.ts`, e2e em `agent-links.e2e.test.ts` e 1 de `view.test.ts`.
- Catálogo: mesmos bytes (texto da `agent_link` compensado). Limite: tópicos não entram.

## Correção — índice de tópicos em turno confinado (2026-12-25)

- `server/index.ts` passa `topics: false` a todo turno cercado (`apiFenced`); `memoryNotesOptions` da L6e saiu.
- Teste vermelho antes: `bot-api.e2e.test.ts` (o prompt mandava usar `session_search`) e `agent-links.e2e.test.ts` (nome de tópico no prompt).

## L10b — leitura dos responsáveis e ligação grupo→grupo na web (2026-12-25)

- `server/agent-links/{exchange,view,policy}.ts`, `server/routes/agent-links.ts`, `server/host/agent-link-view.ts`, `server/identity/route-permissions.ts`; `src/components/agent-links/{GroupLinks,LinkDialogs,AgentLinksList}.tsx` e uma linha em `src/identity/GroupsPage.tsx`.
- Teste vermelho antes: `view.test.ts`, `exchange.test.ts`, `routes/agent-links.test.ts`, `agent-link-facts.test.ts`, `AgentLinks.dom.test.ts` e `GroupLinks.dom.test.ts`. O e2e em `agent-links.e2e.test.ts` foi escrito antes do host e só rodou depois dele.
- Testes existentes mudados: a rota que recusava aceitar, aprovar e limitar agora os encaminha (quem recusa é o host); nomes de grupo na tela; `webActions` passa a receber o ajuste.
- ADR 0032 como proposta.
- Pedido do Chefe: resposta que não voltou não aparece. `delivered` no host do coordenador, `deliveredBack` na linha do pedido; teste vermelho antes em `exchange.test.ts`, `turn.test.ts` e `runtime-coordinator.test.ts`; o caso de pausa no meio entrou no e2e.
- Capturas (pt-br, dois temas, 1440 e 390) mostraram os botões espremendo o título da linha; `DataList` ganhou `stacked`, usado quando a linha tem mais de dois botões, com teste vermelho antes.

## L7 (L7b e L7c) — entradas de fora, só visualização (2026-12-25)

- `outsideEntries` em `server/agent-links/view.ts`, `OutsideEntry` em `shared/agent-link-view.ts`, `OutsideEntries` em `src/components/agent-links/`. Vermelho antes: 3 casos de view, 1 de dom e 1 de e2e (`server/identity/external-agents.e2e.test.ts`).
- Sobre o cadastro da 14-28 F6 (branch `dev/2026-12-14-28-f6`): junta depois dela.
- Fora: ligação com ponta de fora, escolha de bots, ferramenta, qualquer mudança de alcance.

## L6h — quem pode pedir, pela web

- Desenho aprovado pelo Chefe com três condições: candidatos só do que quem gerencia já vê; incluir o agente de uma pessoa só dá a ela o direito de pedir; a pessoa incluída é avisada.
- Vermelho antes: rotas (2), e2e (1) e `BotAskers.dom.test.ts`.
- `askersOf` em `server/host/agent-link-view.ts` é a porta única: serve a lista e recusa o POST.
- Aviso novo `added` (frase combinada com a exec-x1).

## L6g, parte 1: aviso de recusa (exec-g4, branch `dev/2026-12-13-14-l6g`, 2026-12-25)

- Vermelho antes: 2 casos em `turn.test.ts` e o e2e de grupo em `agent-links.e2e.test.ts`.
- `claimNotice` do registro das automações dá o “uma vez”; sem estado novo.
- Faltam: apps (Q908), arquivos (depende da L6d) e classes (depende da L6b).

## L6b — rascunho e envio no Gmail por ligação (2026-12-25)

- Regras em `server/agent-links/{recipients,apps,tool,turn,policy}.ts`; porta em `decideLink` (`server/host/mandate.ts`), registrada por `createLinkTurnsHost`.
- Vermelho antes: endereços, escrita na ponte, estreitar/alargar, ferramenta, mandato e auditoria. E2e em `agent-links-apps.e2e.test.ts`.
- Não conferido: motor Codex (se pedir aprovação para a escrita, a conversa da ligação recusa).
- Fora: Agenda (criar evento), revisão de rascunho, anexo, tela na web (L6b2).

## L6c — a pasta do turno atendido (primeiro passo, 2026-12-25)

- `server/host/agent-link-folder.ts`: pasta nova e vazia `link-turn-<id>` dentro da pasta privada da conversa da ligação, feita antes do motor começar (`linkTurns.openFolder`), lida por `linkTurns.folder`, apagada no fim do turno (`turn.completed`), na abertura do turno seguinte e, as sobras, quando o servidor sobe.
- Ainda não muda o que o turno pode fazer: nada escreve nela sem pedir.

## L6d — arquivos da própria pessoa numa ligação (2026-12-25)

- Só o dono do agente, na conversa privada com o próprio agente, sem leitura externa: `use: ["file:<caminho>"]` no aceitar ou limitar; `use` sem o arquivo o tira. No máximo 10; cada um até o teto de anexo (25 MB).
- `server/agent-links/files.ts`: confere o caminho real ao apontar e de novo na cópia (nunca segue atalho). A cópia vai para a pasta do turno (uma subpasta por arquivo) e some com ela. O caminho fica no servidor; o dono vê os nomes.
- Fora: pasta inteira; arquivos na tela web; devolução do arquivo como anexo (é da L6c).
- 2026-12-25 L12a (pedidos por ligação e contagem em andamento, só servidor): branch dev/2026-12-13-14-l12 (exec-g3). Falta a L12b (tela).

- [2026-12-25] L6b agenda: criar evento por ligação (branch `dev/2026-12-13-14-agenda`, a integrar).
- [2026-12-25] L6b apagar: classe delete por ligação, só o reversível (branch `dev/2026-12-13-14-apagar`, a integrar).
- 2026-12-25 L12b (tela do histórico e contagem): branch dev/2026-12-13-14-l12b (exec-g3). Fecha os três critérios sem dono.

## L6c — arquivo na resposta por ligação (2026-12-25)

- Escrita sem cartão só na pasta do turno (`writeFolder` → regra `Edit(//pasta/**)` em `drivers/claude.ts`), `attach_file` como única ferramenta (`DMZ_ONLY_TOOLS`), rota do anexo aberta em `opensRoute` enquanto a ligação vale; arquivo só da pasta, sem link simbólico nem segundo nome.
- `withheld` em `server/index.ts`: o resultado de uma ligação atravessa entre conversas privadas enquanto a ligação vale.
- O aviso de onde escrever vai no texto do turno, não no prompt de sistema.
- Não conferido: Claude Code real; Codex sem anexo (limite declarado).
## L6b2 — o que a ligação escreve, na web (2026-12-25)

- `LinkView.writes` (ações e endereços) só para quem concedeu (`server/agent-links/view.ts`); texto na linha da lista (`src/lib/agent-links.ts`). Sem botão (Q793); envios ficam no histórico da L12b.
- Não conferido: aparência em Midnight e Daylight, larga e estreita.

## L8 — automação pede por ligação (exec-m2, 2026-12-25)

- `server/host/peer-asks.ts`, `server/agent-links/reach.ts`, `server/host/mandate.ts` (`askPeer`, `mayAsk`), tela e ferramenta com "pode pedir a".
- Corte pelo mandato da origem: `originClasses` no mandato, usado em `server/agent-links/turn.ts` (`mandateSource` e `appRefusal`). Vermelho: `agent-links-apps.e2e` com mandato sem classes deixava rascunho e envio passarem.
- Quem acrescentar classe de gravação por ligação passa as classes por `held` antes de usá-las.
## L6g parte 2: arquivos de bot compartilhado (2026-12-25, exec-g4)

- Entregue: liberar pela conversa com o bot, copiar no turno, ver nomes e retirar na lista de ligações.
- Apps e classes: sem o que liberar em modo servidor; Q910 volta ao usuário. Rascunho na branch `dev/2026-12-13-14-l6g-apps` (não juntar).

## Fatias sem seção própria acima

O registro da mudança tem o texto de cada uma.

- L12a e L12b, pedidos um a um e a tela do histórico (#565, #572).
- L6b, criar evento na Agenda; e apagar por ligação (#570, #579).
- Convite conta como envio, no mandato e no cartão (#580, #588).
- Recusa de app conta na ligação (#577).

## L11 — provas e fechamento (exec-k1)

- E2e das histórias (a), (c) e do teclado na `main` (#591, #594); a (b) completa, com o anexo, também (#597).
- Fechamento: Q910, Q912 e Q914 decididas, spec emendada, limites reunidos no registro. O estado não mudou: a prova no funcional é da sessão Chefe.

## Correções depois do fechamento

- `message_person` deixa de ser oferecida onde o recado não chega a ninguém (2026-12-25, #647).
- A lista de ligações diz que o id da ligação não é um bot (2026-12-26, #669).
- Prova no funcional em 2026-12-26 (6 de 6): a mudança está `entregue`.
