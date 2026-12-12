# Plano — Rebranding MegaDMZ

> Execução inline, conforme o [contrato](../../../../AGENTS.md). Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** o DmzBot com a identidade visual da MegaDMZ (bloco A) e sem o nome do projeto de origem (bloco B).

**Arquitetura:** o bloco A troca tokens, skins, fonte, ícones e regras sem tocar contratos. O bloco B é uma renomeação mecânica em lotes, por tipo de nome, cada lote com typecheck e testes focados. Nenhum contrato, tabela, evento ou dependência novos; sai `@fontsource-variable/geist`.

**Stack:** TypeScript, React, Tailwind, CSS, Electron, Vitest, `node --test`, POSIX sh, YAML.

**Spec:** [2026-12-10-rebranding-megadmz.md](../specs/2026-12-10-rebranding-megadmz.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/grilling.md).

## Restrições globais

- Branch `dev/2026-12-10-08-rebranding-megadmz`, worktree `DmzBot-08`, cortada de `d905b52`. O commit do registro (Tarefa 0) vai para `main` depois da entrega da 07, por cherry-pick.
- Bloco A pode correr em paralelo com a 2026-12-09-10. Bloco B só depois que a 10 entrar em `main`: antes da Tarefa B1, `git merge main` nesta branch, resolvendo conflitos a favor do que a 10 retirou.
- Gates em horários separados dos gates da 07 e da 10.
- Exceções do bloco B: `third_party/openmausbot/`, a linha do `LICENSE` raiz que aponta para lá, o titular do `LICENSE` e os registros do processo (`docs/history/`, `docs/changes/`, `.superpowers/sdd/`).
- TDD onde o comportamento muda (A1, A2, B1, B2). Retiradas e renomeações puras sem teste de ausência; testes existentes atualizados.
- Catálogos: alterações nos 19 arquivos de `src/locales/`, depois `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- Após cada tarefa: `pnpm lint`, `pnpm typecheck` e os testes focados. Na interface, Impeccable e conferência em Marinho e Marfim, tela larga e estreita.
- Commits locais por tarefa, `tipo(contexto): resumo (2026-12-10-08)`, autoria de Isaque Gonsalves, sem coautoria. Sem push.

## Tarefas

### Tarefa 0: registro e planejamento

- [x] `docs/changes/README.md`: 01 e 04 `descartada`, 08 a 12 `aberta`. `docs/changes/decisions.md`: “Mudança 01 descartada”, “Rebranding MegaDMZ na mudança 08, com a 04 absorvida” e “Planejamento da 08 antes da entrega da 07”. Commit `58e005aa` com o `grilling.md`.
- [x] Spec e plano aprovados (“Aprovo, más não execute ainda pois outro agente que irá executar”); 08 `em andamento` com os links. Commit `docs(interface): 08 em andamento, com spec e plano (2026-12-10-08)`.

### Bloco A — visual

#### Tarefa A1: só Marinho e Marfim

**Arquivos:** `shared/app-settings-ids.ts`, `src/lib/skins.ts`, `src/components/SkinPicker.tsx`, `src/styles.css` (blocos das 11 skins), `electron/skin-overlay.cjs`, `shared/theme.ts`, `server/themes/routes.ts`. Saem `src/lib/aurora-field.ts`, `src/lib/festival-dress.ts` e seus testes. Testes: `src/lib/skins.test.ts`, `skins.default.test.ts`, `electron/skin-overlay.test.mjs`, `src/lib/theme/runtime.dom.test.ts`, `src/components/CommandPalette.theme.dom.test.ts`, `shared/bot-body.test.ts`, testes de `server/themes/`.

- [x] Testes que falham: `SKIN_IDS` é `["midnight", "daylight"]`; `readSkinChoice` com `aurora` salvo devolve o padrão; um tema salvo com `skin: "halloween"` é lido sem erro e sem a skin; `POST` de tema ativo com skin removida responde 400.
- [x] Retirar as 11 skins, os efeitos sazonais e suas chaves de catálogo. Nomes exibidos “Marinho” e “Marfim”, taglines novas. Rodar os testes acima, `pnpm check:contrast` e `pnpm i18n:check`. Esperado: PASS.
- [x] Commit `feat(interface): só as skins Marinho e Marfim (2026-12-10-08)`.

#### Tarefa A2: paleta e fonte

**Arquivos:** `src/styles.css` (`@theme`, `:root`, Midnight e Daylight), `package.json` e `pnpm-lock.yaml` (sai `@fontsource-variable/geist`), `src/lib/fonts.test.ts`, `scripts/check-skin-contrast.mjs` (se algum par novo precisar ser medido).

- [x] Teste que falha: `src/lib/fonts.test.ts` exige `--font-sans` começando por `"Avenir Next", Arial` e nenhum `@font-face` de Geist; Geist Mono mantida.
- [x] Tokens das duas skins a partir de marinho `#102533`, azul `#008BD0`, gelo `#C5E5F3` e marfim `#F8F8F3`, com derivados no mesmo matiz; `accent-text` derivado com 4,5:1; `--font-weight-normal` 400; `--tracking-ui` 0. `pnpm remove @fontsource-variable/geist`.
- [x] `pnpm check:contrast`, `src/lib/skins.test.ts`, `src/lib/fonts.test.ts`. Esperado: PASS. Capturas de chat, sidebar, bot panel, Configurações, menus e diálogos nas duas skins, larga e estreita.
- [x] Commit `feat(interface): paleta e fonte da MegaDMZ (2026-12-10-08)`.

#### Tarefa A3: regras no `DESIGN.md`

- [x] Seções 3, 4 e 7: paleta e papéis dos quatro tons, tabela dos derivados, regra do azul, botão principal, Avenir Next/Arial e pesos, Geist Mono, símbolo e assinatura, exceção de 16 px para favicon e bandeja. Referências a skins que saíram.
- [x] `scripts/testing/verification-docs.test.ts` e testes que leem o `DESIGN.md`. Esperado: PASS. Commit `docs(interface): DESIGN.md com a marca MegaDMZ (2026-12-10-08)`.

#### Tarefa A4: ícones e logo (logos extraídos do manual, Q8)

**Arquivos:** os SVG oficiais em `build/brand/` (novo); `build/icon.svg`, `icon-1024.png`, `icon.icns`, `icon.ico`, `icon.iconset/`, `background.png` e `@2x`; `public/app-icon.svg`, `app-icon-192.png`, `app-icon-512.png`, `apple-touch-icon.png`; `electron/resources/app-icon.png` e ícones de bandeja usados por `electron/system-tray.mjs` e `electron/lending-indicator.mjs`; logo em `src/components/AboutDialog.tsx`, `src/components/onboarding/WelcomeFlow.tsx`, `src/pair/BrowserSignInPage.tsx` e `PairPage.tsx`.

- [x] Copiar os SVG do kit sem editar. Gerar os PNG, `.icns` e `.ico` com o caminho que o repositório já usa (`build/icon.html`). Se faltar ferramenta, parar e reportar.
- [x] Assinatura horizontal nas telas: principal na Marfim, reversa na Marinho, `alt` “MegaDMZ”, largura mínima 132 px, área de proteção 1X. `scripts/testing/web-app-assets.test.ts`, `electron/app-install.node-test.mjs` e testes das telas tocadas. Esperado: PASS.
- [x] Conferir favicon e bandeja em 16 px, ícone no Dock/barra de tarefas e DMG. Commit `feat(interface): ícones e logo da MegaDMZ (2026-12-10-08)`.

### Bloco B — nome (depois que a 10 entrar em `main`)

- [ ] `git merge main` nesta branch; conflitos resolvidos; `pnpm install --frozen-lockfile`, `pnpm typecheck` e testes do bloco A. Esperado: PASS.
- [ ] Recontar as menções fora das exceções (`git grep -inE "openmausbot|mausbot|\bomb\b|omb[-_.]|milind|omkar"`) e registrar os números no ledger.

#### Tarefa B1: nome visível

**Arquivos:** `electron-builder.yml` (`productName`), `server/brand.ts` (`DEFAULT_BRAND`, comentário de nome), títulos de janela em `electron/`, `src/components/AboutDialog.tsx`, `src/lib/app-links.ts`, `src/components/MausBotWelcome*` (renomeado), os 19 catálogos.

- [ ] Testes que falham: `DEFAULT_BRAND.name` é “DmzBot”; o Sobre mostra “DmzBot” e “MegaDMZ”.
- [ ] Trocar o nome do produto por DmzBot e da empresa por MegaDMZ; links de ajuda e suporte sem o repositório de origem. Testes focados e `pnpm i18n:check`. Commit `feat(interface): nome DmzBot da MegaDMZ nas telas (2026-12-10-08)`.

#### Tarefa B2: identificadores

**Arquivos:** leitura de ambiente em `server/` e `electron/` (`OMB_*`), `server/config.ts` (`~/.openmausbot`), `electron/data-dir-lease.mjs`, chaves `omb-*` de `localStorage` (por exemplo `src/lib/skins.ts`, `electron/preload.cjs`), `deploy/`, `compose.yaml`, `.github/workflows/`, `package.json` dos pacotes (`@openmausbot/*`, autor), `.github/FUNDING.yml`, `.github/CODEOWNERS`.

- [ ] Testes que falham: o diretório de dados padrão é `~/.dmzbot`; a porta, o token e o diretório vêm de `DMZ_*`; a skin é salva em `dmz-skin`.
- [ ] Renomear por lote (ambiente, diretório, chaves, pacotes), cada lote com `pnpm typecheck` e testes focados; `pnpm install --lockfile-only` depois dos pacotes. `scripts/server-installer.test.ts`, `scripts/ci-workflow.test.ts`, `scripts/ci-scope.test.ts`, `pnpm test:electron`. Esperado: PASS.
- [ ] Commit `refactor(plataforma): DMZ_, ~/.dmzbot e pacotes @dmzbot (2026-12-10-08)`.

#### Tarefa B3: nomes de arquivo

- [ ] `git mv` dos arquivos e pastas cujo nome cita o upstream, com imports, referências em testes, catracas de tamanho e camadas e `vitest-shard-weights.json` atualizados. `pnpm typecheck`, `pnpm lint` e testes dos arquivos movidos. Commit `refactor(plataforma): nomes de arquivo sem o upstream (2026-12-10-08)`.

#### Tarefa B4: texto, docs, `apps/docs/` e `companion/`

- [ ] Documentação fora das exceções, charters, `README.md`, `CONTRIBUTING.md`, título do `DESIGN.md`, `apps/docs/`, `companion/`, comentários, instruções de relatório (só o detalhe do erro), nomes de pessoas em testes (nomes neutros), “Mega Dmz” → “MegaDMZ”, restos de `*.openmausbot.com`.
- [ ] Baixar os números de `scripts/testing/upstream-ref-ratchet.test.ts` e catracas afins. Testes de docs (`verification-docs`, `analytics-docs` e afins). Esperado: PASS.
- [ ] Busca final fora das exceções: vazia. Commit `docs(plataforma): sem menções ao upstream fora da licença (2026-12-10-08)`.

## Efeitos e segurança

- Exclusão aprovada com este plano: as 11 skins e seus arquivos (`aurora-field`, `festival-dress`), a dependência `@fontsource-variable/geist`, os ícones atuais (substituídos) e arquivos renomeados.
- Sem push. Sem acesso ao ambiente funcional. O diretório `~/.openmausbot` das máquinas não é lido nem apagado.
- Quem implanta precisa trocar `OMB_` por `DMZ_` no ambiente; registrado na seção de implantação dos docs.

## Verificação e entrega

- [ ] Gate inteiro na cópia Linux do WSL, sobre o último commit e fora do horário dos gates de outras mudanças: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:contrast`, `pnpm test`, `pnpm build`, `pnpm test:electron` e `pnpm test:packaged-server`. Falhas classificadas como vindas da 08, anteriores (comprovadas na base) ou instáveis sob carga.
- [ ] Fixture isolada (`docs/verification/README.md`): servidor sobe com `DMZ_*`, grava em `~/.dmzbot` e o app abre em Marinho e Marfim.
- [ ] Conferência na tela: chat, sidebar, bot panel, Configurações → Aparência, Sobre, boas-vindas, entrada pelo navegador, menus e diálogos, em Marinho e Marfim, larga e estreita, com dados de teste.
- [ ] Revisão do diff inteiro; charter de Interface e desktop atualizado (skins, fonte, ícones, `~/.dmzbot`).
- [ ] `ledger.md` e `report.md` em `.superpowers/sdd/2026-12-10-08-rebranding-megadmz/`. Depois, 08 `entregue` no registro, após o merge em `main` pedido pelo usuário.
