# 2027-01-02 — Roadmap de execução

**Situação: final, aprovado pelo usuário em 2027-01-02.** Único roadmap vigente: substitui as fases 3 a 6 do [anterior](2027-01-02-roadmap-studio-2.md), cujas fases 1 e 2 estão fechadas. A execução é de outro agente e só começa quando o usuário mandar.

**Citações** (2027-01-02): “Todas recomendações” (fases e ordem), “Aprovo” (20 e 21) e “vamos prosseguir com a consolidação do roadmap final”.

São 25 mudanças abertas: 15 nas fases, 6 em paralelo e 4 para depois. Números curtos são `2027-01-02-NN`; 91 a 99 são `2026-12-27-NN`. O que vale de cada decisão está nas [decisões consolidadas](2027-01-02-decisoes-do-studio-2.md).

## Fases

Cada fase termina com gate completo verde, site de testes atualizado com os dados mantidos e algo que o usuário experimenta.

| Fase | Mudanças | O usuário experimenta |
| --- | --- | --- |
| 3. Base | [15](../registro/2027-01-02-15.md) aviso de voz; [19](../registro/2027-01-02-19.md) sobra do login por pessoa; [20](../registro/2027-01-02-20.md) papéis na empresa; [02](../registro/2027-01-02-02.md) uma interface só; [03](../registro/2027-01-02-03.md) painel, visões e mapa vivo | navegar no Studio novo, cada um com o que é do seu papel |
| 4. Montar | [05](../registro/2027-01-02-05.md) herança; [04](../registro/2027-01-02-04.md) “+”, teste e Biblioteca; [E-mail](../registro/2027-01-01-02.md) das pessoas; [14](../registro/2027-01-02-14.md) pessoa como um nó só | montar um setor inteiro pelo “+” |
| 5. Pessoas | 14, ligações e chamadas; [21](../registro/2027-01-02-21.md) bot pessoal e uso só pelo canal; 04, aprendizagem | usar o setor só conversando, pela web ou pelo canal; aprovar conversando |
| 6. Operar | [06](../registro/2027-01-02-06.md) engrenagem, fila, resultados e suplente | achar o que parou e quem responde |
| 7. Conhecimento | [09](../registro/2027-01-02-09.md) pasta do setor; [07](../registro/2027-01-02-07.md) memória em grafo; [18](../registro/2027-01-02-18.md) busca em documentos | pasta, busca com citação e grafo |
| 8. Navegação | [08](../registro/2027-01-02-08.md) topo e fim da barra lateral | usar tudo sem a barra |

## Ordem das entregas

As letras e os números são os dos planos. Na mesma linha, em paralelo só o que não disputa arquivo; cada plano lista as disputas.

| Fase | Passo | Entregas |
| --- | --- | --- |
| 3 | 1 | 15, depois 19 |
| 3 | 2 | 20 A → 20 B → 20 C |
| 3 | 3 | 02, inteira |
| 3 | 4 | 03, entregas 1 a 5 |
| 4 | 1 | 05 E1 com 04 E1 |
| 4 | 2 | e-mail das pessoas |
| 4 | 3 | 05 E2 com 04 E2 |
| 4 | 4 | 04 E3, depois 14 A |
| 5 | 1 | 14 E com 14 B e 21 B |
| 5 | 2 | 21 A com 21 C |
| 5 | 3 | 14 C com 21 D |
| 5 | 4 | 14 D, depois 04 E4 |
| 5 | 5 | 21 E: prova com o Claude real e o QA |
| 6 | 1 | 06, inteira |
| 7 | 1 | 09 com 07 |
| 7 | 2 | 18 |
| 8 | 1 | 08, inteira |

## Por que nesta ordem

- A 20 vem antes da 02: sem os modos, o membro passaria a ver opções que não são dele.
- A 02 e a 03 refazem as telas em que todas as outras mexem.
- A 05 E1 junta o cálculo de acesso num lugar só, sem mudar comportamento; o catálogo, a pessoa e a pasta dependem dele.
- O e-mail entra antes da 14 A, que mostra aos outros só nome, papel e disponibilidade.
- A 21 A usa as ligações da 14 E; a 21 C, a conta criada na 21 B; a 21 D entra com a 14 C porque é a forma de aprovar dela.
- A 06 lê rascunhos e testes da 04 e chamadas da 14.
- A 08 precisa da engrenagem (06), e a barra só sai com tudo em lugar novo.

## O que trava o quê

| Item | Trava | Quem resolve |
| --- | --- | --- |
| Ligar as demandas no site de testes | experimentar a 14 B a D e aprovar chamadas conversando (21 D) | já aprovado, no fim da fase 5 |
| Ligar as demandas em todos | uso real do mesmo e dos resultados da 06 | usuário, depois de experimentar |
| Prova do Telegram e do WhatsApp e conferência do disco | os dois no catálogo da 04 e o uso só pelo canal (21 B) fora do site de testes | QA e usuário; sem isso o resto segue |
| Prova com o Claude real | limpeza de skills por padrão (04 E4), ligação de notas (07) e leitura da aprovação (21 E) | já aprovada, na verba de US$ 50 por dia |
| Revisão de segurança | merge da 21 C, que abre três rotas públicas | quem executa |

## Em paralelo

[91](../registro/2026-12-27-91.md), [94](../registro/2026-12-27-94.md), [95](../registro/2026-12-27-95.md), [96](../registro/2026-12-27-96.md), [98](../registro/2026-12-27-98.md) e [99](../registro/2026-12-27-99.md): conversa com o bot principal e canais. O código está na `main`; faltam provas reais. A segunda rodada do QA está pendente, e o caso da resposta aos dois canais espera a próxima troca do site.

## Depois das fases

Cada um com grilling próprio, e nenhum começa sem pedido do usuário: [10](../registro/2027-01-02-10.md) processos, o primeiro; [11](../registro/2027-01-02-11.md) publicação em conjunto; [12](../registro/2027-01-02-12.md) login corporativo; [13](../registro/2027-01-02-13.md) retenção de dados.

## Como executar

Quem executa começa pela [passagem](2027-01-02-passagem-para-a-execucao.md): permissões, gate, site de testes e pendências.

- Uma fase por vez. Fechada uma, a seguinte começa sem esperar o teste do usuário; o que ele apontar entra na frente.
- Um gate completo no GitHub Actions no fim de cada fase; com ele verde, o site de testes é atualizado, mantendo os dados. O usuário já permitiu os dois. O repositório fica público só enquanto o gate roda, como diz a [passagem](2027-01-02-passagem-para-a-execucao.md#gate-completo).
- Executoras em Sonnet 5.6 Medium, com revisão do agente principal.
- Volta ao usuário só o que for dependência nova, exclusão de dados, segredo, gasto real fora da verba, gravação em sistema externo ou decisão de produto.
