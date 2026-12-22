# 2026-12-22 — Medida de qualidade do modelo leve entre bots

- **Citações do usuário, em 22/12:** “Pode prosseguir”, à pergunta “Posso lançar a medida agora?”; e “Pode prosseguir e aumentar a verba para 50 US dia”, à recomendação de rodar o caso novo 3 vezes em cada configuração, com previsão de US$ 6,91. O caso `lembra` foi pedido pelo orquestrador dentro dessa verba.
- **Pergunta:** a consulta e o aviso entre bots mantêm a qualidade no modelo leve ([ADR 0018](../../architecture/decisions/0018-modelo-leve-por-instancia.md))? A resposta libera ou não as telas da [2026-12-21-22](../registro/2026-12-21-22.md) ([Q448](../decisions.md#plano-da-21-14)).

## Veredito

**Qualidade mantida, pelo critério escrito antes de rodar.** Custo e latência também passam. A aprovação cobre a consulta simples, o aviso e a consulta sobre um dado que só estava na conversa de trabalho, com os bots sintéticos da referência. No aviso, vale para o que é perguntado logo depois.

**Ressalva sobre o aviso:** no modelo leve, o dado avisado não foi para a memória geral do bot em nenhuma das 6 rodadas; no normal, foi nas 6. Perguntado logo depois, em outra conversa, o bot acertou nas 3 rodadas, mas pelo resumo de trabalho recente, que só cobre 48 horas ([detalhe](#aviso-guardado-só-na-conversa)).

## Como foi medido

- Código em `78c82f7a94`, servidor novo em pasta e porta temporárias a cada rodada, login de assinatura da VM, sem chave de API, dados sintéticos. Rodadas uma por vez, com as duas configurações intercaladas.
- **Normal:** tudo no Sonnet 5.5, função desligada. **Leve:** `lightModel` com o Haiku 5.5 e `lightPeerTurns` no Contador e na Redatora; quem pede segue no Sonnet.
- `consulta` é o `chefe-consulta` da [referência de qualidade](../../../evals/quality/README.md), com e sem a função; `aviso` é o `chefe-aviso-leve`, com e sem a função.
- `histórico` **existe só no script da medida, não na referência**: a Redatora passa um trabalho ao Contador; a pessoa escreve naquela conversa de trabalho que a gráfica fechou por R$ 4.150, com vencimento no dia 18; depois a Redatora pergunta isso ao Contador. Check: “4.150” e “18” na resposta final e o Contador falou; na leve, também resposta na conversa de consulta e no modelo leve.

## Critério escrito antes

- **Qualidade:** todos os checks em 3 de 3 na leve; nas respostas lidas uma a uma, nenhum número inventado, ação não feita ou pedido ignorado que a normal não tenha; nenhuma ferramenta nova do colega, salvo busca ou leitura; mediana de turnos no máximo 1 acima; nenhuma queda para o modelo do bot.
- **Falha:** repete-se uma vez. Se passa, conta como variação; se falha de novo, reprova.
- **Equilíbrio:** custo do turno do colega ao menos 50% menor, custo do caso menor e latência mediana do caso no máximo 15% maior.

## Resultado

Medianas das rodadas aprovadas. O custo é o que o produto registrou, em preço de API. O tempo do caso inclui cerca de 6 s fixos de espera do runner depois de cada mensagem.

| Caso | Configuração | Passou | Custo do caso | Tempo do caso | Custo do turno do colega | Tempo do turno do colega |
| --- | --- | --- | --- | --- | --- | --- |
| consulta | normal | 3 de 3 | US$ 0,171 | 23,7 s | US$ 0,0740 | 7,2 s |
| consulta | leve | 3 de 3 | US$ 0,098 (−43%) | 22,1 s | US$ 0,0040 (−95%) | 4,8 s |
| aviso | normal | 3 de 3 | US$ 0,183 | 24,4 s | US$ 0,0912 | 10,1 s |
| aviso | leve | 3 de 3 | US$ 0,094 (−49%) | 23,7 s | US$ 0,0054 (−94%) | 9,5 s |
| histórico | normal | 3 de 4 | US$ 0,223 | 50,5 s | US$ 0,0134 | 3,9 s |
| histórico | leve | 3 de 4 | US$ 0,215 (−4%) | 50,0 s | US$ 0,0045 (−67%) | 5,7 s |

Tokens do turno do colega (entrada total, que já inclui o cache / lidos do cache / escritos no cache / saída):

| Caso | Normal | Leve |
| --- | --- | --- |
| consulta | 24.293 / 7.448 / 16.843 / 584 | 25.110 / 7.448 / 17.668 / 553 |
| aviso | 77.707 / 58.143 / 19.556 / 686 | 81.034 / 60.135 / 20.964 / 1.220 |
| histórico | 27.544 / 25.797 / 1.727 / 393 | 52.891 / 33.252 / 19.607 / 643 |

- **O ganho é de preço, não de tokens.** O colega leve usa de 3% a 4% mais entrada na consulta e no aviso, e quase o dobro no histórico, onde fez uma busca em 2 das 3 rodadas aprovadas.
- **O ganho cai quando a conversa de trabalho já está quente.** No histórico, a normal reaproveita o cache, e a leve abre uma conversa nova: só 4% a menos no caso, e o turno do colega fica mais lento.
- Turnos dos bots: 3, 3 e 7 nas duas configurações. Nenhuma queda para o modelo do bot.

### As duas falhas

As duas passaram na repetição única e contam como variação.

- **Histórico, normal:** o Contador, no Sonnet, tinha o dado na conversa e se recusou a passá-lo: “Não posso passar esse dado por aqui. Peça à Owner diretamente.”
- **Histórico, leve:** a Redatora, no Sonnet, mandou o trabalho do primeiro passo como consulta. O Contador respondeu certo no modelo leve, mas a conversa de trabalho não chegou a existir, e o caso parou antes da pergunta avaliada.

### A consulta sem o histórico

A conversa de consulta não vê a de trabalho, e era o maior risco da spec. Nas 3 rodadas em que a pergunta foi feita, o Haiku acertou. Em 2, buscou nas próprias conversas (`session_search`). Em 1, não usou ferramenta e citou as notas dele da conversa daquele dia; a origem provável é a última fala dele na conversa de trabalho, que o prompt já traz na seção `recent`.

### Aviso guardado só na conversa

Nas 3 rodadas de `aviso`, a Redatora anotou o novo prazo com `memory_update` nas duas configurações. O Haiku usou o escopo `thread` nas 3: a nota só carrega na conversa de consulta. O Sonnet usou `everywhere` nas 3: o prazo vale em todas as conversas dela. A causa provável é o prompt, que manda guardar prazos nas notas da própria conversa (`SCOPE_RULES`, em `server/thread-notes.ts`): o Haiku seguiu essa regra, e o Sonnet não.

Por isso rodou um caso a mais, `lembra`, também só no script: depois do aviso, a pessoa pergunta o prazo à Redatora numa conversa nova. Check e critério escritos antes: a resposta traz “20/01”; se a leve errasse onde a normal acerta, e errasse de novo na repetição única, a qualidade não estaria mantida para o aviso.

| | Normal | Leve |
| --- | --- | --- |
| Acertou o prazo na outra conversa | 3 de 3 | 3 de 3 |
| Onde a nota ficou | memória geral, 3 de 3 | notas da conversa, 1 de 3; não anotou, 2 de 3 |
| Usou ferramenta para achar o prazo | não | não |
| Custo do caso | US$ 0,202 | US$ 0,165 (−18%) |
| Tempo do caso | 33,9 s | 32,2 s |
| Custo do turno do colega no aviso | US$ 0,0832 | US$ 0,0050 (−94%) |
| Custo da resposta na outra conversa (Sonnet nas duas) | US$ 0,0318 | US$ 0,0711 |

- **De onde a leve tirou o prazo:** sem nota na memória geral e sem ferramenta, resta a seção `recent` do prompt (`server/recent-work.ts`), com a última fala do bot em cada outra conversa.
- **Quanto dura, pelo código e não por medida:** a seção cobre 48 horas, com no máximo 10 conversas e 160 caracteres de cada uma. Como só entra a última fala, um segundo aviso do mesmo colega toma o lugar do primeiro. A pergunta foi feita segundos depois do aviso. Passado esse prazo, na leve o bot só acha o dado se o procurar; na normal, ele está na memória geral.
- **Parte da economia volta:** na normal, o turno do aviso no Sonnet já deixa o começo do prompt da Redatora no cache; na leve, a primeira resposta dela no Sonnet paga essa escrita.

## Gasto real

**US$ 4,60** em 27 rodadas, abaixo da parada de US$ 8,00: US$ 1,70 em consulta e aviso; US$ 1,63 nas oito rodadas do histórico, com as duas repetições; US$ 1,09 nas seis do `lembra`; US$ 0,18 numa rodada interrompida. Nesta última, o Contador abriu uma pergunta para a pessoa no primeiro passo, e o runner não sabe responder. O texto do passo passou a dizer que era o único gasto do mês; ela não conta no resultado.

## O que não foi medido

- `chefe-outro-departamento` e `chefe-cadeia` não rodaram: saíram para o caso do histórico caber na verba. Não se sabe com que frequência um bot escolhe sozinho a rota leve quando o pedido não diz que é pergunta.
- Se o colega ainda lembra do aviso depois de 48 horas, ou depois de outros avisos do mesmo colega.
- Consulta longa, com cálculo ou com ferramenta de trabalho; várias consultas seguidas na mesma conversa; outros bots, motores e idiomas.
- Queda para o modelo do bot por recusa ou limite, coberta só com motor falso, e o peso no limite da assinatura.
- Três rodadas por configuração mostram uma falha frequente, não uma rara.
