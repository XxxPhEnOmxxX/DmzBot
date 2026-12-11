# Ledger — 2026-12-10-08, rebranding MegaDMZ

Plano: [2026-12-10-rebranding-megadmz.md](../../../docs/contexts/interface-e-desktop/plans/2026-12-10-rebranding-megadmz.md). Spec: [2026-12-10-rebranding-megadmz.md](../../../docs/contexts/interface-e-desktop/specs/2026-12-10-rebranding-megadmz.md). Grilling: [grilling.md](grilling.md).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, grilling, spec e plano | `58e005aa` · `0d39326b` | — (documentação) |
| A1. Só Marinho e Marfim | `fb6e7994` | `src/lib/skins.test.ts` (`SKIN_IDS` e nomes), `src/lib/skins.default.test.ts` (skin salva `aurora` volta a Midnight), `shared/theme.test.ts` (tema salvo com `halloween` é lido sem a skin), `server/themes/routes.test.ts` (`skin: "aurora"` responde 400): 4 falhas |
| A2. Paleta e fonte | `560e577d` | `src/lib/fonts.test.ts`: as duas skins começam por `"Avenir Next", Arial`, sem Geist, peso 400 e sem `0.012em` (1 falha) |
| A3. `DESIGN.md` | `76a79b04` | — (documentação) |
| A4. Ícones e logo | — | bloqueada até o kit da marca (Q8) |
| B1 a B4. Nome | — | esperam a 2026-12-09-10 entrar em `main` |

## Desvios do plano

- **A1, efeitos sazonais.** Saiu o “vestir para o festival” (`src/lib/festival-dress.ts`, a linha em Aparência e o aviso de fantasia no editor de avatar). Os corpos de festival (abóbora, laddu e afins) continuam como escolha de avatar do bot, porque não dependem de skin.
- **A1, schema de tema.** `skin` em `themeFileSchema` usa `.catch(undefined)`: um tema salvo com skin desconhecida é lido sem ela. O caso `unknown-skin` saiu da lista de inválidos de `shared/theme.test.ts`. A rota de tema ativo continua recusando skin desconhecida (400).
- **A1, hashes de catálogo.** Em vez de `--record-hashes`, que gravaria 826 hashes pendentes de outras mudanças, só foram retirados os hashes das chaves apagadas e atualizados os das duas taglines.
- **A2, além de `src/styles.css`.** A paleta também entrou onde a cor da skin aparece antes da página: `electron/skin-overlay.cjs` (botões da janela no Windows), `electron/window-chrome.mjs`, `index.html` (`theme-color`), `public/manifest.webmanifest`, o fundo padrão de `src/lib/theme/runtime.ts` e as páginas nativas (`error-pages`, `startup-screen`, `ssh-launch`, `registry-recovery`, `talk-panel`). O bloco P3 de Midnight e Daylight saiu, porque deslocaria o azul da marca.
- **A2, tons para contraste.** `accent-ink` é um marinho mais fundo (`#08141c`), o único tom que passa 4,5:1 sobre o azul oficial; `danger` de Marinho passou a `#ff6b7a` com texto marinho. Tabela dos derivados no `DESIGN.md`.
- **A2, conferência na tela.** O fixture isolado (`scripts/control-omb.ts launch`) não subiu no Windows (log vazio). A conferência foi feita nas páginas de prévia do Vite (`inbox-preview`, `onboarding-preview`, `question-cards-preview`), em Marinho e Marfim, 800 px e 375 px. Fica para a cópia Linux do WSL no gate.

## Falhas anteriores vistas nesta cópia Windows

Fora do escopo e já presentes na base: `src/lib/social-posts-template.test.ts` procura `NOTICE` na raiz (movido na 2026-12-10-06); testes de home do Codex (links simbólicos no Windows) e de `toLocaleTimeString` (locale do sistema).
