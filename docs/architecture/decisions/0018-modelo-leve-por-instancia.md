# ADR 0018 — Modelo leve por instância para consulta e aviso entre bots

| Campo | Valor |
| --- | --- |
| Estado | accepted (Q447, 2026-12-21) |
| Data | 2026-12-21 |
| Escopo | plataforma (Provedores e ferramentas, Servidor e conversas, Interface e desktop) |
| Mudança | 2026-12-21-14 |
| Complementa | [ADR 0017](0017-assinaturas-pelo-broker.md) §6 (modelo e modelo reserva por instância), sem alterá-la |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/grilling.md), Q416–Q421 e Q442–Q446, confirmados em 2026-12-21; [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-21-modelo-leve-entre-bots.md) |

## Contexto e problema

Fatos (código da `main` em `011c5dec20`):

- O modelo de um turno é o da conversa ou, sem ele, o do bot (`projectBotForTask`, `server/store.ts`). Só há troca automática no modelo rápido do turno de pessoa de bot `conversational` (`server/turn-route.ts`) e no modelo auxiliar das tarefas internas (`server/side-jobs.ts`).
- `coordinate_bots` não diz modelo nem esforço; consulta e aviso rodam na conversa de trabalho do colega, no modelo dele (`server/index.ts:11542`, `:11561`).
- `model` e `effort` entram na chave do processo do Claude (`server/drivers/claude.ts:875`): trocar no meio da conversa relança a CLI e reescreve o cache.
- Turnos de bot sem ferramenta somam 18% do custo de bot no funcional, todos no Sonnet.

Hipótese, a medir pela 2026-12-21-15 antes de ligar (Q420): a consulta e o aviso não perdem qualidade num modelo menor do mesmo motor.

## Decisão

1. **Modelo leve por instância.** Quem tem `providers.manage` escolhe, por instância, um modelo leve do catálogo da própria instância (mesmo motor e mesma conta do bot). Fica em `config.json`, em `instances.<id>.lightModel`, opcional; ausente, não há modelo leve (Q419).
2. **Uso por bot.** Cada bot liga ou desliga o uso (`lightPeerTurns`, desligado por padrão). Nada liga a função por padrão (Q420).
3. **Só consulta e aviso recebidos.** O modelo leve vale só para `coordinate_bots` em modo consulta ou aviso, fora de sala, na conversa permanente do colega; trabalho, rotina, webhook, sala, meta e a retomada de quem pediu nunca o usam (Q416, Q418).
4. **Quem pede escolhe só o nível.** `coordinate_bots` aceita `model_tier: "light" | "default"`, nunca um modelo; a omissão vale `light` em consulta e aviso (Q421).
5. **Fixo por conversa.** O modelo leve roda numa conversa de consulta própria por destinatário, remetente e audiência de origem, nascida com ele e sem o histórico de trabalho (Q417, Q442). O aviso com `thread: "standing"` usa a mesma conversa (Q443). Sem a rota leve, nada muda, nem a conversa (Q444). Mudar o modelo leve, a instância ou o uso no bot vale para a conversa nova; nenhuma conversa troca de modelo turno a turno.
6. **Queda com aviso.** Se o modelo leve é recusado ou bate no limite de escopo `model`, o turno roda de novo no modelo do bot, com aviso na conversa, uma vez; a recusa fica guardada por instância até ser salva de novo, e a conversa é fechada (Q445); limite `engine` ou `credits` não troca de modelo (Q421, ADR 0017 §6.2).
7. **Prompt igual.** A consulta leve usa o mesmo prompt e as mesmas ferramentas; o prompt enxuto, se vier, é perfil do catálogo da 2026-12-16-03, nunca `toolScope` (Q421).

## Alternativas

- **Só baixar o esforço:** raciocínio é ~5% do custo; o modelo pesa mais. Recusada pela Q418.
- **Modelo leve escolhido por quem pede, por id:** põe na mão do bot uma escolha de custo e conta que é de quem administra. Recusada pela Q421.
- **Modelo leve por bot, sem a instância:** repete a escolha em cada bot e permite um modelo de outro motor, com outra conta. Recusada pela Q419.
- **Consulta leve na conversa de trabalho:** trocaria o modelo turno a turno, relançando o processo e reescrevendo o cache. Recusada pela Q417.
- **Ligar já, por padrão:** sem medida de qualidade. Recusada pela Q420.

## Consequências

- **Benefícios:** consulta e aviso custam uma fração; o cache da conversa de trabalho não é reescrito por eles.
- **Custos:** mais uma conversa por par de bots e audiência; dois controles novos na interface; um parâmetro novo no `tools/list` dos agentes (goldens).
- **Riscos:** a consulta deixa de ver o histórico de trabalho e pode responder com menos contexto; um modelo leve fraco pode errar a resposta. Ambos medidos pela 2026-12-21-15 antes de ligar.
- **Segurança:** nenhuma credencial nova; a conversa respeita a audiência (ADR 0011).
- **Contratos e dados:** `instances.<id>.lightModel` em `config.json`, `lightPeerTurns` no bot, `kind: "consult"` em `TaskOpenedBy` (`packages/phone-protocol/src/task-provenance.ts`), `model_tier` em `coordinate_bots`, `lightModel` no `PATCH /api/instances/:id`.

## Migração e verificação

- Sem migração: campos opcionais, ausentes valem desligado.
- Evidência no relatório da 2026-12-21-14: os critérios 1 a 10 da spec, a fixture isolada e a primeira medida da 2026-12-21-15 com a função ligada, autorizada pelo usuário.
- Aceita, atualiza na mesma mudança o charter de Provedores e ferramentas (termo **Modelo leve**, índice) e o de Servidor e conversas (conversa de consulta em "Não há conversa de equipe").
