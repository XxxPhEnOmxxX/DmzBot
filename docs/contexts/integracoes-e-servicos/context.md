# Integrações e serviços auxiliares

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `integracoes-e-servicos` |
| Estado | complete |
| Revisão | 2026-12-30 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Liga o servidor ao mundo externo e aos processos satélites: apps conectados (Composio com chave própria, e-mail, GitHub, Postiz), computadores remotos (Boat e VPS do usuário), webhooks de entrada e publicação ou compartilhamento. Cada integração possui as próprias credenciais e estado remoto. Telefones, companion, VM local, computadores emprestados, bot-link e Tailscale saíram do servidor pela 2026-12-14-26.

Fica fora: o formato de conversas, threads e eventos ([Servidor e conversas](../servidor-e-conversas/context.md)); o motor de ferramentas, o cliente MCP e o sandbox de turnos ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI ([Interface e desktop](../interface-e-desktop/context.md)); deploy, cobrança e diagnóstico geral ([Distribuição e operação](../distribuicao-e-operacao/context.md)). Os serviços do projeto de origem (relay, control plane, broker da Composio, Cloud home, Team Cloud, conector gerido e páginas públicas) foram retirados na mudança 2026-12-09-10: o servidor não os contata e um servidor com modo Cloud configurado (`DMZ_CLOUD_ROLE`) recusa a inicialização (`server/retired-modes.ts`). Sobra código de Team Cloud (`server/cloud-team*.ts`, `server/cloud-lending.ts`) sem uso previsto, sem mudança planejada para retirá-lo.

**Um modo só.** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), esta área serve só ao servidor da empresa. Pela mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) já saíram do servidor o celular pareado (o companion, `server/phones/`, `server/phone-screen/`), o bot-link, o meetbot e a entrada da extensão do Chrome. Ficam os computadores VPS e Boat, os webhooks, os apps conectados e a publicação. Restam rastros do celular e dos lugares na interface (`src/components/PhoneSetupFlow.tsx`, `src/lib/phones.ts`, `src/lib/place-chat.ts`) e contratos em `shared/` e `packages/phone-protocol`; saem no passo 7.

Regra de divisão: o transporte, o pareamento e as credenciais de um computador remoto são daqui; a ferramenta que o agente usa sobre ele (computer-use, MCP do container) é de Provedores e ferramentas.

## Linguagem e invariantes

- **Cloud home e Team Cloud (código morto):** servidor dedicado a uma pessoa ou compartilhado por membros, provisionado por um Admin externo; o boot recusa a configuração (`server/retired-modes.ts`). O que sobra é `server/cloud-team.ts`, `server/cloud-lending.ts` e `server/cloud-secrets.ts`.
- **Boat:** provedor de computadores remotos na nuvem (`server/boat-relay.ts`, `server/boat-sign-in.ts`).
- **Computador de um bot:** sem a conexão `computer` (própria ou do grupo), nenhuma pessoa o cria, acorda, abre nem reinicia: as rotas respondem 409 e o visor VPS aberto se fecha; dormir e apagar seguem (2026-12-27-89).
- **Computador VPS:** container gerenciado por bot num Linux do usuário via SSH ([docs/byo-vps.md](../../byo-vps.md), `server/vps-computer.ts`). A imagem do container de computador é descrita em `server/container-computer.ts`.
- **Pareamento (a sair):** o contrato do QR do celular continua em `shared/pairing-link.ts`, lido só por `src/lib/companion-pairing.ts` e `src/components/PhoneSetupFlow.tsx`; não há mais servidor, companion ou telefone do outro lado. Sai no passo 7.
- **Páginas publicadas:** a página que o bot publica é só da pessoa que a publicou (quem pediu no turno, o autor da automação ou quem clicou em Compartilhar): fica no próprio servidor, e só o login dessa pessoa a abre, pede o link de uso único ou a tira do ar; os demais recebem 404. Um bot só alcança páginas dele e dessa mesma pessoa (`server/pages/publisher.ts`, `server/routes/published-pages.ts`). Quem edita o bot ainda a tira do ar pela tela de apps publicados, que não lhe mostra o link.
- **Link público de página:** `/p/<endereço de 128 bits>/` serve sem sessão uma cópia congelada da página, só leitura, com a chave da organização ligada ([ADR 0026](../../architecture/decisions/0026-link-publico-de-paginas.md), `server/pages/public-links.ts`). Só o criam e renovam a confirmação da pessoa, pela sessão de navegador, ou a automação cujo mandato nomeie aquela página (`server/pages/mandate-publish.ts`); o bot só pede e nunca recebe o endereço. Turno sem pessoa e sem mandato não publica nem renova. Link tirado ou vencido não é recriado por automação. O endereço não vai para log, Auditoria nem atividade. Dar o mandato de uma página pela tela e pela conversa ainda falta (2026-12-21-03). A permissão por página é dada pelo responsável no passo do mandato, ou proposta pelo agente na conversa e confirmada por ele num cartão; o que espera aprovação aparece em Automações com os arquivos da cópia.
- **Quem liga apps e servidores MCP de um bot (2026-12-28-04):** quem edita o bot desliga e restringe; ligar ou ampliar pede `connectors.manage`. O DmzBot pessoal fica fora, dentro do que o padrão do administrador deixou. O exame é `heldToFloor` (`server/host/bot-floor.ts`), chamado pela rota do bot, que também serve o pedido em conversa, e pelo Studio. Na criação vale o mesmo: o padrão do administrador para apps e servidores só é posto de lado por quem tem `connectors.manage` (`server/new-bot-start.ts`), e `GET /api/new-bot` diz antes com o que o bot nasceria.
- **Grupo de mensageiro** (2026-12-27-96, [spec](specs/2026-12-27-canais-em-grupo.md)): conversa de grupo do WhatsApp ou do Telegram; não é a equipe de bots nem o setor. Entra como *pendente* e só quem pode mudar o canal o autoriza, com modo, bots, conexões marcadas e quem responde por ele (`server/identity/messenger-groups.ts`, `server/messengers/group-operations.ts`). Modos: *Chamado* (responde a quem o chama), *Acompanha* (lê tudo em lotes) e *Atua* (também fala por iniciativa). O produto oferece só o Chamado: os outros dois estão escritos e recusados por `WHOLE_READS` (`shared/messengers.ts`), e um grupo que tinha um deles gravado passa a Chamado. Quem responde pelo setor e não muda o canal vê os grupos sem botões (nome, estado, modo, bot, quem responde).
- **Apps conectados:** chave Composio própria da pessoa, sem instalação gerida ([docs/composio.md](../../composio.md)). O conector de rede é `server/network-connectors.ts`.

Invariantes:

- De grupo que ninguém autorizou, texto, nome e telefone de quem escreveu não são gravados nem vão ao log; fica uma linha com o id oculto e o nome do grupo selados (`group-intake.ts`).
- Todo turno de grupo é confinado, também o de quem vinculou a conta: sem comando, arquivo, busca nem navegador (`server/host/messenger-group-turn.ts`, `messenger-group-fence.ts`). Motor que não confina, o Codex e o Claude que herda a configuração da máquina ficam fora de grupos. Provado com motores falsos e, no Claude, com o motor real sobre o canal simulado (2026-12-31); Telegram e WhatsApp reais não foram provados.
- Num grupo, o bot só usa uma conexão marcada para quem está vinculado e pode usar o bot, com a credencial do próprio bot; toda ação espera o sim dessa pessoa fora do grupo (`messenger-group-call.ts`, `messenger-group-asks.ts`). Cada bot tem uma conversa própria por grupo.
- O que se guarda de um grupo vale 30 dias (`server/host/messenger-group-expiry.ts`); as anotações ficam, e o nome de quem é de fora e não escreve há 30 dias é apagado. “Apagar grupo” tira o bot e apaga conversas, anotações, membros, fila, decisão e nome; com o canal desconectado, apaga o local e sai ao reconectar. Tirar ou recusar com o canal desconectado também anota a saída, e autorizar de novo antes de ela ser pedida a cancela. Ficam os avisos já entregues, a auditoria e as cópias de segurança.
- O que quem escreveu apaga depois de o bot ler sai da linha (e da citação em outra), e a sessão é relida (`messengers/group-blocks.ts`, `host/messenger-group-cut.ts`); respostas e anotações do bot ficam, e o histórico do motor, por até 30 dias. O Telegram não avisa exclusão.
- O endereço público do DmzBot escrito pelo bot num grupo sai trocado por um texto fixo; o que um operador escreve sai como está.
- Num grupo em Atua, chamar o bot e escrever uma frase de parar pausa a iniciativa sem depender do modelo; retomar é na web.
- Segredos do modo Cloud entram por pipe herdado, não por variável de ambiente (`server/cloud-secrets.ts`).
- Só o dono usa um computador emprestado, no código de Team Cloud que resta (`server/cloud-lending.ts`).
- Mensagem de um canal de conversa só é dada como recebida depois de gravada, e só é esquecida junto com o que o servidor responde a ela. O servidor morto em qualquer escrita não perde mensagem nem dá um segundo turno; a resposta pode sair repetida, uma vez, só no serviço que não reconhece o reenvio (`server/messengers/crash.test.ts`).
- As mensagens de uma mesma conversa são entregues uma de cada vez e em ordem: `intake.ts` mantém um só laço por conversa, e ele só passa à mensagem seguinte depois que a anterior foi entregue. O teste é “is kept in one conversation, and one that is stuck holds no other”, em `server/messengers/intake.test.ts`. Conversas diferentes começam uma de cada vez, sem esperar o fim da anterior, para o servidor continuar atendendo o resto. **Custo conhecido:** numa rajada de 20 contatos, sem a porta de memória, a última resposta passou de 25 para 33 s, e o maior silêncio do servidor caiu de 10,9 para 2,1 s. É indicação, de uma rodada de cada com a VM carregada, e não alvo.
- Nada sai por um canal de conversa sem passar por `server/messengers/outbox.ts` e, na hora de enviar, por `gate.ts`. Quem pediu para parar (por escrito, pela ferramenta do bot ou, no Telegram, bloqueando o bot) não recebe o que o bot inicia, e o bloqueio fica mesmo com o contato apagado.
- O refresh do Boat é serializado e o token rotacionado é salvo antes do uso (`server/boat-sign-in.ts`).
- O que entra por app conectado, e-mail, arquivo anexado e evento marca a conversa como "leu conteúdo de fora", e o resultado entregue pelo servidor vai marcado como dado (`server/turn-taint.ts`, `server/records-block.ts`, [ADR 0022](../../architecture/decisions/0022-conteudo-de-fora.md)).
- Importar um template do GitHub aceita só https em `raw.githubusercontent.com`, sem redirecionamento e sem token (`server/share-github.ts`).
- Não há repositório da comunidade: publicar um template na comunidade não é oferecido e o servidor não chama o DmzBot Admin (`COMMUNITY_REPOSITORY` em `server/share-publish.ts`). Salvar a pasta, adicionar aos templates do time e publicar no repositório da própria conexão GitHub continuam.

## Dados e segurança

Possuídos, no diretório de dados: links públicos (`public-links.json`, modo 0600) e suas cópias confirmadas e em espera (`public-pages/`, `public-pages-pending/`), compartilhamento, usuários e configurações da Composio, OAuth de MCP remoto e pedidos de criação e remoção de computadores Boat. A instalação de apps conectados fica com permissão 0600, fora de backup e de mudança de máquina.

Credenciais: a senha de e-mail é selada com chave própria em `server/email/store.ts`; cada pessoa tem as próprias caixas em `people-connections/email/<pessoa>/` (`server/email/people.ts`), que servem só a turnos que agem por ela numa conversa privada dela e são apagadas quando ela é desativada (2026-12-17-35); o token do GitHub em `server/github/token.ts`.

Consumidos: `config.json` (alias SSH, backend), bots e rotinas de [Servidor e conversas](../servidor-e-conversas/context.md).

## Contratos e relações

- **Pacote compartilhado:** `packages/phone-protocol/src/` hospeda o contrato de eventos de runtime e os frames do stream, possuídos por [Servidor e conversas](../servidor-e-conversas/context.md); o nome é herança do celular.
- **Contratos compartilhados:** `shared/webhooks.ts`, `shared/share-folder.ts`, `shared/cloud-home.ts`; a sair, `shared/phone-apps.ts`, `shared/pairing-link.ts` e `shared/place-ids.ts`.
- **Webhooks:** `server/webhook-ingress.ts` recebe chamadas externas com idempotência; criados por `server/webhooks.ts` e `server/routes/webhooks.ts`. No webhook que posta em conversa ou sala, a mensagem guarda a identidade da entrega (`sendId`), e o reenvio depois de uma queda a encontra em vez de postar de novo, por sete dias (`server/host/webhook-post.ts`, 2026-12-27-44).
- **Canais de entrada:** `server/host/event-channel-host.ts` abre o banco e monta o endereço `/hooks/ch_…` e as rotas `/api/event-channels` (`server/routes/event-channels.ts`); o canal sai e entra como arquivo em `/file` (`server/event-channels/transfer.ts`); quem vê e muda cada canal, da organização ou de um grupo (ADR 0014), está em `server/host/event-channel-view.ts`. Ligado, o canal acorda o bot de cada vaga na conversa do assunto; numa vaga com vários bots ou uma equipe, `server/event-channels/assign.ts` dá cada assunto a um só; o de sondagem consulta o sistema por `server/host/event-channel-poll.ts`, como o bot da vaga `as`, e alcança um endereço interno só se o administrador o liberou para sondagem ([spec](specs/2026-12-22-canal-de-entrada.md)). O bot acordado, um turno que falhou e uma pergunta sem resposta também entram no fluxo, por `server/event-channels/emit.ts`; o formato do que o canal ignora fica em `ignored.ts` (2026-12-24-15).
- **Linha do assunto** ([ADR 0034](../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md), 2026-12-27-82): o nó de assunto (`server/event-channels/registry/nodes/subject.ts`) diz do que trata a linha (`about`: `item`, `contact` ou `group`), se a memória dela continua (`memory`), o tipo que aparece no quadro (`label`, escrito na configuração e nunca tirado do evento) e o que fazer com o que chega enquanto ela trabalha (`onBusy`). A linha e o que se faz nela são de [Servidor e conversas](../servidor-e-conversas/context.md).
- **Assunto ocupado:** só com `features.singleLine` ligada, `onBusy: answer` (o padrão) responde ao aviso numa sessão curta ao lado da que trabalha. Essa sessão pode orientar a outra com `line_act` quando o mandato do canal deixa gravar; sem ele, o prompt não ensina a orientar e a chamada é recusada. Com `wait`, ou com a chave desligada, o aviso espera a vez. O aviso que ficou sem vaga e volta à fila não segura a sessão aberta: se ela encerrou nesse meio-tempo, ele abre a seguinte da mesma linha (`server/host/event-channel-beside.ts`, `server/work-lines/busy-line.ts`).
- **Prazo das conversas paradas:** 168 horas por padrão, de 1 a 8.760 ou nunca (`shared/idle-hours.ts`). No canal de entrada é o `idleHours` do nó de assunto; no canal de mensagem, o da ligação com cada bot, mudado no nó do canal no Studio (2026-12-27-87). Com `features.singleLine` ligada, os dois usam a mesma regra do que mantém uma sessão aberta (`server/host/line-idle.ts`): o canal de entrada cuida das conversas que tem abertas, e a varredura das linhas, das outras. Com a chave desligada, o assunto encerra só pelo tempo sem eventos, e nada mais encerra por prazo.
- **Canais de conversa** (2026-12-27-84, [ADR 0035](../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md)): por onde as pessoas falam com os bots num mensageiro. Conectar, desconectar, convidar, bloquear, apagar contato e a conversa de teste são de `/api/messengers` (`server/routes/messengers.ts`); criar, ligar bots e remover são operações do Studio (`server/messengers/operations.ts`). Só a sessão de uma pessoa chega ali: nenhuma ferramenta de bot lê ou muda canal. O canal de entrada, do item anterior, é outra coisa: recebe eventos de sistemas.
- **Recurso retirado:** perder a liberação de um recurso da empresa grava um evento `resource-revoked` em cada automação dos bots atingidos, sem disparar turno (`server/host/resource-revoked-news.ts`), e o canal que precisava dele mostra a pendência ([ADR 0025](../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md)).
- **Rotas de computadores:** `server/routes/computers.ts`, `server/routes/bot-computers.ts` e `server/routes/cloud-computer-recovery.ts`.
- **Outras rotas** (`server/routes/`): `connectors.ts`, `composio-users.ts`, `email.ts`, `event-channels.ts`, `github-sign-in.ts`, `postiz.ts`, `share.ts`, `network-connectors.ts`, `published-pages.ts`, `public-links.ts`, `webhooks.ts`.
- **Eventos:** não produz eventos de runtime próprios.

## Operação e implementação

Pontos de entrada:

- No servidor, `server/retired-modes.ts` só recusa o modo Cloud.

Código no servidor:

- Pastas: `server/email/`, `server/github/`, `server/postiz/`, `server/pages/`, `server/messengers/`, `packages/phone-protocol/`.
- `server/messengers/` (módulo de canais de conversa, [ADR 0035](../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), em construção na 2026-12-27-84): o contrato de uma conexão (`driver.ts`, `abilities.ts`), o registro (`registry.ts`), o canal simulado (`drivers/simulated.ts`) e a bateria que toda conexão cumpre (`testing/contract.ts`). O banco é `messengers.db` (`db.ts`), com a chave em `messengers-key` (`seal.ts`): identificadores viram referência com chave, e conteúdo, nomes e credenciais ficam selados; ilegível, sem a chave ou de versão mais nova, ele é recusado e fica como está. A entrada é uma só (`intake.ts`): grava, ordena por conversa, descobre quem escreve (`who.ts`) e quem atende (`attend.ts`), entrega e apaga o conteúdo. A saída também é uma só (`outbox.ts`): a cada envio confere de novo o que pode sair (`gate.ts`), converte o que não cabe na conexão (`convert.ts`), assina quando mais de um bot atende (`sign.ts`) e guarda o que falhou, com o motivo; os textos fixos do servidor estão em `notices.ts`. O convite ou código que chega numa mensagem é lido em `invites.ts`; de quem é cada identidade decide a Identidade (`server/identity/messenger-people.ts`). O supervisor (`supervisor.ts`) abre e reabre cada conexão, e `server/host/messenger-host.ts` liga o módulo ao servidor. No registro só está o canal simulado: nenhum serviço real é ligado ainda. Os grupos (2026-12-27-96) são do mesmo módulo (`group-*.ts`, banco na versão 13) e de `server/host/messenger-group-*.ts`: chamada, lote lido, apresentação antes de ler, ritmo da fala por iniciativa (4 por hora por grupo, `group-pace.ts`), saída e volta do bot, troca de id e “procurar grupos” onde a conexão lista. As conexões do Telegram e do WhatsApp por QR Code participam de grupos, provadas contra os serviços falsos. O Telegram (`drivers/telegram*.ts`, 2026-12-27-94) está pronto e provado contra um Telegram falso (`testing/fake-telegram.ts`), fora do registro até ser conferida a proteção do disco do servidor; `registry.test.ts` falha se ele entrar, e só muda depois dessa conferência. O que dispara um gatilho de canal (2026-12-27-99) espera selado em `trigger-events.ts`, que junta o que chega perto, aplica o freio por pessoa e por grupo e apaga o conteúdo quando o trabalho começa; quem decide se dispara é `trigger-rule.ts`. Ainda não está ligado ao servidor.
- Prefixos: `server/cloud-*`, `server/boat-*`, `server/vps-*`, `server/container-*`, `server/composio-*`, `server/connector-*`, `server/webhook-*`, `server/share-*`, `server/hosted-*`, `server/network-*`, `server/connection-*` (saúde das conexões), `server/package-*` (exportar e importar pacotes). O sign-in por e-mail (`server/sign-*`) passou a [Identidade e acesso](../identidade-e-acesso/context.md) pela ADR 0005.

Testes:

- Cerca de 95 arquivos de teste nos satélites.
- Fixture do Boat e do VPS junto de cada arquivo `*.test.ts`.

Dívida conhecida:

- Arquivo grande: `server/vps-computer.ts` (1.280 linhas).
- `server/boat-relay.ts` mantém o dialeto antigo de caixas até nenhum Cloud usá-lo.
- `server/cloud-lending.ts` e `server/cloud-team.ts` seguem como código de Team Cloud sem uso previsto.
- `packages/phone-protocol` mistura contratos que não são do telefone, e o telefone já saiu.
- O prefixo `server/cloud-*` reúne o Cloud home com crédito, diagnóstico e backup do Cloud.

## Trabalho vigente e índices

Mudança 2026-12-12-19: `packages/phone-protocol` tem o catálogo dos 18 IDs (`ipe-catalog.generated.ts`, gerado) e a validação e a compatibilidade em `ipe-avatar.ts`. O campo `avatarId` é opcional nos perfis trocados entre computadores e salas. Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). O servidor desta área já saiu do celular e do bot-link; a interface e os contratos compartilhados saem no passo 7.

Nenhuma ADR, spec ou plano próprio deste contexto. Documentos de referência: [docs/team-sharing.md](../../team-sharing.md), [docs/composio.md](../../composio.md).

<!-- unidades: packages/ server/email/ server/github/ server/postiz/ server/pages/ server/cloud-* server/boat-* server/vps-* server/container-* server/composio-* server/connector-* server/webhook-* server/share-* server/hosted-* server/network-* server/connection-* server/package-* server/event-channels/ server/messengers/ -->
