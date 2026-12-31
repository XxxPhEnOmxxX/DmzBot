# 2026-12-27-92 — relatório

Curador de skills por uso: a habilidade que o bot aprendeu e não usa fica parada aos 14 dias de trabalho e arquivada aos 30, nunca apagada. **A passada nasce desligada** (`features.skillCurator`). O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-92.md) · [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-curador-de-skills.md) · [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-curador-de-skills.md).

## Resultado

| Parte | O que ficou |
| --- | --- |
| Prova por motor (P1) | Claude e Codex provados por captura; os outros motores suspendem o curador do bot |
| Contagem e autoria (P2, P3) | uso por bot, em arquivo próprio; regra ditada por pessoa nunca é arquivada |
| Arquivo e passada (P4, P5) | arquivada sai do prompt e volta quando lida ou pedida; passada diária sem modelo |
| Atividade e tela (P6, P7) | o que o curador fez aparece com o bot como autor; nó Skills com as notas e “Restaurar” |
| Ponta a ponta (P8) | 30 dias de trabalho, com reinícios, num servidor real com motor falso |

Entrou na `main` pelos pull requests #1134 e #1150.

## Testes e gate

Testes focados de cada passo no ledger. Em 2026-12-31, sobre os grupos A e B: 90 arquivos, 818 testes focados passaram; depois da correção de tipos, curador e e2e de novo (94); `tsc` só dos arquivos tocados, lint, `i18n:check`, contexto e o roteiro de captura sem erro. A ponta de `bcd0c23773` (run 52455209773) caiu por um erro de tipo, corrigido; a de `52e853dc02` (run 52463710737) caiu num teto de leituras, corrigido. **Gate completo sobre o estado final: não rodou;** fica para o fim do lote.

## Conferência

Nível D2. Página real a 1440 e 390 px, Midnight e Daylight, em pt-br, com dados de teste, pelo roteiro `scripts/verify-skill-curator.ts`: estados, bot pessoal, chave numa arquivada e restaurar só com o teclado. As capturas estão fora do repositório. Não conferido: linhas na Atividade, leitor de tela, ponteiro grosso, inglês.

## Desvios

- A passada ficou atrás de uma chave desligada (Chefe, 2026-12-29); o usuário decidiu em 2026-12-31 ligá-la só depois da prova com o Claude real e da correção 1.
- Webhook e gatilho de aplicativo ativos também protegem (aceito pelo Chefe).
- Emenda de 2026-12-31 à spec (respostas 1 a 3): bot que não lista as arquivadas não tem nada arquivado; regras de todos os bots, texto do grupo e gatilho de canal também protegem.
- `server/drivers/codex.ts` mudou, pela leitura de um agente filho.
- A linha da Atividade não diz a pedido de quem a habilidade voltou.
- A prévia e o histórico do Studio em pt-br diziam “skill” onde a lista diz “habilidade”; passaram a dizer “habilidade”.

## Decisões do usuário (2026-12-31)

“Todas recomendações”, às decisões em aberto: o que cada uma diz está no [registro](../../../docs/changes/registro/2026-12-27-92.md). Na mesma data, “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto” passou ao Chefe a liberação dos textos de tela.

Os textos de tela foram liberados pelo Chefe por essa delegação, com dois errados corrigidos (ledger, “Textos de tela”).

## Pendências

- Prova com Claude e Codex reais, e ligar a chave depois dela: do usuário.

## Rastreabilidade da entrega

| Requisito | Aceite | Tarefa | Teste | Evidência |
| --- | --- | --- | --- | --- |
| R1, R2 | A1, A2, A2b | P1 | `engines.test.ts`, `skill-reads.test.ts`, e2e do livro de uso | ledger P1; motor real só por captura contra API falsa |
| R3, R4, R5 | A3 a A5 | P2, P5 | `decide.test.ts`, `state.test.ts`, `host.test.ts` | ledger P2 e P5 |
| R6, R7 | A6, A7 | P3, P5 | `skill-rules-by`, `host.test.ts` | ledger P3 e P5 |
| R8, R9 | A8, A9 | P4 | `archive.test.ts`, `skill-curator.e2e.test.ts` | ledger P4 e P8 |
| R10, R11, R11b | A10 a A11b | P7 | matriz da rota, `SkillsNode.dom.test.ts` | ledger, capturas na página real |
| R12, R14, R15 | A12, A14, A15 | P4, P5 | `archive.test.ts`, `host.test.ts`, e2e | ledger P4, P5 e emenda |
| R13 | A13 | P6, P7 | testes da Atividade e do nó | nota na lista vista na página; Atividade só por teste |
