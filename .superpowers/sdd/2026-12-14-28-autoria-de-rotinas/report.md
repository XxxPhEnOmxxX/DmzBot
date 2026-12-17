# Relatório: PR P0 da 2026-12-14-28

## O que mudou (só no modo servidor)

- Rotina, webhook e evento de app gravam `createdBy`, dado pelo servidor; o do pedido é ignorado. O turno da execução age pelo autor.
- Sem autor, autor inativo, sem `routines.create`/`webhooks.create` ou sem acesso ao bot: o item pausa com `pausedReason` antes de disparar e na mudança de perfil ou pessoa; volta sozinho só para o mesmo autor.
- Mudar o que o item faz ou reativar o pausado exige permissão e edição do bot, e passa a autoria; rotina privada alheia não é assumida. Bot e cartão não reativam.
- Aviso na Caixa de entrada de quem gere bots e do autor (privada: sem nome), grupo "agents" na Auditoria, e "Retomar tudo" deixa de fora o pausado por autoridade.
- A regra fica em `server/host/automation-authority.ts` e `automation-notices.ts`. `server/index.ts` não cresceu.

## Verificação (na VM, só o da mudança)

- E2e novo `server/identity/automation-authorship.e2e.test.ts`: 4/4. Unidade `automation-authority.test.ts` e `automation-notices.test.ts`: verdes. E2e, assumir e "Retomar tudo" foram vistos vermelhos antes da correção; os quatro de disparo, com a checagem desligada depois; os de aviso não têm vermelho anterior à implementação.
- Vizinhos: 796 passaram e 1 falhou em `per-person.e2e.test.ts:760`; sozinho o arquivo deu 44/44. Depois do e2e: `ci-scope` e catraca de tamanho, 229 verdes; autoridade e avisos, 19 verdes.
- Depois da revisão, com a `origin/main` mesclada: os três e2e (autoria, salas, por pessoa) deram 53/53; o caso do acesso foi visto vermelho antes; com ele, autoria e unidade 24/24 e vizinhos 359/359.
- `pnpm typecheck`, `pnpm lint` e `pnpm i18n:check` limpos.
- O e2e novo teve um `ECONNRESET` em `POST /api/bots` na preparação, uma vez; a repetição passou.

## Depois do CI do PR #84

- A autoria quebrou "continuar depois do limite do provedor" (`limit-reset.e2e`, 3 casos, e `limit-handoff.e2e`, 2): os dois rodam em modo servidor desde o 3c, e o pedido ia sem pessoa. Vistos vermelhos na VM e verdes depois da correção, com as unidades novas (vizinhos 612/612).
- Outras execuções do servidor: retornos marcados, esperas, esperas repassadas, rotinas proativas, rotina sem resposta e reunião não são rotinas com autor ou passaram nos testes; a exceção é a "Keep an eye on my day", que nasce pausada (achado E1).

## Não provado

- Tela em navegador (Caixa de entrada, Auditoria, "Retomar tudo").
- Evento de app com o serviço de apps conectados: só unidade.
- Rotina privada no servidor real: só unidade.
- A suíte inteira: fica no GitHub Actions.
