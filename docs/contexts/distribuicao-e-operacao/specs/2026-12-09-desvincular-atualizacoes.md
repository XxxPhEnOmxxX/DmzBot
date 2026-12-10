# Spec — Desvincular as atualizações do OpenMausBot

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-09-04 |
| Contexto principal | [Distribuição e operação](../context.md) |
| Também toca | [Interface e desktop](../../interface-e-desktop/context.md), [Servidor e conversas](../../servidor-e-conversas/context.md) |
| Grilling | [.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/grilling.md](../../../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/grilling.md) |
| Estado | aprovada em 2026-12-10 |

## Objetivo e experiência

Hoje um DmzBot instalado busca versões no repositório público do OpenMausBot. O desktop baixaria e instalaria o OpenMausBot. O servidor sugeriria comandos que instalam o OpenMausBot por cima. O deploy em VPS baixa a imagem e os scripts do upstream.

Depois desta mudança, nenhuma instalação do DmzBot consulta o upstream para se atualizar:

- O desktop informa que as atualizações desta versão são manuais.
- O servidor responde "atualização manual" sem acessar a rede.
- Os scripts de VPS só rodam com uma imagem informada explicitamente.

Critério de sucesso: nenhuma requisição de atualização sai para o GitHub do upstream, e nenhuma tela mostra erro por isso.

## Escopo

**Incluído:**

- **Origem única.** Uma configuração tipada da origem das atualizações, compartilhada pelo desktop e pelo servidor (Q10).
- **Desktop no modo manual** (Q1, Q9).
- **Servidor no modo manual** (Q5b, Q11).
- **Deploy sem origem do upstream** (Q12).
- **Teste de guarda contra referências ao upstream** (Q13).

Pela mesma regra das Q9 e Q12, também entram os canais de atualização e instalação que o mapeamento encontrou fora dos três arquivos citados no grilling:

- `deploy/podman/install.sh`, `deploy/update-npm.sh` e `deploy/local/Dockerfile`, com imagem base do upstream;
- `electron/package-install-command.mjs`, que baixa o AppImage do upstream para atualizar no Linux;
- o comando de instalação em VPS sugerido por `src/lib/bot-sandbox.ts`;
- `scripts/verify-linux-package.mjs`, que hoje exige um feed apontando para o upstream.

**Excluído** (grilling, seção Fora do escopo):

- canal e imagem próprios do servidor (11);
- telemetria (05, 06);
- conteúdo remoto (06 a 08);
- identidade (09), que inclui o campo `repository` do `package.json`, o `maintainer` do pacote Linux e os links de issues nos catálogos de texto;
- nuvem e connector (10);
- os workflows de `.github/`, inclusive `release.yml` e `package-win.yml`, que conferem o feed do upstream e passam a falhar se forem executados. Eles não rodam no fork sem os segredos do upstream.

**Restrição:** não há instalação do DmzBot em uso, então não há migração (Q14).

## Design

**Origem das atualizações.**

- O módulo `electron/update-source.mjs` exporta `UPDATE_SOURCE` para o desktop, com tipos em `electron/update-source.d.mts`; o servidor lê `shared/update-source.ts`, porque o app empacotado não leva `shared/` e a catraca de camadas não aceita import do servidor para `electron/`. Um teste exige que as duas origens sejam iguais (revisão de 2026-12-10, em `docs/changes/decisions.md`).
- A união é `{ kind: "none" } | { kind: "github", owner, repo } | { kind: "url", url }`, e o valor atual é `{ kind: "none" }`.
- O módulo fica em `electron/` pelo padrão que o projeto já usa: o servidor importa módulos `.mjs` do Electron com tipos em `.d.mts`, como `electron/server-address.mjs`. O pacote do desktop não leva `shared/`.
- Só `none` tem comportamento nesta mudança. As outras formas ficam declaradas para a mudança 11.

**Desktop.**

- `electron-builder.yml` passa a ter `publish: null`. Com o valor nulo explícito, o electron-builder não gera `app-update.yml` nem feeds `latest*.yml`. Se o bloco fosse só removido, ele deduziria o GitHub do `repository` do `package.json` sempre que houvesse `GH_TOKEN` no ambiente (`app-builder-lib` 26.15.3, `getPublishConfigs`).
- Em `electron/updater.mjs`, com a origem `none`, `startUpdater` para antes de carregar o electron-updater:
  - publica o estado `{ status: "manual" }`;
  - não cria coordenador;
  - não agenda verificações.
- A verificação manual vira operação sem efeito, como já acontece sem coordenador.
- `electron/package-install-command.mjs` não oferece download do AppImage com a origem `none`.

**Servidor.**

- Com a origem `none`, `createUpdateChecker` responde sem rede um `UpdateCheck` com `manual: true`, sem `latest`, `command` nem `restart`.
- `serverUpdateStatus` devolve o modo `none`.
- A rota `/api/updates/check` não muda de forma.
- Os outros consumidores de `UpdateCheck` tratam `manual` como "nada a atualizar":
  - `server/self-doctor.ts` e `server/host/self-help-host.ts`;
  - `server/cli-updates.ts`, `server/engine-updates.ts` e `server/image-engines.ts`;
  - `electron/update-all-run.mjs`.

**Deploy.**

- `deploy/install.sh` deixa de ter imagem, releases e scripts do upstream como padrão. Sem `OMB_INSTALL_IMAGE`, ele para antes de qualquer download, com uma mensagem que explica como informar a imagem.
- `deploy/update.sh` só aceita a imagem do mesmo repositório que estiver em `OMB_IMAGE`, sempre fixada por digest. Ele não consulta `stable.json` nem releases sem `OMB_STABLE_URL` ou `OMB_NEWEST_URL`.
- `deploy/docker-compose.yml` passa a exigir `OMB_IMAGE` (`${OMB_IMAGE:?…}`), como o compose que o instalador já gera.
- `deploy/.env.example`, `deploy/podman/install.sh`, `deploy/update-npm.sh` e `deploy/local/Dockerfile` seguem a mesma regra.
- Revisão de 2026-12-10: os scripts são só travados. Os fluxos de canal, release e registro do ghcr.io ficam no código, sem caminho até eles, e a reescrita fica com a mudança 11.

**Guarda.**

- O teste `scripts/testing/upstream-ref-ratchet.test.ts` conta as ocorrências de `milind-soni` por arquivo. Ele percorre `server/`, `electron/`, `src/`, `shared/`, `deploy/` e `electron-builder.yml`, sem testes nem fixtures de e2e.
- Ele falha quando um arquivo novo cita o upstream ou quando uma contagem sobe.
- A lista inicial contém só as ocorrências das mudanças 05 a 11 (a 11 com os ramos travados dos scripts de deploy), cada arquivo anotado com a mudança dona.
- O teste é registrado em `scripts/tighten-ratchets.mjs` para que a lista desça sozinha.

## Interfaces e UX

**Tipos.**

- `UpdaterState.status` em `src/types/ogb.d.ts` ganha `"manual"`.
- `UpdateCheck` em `server/update-check.ts` e `ServerUpdateCheck` em `src/lib/server-update.ts` ganham `manual?: true`, nos dois lados.

**Configurações → Atualizações** (`src/components/AppSettingsRows.tsx`):

- com o estado `manual`, `UpdatesRow` mostra a versão e o texto da chave nova `settings.updates.manual`, sem botão de verificar;
- `AutoUpdatesRow` não aparece;
- o estado `manual` nunca é exibido como "você está na versão mais recente".

**Menu do perfil e linha de atualização do servidor** (`src/lib/server-update.ts`, `src/components/ServerUpdateRow.tsx`, `src/components/SidebarProfileMenu.tsx`):

- com `manual`, mostram o texto da chave nova `sidebar.update.manual`;
- não mostram o comando sugerido (`sidebar.update.how*`) nem o botão "Atualizar servidor".

**Textos.** As chaves novas existem em inglês e pt-br. As demais línguas usam o inglês até serem traduzidas, como o catálogo já prevê.

## Segurança e operação

A mudança remove um caminho pelo qual código de terceiros chegaria às instalações do DmzBot sem revisão: um release do upstream instalado por cima. Nenhum segredo é criado ou lido. O deploy em VPS deixa de funcionar sem imagem explícita, e isso é intencional, porque ainda não existe imagem própria (mudança 11). Logs e erros não mudam, exceto a mensagem nova de imagem ausente nos scripts.

## Verificação e mudança

**Testes primeiro.** Cada item abaixo falha antes da implementação:

- `electron/updater.test.mjs`: com a origem `none`, nenhum timer, nenhum `require` do electron-updater e o estado `manual`.
- `server/update-check.test.ts`: resposta `manual` sem chamar `fetch`.
- `server/server-update.test.ts`: o modo é `none`.
- `src/lib/server-update.test.ts`, `src/components/SettingsModal.updates.test.ts` e `src/components/AutoUpdatesRow.dom.test.ts`: o texto manual aparece, e o botão e o comando não aparecem.
- Os testes de `scripts/testing/` dos scripts de deploy: param sem imagem explícita e aceitam uma imagem fora do upstream fixada por digest.
- `scripts/testing/upstream-ref-ratchet.test.ts`.

**Gate completo:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm i18n:check`.

**Conferências fora dos testes:**

- **Servidor:** `/api/updates/check` numa [fixture isolada](../../../verification/README.md) responde `manual: true`, sem requisição ao GitHub no log.
- **Pacote:** um build não empacotado do Windows (`--dir`) não contém `resources/app-update.yml`.
- **Tela:** o Impeccable confere Configurações → Atualizações e o menu do perfil em Midnight e Daylight, em tela larga e estreita.

**Critérios de aceite:**

1. Nenhum caminho de atualização do desktop, do servidor ou do deploy consulta o upstream.
2. A tela de atualizações não mostra erro nem "versão mais recente".
3. Os scripts de VPS param sem imagem explícita.
4. O teste de guarda passa, com exceções limitadas às mudanças 05 a 11.
5. O gate completo passa.

**Documentação na entrega:**

- O charter de [Distribuição e operação](../context.md) troca a dívida "Atualização aponta para o upstream" pela origem `none` e pelo teste de guarda.
- O charter de [Interface e desktop](../../interface-e-desktop/context.md) registra o estado `manual` do atualizador.
