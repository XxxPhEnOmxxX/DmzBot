# 2026-12-18-01: motor adiantado por pessoa

## Entregue
- No modo servidor, o motor de uma conversa nova (ou aberta) já sobe de pé para quem tem app próprio (Gmail, Agenda, Outlook, app de escopo pessoal), com o proxy próprio montado, e para quem tem caixa de e-mail própria, mesmo que outra pessoa tenha falado depois no bot.
- O lançamento guardado deixa de ser um por bot: é um por bot e pessoa. A fala de uma pessoa não apaga nem alimenta o lançamento de outra.
- Um lançamento com apps próprios só vai à conversa privada da pessoa cujos bearers ele leva. Se ela perde o acesso (desativada, bot tirado das conexões) antes da mensagem, o motor é solto em até 1 s e, de todo modo, o turno não o toma.
- A resposta não muda, só a espera: com o motor falso (partida de 800 ms), a primeira mensagem da Ana numa conversa nova depois de a Bia ter falado foi de `cold start ... sendToFirstToken 1.5s` para `prestarted start ... sendToFirstToken 194ms`.
- O código por e-mail do `fill_login` é resolvido por turno e não faz parte do lançamento.

## Testes
`server/engine-prestart.test.ts`, `server/host/prestart-person.test.ts`, `server/host/server-connections-ana-bia.test.ts`, `server/personal-mcp-isolation.test.ts`, `server/email/email-prestart.e2e.test.ts` e `server/own-apps-prestart.e2e.test.ts` (Ana e Bia, com um marcador de segredo que não aparece no arquivo nem no motor da Bia). Regressões: `server/identity/engine-prestart-people.e2e.test.ts`, `server/first-message-prestart.e2e.test.ts`, `server/engine-prestart-opened.e2e.test.ts`.

## Não provado
- Motor real: a medida é com o motor falso.
- "Perde `connections.own`" vale depois do #129 (17-55).
