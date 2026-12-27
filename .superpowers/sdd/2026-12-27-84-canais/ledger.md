# Ledger 2026-12-27-84, núcleo do módulo de canais

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) · [Plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-nucleo-do-modulo-de-canais.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../docs/changes/registro/2026-12-27-84.md)

## Passos da exec-84a (P1, P2)

Branch `dev/2026-12-27-84-contrato`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P1 | feito | `server/messengers/{abilities,registry}.test.ts`, `core.guard.test.ts` e `drivers/simulated.test.ts` (módulos ausentes). A bateria foi conferida contra nove defeitos plantados numa cópia do canal simulado: cada um derrubou o teste dele. |
| P2 | feito | `server/messengers/{db,seal}.test.ts` e `server/doctor/checks/secret-modes.test.ts` (módulos ausentes); `server/bot-box/credential-ratchet.test.ts` (a caixa mostrava `messengers-key`, `messengers.db` e o `-wal`); depois, o caso do diário sem banco, que abria sem recusar |

### Decisões dentro do plano

- P1: `DriverContext` ganhou `channel`, além do que a spec escreve. Sem ele a conexão não sabe de que canal é nem lê os campos de cadastro que não são segredo (`MessengerRef.settings`).
- P1: permissão que a conexão não cumpre. “Escrever a contato externo” falta onde o serviço nunca escreve primeiro. “Iniciar conversa com usuário” só falta se, além disso, a resposta tem prazo: a pessoa vinculada já escreveu ao menos uma vez, então um serviço como o da 94 consegue avisá-la. Grupos e administrar grupo faltam sem grupos; mídia, só quando nenhum arquivo entra nem sai.
- P1: o tipo `MessengerPermission` mora em `server/messengers/abilities.ts` até o P3 criar `shared/messengers.ts`, que passa a ser o dono da lista.
- P1: conexão que caiu ou foi recusada não religa sozinha; o núcleo a fecha e abre outra (P13). Fechada, ela responde `later` a um envio, e o envio que estava sem resposta termina em `unknown`.
- P1: o ponto de busca do canal simulado traz a identidade daquela partida do servidor: depois de reiniciar, um ponto velho não esconde mensagens novas.
- P1: a bateria usa `testing/profiles.ts`, com os três perfis da tabela da spec. O canal simulado do produto usa um perfil próprio, o mais largo.
- P2: além das oito tabelas do plano, `meta` guarda um valor selado que confere a chave. Com a chave de outro servidor, o módulo abriria sem erro e deixaria de reconhecer todo mundo em silêncio.
- P2: a própria tabela recusa texto onde vai valor selado (coluna BLOB em tabela STRICT) e identificador cru onde vai a referência (43 caracteres), e aceita uma só pergunta aberta por conversa.
- P2: `open` devolve bytes, porque segredo de conexão não é sempre texto, e `null` para o que não abre.
- P2: some só o banco e a chave fica: o banco nasce de novo com a mesma chave, porque os vínculos do `identity.db` dependem dela. Some o banco e fica o diário (`-wal`): recusado, porque o SQLite aplicaria o diário velho sobre o arquivo novo.
- P2: até o P7 ninguém abre o banco em execução. Os passos P5 a P13 ainda podem ajustar as tabelas sem versão nova; a partir do P7, mudança de tabela pede versão e conversão, porque o arquivo nunca recomeça vazio.
