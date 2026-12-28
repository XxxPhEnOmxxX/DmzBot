# Ledger — 2026-12-27-89

[Registro](../../../docs/changes/registro/2026-12-27-89.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md) (Q13)

## Levantamento: o que um bot carrega por padrão (2026-12-28)

Lido no código da `main` em `1b644d6efd`, sem executar. O piso do gerente (2026-12-28-04) foi lido na branch dele, ainda fora da `main`.

### Por que ele nasce aberto

`store.createBot` grava identidade, modelo e conversa, e quase nada sobre capacidade. Todo limite ausente quer dizer liberado (`server/stored-limits.ts`), então o que não foi escrito está ligado.

| Família | Bot recém-criado, sem padrão salvo | De onde vem |
| --- | --- | --- |
| Capacidades do catálogo (17) | todas, se a instalação as tem | `toolsOff` ausente; `shared/capabilities.ts` |
| Terminal, arquivos, web e subagentes do motor | ligados; só o driver do Claude sabe tirá-los pelo catálogo | `offOnEngine` em `server/tool-groups.ts` |
| Navegador | ligado, se a instalação o tem e o motor o monta | `bot.browser !== false` |
| Computador | automático: o turno pode escolher um lugar | `computer` ausente; `server/surface.ts` |
| Servidores MCP e apps da empresa | só os liberados a ele, ao grupo da linha dele ou a todos | ADR 0025 |
| Skills embutidas (10) | todas; 8 dependem de uma capacidade, `dmzbot-docs` e `social-posts` de nenhuma | `skills/*/manifest.json` |
| Skills da biblioteca | as de todos os bots e as do próprio grupo | `server/skill-library.ts`, `server/department-skills.ts` |
| Pesquisa, voz, modelo auxiliar, manutenção de memória | ligados, se a instalação os tem | campos ausentes |
| Memória | ligada | `memoryEnabled` ausente |
| Pastas, rotinas, canais, webhooks, ligações | nenhum, salvo rotina do padrão salvo, que nasce pausada | — |
| Colegas | os que o público e a regra entre grupos deixam alcançar | `canReach` em `server/peer-roster.ts` |
| Nível de aprovação | acesso total | `DEFAULT_APPROVAL_MODE` |
| Ferramentas sem capacidade | `tool_result_read`, `skill_read`, `attach_file`, `channel_event`, `lines`, `line_act`, `demands` e as três de computador | `ALWAYS_ON_TOOLS` |

Logo, MCP, apps, pastas, canais, rotinas e ligações já são conexão. O que a 89 muda são as capacidades do catálogo, o navegador, o computador e as skills embutidas.

### Por caminho de criação

| Caminho | O que recebe além do acima |
| --- | --- |
| Tela | o rascunho, num pedido só (`useDefaults: false`) |
| `POST /api/bots` por quem gerencia | o padrão salvo e o do grupo |
| `POST /api/bots` por membro | nada do padrão, e o que ele tira (2026-12-28-04) |
| Grupo | modelo, nível, instruções e perfil de capacidades, que só tira (ADR 0014, Q276 e Q704) |
| Bot pessoal | como o de membro, com a marca `defaultBot` |
| Bot feito por bot | apps e servidores do criador, se dono e público são os mesmos; depois, os limites dele |
| Cópia | os campos da origem |
| Bot pronto da galeria | textos, visual, rotinas pausadas e apps apenas sugeridos |
| Preset | textos, visual, playbooks, skills e notas; nunca permissão |
| Pacote e modelo compartilhado | os limites que viajam; o resto fechado |

### Três achados que decidem o desenho

1. **A conversa aberta guarda o recorte com que começou** (`server/host/conversation-capabilities.ts`): mudar capacidade só a alcança quando a sessão do motor recomeça ou depois de uma hora sem pedido. Numa linha única em uso, uma capacidade ligada pode demorar a chegar.
2. **Gravar o mínimo como limites (`toolsOff` com tudo) teria dois defeitos:** capacidade que o produto ganhar depois nasceria ligada nesses bots, e o mínimo se confundiria com o limite posto por alguém, que o piso do gerente protege.
3. **O aviso de hoje sobre o que está desligado** (`toolsOffPart`) manda a pessoa às configurações, ou o bot a `app_settings`, que é da capacidade `setup` e não existiria num bot mínimo.

## Spec (2026-12-28)

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-bot-com-o-minimo-e-conexoes.md) entregue para revisão. P2, P3, P4 e P6 decididas pelo Chefe; P1, P5, P7, P8 e P9 aguardam o usuário, cada uma numa seção.

Lido no código ao escrever, e que mudou o texto:

- **O turno confinado traz mais que o terminal fora:** volta para “perguntar” e, no Codex, deixa os arquivos só para leitura (`confinedApprovalParams`). A spec pede ao driver só o corte.
- **O dono com `bots.trust` e sem gerir o bot não muda o computador hoje:** `computer` não está em `OWNER_BOT_PATCH_FIELDS`. A tabela mantém.
- **O editor que não é dono já liga capacidades, mas não o navegador:** a tabela repete.
- **`create_bot` é da classe “Gravar e alterar”** (`server/action-class.ts`). Conexões dadas por automação ao bot novo pedem também “Dar acesso”: escolha da spec, dentro da P8.

## Revisão da spec e plano (2026-12-28)

O Chefe aprovou a spec com cinco ajustes, aplicados. [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-bot-com-o-minimo-e-conexoes.md) aprovado no que não aguarda o usuário: 17 passos, com o efeito desligado até a virada (T14).

Lido no código para os ajustes, sem executar:

- **Regime único.** Não apareceu motivo, fora dado antigo, para manter dois. O efeito fica desligado para todos até a virada, e depois ligado para todos.
- **Censo por texto:** 899 arquivos de teste chamam `.createBot(` ou citam `/api/bots`; 441 deles também citam ferramenta, navegador, computador ou o que o motor recebeu. A busca é larga e não diz quem precisa de quê; o ensaio da T4 diz.
- **Backup:** `restoredLimits` escreve `browser: false` e `computer: "off"` em todo bot, porque ausente queria dizer liberado. Com conexões, isso muda.
- **Apagar:** `createDeletedRuns` envolve `store.threadsGoing`, que corre antes de a conversa sair. O pedido entra no mesmo ponto.
- **Aviso:** `tellOnce` e `over` da caixa de entrada já dão um aviso por assunto. `home` cria a conversa da pessoa com o bot dela; se a pessoa saiu ou não tem bot próprio, não há linha, e o aviso passa à seguinte.
- **P4:** o recorte por conversa guarda `toolsOff` de propósito até o cache do prompt expirar. A T6 desfaz isso para o que muda no bot, e por isso espera os números da T2.

Nenhum teste nem typecheck rodado: só documentos, por pedido do Chefe.

**Decisões do usuário (2026-12-28, pelo Chefe):** P1, P5, P7, P8 e P9 como recomendadas; prova do Codex autorizada, com o usuário presente. A spec e o plano não têm mais ponto em aberto.

## T3 — campo, ADR, ajudante e censo (2026-12-28)

O campo existe e não muda nada: nenhum leitor o usa, e nenhuma rota o grava.

- **`shared/connections.ts`:** cada capacidade diz se é do mínimo (memória, conversas e cartões, pela P1) ou se é conectada. Uma nova não compila sem dizer. `connectionsOf` trata ausente, vazio e ilegível como a mesma coisa. Fez o papel do `readConnections` do plano; `server/connections.ts` fica para a T4.
- **O compilador pediu parte da T5 já aqui.** Um campo novo do bot tem de responder ao backup, à cópia, ao `neverWiderThan` e à carga. Entraram também o recorte de quem não edita, a auditoria e o resumo de segurança do salvamento (`bot-safety-digest.ts`), que garante que uma conexão tirada vá ao disco. Ficam para a T5: `computer` na cópia sem `bots.trust`, o piso e as provas pelas rotas.
- **Padrão do administrador não é bot.** `limitsOfDefaults` passa a dizer que não limita conexão. Sem isso, ele seria lido como um bot sem nada, e fecharia todo bot de membro na virada.
- **Backup:** o campo está como “fechado” até a T9. O arquivo ainda não o leva.
- **Ajudante:** `withOnly` e `withEverything` em `server/testing/bot-with-everything.ts`. Nenhum teste existente mudou ainda: quem precisa sai do ensaio da T4.
- **Mutação:** tirar o campo do recorte, da auditoria, da cópia ou dos padrões derruba o teste de cada um. O do resumo de segurança foi visto vermelho antes.
