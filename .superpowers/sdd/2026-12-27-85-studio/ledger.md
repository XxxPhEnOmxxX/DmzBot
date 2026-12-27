# Ledger — 2026-12-27-85

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-leitura-unica-da-estrutura.md) · aprovados pelo usuário em 2026-12-27.

## F1 — contrato

- Vermelho: `shared/studio.test.ts` falha por `./studio.ts` inexistente. Depois, 5 testes verdes.
- O id da empresa é `company`, sem parte própria: `nodeId("company")` e `parseNodeId("company")` tratam esse caso à parte dos demais, que são `tipo:id`.
- O esquema descarta campo desconhecido em vez de recusar; o teste dos canais compara a leitura inteira, então um campo a mais no exemplo o derruba.

## F2 — nós e lugares

- Vermelho: `server/studio/structure.test.ts` falha por `./structure.ts` inexistente. Depois, 12 testes verdes.
- Bot arquivado (`hidden`) não entra, como no mapa atual.
- Dono desativado: quem gerencia bots vê o bot pessoal dele; se a pessoa não está na leitura, o bot fica sob a empresa e o dono não é nomeado.
- Grupo pausado aparece como `paused` só para quem o gerencia, a mesma regra de `GET /api/org/units/:id/pause`.
- `can.reason` leva o nome da permissão que falta, ou `manages-group`, `manages-bot`, `personal`. Em `move_bot` o destino só se julga ao soltar.

## F3 — itens e origem

- Vermelho: `server/studio/items.test.ts` falha por `./items.ts` inexistente. Depois, 14 testes verdes. Os testes de `bot-skills` e `resource-grants` seguem verdes sem alteração.
- Extraídas das rotas: `botResources` (`resource-grants.ts`), `shownSkills` e `refusedSkills` (`bot-skills.ts`). `bot-memory.ts` não mudou: a rota já usa `memoryOverview`, que a leitura chama direto.
- `readItems` devolve também `unavailable`, por família: assim uma família que falha não leva as outras.
- Computador só a quem tem `bots.trust`, que é a permissão de `/api/team-computers`. O dono do bot sem ela não o vê, para a leitura não mostrar mais que as telas.
- Liberado direto ao bot e deixado de fora por ele sai como próprio, com `state: "off"`; bloqueado é só o herdado.
- Skill em todos os bots de uma pessoa, ou importada para o servidor, sai herdada sem `from`: não veio de um nó da árvore.
- Memória é um item por arquivo de memória (o índice e os tópicos), só com o nome; o diário não entra.

## F4 — ligações, automações e canais

- Vermelho: os dois testes falham por módulo inexistente. Depois, 11 testes verdes.
- `readLinks` e `readAutomations` recebem os nós já lidos: uma linha ou um item só sai com as pontas presentes. Uma ligação com pessoa fora dos grupos de quem lê não sai aqui, embora a lista atual a nomeie: vale "quem não vê uma ponta não recebe a linha".
- O autor de um canal que perdeu a vista de um dos bots também deixa de vê-lo aqui, embora a lista atual o mostre: a leitura é mais estreita, nunca mais larga.
- Canal entregue a um grupo dá item no grupo, não em cada bot: quem assume se decide na hora.
- Quem só conversa com um bot recebe `items: "withheld"` e ainda assim as próprias rotinas nele: o aviso vale para o que o bot tem, não para o que é da pessoa.
- `can` das ligações e dos canais sai vazio: nenhuma operação desta mudança os altera.

## F5 — rota e paridade

- Vermelho: `studio-parity.e2e` e `routes/studio.test.ts` antes da rota (o segundo por módulo inexistente; o primeiro parou no preparo, por a biblioteca de skills estar desligada, e só comparou respostas depois de a rota existir). A primeira comparação completa acusou 8 perfis: `MEMORY.md`, nome fixo do índice que `/memory` não repete, e o nome de quem não escolheu nome, tirado do próprio e-mail. Nenhum dado de terceiro; o teste passou a dizer as duas exceções, e os itens de cada bot passaram a ser comparados com as rotas daquele bot.
- Montagem em `server/host/studio-host.ts` (fora do plano), para o `index.ts` não crescer: 12.686 linhas, igual.
- `createAgentLinkViewHost` devolve `{ routes, views, ends, personalOwner }` em vez de só a rota; `identity.serverName` exposto (é o nome da tela de entrada).
- Espera por serviço de fora (apps, ligações): 3 s, e a família vai para `unavailable`. Sem isso, uma consulta parada segurava a leitura inteira.
- Rede de segurança em `view.ts`: item sem nó presente não sai, e `from` de nó ausente é retirado.
- O resumo ignora a ordem em que as listas foram lidas.

## F7 — executor extraído

- Antes de mover: `server/org-setup-requests.test.ts`, `server/routes/internal-org.test.ts` e `server/host/org-setup-move.test.ts` com 36 testes verdes. Depois, os mesmos 36 verdes, sem alteração nos arquivos de teste.
- Vermelho: `server/studio/operations.test.ts` falha por `./operations.ts` inexistente. Depois, 6 testes verdes: ensaio que não grava (estrutura, bots, contexto, padrões, auditoria), segunda operação recusada, desfazer e caminho recusado.
- `run` e `rehearse` recebem o caminho (`"screen"` ou `"bot"`) como terceiro argumento obrigatório, além do que o plano escreve: quem chama não pode esquecer de dizer por onde veio. Operação sem caminho declarado é recusada por todos.
- A recusa `wrong-path` é um `OrgSetupError` com `code` e estado 403. A classe e a marca do texto mostrado (`seenMark`) foram junto para o executor; `server/org-setup-requests.ts` reexporta a classe, e quem a importava não muda.
