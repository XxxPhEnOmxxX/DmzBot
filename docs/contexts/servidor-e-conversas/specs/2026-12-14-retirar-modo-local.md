# Spec — Retirar o modo local

Mudança 2026-12-14-26 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md) (Q295 a Q336, confirmado em 2026-12-14). ADR: [0016](../../../architecture/decisions/0016-somente-modo-servidor.md), aceita com esta spec. Absorve a 2026-12-14-22 (desktop cliente) e a 2026-12-14-11 (Tailscale). Base: a `main` com a 2026-12-13-05 reduzida (Q329) e a 2026-12-13-06 entregues. Insumos só de leitura: inventários geral, de testes e de desktop, o experimento da Q313 e os mapas de remoção dos passos 2 a 5 e 6a a 7 (scratch dos executores, resumidos no ledger da mudança).

## Emenda de 2026-12-19: sem desktop, critérios 5 e 6 substituídos

Pela decisão de 2026-12-18 ([sem desktop nem celular por enquanto](../../../changes/decisions.md#sem-desktop-e-celular)), o desktop não vira cliente do servidor: ele sai. O **passo 6b (desktop cliente) é retirado** e o **6a passa a ser o passo 6 único, "retirar o desktop"** (o [plano](../plans/2026-12-14-retirar-modo-local.md) tem os onze itens 6.1 a 6.11). Esta emenda muda critérios de aceite, então fica na spec, não só no relatório. O que a decisão não toca segue como estava.

- **Critérios 5 e 6 da seção "Verificação e mudança" saem** ("o instalador sem `resources/server` nem `resources/ui`" e "a ponte com exatamente as 11 chaves"). Entra um só: `git ls-files electron electron-builder.yml build rail.html` vazio; nenhum arquivo rastreado fora de `docs/` e `.superpowers/` importa `electron/`; `package.json` sem `electron*`, `main`, `package:*` nem `@trycua/cua-driver`; nenhum workflow cita `electron-builder`, `package-win`, `NSIS`, `windows-cua` ou `electron-smokes`; catálogo sem chave `native.*`; `window.ogb` só nas leituras da lista fechada da catraca (e) do `no-desktop-ratchet`, que o passo 7 leva a zero. Os critérios 1 a 4 não mudam.
- **Saem da verificação**, por não haver desktop: os testes de primeira tela, `https:` e `http://localhost` recusado no empacotado, `shellApi`, partição, as 11 chaves e a catraca de canais; o smoke do cliente com Electron; a conferência de que o instalador abre a primeira tela e conecta à VM da 2026-12-12-09 (Q327); `pnpm test:electron`, `pnpm package:win` e a verificação do Windows para o produto. As Q321 a Q325 e a Q327 ficam sem efeito.
- **Ordem dos passos:** 1, 2, 3, 4a, 4b, 6, 5, 7 (a spec dizia 1, 2, 3, 4a, 4b, 6a, 5, 6b, 7). A release passa a ser o rascunho com as notas e a imagem do servidor, sem instalador.
- **Charters:** a descrição do shell (ponte e capabilities) sai com o desktop no passo 6, não "no 6a e no 6b". O 7 só confere a sobra.
- **Passo 7:** as telas e leituras da ponte saem como o plano diz, em vários PRs: o que já saiu do servidor antes do 4b e do 6 vai primeiro; o resto espera cada um. Sem mudança de escopo.

## Emenda de 2026-12-20: critério 1 não lê registros históricos

O critério 1 pede que `DMZ_MODE`, `DESKTOP_MANAGED`, `DMZ_DEV_TRUST_LOCAL_BROWSER`, `SERVICE_ALLOW`, `ownerOrAdmin` e `LOOPBACK_SCOPES` não apareçam fora de `docs/history/`, `docs/changes/` e da mensagem de recusa. Specs, planos, ADRs e os registros de execução citam esses nomes para dizer o que saiu e por quê; reescrevê-los apagaria o registro. O critério passa a ser:

```sh
git grep -nwE "DMZ_MODE|DESKTOP_MANAGED|DMZ_DEV_TRUST_LOCAL_BROWSER|SERVICE_ALLOW|ownerOrAdmin|LOOPBACK_SCOPES" -- . \
  ':!docs/history' ':!docs/changes' ':!docs/contexts/**/specs/**' ':!docs/contexts/**/plans/**' \
  ':!docs/architecture/decisions' ':!docs/superpowers/plans' ':!.superpowers'
```

O resultado só pode conter:

- a recusa de partida e o texto dela (`server/identity/server-mode.ts`) e a documentação da recusa nos charters (`docs/contexts/identidade-e-acesso/context.md`, `docs/contexts/servidor-e-conversas/context.md`);
- testes e verificações que provam a recusa ou a ausência dessas variáveis (hoje: `server-mode.test.ts`, `server-mode.e2e.test.ts`, `identity/cli.test.ts`, `bot-box/env.test.ts`, `dev-server-env.test.ts`, `testing/fixture-default.test.ts`, `scripts/docker-image.test.ts`, `scripts/server-installer.test.ts`, `scripts/smoke-packaged-server.mjs`).

Qualquer outra ocorrência é uma falha do critério.

## Objetivo e experiência

O DmzBot passa a ter um modo só, o servidor da empresa. Some o modo local nos três sabores: o servidor embutido que o desktop sobe, o headless com o dono no loopback e o servidor com lista de e-mails. O desktop vira um cliente do servidor da empresa, sem servidor dentro.

Quem usa:
- **pessoa da empresa:** entra pela web `https:` da empresa ou pelo app do Windows, que pede o endereço da empresa e abre o login dela;
- **Owner e administradores:** configuram o servidor pela web, como hoje no modo servidor;
- **quem desenvolve:** roda o modo servidor no Windows com pessoas sintéticas, sem caixa até a 2026-12-14-28.

Resultado observável:
- o servidor recusa a partida sem `DMZ_PUBLIC_URL` `https:`, e com `DMZ_DESKTOP_PARENT` ou `DMZ_LOOPBACK_TRUST`; `DMZ_MODE` não existe mais;
- nenhuma requisição é autorizada por vir do loopback; a permissão vem só da pessoa;
- o instalador do Windows não leva servidor, interface React, motor de navegador, `cloudflared`, CUA nem Speech;
- o app abre a primeira tela, conecta a um servidor `https:` e mostra o login da empresa;
- `pnpm dev` mostra a interface logada como uma pessoa sintética;
- todo teste que sobe servidor o sobe no modo servidor.

## Escopo

**Sai** (Q302 a Q305, Q307, Q308, Q326, Q333):
- `DMZ_MODE` como interruptor; `DESKTOP_MANAGED` (`DMZ_DESKTOP_PARENT`); o loopback confiável e `DMZ_DEV_TRUST_LOCAL_BROWSER`; a confiança `service` e `SERVICE_ALLOW`; o atalho do CLI do dono; os escopos `admin` e `client`, `requiredScope`, `ownerOrAdmin` e `mayOrAdminScope`;
- o pareamento, as sessões locais (`server/sessions.ts`), `device-links`, o login por código antigo e a lista `DMZ_SIGNIN_EMAILS`/`DMZ_SIGNIN_MEMBER_EMAILS`;
- o celular inteiro (`companion/`, `server/phones/`, `phone-*`, telas, Android); fica `packages/phone-protocol`;
- meetbot, empréstimo e MCP emprestado, VM local, frota, bot-link, backup do workspace, extensão do Chrome, lugares e movimentação, Tailscale;
- o CUA do desktop, o controle de tela, a voz e o ditado locais, as rotas `local-computer`;
- no CLI: `dmzbot`/`start`/`setup`, `pair`, `devices`, `access`, `service`, `fleet`, `login`, `connect --code` e `token create/list/revoke` do headless ([decisão](../../../changes/decisions.md#cli-e-avisos-do-chief)), Caddy e domínio próprio do CLI; `serve` encolhe;
- `deploy/podman/`, `deploy/local/`, o `compose.yaml` da raiz, o pacote npm (`npm-package.yml`, `build-npm-package.mjs`, `update-npm.sh`);
- no desktop: o servidor embutido, o lease da pasta de dados, organização e backups, instalação de servidores, trilho e lugares, empréstimo, companion, CUA, voz, Android, telemetria sem destino, os alvos de macOS e Linux;
- na interface: o que só existia para o que sai, inclusive a ponte com o desktop fora das 11 chaves;
- os testes, fixtures, prévias, receitas, chaves de catálogo e páginas de documentação do que sai.

**Fica:**
- `server/computer-*` (tela virtual, observação, controle), os computadores VPS e `server/browser/desktop/` (Q307);
- `server/server-launcher.ts`, `data-dir*.ts`, `restart.ts`: são a entrada da imagem, apesar do nome;
- `owner create/recover`, `identity audit verify`, `config backups/restore`, `browser install/status`, `sentinel`; no headless, `doctor`, `run`, `send` com `DMZBOT_TOKEN`;
- `deploy/docker-compose.yml`, `install.sh`, `update.sh`, `deploy/box/`; `deploy/fly/` só perde a menção ao Cloud;
- `scripts/prepare-cloudflared.mjs`, `prepare-duckdb.mjs` e `bundle-server.mjs`, usados pelo `Dockerfile`;
- os drivers que o broker ainda não cobre, recusados pela declaração de credencial da 05 até a 2026-12-14-27 (Q328).

**Fronteiras:**
- **2026-12-13-06:** leva antes o que é só do Cloud. A lista “fica (modo local, 14-26)” do ledger dela é a fonte do que esta mudança retira entre bot-link, move, places, fleet, shared-computers, setup-import e `team/phone*`; o que ela não tiver retirado sai aqui.
- **2026-12-12-09 (Q336):** tem prioridade em `deploy/`; o passo 5 vem depois das tarefas de `deploy/` dela e o 6b depois da Tarefa 6 (`shellApi`). Os passos 2, 3, 4 e 6a não dependem dela.
- **2026-12-14-28:** é replanejada depois do passo 4, sobre o auth novo do turno e sem `admin`.
- **2026-12-13-11:** leva os departamentos (Q309); esta mudança não os toca.

**Fora do escopo:** o broker para os provedores que faltam (2026-12-14-27); a caixa obrigatória (2026-12-14-28); a volta de qualquer recurso retirado; mover `packages/phone-protocol` para `shared/`; o fluxo com e-mail falso no CI (Q319); a limpeza dos dados antigos da máquina do usuário (tempo 2, a pedido); qualquer leitura, conversão ou migração de dado antigo.

**Restrições:** nenhuma dependência nova; pacote que ficar sem uso sai do `package.json` e do lockfile; nenhuma migração.

## Design

### Entrega em PRs sequenciais (Q320, Q334, Q335)

Uma branch por passo, saída da `main` depois do merge do anterior; cada PR com gate inteiro, `full-ci` e Code Review do #8. A ordem é:

| Passo | Conteúdo |
| --- | --- |
| 1 | ADR 0016 aceita e charters (sem código) |
| 2 | fixture nos dois modos, `pnpm dev` no modo servidor e três pilotos |
| 3 | migração dos testes em lotes; a catraca da fixture desce |
| 4a | auth do turno, módulos que mudam de pasta e as folhas (recursos da Q305, celular, CUA e voz, pareamento e sessões, Tailscale) |
| 4b | núcleo: `DMZ_MODE`, `DESKTOP_MANAGED`, loopback, `service`, escopos, atalho do CLI |
| 6a | remoção no desktop, com as telas de `src/` que importam o que sai |
| 5 | CLI e `deploy/` |
| 6b | desktop cliente |
| 7 | interface, catálogos, documentação, charters e skills restantes |

### Passo 2: fixture e desenvolvimento

O experimento da Q313 provou o desenho no Windows, no Chrome 150 e no Electron 43:
- **Semente:** `server/testing/server-fixture.ts`, extraído de `identity-server.ts`, grava no `identity.db` o dono e pessoas por perfil, com sessão reautenticada e um token `dmzt_` por pessoa. O token é criado pela função de `script-tokens.ts` com um contexto de teste, sem duplicar SQL. A fixture devolve cookie e token da mesma pessoa (o dono, por padrão).
- **Pontos de entrada:** `launchVerificationServer`, `useIndexServer`, `launchRestartableServer` e `startIdentityServer` aceitam `serverMode`; com ele, repassam `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test` e um SMTP falso, sem `DMZ_DEV_TRUST_LOCAL_BROWSER`, e devolvem `auth { cookie, token, env }`.
- **Chamadas HTTP do teste:** `api(method, path, body)` em `node:http` (o `fetch` descarta o `Host`), com a sessão e os cabeçalhos de proxy reverso reescritos (`host`, `origin`, `x-forwarded-proto`).
- **Verbos do `control-dmz`:** os do dia a dia usam `DMZBOT_TOKEN`. Os administrativos (`ui flag`, bot com `instance`, configurações) usam a sessão da fixture por `api()`, porque o token de script nunca tem permissão administrativa. O cliente headless de produção não ganha modo de teste.
- **Rota de teste:** `POST /api/testing/internal-capability` continua só com a chave de build de teste.
- **Desenvolvimento:** `pnpm dev:server --server-mode` sobe o modo servidor com `DMZ_PUBLIC_URL` falsa; `pnpm dev:seed` semeia o dono e uma pessoa e grava a sessão num arquivo da pasta de dados de dev; o proxy do Vite, com esse arquivo, reescreve `host`, `origin`, `x-forwarded-proto` e `cookie`; sem ele, o proxy é o de hoje. `pnpm dev:desktop` abre o Vite por `ELECTRON_START_URL`. O servidor não relaxa nenhuma regra.
- **Caixa:** o modo servidor só exige a caixa na 2026-12-14-28. Até lá a fixture roda no Windows sem gancho e deixa o ambiente aberto para a chave do gancho, que a 14-28 liga.
- **`control-dmz ui`:** com `serverMode`, sobe o Vite com o proxy da sessão e abre o navegador nele.
- **Catraca nova:** `scripts/testing/fixture-mode-ratchet.test.ts` lista os arquivos de teste que sobem servidor sem `serverMode`; só desce.

### Passo 3: migração dos testes (Q314, Q317, Q318)

- Cerca de 344 arquivos migram em lotes de cerca de 8 mil linhas; o primeiro lote é o dos 16 `server/index*.test.ts` (`useIndexServer`), por trocar a fixture compartilhada.
- Os que pareiam ou usam `DMZ_DESKTOP_PARENT` como atalho de dono são reescritos com a pessoa da fixture.
- Os testes que só existem para o que sai não migram: saem no passo 4 com o módulo.
- Último PR do passo: o padrão dos pontos de entrada vira `serverMode: true`, e os que restam no modo local passam a `serverMode: false` explícito, até saírem no passo 4.
- Cada invariante de segurança coberta por um teste que sai ganha antes o equivalente no modo servidor, nomeado no ledger. Faltam hoje: pareamento → sessão, `DMZ_LOOPBACK_TRUST=service` e o token de mutação do desktop.

### Passo 4: servidor

**4a**, na ordem:
1. **Auth do turno** ([#turno-com-trust-service](../../../changes/decisions.md#turno-com-trust-service)): `RequestAuth` ganha `kind: "turn"`, sem `scopes` nem `trust`; o turno é autorizado só por `mayTurn` e `turn-actor`. Cada ponto que hoje distingue o dono do turno pela marca `service` responde “não é dono” ao turno, com teste: `ownerOrAdmin`/`may`, `department-access`, `boat-sign-in-host`, `claude-sign-in-viewer`, `git-credential`, `place-inbox` e `viewerFor`.
2. **Módulos que mudam de pasta:**
   - `electron/egress-addresses.mjs`, `device-link-protocol.mjs`, `skill-folder-plan.mjs` e `data-dir-lease.mjs` vão para `server/` ou `shared/`, com os testes;
   - os auxiliares de `server-address.mjs` usados fora de `electron/` (`isLoopbackHost`, `isPrivateHost`, `allowedServerOrigin`) e `QUIET_MS` vão para `shared/` ou para quem os usa.
   - Uma catraca nova lista os imports de `electron/` vindos de `server/`, `shared/`, `src/` e `scripts/`.
3. **Folhas:** recursos da Q305, celular, CUA e voz do desktop, pareamento e sessões locais (o tipo `SessionRecord` vai para `server/identity/` antes de `server/sessions.ts` sair), lista de e-mails, Tailscale.
   - Cada folha sai com as rotas, as linhas `off` da tabela, os testes e o que ela usava no `index.ts`.
   - O `desktop-viewer` sai se só servir à tela do desktop por loopback; fica se servir à tela virtual do servidor ou a um VPS. O executor confere e registra no ledger.
   - A injeção da ferramenta `local-computer` nos drivers é apagada, sem trocar o comportamento das demais ferramentas.

**4b**, núcleo, por último:
- `readServerMode` sai; a recusa de partida passa a ser incondicional (`https:` em `DMZ_PUBLIC_URL`; recusa de `DMZ_DESKTOP_PARENT` e `DMZ_LOOPBACK_TRUST`); `PER_PERSON` e `SEPARATES` viram constantes verdadeiras e os ramos se simplificam;
- saem `DESKTOP_MANAGED` (29 arquivos), o loopback confiável, `service`, os escopos, `ownerOrAdmin` e o atalho do CLI. Cada uso de `ownerOrAdmin` vira `may(auth, "<permissão>")`; a permissão de cada um fica no plano;
- o descritor público perde `remoteSessions`, `install`, `extension` e `jobs`;
- a fixture perde a opção `serverMode` e a catraca dela sai; `admin-scope-ratchet` chega a zero e sai.

CI que o passo 4 ajusta:
- `smoke-packaged-server` passa a provar o bundle da imagem no modo servidor só no que se prova sem sessão: partida, recusas, `health`, descritor e 401/403. O comportamento autenticado fica com a fixture;
- o job do Compose do `docker.yml` fica no que se prova sem sessão (Q319); o job da caixa real ganha `DMZ_PUBLIC_URL`;
- saem do CI e do `test:electron` os testes que sobem o servidor embutido (Q335).

### Passo 6a: desktop sem servidor

- O app abre o servidor `https:` salvo, ou a página estática de hoje com o menu Servidor; “Adicionar pelo link” salva e navega para a origem, não para `/pair`.
- Saem os grupos de módulos do inventário (servidor embutido e dados locais, CUA, tela, voz, Android, empréstimo, companion, Tailscale, organização e backups, instalação de servidores, lugares, trilho, telemetria sem destino) e os canais deles em `main.mjs` e `preload.cjs`.
- No `src/`, saem as telas que importam esses módulos (Q334), com `ogb.d.ts`, a entrada `rail` do Vite e as prévias.
- As chaves `native.*` órfãs e as chaves dessas telas saem, com `--record-hashes`.
- O empacotamento fica só com o NSIS do Windows, sem `ui`, servidor, companion, skills, Android nem binários do servidor; `after-pack.mjs`, `build/` e os workflows e jobs de macOS e Linux saem.
- A skill `windows-release` muda neste passo.
- A janela sem desktop entre o 4b e o 6a não tem release (Q335).

### Passo 5: CLI e `deploy/`

- O CLI fica com o que lista “Fica”; `serve` sobe o servidor sem pareamento, LAN, Tailscale nem Caddy.
- `deploy/` perde Podman, `deploy/local/`, o `compose.yaml` da raiz, a lista de e-mails, `access add` e o texto de pareamento; o pacote npm sai.
- `deploy/docker-compose.yml` e os testes do instalador ficam como a 2026-12-12-09 os deixar, sem `DMZ_MODE`.

### Passo 6b: desktop cliente (Q321 a Q325)

- **Primeira tela e erros:** a primeira tela (“Endereço da sua empresa”) e as telas “Servidor indisponível”, “Baixar o app” e “Atualize o app” são páginas estáticas em `electron/`, com CSP fechada e os tokens do DESIGN.md, desenhadas por mockup e Impeccable. A tela de partida é revista para os mesmos tokens.
- **Conectar:** a conexão aceita só `https:`; `http://localhost` e `http://127.0.0.1` só fora do empacotado. A sonda lê o descritor e o `shellApi { min, minSecure }`. Abaixo de `min`, a tela “Baixar o app”; abaixo de `minSecure`, “Atualize o app”; sem `shellApi`, o servidor não é compatível.
- **Sessão por servidor:** uma partição `persist:` por servidor salvo; esquecer o servidor limpa só a partição dele.
- **Ponte e canais:** a ponte tem as 11 chaves da Q324 em qualquer origem. `bridge-contract.json` passa à regra “o conjunto só muda junto com o `shellApi`”. Uma catraca compara os canais de IPC com a lista fixa. `local-origin.cjs` e `capabilities.cjs` saem.
- **Menu nativo:** lista de servidores, adicionar, esquecer com confirmação, abrir ao iniciar, diagnóstico, registros e atualizações. Idioma, tema e moldura seguem a página.
- **Downloads e links:** downloads pelo tratamento padrão; deep links só `dmzbot://thread` e `dmzbot://bot` no servidor ativo; `window.open` e links externos só `https:` pelo navegador do sistema.
- **Smoke:** um smoke do cliente, com Electron real, sobe a fixture no modo servidor em `http://127.0.0.1` e confere a primeira tela, a conexão, a partição, o `shellApi`, as 11 chaves e a lista de canais.

### Passo 7: interface e documentação

- `remoteClient` e `localDesktopPage` são resolvidos como cliente remoto; as leituras de chaves da ponte fora das 11 perdem o ramo do desktop e ficam com o caminho da web.
- Saem as telas que sobraram: CUA e Android do desktop, celular, pareamento, aba App, extensão, meetbot, frota, bot-link e backup.
- As chaves órfãs saem por busca de uso, com uma lista revisada para as chaves montadas dinamicamente.
- A documentação vai à instalação por empresa da 2026-12-12-09; as receitas de verificação que sobrarem passam ao modo servidor.

## Interfaces e UX

- **Contratos que saem:** as rotas de pareamento, sessões locais, celular, empréstimo, frota, bot-link, backup, extensão, meetbot, lugares, movimentação, `local-computer` e `cli-login`, com as linhas da tabela de permissões. Uma rota retirada responde como rota sem regra (ADR 0010).
- **Contratos que mudam:** `RequestAuth` perde `loopback`, `scopes` e `trust` e ganha `kind: "turn"`; o descritor público perde quatro capacidades; a ponte do desktop passa a 11 chaves.
- **Telas novas:** só as quatro páginas estáticas do 6b, em en e pt-br, Marinho e Marfim, larga (1440 px) e estreita (390 px), com foco visível, contraste conferido e textos do catálogo.
- **Telas que mudam:** Configurações, Computadores, onboarding, avisos e barra lateral perdem as entradas do que saiu; a conferência na tela confirma que o resto não mudou.

## Segurança e operação

- **Superfície:** saem a confiança por endereço (loopback dono e `service`), o atalho do CLI, os escopos de compatibilidade, o pareamento por código, o celular, o empréstimo e as pontes de dispositivo. Toda requisição é de uma pessoa, de um token de pessoa ou do turno com `mayTurn`.
- **Turno:** nunca é tratado como dono.
- **Desktop:** guarda só a lista de servidores e as partições; não guarda segredo de servidor fora do cookie da partição. A lista fixa de canais impede reabrir capacidade local pelo IPC.
- **Falhas de partida:** um servidor configurado com as variáveis retiradas falha cedo com mensagem que diz o que tirar.
- **Dados:** nenhum arquivo é lido, gravado ou apagado pela remoção; a limpeza da máquina do usuário é o tempo 2, a pedido, com alvo nomeado e backup conferido.
- **Logs:** não ganham segredo; os testes de catraca de credenciais seguem valendo.

## Verificação e mudança

- **TDD onde algo muda:**
  - fixture: um teste sem credencial recebe 401/403 no modo servidor;
  - auth do turno: um teste por ponto;
  - recusas de partida;
  - módulos movidos;
  - desktop: primeira tela, `https:`, `shellApi`, partição, 11 chaves, catraca de canais, `http://localhost` recusado no empacotado.
  - Retiradas puras não ganham teste de ausência; os testes do que sai saem junto, com o equivalente das invariantes de segurança (Q318).
- **Gate de cada PR**, com `full-ci`: lint, typecheck, `i18n:check` e testes focados com `--maxWorkers=2` na máquina; suíte, build e e2e no GitHub Actions. Nos passos 6a e 6b também `pnpm test:electron`, `pnpm package:win` e a verificação do Windows que o job `static` pedir.
- **Conferência na tela:** pela skill `verify-dmz`, no modo servidor com a fixture (dono e uma pessoa): conversa, sala, bot novo, acesso ao bot e troca de dono como antes, em Marinho e Marfim, larga e estreita, nas telas que perderam ramos. No 6b, o instalador abre a primeira tela e conecta à VM da 2026-12-12-09 (Q327).
- **Critérios de aceite:**
  - `git grep -nwE "DMZ_MODE|DESKTOP_MANAGED|DMZ_DEV_TRUST_LOCAL_BROWSER|SERVICE_ALLOW|ownerOrAdmin|LOOPBACK_SCOPES"` vazio fora de `docs/history/`, `docs/changes/` e da mensagem de recusa;
  - nenhum `kind: "loopback"` em `server/`;
  - `admin-scope-ratchet` e `fixture-mode-ratchet` não existem mais;
  - `git ls-files companion deploy/podman deploy/local` vazio;
  - o instalador sem `resources/server` nem `resources/ui`;
  - a ponte com exatamente as 11 chaves.
- **ADRs:** a ADR 0016 é aceita com esta spec e corrigida em dois pontos: a caixa no Windows passa a depender da 2026-12-14-28, e a ordem dos passos é 1, 2, 3, 4a, 4b, 6a, 5, 6b, 7. As emendas às ADRs 0005, 0009, 0010, 0011, 0012 e 0014 entram no passo 1.
- **Charters:** os de Servidor e conversas, Identidade, Interface e desktop, Distribuição e operação, Integrações e Provedores mudam no passo 1 no que descreve os modos. A descrição do shell (ponte e capabilities) muda no 6a e no 6b. O 7 só confere a sobra.
- **Migração:** nenhuma; não há instalação funcionando.
