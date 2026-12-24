# Grilling — autoridade dos agentes e mandato das automações (2026-12-24)

Pedido do usuário: “Pronto vamos ajustar a mudança conforme os achados que você encontrou” ([objetivo e abertas](../../../docs/changes/decisions/2026-12-24-objetivo-e-abertas.md)).

Mudança 2026-12-14-28. Relacionadas: 2026-12-14-27 (caixa e provedores), 2026-12-13-13 (conteúdo de fora), 2026-12-13-11 (organização), 2026-12-13-10 (quem vê rotinas), 2026-12-13-12 (catálogo de recursos).

Todas as perguntas abaixo foram decididas na opção recomendada em 2026-12-24 (ver “Confirmação”).

## Fatos levantados

- Cada automação já tem autor e pausa sem ele, sem a permissão da área ou sem acesso ao bot (`server/host/automation-authority.ts`).
- O turno de uma automação roda no nível de aprovação do bot, por padrão Full access. `approvalModeForTurn` (`server/index.ts`) não olha `bots.trust`, embora a ADR 0012 (item 1.6) peça “perguntar” para quem não a tem.
- De fábrica, `bots.trust` é do Dono e do Administrador; o Membro não a tem (`server/identity/db.ts:157-167`, `server/identity/profiles.ts:71`). O Membro cria rotina; webhook, evento de app e canal pedem `bots.manage` (`effectivePermissions`, `shared/identity/permissions.ts`).
- A leitura de conversas pelo agente já segue a audiência da conversa (`server/host/cloud-team-host.ts`).
- O agente de fora pode listar bots e repassar trabalho sem pessoa (`externalRuntimeMayCall`, `server/index.ts`).
- A política de internet dos agentes existe no servidor e não tem rota nem tela.
- O agente pessoal é o bot cujo `defaultBot.person` é a pessoa, gravado só na criação (`server/default-bot.ts`); `botUsedOnlyBy` diz se só ela o usa (`server/host/server-connections.ts`).
- O painel de Atividade é por bot e não mostra automação, responsável nem pendência (`server/activity.ts`).

## Decisões

| Q | Decisão |
| --- | --- |
| Q706 | O que roda sozinho não abre cartão no meio. O mandato é limitado ao que o responsável pode ao ligar; o que ele não pode é recusado e registrado. Pessoa presente sem `bots.trust` continua em “perguntar”. |
| Q707 | O agente de fora ganha um responsável, trabalha em nome dele e pausa quando ele perde a permissão. |
| Q708 | A regra de leitura de conversas que já existe basta; a tarefa antiga se encerra. |
| Q709 | Caixa obrigatória, recusa de login por assinatura e tela de instância vão para a 2026-12-14-27. |
| Q710 | Onde o isolamento não funciona, o servidor liga, não roda agente com programa próprio e avisa; desligar só por escolha do operador. Emenda a ADR 0012. |
| Q711 | Cada bot pode ter a própria lista de destinos na internet; só restringe. |
| Q712 | Os conectores de rede herdados: fechar a rota; retirar ou religar fica com a 2026-12-13-12. |
| Q713 | Mandato por automação, por classe de ação. Fora dele: recusar, registrar e avisar. “Esperar aprovação” é opção de cada automação. |
| Q715 | Classes: enviar e pagar; gravar e alterar (inclui registro num sistema ligado); apagar. |
| Q719 | Prazo sem resposta vale como recusa, só na automação que escolheu esperar. |
| Q768 | O acompanhamento é a tela de Automações, com recusas, pendências e responsável. |
| Q771 | Quarta classe: dar acesso (pessoas e bots em grupos, recursos, conexão entre agentes). |
| Q774 | Comandos, arquivos e navegador, que o servidor não classifica: chave por automação, escolhida ao ligar. |
| Q775 | Ampliar o mandato pela conversa pede confirmação. |
| Q776 | Bot com “Perguntar sempre”: a regra do bot vence o mandato. |
| Q777 | Reativar ou assumir automação pausada também pela conversa, com confirmação. |
| Q787 | No agente pessoal da própria pessoa, ela pode dar mandato dentro do que ela mesma pode fazer, sem `bots.trust`; comandos e navegador continuam pedindo a permissão; o perfil pode perder isso. Alternativas: só esperar aprovação; dar `bots.trust` ao Membro. |

Decisão nova do usuário, 2026-12-24: a web serve para visualizar como a estrutura de agentes funciona e para configurá-la; a conexão com o agente de outra pessoa é só pelo agente, sem tela (2026-12-13-14).

Do orquestrador (sessão “chefe”), não do usuário, em 2026-12-24: ligar sempre pede o mandato com modelos prontos; a 14-28 entrega o mandato e a 13-13 liga as classes nas portas.

## Fora do escopo

- Desenho da rede de agentes e da organização (2026-12-13-11).
- Marcar o conteúdo de fora e as portas de ação (2026-12-13-13).
- Caixa, broker, login por assinatura e modelo local (2026-12-14-27).
- Limite de gasto ou de tokens.

## Confirmação

2026-12-24, o usuário, depois de ler a lista completa de perguntas: “Prossiga com as recomendações”. A resposta foi repassada a esta sessão pelo orquestrador (sessão “chefe”), que informou confirmadas Q706 a Q713, Q715, Q719, Q768, Q771, Q774 a Q777 e Q787 (opção a, com `mandate.own`), e a spec e o plano aprovados.
