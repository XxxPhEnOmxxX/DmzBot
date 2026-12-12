# Execução da Estação Ipê · 2026-12-12-19

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) · [Grilling](grilling.md) · [ADR 0006](../../../docs/architecture/decisions/0006-ipe-motion.md)

Branch: `dev/2026-12-12-19-estacao-ipe` · PR: [#20](https://github.com/XxxPhEnOmxxX/DmzBot/pull/20) · CI: [execução 49038861287](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49038861287) em `2ce0bb5f94` com preflight verde, CI bloqueado por design no rascunho

## Etapas

| Tarefa | Commit | Primeiro teste vermelho | Verificação |
| --- | --- | --- | --- |
| 1. Identidade | `7945ba7032` | 4 falhas por ausência do catálogo e da tabela em `shared/ipe-avatar.test.ts`, 6 testes anteriores verdes | `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts` passou nos 10 testes. Oxlint dos três arquivos TS e `pnpm exec tsc -p packages/phone-protocol/tsconfig.json` passaram. |
| 2. Catálogo | lote de validação | 16 falhas sem leitor de manifestos | `pnpm exec vitest run scripts/ipe-catalog.test.ts shared/ipe-avatar.test.ts src/locales/vocabulary.test.ts scripts/testing/file-size-ratchet.test.ts` passou em 28 testes, incluindo o teste adicional de link de diretório. TypeScript dos scripts passou. |

Em 12/12/2026 a main remota estava em `bd5d2aeab7`. Os IDs 19 e 20 e a ADR 0006 estavam livres. A 0005 está na branch da mudança 07. Node 24.19.0 e pnpm 10.33.0. O comando `pnpm install --frozen-lockfile` reutilizou os pacotes locais e manteve o lockfile.

A tabela em `packages/phone-protocol/src/ipe-avatar.ts` cobre 51 IDs e o alias `classic` das fixtures. A leitura e a validação são reexportadas por `shared/ipe-avatar.ts`. Os três IDs originais exercitam o contrato em isolamento até a geração do índice. A galeria em produção permanece intacta. Próxima tarefa após publicar o rascunho e conferir o CI é a 2, validação dos manifestos.

Após integrar a main e manter as entradas de ambos os registros, os 10 testes passaram novamente. O hook local indicou ENOENT no lint e na guarda de fonte. Em `2ce0bb5f94`, `pnpm exec vitest run scripts/testing/file-size-ratchet.test.ts` passou em 1 teste, `pnpm lint` e `pnpm typecheck` saíram com código zero. Sem ferramenta Auto-fix nesta sessão, vale o acompanhamento direto de CI, conflitos e revisões do guia.

A etapa 2 usa `src/lib/ipe-motion/catalog.ts` e `scripts/ipe-catalog.ts`. A fixture de WebP sem perda tem 512 px e o índice registra o SHA-256 do conteúdo por coleção. A estrutura do arquivo é validada no gerador. A decodificação completa será testada com os arquivos reais. O Docker copia os diretórios necessários. A ativação no build e o carregamento das artes pelo Vite entram com a primeira coleção real na etapa 5. Próximo passo é a composição da etapa 3.
