# Documentação dos contextos

Este diretório guarda a memória arquitetural de cada contexto (ou módulo, se o projeto não usa DDD). Consulte primeiro [`AGENTS.md`](../../AGENTS.md), [`ROADMAP.md`](../../ROADMAP.md) e o [registro de mudanças](../changes/README.md).

## Protocolo para contexto limpo

Carregue por necessidade, sem importar todo o histórico. Use a ordem abaixo e siga [`.harness/retomada.md`](../../.harness/retomada.md).

1. **L0 — contrato.** Leia `AGENTS.md` para conhecer autoridade, limites e processo, e confira o estado por [`.harness/recovery.md`](../../.harness/recovery.md).
2. **L1 — situação.** Leia `ROADMAP.md` e o que está aberto e em andamento (`node scripts/changes.mjs`), o arquivo da mudança em `docs/changes/registro/` e as decisões aplicáveis de `docs/changes/decisions/`, inclusive revogações.
3. **L2 — código atual.** Abra o `context.md` de cada contexto que a mudança toca: fronteiras, dependentes, pontos de entrada e ADRs vigentes. Abra apenas os arquivos e testes necessários.
4. **L3 — execução.** Leia o ledger da mudança, quando existe. Em feature ou remoção, leia as ADRs vigentes, a spec e o plano da mudança. Confira o checkout antes de prosseguir.
5. **L4 — histórico sob demanda.** Relatórios antigos, ADRs substituídas e `docs/history/` só diante de dúvida concreta. Use o Git como evidência e histórico, não como substituto da documentação atual.

## Conferência estrutural

Na raiz, rode `bash .harness/check-context.sh` (no Windows, `powershell -File .harness/check-context.ps1`) depois de alterar registros e antes de entregar. Os dois chamam `node scripts/changes.mjs --check`, a mesma conferência que o job `static` faz em `scripts/changes.test.ts`. Saída 0 indica consistência no que é conferido; saída 1 lista o que corrigir. A validade de aprovações, conteúdo e evidência se confere à parte.

Ela confere o arquivo de cada mudança (id, título, trilha, estado, contexto, resumo, registro, links e âncoras), a tabela histórica (id, linha repetida, trilha e estado), os estados e charters do `ROADMAP.md`, com no máximo um contexto `active`, e o ledger. Feature ou remoção `em andamento` precisa do link do ledger no `Registro`, com os oito campos do [modelo](_templates/ledger.md); um ledger ligado em qualquer outra mudança também é conferido. A regra do ledger vale para id a partir de 2026-12-29 ([ADR 0039](../architecture/decisions/0039-dev-workflow-1-4-2.md)).

## Estrutura

```text
docs/contexts/{contexto}/
├── context.md
├── decisions/   # ADRs internas
├── specs/       # specs de feature e remoção
└── plans/       # planos de feature e remoção
```

Não crie diretórios vazios. Use os guias em [`_templates/`](_templates/) e remova seções condicionais que não se aplicam. Um contexto novo nasce com ADR aprovada e entra na tabela do roadmap. Na adoção do DmzBot, os charters das cinco áreas existentes nasceram juntos, na mudança 2026-12-09-03; o de Identidade e acesso nasceu da ADR 0005, na mudança 2026-12-12-07.

Evidências de feature e remoção ficam no `report.md` da mudança em `.superpowers/sdd/<mudança>/`, ligado pelo charter; correção e ajuste têm o commit como evidência.

## Papéis dos documentos

- `context.md`: fonte do estado atual, fronteiras, contratos e índices. Muda só quando muda o que ele descreve.
- ADR: decisão duradoura e seu raciocínio histórico.
- Spec: design aprovado de uma feature ou remoção; não termina com questões em aberto.
- Plano: sequência executável, arquivos, testes, comandos e efeitos autorizados; não cria arquitetura nova.
- Registro de grilling: perguntas, decisões e confirmação que originam uma spec ou ADR.
- Registro de mudanças: o que está aberto, em andamento, entregue e verificado.
- `ROADMAP.md`: estado dos contextos e ponteiros.

ADR aceita que altere o presente atualiza o charter na mesma mudança. Correção e ajuste não geram spec nem plano em arquivo.

## Nomes e estados

- ADR: `NNNN-kebab-case.md`; estados `proposed`, `accepted`, `superseded` ou `rejected`. Números nunca são reutilizados.
- Spec e plano: `AAAA-MM-DD-kebab-case.md`.
- Artefatos não contêm seções vazias, marcadores incompletos ou alternativas sem decisão.

## Contextos instanciados

| Contexto | Charter |
| --- | --- |
| Servidor e conversas | [servidor-e-conversas/context.md](servidor-e-conversas/context.md) |
| Provedores e ferramentas | [provedores-e-ferramentas/context.md](provedores-e-ferramentas/context.md) |
| Interface e desktop | [interface-e-desktop/context.md](interface-e-desktop/context.md) |
| Integrações e serviços auxiliares | [integracoes-e-servicos/context.md](integracoes-e-servicos/context.md) |
| Distribuição e operação | [distribuicao-e-operacao/context.md](distribuicao-e-operacao/context.md) |
| Identidade e acesso | [identidade-e-acesso/context.md](identidade-e-acesso/context.md) |

Cada charter termina com um comentário `unidades` que lista as pastas e prefixos que a área possui; uma pasta ou prefixo pertence a uma área só.
