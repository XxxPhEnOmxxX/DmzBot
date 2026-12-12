# Execução da Estação Ipê · 2026-12-12-19

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) · [Grilling](grilling.md) · [ADR 0006](../../../docs/architecture/decisions/0006-ipe-motion.md)

Branch: `dev/2026-12-12-19-estacao-ipe` · PR: [#20](https://github.com/XxxPhEnOmxxX/DmzBot/pull/20) · CI: [execução 49039871702](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49039871702) em `55f704be4c` com preflight verde, CI bloqueado por design no rascunho

## Etapas

| Tarefa | Commit | Primeiro teste vermelho | Verificação |
| --- | --- | --- | --- |
| 1. Identidade | `7945ba7032` | 4 falhas por ausência do catálogo e da tabela em `shared/ipe-avatar.test.ts`, 6 testes anteriores verdes | `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts` passou nos 10 testes. Oxlint dos três arquivos TS e `pnpm exec tsc -p packages/phone-protocol/tsconfig.json` passaram. |
| 2. Catálogo | `4c51f0ed7c` | 16 falhas sem leitor de manifestos | `pnpm exec vitest run scripts/ipe-catalog.test.ts shared/ipe-avatar.test.ts src/locales/vocabulary.test.ts scripts/testing/file-size-ratchet.test.ts` passou em 28 testes, incluindo o teste adicional de link de diretório. TypeScript dos scripts passou. |
| 3. Composição | `55f704be4c` | Falharam 8 testes do motor e 3 da montagem no DOM | `pnpm exec vitest run src/lib/ipe-motion src/components/mascot-clock.test.ts src/components/IpeAvatar.dom.test.ts` passou nos 23 testes. Oxlint focado e `pnpm exec tsc -b` passaram. |
| 4. Inspeção | lote da página | 2 testes falharam sem seleção e camadas | `pnpm exec vitest run src/mascot-preview.dom.test.ts src/components/IpeAvatar.dom.test.ts` passou em 6 testes. TypeScript e Oxlint focado passaram. |

Em 12/12/2026 a main remota estava em `bd5d2aeab7`. Os IDs 19 e 20 e a ADR 0006 estavam livres. A 0005 está na branch da mudança 07. Node 24.19.0 e pnpm 10.33.0. O comando `pnpm install --frozen-lockfile` reutilizou os pacotes locais e manteve o lockfile.

A tabela em `packages/phone-protocol/src/ipe-avatar.ts` cobre 51 IDs e o alias `classic` das fixtures. A leitura e a validação são reexportadas por `shared/ipe-avatar.ts`. Os três IDs originais exercitam o contrato em isolamento até a geração do índice. A galeria em produção permanece intacta. Próxima tarefa após publicar o rascunho e conferir o CI é a 2, validação dos manifestos.

Após integrar a main e manter as entradas de ambos os registros, os 10 testes passaram novamente. O hook local indicou ENOENT no lint e na guarda de fonte. Em `2ce0bb5f94`, `pnpm exec vitest run scripts/testing/file-size-ratchet.test.ts` passou em 1 teste, `pnpm lint` e `pnpm typecheck` saíram com código zero. Sem ferramenta Auto-fix nesta sessão, vale o acompanhamento direto de CI, conflitos e revisões do guia.

A etapa 2 usa `src/lib/ipe-motion/catalog.ts` e `scripts/ipe-catalog.ts`. A fixture de WebP sem perda tem 512 px e o índice registra o SHA-256 do conteúdo por coleção. A estrutura do arquivo é validada no gerador. A decodificação completa será testada com os arquivos reais. O Docker copia os diretórios necessários. A ativação no build e o carregamento das artes pelo Vite entram com a primeira coleção real na etapa 5. Próximo passo é a composição da etapa 3.

A etapa 3 integra `src/components/IpeAvatar.tsx` ao relógio existente. As matrizes de `src/lib/ipe-motion/` herdam a transformação do pai e o cache compartilha a decodificação até a última liberação. Os testes de ângulo e de descarte passaram a medir a rotação independentemente da escala e a usar uma imagem simulada liberável. Próxima etapa é adaptar a página de inspeção.

O componente de inspeção em `src/mascot-preview.tsx` recebe artes injetadas. A página existente continua acessível até a montagem com a Luma real na etapa 5. O primeiro `pnpm exec vite build` atingiu o limite padrão do Node (saída 134). Com `NODE_OPTIONS=--max-old-space-size=4096` conforme `docs/ci.md`, passou em 1 min 17 s. Nenhum caminho de inspeção ou de matrizes em `dist`. Avisos preexistentes de CSS, anotações, importação circular e tamanho de chunks. Próxima etapa é a Luma original.
