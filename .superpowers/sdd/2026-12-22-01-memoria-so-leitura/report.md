# Relatório da 2026-12-22-01

Memória da sala só para leitura, por arquivo, quando quem pede não gerencia bots. Entregue em 2026-12-23.

| Critério | Prova |
| --- | --- |
| 1. membro lê tudo e não muda nada por arquivo | `memory-read-only.linux.test.ts`, `team-box-scope.linux.test.ts` |
| 2. a ferramenta grava no mesmo turno, até o teto | `memory-read-only.linux.test.ts` |
| 3. quem gerencia edita por arquivo | `memory-read-only.linux.test.ts` |
| 4. automação de quem não gerencia, ou sem autor | `memory-write-policy.test.ts`; sem autor, também em caixa real |
| 5. troca de processo nos quatro motores | `kept-process-audience.test.ts`; Claude também em caixa real |
| 6. motor adiantado na conversa privada | `memory-read-only.linux.test.ts` |
| 7. conversa privada como antes | `memory-read-only.linux.test.ts` |
| 8. conversa fechada | `memory-write-policy.test.ts`; a ligação ao canal é da 2026-12-23-28 |
| 9. aviso curto, fora da parte fixa | `memory-write-policy.test.ts` e a medida de bytes do ledger |
| 10. latência da troca de pessoa | Q554, no ledger |
| 11. `server/index.ts` não cresce | catraca de tamanho |

**Limites:** sem a caixa, um comando de shell passa do teto. Codex, Pi e ACP não foram medidos com a CLI real, que a VM não tem. Rotina com alvo “meta de sala” não guarda memória (2026-12-23-39).

**Falta:** o teste do usuário no ambiente funcional. Numa sala, um membro pede ao bot que lembre de algo e depois que edite o arquivo da memória direto.
