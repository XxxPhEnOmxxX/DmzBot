# Relatório — 2026-12-14-26 Retirar o modo local

Relatório parcial: hoje cobre só o passo 1 (PR 1, documentação). Os passos seguintes acrescentam a ele, uma seção por passo, na mesma ordem do [ledger](ledger.md). O relatório não declara o estado da mudança: ela segue `em andamento` no [registro](../../../docs/changes/README.md) até o passo 7.

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

## Passo 1 — ADRs e charters (PR [#54](https://github.com/XxxPhEnOmxxX/DmzBot/pull/54))

### Resultado

Só documentação; nenhum arquivo de código muda e nada sai do produto neste passo.

- **Tarefa 1.1, emendas (`bd40fc0669`):** as ADRs 0005, 0009, 0010, 0011, 0012 e 0014 ganharam a nota "Emendada pela ADR 0016" logo abaixo do título e a troca só dos trechos que a linha "Emenda" da ADR 0016 lista. Cada troca vem marcada "Emenda de 2026-12-14 (ADR 0016, §…)" e, quando o original dizia o contrário, com "(Antes: …)". As demais menções ao modo local ficam como história, e a nota do topo diz isso.
- **Tarefa 1.2, charters (`bd939d4746`):** os seis charters (Servidor e conversas, Identidade e acesso, Interface e desktop, Distribuição e operação, Integrações e serviços auxiliares, Provedores e ferramentas) dizem que o produto tem um modo só e que o desktop é cliente, e marcam em que passo sai cada item do modo local. Nenhum afirma que o código já saiu. A descrição do shell (ponte, capabilities, `remoteKeys`) não foi tocada: é dos passos 6a e 6b. O `ROADMAP.md` não cita o modo local e não mudou.
- **Tarefa 1.2b (`bb7eed0c10`):** os charters de Servidor e de Identidade deixaram de dizer que a 2026-12-13-05 "fecha" o loopback e a confiança `service`, que ela já fechou no modo servidor (Tarefa 4), e a regra `service` da tabela de rotas virou `turn`.
- **Acertos do Code Review do #10:** este relatório, a linha da mudança no registro (`aberta` para `em andamento`, com o link do PR), as frases velhas do ledger e três ajustes de texto nas ADRs 0005 e 0012 (ver "Desvios").

### Testes e gate

| Comando | Commit | Resultado |
| --- | --- | --- |
| `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2` | `d4df47396b` | 1 arquivo, 6 testes passaram |
| `pnpm lint` | `42b3c14ea1` | exit 0 |
| `pnpm typecheck` | | não rodado: nenhum arquivo de código muda |
| CI do PR #54, [execução 49465261087](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49465261087) | `48c22be844` | verde: 19 jobs passaram, Windows e macOS pulados |

A execução anterior, 49462374546 em `cbf73b12d2`, falhou só no vitest shard 4/8: três testes de `server/bot-link/link.test.ts` estouraram 60 s. A branch não muda código e o arquivo não é tocado desde 2026-12-13; foi classificada como instável de runner. Por decisão do usuário não houve reexecução: o push seguinte (merge da `main` local) rodou a execução inteira de novo e passou.

Conferências de leitura, sem comando de teste: links relativos dos arquivos tocados sem quebra, `git diff --check` limpo e `git grep -niE "modo local|servidor local|loopback|pareamento|embutid" docs/contexts/*/context.md` só com texto da retirada, itens marcados com o passo de saída ou menções que não são do modo local (detalhe no ledger).

### Conferência

Não se aplica: não há interface.

### Desvios

Todos aceitos pelo orquestrador.

1. **Deriva da 05 nos charters, corrigida no passo 1** (`bb7eed0c10`). É divergência herdada da 2026-12-13-05, não da retirada; decidida pelo orquestrador.
2. **Trechos que a ADR 0016 não lista.** A ADR 0012 ainda diz, na abertura da decisão e no item 2.3, "o modo local não muda" e que `SERVICE_ALLOW` e a confiança `service` existem só no modo local. Vale a lista da ADR 0016, e a nota do topo cobre o resto como história.
3. **Formato da nota.** "Nota no topo" é uma citação sob o título, sem linha nova na tabela de campos.
4. **A lista "fica (modo local, 14-26)" do ledger da 2026-12-13-06** não entra: a 13-06 não está na `main`. Entra quando ela mergear, antes do passo em que for preciso (2 ou 4a).
5. **Três ajustes do Code Review do #10, aceitos como opcionais:** ADR 0012 item 2, o gancho do Windows vale "a partir da 2026-12-14-28"; ADR 0005 item 7, a exceção do build não empacotado (`http://localhost` e `http://127.0.0.1`) da ADR 0016 §2.1; ADR 0005, Compatibilidade, "o único modo pela ADR 0016".
6. **Execução marcada pronta antes de trazer a `main`.** Falha de processo minha, corrigida na hora com `git merge main` e um push; o CI acima é o do HEAD que contém a `main` atual.
7. **Um PR com commits da `main` local** que ainda não estavam na `origin/main`, incluindo documentos do orquestrador com caminhos da máquina; limpos pela correção 2026-12-15-02, antes da última execução do CI. O e-mail de autoria que os planos citam é aceito.

### Pendências

- **Risco aberto da caixa.** A recusa de partida da caixa existe (`serverModeBoxRefusal`, em `server/bot-box/server-mode-box.ts`), mas nada fora dos testes a chama; por isso "sandbox obrigatório" ainda não vale na partida. O charter de Identidade mantém o risco de `bots.trust` apontando para a 2026-12-14-28 (Q329).
- **Achado [#turno-com-trust-service](../../../docs/changes/decisions.md#turno-com-trust-service) aberto.** O auth do turno de um bot ainda sai marcado `trust: "service"` em `server/request-auth.ts`. Falha fechado (o turno nunca é dono), e a 2026-12-14-26 o fecha no passo 4a.1; está como risco aberto nos charters de Servidor e de Identidade.
- **Charter de Provedores e ferramentas** não descreve a caixa, o broker nem a política de rede: a Tarefa 22 da 05 passou à 2026-12-14-28 (Q329).
- **Passos seguintes:** 2 (fixture), 3 (migração dos testes), 4a (auth do turno, pastas e folhas), 4b (núcleo: `DMZ_MODE`, loopback, `service`, escopos), 6a (desktop sem servidor), 5 (CLI e `deploy/`), 6b (cliente do desktop) e 7 (interface e documentos). Cada um acrescenta uma seção a este relatório e ao ledger.
