# Grilling — conteúdo de fora não dá ordem (2026-12-24)

**Pedido:** "Defender os agentes de prompt injection: tratar como dado não confiável o conteúdo de e-mails, páginas, arquivos e conectores, separá-lo das instruções e pedir aprovação humana para a ação de risco que ele provocar" (enunciado da mudança, [registro](../../../docs/changes/registro/2026-12-13-13.md)).

**Mudanças relacionadas:** 2026-12-14-28 (mandato das automações e lugar de acompanhamento), 2026-12-13-05 (autoridade do turno, ADR 0012), 2026-12-22-15 (canal de entrada), 2026-12-13-14 (ligações entre agentes, ADR 0023), 2026-12-24-29 (envio de e-mail).

**Recomendações:** todas aceitas em 2026-12-24, sem divergência.

## Fatos levantados

Lidos no código da `main` em `b62961a020`; nada foi executado.

- O que **inicia** um turno vindo de fora (webhook, evento de app, canal, Bot API, outro bot, sala) já chega marcado pelo servidor (`server/webhooks.ts`, `server/app-events.ts`, `server/host/event-channel-prompt.ts`, `server/bot-api.ts`, `server/peer-provenance.ts`).
- O que o bot **busca durante** o turno quase nunca é marcado: conectores só são embrulhados na rotina "ler e rascunhar" (`server/index.ts`, `recordsAnswer`); e-mail IMAP, navegador e dados chegam crus; no navegador há só uma frase de prompt (`server/browser/prompt.ts`).
- O nível de aprovação é do bot, não da origem, e o padrão é acesso total (`docs/approval-levels.md`). Quem não tem regra própria de envio envia sem cartão no acesso total (`server/outbound-hold.ts`, `sendsWithoutAsking`).
- Memória, instruções, skills, rotinas e gatilhos mudam na hora, com Desfazer (`server/direct-apply.ts`). Skill de servidor MCP é a exceção e sempre espera cartão.
- "É envio?" sai do nome da ferramenta (`packages/phone-protocol/src/outbound.ts`, `isOutboundTool`).
- A caixa Linux isola o shell do bot, mas a rede dele alcança qualquer endereço público na política padrão (`docs/bot-box.md`; ADR 0012, 5.2).
- Ferramentas de MCP próprio e ações de publicação (modelos, apps) não consultam "Enviar em seu nome" (achado do registro da 2026-12-24-29; não provado por teste).

## Decisões

Todas na opção recomendada.

| Q | Decisão |
| --- | --- |
| Q713 | Automação sem pessoa segue o mandato que o autor deu ao ligá-la, por classe de ação; fora dele o bot recusa, registra e avisa o responsável; esperar aprovação é opção por automação. (O mandato é da ADR 0021.) |
| Q714 | Com pessoa na conversa, depois de o bot ler conteúdo de fora, as ações de risco (Q715) passam a pedir confirmação. |
| Q715 | Ação de risco é: enviar e pagar; gravar e alterar (inclui registro num sistema ligado); apagar; dar acesso (Q771, da 14-28). |
| Q716 | Com pessoa, a mudança permanente vira proposta em cartão e só vale com o sim. Sem pessoa, segue o mandato. |
| Q717 | Saída de dados (abrir endereço, baixar de um endereço) não é travada; fica registrada, e quem quiser usa a política de rede "só destinos permitidos". |
| Q718 | Marcar como dado de fora o que as ferramentas trazem, onde o servidor é o intermediário. |
| Q719 | Pedido sem resposta só existe para automação que escolheu esperar: a ação não acontece, o bot segue com o que dá e o responsável é avisado. |
| Q720 | Skill importada de GitHub ou de endereço sempre espera cartão, como a de servidor MCP. |
| Q768 | Lugar de acompanhamento das automações. É da 2026-12-14-28; esta mudança só emite os eventos dela. |
| Q770 | Servidor MCP próprio: sem ninguém classificar, vale o que o servidor declara como só leitura e o verbo de leitura no nome; o resto conta como "pode mudar algo". A pessoa corrige na tela, no cartão ou pedindo ao agente. |
| Q774 | Numa automação, comandos, arquivos e navegador são uma chave escolhida ao ligar: livres ou recusados. |
| Q771 | Dar acesso é uma classe de ação própria. |
| Q775 | Ampliar o que roda sem perguntar pela conversa, inclusive rebaixar uma ferramenta para leitura, pede confirmação em cartão. |
| Q789 | A marca "leu conteúdo de fora" vale para a conversa inteira até ela começar um contexto novo. |
| Q790 | A regra "enviar sem perguntar" que a pessoa escolheu para o bot continua valendo mesmo em conversa marcada; só o padrão do acesso total, que ninguém escolheu, passa a perguntar. Risco: um texto de fora pode induzir esse bot a enviar, sem cartão, o que ele consegue ler (dados da empresa ou de clientes) para quem o texto indicar, e envio feito não se desfaz. |

## Fora do escopo

- Detector de injeção por modelo ou lista de frases.
- Lista embutida de domínios, apps ou remetentes de um ramo ou de um sistema.
- Definir, guardar ou mostrar o mandato (2026-12-14-28) e a tela de acompanhamento (Q768).
- Limite de gasto ou de tokens.
- Envio de e-mail sem a espera de aprovação (correção da 2026-12-24-29).

## Confirmação

Usuário, 2026-12-24, depois de ler a lista completa das perguntas: "Prossiga com as recomendações" (repassada pela sessão que coordena as mudanças). Confirma Q713 a Q720, Q768, Q770, Q771, Q774, Q775, Q789 e Q790 (Q771 e Q775 são perguntas da 2026-12-14-28, respondidas na mesma resposta).
