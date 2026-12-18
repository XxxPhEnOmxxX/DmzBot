# ADR 0013 — O OpenMausBot como referência, sem merge do upstream

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-14 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-06 |
| Origem | [grilling da 06](../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/grilling.md), Q10 |
| Complementa | [ADR 0001](0001-adocao-do-framework.md) |

## Contexto e problema

O DmzBot partiu do OpenMausBot 0.1.200 ([ADR 0001](0001-adocao-do-framework.md)) e o repositório ainda tem o remoto `upstream`. Desde então o projeto trocou a identidade (2026-12-09-09), retirou as conexões com os serviços do OpenMausBot (2026-12-09-10), a `enterprise/` (2026-12-10-07) e os idiomas além de `en` e `pt-br` (2026-12-13-01), e criou a identidade e a autorização próprias (2026-12-12-07, 2026-12-12-08, 2026-12-13-04 e 2026-12-13-05). A 2026-12-13-06 retira o código do Cloud, que soma dezenas de milhares de linhas e centenas de pontos no `server/index.ts`. Depois dela, um `git merge` do upstream conflitaria em quase todo arquivo central, e resolver esses conflitos reintroduziria código retirado.

## Decisão

1. O DmzBot não acompanha o OpenMausBot por `git merge`, `rebase` nem `cherry-pick` em lote.
2. O upstream fica como referência: uma correção de lá pode ser lida e trazida à mão, como uma mudança do DmzBot registrada em `docs/changes/README.md`, com a trilha e o teste que ela exige.
3. A atribuição em `third_party/openmausbot/NOTICE` continua.
4. O remoto `upstream` pode continuar configurado para leitura; nenhum fluxo do projeto depende dele.

## Alternativas

- **Continuar acompanhando por merge.** Recusada: depois da 2026-12-13-06 cada merge seria um conflito extenso e traria de volta o código retirado.
- **Retirar o remoto `upstream`.** Recusada por ora: ler o upstream continua útil para achar correções, e o remoto não tem custo.

## Consequências

- As remoções e refatorações deixam de considerar a distância do upstream como custo.
- Correções de segurança do OpenMausBot não chegam sozinhas; trazê-las é trabalho explícito, registrado como mudança.
- Sem efeito em dados, contratos ou contextos.

## Migração e verificação

Não há migração. A decisão se verifica pela ausência de merge do upstream na história da `main` depois da 2026-12-13-06 e pelo registro, em `docs/changes/README.md`, de toda correção trazida de lá.
