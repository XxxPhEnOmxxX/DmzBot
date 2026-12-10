# Plano — Desvincular as atualizações do OpenMausBot

> Execução inline, nesta sessão, conforme o [contrato](../../../../AGENTS.md): subagentes só para leitura e revisão. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** nenhuma instalação do DmzBot (desktop, servidor, VPS) busca atualizações no OpenMausBot.

**Arquitetura:**

- Uma origem tipada, `electron/update-source.mjs`, com o valor `{ kind: "none" }`, lida pelo atualizador do desktop e pelo verificador do servidor.
- O desktop e o servidor ganham um modo manual, sem rede.
- Os scripts de deploy passam a exigir imagem e fonte explícitas.
- Um teste-catraca impede referências novas ao upstream.

**Stack:** Node 24, TypeScript com type stripping no servidor, ESM `.mjs` no Electron, React, Vitest, POSIX sh e bash nos scripts de deploy.

**Spec:** [2026-12-09-desvincular-atualizacoes.md](../specs/2026-12-09-desvincular-atualizacoes.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/grilling.md).

## Restrições globais

- A origem `github` usa owner e repo vindos da configuração; nenhum arquivo de runtime ganha a string `milind-soni`.
- A forma `url` lê um JSON no formato do `stable.json` (`{ "version", "releaseUrl"? }`). É a consequência mínima da Q10, sem uso nesta mudança.
- Imports só de tipo usam `import type`.
- Comentários só onde o código não diz sozinho, conforme o `AGENTS.md`.
- Textos novos entram em `src/locales/en.json` e `src/locales/pt-br.json`, sem tocar em `source-hashes.json`, porque chave nova não tem hash.
- Commits locais ao fim de cada tarefa, com autoria de Isaque Gonsalves e sem coautoria, no formato `tipo(contexto): resumo (2026-12-09-04)`. Sem push.

## Tarefas

### Tarefa 1: origem tipada e atualizador do desktop no modo manual

**Arquivos:**

- Criar `electron/update-source.mjs` e `electron/update-source.d.mts`.
- Modificar `electron/updater.mjs` (`view`, `startUpdater`), `src/types/ogb.d.ts` (`UpdaterState.status`) e `electron-builder.yml` (bloco `publish` e o comentário acima dele).
- Testar com `electron/updater.test.mjs`.

**Interfaces produzidas:**

- `UPDATE_SOURCE: UpdateSource`.
- `type UpdateSource = { kind: "none" } | { kind: "github"; owner: string; repo: string } | { kind: "url"; url: string }`.
- Estado do atualizador `{ status: "manual" }`.

- [ ] **Passo 1: teste que falha.** Em `electron/updater.test.mjs`, acrescentar ao `fixture` (`vi.hoisted`) o campo `source: { kind: "github", owner: "acme", repo: "bot" }` e o mock abaixo, depois do mock de `node:module`:

```js
vi.mock("./update-source.mjs", () => ({ get UPDATE_SOURCE() { return fixture.source; } }));
```

No `afterEach`, restaurar `fixture.source = { kind: "github", owner: "acme", repo: "bot" }`. Novo teste:

```js
it("with no update source, stays manual: no updater module, no timers, no lookups", async () => {
  fixture.source = { kind: "none" };
  const rule = mainRule();
  const shown = page(LOCAL);
  rule.show(shown);
  const { updater, autoUpdater, handlers } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow({ webContents: shown.webContents });
  updater.startUpdater();
  expect(vi.getTimerCount()).toBe(0);
  await handlers.get("update:check")(shown.event);
  await settle();
  expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  expect(await handlers.get("update:get-state")(shown.event)).toEqual({ status: "manual" });
});
```

- [ ] **Passo 2: confirmar a falha.** Rodar `npx vitest run electron/updater.test.mjs -t "no update source"`. Esperado: FAIL, porque o módulo `./update-source.mjs` não existe.

- [ ] **Passo 3: implementação.** Criar `electron/update-source.mjs`:

```js
/** Where this build looks for its own updates. "none": updates are installed by hand. */
export const UPDATE_SOURCE = Object.freeze({ kind: "none" });
```

Criar `electron/update-source.d.mts`:

```ts
export type UpdateSource =
  | { kind: "none" }
  | { kind: "github"; owner: string; repo: string }
  | { kind: "url"; url: string };
export declare const UPDATE_SOURCE: UpdateSource;
```

Em `electron/updater.mjs`, importar `import { UPDATE_SOURCE } from "./update-source.mjs";`. No início de `view()`, acrescentar `if (state.status === "manual") return { status: "manual" };`. Em `startUpdater`, logo depois do bloco `if (!app.isPackaged) { … }`:

```js
  if (UPDATE_SOURCE.kind === "none") {
    updaterCoordinator = null;
    setState({ status: "manual" });
    return;
  }
```

Em `setAutomatic`, a chamada a `updaterCoordinator?.check()` já é nula sem coordenador; não muda. Em `src/types/ogb.d.ts`, acrescentar à união `status` de `UpdaterState`, depois de `"error"`, a linha `| "manual"` com o comentário `/** this build has no update source: new versions are installed by hand */`. Em `electron-builder.yml`, trocar o bloco `publish:` e o comentário das linhas 9 a 18 por:

```yaml
# null, never absent: without a value electron-builder infers GitHub from package.json's repository whenever GH_TOKEN is
# set (app-builder-lib getPublishConfigs). No feed is written, so the app has no app-update.yml.
publish: null
```

- [ ] **Passo 4: rodar.** `npx vitest run electron/updater.test.mjs`. Esperado: PASS em todos os testes, os antigos com a origem `github` do fixture.

- [ ] **Passo 5: commit.** `git add electron/update-source.mjs electron/update-source.d.mts electron/updater.mjs electron/updater.test.mjs src/types/ogb.d.ts electron-builder.yml` e `git commit -m "feat(distribuicao): atualizador do desktop no modo manual (2026-12-09-04)"`.

### Tarefa 2: telas do desktop no modo manual

**Arquivos:**

- Modificar `src/components/AppSettingsRows.tsx` (`UpdatesRow`, `AutoUpdatesRow`), `src/components/SidebarProfileMenu.tsx` (linha do atualizador, perto da linha 191), `src/locales/en.json` e `src/locales/pt-br.json`.
- Testar com `src/components/SettingsModal.updates.test.ts` e `src/components/AutoUpdatesRow.dom.test.ts`.

**Interfaces:** consome o estado `{ status: "manual" }` da Tarefa 1. Produz a chave `settings.updates.manual`.

- [ ] **Passo 1: testes que falham.** Em `SettingsModal.updates.test.ts`:

```ts
it("says updates are manual in a build without an update source, with nothing to press", () => {
  const html = render({ status: "manual" });
  expect(html).toContain("Updates are manual in this version: install each new version yourself.");
  expect(html).not.toContain("<button");
  expect(html).not.toContain("latest version");
});
```

Em `AutoUpdatesRow.dom.test.ts`, um caso que reaproveita `mount` e `toggle` do arquivo, com a ponte respondendo o estado manual:

```ts
it("hides the automatic-updates switch in a build whose updates are manual", async () => {
  Object.assign(window, { ogb: { updater: { check: vi.fn(), install: vi.fn(), setAutomatic: vi.fn(),
    onState: (cb: (state: UpdaterState) => void) => { cb({ status: "manual" }); return () => {}; } } } });
  await mount();
  expect(toggle()).toBeNull();
  expect(host.textContent).not.toContain("Install updates automatically");
});
```

- [ ] **Passo 2: confirmar a falha.** `npx vitest run src/components/SettingsModal.updates.test.ts src/components/AutoUpdatesRow.dom.test.ts`. Esperado: FAIL; hoje o estado cai em "latest" e mostra o botão.

- [ ] **Passo 3: implementação.**
  - Em `UpdatesRow`, logo depois de `if (!s || !updater) return null;`, acrescentar `if (s.status === "manual") return <SettingRow title={title} subtitle={t("settings.updates.manual")} />;`.
  - Em `AutoUpdatesRow`, depois do `return null` existente, acrescentar `if (s.status === "manual") return null;`.
  - Em `SidebarProfileMenu.tsx`, na função da linha do atualizador (a que faz `if (!updater || !state) return null;`), acrescentar logo depois `if (state.status === "manual") return null;`.
  - Em `en.json`, ao lado de `settings.updates.fromPackage`, acrescentar `"settings.updates.manual": "Updates are manual in this version: install each new version yourself."`.
  - Em `pt-br.json`, acrescentar `"settings.updates.manual": "As atualizações desta versão são manuais: instale cada versão nova por conta própria."`.

- [ ] **Passo 4: rodar.** Os dois testes do passo 2, mais `npx vitest run src/components/SidebarProfileMenu` e `pnpm i18n:check`. Esperado: PASS.

- [ ] **Passo 5: commit.** `git commit -m "feat(interface): tela de atualizações no modo manual (2026-12-09-04)"`, com os arquivos da tarefa.

### Tarefa 3: Linux sem download do upstream

**Arquivos:**

- Modificar `electron/package-install-command.mjs` (`APPIMAGE_URL` e a mensagem da linha 69) e `scripts/verify-linux-package.mjs` (`requireUpdaterTarget`).
- Testar com `electron/package-install-command.node-test.mjs`, que usa `node:test`.

**Interfaces:** consome `UPDATE_SOURCE`.

- [ ] **Passo 1: teste que falha.** Em `electron/package-install-command.node-test.mjs`, trocar a importação de `APPIMAGE_URL` por `appImageUrl` e a asserção da linha 54 por:

```js
  assert.ok(!foreignPackageMessage("deb", arch).includes("github.com"), "a build without an update source offers no download");
```

E acrescentar:

```js
test("the portable build comes from the configured GitHub source only", () => {
  assert.equal(appImageUrl({ kind: "github", owner: "acme", repo: "bot" }), "https://github.com/acme/bot/releases/latest/download/OpenMausBot.AppImage");
  assert.equal(appImageUrl({ kind: "none" }), null);
});
```

- [ ] **Passo 2: confirmar a falha.** `node --test electron/package-install-command.node-test.mjs`. Esperado: FAIL; `appImageUrl` não existe.

- [ ] **Passo 3: implementação.**
  - Trocar a constante por uma função `appImageUrl(source = UPDATE_SOURCE)`:
    - com `github`, devolve `https://github.com/${source.owner}/${source.repo}/releases/latest/download/OpenMausBot.AppImage`;
    - nos demais casos, devolve `null`.
  - A frase da linha 69 só é incluída quando a URL não é `null`.
  - Em `scripts/verify-linux-package.mjs`, `requireUpdaterTarget` passa a falhar quando `app-update.yml` **existe**, com a mensagem `${label} ships app-update.yml, but this build has no update source`.

- [ ] **Passo 4: rodar.** `node --test electron/package-install-command.node-test.mjs`. Esperado: PASS.

- [ ] **Passo 5: commit.** `git commit -m "feat(distribuicao): Linux sem AppImage do upstream (2026-12-09-04)"`.

### Tarefa 4: verificador do servidor no modo manual

**Arquivos:**

- Modificar `server/update-check.ts`, `server/server-update.ts` (`serverUpdateStatus`) e `server/routes/update-check.ts` (as duas chamadas a `createUpdateChecker`, linhas 117 e 135, sem mudança de forma).
- Testar com `server/update-check.test.ts` e `server/server-update.test.ts`.

**Interfaces produzidas:**

- `updateUrls(source: { owner: string; repo: string }): { latest: string; stable: string }`.
- Opção `source?: UpdateSource` em `createUpdateChecker`, com padrão `UPDATE_SOURCE`.
- `UpdateCheck.manual?: true`.

- [ ] **Passo 1: testes que falham.** Em `server/update-check.test.ts`:
  - Trocar a importação de `LATEST_RELEASE_URL` e `STABLE_CHANNEL_URL` por `updateUrls`.
  - Declarar `const SOURCE = { kind: "github", owner: "acme", repo: "bot" } as const;` e `const { latest: LATEST_RELEASE_URL, stable: STABLE_CHANNEL_URL } = updateUrls(SOURCE);`.
  - Passar `source: SOURCE` em todas as chamadas a `createUpdateChecker({`, com `sed -i 's/createUpdateChecker({ /createUpdateChecker({ source: SOURCE, /' server/update-check.test.ts`, e conferir as 15 chamadas.
  - Novo caso:

```ts
it("with no update source, answers manual and looks nothing up", async () => {
  const fetch = vi.fn();
  expect(await createUpdateChecker({ source: { kind: "none" }, current: "0.1.92", install: "docker", fetch })({ fresh: true }))
    .toEqual({ current: "0.1.92", install: "docker", available: false, manual: true });
  expect(fetch).not.toHaveBeenCalled();
});
```

Em `server/server-update.test.ts`, um caso que chama `serverUpdateStatus` com `install: "docker"`, um runner gravável e `check: { current: "0.1.92", install: "docker", available: false, manual: true }`, e espera `mode: "none"`.

- [ ] **Passo 2: confirmar a falha.** `npx vitest run server/update-check.test.ts server/server-update.test.ts`. Esperado: FAIL; `updateUrls` não existe e o modo é `button`.

- [ ] **Passo 3: implementação.** Em `server/update-check.ts`:
  - Remover `LATEST_RELEASE_URL` e `STABLE_CHANNEL_URL`.
  - Acrescentar `import { UPDATE_SOURCE, type UpdateSource } from "../electron/update-source.mjs";` e:

```ts
export function updateUrls(source: { owner: string; repo: string }) {
  return {
    latest: `https://api.github.com/repos/${source.owner}/${source.repo}/releases/latest`,
    stable: `https://raw.githubusercontent.com/${source.owner}/${source.repo}/channels/stable.json`,
  };
}
```

  - Em `UpdateCheck`, acrescentar `/** This build has no update source: new versions are installed by hand. */ manual?: true;`.
  - Em `createUpdateChecker`, acrescentar a opção `source?: UpdateSource` e `const source = options.source ?? UPDATE_SOURCE;`.
  - Primeira linha de `check`: `if (source.kind === "none") return { current: options.current, install: options.install, available: false, manual: true };`.
  - `stable()` lê `source.kind === "url" ? source.url : updateUrls(source).stable`.
  - `newest()` só roda com `github` e lê `updateUrls(source).latest`.
  - Com `url`, a ausência de versão promovida vira erro `The update source named no version`.
  - Em `serverUpdateStatus`, trocar a condição do modo `none` por `if (install === "desktop" || install === "managed" || check?.manual) return { ...base, mode: "none" };`.
  - Os consumidores de `UpdateCheck` (`server/self-doctor.ts`, `server/host/self-help-host.ts`, `server/cli-updates.ts`, `server/engine-updates.ts`, `server/image-engines.ts`, `electron/update-all-run.mjs`) leem `available` e `command`. Com `manual` os dois ficam falsos ou ausentes. Conferir com `git grep -n "available\|\.command" ` nesses arquivos que nenhum trata a ausência de `latest` como erro. Se algum tratar, parar e reportar, conforme o contrato.

- [ ] **Passo 4: rodar.** `npx vitest run server/update-check.test.ts server/server-update.test.ts server/routes/update-check.test.ts`, mais `pnpm typecheck`. Esperado: PASS.

- [ ] **Passo 5: commit.** `git commit -m "feat(distribuicao): verificador do servidor no modo manual (2026-12-09-04)"`.

### Tarefa 5: linha de atualização do servidor no modo manual

**Arquivos:**

- Modificar `src/lib/server-update.ts` (`ServerUpdateCheck` e `serverUpdateRow`), `src/locales/en.json` e `src/locales/pt-br.json`.
- Testar com `src/lib/server-update.test.ts`.

**Interfaces:** consome `manual: true` da resposta de `/api/updates/check`. Produz a chave `sidebar.update.manual`.

- [ ] **Passo 1: teste que falha.**

```ts
it("says the server's updates are manual, with no command to run", () => {
  const check = { current: "0.1.92", install: "docker", available: false, manual: true } as const;
  expect(serverUpdateRow(serverCheckPhase(check, "0.1.92"), check, "0.1.92"))
    .toEqual({ label: "Updates for this server are manual: install each new version yourself." });
});
```

- [ ] **Passo 2: confirmar a falha.** `npx vitest run src/lib/server-update.test.ts`. Esperado: FAIL; a linha diz "up to date".

- [ ] **Passo 3: implementação.**
  - Em `ServerUpdateCheck`, acrescentar `manual?: true;` e `"desktop-ssh"` à união `install`, para igualar `InstallKind`.
  - Em `serverUpdateRow`, depois da linha de `phase === "error"`, acrescentar `if (check?.manual) return { label: t("sidebar.update.manual") };`.
  - Em `en.json`, acrescentar `"sidebar.update.manual": "Updates for this server are manual: install each new version yourself."`.
  - Em `pt-br.json`, acrescentar `"sidebar.update.manual": "As atualizações deste servidor são manuais: instale cada versão nova por conta própria."`.
  - O botão "Atualizar servidor" já some com o modo `none` da Tarefa 4.

- [ ] **Passo 4: rodar.** `npx vitest run src/lib/server-update.test.ts src/components/SidebarProfileMenu.server-update.test.ts` e `pnpm i18n:check`. Esperado: PASS.

- [ ] **Passo 5: commit.** `git commit -m "feat(interface): atualização do servidor no modo manual (2026-12-09-04)"`.

### Tarefa 6: scripts de deploy sem origem do upstream

**Arquivos:**

- Modificar `deploy/install.sh`, `deploy/update.sh`, `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/podman/install.sh`, `deploy/update-npm.sh`, `deploy/local/Dockerfile` e `src/lib/bot-sandbox.ts`.
- Testar com `scripts/server-installer.test.ts`, `scripts/testing/deploy-update.test.ts`, `scripts/testing/podman-installer.test.ts`, `scripts/testing/deploy-update-podman.test.ts` e `src/lib/bot-sandbox.test.ts`, se existir. Os testes de script só rodam em POSIX.

**Regra:**

- A imagem vem de `OMB_INSTALL_IMAGE`, no instalador, ou do `OMB_IMAGE` fixado em `.env`, no update.
- O repositório da imagem é a parte antes de `:` ou `@`.
- Os arquivos do instalador vêm de `OMB_INSTALL_SOURCE`.
- O canal só é consultado com `OMB_STABLE_URL` ou `OMB_NEWEST_URL`.
- Sem isso, o script para antes de baixar qualquer coisa.

- [ ] **Passo 1: testes que falham.**
  - Em `scripts/server-installer.test.ts`, trocar as imagens `ghcr.io/milind-soni/openmausbot` dos casos por `registry.example.test/acme/dmzbot`.
  - Acrescentar à tabela de recusas `["no image named", { env: {} }, /^Name the server image with OMB_INSTALL_IMAGE/]` e `["no source named", { env: { OMB_INSTALL_IMAGE: "registry.example.test/acme/dmzbot:v0.1.200" } }, /^Name where the installer's files come from with OMB_INSTALL_SOURCE/]`.
  - Em `scripts/testing/deploy-update.test.ts`, trocar `REPO` por `"registry.example.test/acme/dmzbot"` e acrescentar um caso: sem `OMB_STABLE_URL`, sem `--version` e sem `--image`, o update termina com `refuse` e a mensagem `/^Name the version to install/`, sem mexer em `.env`.
  - O mesmo padrão vale para os dois testes de Podman.
  - Em `bot-sandbox`, o comando esperado passa a ser `sudo sh deploy/install.sh --domain maus.example.test`.

- [ ] **Passo 2: confirmar a falha.** Na cópia Linux (ver Verificação), rodar `npx vitest run scripts/server-installer.test.ts scripts/testing/deploy-update.test.ts scripts/testing/podman-installer.test.ts scripts/testing/deploy-update-podman.test.ts`. Esperado: FAIL nos casos novos.

- [ ] **Passo 3: implementação.**
  - **`deploy/install.sh`:**
    - Em `settings()`, `IMAGE_REPO=""`.
    - Remover `RELEASES_URL`, `SCRIPT_URL` e `REPOSITORY_FILES`, e o uso de `SCRIPT_URL` na linha 77.
    - Na escolha da imagem: sem `OMB_INSTALL_IMAGE` e sem `OMB_IMAGE` fixado por digest, `fix "Name the server image with OMB_INSTALL_IMAGE=registry/image:vX.Y.Z: DmzBot publishes no image of its own yet."`.
    - Remover os ramos `registry_ask stable` e `newest_release`.
    - `IMAGE_REPO` passa a ser a imagem escolhida sem o host do registro e sem a tag, para as consultas de registro e de sandbox.
    - Em `from_repository`, sem `SOURCE_ASKED`, `fix "Name where the installer's files come from with OMB_INSTALL_SOURCE (file:///path/to/DmzBot or https://…)."`.
    - Mensagens que citavam `ghcr.io/$IMAGE_REPO:v0.1.151` passam a citar `registry/image:vX.Y.Z`.
  - **`deploy/update.sh`:**
    - `REPO` passa a ser lido da imagem fixada em `.env` (parte antes de `@`) e `PINNED` é montado a partir dele.
    - `STABLE_URL=${OMB_STABLE_URL:-}` e `NEWEST_URL=${OMB_NEWEST_URL:-}`.
    - Em `resolve_target`, sem `WANT_IMAGE`, sem `WANT_VERSION`, sem `STABLE_URL` e sem `NEWEST_URL`: `refuse "Name the version to install: ./update.sh --version X.Y.Z or --image registry/image@sha256:…. Nothing was changed."`.
  - **`deploy/docker-compose.yml`:** `image: ${OMB_IMAGE:?set OMB_IMAGE in .env to the server image}`, ajustando o comentário.
  - **`deploy/.env.example`:** o exemplo vira `OMB_IMAGE=registry.example.com/acme/dmzbot:vX.Y.Z`.
  - **`deploy/podman/install.sh`:** a mesma regra do `install.sh`, nas linhas 4 e 24 a 28 e na mensagem da 640. As linhas 472 e 601 são links de documentação da mudança 09 e ficam.
  - **`deploy/update-npm.sh`:** `stable_url=${OMB_STABLE_URL:?…}`.
  - **`deploy/local/Dockerfile`:** `ARG BASE_IMAGE` sem padrão, com uma checagem que falha o build sem ele.
  - **`src/lib/bot-sandbox.ts`:** `sandboxInstallCommand` devolve `sudo sh deploy/install.sh --domain ${domain || "maus.example.com"}`.

- [ ] **Passo 4: rodar.**
  - Na cópia Linux, os testes do passo 2: PASS.
  - No Windows, `npx vitest run src/lib/bot-sandbox` e `bash -n deploy/install.sh deploy/update.sh`: PASS.

- [ ] **Passo 5: commit.** `git commit -m "feat(distribuicao): deploy sem imagem nem scripts do upstream (2026-12-09-04)"`.

### Tarefa 7: teste de guarda contra o upstream

**Arquivos:**

- Criar `scripts/testing/upstream-ref-ratchet.test.ts`.
- Modificar `scripts/tighten-ratchets.mjs` e o teste dele, `scripts/testing/tighten-ratchets.test.ts`.

- [ ] **Passo 1: o teste**, que vale como o teste que falha, porque nasce com a contagem atual e é verificado com uma ocorrência de propósito no passo 2:

```ts
// Runtime code may not lean on the OpenMausBot repository. Each count is a file another open change detaches
// (docs/changes/README.md); a count may only go down. scripts/tighten-ratchets.mjs lowers the numbers.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const NEEDLE = "milind-soni";
const ROOTS = ["server", "electron", "src", "shared", "deploy", "electron-builder.yml"];
const SKIP = /(\.test\.|\.node-test\.|\.electron\.test\.|\/e2e\/|\/testing\/)/;

const ALLOWED: Record<string, number> = {};

function counts(): Record<string, number> {
  const files = execFileSync("git", ["ls-files", "--", ...ROOTS], { encoding: "utf8" }).split("\n").filter((f) => f && !SKIP.test(f));
  const found: Record<string, number> = {};
  for (const file of files) {
    const n = readFileSync(file, "utf8").split(NEEDLE).length - 1;
    if (n > 0) found[file] = n;
  }
  return found;
}

describe("runtime code does not lean on the upstream repository", () => {
  it("names it no more often than written here", () => {
    const over = Object.entries(counts()).flatMap(([file, n]) =>
      n > (ALLOWED[file] ?? 0) ? [`${file} names ${NEEDLE} ${n} times, more than ${ALLOWED[file] ?? 0}`] : []);
    expect(over, "Detach it, or register the change that will (docs/changes/README.md)").toEqual([]);
  });
});
```

- [ ] **Passo 2: confirmar que ele pega.** Com `ALLOWED` vazio, `npx vitest run scripts/testing/upstream-ref-ratchet.test.ts` dá FAIL e lista os arquivos.

- [ ] **Passo 3: implementação.**
  - Preencher `ALLOWED` com a contagem atual de cada arquivo listado no passo 2, cada entrada com um comentário que nomeia a mudança dona: 05 a 10, conforme o mapa de ocorrências da spec.
  - Nenhum arquivo das Tarefas 1 a 6 pode aparecer. Se aparecer, voltar à tarefa dona.
  - Registrar o teste em `scripts/tighten-ratchets.mjs`, no mesmo formato dos três já listados, para baixar as contagens sozinho.
  - Acrescentar o caso correspondente em `scripts/testing/tighten-ratchets.test.ts`.
  - Se o formato do `tighten-ratchets` não comportar um mapa por arquivo, parar e reportar, conforme o contrato.

- [ ] **Passo 4: rodar.** `npx vitest run scripts/testing/upstream-ref-ratchet.test.ts scripts/testing/tighten-ratchets.test.ts`. Esperado: PASS.

- [ ] **Passo 5: commit.** `git commit -m "test(distribuicao): catraca contra referências ao upstream (2026-12-09-04)"`.

## Efeitos e segurança

- **Dados:** nenhuma migração; não há instalação do DmzBot em uso (Q14).
- **Dependências:** nenhuma nova.
- **Serviços:** nenhum serviço real é chamado.
- **Subagentes:** só leitura, para a revisão do diff, conforme a delegação registrada.
- **Git:** commits locais por tarefa, sem push.
- **Cópia Linux para a verificação:**
  - Uma cópia do repositório em `~/dmzbot-verify`, dentro do WSL Ubuntu, com `pnpm install` lá, para rodar os testes POSIX dos scripts de deploy.
  - Se o WSL não tiver Node 24 e pnpm 10.33.0, parar e reportar antes de instalar qualquer coisa: instalar ferramentas no WSL exige decisão sua.
  - A cópia é apagada ao fim, com sua aprovação.
- **Fora do escopo e intocados:** os workflows de `.github/` (`release.yml` e `package-win.yml` passam a falhar se executados, como a spec registra), `package.json` (`repository`) e os catálogos de texto, exceto as duas chaves novas.

## Verificação e entrega

1. **Gate completo** no Windows: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm i18n:check`. Ler a saída inteira.
2. **Testes de deploy** na cópia Linux: os quatro arquivos da Tarefa 6.
3. **Fixture isolada:**
   - `node --experimental-strip-types scripts/control-omb.ts launch`;
   - `GET /api/updates/check?fresh=1` na URL impressa responde `manual: true`;
   - o log da fixture não mostra requisição a `api.github.com` nem a `raw.githubusercontent.com` por causa da checagem.
4. **Pacote:** `pnpm exec electron-builder --win --dir --publish never`. A pasta `release/win-unpacked/resources/` não contém `app-update.yml`.
5. **Tela:** com o Impeccable, conferir Configurações → Atualizações e o menu do perfil com o estado manual, em Midnight e Daylight, em largura ampla e estreita, numa instância isolada.
6. **Revisão do diff** por subagente Sonnet com esforço médio, só leitura, contra a spec.
7. **Documentação:**
   - No charter de [Distribuição e operação](../context.md), a dívida "Atualização aponta para o upstream" vira a origem `none` e o teste de guarda.
   - No charter de [Interface e desktop](../../interface-e-desktop/context.md), registrar o estado `manual`.
   - Em `.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/`, gravar `ledger.md` (tarefas e commits) e `report.md` (evidências).
   - No [registro](../../../changes/README.md), a 04 fica `entregue` com os commits.
8. **Commit** da documentação: `docs(distribuicao): entrega da 2026-12-09-04`. Sem push.

A saída é o seu teste no ambiente funcional. Qualquer desvio volta à spec antes de continuar.
