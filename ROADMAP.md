# Roadmap do DmzBot

Estado em 2026-12-09. Fase **mudanças**.

O DmzBot adapta a base do OpenMausBot para uso interno em instalação privada e auto-hospedada. As áreas abaixo já existem na base adotada. Uma oferta pública depende de decisão futura.

| Ordem | Contexto | Estado | Charter |
| --- | --- | --- | --- |
| 1 | Servidor e conversas | complete | Sob demanda |
| 2 | Provedores e ferramentas | complete | Sob demanda |
| 3 | Interface e desktop | complete | Sob demanda |
| 4 | Integrações e serviços auxiliares | complete | Sob demanda |
| 5 | Distribuição e operação | complete | Sob demanda |

## Fronteiras

- **Servidor e conversas** cuida da API, da persistência, das sessões e do estado de conversas.
- **Provedores e ferramentas** cuida dos drivers, da execução de ferramentas e dos contratos com provedores.
- **Interface e desktop** cuida do aplicativo React, da shell Electron e da experiência de uso.
- **Integrações e serviços auxiliares** cuida dos conectores, do relay, da integração com telefones e dos serviços auxiliares.
- **Distribuição e operação** cuida de CI, builds, instaladores, atualização e deploy.

## Como o trabalho segue

A numeração identifica as áreas. A ordem de trabalho é decidida por mudança no [registro](docs/changes/README.md). Na primeira mudança de uma área, crie seu charter em [`docs/contexts/`](docs/contexts/README.md). Para cada mudança, documente a viabilidade e os critérios de aceite e siga a trilha aprovada no [contrato](AGENTS.md).

A decisão de adoção está no [ADR 0001](docs/architecture/decisions/0001-adocao-do-framework.md).
