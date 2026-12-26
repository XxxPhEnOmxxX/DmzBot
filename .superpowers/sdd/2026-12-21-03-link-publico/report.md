# Relatório 2026-12-21-03, link público de páginas

[Registro](../../../docs/changes/registro/2026-12-21-03.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-24-link-publico-de-paginas.md)

## Critérios de aceite da spec

Arquivos: `L` = `server/pages/public-links.test.ts`, `E` = `server/public-links.e2e.test.ts`, `M` = `server/pages/mandate-links.test.ts`, `ME` = `server/public-links-mandate.e2e.test.ts`, `T` = `server/host/page-link-tool.test.ts`, `D` = `src/components/public-links/PublicLinkControls.dom.test.ts`.

| # | Critério | Provas | Situação |
| --- | --- | --- | --- |
| 1 | Chave desligada: nada público criado nem servido | L "is closed unless the server says otherwise", "stops at its date, and turning links off takes every one down", "publishes for the person only and says why when the link is switched off"; E "is off until someone who manages the server turns it on"; M "obeys the switch"; D "offers nothing while public links are off" | coberto |
| 2 | Sem confirmação nem mandato, nenhum caminho cria ou atualiza | ferramenta e rota interna: L "publishes for the person, asks for the link", "refuses the whole call"; tela: E "goes up only when its person confirms in their own browser" (token recusado), D "goes public only on the person's Confirm"; ligação entre agentes: M "neither makes nor renews a public link"; acesso total: ME "only asks, for a bot in full access too"; atualização: L "renews the public copy only for a publish that says so"; T "only sees and cuts in a turn with nobody there" | coberto |
| 3 | Visitante sem sessão lê a versão autorizada e nada além | L "reads the confirmed files without any session", "reads only the files of the confirmed copy", "refuses a hostile path", "leaves every other route alone"; E "gives no other route the link's open cross-origin header" | coberto |
| 4 | Vencido, trocado, tirado, despublicado ou bot apagado: "não encontrado" | L "says the same \"not found\"", "gives a new address on demand", "dies when it is taken down"; E "dies with its bot" | coberto |
| 5 | Automação com permissão publica e atualiza só aquela página | M "publishes the link with no card", "is refused for any other folder, bot or file", "does not follow a link put where the named folder was", "saves no folder and asks for no link"; ME "publishes the folder its mandate names"; dar a permissão: `src/components/mandate/MandateDialog.test.ts` "adds a page of the automation's bot", `server/host/mandate-tool.test.ts` "takes a card that names each page", `server/event-channel-tool.e2e.test.ts` (conversa, cartão, leitura de volta) | coberto |
| 6 | Auditoria sem token, endereço ou conteúdo | E "writes who did what in the audit"; ME (link feito por mandato: criado e atualizado); L "never names the address in an event or a log"; `server/request-context.test.ts` (log de rotas) | coberto |

Regras da spec que não são critério: a tela diz que a permissão cobre o que a automação copiar, inclusive texto lido de fora (`MandateDialog.test.ts` "lists each page with its date"; cartão da conversa em `mandate-tool.test.ts`); o pedido em "esperar aprovação" aparece em Automações com os arquivos (`src/components/automations/FollowUp.test.ts`, `server/routes/automation-activity.test.ts` "names the page and the request").

## Capturas

Servidor isolado com motor falso, Midnight e Daylight, 1440 e 390 px: a tela do mandato com a página e a espera em Automações com os arquivos. Ficam fora do repositório.

## Pendências e o que não rodou

- **F8, log do WAF:** só a URI do log de erro do Caddy foi provada. Se o WAF escreve o endereço do link (e em que campo) pede a imagem de deploy. A mudança fecha com esta pendência registrada: decisão do usuário (Q893, pela recomendação, transmitida pelo Chefe).
- **Gate completo:** a suíte inteira não rodou nesta mudança; rodaram os testes focados, os e2e tocados, `pnpm typecheck` e o lint.
- **Modelo real:** tudo foi provado com o motor falso. Nenhum pedido em linguagem natural a um modelo de verdade.
- **Caddy real com WAF:** não rodado.
- **Teclado na tela:** os controles são nativos e o foco segue o diálogo existente; ninguém percorreu a tela do mandato só pelo teclado.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passos 1 a 6 do roteiro: passaram (1 e 2 só pela API). O foco em Cancelar e a ausência de botões não foram conferidos na tela. A pendência do log do WAF continua.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 7 verificações passaram, 0 falharam e 1 não foi validada (rotina com e sem mandato).
