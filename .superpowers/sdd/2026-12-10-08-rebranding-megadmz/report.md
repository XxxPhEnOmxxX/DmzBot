# Relatório — 2026-12-10-08, rebranding MegaDMZ

## Resultado

Entregue na branch `dev/2026-12-10-08-rebranding-megadmz` ([PR #5](https://github.com/XxxPhEnOmxxX/DmzBot/pull/5)). Spec: [2026-12-10-rebranding-megadmz](../../../docs/contexts/interface-e-desktop/specs/2026-12-10-rebranding-megadmz.md). Plano: [2026-12-10-rebranding-megadmz](../../../docs/contexts/interface-e-desktop/plans/2026-12-10-rebranding-megadmz.md). Ledger: [ledger.md](ledger.md), com os commits de cada tarefa.

- **Marca (bloco A):** só as skins Marinho e Marfim, paleta e fonte do manual, ícones e assinatura gerados de `build/brand/*.svg`.
- **Nome (bloco B):** DmzBot da MegaDMZ no lugar do nome do projeto de origem em código, pacotes, arquivos e documentação; variáveis `DMZ_*` e dados em `~/.dmzbot`. O projeto de origem só aparece na atribuição de `third_party/openmausbot/`, no `LICENSE` e nos registros do processo.

## Testes e gate

Gate completo na máquina do mantenedor, em `7f61c20003`, com a `main` de `2c4f02b67c` na branch. Depois dele entraram só documentos e três comentários de código, com o merge de `90045d09da`.

| Onde | Comando | Resultado |
| --- | --- | --- |
| WSL | `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:contrast`, `pnpm build`, `pnpm test:packaged-server` | código 0 em todos |
| WSL | `pnpm test:electron` | 2.702 aprovados, 0 falhas |
| WSL | `pnpm exec vitest run` (suíte inteira) | 51.936 de 52.295 testes aprovados, 2 falhas, 354 pulados e 3 a fazer; 3.941 de 4.022 arquivos aprovados |
| Windows | `pnpm test:packaged-server`, `pnpm build:cua:win`, `pnpm smoke:cua-win`, `pnpm smoke:cua-win-lend` | código 0 em todos |
| Windows | `pnpm test:electron` | 2.624 aprovados, 6 falhas |
| Windows | os e2e de `scripts/testing/host-e2e.ts` e os testes focados | 262 aprovados, 4 falhas, 170 pulados |

Classificação das falhas, nenhuma da 08:

- **`server/cloud-computer-lazy.e2e.test.ts` e `server/cloud-computer-background.test.ts` (WSL):** instáveis. O primeiro passou 3 de 3 vezes sozinho. O segundo falhou 1 de 3 e depois passou 12 de 12; no código da `main`, também 12 de 12. Nele, a 08 só mudou nomes.
- **`electron/vendor-updater.node-test.mjs`, relaunch (WSL):** passou nesta execução e falhou nas anteriores; no código da `main`, falhou 3 de 3 vezes.
- **`server/headless-cli.e2e.test.ts` (3) e `server/portable-hermes.e2e.test.ts` (1), no Windows:** anteriores. Falham igual no código da `main`, por uma asserção do libuv ao encerrar o Node e por `EPERM` ao executar o `python.exe` do teste.
- **Electron no Windows (6):** quatro precisam criar link simbólico (`EPERM`) e dois testam o AppImage, do Linux (o primeiro para em `mv` ausente); os seis passam no WSL.

CI do GitHub Actions: não rodou neste PR, a pedido do usuário ([decisão](../../../docs/changes/decisions.md)). Ficam sem cobertura o que só ele executa: o e2e do instalador e o da atualização do servidor em Ubuntu, o pacote Linux com smoke, os evals de comportamento, o build do navegador embutido no Windows e o macOS.

## Conferência

- Marinho e Marfim no app com o fixture isolado (conversa, menu do perfil, Configurações, Aparência e Sobre), a 1280 e 375 px, mais boas-vindas e entrada pelo navegador. Detalhes no ledger.
- Marfim com os tons finais (2026-12-12), em páginas de prévia: caixa de entrada e cartões de pergunta a 1280 e 375 px; lista de bots e dispositivos a 1280 px. Sem erro de console além das chamadas ao servidor, que a prévia não sobe.
- Teste funcional do usuário (2026-12-12), no Windows, com o código da `main` (`9a3de74a84`) em modo de desenvolvimento: conversa com o bot e criação de uma equipe de seis bots, na janela de desktop e no navegador. Aprovado: “Aprovado, pode marcar a 08 como verificada”.

## Desvios

Os do [ledger](ledger.md). O principal: B1, B2 e B3 saíram num commit só, porque os nomes aparecem juntos em cerca de 4 mil arquivos.

## Pendências

- Os dados em `~/.openmausbot` de uma instalação anterior não são lidos pelo nome novo.
- Os restos listados no ledger, entre eles os botões azuis com texto pequeno, contra o `DESIGN.md`.
