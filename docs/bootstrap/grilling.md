# Grilling — Adoção do Dev Workflow no DmzBot (2026-12-09)

Pedido do usuário: “Prossiga com o bootstrap”.

A adoção do Dev Workflow 1.0.0 corresponde ao [ADR 0001](../architecture/decisions/0001-adocao-do-framework.md). As recomendações foram aceitas com ajustes de Git, viabilidade e princípios de desenvolvimento.

## Fatos levantados

- Base OpenMausBot 0.1.200 importada em um commit na `main`, sem tags locais.
- Node 24+, pnpm 10.33.0, TypeScript, React, Vite, Electron, SQLite, Vitest e Oxlint. O servidor Node já usa contratos compartilhados, drivers e um barramento de eventos.
- GitHub Actions seleciona jobs por área. O projeto dispõe de fakes de provedores, testes unitários e de integração, verificação com fixture, regras de UI e política de comentários.
- As skills obrigatórias e Impeccable estavam disponíveis. A identidade Git existente difere da identidade confirmada para os commits futuros.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Adoção em projeto existente. |
| Q2 | Fase mudanças a partir da base funcional existente. |
| Q3 | Produto privado e auto-hospedado para uso interno. |
| Q4 | PT-BR nas conversas, nos documentos internos novos e nos commits. Inglês no código e no catálogo-base. |
| Q5 | **Escolha do usuário:** adotar prefixo neutro para branches e contrato aplicável a qualquer agente. Push e publicação exigem pedido explícito. |
| Q6 | Autonomia conservadora, com aprovação de planos e hook opcional de sessão desativado. |
| Q7 | `main`, prefixo `dev/`, autoria Isaque Gonsalves <isaquegonsalves00@gmail.com> e sem coautoria automática. |
| Q8 | Preservar stack e módulos existentes. **Escolha do usuário:** aplicar DDD às fronteiras e Event-Driven Development aos fluxos com eventos. |
| Q9 | Cinco áreas existentes no roadmap como `complete`, com charters sob demanda. |
| Q10 | Checks do projeto e agregador CI. **Escolha do usuário:** avaliar a viabilidade de toda mudança e explicitar critérios de aceite por SDD, com TDD e verificação. |
| Q11 | Fixtures isoladas, dados sintéticos, segredos protegidos e ambiente funcional somente a pedido. |
| Q12 | DESIGN.md e Impeccable para interface. Usar `find-docs` para documentação de bibliotecas. |

## Fora do escopo

Oferta pública, ativação do hook de sessão, mudanças de comportamento no aplicativo e reorganização dos módulos no bootstrap.

## Confirmação

Em 2026-12-09, após o resumo de cenário, fase e decisões, o usuário confirmou: “Confirmo”.
