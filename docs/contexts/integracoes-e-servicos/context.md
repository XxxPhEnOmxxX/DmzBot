# Integrações e serviços auxiliares

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `integracoes-e-servicos` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Liga o servidor ao mundo externo e aos processos satélites: telefones (companion na rede local, Tailscale ou domínio próprio), apps conectados (Composio com chave própria, e-mail, GitHub, Postiz), computadores remotos (Boat, VPS do usuário, VM local, computadores emprestados), webhooks de entrada e publicação ou compartilhamento. Cada integração possui as próprias credenciais, pareamentos e estado remoto. Os telefones, a VM local, os computadores emprestados e o Tailscale saem pela 2026-12-14-26 (passo 4a).

Fica fora: o formato de conversas, threads e eventos ([Servidor e conversas](../servidor-e-conversas/context.md)); o motor de ferramentas, o cliente MCP e o sandbox de turnos ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI e o shell ([Interface e desktop](../interface-e-desktop/context.md)); deploy, cobrança e diagnóstico geral ([Distribuição e operação](../distribuicao-e-operacao/context.md)). Os serviços do projeto de origem (relay, control plane, broker da Composio, Cloud home, Team Cloud, conector gerido e páginas públicas) foram retirados na mudança 2026-12-09-10: o servidor não os contata e um servidor com modo Cloud configurado (`DMZ_CLOUD_ROLE`) recusa a inicialização. O código de Cloud home e Team Cloud que sobra é morto, sem mudança planejada para retirá-lo.

**Um modo só (em curso).** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), esta área serve só ao servidor da empresa. Saem pela mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md), no passo 4a: o celular inteiro (o companion, `server/phones/`, `phone-*`, as telas e o Android; fica `packages/phone-protocol`), o empréstimo de computador e o MCP emprestado, a VM local, o bot-link, os lugares e a movimentação, a frota, o meetbot, a extensão do Chrome e o Tailscale. Ficam os computadores VPS, os webhooks, os apps conectados e a publicação. **O código ainda existe** até lá, salvo o meetbot e a entrada da extensão do Chrome (`extension-login`, `pair-extension`), que já saíram; os itens abaixo marcam o que sai.

Regra de divisão: o transporte, o pareamento e as credenciais de um computador remoto são daqui; a ferramenta que o agente usa sobre ele (computer-use, MCP do container) é de Provedores e ferramentas.

## Linguagem e invariantes

- **Cloud home e Team Cloud (código morto até a 11):** servidor dedicado a uma pessoa ou compartilhado por membros, provisionado por um Admin externo; o boot os recusa (`server/cloud-home-start.ts`, `server/cloud-team.ts`, `server/routes/cloud-signed.ts`).
- **Boat:** provedor de computadores remotos na nuvem (`server/boat-relay.ts`, `server/boat-sign-in.ts`).
- **Computador VPS:** container gerenciado por bot num Linux do usuário via SSH ([docs/byo-vps.md](../../byo-vps.md), `server/vps-computer.ts`). **VM local:** o mesmo em container local (`server/container-computer.ts`); sai pela 2026-12-14-26 (passo 4a).
- **Computador emprestado:** máquina que empresta pastas, terminal ou tela ao servidor (`server/lent-computers.ts`); sai pela 2026-12-14-26 (passo 4a).
- **Bot-link e lugar:** elo entre este computador e o seu Cloud; o bot remoto tem endereço próprio (`server/bot-link/protocol.ts`); sai pela 2026-12-14-26 (passo 4a).
- **Companion:** sidecar que recebe o telefone na rede local, na tailnet ou em domínio próprio ([companion/README.md](../../../companion/README.md)). Não há relay. Sai pela 2026-12-14-26 (passo 4a), com o celular inteiro.
- **Pareamento:** QR com chave de cifra e credencial de dispositivo (`shared/pairing-link.ts`, contrato de [Identidade e acesso](../identidade-e-acesso/context.md)). Sai com o celular, pela 2026-12-14-26 (passo 4a).
- **Apps conectados:** chave Composio própria da pessoa, sem instalação gerida ([docs/composio.md](../../composio.md)). O conector de rede é `server/network-connectors.ts`.

Invariantes:

- A cifra ponta a ponta do telefone usa Noise com psk derivado da credencial (`companion/src/e2e/README.md`, vetores em `companion/src/e2e/vectors/v1.json`); sai com o companion, pela 2026-12-14-26 (passo 4a).
- Um Cloud home não herda a confiança de loopback, e segredos entram por pipe herdado, não por variável de ambiente (`server/cloud-home-start.ts`, `server/cloud-secrets.ts`).
- A saúde do Cloud carrega só códigos, contagens e booleanos, nunca texto de falha, nome ou URL (`server/cloud-health.ts`).
- Sessões que não são do dono são revogadas a cada boot (`server/cloud-owner.ts`); só o dono usa um computador emprestado (`server/cloud-lending.ts`).
- O refresh do Boat é serializado e o token rotacionado é salvo antes do uso (`server/boat-sign-in.ts`).
- Importar um template do GitHub aceita só https em `raw.githubusercontent.com`, sem redirecionamento e sem token (`server/share-github.ts`).
- Não há repositório da comunidade: publicar um template na comunidade não é oferecido e o servidor não chama o DmzBot Admin (`COMMUNITY_REPOSITORY` em `server/share-publish.ts`). Salvar a pasta, adicionar aos templates do time e publicar no repositório da própria conexão GitHub continuam.

## Dados e segurança

Possuídos, no diretório de dados: dono e sono do Cloud, bot-link, telefones, compartilhamento e empréstimo de computadores, usuários e configurações da Composio, OAuth de MCP remoto e pedidos de criação e remoção de computadores Boat. A instalação de apps conectados fica com permissão 0600, fora de backup e de mudança de máquina.

Credenciais: a senha de e-mail é selada com chave própria em `server/email/store.ts`; no modo servidor cada pessoa tem as próprias caixas em `people-connections/email/<pessoa>/` (`server/email/people.ts`), que servem só a turnos que agem por ela numa conversa privada dela e são apagadas quando ela é desativada (2026-12-17-35); o token do GitHub em `server/github/token.ts`. Crédito de teste e chaves retidas nunca entram em backup ou mudança de máquina (`server/cloud-credit-provider.ts`, `server/cloud-held-keys.ts`). Computadores emprestados guardam só nome, plataforma, capacidades e horários.

Consumidos: `config.json` (alias SSH, backend), bots e rotinas de [Servidor e conversas](../servidor-e-conversas/context.md).

## Contratos e relações

- **Cifra do telefone:** a especificação em `companion/src/e2e/README.md`.
- **Pacote do telefone:** `packages/phone-protocol/src/`, contrato do app de telefone; também hospeda o contrato de eventos de runtime e os frames do stream, possuídos por [Servidor e conversas](../servidor-e-conversas/context.md).
- **Contratos compartilhados:** `shared/phone-jobs.ts`, `shared/phone-apps.ts`, `shared/pairing-link.ts`, `shared/webhooks.ts`, `shared/place-ids.ts`, `shared/cloud-home.ts`, `shared/share-folder.ts`.
- **Webhooks:** `server/webhook-ingress.ts` recebe chamadas externas com idempotência; criados por `server/webhooks.ts` e `server/routes/webhooks.ts`.
- **Rotas assinadas do Admin:** `server/routes/cloud-signed.ts`, além de `server/routes/cloud-send.ts`, `server/routes/cloud-sync.ts` e `server/routes/cloud-connections.ts`.
- **Outras rotas** (`server/routes/`): `bot-link.ts`, `phones.ts`, `phone-screen.ts`, `connectors.ts`, `composio-users.ts`, `email.ts`, `github-sign-in.ts`, `postiz.ts`, `share.ts`, `network-connectors.ts`, `published-pages.ts`, `computers.ts`.
- **Eventos:** não produz eventos de runtime próprios; envia frames de hand-off idempotentes pelo bot-link.

## Operação e implementação

Pontos de entrada:

- `companion/src/index.ts`.
- No servidor, `server/cloud-home-start.ts` só recusa o modo Cloud (código morto até a 11).

Código no servidor:

- Pastas: `server/bot-link/`, `server/cloud-browser/`, `server/email/`, `server/github/`, `server/phones/`, `server/phone-screen/`, `server/postiz/`, `server/pages/`, `server/places/`.
- Prefixos: `server/cloud-*`, `server/boat-*`, `server/vps-*`, `server/container-*`, `server/composio-*`, `server/connector-*`, `server/phone-*`, `server/webhook-*`, `server/share-*`, `server/lent-*`, `server/lending-*`, `server/hosted-*`, `server/network-*`, `server/connection-*` (saúde das conexões), `server/move-*` (mudança de máquina), `server/package-*` (exportar e importar pacotes). O sign-in por e-mail (`server/sign-*`) passou a [Identidade e acesso](../identidade-e-acesso/context.md) pela ADR 0005.

Testes:

- Cerca de 95 arquivos de teste nos satélites.
- Os vetores de cifra do companion validam a cifra.
- Fixture em `scripts/testing/own-home-fixture.ts`.

Dívida conhecida:

- Arquivos grandes: `server/vps-computer.ts` (1.280 linhas) e `server/container-computer.ts` (1.148).
- `server/boat-relay.ts` mantém o dialeto antigo de caixas até nenhum Cloud usá-lo.
- `server/lending-memory.ts` declara riscos abertos de corrida de escrita.
- `packages/phone-protocol` mistura contratos que não são do telefone.
- O prefixo `server/cloud-*` reúne o Cloud home com crédito, diagnóstico e backup do Cloud.

## Trabalho vigente e índices

Mudança 2026-12-12-19: `packages/phone-protocol` tem o catálogo dos 18 IDs (`ipe-catalog.generated.ts`, gerado) e a validação e a compatibilidade em `ipe-avatar.ts`. O campo `avatarId` é opcional nos perfis trocados entre computadores, salas e telefone. Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). O passo 1 é só documentação; as folhas desta área saem no passo 4a.

Nenhuma ADR, spec ou plano próprio deste contexto. Documentos de referência: [docs/team-sharing.md](../../team-sharing.md), [docs/composio.md](../../composio.md).

<!-- unidades: companion/ packages/ server/bot-link/ server/cloud-browser/ server/email/ server/github/ server/phones/ server/phone-screen/ server/postiz/ server/pages/ server/places/ server/cloud-* server/boat-* server/vps-* server/container-* server/composio-* server/connector-* server/phone-* server/webhook-* server/share-* server/lent-* server/lending-* server/hosted-* server/network-* server/connection-* server/move-* server/package-* -->
