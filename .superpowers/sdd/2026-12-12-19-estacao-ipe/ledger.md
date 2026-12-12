# Execução da Estação Ipê · 2026-12-12-19

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) · [Grilling](grilling.md) · [ADR 0006](../../../docs/architecture/decisions/0006-ipe-motion.md)

Branch: `dev/2026-12-12-19-estacao-ipe` · PR: primeira publicação pendente · CI: aguardando o rascunho

## Etapas

| Tarefa | Commit | Primeiro teste vermelho | Verificação |
| --- | --- | --- | --- |
| 1. Identidade | primeiro commit da branch | 4 falhas por ausência do catálogo e da tabela em `shared/ipe-avatar.test.ts`, 6 testes anteriores verdes | `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts` passou nos 10 testes. Oxlint dos três arquivos TS e `pnpm exec tsc -p packages/phone-protocol/tsconfig.json` passaram. |

Em 12/12/2026 a main remota estava em `bd5d2aeab7`. Os IDs 19 e 20 e a ADR 0006 estavam livres. A 0005 está na branch da mudança 07. Node 24.19.0 e pnpm 10.33.0. O comando `pnpm install --frozen-lockfile` reutilizou os pacotes locais e manteve o lockfile.

A tabela em `packages/phone-protocol/src/ipe-avatar.ts` cobre 51 IDs e o alias `classic` das fixtures. A leitura e a validação são reexportadas por `shared/ipe-avatar.ts`. Os três IDs originais exercitam o contrato em isolamento até a geração do índice. A galeria em produção permanece intacta. Próxima tarefa após publicar o rascunho e conferir o CI é a 2, validação dos manifestos.
