# 2026-12-29 — Inventário das abertas e prontidão para um goal

Pedidos do usuário em 2026-12-29: “Vamos fechar a documentação e contexto necessários para mudanças que não tem spec ou plano” e, relatado pelo Chefe, “E depois veja se está tudo com contexto e documentação suficiente para executar com o goal”.

É um retrato da `main` em 52b30ca6fc, das branches locais e dos estados das executoras nesse dia, por leitura. Nada foi executado. O estado vigente de cada mudança é o do [registro](../registro/). Este arquivo não decide nada e não autoriza código.

## Resultado

- **17 mudanças de 27/12** não estão entregues nem descartadas. A 2026-12-28-05 estava “aberta” com tudo na `main` e passou a “entregue” (#983, #1011, #1025, #1046).
- **Toda feature em execução tem spec e plano aprovados.** Falta spec e plano à 92 (grilling respondido) e à [2026-12-29-10](../registro/2026-12-29-10.md) (falta o grilling).
- **91, 98 e 99** podem ser executadas tarefa a tarefa. Os planos envelheceram em pontos pequenos, listados em cada um.
- **Um nó de ordem precisa de decisão do Chefe:** na 89, a T7 espera a T4, e o que falta da T4 espera a T8, que vem depois da T7.
- **Não há goal vigente.** O último é o de 25/12, encerrado em 27/12.

## Prontidão por mudança

Vereditos: **pronta**; **ressalva** (executável, com o que está dito); **falta contexto**.

### Em execução

| Mudança | O que falta | Espera | Quem executa | Veredito |
| --- | --- | --- | --- | --- |
| [81](../registro/2026-12-27-81.md) demandas | Os 15 passos estão na `main`. Falta entrar a branch da troca de motor e do trabalho repassado | ponta | exec-81b | **ressalva:** as condições para ligar `features.singleLine` estão no fim do relatório, só nessa branch; quem liga a chave, e quando, não tem passo |
| [84](../registro/2026-12-27-84.md) núcleo de canais | P16: áudio com um driver real; relatório | serviço real, com o usuário | sem executora | **ressalva:** a prova de áudio não tem roteiro nem hora |
| [85](../registro/2026-12-27-85.md) leitura única | F13: medição, `verify-dmz` e relatório | máquina livre | exec-85b mede para a 90 | **ressalva:** o alvo da spec é 300 ms; a medida informal deu 1,2 s com 302 bots. Falta dizer se o alvo muda ou se há mais corte a fazer |
| [87](../registro/2026-12-27-87.md) nós e ficha | T9 (em ponta), T13 a T21 | T13: T9 e as branches da exec-86b. T16: T15. T20: T19 | exec-86a, exec-86b | **pronta.** T17, T18, T19 e T21 já têm na `main` o que esperavam das outras mudanças |
| [88](../registro/2026-12-27-88.md) consequência e ligações | T5 a T18 (T8 em branch) | T16: seletor de visões da 87. T17: 89 T7, T8 e T15 | exec-88 | **pronta** |
| [89](../registro/2026-12-27-89.md) bot com o mínimo | resto da T4, T7 a T17; prova real da T1 | T15: 87 T13. Prova da T1: usuário presente | exec-82d | **falta contexto:** a ordem T4, T7 e T8 se fecha em círculo ([abaixo](#o-que-fechar-antes)) |
| [90](../registro/2026-12-27-90.md) pessoas | T2, T3 e T7 em branch; T8 em curso; T4, T6, T9 a T12 | T4: 96. T10: 87 T20. T12: usuário, 94 e 95 provadas | exec-85b | **ressalva:** U1 a U3 sem resposta, com padrão fechado; sem a U3 a T4b não existe |
| [94](../registro/2026-12-27-94.md) Telegram | P9 (bot real) e P10 | 87 T20 e o usuário presente | sem executora | **ressalva:** a linha que põe o Telegram no registro de canais não tem passo no plano (o ledger já aponta) |
| [95](../registro/2026-12-27-95.md) WhatsApp por QR | P7 (em ponta), P8 em curso, P9 a P11 | P9: telas da 87. P10: usuário com número descartável | exec-84a | **pronta** até o P9 |
| [96](../registro/2026-12-27-96.md) grupos | P5 e P6 em ponta; P7 a P11, P13, P14 | P13: 95, já na `main`. P14: usuário e telas da 87 | exec-84b | **pronta** até o P13 |
| [97](../registro/2026-12-27-97.md) escrever primeiro | P6 em branch; P7 a P16 | P6: 96 entrar antes (seis conflitos). P16: usuário, telas da 87 e da 90 | exec-95 | **pronta** até o P15 |

### Com plano aprovado e sem executora

| Mudança | Pode começar | Espera | Veredito |
| --- | --- | --- | --- |
| [91](../registro/2026-12-27-91.md) linguagem natural | entregas A a D; da E, a T4 e depois a T10 | T13: 88 T15. T14: usuário (U1) | **pronta**, com as notas do [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md#conferência-de-2026-12-29) |
| [98](../registro/2026-12-27-98.md) WhatsApp oficial | P1, P2, P4, P5, P7, P6, P3 e P9 a P12 | P8: 97 P7 e P12. P14: 87 T19 e T20. P15: U1, U2 e endereço HTTPS público | **pronta** até o P12, com as notas do [plano](../../contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-api-oficial.md#conferência-de-2026-12-29) |
| [99](../registro/2026-12-27-99.md) gatilhos | P1 a P5, P8, P11, P14 a P16 e P19 | P6, P7, P9, P10, P12, P13: 96. P10: também a 81b e a U3. P17: 87 T19. P18: 88 T11. P20: usuário (U4) | **pronta** nas entregas A e C, com as notas do [plano](../../contexts/integracoes-e-servicos/plans/2026-12-27-gatilhos-e-canais-de-evento.md#conferência-de-2026-12-29) |

### Sem plano ou à espera

| Mudança | Situação | Veredito |
| --- | --- | --- |
| [92](../registro/2026-12-27-92.md) curador de skills | grilling respondido em 29/12; spec e plano por escrever | **falta contexto:** spec e plano (exec-doc escreve, o Chefe revisa) |
| [2026-12-29-10](../registro/2026-12-29-10.md) limite sempre gravado | grilling respondido em 29/12; spec e plano aprovados; ADR 0040 proposta até a execução | **fora do goal** a partir daqui |
| [65](../registro/2026-12-27-65.md) segredo no log do WAF | opção A decidida em 29/12 | **ressalva:** a prova pede Docker, que a VM não tem. O CI já constrói e roda imagens; se serve para esta prova não foi conferido |
| [71](../registro/2026-12-27-71.md) histórico inteiro | o usuário mandou esperar conversa longa que pese | **fora do goal** |

### Correções de 29/12

Têm registro aqui a 01, a 06, a 08, as de 10 a 14 e a 16; os outros estão nas branches das executoras ou por escrever.

| Id | Assunto | Situação |
| --- | --- | --- |
| 01 | tarefa refeita após reinício guarda a pergunta | ponta em curso, exec-81a |
| 02, 03 | apps pessoais no primeiro bloqueio; recusa pelo código | à espera da ponta, exec-86b |
| 04 | limite do bot nas rotas internas | à espera da ponta, exec-82d |
| 05 | pergunta feita pela ferramenta fica sem motivo | por provar, depois da 01, exec-81a |
| 06 | uma pessoa por consulta | entregue ao Chefe, exec-85b |
| 07 | resposta em dobro depois de nova tentativa | provada na `main`, exec-81b; a prova está só em `orquestracao/provas/` |
| [08](../registro/2026-12-29-08.md) | falha repassada avisada duas vezes | **pronta**, sem executora |
| 09 | roteiro `team-template-ui` intermitente | em investigação; sem registro achado |

Abertas depois do levantamento, no mesmo dia:

| Id | Assunto | Situação |
| --- | --- | --- |
| [11](../registro/2026-12-29-11.md) | segunda leva de canais | sem data, sem executora; pede grilling; fora do goal |
| [12](../registro/2026-12-29-12.md) | aquecimento do cache com recorte antigo | exec-82d; medir antes, com motor real |
| [13](../registro/2026-12-29-13.md) | aviso, ao salvar um fluxo, do passo que o bot não pode executar | sem executora; espera a 04 e dois pontos a fechar |
| [14](../registro/2026-12-29-14.md) | nível de aprovação no comando de frota | **pronta**, sem executora |
| 15 | trabalho repassado sem pedir resposta é repassado de novo depois de uma falha | em andamento, exec-81b; registro só na branch dela |
| [16](../registro/2026-12-29-16.md) | conferência geral das automações grava dentro de um GET | **pronta**, sem executora |

## Ledgers

- Na `main` e em dia com ela: 84, 87, 88, 89, 91, 94, 95, 96, 97. O que está em branch está no ledger da branch.
- **81:** o ledger da `main` não tem a troca de motor, que vem com a branch.
- **85:** o ledger ainda dá como faltando os testes de grupo, que o registro diz feitos em 29/12.
- **90:** a “Próxima ação” ainda é entregar a T5, que já está na `main` com a T1.
- **92, 98, 99:** não têm. Nascem com o plano aprovado, antes do código, pelo [modelo](../../contexts/_templates/ledger.md). Os oito campos só são exigidos em id a partir de 2026-12-29.

## O que uma executora nova precisa ler

`AGENTS.md`, `.harness/retomada.md`, o registro, a spec, o plano e o ledger da mudança, o charter do contexto e as [delegações e ajustes desta fase](2026-12-29-delegacoes-e-ajustes-temporarios.md). Além disso:

| Mudanças | Também |
| --- | --- |
| 84, 94 a 99 | [grilling dos canais](../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md), ADR 0035, [respostas do usuário](2026-12-28-respostas-dos-canais.md); 96: ADR 0034; 97 e 99: ADR 0021; 99: ADR 0020 |
| 85, 87 a 91 | [grilling do Studio](../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md), `DESIGN.md`; 88: ADR 0038; 89: ADR 0037 |
| 81 | ADR 0036 e ADR 0021 |

**Só existe fora do repositório** (pasta `orquestracao/` da máquina ou memória do Chefe):

| O quê | Quem precisa | Destino proposto |
| --- | --- | --- |
| Contrato da linha de origem do repasse (`contrato-rootline-99.md`) | 99 P10 | a regra entra na spec da 81 com a branch da 81b; os nomes `sessionsFrom` e `leftBy` ficam nas notas do plano da 99 |
| Passo a passo da ponta e os cinco testes do preflight (`aviso-ponta-no-actions.md`) | todas | as delegações de 29/12 já têm a regra; faltam os cinco testes, que vão na lista do goal |
| `vt`, `tc`, `vaga` e `vez`, citados nos planos de 81, 84, 88 a 91 e 94 a 99 | todas | embrulham `vitest`, `pnpm typecheck` e a fila da máquina. **O `tc` por passo dos planos já não vale:** o typecheck inteiro foi para a ponta em 29/12 |
| Prova da resposta em dobro | 29-07 | o registro da 07 |
| Estado de cada executora (`estado-sessoes/`) | quem assumir uma delas | o ledger da mudança |

## Perguntas abertas ao usuário

Nenhuma trava o começo. Sem resposta, vale o padrão.

| Pergunta | Padrão até a resposta | O que fica parado |
| --- | --- | --- |
| 90 U1, anotar o número antes de a pessoa confirmar | não anota | nada |
| 90 U2, mostrar pedidos e convites sem resposta | não mostra | nada |
| 90 U3, uma conta de mensageiro é de uma pessoa só | como hoje, por espaço | T4b |
| 91 U1, hora da prova com modelo real | motor falso | T14 |
| 98 U1, os bots cabem na regra de IA da Meta | nenhum número real | P15 |
| 98 U2, prova com número real | fora do registro de canais | P15 |
| 98 U3, guardar por 7 dias a resposta que perdeu a janela | 24 horas | só o prazo do P6 |
| 98 U4, iniciar por telefone com quem nunca escreveu | não | P17 |
| 99 U1, canal de evento só pela web | como hoje | nada |
| 99 U2, pessoa sem conta dispara por palavra | não | nada |
| 99 U3, prazo de 30 dias e “apagar grupo” alcançam as cópias | gatilhos de palavra e pessoa nova não ligam | P10 |
| 99 U4, prova nos grupos da 96 | só serviços falsos | prova real do P20 |

## O que fechar antes

**Fechado em 2026-12-29 pelo Chefe,** revisável pelo usuário. O texto de cada item é o do levantamento; a resposta vem primeiro.

- **1, ordem da 89:** T7, T8, resto da T4, T9 a T13, T14. A exec-82d emenda o plano na branch dela.
- **2, alvo da 85:** fica em 300 ms, com a F14 nova no plano para chegar lá.
- **3, registro do Telegram:** P9b, no plano da 94.
- **4, a chave:** só o usuário liga, no passo final do plano da 81. O goal não liga.
- **5, trabalho sem id:** a C8 é a [2026-12-29-11](../registro/2026-12-29-11.md), fora do goal; o aquecimento do cache é a [2026-12-29-12](../registro/2026-12-29-12.md), da exec-82d; Kinema e base documental têm uma linha no roadmap.
- **65:** o Actions constrói a imagem com o módulo, mas falta um passo que leia o log ([o que falta](../registro/2026-12-27-65.md#prova-no-actions)).
- **Impacto visual** da 91, da 98 e da 99: proposto nos planos.

O levantamento:

1. **89, ordem (Chefe).** O plano diz T7 depois da T4, e o ensaio que falta à T4 precisa que `POST /api/bots` aceite conexões, que é da T8. A exec-82d recomenda T7, T8 e então o resto da T4: as duas partes da T4 já na `main` bastariam para a T7. Pede emenda ao plano.
2. **85, alvo (Chefe).** Manter 300 ms e cortar mais, ou mudar o alvo. Mudar critério da spec é emenda.
3. **94, registro de canais (Chefe).** Dar passo próprio à linha que mostra o Telegram a toda instalação, depois da prova.
4. **81, a chave (Chefe e usuário).** Dizer em que passo `features.singleLine` liga. A [decisão](2026-12-27-chave-da-linha-unica.md) diz só “até o último passo do roadmap”.
5. **Trabalho sem mudança registrada:**
   - C8, a segunda leva de canais (presença, etiquetas, status e canais do WhatsApp), “a abrir” na fase 6 do roadmap;
   - 89, aquecimento do cache depois de uma mudança: “correção aberta” no registro dela, sem id nem dono;
   - 85, fora do escopo desde o grilling: Kinema e base documental. Só para não serem dados como esquecidos.

## O que um goal precisa, por mudança

**Pronto**, em todas: os passos do plano na `main`, cada um com o teste que o plano pede; ledger e relatório; registro “entregue”. A coluna diz o que se soma. **Para e chama o usuário**, em todas, é a [lista geral](#o-que-o-goal-precisa-dizer).

| Mudança | Pronto, além do comum | Não fazer | Para e chama o usuário |
| --- | --- | --- | --- |
| 81 | condições da chave conferidas e escritas | ligar `features.singleLine` | ligar a chave |
| 84 | P16 com áudio real, ou “aguarda a prova do usuário” | citar serviço no núcleo | prova de áudio |
| 85 | medida com 30, 300 e 1.200 nós contra o alvo | mostrar mais do que a tela atual mostra à pessoa | não há |
| 87 | matriz de paridade verde antes da T16 | retirar algo fora da lista aprovada da T16 | item da lista sem paridade |
| 88 | cada mudança deixa linha no histórico e se desfaz | partilhar memória ou ferramenta entre bots pessoais | não há |
| 89 | virada (T14) com o ensaio verde | virar antes de T1 a T13 | prova do Codex |
| 90 | matriz por perfil verde | T4b sem a U3; anotar número | T12 |
| 91 | catraca da tabela completa; três rotas provadas em conversa marcada | caminho pela conversa para canal ou operador | T14 |
| 92 | livro de uso provado antes de arquivar | apagar skill; mexer em “desligada” | não há |
| 94 | P9 e P10 | registrar o canal antes da prova | P9 |
| 95 | prova de queda e P9 | registrar antes das telas da 87 | P10 |
| 96 | nada gravado de grupo não autorizado | ligar grupo com a leitura fechada por provar | P14 |
| 97 | “parar” vale em todo caminho | bot iniciar com contato novo por conta própria | P16 |
| 98 | P1 a P14 contra o serviço falso | chamar a Meta em teste; P17 sem a U4 | P15 |
| 99 | entregas A e C; B e D depois da 96 | ligar palavra ou pessoa nova sem o P10 | U3 e P20 |
| 65 | regra casada bloqueia e o log não tem o endereço, com o módulo real | enfraquecer o bloqueio | não há |
| 29-08 | um aviso só, com reinício no meio | mudar o texto do aviso | não há |
| 29-10 | os cinco pontos do que quebra resolvidos na spec | código antes do plano | grilling |

## O que o goal precisa dizer

1. **Escopo.** As 15 features em aberto de 81 a 99, a 65 e as correções de 29/12. Fora: a 71 e a C8 (2026-12-29-11). Dizer se a 2026-12-29-10 entra: ela ainda pede grilling e não está no roadmap de 27/12.
2. **Ordem.** A do [roadmap](../../../ROADMAP.md#frente-de-2712), mais as esperas entre mudanças que hoje mandam:
   - 96 P5 e P6 → 97 P6 e 90 T4;
   - 96 P5 a P13 → 99 entregas B e D;
   - 87 T9 → T13 → T14 → T15 → T16; 87 T19 → T20 → 94 P9, 90 T10 e 98 P14;
   - 89 T7 → T8 → resto da T4 → T9 a T13 → T14 → T15 (também espera 87 T13) → 88 T17;
   - 88 T11 → 99 P18; 88 T15 → 91 T13;
   - 97 P7 e P12 → 98 P8.
3. **Bancos.** O Chefe dá o número da versão, e as reservas estão [abaixo](#versões-de-banco).
4. **Verificação.** Na máquina: teste vermelho lido, focados, catracas e guardas da área, os cinco do preflight (`scripts/ci-scope.test.ts`, `ci-linux-lanes`, `ci-workflow`, `testing/verification-docs`, `changes`) e `bash .harness/check-context.sh`. O resto na ponta do Actions, disparada só pelo Chefe. Gate completo na cadência das delegações.
5. **Papéis.** Executora: commits locais, uma área de escrita por vez. Push, PR e merge: Chefe. “Verificada”: só o usuário.
6. **Para e chama o usuário:** exclusão de dados, dependência nova, serviço ou provedor real, segredo, gravação em sistema externo, mudança de arquitetura ou de roadmap, e as perguntas U cujo padrão deixe de servir. O que sai da spec e do rumo dado, o Chefe decide e registra.
7. **O que não segura o fim.** Prova que depende do usuário fica como “aguarda a prova do usuário”, com o roteiro pronto. Sem essa frase o goal não termina: 84, 89, 90, 91, 94, 95, 96, 97, 98 e 99 têm uma.
8. **Estado final.** Cada mudança do escopo “entregue”, ou pronta e aguardando só a prova do usuário; `main` com gate completo lido, cada vermelho explicado; nenhuma branch com trabalho fora da `main`; ledgers e relatórios em dia.

## Versões de banco

Cópia da tabela do Chefe em 2026-12-29. Quem precisa de número novo pede a ele.

| Banco | Versão | Dona | Estado |
| --- | --- | --- | --- |
| `identity.db` | 15 | 88 T1 (#1064) | na `main` |
| `identity.db` | 16 | 90 T5 (#1088) | na `main` |
| `identity.db` | 17 | 99 P2 | reservada |
| `identity.db` | 18 | 98 P4 e P5 | reservada; entra depois da 17 |
| `messengers.db` | 8 | 95 P5b (#1062) | na `main` |
| `messengers.db` | 9 | 96 P5 e P6 | em junção |
| `messengers.db` | 10 | 99 P3 | reservada; entra depois da 9 |
| `messengers.db` | 11 | 98 P4 e P6 | reservada; entra depois da 10 |
