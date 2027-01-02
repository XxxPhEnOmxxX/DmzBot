# 2027-01-02 — Roadmap do Studio 2 e das correções

**Situação: aprovado pelo usuário em 2027-01-02.** Fases 1 e 2 fechadas. As fases 3 a 6 foram substituídas pelo [roadmap de execução](2027-01-02-roadmap-de-execucao.md), aprovado no mesmo dia.

## Citação

> “Não execute agora as correções deixe para fazer tudo de uma só vez em um roadmap programado após finalizar o grilling e consolidar as decisões”

> “Todas recomendações” (2027-01-02, à ordem abaixo e às permissões de [Como executar](#como-executar))

Decisões do produto: [grilling do Studio 2](../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md).

## Fases

| Fase | Mudanças, na ordem | Fecha quando |
| --- | --- | --- |
| 1. Correções | 2027-01-01-01 (isolamento do Codex); 21, 16, 18 com 19, 20 com 22, 23; 03 (servidor como root) | tudo na `main`, gate verde e site de testes trocado |
| 2. Desenho | 2027-01-02-01: protótipo completo, com o nó Humano; especificação e plano da 02 à 09 e da 14 | o usuário aprova o protótipo e as especificações |
| 3. Base | 02 (uma interface só); 03 (painel único, visões, nós de conexão e layouts) | o Studio novo navega sem os modos |
| 4. Montar | 04 (“+” e catálogo); 05 (herança); 2027-01-01-02 (e-mail das pessoas); 14 (nó Humano) | monta-se uma equipe com pessoas sem sair do Studio |
| 5. Operar | 06 (engrenagem, fila do que pede ação, resultados e suplente) | acha-se o que parou e quem responde |
| 6. Conhecimento e navegação | 07 (memória em grafo); 08 (topo e retirada da barra); 09 (pastas e base de documentos) | a barra lateral sai sem perder nada |

Depois, cada um com grilling próprio: 10 (processos), 11 (publicação em conjunto), 12 (login corporativo) e 13 (retenção de dados).

## Por que nesta ordem

- O isolamento do Codex é segurança e vem primeiro.
- As correções 18 a 22 mexem nas telas de canal que a 03 e a 04 refazem; entrar depois seria corrigir duas vezes.
- A 14 usa o catálogo (04) e a herança (05). O suplente da 06 usa a ordem de chamada da 14.
- A barra só sai quando tudo o que há nela tiver lugar novo.

## Provas com o usuário

Em paralelo, quando ele puder: Telegram, WhatsApp por QR Code, WhatsApp oficial, grupos, gatilhos e a configuração por conversa (2026-12-27-91, 94, 95, 96, 98 e 99). Telegram e WhatsApp só entram no catálogo da 04 depois da prova e da conferência do disco. Sem isso, a 04 segue sem eles.

## Como executar

- Uma fase por vez; dentro dela, em paralelo, o que não disputa arquivo.
- Um gate completo no GitHub Actions no fim de cada fase. Com ele verde, o site de testes é atualizado, mantendo os dados. O usuário já permitiu os dois.
- Executoras em Sonnet 5.6 Medium em todas as fases, com a revisão do agente principal.
- As especificações da fase 2 são aprovadas juntas; depois, só volta ao usuário o que for dependência nova, exclusão de dados, segredo, gasto real ou decisão de produto.

## Estado das correções ao parar

Só commits locais, sem push. Nenhuma está entregue, mesmo onde o registro da branch diz isso.

| Mudança | Situação |
| --- | --- |
| 23 | lista de exceções pronta e testada; a resposta ao liberar e retirar está escrita, sem teste |
| 18 e 19 | escritas, com dois defeitos da revisão corrigidos; faltam testes vizinhos e conferências |
| 21 | escrita; nenhuma rodada verde do código atual; não vale em grupos |
| 16 | escrita e revisada; falta testar depois da junção com a `main` |
| 20 e 22 | escritas; faltam testes depois da correção e capturas em Marfim |
