# Grilling — retirar o código do Cloud e do workspace hospedado (2026-12-14)

Pedido: a mudança 2026-12-13-06, registrada a partir da Q77 do [grilling da 08](../2026-12-12-08-autorizacao/grilling.md): “os `team-*` que só servem ao Cloud saem na 2026-12-13-06”. O grilling foi adiantado para o fim da 04 pela [decisão de 2026-12-14](../../../docs/changes/decisions.md#folga-durante-a-04). Mudanças relacionadas: 2026-12-09-10 (retirou as conexões com os serviços do OpenMausBot e passou a recusar o modo Cloud), 2026-12-10-07 (retirou a `enterprise/` e passou a recusar o workspace hospedado), 2026-12-13-04 (inventário do interruptor por pessoa, com os pontos marcados “Cloud (06)”), 2026-12-13-05 (desliga as rotas do Cloud no modo servidor, Q118), 2026-12-13-10, 11 e 12 (religam partes do antigo Team pela pessoa do `identity.db`). Na rodada 1 o usuário aceitou todas as recomendações; na rodada 2, todas menos a Q13, em que escolheu que o orquestrador escreva a spec e o plano.

## Fatos levantados

Na `dev/2026-12-13-04-dados-por-pessoa` em `35cfdaf987`, a base de que a 06 parte depois da 04 e da 05:

- `server/index.ts:693` encerra a partida com `CLOUD_MODE_REFUSAL` quando há `DMZ_CLOUD_*` (2026-12-09-10), e `server/index.ts:758` encerra quando há `DMZ_ADMIN_URL`, `DMZ_ADMIN_WORKSPACE` ou `DMZ_ADMIN_MEMBERSHIP` (2026-12-10-07). Por isso `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL` e `HOSTED_WORKSPACE` nunca ficam ligados: o que depende só deles é código morto.
- `server/index.ts` tem cerca de 445 menções a essas quatro constantes (`CLOUD_HOME` 204, `CLOUD_TEAM` 147, `HOSTED_WORKSPACE` 56, `CLOUD_PERSONAL` 38).
- Em `server/` e `shared/` há uns 45 módulos com “cloud”, `team-move-in`, `team-slack`, `hosted`, `lend` ou `lent` no nome, com cerca de 19 mil linhas sem os testes; no cliente, os nomes parecidos somam cerca de 6,4 mil linhas.
- O nome não decide: parte do código de empréstimo (`lending`, `lent`) atende os computadores emprestados do modo local, e o inventário da 04 (`ledger.md` da 04, “Inventário do interruptor”) já classificou cada ponto em “Cloud (06)” ou nas mudanças 10, 11 e 12.
- Nenhuma instalação do DmzBot rodou o Cloud: ele é recusado desde a 2026-12-09-10, antes da primeira release própria (2026-12-13-02).

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Critério: sai o código que só roda com `CLOUD_HOME` (Cloud pessoal ou de equipe) ou `HOSTED_WORKSPACE` ligados, e as rotas e telas que só aparecem com eles. O que o modo local ou o modo servidor alcançam fica, mesmo com “cloud” ou “team” no nome. |
| Q2 | O workspace hospedado pelo portal (`HOSTED_WORKSPACE`, `server/enterprise.ts`) entra na 06; o resumo da linha passa a citá-lo. |
| Q3 | A recusa na partida continua: com `DMZ_CLOUD_*` ou `DMZ_ADMIN_*` o servidor para, com a mesma mensagem, a partir de um módulo pequeno com a lista das variáveis. |
| Q4 | Nenhum dado é tocado: não há dado do Cloud a migrar nem apagar; a 06 não lê nem apaga arquivos de dados, e um arquivo do Cloud vindo de uma pasta copiada do OpenMausBot fica intacto e ignorado. |
| Q5 | Servidor e cliente na mesma mudança: saem as telas que só servem ao Cloud (boas-vindas do Cloud e do Team, troca de lado do Team, compartilhamento de conversa do Team, configurações do Team e o que o inventário da 04 marcou “Cloud (06)”); o que a 10, a 11 e a 12 vão religar fica. |
| Q6 | As chaves de texto que ficarem sem uso saem de `en.json` e `pt-br.json`, com `i18n:check`; as páginas sobre o Cloud em `docs/` e `apps/docs` saem ou são ajustadas. |
| Q7 | A Tarefa 1 do plano é o inventário arquivo por arquivo pelo critério da Q1, em “sai”, “fica” ou “dúvida”; as dúvidas voltam ao usuário antes de qualquer exclusão. |
| Q8 | Testes, fakes e fixtures do código retirado saem com ele; esta decisão é a aprovação da exclusão desses arquivos. As catracas acompanham: o tamanho do `index.ts` baixa, as entradas de `REMAINING` com motivo “06” somem e as linhas de rota do Cloud saem da tabela de permissões. |
| Q9 | Uma mudança e um PR, com tarefas por área: módulos do servidor, `index.ts`, rotas e permissões, cliente, textos e documentação. |
| Q10 | O DmzBot deixa de acompanhar o OpenMausBot por merge; o upstream fica como referência, com leitura e cópia pontual. |
| Q11 | O critério da Q1 vale para o repositório inteiro: além de `server/`, `shared/` e `src/`, também `electron/`, `packages/` e o companion, `deploy/`, `scripts/` e `.github/workflows/`, pelo mesmo inventário. |
| Q12 | O fluxo do desktop de entrar numa conta Cloud ou escolher um servidor Cloud, se existir, sai sem aviso na tela; o desktop fica com o servidor local e os servidores próprios. |
| Q13 | **Escolha do usuário:** o orquestrador escreve a spec e o plano da 06 (a recomendação era o Claude Code #3, como na 05), durante a execução da 05, e os leva ao usuário. A execução segue o modelo da 04, uma sessão executora por tarefa com revisão do orquestrador a cada commit; o inventário (Q7) é a Tarefa 1; a remoção começa depois da entrega da 05 e da 2026-12-14-02. |
| Q341 | Rodada do inventário (2026-12-14, "Todas recordações", aceitando as recomendações): `server/host/outside-lineage.ts` fica inteiro, para a 2026-12-13-14; o `index.ts` passa `home: false, team: false, solo: () => false` sem as constantes do Cloud. |
| Q342 | `deploy/fly/` e os estágios `cloud-home`, `edge` e `tunnel` do `Dockerfile` saem nesta mudança (Tarefa 10); revê a Q333 da 2026-12-14-26 só nisso. |
| Q343 | De `server/pages/access.ts` e `server/share-publish.ts` sai só o tipo `home` (Tarefa 4); o resto fica para a mudança que cuidar da publicação. |
| Q344 | `DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN` entram na recusa de partida de `server/retired-modes.ts` (Tarefa 2), com a mensagem do workspace hospedado. |
| Q345 | `server/team-tiers.ts` e o ramo de tier de `host/team-connections-host.ts` saem (Tarefa 3). |
| Q346 | O handler `workspaces:tailscale-peers`, `tailscalePeers` no preload, `use-tailscale-peers.ts` e a lista de pares do `PlaceAddSheet` passam à 2026-12-14-26; revê a emenda da Q246 só na ordem. |
| Q347 | No desktop, a Tarefa 8 resolve só os ramos de `cloudAccount` que ligam arquivos marcados “sai”; o resto vai ao passo 6a da 2026-12-14-26. |
| Q348 | O quadro do Team (`server/board/`, `routes/board*.ts`) sai (Tarefa 3), com a busca de `use-room-work.ts` e o que só ela mostra (Tarefa 9) e os tipos de `shared/` e `packages/phone-protocol` (Tarefa 10). |

## Fora do escopo

- Religar pela pessoa o que o antigo Team fazia: rotinas (10), estrutura da empresa (11) e catálogo de recursos (12).
- Apagar arquivos de dados: não há dado do Cloud nas instalações do DmzBot (Q4).
- O canal npm, que é da 2026-12-14-05.

## Confirmação

2026-12-14: “Sim, confirmo”, ao resumo do entendimento (critério, alcance no repositório inteiro, recusa na partida mantida, nenhum dado tocado, inventário antes de apagar, um PR, spec e plano pelo orquestrador, execução depois da 05 e da 2026-12-14-02, upstream só como referência).

À [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-cloud.md), ao [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-cloud.md) e à [ADR 0013](../../../docs/architecture/decisions/0013-openmausbot-como-referencia.md), respondeu em 2026-12-14: “Sim, todas as recomendações”.
