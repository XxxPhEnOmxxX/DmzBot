# 2026-12-27 — A chave da linha única é ligada no último passo do roadmap

Vale para a [2026-12-27-81](../registro/2026-12-27-81.md), a [2026-12-27-82](../registro/2026-12-27-82.md) e a [2026-12-27-86](../registro/2026-12-27-86.md).

A mesma chave, `features.singleLine`, guarda a linha única da 82 e as demandas da 81. O plano mandava a 86 ligá-la e retirá-la, e com isso a 81 apareceria antes de pronta. O Chefe levou a escolha ao usuário, que respondeu em 2026-12-27.

**Pergunta do Chefe:** “A. O Studio vai à main com a chave ainda desligada; ligar e retirar a chave vira o último passo, depois da 82 e da 81 (recomendo). B. Separar em duas chaves e ligar a 82 sem a 81. C. Segurar o Studio até a 81 terminar.”

**Resposta do usuário**, a esta e a outras duas perguntas apresentadas juntas, repassada pelo Chefe: “Prossiga com as recomendações.”

Vale a opção A:

- `features.singleLine` fica desligada até o último passo do roadmap, depois do P15 da 82 e do P15 da 81. Esse passo a liga para todos e a retira do código.
- A 86 entra na `main` com a chave desligada.
- O teste da linha única pelo usuário acontece nesse último passo.

Emenda o ponto I11 do [grilling dos canais](../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md), que entregava a linha única junto com a 86.
## Emenda de 2026-12-29: quem liga, e quando

Decisão do Chefe, por [delegação do usuário](2026-12-27-delegacao-de-specs-e-planos.md) e revisável por ele. Completa a opção A, sem mudá-la.

`features.singleLine` só é ligada por decisão do usuário, depois de:

1. todo o roadmap de 27/12 na `main`;
2. gate completo com build, verde e lido;
3. o teste dele, com a chave ligada só no ambiente funcional.

Nenhum goal liga a chave. O passo está no [plano da 81](../../contexts/servidor-e-conversas/plans/2026-12-27-demandas-e-despertar.md#passo-final-do-roadmap--ligar-featuressingleline).
