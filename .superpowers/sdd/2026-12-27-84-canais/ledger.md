# Ledger 2026-12-27-84, núcleo do módulo de canais

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) · [Plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-nucleo-do-modulo-de-canais.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../docs/changes/registro/2026-12-27-84.md)

## Passos da exec-84a (P1, P2, P3)

Branch `dev/2026-12-27-84-contrato`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P1 | feito | `server/messengers/{abilities,registry}.test.ts`, `core.guard.test.ts` e `drivers/simulated.test.ts` (módulos ausentes). A bateria foi conferida contra nove defeitos plantados numa cópia do canal simulado: cada um derrubou o teste dele. |
| P2 | feito | `server/messengers/{db,seal}.test.ts` e `server/doctor/checks/secret-modes.test.ts` (módulos ausentes); `server/bot-box/credential-ratchet.test.ts` (a caixa mostrava `messengers-key`, `messengers.db` e o `-wal`); depois, o caso do diário sem banco, que abria sem recusar |
| P3 | feito | `server/identity/messengers.test.ts` (módulo ausente), `db.test.ts` (sem as tabelas, versão 9), `src/identity/audit-text.test.ts` (evento sem frase) e a versão fixada em `bot-operators.test.ts` e `resource-grants.test.ts` |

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
- P3: cada evento novo da auditoria exige frase nos dois catálogos e o nome do canal em `src/identity/audit-text.ts`. O plano não marca o P3 como passo de catálogo; a mexida é só essa.
- P3: a auditoria leva o nome do canal sem o que possa ser telefone (sete dígitos ou mais), porque há quem chame o canal pelo número. Os campos de cadastro nunca vão; a linha só diz que mudaram.
- P3: o módulo recebe do servidor os bots, o bot pessoal de cada pessoa e as permissões que o tipo não cumpre (`judgeWith`). Sem isso, nada se cadastra e nenhuma ligação serve. Quem liga isso, e quem chama `botGone`, é o P7.
- P3: o bot pessoal de alguém não se liga pelo nome a um canal da organização; ele entra só pela ligação “bot pessoal de cada um”. Sem essa recusa, o canal da empresa entregaria a conversa de todos ao bot de uma pessoa.
- P3: aceitar desconhecidos vale só na ligação com um bot em canal da organização. A ligação “bot pessoal de cada um” não tem bot para um desconhecido, e o canal pessoal não atende por mandato.
- P3: quem abre a ligação a desconhecidos ou muda o mandato passa a responder por ela; mudar só as permissões não troca o responsável.
- P3: ligação que servia deixa de servir na leitura, sem escrita, se o bot muda de dono, se o dono do canal pessoal é desativado ou se o bot some.
- P3: bot apagado leva as ligações. O canal que fica sem nenhuma é desligado; o que perde só o padrão segue ligado e espera alguém escolher outro.
- P3: política ilegível no banco vale como “proibir”. Canal desligado pela política não religa sozinho quando ela abre.
- P3: `messenger_people`, `messenger_codes` e `person_email_proofs` nascem sem quem as grave; o P4 e o P5 as usam.

## Passo da exec-84b (P13)

Branch `dev/2026-12-27-84-supervisor`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P13 | feito | `server/messengers/{secrets,pairing,supervisor}.test.ts` e `server/host/messenger-outage.test.ts` (módulos ausentes); `person-inbox.test.ts` (sem `tellOnce` e `over`); `identity/messengers.test.ts` (sem `toTell`); depois, o relógio que ficava armado quando um canal caía junto com a parada do servidor. Dez defeitos plantados em cópias do supervisor derrubaram cada um o seu teste. |

### Decisões dentro do plano

- P13, **correção do plano, decidida pelo Chefe em 2026-12-27:** `server/index.ts` sai do passo, e o P7 liga o supervisor, porque até lá ninguém abre o `messengers.db` em execução. O supervisor entrega cada mensagem com `{ missed }`, verdadeiro quando ela foi escrita antes de a conexão ficar ligada; o P5 junta as marcadas da mesma conversa, e o P7 prova o turno único.
- P13: a tabela `refusals` guarda a recusa do serviço, também aprovada pelo Chefe. Sem ela, reiniciar o servidor religaria sozinho uma conta banida. Só `connect` a apaga.
- P13: `connect` só abre canal já ligado no cadastro. Direito, política e campos que não são segredo são do cadastro, e quem chama (P14) os grava antes. A política que desliga canais, a remoção e o bot apagado pedem `disconnect` de cada canal desligado; se ninguém chamar, a conexão aberta segue até cair.
- P13: credencial nova apaga, de uma vez, a antiga, a sessão, o ponto de busca e a recusa, porque pode ser de outra conta. Ela troca inteira: metade nova com metade antiga é recusada. `connect` sem campo secreto reabre com o que já está guardado.
- P13: sessão encerrada pelo serviço apaga a sessão e o ponto, e deixa o que alguém digitou.
- P13: a espera volta a 1 segundo só depois de um minuto ligado. Sem isso, uma conexão que liga e cai na hora seria reaberta a cada segundo.
- P13: conexão já fechada não alcança mais segredo, ponto nem entrada, para não gravar a sessão velha por cima da credencial nova.
- P13: o log leva só o tipo do erro e o id do canal, porque o texto do erro pode citar um endereço com o token.
- P13: `pairingOf` mostra o passo a quem pode conectar o canal (`mayManage`). O passo fica só em memória e é apagado quando vence.
- P13: os dez minutos contam desde a queda ou desde a abertura, incluído o pareamento que ninguém terminou.
- P13: a recusa depois do aviso de queda gera um aviso novo e encerra o anterior, porque pede outra ação da pessoa.
- P13: “avisa uma vez” vale também depois de reiniciar o servidor e depois de a pessoa marcar o aviso como feito: a linha da caixa guarda de que se trata (`about`) até o canal voltar.
- P13: recebe o aviso quem cadastrou, se ainda pode ver o canal; se não, quem administra canais e o vê. A spec diz “se essa pessoa não está ativa”; quem perdeu a permissão também não poderia agir. De canal pessoal com o dono desativado ninguém é avisado, porque a existência dele é só do dono.
