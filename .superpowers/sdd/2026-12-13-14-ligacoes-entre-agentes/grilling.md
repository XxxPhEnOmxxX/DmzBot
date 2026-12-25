# Grilling — Ligações entre agentes (2026-12-24)

**Pedido do usuário:** “Conectar bots de pessoas diferentes por convite feito na conversa com o agente, com o aceite do dono do outro bot na própria conversa” (2026-12-13-14) e, em 24/12, o princípio de que o que une os agentes que operam processos e os agentes pessoais é uma rede: o agente pessoal de alguém se conecta a qualquer outro agente, desde que tenha as permissões.

**Mudanças relacionadas:** 2026-12-17-40 (absorvida), 2026-12-13-11 (grupos), 2026-12-13-13 (conteúdo de fora), 2026-12-14-28 (recusa e mandato), 2026-12-21-14 (modelo leve em consulta), 2026-12-22-15 (canal de entrada).

**Recomendações:** aceitas em 2026-12-24 (“Prossiga com as recomendações”).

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
| Q778 | Um só objeto, a ligação, para todas as formas? Recomendado: sim; a coordenação entre departamentos ou grupos e o agente de fora também são ligações. Alternativa: cada forma com a própria regra. |
| Q779 | Quem pode criar ligação entre agentes de pessoas diferentes? E entre grupos? Recomendado: um ajuste da instalação, para os dois casos, com “só os donos combinam” (padrão; nos grupos, os responsáveis), “precisa do admin” ou “ninguém”. |
| Q780 | Com que autoridade o agente chamado atende? Recomendado: cada ligação escolhe entre “com o que quem pede já pode” (padrão) e “com o que o dono do destino liberar na ligação”, nunca além do que esse dono pode. Alternativas: só a primeira (pouco útil entre pessoas) ou só a segunda (quem pede aciona tudo). |
| Q781 | O que o agente chamado usa por padrão ao aceitar? Recomendado: só o conhecimento comum do bot; memória privada, apps e arquivos entram um a um. |
| Q782 | O que o dono do destino vê? Recomendado: pedido e resposta, numa conversa da ligação só dele; quem pediu vê só a resposta. |
| Q783 | Quem concede quando o destino é um agente de grupo? Recomendado: quem gerencia o bot; quem já conversa com ele não precisa de ligação. |
| Q784 | Agente de fora entra nesta mudança? Recomendado: sim, escolhendo quais bots enxergam cada agente de fora, sem protocolo novo. |
| Q785 | A ligação expira e limita idas e voltas? Recomendado: validade opcional (sem prazo por padrão) e limite de rodadas por pedido; sem limite de gasto. |
| Q791 | Numa ligação em que a ponta é “os bots de um grupo”, quais entram? Recomendado: só o coordenador, com a opção “todos os bots” na ligação. Alternativa: sempre todos. |
| Q792 | Até a L7, os agentes de outro servidor seguem como hoje. |
| Q793 | Desfazer uma ligação também é só pela conversa, sem botão. Risco aceito, a rever se aparecer em uso: se o modelo não entender o pedido ou for induzido, a pessoa não tem um corte certo; a alternativa é um botão na visualização que só pausa ou desfaz (o rascunho desta sessão o sugeria; a opção levada ao usuário foi sem botão). |
| Q794 | O que é estrutura e continua configurável na web, além de pelo agente? Recomendado: o ajuste da instalação (Q779), a ligação grupo→grupo com a sala dos responsáveis, quais bots enxergam cada agente de fora e “quem pode pedir a este agente” num bot de grupo ou de organização. Alternativa: também só pelo agente. |
| Q786 | A 2026-12-13-14 passa a “Ligações entre agentes” e absorve a 2026-12-17-40? Recomendado: sim. |

**Q699** (grupos, 2026-12-13-11): o “nunca” entre grupos não vale para ligações; vale só para o alcance padrão, a ligação explícita passa e quem desliga ligações é o ajuste da Q779.

## Fora do escopo

Protocolo novo de agente a agente; descoberta de agentes fora da instalação; limites de gasto ou tokens; app de desktop ou celular; repasse em cadeia por uma ligação (B usar a ligação com A para chegar a C).

## Confirmação

2026-12-24 — o usuário, depois de ler a lista completa das decisões, já com a conexão só pelo agente e a web para visualizar e configurar a estrutura: “Prossiga com as recomendações” (citação relatada pelo Chefe).

## Rodada da emenda (2026-12-25)

O usuário respondeu “Todas recomendações” (relatado pelo Chefe).

| Q | Decisão |
| --- | --- |
| Q859 | “Quem pode pedir a este agente” pela web é fatia própria, depois de a ligação para bot liberar algo (L6h). |
| Q860 | Liberar arquivos: só os que o dono apontar no aceite. |
| Q861 | Liberar memória: tudo o que o dono tem com aquele agente, só leitura. |
| Q862 | Nenhum outro app ganha ferramentas próprias nesta mudança. |
| Q863 | Ligação para bot compartilhado libera apps do próprio bot, arquivos e classes, por quem o gerencia. |
| Q864 | Apps da instalação continuam não liberáveis. |
| Q865 | Sem efeito (ADR 0029). |
| Q866 | Entradas de fora só aparecem na visualização. |
| Q867 | A função “colega de outro servidor” é retirada (2026-12-25-04). |
| Q868 | A API do bot fica como está; a documentação diz que não é para ligar uma instalação a outra. |
