# Grilling — modelo e esforço por tipo de turno (2026-12-21)

**Pedido do usuário:** a análise de consumo de tokens de 21/12 ([grilling da 2026-12-16-03](../2026-12-16-03-catalogo-de-capacidades/grilling.md), Q393) abriu a 2026-12-21-14: modelo e esforço por tipo de turno, fixos por conversa e nunca trocados turno a turno, consulta entre bots e rotina podendo nascer com modelo menor, `coordinate_bots` ganhando como pedir e prompt enxuto para consulta.

**Mudanças relacionadas:** 2026-12-21-15 (referência de qualidade), 2026-12-21-10, 2026-12-21-12, 2026-12-16-03, 2026-12-14-27 (ADR 0017), 2026-12-14-28, 2026-12-14-02.

**Recomendações:** todas aceitas (Q416–Q421: "Todas recomendações").

## Fatos levantados

- O que existe (lido): modelo e esforço do bot; modelo por conversa (`start_thread` com `model_selection`); modelo rápido automático só para turno de pessoa de bot `conversational` (`server/turn-route.ts`); decisor de esforço só para pessoa, desligado por padrão (`server/index.ts:6502`); modelo por rotina (`server/routine-input.ts`); modelo auxiliar só para tarefas internas (`server/side-jobs.ts`); reserva só em falha ou limite (ADR 0017 §6).
- `coordinate_bots` não tem modelo nem esforço; a conversa nova de colega nasce sem `modelSelection` (`server/index.ts:11596`); `consult` usa a conversa permanente do colega, a mesma do trabalho (`server/index.ts:11583-11585`).
- `model` e `effort` estão na chave do processo do Claude (`server/drivers/claude.ts:836-877`): trocar no meio da conversa relança a CLI e reescreve o histórico no cache.
- Medido no funcional: turnos de bot sem nenhuma ferramenta somam 18% do custo de bot, todos no Sonnet; raciocínio é ~28% da saída (~5% do custo).
- Estimado (preços oficiais lidos em 21/12; regra no relatório var-grilling): consulta de 3 chamadas em conversa nova ≈ US$ 0,12 no Sonnet 5.5 e ≈ US$ 0,007 no Haiku 5.5. Peso no limite da assinatura e qualidade não medidos.

## Decisões

| Q | Decisão |
| --- | --- |
| Q416 | Só a consulta (`consult`) e o aviso (`reply: none`) entre bots ganham modelo mais leve; trabalho, rotina (que já tem campo próprio), webhook, sala, meta e a retomada do pedinte seguem como hoje. |
| Q417 | A consulta vai para uma conversa permanente própria por par de bots, separada da de trabalho e sem ver o histórico dela. |
| Q418 | O que fica menor é o modelo, não só o esforço. |
| Q419 | Quem administra escolhe o "modelo leve" por instância (como o modelo reserva da ADR 0017), no mesmo motor do bot; cada bot liga ou desliga; vale em conversa nova; sem leve configurado, vale o do bot. |
| Q420 | Entra desligado; liga-se só depois da referência de qualidade (2026-12-21-15). |
| Q421 | `coordinate_bots` pede só o nível (`light` ou `default`, nunca um modelo), e a consulta vale `light` por omissão; se o modelo leve for recusado ou bater no limite do modelo, usa o do bot com aviso; o prompt enxuto de consulta fica para depois de medir, como perfil do catálogo (2026-12-16-03), nunca por `toolScope`. |

## Fora do escopo

- Escolher um modelo específico do colega (Q421).
- Modelo leve para trabalho, rotina, webhook, sala e meta (Q416).
- Prompt enxuto de consulta nesta mudança (Q421).
- Ligar a função antes da 2026-12-21-15 (Q420).

## Confirmação

2026-12-21: "Todas recomendações" (Q416–Q421). Próximo passo: spec e plano em arquivo, com ADR ou emenda à ADR 0017 se o "modelo leve por instância" for decisão duradoura.
