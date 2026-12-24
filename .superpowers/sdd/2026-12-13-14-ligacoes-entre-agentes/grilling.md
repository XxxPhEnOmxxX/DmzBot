# Grilling — Ligações entre agentes (2026-12-24)

**Pedido do usuário:** “Conectar bots de pessoas diferentes por convite feito na conversa com o agente, com o aceite do dono do outro bot na própria conversa” (2026-12-13-14) e, em 24/12, o princípio de que o que une os agentes que operam processos e os agentes pessoais é uma rede: o agente pessoal de alguém se conecta a qualquer outro agente, desde que tenha as permissões.

**Mudanças relacionadas:** 2026-12-17-40 (absorvida), 2026-12-13-11 (grupos), 2026-12-13-13 (conteúdo de fora), 2026-12-14-28 (recusa e mandato), 2026-12-21-14 (modelo leve em consulta), 2026-12-22-15 (canal de entrada).

**Recomendações:** ainda sem resposta. Q778 a Q786, Q791, Q793 e Q794 estão pendentes.

## Fatos levantados

Lidos no código em `b62961a020`; nenhum teste rodado.

- Um agente pede a outro por `coordinate_bots` (perguntar, pedir trabalho, avisar) e descobre os colegas por `list_bots`.
- A regra base é alcançar só quem tem os mesmos leitores, somada à regra de departamento (`server/peer-roster.ts`).
- Há dois caminhos que passam dessa regra: o DmzBot de uma pessoa alcança os bots de equipe com que ela pode conversar, numa conversa privada dela (`server/host/personal-reach.ts`); e a coordenação entre departamentos, ligada pelo admin, numa conversa que não é de ninguém (mesma origem).
- O DmzBot de uma pessoa não alcança o de outra, e os outros bots pessoais não passam da regra base.
- A autoridade do turno repassado nunca cresce: origem ∩ dono do destino ∩ configuração do destino (ADR 0012, item 1).
- Não há audiência para uma conversa entre os agentes de duas pessoas (ADR 0011).
- Agentes de fora entram por runtime externo e pela API do bot, e um agente daqui pode pedir a um bot de outro DmzBot.
- Uma rotina cujo pedido é recusado registra a recusa (`server/host/refused-handoffs.ts`); não há o mesmo para as outras formas de automação.

## Decisões anteriores (da 04, 2026-12-13)

| Q | Decisão |
| --- | --- |
| Q93 | Não há pedido de acesso a bot; libera quem tem `bots.manage`. |
| Q94 | Dois bots de pessoas diferentes conectados podem compartilhar informações conforme o pedido do usuário de cada um. |
| Q100 | “Não quero botões para solicitação nem confirmação, pode ser via interação com o agente mesmo.” |

## Decisão de 2026-12-24

**Decisão do usuário (2026-12-24, relatada pelo Chefe, em resumo):** para quem interage direto com o agente, qualquer conexão com o agente de outra pessoa é feita só pelo próprio agente dela, sem UI. A interface web serve para visualizar como a estrutura agêntica está funcionando (fluxos, processos, ligações, pedidos) e para configurar a estrutura. Reforça a Q100.

## Decisões

| Q | Decisão |
| --- | --- |
| Q778 | **PENDENTE.** Um só objeto, a ligação, para todas as formas? Recomendado: sim; a coordenação entre departamentos ou grupos e o agente de fora também são ligações. Alternativa: cada forma com a própria regra. |
| Q779 | **PENDENTE.** Quem pode criar ligação entre agentes de pessoas diferentes? E entre grupos? Recomendado: um ajuste da instalação, para os dois casos, com “só os donos combinam” (padrão; nos grupos, os responsáveis), “precisa do admin” ou “ninguém”. |
| Q780 | **PENDENTE.** Com que autoridade o agente chamado atende? Recomendado: cada ligação escolhe entre “com o que quem pede já pode” (padrão) e “com o que o dono do destino liberar na ligação”, nunca além do que esse dono pode. Alternativas: só a primeira (pouco útil entre pessoas) ou só a segunda (quem pede aciona tudo). |
| Q781 | **PENDENTE.** O que o agente chamado usa por padrão ao aceitar? Recomendado: só o conhecimento comum do bot; memória privada, apps e arquivos entram um a um. |
| Q782 | **PENDENTE.** O que o dono do destino vê? Recomendado: pedido e resposta, numa conversa da ligação só dele; quem pediu vê só a resposta. |
| Q783 | **PENDENTE.** Quem concede quando o destino é um agente de grupo? Recomendado: quem gerencia o bot; quem já conversa com ele não precisa de ligação. |
| Q784 | **PENDENTE.** Agente de fora entra nesta mudança? Recomendado: sim, escolhendo quais bots enxergam cada agente de fora, sem protocolo novo. |
| Q785 | **PENDENTE.** A ligação expira e limita idas e voltas? Recomendado: validade opcional (sem prazo por padrão) e limite de rodadas por pedido; sem limite de gasto. |
| Q791 | **PENDENTE.** Numa ligação em que a ponta é “os bots de um grupo”, quais entram? Recomendado: só o coordenador, com a opção “todos os bots” na ligação. Alternativa: sempre todos. |
| Q793 | **PENDENTE.** Sem botão nenhum, desfazer uma ligação depende de o modelo entender o pedido; se ele errar ou for induzido, a pessoa não tem um corte certo. Alternativa: um único botão na visualização, que só pausa ou desfaz (nunca concede), com recomendação minha a favor dele. Até a resposta, vale a decisão de 2026-12-24: sem botão. |
| Q794 | **PENDENTE.** O que é estrutura e continua configurável na web, além de pelo agente? Recomendado: o ajuste da instalação (Q779), a ligação grupo→grupo com a sala dos responsáveis, quais bots enxergam cada agente de fora e “quem pode pedir a este agente” num bot de grupo ou de organização. Alternativa: também só pelo agente. |
| Q786 | **PENDENTE.** A 2026-12-13-14 passa a “Ligações entre agentes” e absorve a 2026-12-17-40? Recomendado: sim. |

**PENDENTE Q699** (grupos, 2026-12-13-11): o “nunca” entre grupos vale para ligações? Recomendado: não; vale só para o alcance padrão, a ligação explícita passa e quem desliga ligações é o ajuste da Q779.

## Fora do escopo

Protocolo novo de agente a agente; descoberta de agentes fora da instalação; limites de gasto ou tokens; app de desktop ou celular; repasse em cadeia por uma ligação (B usar a ligação com A para chegar a C).

## Confirmação

