# Ledger: PR P0 da 2026-12-14-28 (autoria de rotinas, webhooks e eventos de app)

Plano: docs/contexts/provedores-e-ferramentas/plans/2026-12-15-resto-da-autoridade-dos-agentes.md, seção "PR P0" e Tarefa 10.

| Passo | Commit |
| --- | --- |
| 1. Autor gravado e turno pelo autor | 81566115 |
| 2. Pausa antes do disparo, volta só para o mesmo autor | da6ec63c |
| 3. Assumir; rotina privada não é assumida | 65e9ca16, a3a44cc1 |
| 4. Avisos e Auditoria | 58d13467 |
| 5. E2e no modo servidor | e5866550 |
| Revisão: `origin/main` (PRs #80 e #81), sem conflito | be2767d6 |
| Revisão: autor sem acesso ao bot pausa | 619b0326 |
| CI do PR #84: continuação depois do limite do provedor | 33103607 |

## Decisões tomadas na execução

- Rotina que o servidor cria sem pessoa (a "Keep an eye on my day") nasce pausada com `no-author` e não gera aviso. Custo se errado: a rotina não roda até alguém assumir (achado E1 segue com o usuário).
- Reescrita do servidor no que o item faz (release da biblioteca da organização, `server/org-library-releases.ts:234`) tira o autor e pausa com `no-author`. Custo: rotina de biblioteca para a cada release até alguém assumir.
- Autoria pelo bot é de quem pediu o turno, também quando outra pessoa confirma o cartão. Turno sem pessoa não cria nem altera.
- O Desfazer de um cartão vale como ação do bot: não reativa o que está pausado por autoridade.
- Trocar o segredo e ler o endereço de um webhook exigem ser o autor ou poder assumir, também pela ferramenta do bot: com o segredo, a entrega roda com as permissões do autor.
- Testar ou executar agora o item de outra pessoa exige poder assumir, sem trocar o autor.
- Item desligado por uma pessoa não recebe motivo de pausa e não volta sozinho.
- Rotina privada é a que mora na conversa privada de alguém. Webhooks e eventos de app não têm essa noção.
- Um aviso por pessoa para tudo o que pausa na mesma passada.
- A continuação de um turno parado não é automação da pessoa: só o servidor a marca (`continuation`), o autor é a pessoa do turno ou da cadeia (depois de um reinício, quem escreveu a última linha de pessoa da conversa), e ela exige pessoa ativa e acesso ao bot, sem `routines.create`. Mudar o que ela faz a torna rotina comum. Sem pessoa, fica pausada e não acorda ninguém. Custo se errado: a continuação roda com autor errado depois de um reinício numa conversa em que várias pessoas escrevem.
- Revisão do orquestrador: o autor precisa poder conversar com o bot (nível `chat`, a mesma visibilidade da conversa); sem isso o item pausa com `author-lacks-access`. Confere no disparo e quando o compartilhamento do bot muda; mudança só na lista de um departamento aparece no disparo.

## Achados fora do escopo

- O aviso de rotina que falha (fica com a 2026-12-17-07) vai pela conversa da execução (dono do bot), não pelo autor (`server/index.ts:8481`, `routine-failed`). O autor de rotina em bot alheio não é avisado. Não afeta respostas.
- O envio para a nuvem adota registros crus (`server/cloud-send-kinds.ts:340`, `367`, `376`) sem tirar `createdBy`; está `off` no modo servidor.
