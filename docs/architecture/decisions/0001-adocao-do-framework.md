# ADR 0001 — Adoção do framework de desenvolvimento v1.0.0

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): a stack não inclui mais o Electron: não há aplicativo de desktop. O texto original fica onde é história.
>
> **Emendada pela [ADR 0039](0039-dev-workflow-1-4-2.md)** (2026-12-28): a versão do framework passa a ser a 1.4.2. O cenário, a fase, as datas e o hook desativado continuam.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-09 |
| Escopo | plataforma |

## Contexto e problema

O DmzBot é um projeto privado para uso interno e auto-hospedado. A base OpenMausBot 0.1.200 já traz código, testes, contratos de agentes, documentação e CI. O projeto precisa de um processo de mudança que funcione com diferentes agentes e preserve essas convenções.

## Decisão

Adotar o Dev Workflow 1.0.0 no cenário de adoção, fase mudanças. Manter a stack Node 24+, TypeScript, pnpm, SQLite, React, Vite e Electron (o Electron saiu no passo 6 da 2026-12-14-26). Organizar o roadmap em cinco áreas e criar charters na primeira mudança que as tocar. Aplicar DDD aos limites, à linguagem de domínio e às responsabilidades de dados dos módulos existentes. Quando houver eventos, registrar produtores, consumidores, contratos e as condições relevantes de entrega e falha.

Avaliar a viabilidade de cada proposta. Aplicar Specification-Driven Development com critérios observáveis e TDD com falha inicial e verificação após a implementação. Manter a execução em fixture isolada para servidor e conversas, o ambiente funcional sujeito a pedido e alteração autorizada, e a autonomia conservadora com aprovação de planos.

## Alternativas

- **Fase construção.** Considerada para uma primeira versão ainda em preparação. A base funcional existente foi aceita como ponto de partida da fase mudanças.
- **Autonomia delegada.** Considerada para correções e ajustes. Foi escolhida a aprovação de cada plano durante a adoção.
- **Hook de sessão.** Considerado como reforço ao contrato. A adoção usa um contrato compartilhado com o hook opcional desativado.

## Consequências

A aprovação do plano passa a incluir a viabilidade e os critérios de aceite. Mudanças que cruzam áreas ou afetam contratos, dados ou eventos explicam o impacto antes da execução. Os commits autorizados usam a identidade do mantenedor. A fixture e os checks existentes continuam como evidência de verificação.

## Migração e verificação

Conferir o contrato, o roadmap e o registro do grilling. A aprovação dos arquivos libera a atualização do estado. Os charters das áreas já existentes nascem quando a primeira mudança de cada área for tratada. O [registro do bootstrap](../../bootstrap/grilling.md) contém as decisões e a confirmação.
