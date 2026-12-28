# Ledger — 2026-12-27-87

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md) · [Registro](../../../docs/changes/registro/2026-12-27-87.md)

## T1 — células em aberto e matriz por perfil

- **Vermelho:** com as 23 células vazias, `bot-config-matrix.test.ts` listou as 23 e o e2e disse, em cada linha, quem a rota deixou entrar. Depois, 98 linhas verdes nos nove perfis, nos dois sentidos.
- **Como pergunta:** um servidor isolado com motor falso, uma pessoa por perfil. Cada permissão extra é dada a todos numa rodada própria, e a última rodada não dá nenhuma: assim se vê também quem é recusado sem ela. Tudo é lido antes de qualquer escrita. Resposta que não é sim nem recusa conta como erro do exemplo.
- **Autor separado do dono:** a rotina é de quem conversa e o webhook é de quem edita. Com o dono como autor, os dois papéis se confundiam.

### O que as rotas responderam, onde a spec dizia outra coisa (vale a rota)

| Linha | Spec dizia | Rota |
| --- | --- | --- |
| Chave de skill da biblioteca | D, G | `server.manage`; hoje a tela a mostra a D e G, e a rota recusa |
| Pôr em todos os bots | D, G | só o dono; quem gere recebe recusa |
| Orçamento de ferramentas | D, G | só G |
| Envio em seu nome | G | D também altera |
| Quem usa | B vê | E, D e G recebem a lista; só B altera |
| Turnos leves; setor | parte vê | todos recebem |
| Lista de comandos | +T altera | também precisa editar o bot |
| Cofre | K | guardar segredo da empresa pede K e `server.manage` |
| Memória emprestada | D, G | rota não montada neste servidor |
| Perfil de capacidades | B | lista só a B; `PATCH {capabilityProfile}` também aceita o responsável, que não recebe a lista |

### Salas e itens nas linhas de trabalho

- **Sala:** todos os que leem a sala recebem a linha, também quem só vê o bot. Restrito um dos bots dela, só o dono dele e o operador continuam a recebê-la.
- **Item:** só quem conversa com o bot, e o operador. Quem só vê o bot recebe 404.
- **Quem só tem `bots.manage`** não recebe nenhuma linha: gerir não abre conversa.
- Sala é criada pelas rotas. O item é escrito no registro de linhas com o servidor parado, como em `work-lines-access.e2e.test.ts`; nenhum canal de evento real rodou.

### Decisões

- **O teste da spec contra o dado** fica em `src/testing/bot-config-matrix.test.ts`, sem servidor: responde em segundos. O plano o punha no e2e.
- `ConfigRow` ganhou, além do plano, `title`, `needs`, `readNeeds` e `unproved`; `write` é uma lista. `place` diz nó, bloco e modal; os nomes são os que a T6 a T12 vão usar.
- As seis linhas “Só no painel simples” são navegação, sem coluna de quem vê: ficam fora do dado.

### Não provado aqui

- Abrir o computador e a última tela, conectar um app e a chamada ao vivo com provedor de verdade: só a permissão foi exercitada.
- Lido no código, sem exercício: quem lê as trocas entre setores, “agir como dono” da API, uso de todos, apagar o próprio item do cofre (coberto por `vault.test.ts`).
