# Spec — Retirar o código do Cloud e do workspace hospedado

Mudança 2026-12-13-06 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/grilling.md) (Q1 a Q13, confirmado em 2026-12-14; Q341 a Q348, respostas às dúvidas do inventário). Inventário: [ledger.md](../../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md). Antecedentes: [spec da 2026-12-09-10](../../integracoes-e-servicos/specs/2026-12-10-retirar-servicos-openmausbot.md), que passou a recusar o modo Cloud e deixou o código dele morto, e [spec da 2026-12-10-07](../../distribuicao-e-operacao/specs/2026-12-10-retirar-enterprise.md), que passou a recusar o workspace hospedado. Plano: [2026-12-14-retirar-cloud.md](../plans/2026-12-14-retirar-cloud.md). ADR: [0013](../../../architecture/decisions/0013-openmausbot-como-referencia.md) (Q10). Base: a `main` com a 2026-12-13-04, a 2026-12-13-05 e a 2026-12-14-02 entregues.

## Objetivo e experiência

O código que só funcionava num Cloud do OpenMausBot (o Cloud pessoal, “My Cloud”, e o de equipe, “Team Cloud”) ou num workspace hospedado pelo portal sai do repositório. Ele está morto desde a 2026-12-09-10 e a 2026-12-10-07: o servidor recusa a partida com essas configurações, então `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL` e `HOSTED_WORKSPACE` nunca ficam ligados. Esse código pesa nas mudanças seguintes: são cerca de 445 menções no `server/index.ts`, uns 45 módulos do servidor (cerca de 19 mil linhas sem os testes), cerca de 30 módulos do desktop e cerca de 6,4 mil linhas do cliente.

Ninguém percebe a remoção no uso: o modo local e o modo servidor fazem o mesmo antes e depois. O ganho é para quem mantém o código: um `index.ts` menor, catracas mais baixas e menos ramos a ler nas mudanças 10, 11, 12, 13 e 14.

Resultado observável:
- Com qualquer variável de `CLOUD_HOME_KEYS` ou com `DMZ_ADMIN_URL`, `DMZ_ADMIN_WORKSPACE` ou `DMZ_ADMIN_MEMBERSHIP`, o servidor continua sem subir, com a mesma mensagem de hoje (Q3). Com `DMZ_HOSTED_MODELS` ou `DMZ_HOSTED_MODEL_TOKEN`, que hoje já impedem a partida por outro erro, ele também não sobe, agora com a mensagem do workspace hospedado (Q344).
- O app no modo servidor passa pelos mesmos testes e pela mesma conferência na tela que antes da remoção; o modo local, pelos mesmos testes automáticos (emenda da Q301).
- `git grep` não acha `CLOUD_TEAM`, `CLOUD_PERSONAL`, `CLOUD_HOME` nem `HOSTED_WORKSPACE` fora do módulo de recusa e dos testes dele.

## Escopo

**Critério (Q1, Q11):** sai o código que só roda com `CLOUD_HOME` ou `HOSTED_WORKSPACE` ligados, e as rotas, telas, comandos, scripts, workflows e páginas que só existem para eles, no repositório inteiro. Fica o que o modo local ou o modo servidor alcançam, mesmo com “cloud”, “team”, “hosted”, `lend` ou `lent` no nome. O inventário da Tarefa 1 aplica o critério arquivo por arquivo.

| Área | O que sai (o inventário, no ledger, dá a lista por arquivo) |
| --- | --- |
| Servidor | Os módulos do Cloud home e do Team Cloud, com ou sem “cloud” no nome: `server/cloud-browser/`, `browser-remote.ts`, `browser-plan.ts`, os `starter-*`, `team-move-in.ts`, `team-slack.ts` e afins, `team-tiers.ts` (Q345), o quadro do Team em `server/board/` (Q348), `server/routes/cloud-signed.ts`; `server/enterprise.ts` na parte do workspace hospedado e `server/hosted-models.ts`; o tipo `home` de `server/pages/access.ts` e `server/share-publish.ts` (Q343); os ramos de `CLOUD_*` e `HOSTED_WORKSPACE` no `index.ts`, e os parâmetros `team:`, `deps.team` e parecidos que só recebem `CLOUD_TEAM`. Os computadores Boat (`cloud-computer-*`) e o que a mudança de casa para o servidor próprio usa (`cloud-send*`, `cloud-connections*` e afins) ficam. |
| Rotas | As linhas do Cloud na tabela de permissões (`/api/cloud/*`, `/api/sync/*`, `/api/team-move-in/*`, `/api/slack/team/*`, `/api/team/phone*`, `/api/board*`, `/api/starter/*` e as demais que o ledger, §3, aponta) e as linhas `off` que a 05 deu a elas (Q118 da 05). `/api/cloud-send/*`, `/api/cloud-connections/*` e `/api/cloud-move/*` ficam para a 2026-12-14-26; `/api/teams/*` fica no modo servidor. |
| Desktop | Os módulos de `electron/` que só falam com um Cloud conectado (sincronização de arquivos, entrada no Team, perfis e lugares do Team e os demais do ledger, §2.2) e as entradas de menu e IPC deles (Q12). Dos ramos de `cloudAccount`, só os que ligam esses módulos (Q347). |
| Cliente | As telas e o estado que só aparecem com um Cloud: boas-vindas do Cloud e do Team, troca de lado do Team, compartilhamento de conversa do Team, configurações do Team, o quadro do Team em `use-room-work.ts` (Q348) e os pontos marcados “Cloud (06)” no inventário da 04 (Q5). |
| Scripts, imagem e workflows | `cloud-welcome-preview`, `scripts/verify-cloud-welcome.ts`, `scripts/launch-team-board.ts`, as entradas do Cloud em `scripts/bundle-server.mjs`, os estágios `cloud-home`, `edge` e `tunnel` do `Dockerfile` e `deploy/fly/` (Q342), e o que mais o ledger, §5, marca. A prévia `scripts/testing/cloud-preview*` (Boat) e `scripts/verify-cloud-rail.ts` (modo local) ficam. |
| Textos | As chaves que ficarem sem uso em `src/locales/en.json` e `pt-br.json` (Q6). |
| Documentação | As páginas sobre o Cloud em `docs/` e `apps/docs/` (por exemplo `using-the-desktop-app-with-my-cloud.mdx` e `google-sign-in-cloud-browser.mdx`) saem, e as que citam o Cloud de passagem são ajustadas (Q6). |
| Testes | Os testes, fakes e fixtures do que sai (Q8). |

**Fica:**
- a recusa na partida (Q3);
- o modo local, com pareamento, computadores emprestados e `cloudflared`, que não são do Cloud;
- os computadores na nuvem do provedor Boat (`cloud-computer-*`);
- o confinamento de trabalho de fora (`server/host/outside-lineage.ts`), inteiro, para a 2026-12-13-14 (Q341);
- o que a 2026-12-13-10, a 11 e a 12 vão religar pela pessoa do `identity.db`: as rotas e módulos `team-*` que o modo servidor já usa (`/api/team/people`, arquivos, memória, biblioteca, mapa e outros), conforme o inventário da 04.

**Fora do escopo:**
- apagar arquivos de dados (Q4): um arquivo do Cloud vindo de uma pasta copiada do OpenMausBot, ou a lista de Clouds salva no perfil do desktop, fica intacto e deixa de ser lido;
- renomear o que fica (por exemplo, `team-*` usado pelo modo servidor);
- religar pela pessoa o que o antigo Team fazia (10, 11 e 12);
- o canal npm (2026-12-14-05).

**Emenda da Q301 da 2026-12-14-26** ([grilling](../../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md), [ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md)): o modo local sai logo depois desta mudança, na 2026-12-14-26. Por isso:
- esta mudança não retira nada do modo local, nem o que só ele alcança; o inventário marca esses itens como **fica (modo local, 14-26)**, e a lista (ledger, §7) vai ao plano da 14-26, para que nada seja planejado duas vezes; os pares do Tailscale no trilho e no `PlaceAddSheet` entram nela (Q346);
- a conferência na tela e a do desktop são feitas só no modo servidor; o modo local fica coberto pelos testes automáticos que já existem;
- nenhum teste, fixture, tela ou texto novo é escrito para o modo local; um teste dele que precise mudar por causa da retirada do Cloud muda o mínimo.

**Restrições:** nenhuma dependência nova; se um pacote ficar sem uso, sai do `package.json` e do lockfile nesta mudança, como na 2026-12-09-10. Nenhuma migração.

## Design

- **Recusa na partida num módulo pequeno.** `server/retired-modes.ts` guarda `CLOUD_HOME_KEYS`, as três variáveis do workspace hospedado, as duas dos modelos hospedados (`DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN`, Q344) e as duas mensagens de hoje, com `retiredModeRefusal(env)`, que devolve a mensagem ou nada. O `index.ts` chama a função no mesmo ponto de hoje e encerra com código 1. O supervisor `server/cloud-home-start.ts`, que só servia ao Cloud, sai com a entrada dele em `scripts/bundle-server.mjs`; os estágios do `Dockerfile` que o empacotavam saem com `deploy/fly/` (Q342). `server/cli.ts` e os demais pontos de entrada que hoje consultam `cloudHomeConfigured` ou `hostedWorkspaceConfigured` passam a usar `retiredModeRefusal`.
- **Retirar um ramo morto.** Como as quatro constantes são sempre nulas ou falsas, cada uso é resolvido pelo valor que ela tem hoje: `if (CLOUD_TEAM) { … }` sai inteiro; `CLOUD_TEAM ? a : b` vira `b`; `CLOUD_HOME !== null && x` vira `false`; um parâmetro que só recebe `CLOUD_TEAM` sai da assinatura, com o ramo que o usava. O comportamento do modo local e do modo servidor não muda em nenhum ponto. Quando um ramo morto esconde um comportamento que parece vivo, o executor para e leva a dúvida ao orquestrador.
- **Rotas.** A linha retirada da tabela de permissões deixa a rota sem regra; pelo portão da ADR 0010, uma rota sem regra é recusada antes do handler. O handler sai junto, e a catraca de rotas confirma que nenhuma linha ficou sem handler nem handler sem linha.
- **Desktop.** Sem conta Cloud (2026-12-09-10), os módulos de Cloud conectado são inalcançáveis; saem com as entradas de menu e os canais IPC deles, menos os que o modo local alcança, que ficam para a 2026-12-14-26 (Q347). O desktop fica com o servidor local e com servidores próprios, sem aviso de “Cloud indisponível” (Q12). A lista de Clouds salva no perfil não é lida nem apagada.
- **Cliente.** Uma tela ou um estado que só aparece com `config.team` vindo do Cloud, ou com o lado “Team” do Cloud, sai. Onde o modo servidor da 04 já usa o mesmo componente por `usePerPerson()`, só o ramo do Cloud sai.
- **Catracas (Q8).** O valor de `server/index.ts` em `file-size-ratchet` baixa ao tamanho final; as entradas de `REMAINING` em `admin-scope-ratchet` com motivo “2026-12-13-06” somem (e as linhas cujo motivo é só o Cloud); a catraca de rotas perde as linhas retiradas.
- **Sem eventos, tabelas ou contratos novos.** Saem produtores e consumidores que só existiam para o Cloud: as rotas assinadas pelo Admin, a sincronização e o envio do desktop para um Cloud, o move-in e a ponte com o Slack do Team.

## Interfaces e UX

- Rotas retiradas respondem como qualquer rota sem regra no portão (ADR 0010). Nenhuma rota viva muda de contrato.
- Configurações, menus e barra lateral perdem só entradas que já não apareciam, porque dependiam do Cloud. A conferência na tela confirma que nada visível mudou no modo servidor, em Marinho e Marfim, larga (1440 px) e estreita (390 px).
- O CLI perde os comandos e as opções que só serviam ao Cloud, se o inventário os achar.

## Segurança e operação

- Menos superfície: saem as rotas assinadas pelo Admin, a verificação de pedidos do Cloud, o move-in e as pontes que recebiam dados de fora.
- Um servidor configurado com as variáveis do Cloud ou do workspace hospedado continua falhando cedo e explicando o que tirar.
- Nenhuma credencial, dado ou arquivo é lido, gravado ou apagado pela remoção.

## Verificação e mudança

- **TDD onde algo muda:** `retired-modes.test.ts` prova a recusa com cada variável de `CLOUD_HOME_KEYS`, do workspace hospedado e dos modelos hospedados (Q344), e nenhuma recusa sem elas; os testes de partida do servidor passam a usar o módulo novo. Retiradas puras não ganham teste de ausência: os testes que só cobriam o que sai, saem junto.
- **Gate inteiro**, com o label `full-ci`: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, testes focados e catracas na máquina; suíte, build e e2e no GitHub Actions. A mudança toca `electron/`, então roda `pnpm test:electron` e a verificação do Windows que o job `static` pedir.
- **Conferência na tela:** pela skill `verify-dmz`, o modo servidor com a fixture isolada (duas pessoas sintéticas) faz os fluxos principais (conversa, sala, bot novo, acesso ao bot, troca de dono) como antes; o desktop sobe e abre o servidor pelos smokes automáticos (`pnpm test:electron`), sem conferência na tela do servidor local (emenda da Q301).
- **Critérios de aceite:**
  - `git grep -nwE "CLOUD_TEAM|CLOUD_PERSONAL|CLOUD_HOME|HOSTED_WORKSPACE"` vazio fora de `server/retired-modes.ts`, dos testes dele, de `docs/history/` e de `docs/changes/`;
  - `git ls-files` sem os arquivos que o inventário marcou “sai”;
  - com `DMZ_CLOUD_ROLE=home` e com `DMZ_ADMIN_URL`, o servidor encerra com código 1 e a mensagem de hoje; com `DMZ_HOSTED_MODELS`, com código 1 e a mensagem do workspace hospedado (Q344);
  - nenhuma entrada das catracas cita a 2026-12-13-06; o `index.ts` com o tamanho novo na catraca.
- **Charters:** Integrações e serviços auxiliares deixa de listar o Cloud home e o Team Cloud como código morto; Servidor e conversas, Interface e desktop e Distribuição e operação perdem as menções ao que saiu. O ROADMAP muda só se citar o Cloud como parte de um contexto.
