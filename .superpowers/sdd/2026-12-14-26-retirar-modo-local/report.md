# Relatório — 2026-12-14-26 Retirar o modo local

Relatório parcial: hoje cobre os passos 1 (PR 1, documentação), 2 (PR 2, fixture e desenvolvimento) e, do passo 3, o PR 3a (lote L1 dos testes). Os passos seguintes acrescentam a ele, uma seção por passo, na mesma ordem do [ledger](ledger.md). O relatório não declara o estado da mudança: ela segue `em andamento` no [registro](../../../docs/changes/README.md) até o passo 7.

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

## Passo 1 — ADRs e charters (PR [#54](https://github.com/XxxPhEnOmxxX/DmzBot/pull/54))

### Resultado

Só documentação; nenhum arquivo de código muda e nada sai do produto neste passo.

- **Tarefa 1.1, emendas (`bd40fc0669`):** as ADRs 0005, 0009, 0010, 0011, 0012 e 0014 ganharam a nota "Emendada pela ADR 0016" logo abaixo do título e a troca só dos trechos que a linha "Emenda" da ADR 0016 lista. Cada troca vem marcada "Emenda de 2026-12-14 (ADR 0016, §…)" e, quando o original dizia o contrário, com "(Antes: …)". As demais menções ao modo local ficam como história, e a nota do topo diz isso.
- **Tarefa 1.2, charters (`bd939d4746`):** os seis charters (Servidor e conversas, Identidade e acesso, Interface e desktop, Distribuição e operação, Integrações e serviços auxiliares, Provedores e ferramentas) dizem que o produto tem um modo só e que o desktop é cliente, e marcam em que passo sai cada item do modo local. Nenhum afirma que o código já saiu. A descrição do shell (ponte, capabilities, `remoteKeys`) não foi tocada: é dos passos 6a e 6b. O `ROADMAP.md` não cita o modo local e não mudou.
- **Tarefa 1.2b (`bb7eed0c10`):** os charters de Servidor e de Identidade deixaram de dizer que a 2026-12-13-05 "fecha" o loopback e a confiança `service`, que ela já fechou no modo servidor (Tarefa 4), e a regra `service` da tabela de rotas virou `turn`.
- **Acertos do Code Review do #10:** este relatório, a linha da mudança no registro (`aberta` para `em andamento`, com o link do PR), as frases velhas do ledger e três ajustes de texto nas ADRs 0005 e 0012 (ver "Desvios").

### Testes e gate

| Comando | Commit | Resultado |
| --- | --- | --- |
| `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2` | `d4df47396b` | 1 arquivo, 6 testes passaram |
| `pnpm lint` | `42b3c14ea1` | exit 0 |
| `pnpm typecheck` | | não rodado: nenhum arquivo de código muda |
| CI do PR #54, [execução 49465261087](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49465261087) | `48c22be844` | verde: 19 jobs passaram, Windows e macOS pulados |

A execução anterior, 49462374546 em `cbf73b12d2`, falhou só no vitest shard 4/8: três testes de `server/bot-link/link.test.ts` estouraram 60 s. A branch não muda código e o arquivo não é tocado desde 2026-12-13; foi classificada como instável de runner. Por decisão do usuário não houve reexecução: o push seguinte (merge da `main` local) rodou a execução inteira de novo e passou.

Conferências de leitura, sem comando de teste: links relativos dos arquivos tocados sem quebra, `git diff --check` limpo e `git grep -niE "modo local|servidor local|loopback|pareamento|embutid" docs/contexts/*/context.md` só com texto da retirada, itens marcados com o passo de saída ou menções que não são do modo local (detalhe no ledger).

### Conferência

Não se aplica: não há interface.

### Desvios

Todos aceitos pelo orquestrador.

1. **Deriva da 05 nos charters, corrigida no passo 1** (`bb7eed0c10`). É divergência herdada da 2026-12-13-05, não da retirada; decidida pelo orquestrador.
2. **Trechos que a ADR 0016 não lista.** A ADR 0012 ainda diz, na abertura da decisão e no item 2.3, "o modo local não muda" e que `SERVICE_ALLOW` e a confiança `service` existem só no modo local. Vale a lista da ADR 0016, e a nota do topo cobre o resto como história.
3. **Formato da nota.** "Nota no topo" é uma citação sob o título, sem linha nova na tabela de campos.
4. **A lista "fica (modo local, 14-26)" do ledger da 2026-12-13-06** não entra: a 13-06 não está na `main`. Entra quando ela mergear, antes do passo em que for preciso (2 ou 4a).
5. **Três ajustes do Code Review do #10, aceitos como opcionais:** ADR 0012 item 2, o gancho do Windows vale "a partir da 2026-12-14-28"; ADR 0005 item 7, a exceção do build não empacotado (`http://localhost` e `http://127.0.0.1`) da ADR 0016 §2.1; ADR 0005, Compatibilidade, "o único modo pela ADR 0016".
6. **Execução marcada pronta antes de trazer a `main`.** Falha de processo minha, corrigida na hora com `git merge main` e um push; o CI acima é o do HEAD que contém a `main` atual.
7. **Um PR com commits da `main` local** que ainda não estavam na `origin/main`, incluindo documentos do orquestrador com caminhos da máquina; limpos pela correção 2026-12-15-02, antes da última execução do CI. O e-mail de autoria que os planos citam é aceito.

### Pendências

- **Risco aberto da caixa.** A recusa de partida da caixa existe (`serverModeBoxRefusal`, em `server/bot-box/server-mode-box.ts`), mas nada fora dos testes a chama; por isso "sandbox obrigatório" ainda não vale na partida. O charter de Identidade mantém o risco de `bots.trust` apontando para a 2026-12-14-28 (Q329).
- **Achado [#turno-com-trust-service](../../../docs/changes/decisions.md#turno-com-trust-service) aberto.** O auth do turno de um bot ainda sai marcado `trust: "service"` em `server/request-auth.ts`. Falha fechado (o turno nunca é dono), e a 2026-12-14-26 o fecha no passo 4a.1; está como risco aberto nos charters de Servidor e de Identidade.
- **Charter de Provedores e ferramentas** não descreve a caixa, o broker nem a política de rede: a Tarefa 22 da 05 passou à 2026-12-14-28 (Q329).
- **Passos seguintes:** 2 (fixture), 3 (migração dos testes), 4a (auth do turno, pastas e folhas), 4b (núcleo: `DMZ_MODE`, loopback, `service`, escopos), 6a (desktop sem servidor), 5 (CLI e `deploy/`), 6b (cliente do desktop) e 7 (interface e documentos). Cada um acrescenta uma seção a este relatório e ao ledger.

## Passo 2 — fixture e desenvolvimento (PR [#58](https://github.com/XxxPhEnOmxxX/DmzBot/pull/58))

### Resultado

Testes e desenvolvimento podem rodar no modo servidor, em que nenhum pedido é aceito por vir desta máquina e todos vão como uma pessoa. Nenhuma regra do servidor muda: `server/request-auth.ts`, `server/index.ts`, a tabela de rotas e o cliente headless de produção não foram tocados, e `scripts/mcp-server.ts` não cresceu.

- **2.1, semente (`1a9e5257cb`):** `seedIdentity` (`server/testing/server-fixture.ts`) grava pessoas sintéticas `@acme.test` no `identity.db` da fixture, cada uma com perfil, sessão e token de script. O token sai de `createScriptTokens`, sem `INSERT` duplicado. `startIdentityServer` passa a usar a semente.
- **2.2, pontos de entrada (`db402113e9`, correção `dc436128da`):** `launchVerificationServer`, `launchRestartableServer` e `useIndexServer` aceitam `serverMode`. Com ele, o ambiente é o de um servidor de empresa (`DMZ_MODE=server`, endereço público `https://dmz.example.test`, SMTP falso), o pai não escolhe o modo, e a fixture devolve `auth` (cookie, token e o `env` dos verbos) e `api(method, path, body, { as, signal })`. O `api()` usa `node:http`, porque o `fetch` não manda `Host`, e fala como o proxy reverso. A correção faz os prazos do lançador valerem também no modo servidor.
- **2.3, verbos (`c5419d8dde`):** os verbos do dia a dia vão com o token. O `ui flag` vai pela sessão, porque o token nunca tem permissão administrativa (o `PATCH /api/config` com ele dá 403).
- **2.4, catraca (`916aa30982`):** `scripts/testing/fixture-mode-ratchet.test.ts` falha se um teste novo subir o servidor no modo local. A lista `STILL_LOCAL` é gerada pelo próprio teste (`DMZ_FIXTURE_RATCHET_WRITE=1`) e só desce.
- **2.5, desenvolvimento (`fdccdf6697`):** `pnpm dev:server --server-mode`, `pnpm dev:seed` (dono e uma pessoa do dia a dia na pasta de dev, sessões em `dev-session.json`) e o proxy do Vite (`scripts/dev-proxy.ts`), que injeta a sessão; `DMZ_DEV_AS=member` entra como a pessoa. `ui launch --server-mode` sobe a fixture e a prévia no modo servidor. A prévia das fixtures passou a fixar o próprio proxy, para nunca herdar a sessão de dev.
- **2.6, documentação (`39072c55be`):** seção "Server mode" em `docs/verification/README.md` e um parágrafo na skill `verify-dmz`.
- **2.7, pilotos (`9033fc7d9c`):** `server/bot-setup.e2e.test.ts`, `server/delete-bot-memory.e2e.test.ts` e `server/skill-rename-recovery.e2e.test.ts` passam ao modo servidor, sem mudar as asserções; a catraca cai de 439 para 436. O terceiro foi escolhido entre os que usam `launchRestartableServer` e que a 2026-12-13-06 não toca. Ele reinicia o servidor duas vezes, e o dono semeado sobrevive aos reinícios.
- **CI (`0692d9de9f`):** no `docker.yml`, os quatro `docker run` do passo da caixa real (`dmz-stock`, `dmz-required`, `dmz-box`, `dmz-checkfail`) sobem no modo servidor.

### Testes e gate

Cada tarefa teve um vermelho antes da implementação; o detalhe está no [ledger](ledger.md#passo-2--fixture-e-desenvolvimento). Os testes de servidor rodaram um de cada vez (`--maxWorkers=2 --no-file-parallelism`).

| Tarefa | Testes | Resultado |
| --- | --- | --- |
| 2.1 | `server-fixture.test.ts` e os 8 que usam `startIdentityServer` | 11 arquivos, 91 testes passaram |
| 2.2 | `control-dmz.test.ts`, `server-fixture.test.ts`, regressão do modo local nos três pontos de entrada e `file-size-ratchet` | 7 arquivos, 40 passaram e 1 pulado (`skipIf(win32)` que já existia) |
| correção | `control-dmz.test.ts` | 15 de 15 |
| 2.3 | `control-dmz.test.ts`; `control-dmz-ui.e2e` e `file-size-ratchet` | 17 de 17; o e2e de `ui` se pula sem o agent-browser, como já era |
| 2.4 | a catraca, `file-size-ratchet`, `tighten-ratchets`, `ci-scope`, `ci-workflow`, `pre-push-check` | 6 arquivos, 326 passaram e 3 pulados |
| 2.5 | `dev-proxy.test`, `dev-seed.test`, `control-dmz.test` | 8, 2 e 18 passaram |
| 2.6 | `verification-docs.test.ts` | 6 de 6 |
| 2.7 | os três pilotos; `ci-workflow`, `fixture-mode-ratchet`, `file-size-ratchet` | 4 de 4; 87 passaram e 1 pulado |

Em todas as tarefas, `pnpm lint` e `pnpm typecheck` deram exit 0. O gate no HEAD final do PR e a execução do CI estão no PR #58.

### Conferência

Verificação real do `pnpm dev` no modo servidor, num ambiente isolado (home temporário, motor falso, PATH selado), com o `pnpm dev:seed` e o `pnpm dev` de verdade:
- **Pela API, só pelo Vite:** o dono entra por sessão, muda a configuração (200), manda mensagem (202) e recebe a resposta pelo SSE. A pessoa do dia a dia manda mensagem e recebe a resposta, mas não muda a configuração (403).
- **No Chrome headless, com perfil descartável:** a interface carrega logada como cada um, e o SSE e o WS recebem `hello`.

### Desvios

Todos aceitos pelo orquestrador.

1. **401, não 403, sem credencial.** O plano esperava 403 num `POST /api/bots` sem credencial; o servidor responde 401, que é o certo. O 403 veio do experimento, numa base anterior. Chegar a ele pediria mudar `server/request-auth.ts`, fora do passo.
2. **DmzBot próprio do dono.** No modo servidor, ele nasce no primeiro pedido (ADR 0011); a contagem do bot inicial o descarta.
3. **Mais pontos de entrada e mais arquivos do que o plano dizia.** A catraca conta 439 arquivos, e não os 387 do inventário: conta por chamada e soma mais pontos de entrada. Pela mesma razão, são 8 os testes de `startIdentityServer`, e não 6: a 2026-12-13-05 acrescentou dois.
4. **Arquivos fora da lista do plano:** `scripts/dev-proxy.ts` (novo, porque o `vite.config.ts` também configura o vitest), `scripts/testing/preview-fixture.ts` (isolamento da prévia) e `scripts/testing/control-dmz-ui.ts` (onde mora o `ui flag`).
5. **Verificação real em ambiente isolado,** e não na home da máquina.

### Pendências

- **`ui launch --server-mode` de ponta a ponta** com o agent-browser: o binário não existe na máquina do executor. Estão provados à parte a prévia real com o proxy, o preparo da fixture e o `ui flag` pela sessão.
- **`pnpm dev:desktop` com `ELECTRON_START_URL`:** não roda com o perfil de uma máquina real. Fica para quando houver isolamento.
- **Merge com a 2026-12-13-06:** quem entrar por último regenera a `STILL_LOCAL` (`DMZ_FIXTURE_RATCHET_WRITE=1`) se algum arquivo listado tiver sumido, e confere que a regeneração só tirou arquivos.
- **`dev-session.json`:** depois de um `pnpm dev:seed`, o `pnpm dev` usa o proxy do modo servidor mesmo com o servidor no modo local. Para voltar, apague `dev-session.json` da pasta de dev. Está no texto de verificação.
- **Caixa real no modo servidor:** só se prova no CI (Linux, Docker e a imagem real), no job do `docker.yml`.

### O que vem no passo 3

Migração dos testes em lotes, PRs 3a a 3d. A 3a leva o lote L1, os 16 `server/index*.test.ts` por `useIndexServer`, sozinha. A 3b e a 3c levam os lotes L2 a L8, e a 3d leva L9, L10 e a virada: o padrão dos pontos de entrada passa a `serverMode: true`, e os que ficam no modo local passam a `serverMode: false` explícito. Em cada arquivo, `api()` entra no lugar do `fetch` cru, os que pareiam ou usam `DMZ_DESKTOP_PARENT` passam a usar a pessoa da fixture, e a catraca desce no mesmo commit. Os equivalentes que faltam (Q318: pareamento para sessão, `DMZ_LOOPBACK_TRUST=service` e o token de mutação do desktop) viram testes do modo servidor no lote em que o teste local é tocado.

### Nota: PR 2b ([#59](https://github.com/XxxPhEnOmxxX/DmzBot/pull/59))

Depois do merge do PR #58, um PR pequeno fechou o risco que o Code Review do #10 apontou. É um desvio da estrutura de PRs do plano, decidido pelo orquestrador ([ledger, Passo 2b](ledger.md#passo-2b--desenvolvimento-no-modo-servidor-sem-risco-à-pasta-real-pr-2b)).
- `pnpm dev:server --server-mode` e `pnpm dev:seed` recusam rodar sem `DMZ_DATA_DIR`, para não converter `~/.dmzbot`, que não volta ao modo local.
- O `vite.config.ts` só lê `dev-session.json` no `vite serve`.
- As verificações abertas da 2.5 (`ui launch --server-mode` com o agent-browser e `pnpm dev:desktop`) ficam com o orquestrador, para decidir no fim do passo 3.
- A catraca por chamada vai no primeiro commit do passo 3.

Vermelho antes da implementação (3 falharam); depois, 14 de 14, mais `verification-docs` e `file-size-ratchet`, com lint e typecheck exit 0.

## Passo 3 — PR 3a: lote L1 e ajudantes da fixture (PR [#76](https://github.com/XxxPhEnOmxxX/DmzBot/pull/76))

### Resultado

Os 16 `server/index*.test.ts` sobem o servidor no modo servidor. Nenhum código de produto muda. O que só existe no modo local, ou que um achado quebra, ficou em 12 desses arquivos num bloco próprio com `serverMode: false`, com o motivo ao lado. O detalhe está no [ledger](ledger.md#passo-3--pr-3a-lote-l1-e-ajudantes-da-fixture).

- **Ajudantes (`935999b2`, `be9b8475`, `69f9cb86`):** o SSE da fixture, a pessoa semeada no lugar do pareamento e o `fetch` cru pelo proxy.
- **Lote L1 (`b036ed8b`, provisório, e `f636cda4`):** os 16 arquivos saem da `STILL_LOCAL`.
- **Catraca dos arquivos mistos (`672cd867`):** `MIXED_LOCAL` lista os arquivos do modo servidor que ainda lançam um servidor local, com quantos. Só desce, e o 4b a esvazia.
- **Ledger (`c6c51efd`, `8284902c`).**

### Testes e gate

Rodada na árvore dos commits finais, um arquivo por vez (`--maxWorkers=2 --no-file-parallelism`).

| Comando | Resultado |
| --- | --- |
| `vitest run` de cada `server/index*.test.ts` | 368 passaram e 1 falhou (abaixo) |
| `server-fixture`, `fixture-fetch`, `sse` e `fixture-mode-ratchet` | 4 arquivos, 24 testes passaram |
| `oxlint --deny-warnings .` | exit 0 |
| os três `tsc` do `typecheck` | exit 0 |

- **A falha é intermitente:** `index-16`, "sends browser-visible heartbeats without moving the replay cursor", `expected 182 to be 181`. Falhou em 1 de 4 rodadas completas do arquivo e passou em 5 isoladas; a última completa deu 44 de 44. Outro evento entrou no meio, e não se sabe qual. Não foi comparada com a `origin/main`, e a asserção não mudou.
- **Vermelho antes:** só com a troca do modo, 126 testes falharam e 233 passaram. A catraca nova foi vista falhar com um arquivo misto novo e com uma contagem maior.
- **Não rodados aqui:** importadores e suíte ampla, que ficam para o GitHub Actions.

### Conferência

Não se aplica: não há interface.

### Desvios

Todos aceitos pelo orquestrador.

1. **Bots sem dono por um caminho real.** `departmentBots` os cria por um Chief sem dono, em `POST /api/internal/create-bot`.
2. **Salvamento cifrado do telefone (`index-7`) no bloco local.** Depende do desktop que embute o servidor.
3. **Leitura entre conversas (`index-15`).** No modo servidor, sala e conversa privada não se leem, e o teste afirma isso.
4. **Catraca mais estreita que a proposta.** O arquivo também precisa lançar um servidor; sem isso entravam 4 testes de unidade.
5. **Limite da catraca.** Um lançamento sem `serverMode` num arquivo já marcado escapa das duas listas, o que fecha no 3d.

### Achados no modo servidor

Nenhum corrigido neste PR; a evidência de cada um está no ledger.

- **D1:** apagada a conversa, o dono não devolve o computador que tomou por ela (404).
- **D2:** a rotina de uma sala apagada some para o dono (404).
- **D3:** o dono lista um departamento vazio, mas não o ordena (400).
- **D4:** a saudação do bot novo não diz o nome da pessoa.
- **D5:** apagado o bot, a auditoria dele fica mascarada até para o dono.
- **D6:** o aviso não traz o nome da pessoa.
- **D7:** todo passo de objetivo de uma sala age por ninguém e perde as permissões, mesmo pedido pelo dono. Falha fechada: não abre acesso.
- **D8:** no `usage.csv`, o custo das respostas de configuração perde a conversa até para o dono do bot.
- **D9:** a troca de modelo em massa dá 409 num bot com mais de uma conversa; o pedido foi provado, a tela não foi aberta.
- **D10:** apagada a conversa de origem, o dono não executa mais a rotina (404).
- **D11:** `profile.name` de `/api/config` vem vazio mesmo com nome na conta; `/api/me` o devolve certo.

### Pendências

**Q318, obrigatórias antes do 4b.** O 4b.7 apaga os blocos locais, e estas invariantes de MCP hoje só são provadas neles por este lote (`index-9`). Cada uma precisa antes de um equivalente no modo servidor:
1. o OAuth só se completa na sessão de administrador que o começou;
2. o cabeçalho secreto de um MCP por URL nunca volta numa resposta;
3. o token e o `clientSecret` nunca voltam numa resposta, e o arquivo dos tokens é 0600;
4. o retorno do OAuth forjado, repetido ou já usado é recusado.

**Achados D1 a D11:** cada um espera decisão. Os casos que eles quebram voltam ao modo servidor com a correção.

## PR 3b — executora A

Só testes; nenhum código de produto. 97 arquivos: os 73 do lote L2 e 24 do lote da executora B. 80 saíram da lista do modo local (15 ainda com um bloco local) e 17 seguem locais, cada um com o motivo na minha seção do ledger. No conjunto das duas branches, o número final da catraca sai do comando dela depois da junção.

**O que afeta respostas:** A8 (rotina e webhook agem sem pessoa e ficam sem as ferramentas com permissão), A1 (o bot não sabe a folga do teto de gasto) e, por desenho, A6, a sala sem id na conversa privada e a chave de API que não age como o dono. Não verificado: A4, A5 no `AGENTS.md` do Codex, A7 e o destino dos avisos de rotina.

**Outros achados:** A2 (excluir conversas em massa dá 404), A3 (arquivo de departamentos ilegível derruba a subida), A9 (a interface perde as capacidades de `/api/health`), A10, A11 (o fim de uma chamada de bot excluído não chega à tela).

**Falta antes do 4b:** os equivalentes de `card-answerers`, `bot-visibility` e `admin-activity` (tabela no ledger), os dois de Q318 e o do dono do fluxo de login.

## PR 3b — executora B (lotes L3 e L4)

Branch `dev/2026-12-14-26-p3b-testes-aux`, sem push. Só testes e a catraca; nenhum código de produto.

- Os arquivos do lote passaram para o modo servidor; o que não passou ficou em bloco `serverMode: false` ou local, com o motivo no ledger (seção "PR 3b — executora B").
- Arquivo novo: `server/independent-threads-security.e2e.test.ts`, com três invariantes de segurança que só rodavam no servidor local.
- Passaram à exec-3b-A, sem toque: a lista de 20 arquivos combinada no meio do passo e, no fim, `computer-take-control`, `control-dmz`, `data-format` e `live-call`.
- Achados B1 a B8 no ledger, cada um com a marca "afeta respostas". Afetam: B1, B2, B3b, B3c, B5, B6 e B8.
- Pendências antes do 4b: B1, B4, B7, B8; "só um admin entra no provedor" (`mcp-sign-in-card`); aprovação negada e sem resposta chegando ao Chief (`long-running-chief`); upload de app conectado de ponta a ponta.
- Verificação: cada grupo de arquivos rodado na VM com `--maxWorkers=2`; lint, typecheck e catraca. Suíte ampla não rodou (fica para o GitHub Actions).

## PR 3b — junção (orquestrador)

As duas branches entraram em `dev/2026-12-14-26-passo-3b`; os conflitos foram só no ledger, neste relatório e na catraca, regenerada pelo comando dela. Só mudam testes, `server/testing/` e documentos.

- **Verificação da junção:** catraca e teto de arquivo 14/14, `pnpm lint` e `pnpm typecheck` com exit 0. A suíte e o build rodam no CI do PR.
- **Conferência:** três testes deixaram de existir com o nome antigo porque foram divididos entre os dois modos (upload do Google Drive, quadros por conversa e `askedAt`). Nenhum `skip`, `only` ou `todo` novo; `runIf` só separa os modos no `live-call`.
- **Achados:** registrados como 2026-12-16-13 a 23. A8 não é achado novo: é a Tarefa 10 da 2026-12-13-05, hoje na 2026-12-14-28, e precisa de decisão de ordem, porque afeta respostas. A4 (só quem roda do código-fonte), A5, A6, A7 e B3c são desenho ou alcance restrito e ficam só no ledger.
- **Pendências de segurança antes do 4b:** as listadas nas duas seções acima.

## PR 3c — executora B

Branch `dev/2026-12-14-26-p3c-testes-aux`, sem push. Só testes, catraca, ledger e este relatório; nenhum código de produto.

- L6 (sem `runtime-roots.e2e`) e L7 passaram para o modo servidor; o que não passou ficou local, com o motivo e o passo no ledger (seção "PR 3c — executora B").
- Achados C1 a C7 no ledger. Afetam respostas: C1, C2 e C5.
- Q318 (pareamento → sessão): já provada em `server/identity/`; nada novo.
- Pendências antes do 4b: as da seção do ledger, com três invariantes que só rodam em bloco local.
- Verificação: catraca, lint e typecheck. **Correção (17/12):** nem todos os arquivos do lote tinham sido rodados (os grupos paravam no `--bail`); o CI do PR #86 mostrou cinco falhas. Rodados depois os 76 de `fe9cca74` e `aa0918c3`; quatro corrigidos e um é o achado C8 (ledger). Suíte ampla não rodou.

## PR 3c — executora A

Branch `dev/2026-12-14-26-p3c-testes`, sem push. Só testes e a catraca.

- 53 arquivos de teste passaram ao modo servidor, inteiros ou em parte; 35 do lote seguem locais, cada um com o motivo no ledger (seção "PR 3c — executora A").
- **O que afeta respostas:** E3 e E4, por desenho; E1 e E2 não verificados.
- **Falta antes do 4b:** a cerca read-and-draft das rotinas proativas, os tetos de `post_to_room`, a aprovação de ferramenta por API, o envelope forjado e o token do desktop em `request-auth`.
- **Decisão em aberto:** E5 (`notification-routing`).

Etapa 3: o "401 na semente" era porta tomada por outro servidor e foi corrigido no lançador. Os tetos de `post_to_room`, a cerca read-and-draft, o envelope forjado e a aprovação de ferramenta por API já têm prova no modo servidor; `notification-routing`, `openai-tools`, `parallel-threads`, `person-first`, `openai-compat-vm` e a memória do bot migraram. A lista "Falta antes do 4b" acima deixa de valer: sobram o token do desktop em `request-auth` (sai com o desktop no passo 4) e a marca `unattended`, que o servidor não tem como produzir. Detalhes e causas de `postiz` e `openai-boat` no ledger.

## PR 3c — junção (orquestrador)

As duas branches, com a etapa final de cada executora, entraram em `dev/2026-12-14-26-passo-3c`. Os conflitos foram só no ledger, neste relatório e na catraca, regenerada pelo comando dela. O único arquivo fora de teste é o lançador `scripts/control-dmz.ts`, que deixou de aceitar o servidor de outro processo na mesma porta.

- **Provas de segurança que só existiam em bloco local e agora rodam no modo servidor:** turno de outra pessoa em sala não é orientado nem parado; envio por app conectado é barrado depois de revogado; a credencial da conversa só vale durante o turno; prévia cancelada e ação destrutiva no VPS.
- **Seguem para depois:** C2 migra com a 2026-12-17-01; `notification-routing` muda com a 2026-12-17-07; `openai-boat` espera a autoria de rotinas (2026-12-14-28).
- **Pendência de segurança nova:** o servidor não tem teste para a pessoa que perde o acesso enquanto o corpo de `POST /api/attachments` ainda chega; não verificado se ele confere de novo.
- **Verificação da junção:** catraca, `ci-scope`, coordenação em sala e porta tomada, 273/273; a suíte e o build rodam no CI do PR.

## Passo 4a, lote D — celular (tarefa 4a.6)

Branch `dev/2026-12-14-26-p4a-lote-d`. Detalhes no ledger, seção "Lote D".

- **O que saiu:** o app de celular pareado (`companion/`, `server/phones/`, `host/phones`, `routes/phones`, `phone-secret`, kind MCP `device` e `deviceMcp`, `phoneApps` no PATCH do bot, o token do companion em `request-auth`) e, pela decisão de 18/12 ("Não quero controle de android por USB"), o Phone Harness (`phone-proxy`, `phone-screen/`, skill `phone-harness`, MCP `phone`, adb, scrcpy). Build, CI e `electron-builder.yml` perdem os passos do companion e do adb.
- **O "phone" não monta:** antes, o `mcpConfig` do turno de um bot no servidor trazia `phone`, mesmo sem celular nenhum; o e2e `phones-absent-server-mode` agora afirma que `phone` e `mcp__phone` não estão no turno e que o prompt não tem texto de celular.
- **Bytes iguais:** os goldens de catálogo e orçamento (194 testes) não mudaram e as fatias de sessão de browser, data, email e computer seguem em `[28915, 8328, 10852, 6904]`, 42147 bytes; o prompt e as ferramentas só encolheram.
- **`server/index.ts`:** 13772 → 13660 linhas (−112).
- **Fica, reduzido:** `host/desktop-owner.ts` (modo local, sai no 4b), `recent-sends.ts`, `team-phone.ts` só com `sessionMember`, `usbPhoneTakeover` e `phoneApps` no esquema (`.strict()`, dados intactos), `off` das rotas até o 7; `electron/` intocado (sai no passo 6).
- **Verificação:** typecheck, lint e `i18n:check` limpos; linha D 619/619 antes e 841/841 depois; catracas verdes. Falhas da VM fora do lote: `skill-library` (`chmod` com root) e `chat-direct-mcp` (`execPath`).

## Passo 4a, lote E — frota, pareamento e sessões locais, lista de e-mails, Tailscale (tarefas 4a.3 frota, 4a.8, 4a.9)

Branch `dev/2026-12-14-26-p4a-lote-e`. Detalhes no ledger, seção "Lote E".

- **O que saiu:** a frota (`dmzbot fleet`, `/api/fleet`, campo do status), o pareamento e as sessões locais (`sessions.ts`, rotas de código, de e-mail e de login do CLI, `lan-share`, `share-computer`, `pair`/`devices`), a lista de e-mails (`account-signin`, `identity/import`, `dmzbot access`) e o Tailscale (`tailscale`, `tailnet-listener`, `--tailscale`).
- **Fica, reduzido:** `identity/session-record.ts` (tipos e uma casca `SessionDirectory` que o `takeOverSessions` do identity preenche; `Scope` até o 4b.4), as portas da frota em `browser/egress/registry.ts`, `cli-reach.ts` sem a rota `tailscale` (o `serve` ainda a usa até o 5.1), `lan-address.ts` inteiro e o multiplexador de device-links (`shared/device-link-protocol.mjs`, já importado direto por conectores de rede e saída da caixa).
- **Nada se perde:** `/api/fleet` já era `off` no modo servidor; as rotas de pareamento e de código por e-mail também; `DMZ_PUBLIC_URL` (https) já vinha antes do endereço da tailnet. Testes novos do modo servidor (socket de eventos, visibilidade de salas, autoria de atividade, autenticação por identity.db, status sem frota); equivalentes dos testes do modo local que saíram estão no ledger.
- **Verificação:** typecheck, lint e `i18n:check` limpos; linha E verde antes e depois; catracas verdes.
- **Abertos para o 4b e o 5:** o ramo do modo local de `request-auth.ts`, `live-access.ts:30` (`moveIn`), a etapa de celular do onboarding do CLI, os chamadores `headless/{connect,login,token}` de `/api/auth/pairing`.

---

## Relatório final — esqueleto (19/12, exec-passo-7; vira o relatório do último PR, 7-C7)

Esqueleto, não relatório: o estado abaixo foi medido na `main` `0176c0995f` e **não declara a mudança entregue**. Cada linha de "Critérios de aceite" ganha o PR que a prova quando fechar; as seções seguintes seguem o guia `docs/contexts/_templates/report.md` e ficam em branco até o 7-C7.

### Critérios de aceite da spec (um por linha)

A spec foi escrita antes da decisão de 2026-12-18 ([sem desktop nem celular](../../../docs/changes/decisions.md#sem-desktop-e-celular)); a [emenda de 2026-12-19 da spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md#emenda-de-2026-12-19-sem-desktop-critérios-5-e-6-substituídos) substitui os critérios 5 e 6 (instalador e ponte de 11 chaves) pela linha 7 e retira a conferência do 6b (primeira tela do instalador).

| # | Critério | Hoje (medido) | PRs que provam até agora | Falta | Quem fecha |
| --- | --- | --- | --- | --- | --- |
| 1 | `git grep -nwE "DMZ_MODE\|DESKTOP_MANAGED\|DMZ_DEV_TRUST_LOCAL_BROWSER\|SERVICE_ALLOW\|ownerOrAdmin\|LOOPBACK_SCOPES"` vazio fora de `docs/history/`, `docs/changes/` e da mensagem de recusa | 396 linhas em 165 arquivos (fora de `docs/` de contexto, ADRs e `.superpowers`) | nenhum fecha; #108 (provas de segurança), #117 (auth do turno), #143 (testes locais), #147 (lote E) e #131 a #144 baixaram o número | 4b.1 a 4b.4, 5.2 (`DMZ_MODE` do compose) e 6 (`DESKTOP_MANAGED` em `electron/`) | 4b, 5, 6 |
| 2 | nenhum `kind: "loopback"` em `server/` | 282 linhas | #117 (o turno deixa de ser `loopback`) | 4b.3 | 4b |
| 3 | `admin-scope-ratchet` e `fixture-mode-ratchet` não existem mais | existem os dois | #143 esvaziou as listas do `fixture-mode` (de 122+44 para 15+18) | 4b.4 (admin-scope) e 4b.7 (fixture-mode) | 4b |
| 4 | `git ls-files companion deploy/podman deploy/local` vazio | `companion/` já saiu (#144, lote D); sobram 8 arquivos em `deploy/podman` e 4 em `deploy/local` | #144 | 5.2 | passo 5 (#151 aberto, ainda sem 5.2) |
| 5 | o instalador sem `resources/server` nem `resources/ui` | `electron-builder.yml` ainda os lista (`extraResources`, linhas 84 e 86) | — | sem instalador: `electron-builder.yml` sai no 6.9 | 6 (#150 só a parte de docs, ADRs e release) |
| 6 | a ponte com exatamente as 11 chaves | `ogb.d.ts` com 704 linhas | — | **substituído** pela linha 7: não há ponte, `window.ogb` sai | 6 e 7-C1 |
| 7 | **(substitui 5 e 6)** `git ls-files electron electron-builder.yml build rail.html` vazio; `window.ogb` só na lista fechada da catraca (e), a zero no 7-C1; `no-desktop-ratchet` verde | 572 arquivos em `electron/` | #123 (decisão), #150 (docs, ADRs, release, 6-cedo) | 6.1 a 6.11 (6c1, 6c2…), 7-C1 | 6 e 7 |

Critérios de verificação da spec fora da lista de aceite, também com PR:

| Critério | PRs até agora | Falta |
| --- | --- | --- |
| fixture no modo servidor (401/403 sem credencial, 200 com a pessoa) | #58, #59 | — (fecha com o 4b.7: sem opção de modo) |
| auth do turno, um teste por ponto | #117 | — |
| equivalentes da Q318 (pareamento→sessão, `service`→401, OAuth de MCP, `onBehalfOf`) | #108, #143, #145, #146, #131, #147 | 4b.3 e 4b.4 (loopback sem sessão 401; `service`) |
| recusas de partida (`https:`, `DMZ_DESKTOP_PARENT`, `DMZ_LOOPBACK_TRUST`, `DMZ_MODE=local`) | — | 4b.1 |
| módulos movidos de `electron/` | #110 | 6.1 |
| desktop: primeira tela, `https:`, `shellApi`, partição, canais | — | **cancelado** pela decisão `#sem-desktop-e-celular` |
| conferência na tela (dono e pessoa, Marinho e Marfim, larga e estreita: Configurações, Computadores, onboarding, avisos, barra lateral) | rodadas parciais nas ligações do passo 3 (#109, #149) | 7-C7, com tudo na `main` |
| ADR 0016 aceita e emendas 0005, 0009, 0010, 0011, 0012, 0014 | #54 | 6.11 (ADRs 0009, 0016, 0005, 0012, 0002) |
| charters sem a descrição dos dois modos | #54 | 6.11 e 7-C6 (varredura `git grep` do 7.8) |
| catálogo sem chaves órfãs (spec, passo 7) | #152 (1.002 chaves); #149 (CI dos testes de tela) | 7-C4 (2ª varredura depois do 6) |
| docs e receitas no modo servidor (spec, passo 7) | #152, #153 | 4b (README de verificação), 5.2 (`self-hosting`), 6.11, 7-C5 |
| telas que sobraram (CUA/Android do desktop, celular, pareamento, aba App, extensão, meetbot, frota, bot-link, backup) | extensão (#153: avisos de login), meetbot e frota nas rotas (#121, #147), celular nas rotas (#144) | 7-B2 (`PairPage` e `main.tsx`), 7-C2 (as demais) |
| migração | nenhuma (nada a provar) | registrar como fato |

### 7-C1a, a ponte do desktop sai dos leitores de `src/` (19/12)

Quatro grupos de arquivos sem cruzamento (156 arquivos de produto) deixam de ler `window.ogb`, `remoteClient` e `localDesktopPage`; no navegador esses ramos já eram inertes, então nada muda para quem usa. Antes de cada ramo sair, o caminho web foi provado por teste (cerca de 12 testes novos); os testes que só provavam o desktop saíram e os que chegam a comportamento web foram convertidos (lista no ledger). Saíram também o cartão de estrela (só o desktop local o mostrava), o texto "Updating My Cloud…" e o campo `remote_client` do `app_snapshot` (com `docs/analytics.md` e o mdx). Restam 161 leituras em 67 arquivos, de ações e telas só do desktop, para o 7-C1b e o 7-C2. `SettingsModal.keys.dom.test` falha também na `main` pura. Sem escalada de escopo.

### 7-B1, o cliente decide por permissão e não por `scopes` (19/12)

Cada leitura de `scopes`, `isOwnerOrAdmin` e `kind:"loopback"` no cliente passa a perguntar a permissão que a rota da tela exige (`bots.manage`, `bots.trust`, `server.manage`, `usage.manage`, `people.manage`), sem campo novo no fio. Quem tem um perfil parcial passa a ver o que a rota já permitia e a interface escondia; ninguém vê menos. Enquanto `/api/identity/me` não responde, o administrativo fica escondido. `ownerOrAdmin` sai de `src/` (menos o catálogo e a chave de erro do 4b.10). A página Pessoas deixa de ter a lista de login local, que já não era alcançável. O campo `scopes` no fio e a auditoria `session.revoke` (que passa a guardar a lista de permissões em `before`) saem num passo seguinte, depois do 4b.9. Pendências de produto, fora da 14-26: o botão "Conectar" do `HandoffSuggestion` continua levando a 403 para quem não tem `connectors.manage`, sem texto novo; e o `place-view` segue com um `role` que junta 5 permissões em vez de uma permissão por ação, porque o mapa ação→permissão não está verificado e mexe no `phone-protocol`. Sem escalada de escopo.

### 7-B1, passo final: `scopes` e `loopback` saem do fio (19/12)

O campo `scopes` deixa de existir na resposta de `/api/auth/session` e `/api/identity/me`, no registro de sessão e nas colunas de `sessions` e `script_tokens`; a variante `loopback` sai do tipo da resposta e do cliente. O cliente pergunta a permissão (`server.manage` para o perfil do servidor, `bots.manage` para o undo de memória do time). A linha de auditoria `session.revoke` não é emitida em modo servidor (`sessions.list()` é vazio) e fica como pendência de decisão. A mensagem `serverError.auth.lacksScope` fica para o 4b.10. Sem escalada de escopo.

### PRs da mudança até 19/12 (para o 7-C7 completar)

Passo 1 #54 · passo 2 #58, #59 · passo 3 #76 (3a), #77 (3b), #86 (3c), #109 (3d) · provas de segurança #108 · paridade #135 · 4a: #110 (módulos), #117 (auth do turno), #121 (lote A), #130 (lote C), #131 (lote B), #144 (lote D), #147 (lote E) · 4b.0 #143 (+ achados #145 e #146) · CI dos testes de tela #149 · planos e decisões #103, #123, #128 · em aberto: #150 (passo 6, primeira parte), #151 (passo 5), #152 e #153 (passo 7, ondas 1 e 2); 4b (`p4b1`, `p4b-par`) e 6c1/6c2 ainda sem PR.

### Resultado

(7-C7)

### Testes e gate

(7-C7: comandos do gate com o resultado literal, e o link do CI do PR final, com commit e jobs)

### Conferência

(7-C7: Marinho e Marfim, larga e estreita, dono e uma pessoa)

### Desvios

Já conhecidos, a confirmar no 7-C7: o passo 7 virou várias PRs (7-A1 a 7-A5 e as ondas B e C), sem mudança de escopo; PairPage e `main.tsx` só saem depois do 4b.1; critérios 5 e 6 da spec substituídos pela decisão sem desktop; `docs:build` do passo 7-A3 só no CI (`docs.yml`).

### Pendências

(7-C7: o teste do usuário na VM da 2026-12-12-09, pela web; a limpeza da máquina do usuário é o tempo 2, a pedido)
