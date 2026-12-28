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
