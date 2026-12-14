# Relatório — 2026-12-13-04

## Resultado

No modo servidor, conversas, memória, “Sobre você”, bots e DmzBot são de cada pessoa, identificada por uma chave derivada do id do `identity.db`, que não muda com o e-mail. Nada disso depende mais do `CLOUD_TEAM`. Quem tem `bots.manage` configura os bots e libera o acesso a eles, sem ler as conversas de ninguém. Voltaram, por pessoa, o dono do bot, as menções, a presença e as perguntas encaminhadas. O modo local não muda.

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md), [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-13-dados-por-pessoa.md) e [ADR 0011](../../../docs/architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md). Os commits por tarefa estão no [ledger](ledger.md); os do fechamento são `edca7a66de`, `dfde4c1d38` (merge da `main`) e `f1edd99bf9`.

| # | Critério de aceite | Evidência |
| --- | --- | --- |
| 1 | Ninguém recebe a conversa privada de outra pessoa, nem com todas as permissões administrativas | `server/identity/per-person.e2e.test.ts`: rota, stream ao vivo e retomado, busca, prévia das instruções e backup |
| 2 | Trocar o e-mail não muda a chave nem o que a pessoa vê | `per-person.e2e.test.ts`, “keeps everything Ana has when her address changes”; `server/person-key.test.ts` |
| 3 | Só `bots.manage` muda o acesso; o dono ou `bots.manage` troca o dono, e fica na Atividade | `per-person.e2e.test.ts`, “is given to someone else only by who manages bots…” e “is handed on by its owner or who manages bots…” |
| 4 | Cada pessoa tem o próprio DmzBot, e não há um compartilhado | `server/identity/own-dmzbot.e2e.test.ts` |
| 5 | O catálogo tem 18 permissões, e o membro cria bots | `shared/identity/permissions.test.ts`; `per-person.e2e.test.ts`, “lets Diego make a bot of his own…” |
| 6 | O modo local passa nos mesmos testes de antes | Focados no gate local; a suíte inteira é a do CI |

## Testes e gate

Gate local em 2026-12-14, no Windows, com a árvore que virou `f1edd99bf9`:

- `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check`: saída 0.
- 141 arquivos de teste (os alterados na branch, as catracas, as configurações, as traduções e o backup): 1.881 aprovados, 5 falhas, 7 pulados e 3 `todo`.
- As 5 falhas são de `server/workspace-backup.test.ts`, que a branch não altera: `EPERM: operation not permitted, symlink`, porque este Windows não cria link simbólico sem privilégio. O usuário aceitou o commit nessa condição.
- Verificação do Windows pedida pelo `full-ci`: `pnpm test:packaged-server`, saída 0, em `94cffe3c84`.
- Fora desse conjunto, `server/index-10.test.ts` tem 1 falha, com e sem a correção de `edca7a66de`: o teste espera a saudação em inglês e a recebe em português nesta máquina.

Depois da primeira execução do CI, com a correção `ae096204a9` e a `origin/main` em `335ea19734`: `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` com saída 0; 143 arquivos de teste, 2.080 aprovados, 1 pulado, 3 `todo` e nenhuma falha.

Gate canônico: o `CI` do [PR #43](https://github.com/XxxPhEnOmxxX/DmzBot/pull/43), com `full-ci`. O link da execução, o commit testado e o resultado de cada job ficam no corpo do PR, porque gravá-los aqui criaria um commit que aquela execução não testou.

## Conferência

Tela conferida na Tarefa 13 e de novo na 12b, em Marinho e Marfim, a 1440 e 390 px, na galeria `people-preview.html` e no app com servidor descartável. Percursos, fotos, defeitos e o que não foi visto estão no [ledger](ledger.md), em “Conferência na tela (T13)”. Depois disso, a saída da página Importar e exportar no modo servidor foi coberta por testes, e não vista na tela. O roteiro manual de `docs/verification/identity.md` não foi percorrido.

## Desvios

- **Sem conversa de equipe (Tarefa 12b):** a conversa principal passou a ser de quem criou o bot. Emenda da ADR 0011, aprovada pelo usuário.
- **Backup fora do modo servidor:** a spec da 2026-12-12-08 incluía o backup em `server.manage`; a revisão final provou que ele entregava as conversas de todos. [Decisão do usuário](../../../docs/changes/decisions.md#backup-e-tabelas-da-04).
- **D8 e D9:** o aviso de gasto vai a quem tem `usage.manage`, sem a conversa, e o bot novo não oferece modelo de bot, escopo nem seção a quem não tem `bots.manage`. Decididas pelo usuário.

## Pendências

- Teste funcional do usuário no ambiente dele, pelo roteiro “Per-person privacy walk” de `docs/verification/identity.md`.
- Enquanto a 2026-12-12-09 não entregar o backup da infraestrutura, o modo servidor não tem backup pelo produto.
- 2026-12-14-13: tabelas de dados do bot comuns a quem o usa.
- 2026-12-14-12: limite de 50.000 conversas com a pessoa gravada.
- 2026-12-13-05: a confiança `service` do shell dos bots ainda lê qualquer conversa.
- 2026-12-13-12: conexões por pessoa.
- `vite build` estourou a memória do Node nesta máquina; o pacote de produção é conferido no CI.
