# Registro de execução — uma interface só (2027-01-02-02)

```text
Mudança: 2027-01-02-02
Responsável: exec-02a (T1); src/components/Details.tsx, src/components/Details.dom.test.ts e a chave details.title nos catálogos
Base: 2027-01-02, dev/2027-01-02-02-t1-detalhes, 9c530025a4, sem alterações locais
Autorização: plano aprovado pelo usuário em 2027-01-02 (citação no registro da mudança) e ordem de execução de 2027-01-02; vale para o plano, até o fim do roadmap
Progresso: T1 pronta na branch, à espera da revisão da orquestradora; T2 a T6 não começaram
Evidência: Details.dom.test.ts vermelho sem o componente e depois 6 de 6; lote focado com 97 arquivos e 987 testes verdes; i18n:check, oxlint e tipos dos tocados sem erro. Não rodou: suíte, typecheck e lint inteiros, e2e, conferência visual
Bloqueios: nenhum
Próxima ação: merge da T1; depois da 2027-01-02-20, T2 a T5, com a conferência visual do bloco na primeira tela que o usar
```

[Spec](../../../docs/contexts/interface-e-desktop/specs/2027-01-02-studio-2-uma-interface-so.md), [plano](../../../docs/contexts/interface-e-desktop/plans/2027-01-02-studio-2-uma-interface-so.md), [grilling](../2027-01-02-01-studio-2/grilling.md), [ordem de execução](../../../docs/changes/decisions/2027-01-02-ordem-de-execucao.md). Sem ADR. Impacto visual D3, na mudança inteira.

GitHub: pull request ainda não aberto; quem abre é a sessão orquestradora.

## Marcos

- **2027-01-02, abertura.** Ledger aberto antes do código. A T1 foi adiantada: cria o componente e nenhuma tela passa a usá-lo. As T2 a T5 esperam a 2027-01-02-20.
- **2027-01-02, T1.** `Details.tsx`, o teste e `details.title` (commit 41626794b7). Decisões de detalhe:
  - O conteúdo recolhido fica montado e escondido com `hidden`, como pede a seção 14 do `DESIGN.md`. Tela cujo conteúdo busca dados ao montar precisa considerar isso.
  - `openFor` abre ao passar de falso a verdadeiro; não fecha sozinho nem reabre o que a pessoa fechou.
  - `anchor` vira `data-settings-block`, o nome que a busca das Configurações já procura. Se um bloco de dentro tem o mesmo nome, a tela omite `anchor`, ou a busca para no "Detalhes" e não na linha.
  - "Sem filhos" vale para nulo, falso e texto vazio. Um componente filho que não desenha nada não é percebido: a tela põe a condição fora dele.
