# Grilling — loops de agentes (2026-12-21)

**Pedido do usuário:** a análise de consumo de tokens de 21/12 ([grilling da 2026-12-16-03](../2026-12-16-03-catalogo-de-capacidades/grilling.md), Q387 e Q396) abriu a 2026-12-21-13 para "teto para a cadeia de delegação pedida por pessoa, janela de sala sem duplicar o que a sessão quente já tem e com teto de bytes, e checagem sem modelo antes de rotina frequente".

**Mudanças relacionadas:** 2026-12-21-17 (janela duplicada, correção que saiu daqui), 2026-12-21-10 (medição), 2026-12-17-04, 2026-12-17-03, 2026-12-14-02, 2026-12-14-17, 2026-12-13-10, 2026-12-14-28, 2026-12-13-14, 2026-12-17-40.

**Recomendações:** Q407 recusada pelo usuário; Q411–Q415 e Q422–Q423 aceitas ("Todas recomendações").

## Fatos levantados

Levantamento só de leitura (sessão var-grilling, 21/12, sobre `7e2254ab46`) e dados reais do ambiente funcional de 15 a 21/12, anteriores à 2026-12-16-01.

- Limites atuais do runtime (`server/runtime/types.ts:390-398`): profundidade 4; 24 pedidos, 48 execuções e 48 despertares "sem progresso"; 300 turnos no total só sem pessoa; 5 falhas seguidas; parada após 4 h sem progresso. `renew()` zera os contadores a cada conclusão em raiz de pessoa (`runtime.ts:879-883`).
- Medido: 336 cadeias, mediana 1 turno; a maior teve 55 turnos, 13,6M tokens de entrada e 69 min, com 47 turnos em duas conversas (dois chefes indo e voltando).
- Nenhum teto de uso por padrão (`server/config.ts`, `effectiveCaps`).
- Sala: janela das últimas 30 mensagens, sem teto de bytes (`server/host/room-transcript.ts:56-58`); 1 mil caracteres por mensagem ≈ 30 KB por turno de cada bot (medido com texto sintético). `context.roomSessions` vem desligado, é só do Claude e só manda o que o membro não viu quando ele mesmo falou por último (`server/host/room-sessions.ts`). O funcional não tem uso de sala registrado.
- O turno de sala sem delta vai com `ephemeral: true` ("nenhum turno posterior retoma esta sessão", `server/contracts.ts:163-165`), mas o Claude reaproveita o processo quente: o mesmo bot em falas seguidas recebe a janela por cima da sessão que já a tem (provado em `server/room-sessions.e2e.test.ts`).
- Rotina pode levar um `script` sem modelo, que só acorda o bot com `send` (`server/routine-script.ts`), até 24 execuções de IA por dia; não alcança servidores MCP próprios.
- Leitura autorizada (Q414) de `routines.json` do funcional: a única rotina de intervalo de 15 min ativa é "Resumo do seu dia" do DmzBot; as execuções caras atribuídas a "rotina" (Atendente Suporte, 76 execuções) são da rotina "chatpro-ponte teste suporte", disparada por **webhook** a cada evento recebido, não por agenda.

## Decisões

| Q | Decisão |
| --- | --- |
| Q407 | **Escolha do usuário:** "não vamos implementar teto nisso agora". A cadeia pedida por pessoa continua sem teto de turnos; Q408 (unidade), Q409 (valor) e Q410 (comportamento ao bater) caem. |
| Q411 | Instalação nova continua sem teto de gasto padrão; a tela de tetos avisa que não há nenhum teto automático. |
| Q412 | Sala: onde há sessão, o membro recebe só o que não viu; em todo caso, teto de 8 KB por mensagem e 48 KB por janela, cortando as mais antigas primeiro, sempre com a mensagem que disparou o turno inteira e a linha "N mensagens anteriores omitidas". |
| Q413 | A janela duplicada sai já como correção própria (2026-12-21-17): o Claude não reaproveita o processo num turno efêmero de sala. |
| Q414 | Leitura só de `routines.json` do funcional: feita (ver Fatos). O caso caro é rotina por webhook; o que fazer com ela volta ao usuário. |
| Q415 | Nada contra idas e voltas entre dois chefes por ora; decidir com os dados da 2026-12-21-10. |
| Q422 | A rotina disparada por webhook é o próprio atendimento: sai do escopo, sem tratamento especial; fica mais barata pelas 2026-12-21-08, 2026-12-21-09, 2026-12-21-11, 2026-12-16-04 e 2026-12-21-12. |
| Q423 | Sem teto de cadeia e sem a rotina, a mudança fica só com a janela de sala (Q412) e passa de feature a **ajuste**, com plano curto. |

## Fora do escopo

- Teto de cadeia pedida por pessoa (Q407), até nova decisão com os dados da 2026-12-21-10.
- Teto por par de bots e detecção de alternância (Q415).
- Resumo da janela de sala por modelo.
- Mudar rotinas ou webhooks do ambiente funcional sem autorização.
- Checagem sem modelo antes de rotina e tratamento especial do atendimento por webhook (Q422).

## Confirmação

2026-12-21: "Q407 não vamos implementar teto nisso agora" e "Todas recomendações" (Q400–Q421).
