# Roadmap do DmzBot

Estado em 2026-12-27. Fase **mudanças**.

O DmzBot adapta a base de um projeto de origem ([atribuição](third_party/openmausbot/NOTICE)) como um motor de agentes, com um agente ou vários, que se pluga em qualquer negócio e em qualquer processo, em instalação auto-hospedada. As áreas abaixo já existem na base adotada.

| Ordem | Contexto | Estado | Charter |
| --- | --- | --- | --- |
| 1 | Servidor e conversas | complete | [context.md](docs/contexts/servidor-e-conversas/context.md) |
| 2 | Provedores e ferramentas | complete | [context.md](docs/contexts/provedores-e-ferramentas/context.md) |
| 3 | Interface e desktop | complete | [context.md](docs/contexts/interface-e-desktop/context.md) |
| 4 | Integrações e serviços auxiliares | complete | [context.md](docs/contexts/integracoes-e-servicos/context.md) |
| 5 | Distribuição e operação | complete | [context.md](docs/contexts/distribuicao-e-operacao/context.md) |
| 6 | Identidade e acesso | complete | [context.md](docs/contexts/identidade-e-acesso/context.md) |

## Fronteiras

- **Servidor e conversas** cuida da API, da persistência, das sessões e do estado de conversas.
- **Provedores e ferramentas** cuida dos drivers, da execução de ferramentas e dos contratos com provedores.
- **Interface e desktop** cuida do aplicativo React (a interface web) e da experiência de uso.
- **Integrações e serviços auxiliares** cuida dos conectores, do relay, da integração com telefones e dos serviços auxiliares.
- **Distribuição e operação** cuida de CI, builds, instaladores, atualização e deploy.
- **Identidade e acesso** cuida de pessoas, login, sessões, perfis e permissões, do portão de autorização das rotas e da auditoria de acesso ([ADR 0005](docs/architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md)).

## Como o trabalho segue

A numeração identifica as áreas. A ordem de trabalho é decidida por mudança no [registro](docs/changes/README.md). Cada área tem seu charter em [`docs/contexts/`](docs/contexts/README.md); leia o das áreas que a mudança toca. Para cada mudança, documente a viabilidade e os critérios de aceite e siga a trilha aprovada no [contrato](AGENTS.md).

A decisão de adoção está no [ADR 0001](docs/architecture/decisions/0001-adocao-do-framework.md); a versão vigente do framework, a 1.4.2, no [ADR 0039](docs/architecture/decisions/0039-dev-workflow-1-4-2.md).
