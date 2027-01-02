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

## Ordem vigente: Studio 2

Desde 2027-01-02 a ordem de trabalho é a do [roadmap de execução](docs/changes/decisions/2027-01-02-roadmap-de-execucao.md), fases 3 a 8. Quem executa começa pela [passagem](docs/changes/decisions/2027-01-02-passagem-para-a-execucao.md). A execução espera a ordem do usuário.

## Frente de 27/12

O código desta frente está na `main`; das mudanças 91, 94, 95, 96, 98 e 99 faltam só as provas reais. O texto abaixo fica como registro da ordem seguida.

Ordem confirmada pelo usuário em 2026-12-27, no [grilling dos canais](.superpowers/sdd/2026-12-27-84-canais/grilling.md#roadmap), que é a origem e traz os motivos. Servidor e tela andaram em paralelo até 29/12. Os números são os das mudanças `2026-12-27-NN`; o estado de cada uma está no [registro](docs/changes/registro/), por `node scripts/changes.mjs`.

Desde 2026-12-30 a finalização seguiu **uma mudança por vez**, na ordem 87 → 89 → 88 → 90 → 91 → 92 → 85 → 96 → 97 → 98 → 99 → 94 e 95 → correções e estados → fim ([decisão](docs/changes/decisions/2026-12-30-uma-mudanca-por-vez.md)). As fases abaixo ficam como a ordem confirmada em 27/12.

- **Fase 1.** Servidor: 82 (chave de isolamento), depois 81 (demandas). Tela: 85 (leitura única do Studio).
- **Fase 2.** Servidor: 84 (núcleo de canais). Tela: 86 (Studio como página inicial).
- **Fase 3.** Servidor: 94 (Telegram), depois 95 (WhatsApp por QR Code). Tela: 87 (nós que abrem no lugar) e 89 (bot com o mínimo).
- **Fase 4.** Servidor: 96 (grupos) e 97 (bot que escreve primeiro). Tela: 88 (mudanças com consequência) e 90 (pessoas).
- **Fase 5.** Servidor: 98 (WhatsApp oficial) e 99 (gatilhos). Tela: 91 (linguagem natural).
- **Fase 6.** Servidor: 92 (curador de skills). A segunda leva de canais (2026-12-29-11) foi descartada.

**Fora do escopo desde o grilling da 85:** Kinema e a base documental consultável.

Terceira trilha, desde a fase 1: as correções 57 a 77 e a 93. A 78, a 79 e a 80 vieram antes desta ordem, e a 83 foi descartada, absorvida pelo Studio. As mudanças de 28 e 29/12 saíram da execução e não têm fase no roadmap.

O que falta em cada uma e o que espera o quê: [inventário de 29/12](docs/changes/decisions/2026-12-29-inventario-das-abertas.md).

## Como o trabalho segue

A numeração identifica as áreas. A ordem de trabalho é decidida por mudança no [registro](docs/changes/README.md). Cada área tem seu charter em [`docs/contexts/`](docs/contexts/README.md); leia o das áreas que a mudança toca. Para cada mudança, documente a viabilidade e os critérios de aceite e siga a trilha aprovada no [contrato](AGENTS.md).

A decisão de adoção está no [ADR 0001](docs/architecture/decisions/0001-adocao-do-framework.md); a versão vigente do framework, a 1.5.0, no [ADR 0039](docs/architecture/decisions/0039-dev-workflow-1-4-2.md).
