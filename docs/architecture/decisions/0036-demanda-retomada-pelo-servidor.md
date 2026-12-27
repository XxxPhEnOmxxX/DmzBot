# ADR 0036 — O que o servidor retoma sozinho nunca abre cartão, e o que trava sobe pela estrutura de bots

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-27 |
| Escopo | plataforma |
| Mudanças | 2026-12-27-81 |
| Emenda | [ADR 0021](0021-mandato-das-automacoes.md) (item 7.2, no que uma pessoa pediu) |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), [ADR 0014](0014-modelo-da-organizacao.md) e [ADR 0034](0034-linha-por-chave-e-operador-do-bot.md) |

Aceita em 2026-12-27. A [spec](../../contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) foi aprovada pelo Chefe em 2026-12-27, por [delegação do usuário](../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), com a U2 e a U3 decididas. A U1, que emenda a ADR 0021, esperou o usuário. **Citação** (2026-12-27, repassada pelo Chefe): “Em relação às minhas decisões pendentes, prossiga com as decisões mais eficientes.” A resposta vale para as decisões pendentes em geral; o Chefe aplicou à U1 a recomendação que havia apresentado, a que está descrita aqui.

## Contexto e problema

O servidor passa a acordar o bot para continuar uma demanda. A ADR 0021 cobre o que uma automação começa. O que uma pessoa marcou “fica como hoje” (item 7.2): é tratado como pedido dela presente e pode abrir um cartão horas depois, sem ninguém na conversa.

No [grilling](../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) o usuário decidiu que o bot retoma o que está dentro do mandato e que o resto fica “aguardando autorização”, sem depender de cartão (R3 Q6). Decidiu também que a demanda travada sobe pela estrutura de bots, até o bot que tem acesso a um humano (R6 Q3 a Q3b).

## Decisão

1. **Turno começado pelo servidor por uma demanda é turno sem pessoa presente**, qualquer que seja a origem dela.
2. **A autoridade é a da origem, lida na hora:** a da pessoa que pediu, ou o mandato da automação. Continua limitada pelo dono e pela configuração do bot. Nada é gravado como permissão.
3. **Ele nunca abre cartão.** A ação que pediria aprovação não acontece, e a demanda fica “aguardando autorização”, sem prazo de motor.
4. **O sim vale para uma ação, uma vez.** Só o dá quem já poderia aprová-la: a pessoa do pedido ou o responsável pela automação. O servidor compara a ação refeita com a autorizada.
5. **Cada grupo de bots pode ter um bot de recurso.** Demanda parada, com falha ou aguardando autorização abre uma demanda filha nele. O campo é lido pelo servidor e herdado do grupo acima.
6. **Subir não dá autoridade nem leitura.** O bot de recurso e o humano dele recebem tipo, estado, motivo e o que o bot de origem escreveu, sem dados da chave. Para ler a original é preciso ser operador (ADR 0034). A resposta deles é informação; não autoriza por outra pessoa.
7. **O quadro da pessoa atravessa os bots, não as chaves.** Ela lê, pelo bot pessoal dela e na conversa privada, as demandas que são dela em outros bots. Nenhuma demanda de outra pessoa entra.

O item 7.2 da ADR 0021 passa a valer assim: espera e retorno marcados por um turno de automação levam o mandato dela; os marcados por uma pessoa levam a autoridade dela, sem cartão.

## Alternativas

- **Manter o cartão no retorno pedido por pessoa:** o cartão espera quem não está olhando, e o motor desiste antes da resposta.
- **Pedir um mandato a cada pedido de pessoa:** a pessoa já autorizou ao pedir; seria uma confirmação a mais em toda conversa.
- **Recusar sem guardar:** o trabalho termina incompleto e ninguém sabe o que faltou autorizar.
- **Avisar os operadores direto:** era a recomendação do grilling; o usuário preferiu a estrutura de bots.
- **O humano do bot de recurso autoriza por qualquer um:** o campo viraria uma concessão de poder sem passar por permissão nem registro.
- **Subir vários níveis até alguém responder:** uma demanda travada geraria várias, e a R6 Q3a já diz que ela fica parada e visível.

## Consequências

- **Benefícios:** nenhum trabalho fica preso num cartão; o que falta autorizar fica à vista; a equipe tem para onde recorrer.
- **Custos:** uma forma a mais nas portas de ação e um campo a mais no grupo.
- **Mudança para quem usa:** o retorno pedido por uma pessoa a um bot em “perguntar” deixa de abrir cartão e passa a mostrar a demanda aguardando.
- **Riscos:** se quem pode autorizar não é o humano do bot de recurso, este só consegue avisar. Grupo sem bot de recurso deixa a demanda parada, visível, com o aviso na montagem.
- **Contextos afetados:** Servidor e conversas, Provedores e ferramentas (portas de ação), Identidade e acesso (campo do grupo e auditoria).

## Migração e verificação

- Uma tabela nova no `identity.db` e tabelas novas no `runtime.db`, só acréscimo. Atrás de `features.singleLine` até a 2026-12-27-86.
  - **Emenda de 2026-12-27:** a chave fica desligada até o último passo do roadmap, depois do P15 da 2026-12-27-82 e do P15 da 2026-12-27-81, e não mais até a 2026-12-27-86, que entra na `main` com ela desligada ([decisão do usuário](../../changes/decisions/2026-12-27-chave-da-linha-unica.md)). A decisão desta ADR não muda.
- Evidências: despertar de pedido de pessoa em cada nível de aprovação não cria cartão; o sim passa uma ação e só ela; quem não poderia aprovar é recusado; permissão retirada entre o pedido e o despertar vale; a filha não traz dado da chave; o quadro da pessoa não traz demanda alheia.
- A ADR 0021 tem a nota de emenda. Os charters dos contextos citados mudam com a entrega (P15 do plano).
