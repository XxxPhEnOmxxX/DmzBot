# Ledger 2026-12-27-84, núcleo do módulo de canais

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) · [Plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-nucleo-do-modulo-de-canais.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../docs/changes/registro/2026-12-27-84.md)

## Passos da exec-84a (P1, P2)

Branch `dev/2026-12-27-84-contrato`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P1 | feito | `server/messengers/{abilities,registry}.test.ts`, `core.guard.test.ts` e `drivers/simulated.test.ts` (módulos ausentes). A bateria foi conferida contra nove defeitos plantados numa cópia do canal simulado: cada um derrubou o teste dele. |

### Decisões dentro do plano

- P1: `DriverContext` ganhou `channel`, além do que a spec escreve. Sem ele a conexão não sabe de que canal é nem lê os campos de cadastro que não são segredo (`MessengerRef.settings`).
- P1: permissão que a conexão não cumpre. “Escrever a contato externo” falta onde o serviço nunca escreve primeiro. “Iniciar conversa com usuário” só falta se, além disso, a resposta tem prazo: a pessoa vinculada já escreveu ao menos uma vez, então um serviço como o da 94 consegue avisá-la. Grupos e administrar grupo faltam sem grupos; mídia, só quando nenhum arquivo entra nem sai.
- P1: o tipo `MessengerPermission` mora em `server/messengers/abilities.ts` até o P3 criar `shared/messengers.ts`, que passa a ser o dono da lista.
- P1: conexão que caiu ou foi recusada não religa sozinha; o núcleo a fecha e abre outra (P13). Fechada, ela responde `later` a um envio, e o envio que estava sem resposta termina em `unknown`.
- P1: o ponto de busca do canal simulado traz a identidade daquela partida do servidor: depois de reiniciar, um ponto velho não esconde mensagens novas.
- P1: a bateria usa `testing/profiles.ts`, com os três perfis da tabela da spec. O canal simulado do produto usa um perfil próprio, o mais largo.
