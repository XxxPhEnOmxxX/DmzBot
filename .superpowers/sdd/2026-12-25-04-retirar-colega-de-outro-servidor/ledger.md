# Ledger — 2026-12-25-04

## Retirada (2026-12-25)

- Vermelho antes: os três casos novos (`server/no-other-instance.e2e.test.ts`, `scripts/testing/no-other-instance-ratchet.test.ts`): colega semeado aparecia em `list_bots`, `GET /api/remote-teammates` respondia 200 e 19 arquivos nomeavam a função.
- Saíram: cadastro, rota, repasse, tela e textos do colega de outro servidor; a ponta `external` das ligações, `managesExternals` e o `mayAsk` de tipo `external`.
- Sem uso provado antes de tirar: `withTargetsHere` e o tipo `CoordinateResult` só eram usados em produção pelo repasse (`git grep`); `foldName` e `isIdStart` deixaram de ser exportados. `eventTurn` **fica**: `server/index.ts` ainda o usa ao repetir uma conversa. O plano supunha que podia sair.
- `grants` deixou de receber a ponta de quem pede: só a regra da ponta de fora a usava.
- `server/no-other-instance.e2e.test.ts` entrou em `RENDERER_TESTS_ELSEWHERE` (`scripts/ci-scope.mjs`), pedido pela guarda.
- Ficam: API do bot, runtime externo, o `CHECK` de `identity.db` que aceita `external` (tirar seria migração) e os arquivos de cadastro no disco, sem leitura.

## Na `main`

- Retirada: #457.
- Correção: a recusa de ligação diz que outra instalação não se liga (2026-12-26, #666).
- Ajuste: o modelo lê que outro servidor não se liga sem precisar chamar a ferramenta (2026-12-26, #709).
