# Documentação dos contextos

Este diretório guarda a memória arquitetural de cada contexto (ou módulo, se o projeto não usa DDD). Consulte primeiro [`AGENTS.md`](../../AGENTS.md), [`ROADMAP.md`](../../ROADMAP.md) e o [registro de mudanças](../changes/README.md).

## Protocolo para contexto limpo

1. Leia `AGENTS.md` para conhecer autoridade, limites e processo.
2. Leia `ROADMAP.md` e o registro de mudanças para saber o que está aberto e em andamento.
3. Abra o `context.md` de cada contexto que a mudança toca.
4. Em feature ou remoção, leia as ADRs vigentes, a spec e o plano da mudança.
5. Use o Git como evidência e histórico, não como substituto da documentação atual.

## Estrutura

```text
docs/contexts/{contexto}/
├── context.md
├── decisions/   # ADRs internas
├── specs/       # specs de feature e remoção
└── plans/       # planos de feature e remoção
```

Não crie diretórios vazios. Use os guias em [`_templates/`](_templates/) e remova seções condicionais que não se aplicam. Um contexto novo nasce com ADR aprovada e entra na tabela do roadmap. Na adoção de um projeto existente, o `context.md` de uma área nasce na primeira mudança que a toca.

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

Nenhum ainda; o bootstrap e o roadmap definem os primeiros.
