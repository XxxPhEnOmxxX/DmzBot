# Grilling — quem vê cada automação (2026-12-24)

**Pedido:** "Tratar as rotinas de sala e as criadas pela tela sem conversa privada, cujo nome, prompt e agenda aparecem a quem usa o bot e a quem tem `bots.manage`" (enunciado da mudança, [registro](../../../docs/changes/registro/2026-12-13-10.md)).

**Mudanças relacionadas:** 2026-12-24-33 e 2026-12-24-34 (defeitos achados no levantamento, corrigidos), 2026-12-14-28 (mandato e acompanhamento das automações, ADR 0021), 2026-12-13-11 (grupos e responsáveis), 2026-12-14-30 (quem gerencia sem ler), 2026-12-17-46 (rotina e webhook só para o autor e quem gerencia).

**Recomendações:** todas aceitas em 2026-12-24. A Q758 vale na forma revista depois do levantamento.

## Fatos levantados

Provados por teste de caracterização em servidor isolado com motor falso (`server/routine-visibility.e2e.test.ts`, commit `108be3b531`, com as correções `d16f11370a` e `40ea7e0460`).

- Quem usa o bot não vê nas listas nada do que outra pessoa criou.
- Rotina nascida numa conversa privada é só do autor.
- Meta e webhook de sala só existem, nas listas, na ferramenta do bot e na exportação, para quem lê a sala (2026-12-24-33 e 2026-12-24-34).
- Quem tem `bots.manage` recebe hoje o texto das instruções de rotina criada na tela, de webhook e de evento de app de outra pessoa, também quando os resultados vão à conversa privada do autor.
- Quem tem `bots.manage` recebe hoje as instruções de rotina nascida numa sala que não lê.
- As execuções (o que rodou) já não vão a quem só gerencia (`server/routine-author-list.test.ts`).

Lidos no código, sem rodar:

- Quem tem `bots.manage` tem nível "editar" em todo bot que vê (`server/bot-visibility.ts`, `level`), então pode assumir o que não é de conversa privada alheia (`server/host/automation-authority.ts`, `mayTake`).
- Assumir acontece hoje só como efeito de mudar ou reativar o item de outra pessoa (`editing`, no mesmo arquivo). Não há uma ação "assumir", e o autor anterior não é avisado (`server/host/automation-notices.ts`).

Não conferido: a tela e o calendário no navegador; se quem gerencia sem ler abre a conversa em que a própria automação roda.

## Decisões

| Q | Decisão |
| --- | --- |
| Q758 | **Forma revista:** quem gerencia um bot sem ler as conversas dele pode criar rotina e webhook. O resultado aparece no acompanhamento das automações, não numa conversa que ninguém lê. |
| Q760 | Quem só gerencia vê, da automação de outra pessoa criada na tela, do webhook e do evento de app: nome, agenda, autor e estado. As instruções só depois de assumir. |
| Q761 | Rotina nascida numa sala segue quem lê a sala de origem: quem gerencia e não a lê não vê nada dela. |
| Q762 | Rotina criada na tela com resultados na conversa privada do autor: a mesma resposta da Q760. |

## Fora do escopo

- O canal de entrada: segue a [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md).
- Mandato e tela de acompanhamento (2026-12-14-28); esta mudança diz quem vê cada item nela.
- Ampliar quem vê: quem está numa sala e não é o autor nem gerencia não passa a ver a rotina nascida nela.
- Execuções, conversas e memória: regras atuais.

## Confirmação

Usuário, 2026-12-24, "Prossiga com as recomendações", transmitida pelo Chefe, depois de ler a lista completa das perguntas. Confirma Q758 (na forma revista, também transmitida pelo Chefe), Q760, Q761 e Q762.
