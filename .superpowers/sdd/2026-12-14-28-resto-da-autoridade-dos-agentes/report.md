# Relatório: 2026-12-14-28, resto da autoridade dos agentes

Estado em 2026-12-25: **não fechada**. Falta o que está em "O que falta".

Spec: [autoridade dos agentes e mandato](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-24-autoridade-dos-agentes-e-mandato.md). Fatias e PRs: [ledger](ledger.md). O que cada fatia entregou: [registro](../../../docs/changes/registro/2026-12-14-28.md).

## Critérios da spec

Os números são a linha do caso no arquivo.

| Critério | Prova |
| --- | --- |
| 1. Membro não libera comandos e marca classes só no próprio agente | `server/identity/agent-authority.e2e.test.ts:90`; `server/automation-mandate.e2e.test.ts:52`; `server/host/mandate.test.ts:212`; `server/identity/approval-floor.e2e.test.ts:111` |
| 2. Classes e disparos: passa, recusa ou espera | classes e espera em `server/host/mandate.test.ts:67`, `:115`, `:260` a `:310`; disparos com a classe "gravar": rotina (`server/mandate-gate.e2e.test.ts:12`, `server/mandate-requests.e2e.test.ts:19`), webhook e evento de app (`agent-authority.e2e.test.ts:100`, `:110`), canal (`server/event-channel-tool.e2e.test.ts:46`), agente de fora (`server/identity/external-agents.e2e.test.ts:80`) |
| 3. Não amplia o mandato; repasse e reinício o mantêm | `agent-authority.e2e.test.ts:126` (não amplia, reinício); `mandate.test.ts:178` (repasse e reinício), `:232`; `server/host/mandate-tool.test.ts:150` |
| 4. Perder `bots.trust` recusa sem pausar; perder a área pausa; assumir pede mandato novo | `mandate.test.ts:126`, `:153`; `agent-authority.e2e.test.ts:143`; `server/identity/automation-authorship.e2e.test.ts:183`, `:222` |
| 5. Recusa e pendência na tela, na resposta do agente e na Auditoria | `agent-authority.e2e.test.ts:162`; `server/identity/agent-denials.e2e.test.ts:54`, `:67`; `server/routes/automation-activity.test.ts:52` |
| 6. O que a tela configura a ferramenta configura | `server/host/mandate-choice.test.ts:30`, `:91`; `server/host/mandate-tool.test.ts:57`. **Falta** responder pendência por conversa |
| Agente de fora: sem responsável não trabalha; perder o acesso o para | `external-agents.e2e.test.ts:63`, `:69`, `:132`, `:152`; `server/host/external-agents.test.ts:92`, `:144` |

Alcance das provas: não há uma prova ponta a ponta para cada par de classe e disparo (as classes são provadas na decisão, e os disparos com uma classe). O repasse entre bots mantendo o mandato é provado só em teste de unidade.

Rodados em 2026-12-25 sobre a `main` até a #500: os arquivos da tabela, 120 casos, todos passando. `tsc` e `oxlint` limpos.

## Tela

Capturas em servidor isolado com motor falso, em 1440 e 390 de largura, Midnight e Daylight: painel da rotina, diálogo do mandato, opção "esperar" e painel do canal. Sem rolagem horizontal. Ficam fora do repositório, em inglês; o conjunto em português falta.

## Efeitos de comportamento

- Automação sem mandato só lê e responde.
- Rotina deixa de mostrar cartão de aprovação do motor: fora do mandato é recusa ou espera.
- Agente cadastrado em arquivo, sem responsável, deixa e lê recados; o que repassa não tem autorização.

## Limites

- A recusa de comando e de arquivo pelo motor depende de o motor pedir permissão; o Antigravity não pede.
- "Esperar aprovação" ainda não refaz a ação (a tela avisa); depende da 2026-12-13-13 F7c.
- Mesmo com a F7c, o que não tem execução para retomar (agente de fora, trabalho repassado a colega, objetivo de sala e ligação) não espera: vira recusa registrada. A tela ainda oferece "esperar" ao agente de fora.
- As rotinas ligadas por um bot criado de modelo não perguntam o mandato e ficam sem classe (fatia própria, aprovada).
- Canal ligado por quem não é o autor fica sem mandato; o painel diz que falta escolher.

## Decisões

- Páginas públicas do mandato são marcadas só na tela.
- `mayAsk` fica para a 2026-12-13-14 L8.

## O que falta

1. Bot de modelo pede o mandato de cada rotina que liga.
2. Responder pendência por conversa (critério 6), depois da F7c.
3. Prova do "esperar" refazendo a ação, depois da F7c.
4. Não oferecer "esperar" no mandato de agente de fora, depois da F7c.
5. Capturas em português.

## Não rodado

Suíte inteira, Windows, motor real, provedor real.

## Roteiro de teste no ambiente funcional

1. Criar uma rotina que grave algo e ligar escolhendo "Só ler e responder". Rodar agora: a gravação é recusada, sem cartão, e o painel e a Auditoria mostram a recusa.
2. Trocar o mandato para incluir "Gravar e alterar" e rodar de novo: a ação passa.
3. Perguntar ao bot o que a rotina deixou de fazer.
4. Com uma conta Membro: tentar marcar uma classe num bot compartilhado (indisponível) e no próprio agente (permitido).
5. Em Configurações → Segurança → Agentes de fora, cadastrar um agente com responsável; na conta do responsável, escolher o mandato em Automações.
