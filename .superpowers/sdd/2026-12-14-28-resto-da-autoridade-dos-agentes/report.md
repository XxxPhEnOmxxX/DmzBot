# Relatório: 2026-12-14-28, resto da autoridade dos agentes

Estado em 2026-12-25: entregue com o PR do fechamento (#529).

Spec: [autoridade dos agentes e mandato](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-24-autoridade-dos-agentes-e-mandato.md). Fatias e PRs: [ledger](ledger.md). O que cada fatia entregou: [registro](../../../docs/changes/registro/2026-12-14-28.md).

## Critérios da spec

Os números são a linha do caso no arquivo.

| Critério | Prova |
| --- | --- |
| 1. Membro não libera comandos e marca classes só no próprio agente | `server/identity/agent-authority.e2e.test.ts:90`; `server/automation-mandate.e2e.test.ts:52`; `server/host/mandate.test.ts:214`; `server/identity/approval-floor.e2e.test.ts:111` |
| 2. Classes e disparos: passa, recusa ou espera | classes em `server/host/mandate.test.ts:69`, `:117`; espera em `:253` a `:414`; refazer depois do sim em `server/mandate-wait.e2e.test.ts:11`; disparos com a classe "gravar": rotina (`server/mandate-gate.e2e.test.ts:12`, `server/mandate-requests.e2e.test.ts:19`), webhook e evento de app (`agent-authority.e2e.test.ts:100`, `:110`), canal (`server/event-channel-tool.e2e.test.ts:46`), agente de fora (`server/identity/external-agents.e2e.test.ts`) |
| 3. Não amplia o mandato; repasse e reinício o mantêm | `agent-authority.e2e.test.ts:126` (não amplia, reinício); `mandate.test.ts:180` (repasse e reinício), `:234`; `server/host/mandate-tool.test.ts:150` |
| 4. Perder `bots.trust` recusa sem pausar; perder a área pausa; assumir pede mandato novo | `mandate.test.ts:128`, `:155`; `agent-authority.e2e.test.ts:143`; `server/identity/automation-authorship.e2e.test.ts:183`, `:222` |
| 5. Recusa e pendência na tela, na resposta do agente e na Auditoria | `agent-authority.e2e.test.ts:162`; `server/identity/agent-denials.e2e.test.ts:54`, `:67`; `server/routes/automation-activity.test.ts:52` |
| 6. O que a tela configura a ferramenta configura | `server/host/mandate-choice.test.ts:30`, `:91`; `server/host/mandate-tool.test.ts:57`; responder pendência: `server/host/pending-tool.test.ts:42` a `:110` e `server/mandate-wait.e2e.test.ts:56`; o cartão nomeia a automação: `src/components/ApprovalCard.mandate.test.ts` |
| Agente de fora: sem responsável não trabalha; perder o acesso o para | `external-agents.e2e.test.ts:63`, `:69`, `:132`, `:152`; `server/host/external-agents.test.ts:92`, `:144`; sem opção de esperar: `server/host/mandate.test.ts:437` |
| Bot criado de modelo pede o mandato antes de ligar a rotina | `src/lib/create-configured-bot.test.ts:225` |

Alcance das provas: não há uma prova ponta a ponta para cada par de classe e disparo (as classes são provadas na decisão, e os disparos com uma classe). O repasse entre bots mantendo o mandato é provado só em teste de unidade.

Rodados em 2026-12-25 sobre a `main` até a #515, com a resposta pela conversa e o conserto dos cartões: os arquivos da tabela e os relacionados, 301 casos, todos passando. `tsc` e `oxlint` limpos no commit do conserto.

## Tela

Capturas em servidor isolado com motor falso, em 1440 e 390 de largura, Midnight e Daylight: painel da rotina, diálogo do mandato, opção "esperar", painel do canal (inglês e português), acompanhamento com espera e com recusa e o cartão de resposta (português). Sem rolagem horizontal. Ficam fora do repositório.

A captura mostrou que os cartões de mandato, de assumir e de responder não nomeavam a automação; o conserto está nesta entrega.

## Efeitos de comportamento

- Automação sem mandato só lê e responde.
- Rotina deixa de mostrar cartão de aprovação do motor: fora do mandato é recusa ou espera.
- Agente cadastrado em arquivo, sem responsável, deixa e lê recados; o que repassa não tem autorização.
- Sem mandato, o turno de um webhook roda no modo padrão, e não mais em acesso total; o turno da pessoa não muda (visto pelo avaliador, #507).
- Quem cria um bot de modelo e não pode ligar rotinas recebe a rotina pausada e um aviso.

## Limites

- A recusa de comando e de arquivo pelo motor depende de o motor pedir permissão; o Antigravity não pede.
- O que não tem execução para retomar (agente de fora, trabalho repassado a colega, objetivo de sala e ligação) não espera: vira recusa registrada. A tela não oferece "esperar" ao agente de fora.
- Canal ligado por quem não é o autor fica sem mandato; o painel diz que falta escolher.

## Decisões

- Páginas públicas do mandato são marcadas só na tela.
- `mayAsk` fica para a 2026-12-13-14 L8.

## O que falta

Nada do escopo. O teste da pessoa no ambiente funcional, pelo roteiro abaixo, é a saída do plano.

## Não rodado

Suíte inteira, Windows, motor real, provedor real.

## Roteiro de teste no ambiente funcional

1. Criar uma rotina que grave algo e ligar escolhendo "Só ler e responder". Rodar agora: a gravação é recusada, sem cartão, e o painel e a Auditoria mostram a recusa.
2. Trocar o mandato para incluir "Gravar e alterar" e rodar de novo: a ação passa.
3. Perguntar ao bot o que a rotina deixou de fazer.
4. Com uma conta Membro: tentar marcar uma classe num bot compartilhado (indisponível) e no próprio agente (permitido).
5. Em Configurações → Segurança → Agentes de fora, cadastrar um agente com responsável; na conta do responsável, escolher o mandato em Automações.
6. Numa rotina com "Espera a minha aprovação", rodar, pedir ao bot na sua conversa que libere e tocar Confirmar no cartão: a mesma execução retoma.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passaram os passos 2 e 6 do roteiro da validação. O passo 3 falhou em parte: a ação não saiu com um sim só, porque a linha de retomada mostrava o alvo cortado; corrigido depois no #665, **não revalidado no funcional**. Passos 1 (tela), 4 (internet da instalação) e 5 (perfil de outra pessoa) não foram feitos.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 7 verificações passaram (com o #665), 0 falharam e 2 não foram validadas (tirar permissão, que pede reautenticação; destinos permitidos no navegador).
