# Ledger 2026-12-27-81, demanda com ciclo de vida

[Registro](../../../docs/changes/registro/2026-12-27-81.md) · [Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-demandas-e-despertar.md) · [ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md) (proposta)

## Passos

| Passo | Estado | Branch |
| --- | --- | --- |
| P1 Registro e invariantes | feito | `dev/2026-12-27-81-registro` |
| P2 Regras de estado, vínculo e tempo | em execução | a mesma |
| P4 Preferências da pessoa e silêncio | a seguir | a mesma |
| P3, P5, P7 | esperam contratos da 82 e da 85 | |
| P6, P8, P10 a P15 | esperam a resposta do usuário à U1 | |
| P9 | ainda não liberado | |

## Decisões de execução

### P1

- `Origin` saiu de `server/runtime/types.ts` para `shared/work-origin.ts`, reexportado de onde estava: `shared/` não importa `server/`, e o tipo continua um só. `Assignment` e o esquema dele não mudaram.
- A gravação recusa, na criação e em toda mudança: demanda acompanhada sem data de verificação; parada ou fechada com data; quem deve sem a pessoa nomeada; dona sem linha; sem dono e sem grupo; texto acima do limite. A mesma função alimenta `checkDemands`.
- A demanda parada conta como aberta nos quadros e na poda, mas não tem data: ninguém a cobra mais (seção 2 da spec).
- Versão, datas e o fechamento são carimbados pelo registro a partir da hora do evento; quem chama não os informa.
- O vínculo entra no histórico de quem o faz e não muda a versão da demanda: ligar duas não disputa com quem edita uma delas.
- O histórico aceita só tipo, hora e autor por identificador; versão, estado e quem deve são copiados da demanda. Título ou texto é recusado.
- Apagar um bot leva as demandas de que ele é dono, não as que ele pediu a outro.
