# Integrações e serviços auxiliares

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `integracoes-e-servicos` |
| Estado | complete |
| Revisão | 2026-12-09 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Liga o servidor ao mundo externo e aos processos satélites: telefones (companion, relay, push), apps conectados (Composio, e-mail, GitHub, Postiz, Slack hospedado), computadores remotos (Cloud home, Boat, VPS do usuário, VM local, computadores emprestados), webhooks de entrada e publicação ou compartilhamento. Cada integração possui as próprias credenciais, pareamentos e estado remoto.

Fica fora: o formato de conversas, threads e eventos ([Servidor e conversas](../servidor-e-conversas/context.md)); o motor de ferramentas, o cliente MCP e o sandbox de turnos ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI e o shell ([Interface e desktop](../interface-e-desktop/context.md)); deploy, cobrança e diagnóstico geral ([Distribuição e operação](../distribuicao-e-operacao/context.md)). O serviço Admin, que provisiona os Clouds, é externo: este repositório só tem o lado da máquina ([docs/cloud-pro.md](../../cloud-pro.md)).

Regra de divisão: o transporte, o pareamento e as credenciais de um computador remoto são daqui; a ferramenta que o agente usa sobre ele (computer-use, MCP do container) é de Provedores e ferramentas.

## Linguagem e invariantes

- **Cloud home:** servidor sempre ligado, dedicado a uma pessoa, rodando a imagem do Cloud ([docs/cloud-pro.md](../../cloud-pro.md)). **Team Cloud:** Cloud compartilhado por membros (`server/cloud-team.ts`, [docs/team-cloud.md](../../team-cloud.md)).
- **Admin:** serviço externo que provisiona, assina requisições e lê saúde e energia (`server/routes/cloud-signed.ts`).
- **Boat:** provedor de computadores remotos na nuvem (`server/boat-relay.ts`, `server/boat-sign-in.ts`).
- **Computador VPS:** container gerenciado por bot num Linux do usuário via SSH ([docs/byo-vps.md](../../byo-vps.md), `server/vps-computer.ts`). **VM local:** o mesmo em container local (`server/container-computer.ts`).
- **Computador emprestado:** máquina que empresta pastas, terminal ou tela ao servidor (`server/lent-computers.ts`).
- **Bot-link e lugar:** elo entre este computador e o seu Cloud; o bot remoto tem endereço próprio (`server/bot-link/protocol.ts`).
- **Relay:** serviço WebSocket que repassa bytes cifrados do telefone (`relay/src/wire.ts`). **Companion:** sidecar que recebe o telefone na rede local, tailnet ou relay ([companion/README.md](../../../companion/README.md)).
- **Pareamento:** QR com chave de cifra e credencial de dispositivo (`shared/pairing-link.ts`).
- **Apps conectados:** instalação Composio por servidor ([docs/composio.md](../../composio.md)). **Connector:** agente em `connector/` que gere um Cloud adotado; diferente do conector de rede do Team Cloud (`server/network-connectors.ts`).

Invariantes:

- O relay nunca abre o conteúdo: Noise com psk derivado da credencial (`companion/src/e2e/README.md`, vetores em `companion/src/e2e/vectors/v1.json`).
- Um Cloud home não herda a confiança de loopback, e segredos entram por pipe herdado, não por variável de ambiente (`server/cloud-home-start.ts`, `server/cloud-secrets.ts`).
- A saúde do Cloud carrega só códigos, contagens e booleanos, nunca texto de falha, nome ou URL (`server/cloud-health.ts`).
- Sessões que não são do dono são revogadas a cada boot (`server/cloud-owner.ts`); só o dono usa um computador emprestado (`server/cloud-lending.ts`).
- O refresh do Boat é serializado e o token rotacionado é salvo antes do uso (`server/boat-sign-in.ts`).
- Importar um template do GitHub aceita só https em `raw.githubusercontent.com`, sem redirecionamento e sem token (`server/share-github.ts`).
- Não há repositório da comunidade: publicar um template na comunidade não é oferecido e o servidor não chama o MausBot Admin (`COMMUNITY_REPOSITORY` em `server/share-publish.ts`). Salvar a pasta, adicionar aos templates do time e publicar no repositório da própria conexão GitHub continuam.

## Dados e segurança

Possuídos, no diretório de dados: dono e sono do Cloud, bot-link, telefones e dispositivos de push, chave e telefones do relay, compartilhamento e empréstimo de computadores, usuários e configurações da Composio, OAuth de MCP remoto e pedidos de criação e remoção de computadores Boat. A instalação de apps conectados fica com permissão 0600, fora de backup e de mudança de máquina.

Credenciais: a senha de e-mail é selada com chave própria em `server/email/store.ts`; o token do GitHub em `server/github/token.ts`. Crédito de teste e chaves retidas nunca entram em backup ou mudança de máquina (`server/cloud-credit-provider.ts`, `server/cloud-held-keys.ts`). Computadores emprestados guardam só nome, plataforma, capacidades e horários.

Fora do servidor: as bases D1 dos workers em `cloudflare/control-plane/migrations/` (instalações, endpoints do companion, push, relay) e `cloudflare/composio-broker/migrations/` (instalações com token só em hash).

Consumidos: `config.json` (alias SSH, backend), bots e rotinas de [Servidor e conversas](../servidor-e-conversas/context.md).

## Contratos e relações

- **Relay:** `relay/src/wire.ts` (códigos de fechamento e subprotocolo) e a especificação de cifra em `companion/src/e2e/README.md`.
- **Pacote do telefone:** `packages/phone-protocol/src/`, contrato do app de telefone; também hospeda o contrato de eventos de runtime e os frames do stream, possuídos por [Servidor e conversas](../servidor-e-conversas/context.md).
- **Contratos compartilhados:** `shared/phone-jobs.ts`, `shared/phone-apps.ts`, `shared/pairing-link.ts`, `shared/webhooks.ts`, `shared/place-ids.ts`, `shared/cloud-home.ts`, `shared/share-folder.ts`.
- **Webhooks:** `server/webhook-ingress.ts` recebe chamadas externas com idempotência; criados por `server/webhooks.ts` e `server/routes/webhooks.ts`.
- **Rotas assinadas do Admin:** `server/routes/cloud-signed.ts`, além de `server/routes/cloud-send.ts`, `server/routes/cloud-sync.ts` e `server/routes/cloud-connections.ts`.
- **Outras rotas** (`server/routes/`): `bot-link.ts`, `phones.ts`, `phone-push.ts`, `phone-screen.ts`, `connectors.ts`, `composio-users.ts`, `email.ts`, `github-sign-in.ts`, `postiz.ts`, `share.ts`, `network-connectors.ts`, `published-pages.ts`, `hosted-slack.ts`, `computers.ts`.
- **Connector:** `connector/src/protocol.ts` sobre multiplexação yamux.
- **Eventos:** não produz eventos de runtime próprios; envia notificações ao push do telefone (`server/phone-push.ts`) e frames de hand-off idempotentes pelo bot-link.

## Operação e implementação

Pontos de entrada:

- `connector/src/main.ts`, com implementação paralela em Rust em `connector/rust/`.
- `relay/src/main.ts`, também com versão em `relay/rust/`.
- `companion/src/index.ts`.
- Workers: `cloudflare/control-plane/src/index.ts` e `cloudflare/composio-broker/src/index.ts`.
- No servidor, `server/cloud-home-start.ts` supervisiona o Cloud home.

Código no servidor:

- Pastas: `server/bot-link/`, `server/cloud-browser/`, `server/email/`, `server/github/`, `server/phones/`, `server/phone-screen/`, `server/postiz/`, `server/pages/`, `server/places/`, `server/meetings/` (bot em reuniões).
- Prefixos: `server/cloud-*`, `server/boat-*`, `server/vps-*`, `server/container-*`, `server/composio-*`, `server/connector-*`, `server/phone-*`, `server/webhook-*`, `server/share-*`, `server/lent-*`, `server/lending-*`, `server/hosted-*`, `server/network-*`, `server/connection-*` (saúde das conexões), `server/move-*` (mudança de máquina), `server/package-*` (exportar e importar pacotes), `server/sign-*` (sign-in por e-mail e ambiente).

Testes:

- Cerca de 95 arquivos de teste nos satélites.
- `connector/rust-interop.test.ts` e os vetores de cifra validam as versões TypeScript e Rust.
- O ponta a ponta do connector fica em `connector/e2e/run.sh`.
- Fixtures em `scripts/testing/cloud-send-fixture.ts` e `scripts/testing/own-home-fixture.ts`.

Dívida conhecida:

- Arquivos grandes: `server/vps-computer.ts` (1.280 linhas) e `server/container-computer.ts` (1.148).
- `server/boat-relay.ts` mantém o dialeto antigo de caixas até nenhum Cloud usá-lo.
- `server/lending-memory.ts` declara riscos abertos de corrida de escrita.
- `packages/phone-protocol` mistura contratos que não são do telefone.
- O prefixo `server/cloud-*` reúne o Cloud home com crédito, diagnóstico e backup do Cloud.
- O produto aparece com três nomes: OpenMausBot, MausBot e OMB Cloud.

## Trabalho vigente e índices

Nenhuma ADR, spec ou plano próprio deste contexto. Documentos de referência: [docs/phone-relay-server.md](../../phone-relay-server.md), [docs/team-sharing.md](../../team-sharing.md), [docs/composio.md](../../composio.md).

<!-- unidades: cloudflare/ companion/ connector/ relay/ packages/ server/bot-link/ server/cloud-browser/ server/email/ server/github/ server/phones/ server/phone-screen/ server/postiz/ server/pages/ server/places/ server/cloud-* server/boat-* server/vps-* server/container-* server/composio-* server/connector-* server/phone-* server/webhook-* server/share-* server/lent-* server/lending-* server/hosted-* server/network-* server/meetings/ server/connection-* server/move-* server/package-* server/sign-* -->
