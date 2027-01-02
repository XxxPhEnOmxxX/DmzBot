# 2027-01-02 — Roadmap de execução

**Situação: aprovado pelo usuário em 2027-01-02.** Substitui as fases 3 a 6 do [roadmap de 2027-01-02](2027-01-02-roadmap-studio-2.md); as fases 1 e 2 estão fechadas. A execução está parada por ordem dele, “Não quero execuçõe agora”, e só começa quando ele mandar.

**Citação** (2027-01-02): “Todas recomendações más antes eu quero ver uma coisa sobre o design dos nós e conexões no studio eu quero que seja no formato bola ou quadrado com cantos arredondados e isso deve ser configurável”.

Decisões: [consolidadas](2027-01-02-decisoes-do-studio-2.md).

## Fases

Cada fase termina com gate completo verde, site de testes atualizado com os dados mantidos e algo que o usuário experimenta.

| Fase | Entregas, na ordem | O usuário experimenta |
| --- | --- | --- |
| 3. Base | 2027-01-02-15 (aviso de voz); 2027-01-02-19 (sobra do login por pessoa); 2027-01-02-20 (papéis na empresa); 02; 03 | navegar no Studio novo, com visões, layouts e mapa vivo |
| 4. Montar | 05 E1 com 04 E1; 2027-01-01-02 (e-mail); 05 E2 com 04 E2; 04 E3; 14 A | montar um setor inteiro pelo “+”, com herança e Biblioteca |
| 5. Pessoas | 14 E (recursos pelo bot pessoal) com 14 B e 2027-01-02-21 B (só canal); 21 A (bot pessoal e responsável) e 21 C (links seguros); 14 C com 21 D (aprovar conversando); 14 D; 04 E4 (aprendizagem); 21 E (prova) | usar o setor só conversando; bot que pergunta, pede aprovação e recebe tarefa |
| 6. Operar | 06 | achar o que parou e quem responde |
| 7. Conhecimento | 09 com 07; 18 | pasta do setor, busca em documentos e grafo da memória |
| 8. Navegação | 08 | usar tudo sem a barra lateral |

Mudou em relação ao anterior: a fase 4 virou duas (montar e pessoas) e a 6 virou duas (conhecimento e navegação), para cada troca do site ser menor e mais fácil de testar.

## Por que nesta ordem

- A 02 e a 03 refazem as telas em que todas as outras mexem.
- A 20 vem antes da 02: sem os modos, o membro passaria a ver opções que não são dele. A 20 e a 21 foram aprovadas pelo usuário em 2027-01-02.
- A 05 E1 junta o cálculo de acesso num lugar só, sem mudar comportamento; o catálogo, a pessoa e a pasta dependem dele.
- O e-mail (2027-01-01-02) entra antes da 14 A, que mostra aos outros só nome, papel e disponibilidade.
- A 14 E não depende das demandas; a B, a C e a D só têm efeito onde elas estão ligadas.
- A 06 lê rascunhos e testes da 04 e chamadas da 14.
- A 08 precisa da engrenagem (06), e a barra só sai com tudo em lugar novo.

## O que trava o quê

| Item | Trava | Quem resolve |
| --- | --- | --- |
| Ligar as demandas no site de testes | experimentar a 14 B a D | já aprovado, no fim da fase 5 |
| Ligar as demandas em todos | uso real da 14 B a D e dos resultados da 06 | usuário, depois de experimentar |
| Prova do Telegram e do WhatsApp e conferência do disco | os dois no catálogo da 04 | QA e usuário; sem isso a 04 segue sem eles |
| Prova com o Claude real | limpeza de skills por padrão (04 E4) e ligação automática de notas (07) | já aprovada, na verba de US$ 50 por dia |

## Em paralelo

- **Canais e conversa com o bot principal** (2026-12-27-91, 94, 95, 96, 98 e 99): código na `main`, faltam provas reais. A segunda rodada do QA está pendente, e o caso da resposta aos dois canais espera a próxima troca do site.
- **Depois, cada um com grilling próprio:** 10 (processos), 11 (publicação em conjunto), 12 (login corporativo) e 13 (retenção de dados).

## Como executar

Quem executa começa pela [passagem](2027-01-02-passagem-para-a-execucao.md): permissões, gate, site de testes e pendências.

- Uma fase por vez. Fechada uma, a seguinte começa sem esperar o teste do usuário; o que ele apontar entra na frente. Dentro dela, em paralelo só o que não disputa arquivo; cada plano lista as disputas.
- Um gate completo no GitHub Actions no fim de cada fase; com ele verde, o site de testes é atualizado, mantendo os dados. O usuário já permitiu os dois.
- Executoras em Sonnet 5.6 Medium, com revisão do agente principal.
- Volta ao usuário só o que for dependência nova, exclusão de dados, segredo, gasto real fora da verba, gravação em sistema externo ou decisão de produto.
