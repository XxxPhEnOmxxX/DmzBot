# 2026-12-30 — Uma mudança por vez

Em 2026-12-30 o usuário mandou pausar as executoras e mudar a forma de terminar a frente de 27/12. O registro é feito a pedido do agente que orquestra; **as citações e o texto do goal são relato dele**.

## Citações

> “Vamos dar uma pausa nas executoras e mudar nosso workflow”

> “vamos atacar uma mudança por vez com a permissão de paralelismo de até 10 executoras por mudança com você orquestrando e revisando além disso você só vai poder compactar 2 vezes”

> “que resumindo será atacada agora uma mudança por vez”

Em seguida o usuário disparou o `/goal`: executar o roadmap de finalização de 30/12 com o goal proposto pelo orquestrador (os dois ficam fora do repositório). O goal manda levar à `main` todas as mudanças abertas da frente de 27/12 e as correções de 29/12, **uma mudança por vez**, cada uma até “entregue” ou até “pronta, aguarda só a prova do usuário”, com a `main` passando num gate completo lido ao fim de cada mudança e no fim de tudo.

Ordem: **87 → 89 → 88 → 90 → 91 → 92 → 85 → 96 → 97 → 98 → 99 → 94 e 95 → correções e estados → fim.** A seguinte só começa quando a da vez fechou. O orquestrador troca a ordem só por dependência nova e avisa o usuário.

## Escopo

- Uma mudança aberta por vez, com até 10 executoras em paralelo **dentro dela**; na prática o teto é o número de grupos que não disputam arquivo. Um arquivo, uma dona.
- Empilhar branch só dentro da mesma mudança. Entrega pronta de outra mudança fica na branch até a vez dela.
- O orquestrador lê o diff de cada entrega contra o passo do plano antes de integrar, e compacta no máximo 2 vezes; executora, no máximo uma.
- Gate completo lido sobre a `main` no fecho de cada mudança e no fim.
- Ficam fora: 2026-12-27-71, a C8 (2026-12-29-11), o código da 2026-12-29-10 e ligar `features.singleLine`.

## O que substitui

Nas [delegações de 26 a 29/12](2026-12-29-delegacoes-e-ajustes-temporarios.md) e no goal de 29/12:

- o paralelismo entre mudanças vira paralelismo dentro da mudança da vez;
- o teto de 20 executoras passa a 10;
- o gate completo a cada 20 a 30 pull requests passa a ser o gate no fecho de cada mudança.

O resto daquele registro continua valendo.

## Validade

Até o fim do roadmap de finalização, ou até o usuário dizer outra coisa.

## Ordem e o que falta em cada mudança

Do roadmap de finalização, escrito sobre a `main` 0c0ba7f2ff (#1219). Os números de passo são os de cada plano; o que as leitoras não conferiram vale como não conferido. Total estimado: cerca de 60 PRs.

| # | Mudança | O que falta | PRs | Em paralelo | Depende de |
| --- | --- | --- | --- | --- | --- |
| 1 | **87** nós que abrem no lugar e ficha do bot | T13+T14+T15 juntas; T19b+T20+T20b; T17+T18; T16 (retirada); T21 e fecho | 5 | 4 a 5 | — |
| 2 | **89** bot com o mínimo | lote 4 da T4; T12; T13 (se a ponta cair); T14+T15 (a virada); T2 (script); T16+T17 | 6 a 7 | 4 a 5 | gate completo e ambiente de testes na virada |
| 3 | **88** mudanças com consequência e ligações | T13+T14; ajustes da T11; T12; resto da T16; T17; T18 | 6 | 2 a 3 | 89 T13 e T15; 87 T13/T14 |
| 4 | **90** pessoas como nós | T10 (ligação no mapa e celular); T11 (fecho) | 2 | 1 a 2 | 87 T20 |
| 5 | **91** configurar por linguagem natural | T8; T9; T11 (duas metades); T12; T10; T13; T15 (fecho) | 7 a 8 | 2 a 3 | 88 T3 e T15 (na main) |
| 6 | **92** curador de skills | capturas do nó, relatório, registro | 1 | 1 | 87 T13 |
| 7 | **85** leitura única | medir 302 bots depois dos cortes; relatório e fecho | 1 (+1 a 2 se o alvo não couber) | 1 | decisão do alvo |
| 8 | **96** grupos | exclusão depois de lida; ligar Acompanha e Atua; ponta a ponta local; documentos | 4 | 3 | telas da 87 |
| 9 | **97** bot que escreve primeiro | P10; P12a; P14b; P15; P11; P9; P12 início; P12b; P16 (P12c se aprovado) | 9 a 10 | 4 | 87 T21, 90 |
| 10 | **98** WhatsApp oficial | P13a; correção do modelo + e2e; resto do e2e; P14 (dois PRs); P17; P8 automação + P16 | 6 a 7 | 3 | 97 P12; 87 T19b/T20 |
| 11 | **99** gatilhos e canais de evento | P10; P13; mapa do P18; resto das telas; P20 | 5 | 3 | 87 T13–T19b |
| 12 | **94 e 95** Telegram e WhatsApp por QR | linha no registro de canais (uma dona, `registry.ts`); fechamentos | 4 | 1 | prova do usuário; disco conferido |
| 13 | Correções e fecho de estados | ver abaixo | 3 a 5 | 2 a 3 | 91 T8 (29-36) |
| 14 | Fim | gate completo final lido; relatório final; limpeza de branches, worktrees e sessões; página de protótipos | 1 | 1 | tudo |

### Correções e estados (item 13)

- Só fechar o estado no registro (código já na main): 29-01, 29-02, 29-03, 29-14, 29-19, 29-20. Um PR de documentos.
- Com código por fazer: 29-13 (aviso em fluxo salvo), 29-22 (Codex deixa texto no disco), 29-29 (resto: `DrawnNode` e `Areas`), 29-31 (mapa não se enquadra de novo; sem registro na main), 29-36 (moldura do destino; espera a 91 T8).
- Seguem fora, por decisão anterior do usuário: 27-71, 29-11 (C8) e o código da 29-10.

## Decisões que esperam o usuário

Perguntas abertas, sem resposta. Até lá vale o padrão seguro.

1. 85: o alvo de 300 ms vale para 100 bots (teto do produto) ou para os 300 da spec?
2. Protótipo liberado só pelo Chefe (87 T20b, 88 T16, e os próximos): mantém?
3. 96 × 87: o responsável do setor, que só vê o canal, vê os grupos? (a spec da 96 diz que sim; hoje não)
4. 97: rotina que lê de servidor MCP próprio não escreve a contato novo. Aceitável? E o webhook simples como fonte (P12c) entra?
5. 87: avisar o dono quando a conta conectada troca de id? (recomendação: caixa pessoal)
6. 88: quem vê no Histórico a linha de um bot apagado; e a leitura da ligação setor→setor pelo responsável do destino.
7. 91: T8 sem o estado "escondido".
8. 92: o sim para ligar `features.skillCurator`, depois da prévia.
9. GET /api/team/people devolve chave, nome e e-mail de todos os ativos a qualquer pessoa conectada (existe desde 13/12, diretório da organização): é o desejado?
10. Item 13: as correções fora do goal entram nesta finalização?

## Decisões de 29/12 sem registro até aqui

A verificação de ponta no Actions já está registrada, com o “Sim” do usuário, nas [delegações de 26 a 29/12](2026-12-29-delegacoes-e-ajustes-temporarios.md). Sem registro no repositório estava a aceleração da noite de 29/12. **Relato do orquestrador:** o usuário respondeu “Prossiga com as recomendações” a quatro medidas propostas por ele:

1. `pnpm typecheck` e `pnpm lint` inteiros saem da máquina de desenvolvimento e ficam na execução de ponta. Na máquina ficam o teste vermelho antes do código, os focados, as catracas, os cinco testes do preflight, a conferência estrutural e o lint dos arquivos tocados.
2. Empilhar em vez de esperar: passo que depende de outro começa sobre a branch dele, e a ponta só dispara depois de a base entrar na `main`.
3. Aumentar a máquina de desenvolvimento, pelo usuário, no painel do provedor.
4. Protótipo D3 pronto e olhado pelo orquestrador libera o código; as capturas da tela real vão ao usuário.

## O que ainda diz outra coisa

A seção “Fluxo provisório de desenvolvimento” do [AGENTS.md](../../../AGENTS.md#fluxo-provisório-de-desenvolvimento) ainda descreve a verificação de antes de 29/12. O texto novo foi proposto e espera o sim do usuário.
