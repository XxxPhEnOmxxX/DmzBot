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

Entrou na `main` pelos pull requests #1134 e #1150. O de 2026-12-31 (respostas 1 a 3, textos, mural e setor ilegível) está na branch `mudanca/2026-12-27-92` (ca8df3d8c5) e chega à `main` com o lote. Estado: **entregue**, com o curador desligado.

## Testes e gate

Testes focados de cada passo no ledger. Em 2026-12-31, sobre os grupos A e B: 90 arquivos, 818 testes focados passaram; depois da correção de tipos, curador e e2e de novo (94); `tsc` só dos arquivos tocados, lint, `i18n:check`, contexto e o roteiro de captura sem erro. A ponta de `bcd0c23773` (run 52455209773) caiu por um erro de tipo, corrigido; a de `52e853dc02` (run 52463710737) caiu num teto de leituras, corrigido. Depois, para o mural e o setor ilegível: 85 arquivos, 613 testes focados, tipos dos tocados e de quem os importa e lint dos tocados, cinco retiradas em que um teste caiu cada vez, e a releitura da revisora (“pode juntar”). O e2e do curador falhou uma vez por instabilidade do próprio teste, corrigida (25216e27b0). `typecheck` e `lint` inteiros, preflight, suíte e navegador não rodaram nessa última rodada. **Gate completo sobre o estado final: não rodou;** fica para o fim do lote.

## Conferência

Nível D2. Página real a 1440 e 390 px, Midnight e Daylight, em pt-br, com dados de teste, pelo roteiro `scripts/verify-skill-curator.ts`: estados, bot pessoal, chave numa arquivada e restaurar só com o teclado. As capturas estão fora do repositório. Não conferido: linhas na Atividade, leitor de tela, ponteiro grosso, inglês.

## Desvios

- A passada ficou atrás de uma chave desligada (Chefe, 2026-12-29); o usuário decidiu em 2026-12-31 ligá-la só depois da prova com o Claude real e da correção 1.
- Webhook e gatilho de aplicativo ativos também protegem (aceito pelo Chefe).
- Emenda de 2026-12-31 à spec (respostas 1 a 3): bot que não lista as arquivadas não tem nada arquivado; regras de todos os bots, texto do grupo e gatilho de canal também protegem.
- `server/drivers/codex.ts` mudou, pela leitura de um agente filho.
- Desfazer a exclusão de uma skill a recria sem a marca de autor (`rulesBy`); vale então a marca no texto (`source: person-rule`), e uma regra de pessoa sem ela perderia a proteção contra o arquivamento (ledger, P3). Não achei teste desse caso (procurei em `skill-rules-by.test.ts`).
- A linha da Atividade não diz a pedido de quem a habilidade voltou.
- A prévia e o histórico do Studio em pt-br diziam “skill” onde a lista diz “habilidade”; passaram a dizer “habilidade”.

## Decisões do usuário (2026-12-31)

“Todas recomendações”, às decisões em aberto: o que cada uma diz está no [registro](../../../docs/changes/registro/2026-12-27-92.md). Na mesma data, “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto” passou ao Chefe a liberação dos textos de tela.

Os textos de tela foram liberados pelo Chefe por essa delegação, com dois errados corrigidos (ledger, “Textos de tela”).

Três decisões o Chefe tomou pela mesma delegação, depois da releitura da revisora (podem ser desfeitas):

| Decisão | O que ficou |
| --- | --- |
| Mural da sala | skill citada no mural de uma sala de que o bot participa não é arquivada; o de sala alheia não conta |
| Leitura que falha | se o texto do setor do bot não pode ser lido, nada dele muda naquela passada, que tenta de novo na hora seguinte. Vale também para o texto geral do bot sem setor |
| “habilidade” | a prévia e o histórico do Studio em pt-br usam a palavra da lista |

Anotado pela revisora, sem conserto: o aviso no log de uma passada que falhou leva a mensagem do erro, e a de um arquivo de setor corrompido pode citar um trecho dele; o caminho do turno já registra a mesma mensagem.

## Com o usuário

A prova real do curador, e depois dela ligar `features.skillCurator`. É o que separa `entregue` de `verificada`.

**Precisa de:** o ambiente funcional atualizado com o lote; um bot no motor Claude, com a conexão de escrever skills (“Criar skills”) e conta real; acesso à pasta de dados do servidor para ler um arquivo. Para o Codex, o mesmo com conta dele, quando puder.

1. Pedir que o bot aprenda um procedimento pequeno e confirmar que a skill apareceu na lista.
2. Em outra conversa, pedir uma tarefa que a skill cobre, sem citar o nome.
3. Abrir `skill-state/<bot>/skill-curator.json` na pasta de dados e conferir que a skill tem `lastUsedAt` com a hora do passo 2.
4. Com `lastUsedAt` novo, ligar `features.skillCurator` (vale na próxima hora, sem reiniciar). Sem ele, não ligar e guardar o registro da conversa.

Ao ligar, nada é arquivado antes de 30 dias de trabalho contados do bot. Arquivar não apaga, e “Restaurar” está no nó Skills.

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
