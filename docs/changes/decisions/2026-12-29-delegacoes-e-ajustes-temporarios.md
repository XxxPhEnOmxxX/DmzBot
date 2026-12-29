# 2026-12-29 — Delegações de 26 a 29/12 e os ajustes temporários desta fase

Registro pedido pelo usuário ao mandar conferir a atualização do Dev Workflow: “veja para não conflitar com ajustes temporários para esse desenvolvimento”. A [retomada](../../../.harness/retomada.md) da 1.4.2 manda conferir a citação de cada decisão antes de agir, e o ledger nunca concede autoridade; estas delegações valiam só na conversa com o agente que orquestra. Ficam escritas aqui, relatadas por ele.

## Citações

1. **Gate completo pelo GitHub Actions.** Em 2026-12-26, à pergunta Q887:

   > “pode deixar o GitHub Actions somente quando quiser rodar um gate completo. Gate CI.”

2. **Gate sem esperar o bloco, e dez sessões.** Em 2026-12-28, à noite, a duas recomendações (ficar em dez sessões em trabalho; disparar o gate assim que os vermelhos conhecidos da `main` fechassem):

   > “Pode prosseguir com as opções recomendadas”

3. **Decisões pendentes.** Em 2026-12-28, à noite:

   > “Para minhas decisões pendentes, pode prosseguir com as decisões que mais estão coerentes com a spec, com a condução do desenvolvimento e com a eficiência.”

4. **Máquina de desenvolvimento.** Em 2026-12-28, depois de duas quedas da máquina:

   > “Esse VM é só de desenvolvimento mesmo eu quero que me mande o script para rodar no TMUX as sessões”

5. **Dev Workflow.** Em 2026-12-28: “Vamos atualizar o Dev workflow sem quebrar o fluxo que já estamos usando”, e “Aprovo” ao plano da [2026-12-28-19](../registro/2026-12-28-19.md). Em 2026-12-29: “Atualize pois pegando do repositorio remoto e veja para não conflitar com ajustes temporarios para esse desenvolvimento”.

Em 2026-12-29, com quinze processos esperando as duas vagas de trabalho pesado da máquina e rodadas de uma hora quase toda em espera, o agente propôs “Tirar a verificação pesada da VM”: usar o Actions só para a verificação de ponta de cada entrega, sob disparo dele, sem voltar ao CI automático. O usuário respondeu:

> “Sim”

## Escopo

**Gate completo (1 e 2).** O agente que orquestra reativa o workflow `CI`, dispara a execução completa sobre a `main`, lê o resultado e desativa de novo, sem novo pedido. Pela citação 3 ele fixou a cadência: um gate a cada 20 a 30 pull requests integrados, e um a mais quando o anterior deixa vermelho corrigido. Vale no lugar da linha “Gate completo só com permissão do usuário” do [fluxo provisório](../../../AGENTS.md#fluxo-provisório-de-desenvolvimento): a permissão é esta. O CI por mudança segue desligado, e nenhum outro agente reativa ou dispara workflow.

**Decisões pendentes (3).** Soma-se à [delegação de specs e planos](2026-12-27-delegacao-de-specs-e-planos.md). O agente que orquestra decide o que estava à espera do usuário quando a resposta sai da spec, do rumo já dado e da eficiência, registra a decisão na spec, no plano ou no arquivo da mudança como decisão dele, revisável, e relata ao usuário.

Leitura do agente, dita ao usuário no mesmo dia: cobre decisão de desenho. **Não cobre** exclusão de dados, dependência nova, gravação em sistema externo, uso de provedor ou serviço real, segredo, nem mudança de arquitetura ou de roadmap; essas seguem com o usuário.

Decidido com ela até aqui, cada item no registro ou na spec da mudança:

- 96: todo turno de grupo corre confinado, também o da pessoa vinculada; mensagem editada e reenviada mantém a original até a conversa ser apagada.
- 95: um contato por telefone por dia, sem vínculo; o bloqueio do administrador vale pelo telefone quando o serviço não diz quem é.
- 90, 91, 98 e 99: specs e planos aprovados; as perguntas U de cada uma seguem com o usuário, com padrão fechado valendo.
- 88: o Desfazer do cartão que amplia vale só dentro do prazo curto.
- 2026-12-28-19: o Impeccable só em D3, D4, lacuna ou auditoria ([ADR 0039](../../architecture/decisions/0039-dev-workflow-1-4-2.md)).

**Máquina de desenvolvimento (4).** Nenhum canal real com contato de fora corre nela. Disco cifrado com chave à parte é requisito do servidor que receber canais reais, não desta máquina.

## Ajustes temporários desta fase

Valem enquanto o roadmap de 27/12 estiver em execução e o projeto não tiver produção. Onde diferem do núcleo e das regras trazidas pela 1.4.2, valem estes; a 1.4.2 não os mudou.

- **Fluxo provisório** do [AGENTS.md](../../../AGENTS.md#fluxo-provisório-de-desenvolvimento): sem CI por mudança, verificação local e focada, merge sem esperar CI. O “gate inteiro” que o núcleo pede em feature e remoção é o gate completo desta decisão, não um por mudança.
- **Execução em sessões separadas**, em paralelo, por executoras Opus 5.6 ([delegação de 27/12](2026-12-27-delegacao-de-specs-e-planos.md)). É a aprovação que o núcleo pede para trabalho fora da execução inline. Cada executora responde por uma área de escrita por vez e faz só commits locais; push, pull request e merge são do agente que orquestra.
- **Ambiente funcional de testes:** atualizar, testar e validar é do agente que orquestra ([decisões de 24 a 25/12](2026-12-25-decisoes-de-24-a-25-12.md)). O estado `verificada` continua sendo do usuário.
- **Verificação de ponta fora da máquina**, desde 2026-12-29. Emenda os itens “Sem GitHub Actions no desenvolvimento” e “Verificação local e focada” do fluxo provisório. A executora roda na máquina só os testes focados da entrega e a conferência estrutural. O typecheck inteiro, o build, a suíte, os testes de ponta a ponta e os roteiros de tela rodam no workflow de CI, sobre o commit da entrega já com a `main`, por disparo manual do agente que orquestra: ele reativa o workflow, dispara, desativa de novo e lê o resultado. O pull request cita a execução. Continua proibido: CI automático em push e pull request, disparo por executora e o label `full-ci`. O merge espera essa execução verde; vermelho conhecido de outra entrega, nomeado no pull request, não segura.
- **Trabalho pesado na máquina** (typecheck, lote grande, roteiro de navegador) passa por uma fila de vagas mantida fora do repositório, para a máquina não cair. Não é regra do produto.

## Validade

Até o fim das mudanças do roadmap de 27/12, ou até o usuário dizer outra coisa. A cadência do gate e a fila de vagas acabam junto com o fluxo provisório, quando houver produção.
