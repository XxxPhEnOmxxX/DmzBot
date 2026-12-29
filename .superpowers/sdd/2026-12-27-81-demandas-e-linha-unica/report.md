# Relatório: 2026-12-27-81, demanda com ciclo de vida, despertar pelo servidor e quadro do bot

Tudo fica atrás de `features.singleLine`, desligada. As decisões e os limites de cada passo estão no [ledger](ledger.md); os contratos, na [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) e na [ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md).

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
- Uma execução de rotina cortada por reinício no meio do turno é refeita uma vez, como antes. Se a refeita responde sem dizer que ainda espera, a demanda fecha, mesmo que o turno cortado já tivesse perguntado.
- O relatório de incidente que o servidor manda a outro bot quando uma rotina falha abre e fecha a própria demanda, em silêncio.
- O arquivo antigo de retornos continua no código, só para se esvaziar. Tirá-lo é remoção, com plano próprio.
