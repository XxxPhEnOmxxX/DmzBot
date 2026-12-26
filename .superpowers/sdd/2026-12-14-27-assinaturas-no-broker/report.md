# 2026-12-14-27 — relatório (26/12)

A mudança está **entregue** (#731). "Entregue" não inclui o que está no [registro](../../../docs/changes/registro/2026-12-14-27.md#aguarda-a-prova-do-usuário), em "Aguarda a prova do usuário". Fatias e PRs no [ledger](ledger.md).

## Critério da spec → prova

| Critério | Prova |
| --- | --- |
| 1. Os motores listados rodam num servidor com caixa | `server/provider-broker-boxed.linux.test.ts`, com um motor declarado e emissor falso; **cada motor contra o provedor real não foi provado** |
| 2. A única credencial no processo do bot é o token do broker | `server/provider-broker-boxed.linux.test.ts`; `server/bot-box/credential-ratchet.test.ts` e `.linux.test.ts` |
| 3. Trocar ou remover vale na requisição seguinte | `server/provider-broker-boxed.linux.test.ts` |
| 4. IA que não pode rodar aparece com o motivo | `server/provider-refused.linux.test.ts`; `server/provider-refused-boot.e2e.test.ts` |
| 5. Sem caixa, o servidor liga, avisa e não roda agente com programa próprio | `server/bot-box-mandatory.e2e.test.ts` |

## Provas com conta real

- **E2 (Claude): sim**, com o token do login da VM, por decisão do usuário. O token de `claude setup-token`, que é o que o cofre guarda, não foi provado.
- **F8 no funcional, com a caixa ligada (26/12): sim**, turnos reais do Claude pelo broker, também com o token do login da VM (Q924). Achou a recusa da conversa antiga pela cópia do login na casa de motor, consertada no #734. Detalhe no [registro](../../../docs/changes/registro/2026-12-14-27.md#prova-no-funcional-com-a-caixa-ligada-2612).
- **E1 (plano ChatGPT): sim** na terceira rodada, por retorno em `127.0.0.1`; as duas primeiras falharam por defeito da prova. A renovação não foi provada.

## O que muda para quem usa

- A caixa dos bots é obrigatória; `DMZ_BOT_BOX=0` é o único desligamento. Sem caixa que funcione, o agente com programa próprio não roda.
- Claude por token e plano ChatGPT rodam pelo broker; a credencial não entra na caixa. Chave com endereço e motores por declaração usam o cofre.
- Uma IA que não pode rodar aparece indisponível, com o motivo.
- De outra máquina, o plano ChatGPT se conecta colando na tela o endereço de retorno (Q923).
- Nenhum motor injeta por conta própria um modelo do computador do servidor: Claude, Pi, Droid, Grok e OpenCode ficam sem ele.

## Não construído ou não juntado

- O envio do registro de login (Q923 = A o dispensa).
- A retirada da entrada pessoal de Claude no Team Cloud: preparada, entra com a prova do `setup-token`.
- Grok Build, Bedrock e Vertex e assinaturas que só o programa renova seguem recusados, como na spec.

## Gate e validação

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728), com a caixa real.
- Validação final no funcional sobre a `25f8e53827` (#722), só por API e **com a caixa desligada**: 4 verificações passaram, 0 falharam e 3 não foram validadas. Nenhum turno rodou na caixa nessa validação.
- Depois dela, em 26/12, o funcional ligou a caixa e o Claude respondeu por ela (`6580403499` e `647adb9c13`). Observação aberta: uma amostra de `setup card answers: late after 6027 ms`, com prazo de 6 s. A conversa antiga de um bot do usuário não foi conferida.
