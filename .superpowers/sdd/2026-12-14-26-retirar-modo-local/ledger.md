# Ledger — 2026-12-14-26 Retirar o modo local

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

Uma seção por passo. Cada passo é um PR, na ordem 1, 2, 3, 4a, 4b, 6a, 5, 6b, 7.

Passo 1: Branch `dev/2026-12-14-26-p1-adrs` · PR: [#54](https://github.com/XxxPhEnOmxxX/DmzBot/pull/54) · CI: [execução 49465261087](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49465261087) verde em `48c22be844` (a anterior, 49462374546 em `cbf73b12d2`, falhou só no vitest shard 4/8, `server/bot-link/link.test.ts`, instável de runner, sem reexecução). Relatório: [report.md](report.md)

## Passo 1 — ADRs e charters (PR 1, só documentação)

Branch `dev/2026-12-14-26-p1-adrs`, worktree `.claude/worktrees/2026-12-14-26-p1-adrs`, saída da `main` local em `bfd394477a` (a 2026-12-13-05 mergeada, PR #50). Correu junto com o passo 2, em outros arquivos. Branch empurrada e PR #54 aberto, pronto, com o label `full-ci`; o merge é do orquestrador.

| Tarefa | Estado | Commit |
| --- | --- | --- |
| 1.1 emendas das ADRs | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bd40fc0669` |
| 1.2 charters | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bd939d4746` |
| 1.2b charters sem o que a 05 já fechou | feita; revisada pelo orquestrador e pelo Code Review do #10 (conforme) | `bb7eed0c10` |
| 1.3 acertos do Code Review do #10 | feita; volta ao #10, só no que mudou | o commit que traz este texto |

**Code Review do #10 no PR #54: reprovado por dois requisitos de entrega; o conteúdo das ADRs e dos charters estava conforme.** (1) faltava o relatório do passo 1: criado em [report.md](report.md), no modelo de `docs/contexts/_templates/report.md`. (2) a linha da 2026-12-14-26 em `docs/changes/README.md` estava `aberta`: passou a `em andamento`, com o link do PR. Também corrigi aqui as frases velhas (“Sem push, sem PR”, “aguarda revisão do orquestrador”). Três ajustes opcionais, aceitos, entraram nas ADRs: 0012 item 2 (o gancho do Windows vale “a partir da 2026-12-14-28”), 0005 item 7 (a exceção `http://localhost` e `http://127.0.0.1` em build não empacotado, ADR 0016 §2.1) e 0005 Compatibilidade (“o único modo pela ADR 0016”).

### O que saiu

Nada: o passo 1 não remove arquivo nem código. `git ls-files` não muda.

### Tarefa 1.1 — o que mudou

Em cada ADR, uma nota “Emendada pela ADR 0016” logo abaixo do título, e a troca só dos trechos que a ADR 0016 lista no campo “Emenda”. O texto trocado fica marcado com “Emenda de 2026-12-14 (ADR 0016, §…)” e, quando o original dizia o contrário, com “(Antes: …)”. As demais menções ao modo local ficam como história, e a nota do topo diz isso.

| ADR | Trecho emendado | Passa a dizer |
| --- | --- | --- |
| 0005 | item 1.7 (“cujo código fica intacto até uma remoção futura”) | o código do servidor embutido sai pela 14-26; o desktop é só cliente (§2.1) |
| 0005 | “Migração e verificação”, Compatibilidade (“o modo local do desktop e a `PairPage` continuam funcionando”) | saem pela 14-26 (§1.3); o modo servidor é o único (§1.1) |
| 0009 | item 3 (o que a release leva) | o instalador do Windows é só cliente, sem servidor, motor de navegador, `cloudflared`, CUA nem Speech (§2.5) |
| 0010 | item 1.5 (“o modo local não muda”) | não há modo local; `requiredScope()`, os escopos e `service` saem; `may()` responde só pela pessoa (§1.2) |
| 0010 | item 2 (Compatibilidade com as checagens de admin) | a lista chega a zero e a catraca `admin-scope-ratchet` sai no passo 4b.4 |
| 0011 | “Vale só no modo servidor… O modo local não muda” | não há modo local; `DMZ_MODE` sai com a 14-26 (§1.1) |
| 0012 | §3.2 (“o app local continua funcionando em todos eles”) | não há app local; o desktop é só cliente; no Windows o desenvolvimento usa o gancho de build de teste do §3.4 |
| 0014 | “O modo local continua com os departamentos de hoje” | não há modo local; os departamentos saem com a 2026-12-13-11, não com a 14-26 (§1.5) |

### Tarefa 1.2 — o que mudou

Os seis charters ganharam um parágrafo “Um modo só (em curso)” na fronteira, a data de revisão de 2026-12-15, a marca “sai pela 2026-12-14-26 (passo N)” nos itens do modo local que ainda descrevem código existente, e uma entrada da mudança em “Trabalho vigente”. Nenhum charter afirma que o código já saiu: onde ele ainda existe, o texto diz “ainda existe até o passo N”.

| Charter | Marcas principais |
| --- | --- |
| Servidor e conversas | `DMZ_MODE`, loopback, `service`, escopos e atalho do CLI saem nos passos 4a e 4b; `PER_PERSON` vira constante no 4b; lugares, frota, bot-link, backup do workspace e empréstimo saem no 4a; departamentos ficam (2026-12-13-11) |
| Identidade e acesso | pareamento, sessões locais, login por código antigo, lista de e-mails, extensão do Chrome e `cli-pairing` no 4a (e 5); loopback, `service`, `requiredScope`, escopos, `ownerOrAdmin` e `admin-scope-ratchet` no 4b (4b.4); `workspace-backup*` no 4a.3 |
| Interface e desktop | desktop vira cliente (só `https:`, uma sessão por servidor, instalador do Windows único); servidor embutido, lease, rail, lugares, CUA, voz e companion saem no 6a; cliente no 6b; sobra no 7. **A descrição do shell (ponte, capabilities, `remoteKeys`) não foi tocada** |
| Distribuição e operação | Podman, `deploy/local/`, `compose.yaml` da raiz, pacote npm e workflows de macOS e Linux saem nos passos 5 e 6a; comandos do CLI, frota e backup do workspace saem nos passos 4a e 5; o instalador do Windows é só cliente (ADR 0009 emendada) |
| Integrações e serviços auxiliares | celular inteiro (fica `packages/phone-protocol`), empréstimo e MCP emprestado, VM local, bot-link, lugares, frota, meetbot, extensão e Tailscale saem no 4a; ficam VPS, webhooks, apps conectados e publicação |
| Provedores e ferramentas | `local-computer` e a injeção nos drivers, CUA do desktop, voz e ditado locais, empréstimo e MCP emprestado saem no 4a; `server/computer-*`, VPS e `server/browser/desktop/` ficam |

O `ROADMAP.md` não cita o modo local (só “integração com telefones”, na fronteira de Integrações) e não foi alterado.

### Vermelhos vistos

Nenhum: o passo 1 é só documentação, sem comportamento novo (plano, “TDD: vale onde há comportamento novo ou mudado”).

### Verdes

- `git diff --check`: limpo nos dois commits.
- Links relativos dos 12 arquivos tocados: nenhum quebrado (script de leitura, fora do repositório).
- Conferência da Tarefa 1.2, `git grep -niE "modo local|servidor local|loopback|pareamento|embutid" docs/contexts/*/context.md`: 32 linhas (Distribuição 1, Identidade 17, Integrações 5, Interface 4, Provedores 1, Servidor 4), todas em uma destas classes. (a) texto novo que declara a retirada em curso; (b) item que ainda descreve código existente, agora com a marca “sai pela 14-26 (passo N)”; (c) “embutida”, falso positivo de fonte tipográfica (Interface:45); (d) o pareamento de um computador remoto (Integrações:20) e o loopback do Cloud home (Integrações:36), que não são do modo local; (e) a invariante “um navegador nunca recebe confiança de loopback” (Identidade:68) e os dois riscos abertos de loopback e `service` (Servidor:74, Identidade:97), descritos abaixo em “Desvios e dúvidas”, item 1.
- `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2`, em `d4df47396b` (vaga liberada pelo orquestrador): 1 arquivo, 6 testes passaram, 23 s. Vaga devolvida ao fim do comando.
- `pnpm lint`, em `42b3c14ea1` (depois do merge da `main` local, `acf2a377d2`): exit 0.
- `pnpm typecheck`: não rodado, nenhum arquivo de código muda.

### Equivalente no modo servidor de cada invariante cujo teste saiu (Q318)

Não se aplica ao passo 1: nenhum teste sai.

### Lista “fica (modo local, 14-26)” do ledger da 2026-12-13-06

A 13-06 não está na `main`: o ledger dela ainda não pode ser a fonte. Entra neste ledger quando ela mergear, antes da primeira tarefa do passo em que for preciso (2 ou 4a). O passo 1 não toca código.

### Desvios e dúvidas

1. **Divergência documental herdada da 05, corrigida no passo 1 por decisão do orquestrador (`bb7eed0c10`).** Conferida no código da `main`, não no plano: `resolveLoopbackTrust` devolve `none` no modo servidor, a tabela de rotas tem a regra `turn` e nenhuma regra `service`. Corrigidos: os Riscos abertos de Servidor e de Identidade (o loopback e `service` já não valem no modo servidor), a regra `service` da tabela de rotas de Identidade (vira `turn`) e o texto do risco de `bots.trust`. Fica aberto, como risco, o achado `#turno-com-trust-service` (o auth do turno ainda sai com `trust: "service"` em `request-auth.ts`), que fecha no passo 4a.1. **Não** corrigi, por não estar fechado no código: o sandbox obrigatório. `serverModeBoxRefusal` existe em `server/bot-box/server-mode-box.ts`, mas nada fora dos testes o chama; por isso o risco de `bots.trust` ficou, apontando para a 14-28. O charter de Provedores não foi tocado (caixa, broker e rede: Tarefa 22 da 05, passou à 14-28, Q329). Texto original desta dúvida:
    Dois riscos abertos ainda dizem que “a 2026-12-13-05 fecha” o loopback e a confiança `service` (Servidor e conversas, “Riscos abertos”; Identidade e acesso, “Riscos abertos”), e o charter de Identidade ainda lista a regra `service` na tabela de rotas. A 05 reduzida entregou a Tarefa 4 (fim da confiança `service` e do loopback no modo servidor) e a regra `turn`; os charters dela (Tarefa 22) passaram à 2026-12-14-28 (Q329). O charter de Provedores e ferramentas também não menciona a caixa, o broker nem a rede dos agentes. **Deixei como estava**: é divergência da 05, não da retirada do modo local, e consertar mexeria no que a 14-28 documenta. Decisão do orquestrador: manter até a 14-28, ou corrigir essas linhas agora.
2. **Trechos não listados pela ADR 0016.** A ADR 0012 ainda diz, na abertura da decisão e no item 2.3, “o modo local não muda” e “`SERVICE_ALLOW` e a confiança `service` existem só no modo local”. A ADR 0016 só lista o §3.2 da 0012. Respeitei a lista; a nota do topo da 0012 diz que as demais menções descrevem o que valia antes.
3. **Formato da nota.** O plano pede “uma nota no topo”. Usei uma citação logo abaixo do título (antes da tabela de campos), sem criar linha nova na tabela, que nas ADRs 0004, 0006 e 0011 já registra emendas posteriores com outro formato.
4. **Este ledger num terceiro commit.** O plano prevê dois commits; o ledger vai em `docs(plataforma): ledger do passo 1 (2026-12-14-26)`, separado, para o orquestrador soltar ou juntar.
