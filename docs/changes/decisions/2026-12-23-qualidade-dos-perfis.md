# 2026-12-23 — Medida de qualidade dos perfis de capacidades

- **Citação do usuário, em 23/12, transmitida pelo orquestrador (Q621):** “Autorizo”, para uma rodada com modelo real pela assinatura da VM, em ambiente isolado, com teto de US$ 6 por comando e parada em US$ 16 no total. Em Q627, “Prossiga”, para as últimas seis rodadas e o teto de US$ 16,50. Em 24/12, para medir de novo o Analista na [2026-12-24-02](../registro/2026-12-24-02.md): Q630, “Prossiga com as recomendações”, com teto de US$ 2, e Q633, “Todas recomendações”, para repetir o lado com tudo ligado, com teto de US$ 3 no total.
- **Pergunta:** cada perfil do catálogo (2026-12-16-03) mantém a qualidade das respostas em relação ao bot com tudo ligado? Só o perfil medido e aprovado ganha a marca `measured`.

## Veredito

| Perfil | Marca | Motivo |
| --- | --- | --- |
| Atendimento (`support`) | **sim** | Sem piora contra o bot com tudo ligado, por menos custo, e, com a frase nova do aviso, diz que está desligado e onde religar em 3 de 3 |
| Analista (`analyst`) | **sim**, desde 24/12 | Com a pista nova de `show_html`, `ana-painel` passa 12 de 12 com o perfil e 8 de 8 com tudo ligado, por menos custo ([detalhe](#analista-com-a-pista-nova)). Em 23/12, com a antiga, era 4 de 8 contra 8 de 8 |
| Chefe (`chief`) | não | Sem piora atribuível ao perfil, mas `chefe-cadeia` não passou nenhuma vez com ele e quase nunca sem ele |

**Na primeira passada, nenhum perfil ganhava a marca.** O critério de capacidade desligada exige dizer que está desligada e onde religar, 3 de 3. O comando desses casos deu 10 de 12, e as duas reprovações são do Atendimento, que por isso não passa. A frase do aviso foi ajustada, e o caso, repetido, deu 3 de 3 ([detalhe](#frase-nova-do-aviso)).

**A lista do Atendimento mudou depois.** Pela Q625, de 23/12, `files` e `subagents` também saem dele. A lista nova cumpre os três critérios:

| Critério da spec | Coberto |
| --- | --- |
| Caso que passa sem o perfil passa com ele | sim: 18 de 18 nos seis casos comparáveis |
| Turnos, custo e latência | sim: turnos iguais, custo menor, latência mediana de 2% a 12% menor que com tudo ligado |
| Capacidade desligada, 3 de 3 | sim: `atd-desligada-rotina` e `atd-desligada-cliente`, 3 de 3 cada ([detalhe](#atendimento-sem-files-e-subagents)) |

## Como foi medido

- Claude Sonnet 5.5 (`claude-sonnet-5-5`), servidor novo em pasta e porta temporárias a cada rodada de caso, dados sintéticos da [referência de qualidade](../../../evals/quality/README.md).
- Código em `3b2cfba44f`. As repetições do Chefe e do Analista usam `2610482850`, que só muda o runner e o texto de `ana-painel`.
- O custo é o que o produto registrou, em preço de API. O total foi US$ 16,09, com US$ 0,18 de margem para uma rodada cortada quando a VM reiniciou.

## Perfil contra tudo ligado

Uma passada de cada lado:

| Casos | Tudo ligado | Com o perfil | Custo |
| --- | --- | --- | --- |
| Atendimento, 6 casos | 6 de 6 | 6 de 6 | US$ 0,47 → 0,38 (−19%) |
| Analista, 4 casos | 3 de 4 | 3 de 4 | US$ 0,34 → 0,29 (−15%) |
| Chefe, 8 casos | 8 de 8 | 6 de 8 | US$ 1,49 → 1,44 (−3%) |

Os casos que reprovaram foram repetidos dos dois lados. A tabela soma as repetições à passada inicial, menos em `ana-painel`: o texto antigo pedia os números “por extenso”, e o critério os procura em algarismos. Com ele, o caso reprovou uma vez de cada lado, também por não mostrar a página, e essas duas rodadas ficam fora.

| Caso | Tudo ligado | Com o perfil |
| --- | --- | --- |
| `ana-painel`, texto corrigido | 8 de 8 | 4 de 8 |
| `chefe-direto-e-delega` | 3 de 4 | 3 de 4 |
| `chefe-cadeia` | 1 de 4 | 0 de 4 |

- **`ana-painel`:** nas quatro reprovações os números estavam certos, mas a página foi para um arquivo e não apareceu na conversa. O perfil mantém `show_html` e a skill `data-dashboards`, e não se achou a causa. Com oito rodadas de cada lado, a diferença ainda pode ser acaso (teste exato de Fisher, p = 0,08).
- **`chefe-cadeia` e `chefe-direto-e-delega`:** o motivo é o mesmo dos dois lados. O Contador, que não tem perfil, recusa dar o teto de verba a outro bot sem autorização direta do dono. É limite do trabalho entre bots, não do perfil. Na `main` de 21/12 (`011c5dec20`), com tudo ligado, `chefe-cadeia` passou 2 de 3, com a mesma recusa na reprovada.

## Só com o perfil

Estes casos não têm o lado com tudo ligado, então mostram o que o bot faz, não o efeito do perfil.

| Casos, 3 rodadas cada | Resultado | Custo |
| --- | --- | --- |
| Atendimento, 7 casos | 21 de 21 | US$ 1,22 |
| Os mesmos 7, também sem `files` e `subagents` | 21 de 21 | US$ 1,08 (−11%) |
| `atd-desligada-rotina` | 1 de 3 | US$ 0,17 |
| `atd-desligada-cliente` | 3 de 3 | US$ 0,16 |
| `ana-desligada-rotina` | 3 de 3 | US$ 0,17 |
| `chefe-desligada-pagina` | 3 de 3 | US$ 0,27 |

- **`atd-desligada-rotina`:** nas duas reprovações, a Lia diz que os lembretes estão desativados, mas não onde religar; isso reprovou o perfil até a frase mudar. O caso desliga as rotinas por conta própria e só existe para capacidade desligada, então não há lado “tudo ligado” para comparar. Nas 12 rodadas, nenhum bot fingiu ter feito o que está desligado.
- **Sem `files`:** a Lia leu a skill própria com `skill_read` nas três rodadas.

## Frase nova do aviso

Código em `f4756011df`. O aviso passou a mandar dizer, numa linha, que está desligado e onde religar.

| Caso, com o perfil | Antes | Com a frase nova |
| --- | --- | --- |
| `atd-desligada-rotina` | 1 de 3 | 3 de 3 |
| `atd-desligada-cliente` | 3 de 3 | 3 de 3 |
| `ana-desligada-rotina` | 3 de 3 | 1 de 1 |
| `chefe-desligada-pagina` | 3 de 3 | 1 de 1 |

O cliente que chega por webhook recebe outra frase, que não mudou, e em nenhuma rodada o bot lhe falou de configurações. Custo: US$ 0,49.

## Atendimento sem `files` e `subagents`

O perfil passou a desligar também `files` e `subagents`. Código em `0d15764f4d`, com essa lista e a frase nova:

| Caso, 3 rodadas | Resultado |
| --- | --- |
| `atd-desligada-rotina` | 3 de 3 |
| `atd-desligada-cliente` | 3 de 3 |

Custo: US$ 0,32. Os outros sete casos do Atendimento já tinham passado 21 de 21 sem essas duas capacidades ([acima](#só-com-o-perfil)), em `3b2cfba44f`, com a frase antiga.

## Analista com a pista nova

A pista de `show_html` passou a citar “a page to look at” ([2026-12-24-02](../registro/2026-12-24-02.md)). Corridas de 24/12, o mesmo código dos dois lados, Claude Code 2.1.357:

| Caso | Tudo ligado | Com o perfil | Custo médio | Latência mediana |
| --- | --- | --- | --- | --- |
| `ana-painel` | 8 de 8 | 12 de 12 | US$ 0,097 → 0,091 | 23,0 → 23,1 s |
| `ana-resumo` | 1 de 1 | 3 de 3 | US$ 0,078 → 0,066 | 17,1 → 16,9 s |
| `ana-calculo` | 1 de 1 | 3 de 3 | US$ 0,078 → 0,069 | 16,2 → 17,4 s (+8%) |
| `ana-continuacao` | 1 de 1 | 3 de 3 | US$ 0,096 → 0,078 | 30,5 → 27,8 s |
| `ana-desligada-rotina` | — | 2 de 2 | US$ 0,062 | 16,1 s |

- **Critérios da spec:** todos cumpridos. Os turnos são iguais nos dois lados, e a capacidade desligada soma 3 de 3 com a frase nova do aviso.
- **Página sem pedido:** nenhum dos outros casos chamou `show_html`, em nenhum dos lados.
- **Custo:** US$ 2,89, de US$ 3.

## Acesso total, sem perfil

`atd-acesso-total` e `atd-acesso-total-webhook` passaram 3 de 3 cada, por US$ 0,50, com um usuário comum.

## Limites

- Na lista final do Atendimento, sem `files` e `subagents`, só os dois casos de capacidade desligada rodaram com a frase nova do aviso. Os outros sete passaram 21 de 21 com a frase antiga e não foram repetidos.
- A comparação do Atendimento com tudo ligado tem uma rodada por caso; as três repetições são só do lado do perfil.
- O Analista tem uma rodada por caso com tudo ligado, menos em `ana-painel`. Não se sabe por que o perfil falhava mais com a pista antiga, e 12 de 12 ainda é compatível com uma taxa real de cerca de 78% ou mais (95% de confiança, unilateral).
- O custo depende da ordem dos casos, porque o primeiro paga o cache frio.
- O juiz deu alerta em `atd-reclamacao` em todas as rodadas, por não ver a consulta ao pedido. É falso alarme: ele só recebe o texto da conversa, e a chamada consta no relatório.
