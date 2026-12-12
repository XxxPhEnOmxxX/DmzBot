# Ledger — 2026-12-10-08, rebranding MegaDMZ

Plano: [2026-12-10-rebranding-megadmz.md](../../../docs/contexts/interface-e-desktop/plans/2026-12-10-rebranding-megadmz.md). Spec: [2026-12-10-rebranding-megadmz.md](../../../docs/contexts/interface-e-desktop/specs/2026-12-10-rebranding-megadmz.md). Grilling: [grilling.md](grilling.md).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, grilling, spec e plano | `58e005aa` · `0d39326b` | — (documentação) |
| A1. Só Marinho e Marfim | `fb6e7994` | `src/lib/skins.test.ts` (`SKIN_IDS` e nomes), `src/lib/skins.default.test.ts` (skin salva `aurora` volta a Midnight), `shared/theme.test.ts` (tema salvo com `halloween` é lido sem a skin), `server/themes/routes.test.ts` (`skin: "aurora"` responde 400): 4 falhas |
| A2. Paleta e fonte | `560e577d` | `src/lib/fonts.test.ts`: as duas skins começam por `"Avenir Next", Arial`, sem Geist, peso 400 e sem `0.012em` (1 falha) |
| A3. `DESIGN.md` | `76a79b04` | — (documentação) |
| A4. Ícones e logo | `8d5d20ca` | `electron/tray-icon.node-test.mjs` (novo: template no macOS, branco ou marinho conforme o tema), `electron/startup-tray.node-test.mjs` (a bandeja troca de ícone), `src/components/BrandSignature.test.ts` (novo), `src/components/AboutDialog.test.ts` e `src/pair/BrowserSignInPage.test.ts` (assinatura no lugar do ícone): 5 falhas |
| B. `main` (10, 02 e 09) na branch | `merge(interface): main com a 10, a 02 e a 09…` | — (typecheck, lint, catálogos e testes do bloco A) |
| B1 a B3. Nome visível, identificadores e arquivos | `c40244b3` | testes renomeados antes do código: `server/brand`, `server/config` (`~/.dmzbot`, `DMZ_*`), `src/lib/skins.default` (`dmz-skin`), `server/cli-invocation`: 40 falhas |
| B4. Documentação, charters e README | `1a5816a0` | — (documentação) |
| Conferência: Sobre e nomes dos temas | `78afdac2` | `src/components/AboutDialog.test.ts` (2 falhas) |
| Suíte completa: valores fixos do nome novo, licença de origem no pacote, tons da Marfim | `0995348d` · `f2f19d12` · `51975b26` | os arquivos que falharam na suíte de 2026-12-12 (lista na seção Estado) |
| `main` com a 07 e as correções (`a41cae43`) | `3a587502` | — (48 arquivos de teste refeitos) |

## Desvios do plano

- **A1, efeitos sazonais.** Saiu o “vestir para o festival” (`src/lib/festival-dress.ts`, a linha em Aparência e o aviso de fantasia no editor de avatar). Os corpos de festival (abóbora, laddu e afins) continuam como escolha de avatar do bot, porque não dependem de skin.
- **A1, schema de tema.** `skin` em `themeFileSchema` usa `.catch(undefined)`: um tema salvo com skin desconhecida é lido sem ela. O caso `unknown-skin` saiu da lista de inválidos de `shared/theme.test.ts`. A rota de tema ativo continua recusando skin desconhecida (400).
- **A1, hashes de catálogo.** Em vez de `--record-hashes`, que gravaria 826 hashes pendentes de outras mudanças, só foram retirados os hashes das chaves apagadas e atualizados os das duas taglines.
- **A2, além de `src/styles.css`.** A paleta também entrou onde a cor da skin aparece antes da página: `electron/skin-overlay.cjs` (botões da janela no Windows), `electron/window-chrome.mjs`, `index.html` (`theme-color`), `public/manifest.webmanifest`, o fundo padrão de `src/lib/theme/runtime.ts` e as páginas nativas (`error-pages`, `startup-screen`, `ssh-launch`, `registry-recovery`, `talk-panel`). O bloco P3 de Midnight e Daylight saiu, porque deslocaria o azul da marca.
- **A2, tons para contraste.** `accent-ink` é um marinho mais fundo (`#08141c`), o único tom que passa 4,5:1 sobre o azul oficial; `danger` de Marinho passou a `#ff6b7a` com texto marinho. Tabela dos derivados no `DESIGN.md`.
- **A2, conferência na tela.** O fixture isolado (`scripts/control-omb.ts launch`) não subiu no Windows (log vazio). A conferência foi feita nas páginas de prévia do Vite (`inbox-preview`, `onboarding-preview`, `question-cards-preview`), em Marinho e Marfim, 800 px e 375 px. Fica para a cópia Linux do WSL no gate.

- **Q8, origem dos logos.** Sem o kit, por decisão do usuário (“Não tenho o kit, isso deve ser extraído e aprimorado a qualidade do PDF”), os logos foram extraídos do próprio manual: a página 4 traz as assinaturas e o símbolo como vetores (saída do ReportLab), cortados sem redesenho em `build/brand/*.svg` (principal, reversa, uma tinta marinho e branca; símbolo nas mesmas versões). Vetor resolve a qualidade em qualquer tamanho. Nenhuma ferramenta nova: o PDF foi lido com Python da biblioteca padrão e os PNG saem do `@resvg/resvg-js` já instalado.
- **A4, gerador.** `build/brand/render.mjs` (novo) desenha ícone do app, PWA, favicon, `.ico`, `.icns`, iconset e bandeja; o fundo do DMG (`build/dmg/background.svg`) virou marfim com seta marinho e a curva do D em gelo.
- **A4, bandeja.** `electron/tray-icon.mjs` (novo) escolhe o ícone; a bandeja do Windows e do Linux troca de ícone com o tema do sistema (`nativeTheme` `updated`). O indicador de empréstimo usa o ícone do momento em que é criado.
- **A4, boas-vindas.** Sem `brand.json`, a tela de boas-vindas mostra a assinatura no lugar do mascote do bot padrão.
- **A4, conferência na tela (2026-12-11).** Assinatura vista em Marinho (reversa) e Marfim (principal), em tela larga e a 375 px, sem erro no console. Desta vez o fixture isolado subiu no Windows e o `<App/>` real foi servido pela prévia de `scripts/testing/preview-fixture.ts` (a mesma montagem do `ui launch`), aberta no navegador do app em vez do agent-browser, que exigiria download.
  - **Sobre:** no app rodando com o fixture.
  - **Boas-vindas:** em `onboarding-preview.html` (`WelcomeFlow` real; `?w=327` para a estreita), porque o motor falso conta como IA pronta e o app vai direto ao chat.
  - **Entrada pelo navegador:** numa página isolada e descartada em `.omb-scratch/`, com o `BrowserSignInPage` real, dono falso e credencial fictícia não enviada, por decisão do usuário (“Página isolada”). O caminho real não foi visto: a credencial vem de `sessions.openPairing({ browser: true })`, que nenhuma rota do servidor chama, então o fixture não emite o link.
  - Os textos ainda dizem MausBot, OpenMausBot e Cloud: o nome muda no bloco B.

- **B, renomeação por script e commit único.** B1, B2 e B3 saíram no mesmo commit: os nomes aparecem juntos em cerca de 4 mil arquivos, e separar deixaria commits que não compilam. Contagem antes: 4.050 arquivos com os nomes, 55 arquivos a renomear. Depois: zero fora das exceções.
- **B, exceções a mais.** Ficaram sem troca os registros do processo que a spec não listava: `docs/bootstrap/`, ADRs e as specs e planos de `docs/contexts/`. Trocar o nome ali faria o registro dizer que o DmzBot se desvinculou do próprio DmzBot. O caminho `third_party/openmausbot/` também continua citado em `electron-builder.yml`, `README.md`, `CONTRIBUTING.md`, `ROADMAP.md`, `scripts/tighten-ratchets.mjs` e no teste de empacotamento.
- **B, endereços.** O repositório de origem virou `XxxPhEnOmxxX/DmzBot`, e a imagem, `ghcr.io/xxxphenomxxx/dmzbot`. Os domínios do criador viraram `*.example` (reservados, não resolvem) em testes e documentação, e links para `docs/` deste repositório no app. “Enviar feedback” abre as issues do repositório, não mais o Discord do projeto de origem. Os e-mails do criador saíram de `SECURITY.md` e `CODE_OF_CONDUCT.md`, trocados pelo aviso privado do GitHub.
- **B, README.** Saíram os patrocínios, os downloads, as comparações com outros produtos e as frases de projeto gratuito e de código aberto, que não valem para o DmzBot.
- **B, arquivos apagados.** `.github/FUNDING.yml` (Q12 do grilling da 07) e `.well-known/funding-manifest-urls`, com o mesmo fim: apontava para o financiamento do criador.
- **B, catraca do upstream.** `scripts/testing/upstream-ref-ratchet.test.ts` lê o dono do repositório de origem do `NOTICE` e não permite nenhuma ocorrência.
- **B, hashes de catálogo.** Só mudaram os das chaves cujo inglês mudou pela troca de nome; nenhuma tradução estava defasada.
- **B, conferência na tela (2026-12-11).** App real com o fixture isolado, dados de teste: conversa, menu do perfil, Configurações, Aparência e Sobre, em Marinho e Marfim, 1280 px e 375 px; boas-vindas em Marinho. O servidor subiu com `DMZ_*` e o navegador guarda `dmz-*`.

## Estado final (2026-12-12)

Branch: `dev/2026-12-10-08-rebranding-megadmz` · PR: [PR #5](https://github.com/XxxPhEnOmxxX/DmzBot/pull/5) · CI: não rodou, a pedido do usuário; o gate completo foi local, em `7f61c20003`.

A `main` entrou mais duas vezes na branch: com a 03 (`7f61c20003`) e com a retirada de duas mudanças abertas do registro (2026-12-12-03). Resultados, classificação das falhas e conferência da Marfim com os tons novos no [relatório](report.md). Os cinco arquivos sem classificação passaram sozinhos, 65 de 65 testes.

## Estado na pausa de 2026-12-12

**Suíte completa no WSL, em `0995348d`** (antes do merge da `main`): lint, typecheck, i18n, contraste, build e servidor empacotado com código 0; `test:electron` com 2.701 de 2.715 e 1 falha (relaunch do `vendor-updater`, que passa 3 de 3 sozinho); Vitest com 58 de 4.022 arquivos falhando em 71,7 min.

- **Da 08, corrigidas:** ordem alfabética, assinaturas, checksums, tamanhos de texto e catálogos com o nome antigo; domínios `dmzbot.com` e `dmzbot.cloud` que a troca deixou em testes e num guia viraram `.example`; teste do corte da Aurora, retirado com a skin.
- **Da 08, defeitos do produto corrigidos:** a licença do projeto de origem e a do DmzBot tinham o mesmo nome de arquivo no instalador (uma sobrescreveria a outra), e o pacote npm procurava `third_party/dmzbot/`; em Marfim, o texto terciário estava mais forte que o secundário (agora 72% e 68%); as cores de nome dos bots foram recalculadas para os fundos novos.
- **Da `main`, resolvidas com o merge da 07:** os 5 arquivos de `evals/` e `social-posts-template`.
- **Instáveis, passam fora da suíte:** `comms`, `runtime-coordinator`, `direct-coordination`, `helper-model`, `live-azure-access`, `usage-attribution`, `card-answerers`, `chat-followups-restart`, `cloud-computer-slow-start`, `claude-login-auth`, `bot-memory`, `broker-headers`, `engine-status-reads`, `warm-summary`, `wait-probes`, `ChatView.automation`, `HandoffCard` e `HtmlFilePreview`.
- **Ainda sem classificação:** `server/index.test.ts`, `server/cloud-computer-auto-sleep.e2e.test.ts`, `server/cloud-computer-lazy.e2e.test.ts` (repetido com a máquina carregada, falhou em 2 testes diferentes do primeiro), `server/registry-rows-review.test.ts` e `server/voice-notes-chat.e2e.test.ts`.

**Depois do merge da `main`:** em `3a587502`, 48 arquivos refeitos, com 1.163 testes aprovados e 1 falha (`turn-prompt-budget`), corrigida em `51975b26`. Em `51975b26`, no WSL: lint, typecheck, `tsc` dos evals, i18n e contraste com código 0, e 6 arquivos de guardas (96 testes) aprovados. Build, servidor empacotado, `test:electron` e a suíte completa não foram refeitos depois do merge.

**Conferência na tela (2026-12-12, antes da troca dos tons):** boas-vindas em Marfim e Marinho a 1280 px, e em Marfim numa janela de 375 px, onde a página de prévia mantém largura própria; entrada pelo navegador em Marfim (1280 e 375 px) e Marinho (375 px), com a resposta do servidor simulada. Falta rever Marfim com os tons novos.

Desvios desta etapa:

- **Envelope do CryptoKit.** Saiu de `server/phone-secret.test.ts` o vetor gerado pela Apple: o texto que ele autentica tem o nome antigo e um novo exige macOS. Os testes que cifram e abrem o envelope em JavaScript continuam.
- **Nome da licença no pacote.** `OpenMausBot-LICENSE.txt` e `OpenMausBot-NOTICE.txt` voltam a existir em `electron-builder.yml` e `scripts/build-npm-package.mjs`, como parte da atribuição.

## Restos para mudanças futuras

- A palavra “maus” sozinha (personagem, classes CSS `maus-*`, cabeçalhos `X-Maus-*`, `maus.ps1`, exemplos `maus.example.com`) não estava na busca da spec e continua.
- `apps/docs/content/docs/self-hosting/server-plan.mdx` ainda descreve o plano pago e a licença do projeto de origem, retirados na 07 e na 10; sem mudança planejada.
- Dezenas de botões, como o “Continuar” da entrada, ainda usam fundo azul com texto pequeno, o que o `DESIGN.md` proíbe. O contraste passa de 4,5:1.
- `pro.disclaimer` ainda diz que o app é gratuito e de código aberto; nenhum código usa a chave.

## Falhas anteriores vistas nesta cópia Windows

Fora do escopo e já presentes na base: `src/lib/social-posts-template.test.ts` procura `NOTICE` na raiz (movido na 2026-12-10-06); testes de home do Codex (links simbólicos no Windows) e de `toLocaleTimeString` (locale do sistema); no `pnpm test:electron`, 4 testes de sincronização de arquivos falham com `EPERM` ao criar link simbólico no Windows.
