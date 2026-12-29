# Relatório: 2026-12-27-81, demanda com ciclo de vida, despertar pelo servidor e quadro do bot

**Entregue em 2026-12-29:** os 15 passos, a troca de motor do líder e o trabalho repassado por um canal estão na `main`. Tudo fica atrás de `features.singleLine`, desligada. Ligá-la é decisão do usuário e está em [Falta antes de ligar](#falta-antes-de-ligar). As decisões e os limites de cada passo estão no [ledger](ledger.md); os contratos, na [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) e na [ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md).

## O que passou a existir

- Todo pedido que um bot recebe é uma demanda: diz quem deve o próximo passo, o que falta e quando olhar de novo. Sem nada pendente, fecha em silêncio com a resposta.
- O servidor acorda o bot na data, também depois de reinício. Retornos e esperas usam o mesmo relógio.
- O bot pergunta até três vezes e para. O que ninguém responde, ou falha, sobe uma vez ao bot de recurso do grupo, e a resposta volta.
- O turno acordado não abre cartão: usa a autoridade da pessoa, ou o mandato da automação, e o resto espera o sim.
- O bot vê o próprio quadro no prompt e muda as demandas pela ferramenta `demands`. As telas têm rotas próprias, com permissão por leitor.
- O que a pessoa disse que faria e o que o bot prometeu viram demanda, só com a frase literal.

## O que foi provado

Motor falso, servidor de verdade.

| O quê | Onde |
| --- | --- |
| no mesmo bot, um pedido de pessoa e um lote de rotina: cada um atravessa reinícios, pergunta três vezes, para, sobe, recebe a resposta e fecha com evidência; nenhum aparece nos prompts nem na conversa do outro; nenhuma rota de tela é chamada | `server/demands.e2e.test.ts` |
| rotina que falha três vezes: uma demanda só no bot de recurso, com a contagem; sem resposta, tudo para, sem segundo salto; uma resposta tardia fecha todas | `server/demands-escalation.e2e.test.ts` |
| retorno, espera e arquivo antigo no mesmo relógio, uma vez cada | `demands-one-clock.e2e` |
| o sim vale para a ação mostrada, uma vez; sem pessoa, só o mandato | `demands-authority.e2e`, `demands-nobody.e2e` |
| cada leitor recebe o que é dele, em todas as rotas | `demands-board.e2e` |
| grupo, líder e entrega a um bot | `demands-group.e2e` |
| quadro, ferramenta e frase da pessoa; compromisso e promessa | `demands-prompt.e2e`, `demands-commitments.e2e` |
| pergunta de novo pelo mensageiro; a mesma pessoa não é perguntada duas vezes | `demands-follow-up.e2e` |

Os dias entre as perguntas foram simulados: com o servidor desligado, o teste adianta a data gravada.

## Medidas

Em 2026-12-28, na VM de desenvolvimento, com outras baterias rodando (carga de 27 em 16 núcleos). Os tempos servem para comparar as linhas entre si, não como valor absoluto. O programa de medida foi temporário e não está no repositório.

**Bytes no prompt**

| Demandas abertas | Título e “o que falta” curtos | Título no teto (120) |
| --- | --- | --- |
| 0 | 0 | 0 |
| 10 | 787 | 1.737 |
| 30 | 2.047 | 2.872, com 17 linhas e o aviso das demais |

O teto é 3.000. A ferramenta `demands` ocupa 1.297 bytes, de 1.500.

**Tempo por turno**, só do registro, sem motor, em 500 turnos com banco em disco (mediana e p95, em ms)

| Situação | Abrir | Fechar |
| --- | --- | --- |
| chave desligada | 0,5 e 1,0 | 0,9 e 2,4 |
| ligada, nenhuma demanda | 1,3 e 3,3 | 1,8 e 6,2 |
| ligada, 10.000 (9.800 fechadas) | 1,4 e 4,7 | 1,2 e 6,0 |
| ligada, 10.000 abertas | 3,8 e 7,0 | 1,2 e 5,2 |

**Despertares por dia**, com 200 demandas abertas no mesmo dia em que nada acontece: 80 esperam a pessoa (já perguntada uma vez), 80 esperam alguém de fora e 40 são do bot, que as resolve no primeiro despertar.

| Dia | Demandas olhadas | Turnos em 20 linhas | Turnos em 200 linhas |
| --- | --- | --- | --- |
| 1 | 200 | 20 | 200 |
| 2 e 3 | 80 | 20 | 80 |
| 4 | 80 | 20 | 80 |
| 5 a 14 | 0 | 0 | 0 |

Sem mudança nenhuma, tudo para sozinho: as da pessoa por falta de resposta, as de fora pelo limite de três despertares. O máximo por dia é um despertar por demanda aberta, quando o bot não marca data mais próxima.

## Não provado

- Provedor real: nenhuma rodada. Se o modelo declara bem o que fica pendente só se sabe com motor de verdade.
- Suíte inteira e build: ficam para o gate completo.
- Ambiente funcional e telas: falta o teste do usuário, com a chave ligada.

## Desvios

Cada um está no ledger. Os que mudaram a spec, decididos pelo Chefe em 2026-12-28 por delegação: o lembrete de 24 horas conta como pergunta em vez de sumir (seção 4), e quem já foi perguntado não é perguntado por outro bot (seção 7).

## Limites que ficam

- Trabalho repassado por um canal já tem linha e demanda próprias (`work-lines-handed-on.e2e`). O que um canal repassou antes de a chave ser ligada continua sem.
- A captura de compromisso e promessa só lê a conversa principal da pessoa com o bot; nas outras vale a ferramenta.
- Uma execução de rotina cortada por reinício no meio do turno é refeita uma vez, como antes. Se a refeita responde sem dizer que ainda espera, a demanda fecha, mesmo que o turno cortado já tivesse perguntado. Corrigido na 2026-12-29-01: vale o que o turno cortado já tinha gravado na demanda. Pergunta escrita só no texto da resposta continua de fora.
- O relatório de incidente que o servidor manda a outro bot quando uma rotina falha abre e fecha a própria demanda, em silêncio.
- O arquivo antigo de retornos continua no código, só para se esvaziar. Tirá-lo é remoção, com plano próprio.

## Condições para ligar `features.singleLine`

Conferência de 2026-12-29 (exec-81b), a pedido do Chefe. A chave continua desligada. Ligá-la e retirá-la é o último passo do roadmap ([decisão do usuário](../../../docs/changes/decisions/2026-12-27-chave-da-linha-unica.md); roteiro na seção S14 do ledger da 86).

Todas as provas usam motor falso.

### Decididas pelo usuário

| Condição | Onde está | O que prova |
| --- | --- | --- |
| Demanda sem pessoa só roda o que um mandato autoriza, também em acesso total e com "sempre permitir" | na main (#1044) | `server/demands-nobody.e2e.test.ts`, `server/demands-automations.e2e.test.ts` |
| A sessão do líder abre sem as ferramentas do motor; onde não dá para tirá-las, ele recebe só o tipo | na main (#1044) | `server/host/lead-turn.test.ts`, `server/demands-group.e2e.test.ts` |
| O texto do grupo nunca chega a outro motor que assuma o turno | na main (#1044 e, a prova, #1108) | `server/demands-lead-engine.e2e.test.ts` |
| P15 da 82 | na main | `server/work-lines.e2e.test.ts`, `server/identity/bot-operators.e2e.test.ts` |
| P15 da 81 | na main (#1077), com as medidas acima | `server/demands.e2e.test.ts`, `server/demands-escalation.e2e.test.ts` |

### Do funcionamento

| Condição | Onde está | O que prova |
| --- | --- | --- |
| Desligada, nada muda | na main | os casos com a chave desligada em `server/host/demands-host.test.ts`, `server/host/line-front.test.ts`, `server/routes/internal-lines.test.ts`, `server/routes/work-lines.test.ts` e `server/work-lines/handed-on.test.ts` |
| Trabalho repassado por canal abre demanda, desperta na linha certa e não vaza | na main (#1108) | `server/work-lines-handed-on.e2e.test.ts`, `server/work-lines/handed-on.test.ts` |
| Quem recebeu o trabalho repassado não o lê sem ler a origem | na main (#1108) | `server/bot-visibility-handed-on.test.ts`, `server/work-lines/access.test.ts` |
| Trabalho repassado guarda a automação de origem depois de um reinício | na main (2026-12-28-08) | `server/handed-work-restart.e2e.test.ts`, `server/host/handed-work-restart.test.ts` |
| O que chega durante a parada do servidor não se perde | na main (2026-12-28-10) | `server/cut-server.e2e.test.ts`, `server/cut-messengers.e2e.test.ts` |
| Bot acordado não abre cartão; o sim vale uma vez | na main | `server/demands-authority.e2e.test.ts` |
| Um relógio só; despertar depois de reinício | na main | `server/demands-one-clock.e2e.test.ts`, `server/demands-wake.e2e.test.ts`, `server/demands-restart.e2e.test.ts` |
| Contato fala com um bot por vez; transferência | na main | `server/messenger-contact.e2e.test.ts`, `server/messenger-transfer.e2e.test.ts` |

### Falta antes de ligar

Nenhum código da 81 ou da 82 falta.

Pela [emenda de 2026-12-29](../../../docs/changes/decisions/2026-12-27-chave-da-linha-unica.md#emenda-de-2026-12-29-quem-liga-e-quando), só o usuário decide ligar, depois de:

1. **todo o roadmap de 27/12** na `main`;
2. **gate completo e build** sobre a `main` do momento, verde e lido;
3. **o teste dele**, com a chave ligada só no ambiente funcional.

### Para saber ao ligar

- **Turno acordado não usa o motor de reserva**, seja do líder ou de demanda comum. Com o motor no limite, a demanda falha e volta na verificação seguinte, em até 24 horas. Está dentro da tabela da seção 3 da spec, mas quem conta com a reserva vai notar. Mudar isso é decisão nova.
- **Codex como líder** recebe só o tipo da demanda até a prova com o motor real.
- **Conversas abertas antes de ligar** não ganham `rootLine`: só o que for repassado depois.
- **Custo:** cada turno de trabalho repassado passa a ter o estado curto escrito por um modelo, como o das conversas de canal.
- **Nada foi provado com provedor real.**
