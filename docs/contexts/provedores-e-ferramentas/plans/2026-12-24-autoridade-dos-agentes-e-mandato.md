# Plano — Autoridade dos agentes e mandato das automações

Mudança [2026-12-14-28](../../../changes/registro/2026-12-14-28.md). [Spec](../specs/2026-12-24-autoridade-dos-agentes-e-mandato.md) e [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md). Substitui o [plano de 2026-12-15](2026-12-15-resto-da-autoridade-dos-agentes.md), que fica como histórico.

**Aprovado** em 2026-12-24 (“Prossiga com as recomendações”, [grilling](../../../../.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/grilling.md#confirmação)). Emendado em 2026-12-25 (F4 e F6). O que já entrou está no [ledger](../../../../.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/ledger.md).

**Regras de todas as fatias:** TypeScript, sem dependência nova, sem migração. `server/index.ts` não cresce: regra em módulo novo. Permissão lida a cada chamada. Texto novo em `en.json` e `pt-br.json` (`pnpm i18n:check`). Ferramenta do agente: estender uma existente, descrição curta, e atualizar `server/drivers/agents-catalog-wire.test.ts`. Teste vermelho antes. Cada fatia roda `pnpm exec vitest run <arquivos tocados e vizinhos>`, `pnpm typecheck` e `pnpm lint`; resultado esperado: verde.

Marcas: **[idx]** `server/index.ts`; **[rp]** `server/identity/route-permissions.ts`; **[loc]** `src/locales`.

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F1 recusa | — | idx loc |
| F2 mandato, dado e decisão | F1 e a F0 da 2026-12-13-13 (classificação) | idx |
| F3 mandato na tela e na ferramenta | F2; só entra na `main` com a F7 da 2026-12-13-13 | loc |
| F4 acompanhamento e item pausado | F2 | idx rp loc |
| F5 “perguntar” sem `bots.trust` | — | idx |
| F6 agente de fora | F2 | idx rp loc |
| F7 internet dos agentes, servidor | — | idx rp |
| F8 internet dos agentes, tela e ferramenta | F7 | loc |
| F9 fechamento | todas | — |

F1, F5 e F7 começam juntas. Fila para `server/index.ts`: F1, F2, F5, F7, F4, F6. Fila para `src/locales`: um por vez. Um dono só para `agents-catalog.ts` e `src/components/automations/` (F3 e F4). F1 e F2 dividem `audit-events.ts`.

## Tarefas

### F1 — Recusa com motivo

- **Entrega:** aviso na conversa e evento na Auditoria quando falta permissão; repetições do turno numa linha.
- **Arquivos:** `server/host/agent-denials.ts` (novo), `shared/identity/audit-events.ts`, `server/identity/audit.ts`, `server/chat-notices.ts`, `src/identity/audit-text.ts`.
- **Tela / ferramenta:** Auditoria e conversa; nada se configura.
- **Sem pessoa:** a recusa vai para a Auditoria e, na automação, para o registro da execução.
- **Teste vermelho:** turno sem permissão grava uma linha, sem conteúdo.

### F2 — Mandato: dado e decisão

- **Entrega:** o contrato da ADR 0021: `unattended`, `ask`, `settled`, `record`, com a classificação importada de `server/action-class.ts` (13-13; não é desta mudança); mandato gravado na automação e levado no repasse; pendências que sobrevivem ao reinício; chave de comandos e navegador; `read-and-draft` como mandato pronto; campo `mayAsk` e `askPeer`, e a fonte do que uma ligação libera, que a 2026-12-13-14 liga; exceção do agente pessoal como regra do servidor, com a permissão nova `mandate.own`, que um perfil pode perder.
- **Arquivos:** `shared/mandate.ts`, `server/host/mandate.ts`, `server/host/automation-log.ts` (novos), `server/routine-input.ts`, `server/routine-load.ts`, `server/webhooks.ts`, `server/app-events.ts`, `server/event-channels/`, `server/host/automation-authority.ts`, `server/host/turn-actor.ts`; com a Q787 (a), `shared/identity/permissions.ts`, `server/identity/db.ts` (aditivo) e os catálogos com o nome da permissão **[loc]**.
- **Tela / ferramenta:** as da F3 e F4; a permissão nova aparece em Perfis e na ferramenta que já os muda.
- **Sem pessoa:** é o caso principal; erro ou mandato desconhecido é recusa.
- **Fronteira com a 13-13:** as portas, inclusive comandos e navegador, são dela. Skill importada dentro de uma automação não é aplicada mesmo com "Gravar e alterar" (recusa dela).
- **Teste vermelho:** automação sem mandato recebe `refuse` para cada classe e para `native`, sem cartão (ligar as portas é da 13-13); repasse e reinício mantêm o mandato; automação não amplia; com a Q787 (a), Membro marca classe no agente pessoal e não em bot de grupo.

### F3 — Mandato ao ligar

- **Entrega:** passo único ao ligar, com os três modelos e o ajuste por classe; o campo “pode pedir a” aparece com a 2026-12-13-14 (fatia L8 dela); aviso do que o responsável não pode e do limite de comandos e navegador; pela conversa, proposta com o porquê e uma confirmação.
- **Arquivos:** `src/components/automations/`, `src/components/TriggersPage.tsx`, `server/drivers/agents-catalog.ts` e as rotas de gravação de cada automação.
- **Tela:** editor de rotina, webhook, evento e canal. **Ferramenta:** campo `mandate` em `trigger` e na ferramenta de canal; `trigger_info` o devolve.
- **Sem pessoa:** turno sem pessoa não amplia.
- **Teste vermelho:** ligar sem escolher não é aceito na tela; Membro não marca classe; pela ferramenta, ampliar só vale após o cartão.

### F4 — Acompanhamento e item pausado: o que resta

Já na `main`: as rotas `GET /api/automations/activity`, `GET /api/automations/:id/activity` e `POST /api/automations/:id/pendings/:pendingId` (`server/routes/automation-activity.ts`) e o Assumir por rota e por `trigger action=take` (F4a da 2026-12-13-10). O botão “Assumir” é da F5 da 2026-12-13-10.

- **Falta, tela:** por automação, execuções, recusas e pendências com sim ou não do responsável; responsável; filtro “precisa de mim” (conta só o que espera resposta); motivo da pausa e “Reativar e assumir”, que usa o Assumir da 13-10.
- **Falta, ferramenta:** `trigger_info` responde o que foi recusado e o que espera; reativar o que está pausado por autoridade é o `take` de `trigger`, com cartão.
- **Arquivos:** `src/components/TriggersPage.tsx`, `src/components/automations/`, `src/lib/automations.ts`, `server/trigger-tools.ts`, `server/drivers/agents-catalog.ts` e o golden, `src/locales`.
- **Teste vermelho:** quem não vê a automação não vê os eventos dela; quem não é o responsável não tem os botões de resposta; resposta vale uma vez; `trigger_info` de quem vê em resumo não leva alvo nem conversa.
- **Aceite:** uma execução que ficou esperando aparece em “precisa de mim” do responsável, e o sim dele a resolve.
- **Depende:** F2 (na `main`) e F5 da 13-10. A escolha de mandato novo ao assumir é da F3, ponta 2.
- **Não muda:** as rotas e o que o mandato decide.

### F5 — “Perguntar” para quem não tem `bots.trust`

- **Entrega:** ADR 0012, item 1.6: turno de pessoa sem a permissão roda em “perguntar”, sem concessões lembradas.
- **Arquivos:** `server/host/approval-floor.ts` (novo), `server/host/live-approval.ts`, `server/host/delegated-level.ts`, `server/host/spawn-level.ts`, `server/host/event-channel-readiness.ts`, `docs/approval-levels.md`.
- **Tela / ferramenta:** o nível efetivo aparece na conversa; nada se configura além de perfis.
- **Sem pessoa:** automação segue o mandato (F2), não cartão.
- **Teste vermelho:** Membro em bot Full recebe o cartão.

### F6 — Agente de fora com responsável [idx] [rp] [loc]

- **Hoje:** o cadastro é o arquivo `external-runtimes.json` (modo 600), um token por bot e conversa, só para recados entre bots (`server/external-runtime.ts`).
- **O que muda:** `server/external-runtime.ts` (lê o arquivo e o cadastro novo; o de arquivo continua valendo, Q840), `server/host/external-runtime-gate.ts` e `server/routes/external-runtimes.ts` (novos), `server/identity/route-permissions.ts`, `server/host/turn-actor.ts`, `server/host/automation-authority.ts`, tela em `src/components/settings/`, ajustes pela conversa, `docs/verification/external-runtime.md`, `docs/self-hosting.md`, `src/locales`.
- **Quem cadastra:** só `server.manage` (Q840), na tela ou pela conversa; a chave é só de escrita e nunca passa pela conversa.
- **Os de arquivo, sem responsável (Q857):** seguem como hoje (só recados, uma conversa); a tela mostra “sem responsável” e quem administra atribui um para haver mandato. A regra “sem responsável, não trabalha” da spec vale para o que o mandato libera, não para os recados que já existiam.
- **Quem é o responsável (Q858):** quem administra escolhe uma pessoa ativa com acesso ao bot; o agente para se ela perder o acesso.
- **Citação:** “Todas recomendações”, do usuário, em 2026-12-25, às Q857 e Q858 (transmitida pelo Chefe).
- **Testes vermelhos:** sem `server.manage`, listar, cadastrar e revogar dão 403; a chave não volta em resposta, Auditoria, evento nem conversa; o cadastro de arquivo aparece na lista como “sem responsável” e continua só com os recados; atribuído um responsável, passa a ter mandato; responsável sem acesso ao bot não pode ser escolhido; responsável desativado ou sem acesso ao bot faz o repasse ser recusado e avisa uma vez; revogar durante o turno recusa a chamada seguinte; sem classe no mandato, a ação é recusada; o que chega segue marcado como de fora.
- **Aceite:** um agente cadastrado pela tela age pelo responsável, e tirar o acesso dele para o agente sem reiniciar.
- **Detalhes da execução (2026-12-25):** cumprindo a Q858, o servidor abre uma conversa nova do responsável (no servidor toda conversa é de alguém; quem administra não a lê) e outra na troca. Pela conversa só se lista, troca o responsável e revoga; cadastrar é na tela, porque leva a chave. A tela e a ferramenta do mandato para o sujeito `external-agent` passam à F3, ponta 2.
- **Depende:** F2. **Não muda:** o que um agente de fora alcança hoje (uma conversa, recados entre bots).
- **Ordem com a 2026-12-13-14 L7:** as duas tocam `server/external-runtime.ts`. A F6 entra primeiro e a L7 parte dela; um dono do arquivo por vez.

### F7 — Internet dos agentes: servidor

- **Entrega:** rotas da política e dos destinos; lista por bot no contrato; negações na Auditoria; rota dos conectores de rede fechada; medir o registro de destinos.
- **Arquivos:** `server/routes/agent-network.ts` (novo), `server/routes/bot-patch.ts`, `server/store.ts`, `shared/`, `server/host/agent-network.ts`, `server/agent-network/policy.ts`.
- **Sem pessoa:** destino fora da lista é recusado e registrado.
- **Teste vermelho:** sem `agents.network`, 403; a lista do bot nunca amplia.

### F8 — Internet dos agentes: tela e ferramenta

- **Entrega:** seção em Segurança, destinos alcançados e lista por bot. Aproveita por partes o commit `dcfbd5a4ff`, que conflita com a `main`.
- **Arquivos:** `src/components/settings/agent-network/` (novo), `src/components/settings/pages/SecurityPage.tsx`, `src/components/settings/settings-index.ts`, `src/components/BotSettingsDialog.tsx`, `server/app-settings/`, `DESIGN.md`.
- **Ferramenta:** ler e mudar pela ferramenta de ajustes, com `agents.network` de quem pediu.
- **Sem pessoa:** turno sem pessoa não muda a política.
- **Teste vermelho:** a ferramenta recusa quem não tem a permissão.

### F9 — Fechamento

- **Entrega:** e2e `server/identity/agent-authority.e2e.test.ts` (novo) com os seis critérios da spec; `scripts/testing/internal-route-ratchet.test.ts`; conferência na tela (skill `verify-dmz`, instância isolada); charters; `docs/contexts/identidade-e-acesso/asvs-l2.md`.
- **Emenda da ADR 0012:** nota no topo dela e ADR que a registra: a caixa é obrigatória por padrão, o servidor liga mesmo onde ela falha, não roda agente com programa próprio e avisa; desligar é escolha do operador. Substitui o “não sobe” do item 3.1. O comportamento é entregue pela 2026-12-14-27.

## Testes que chamam rota ou ferramenta sem importar o módulo

- **Acompanhamento e mandato:** `server/automation-mandate.e2e.test.ts`, `server/routine-visibility.e2e.test.ts`, `server/identity/agent-denials.e2e.test.ts`, `server/identity/approval-floor.e2e.test.ts`, `server/identity/internal-route-permissions.test.ts`.
- **Ferramentas:** `server/drivers/agents-catalog-wire.test.ts`, `agents-call-triggers.test.ts`, `server/trigger-tools.test.ts`.
- **Agente de fora:** `server/external-runtime.e2e.test.ts`, `server/external-runtime-timeout.e2e.test.ts`, `server/runtime-paths.e2e.test.ts`, `server/bot-box/credential-ratchet.test.ts`.

## Efeitos e segurança

Sem migração, serviço real, segredo real, dependência ou subagente. Campos aditivos. Git pelo fluxo provisório do `AGENTS.md`.

## Entrega

Branch por fatia ou por grupo que o orquestrador definir, verificação local lida, ledger e relatório em `.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/`. O gate completo só com permissão do usuário. A saída é o teste do usuário no ambiente funcional.
