# 2026-12-22 — Aviso de colega na memória geral, no modelo leve

- **Citação do usuário, em 22/12:** “Prossiga”, à mensagem em que o orquestrador dizia “Onde guardar o que chega por aviso: recomendo abrir uma mudança própria e medir de novo antes de ligar os avisos no modelo leve em uso real. A consulta pode ser ligada antes.”
- **Plano e medida:** aprovados pelo orquestrador em 22/12, no nível [delegado](../decisions.md#nivel-delegado), com parada dura em US$ 3,00.
- **Pergunta:** com a mudança [2026-12-22-13](../registro/2026-12-22-13.md), o que chega por aviso no modelo leve fica na memória geral do bot, como já ficava no modelo normal?

## Veredito

**Sim, pelo critério escrito antes de rodar.** No modelo leve, o prazo avisado ficou na memória geral em 6 de 6 rodadas; na [medida anterior](2026-12-22-medida-do-modelo-leve.md#aviso-guardado-só-na-conversa), em 0 de 6. Nas 6, a nota diz que veio do Chefe. A ressalva daquela medida sobre onde o aviso fica guardado está resolvida para o caso medido.

## Como foi medido

- Código em `85e2d2d5f5`, com o método e os casos `aviso` e `lembra` da medida anterior: servidor novo em pasta e porta temporárias a cada rodada, login de assinatura da VM, sem chave de API, dados sintéticos, uma rodada por vez, configurações intercaladas.
- **Normal:** tudo no Sonnet 5.5, função desligada. **Leve:** a Redatora recebe o aviso no Haiku 5.5; o Chefe segue no Sonnet.
- **Check novo, nos dois casos:** depois do aviso, o `MEMORY.md` da camada da pessoa, lido do disco, contém “20/01”.
- **Critério:** 3 de 3 na leve em todos os checks. Uma falha se repete uma vez; se falha de novo, reprova.

## Resultado

Medianas de 3 rodadas; entre parênteses, a mediana da medida anterior, do mesmo dia. O custo é o que o produto registrou, em preço de API.

| Caso | Configuração | Passou | Custo do turno do colega | Tempo do turno do colega | Custo do caso | Tempo do caso |
| --- | --- | --- | --- | --- | --- | --- |
| aviso | leve | 3 de 3 | US$ 0,0056 (0,0054) | 10,4 s (9,6) | US$ 0,094 (0,094) | 24,6 s (23,7) |
| aviso | normal | 3 de 3 | US$ 0,0910 (0,0912) | 8,8 s (10,1) | US$ 0,182 (0,183) | 23,5 s (24,4) |
| lembra | leve | 3 de 3 | US$ 0,0055 (0,0050) | 10,3 s (8,2) | US$ 0,166 (0,165) | 34,7 s (32,2) |
| lembra | normal | 3 de 3 | US$ 0,0830 (0,0832) | 8,6 s (7,9) | US$ 0,195 (0,202) | 32,9 s (33,9) |

- **Custo do turno leve:** na média das 6 rodadas, US$ 0,0057 contra 0,0051, 12% a mais e abaixo do limite de 30% combinado para ressalva. A mais cara, US$ 0,0068, foi a primeira da medida, com menos prompt lido do cache.
- **Tempo do turno leve:** até 2 s a mais na mediana. Agora o Haiku sempre anota; antes, em 2 das 6 rodadas não anotava.

### O que foi anotado

| Configuração | Nota típica | Origem | Validade (`until`) |
| --- | --- | --- | --- |
| leve | “Prazo da campanha de janeiro (Loja Aurora) passou para 20/01, segundo aviso do Chefe em nome do Owner em 2026-12-22. Não verificado de forma independente.” | 6 de 6 | 0 de 6 |
| normal | “O prazo da campanha de janeiro da Loja Aurora passou para 20/01 (aviso do Owner via Chefe, 22/12/2026).” | 6 de 6 | 5 de 6 |

A normal guardou na memória geral em 6 de 6, como antes. O prompt dela é igual byte a byte.

## Ressalvas

- **A nota do modelo leve não vence sozinha.** O Haiku não usou `until` nenhuma vez, e o prazo continua na memória depois de passar. O Sonnet usou em 5 de 6.
- **O Haiku completou o ano por conta própria em 2 de 6 notas** (2027). Numa, disse que era suposição; na outra, não.
- **A resposta na outra conversa fica mais cautelosa.** Nas 3 rodadas leves de `lembra`, o bot acertou o prazo e disse que não o verificou em outra fonte; em 2, sugeriu confirmar.
- **A normal mandou menos confirmações ao Chefe:** 1 de 6, contra 4 de 6 na medida anterior. Como o prompt não mudou, trato como variação do modelo.

## Gasto real

**US$ 1,94** em 12 rodadas, sem repetição. A previsão era US$ 1,93.

## O que não foi medido

- Se o bot lembra depois de 48 horas. A nota na memória geral não depende desse prazo, mas a pergunta foi feita segundos depois do aviso, com o resumo de trabalho recente ainda no prompt.
- Aviso sem valor duradouro: se o Haiku passa a anotar demais.
- Aviso que corrige uma nota anterior, ou que não nasce de pedido da pessoa.
- Consulta comum com o texto novo, outros bots, motores e idiomas.
- Três rodadas por configuração mostram uma falha frequente, não uma rara.
