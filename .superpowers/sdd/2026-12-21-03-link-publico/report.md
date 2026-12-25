# Relatório 2026-12-21-03, link público de páginas (RASCUNHO, mudança não entregue)

[Registro](../../../docs/changes/registro/2026-12-21-03.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-24-link-publico-de-paginas.md)

## Critérios de aceite da spec

Arquivos: `L` = `server/pages/public-links.test.ts`, `E` = `server/public-links.e2e.test.ts`, `M` = `server/pages/mandate-links.test.ts`, `ME` = `server/public-links-mandate.e2e.test.ts`, `T` = `server/host/page-link-tool.test.ts`, `D` = `src/components/public-links/PublicLinkControls.dom.test.ts`.

| # | Critério | Provas | Situação |
| --- | --- | --- | --- |
| 1 | Chave desligada: nada público criado nem servido | L "is closed unless the server says otherwise", "stops at its date, and turning links off takes every one down", "publishes for the person only and says why when the link is switched off"; E "is off until someone who manages the server turns it on"; M "obeys the switch"; D "offers nothing while public links are off" | coberto |
| 2 | Sem confirmação nem mandato, nenhum caminho cria ou atualiza | ferramenta e rota interna: L "publishes for the person, asks for the link", "refuses the whole call"; tela: E "goes up only when its person confirms in their own browser" (token recusado), D "goes public only on the person's Confirm"; ligação entre agentes: M "neither makes nor renews a public link"; acesso total: ME "only asks, for a bot in full access too"; atualização: L "renews the public copy only for a publish that says so"; T "only sees and cuts in a turn with nobody there" | coberto |
| 3 | Visitante sem sessão lê a versão autorizada e nada além | L "reads the confirmed files without any session", "reads only the files of the confirmed copy", "refuses a hostile path", "leaves every other route alone"; E "gives no other route the link's open cross-origin header" | coberto |
| 4 | Vencido, trocado, tirado, despublicado ou bot apagado: "não encontrado" | L "says the same \"not found\"", "gives a new address on demand", "dies when it is taken down"; E "dies with its bot" | coberto |
| 5 | Automação com permissão publica e atualiza só aquela página | M "publishes the link with no card", "is refused for any other folder, bot or file", "does not follow a link put where the named folder was"; ME "publishes the folder its mandate names" | coberto no servidor; **dar a permissão pela tela e pela conversa só fecha com a F6c** |
| 6 | Auditoria sem token, endereço ou conteúdo | E "writes who did what in the audit"; ME (link feito por mandato: criado e atualizado); L "never names the address in an event or a log"; `server/request-context.test.ts` (log de rotas) | coberto |

Regras da spec que só fecham com a F6c: a tela dizer que a permissão cobre o que a automação copiar para a pasta, inclusive texto lido de fora; o agente propor a permissão pela conversa e a pessoa confirmar num cartão; marcar a página na tela do mandato; ver em Automações a pendência de "esperar aprovação" com os arquivos.

## O que não rodou

- **Gate completo** (`pnpm typecheck` e lint rodaram; a suíte inteira não).
- **Modelo real:** tudo foi provado com o motor falso. Nenhum pedido em linguagem natural a um modelo de verdade.
- **Tela:** nada foi conferido em navegador nesta fase (larga e estreita, Midnight e Daylight, teclado). Os componentes têm só testes de DOM; a tela do mandato ainda não existe.
- **F8, log do WAF:** só a URI do log de erro do Caddy foi provada. Se o WAF escreve o endereço do link (e em que campo) pede a imagem de deploy. **Pendência aberta, aguardando o usuário.**

## Falta

F6c (tela e ferramenta do mandato) e o fechamento (registro `entregue`, este relatório final, ledger).
