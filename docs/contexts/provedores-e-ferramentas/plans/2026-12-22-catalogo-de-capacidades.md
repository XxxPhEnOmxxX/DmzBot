# Plano — catálogo de capacidades do bot (2026-12-16-03)

[Spec](../specs/2026-12-22-catalogo-de-capacidades.md) · [grilling](../../../../.superpowers/sdd/2026-12-16-03-catalogo-de-capacidades/grilling.md) (Q381–Q396, Q490–Q500 e Q531–Q534) · [registro](../../../changes/registro/2026-12-16-03.md)

**Objetivo:** uma lista de capacidades por bot, três perfis, uso visível e conversa que guarda a sua versão. **Arquitetura:** `toolsOff` ampliado, que corta na origem; o `toolScope` não muda. **Stack:** a oficial, sem dependência nova. **Restrições:** `server/index.ts` não cresce (troca de linha por linha, a lógica em módulo próprio); `server/store.ts` e `packages/phone-protocol/src/wire.ts` estão no teto; TDD com motor falso; nenhum modelo real fora da F9.

Linhas conferidas em `482e8e4227`.

## Ordem

Dez fatias, um PR cada, na branch `dev/2026-12-16-03-<fatia>`. A mudança fica `em andamento` até a F10; o ledger é um só.

```text
F1 ─┬─ F2 ─┬─ F3 ─┬─ F5
    │      │      └─ F7 ─┐
    │      └─ F6 ────────┴─ F8 ── F9 ── F10
    └─ F4 ─────────── (entra na F5)
```

| Fatia | Depende de | Pode correr junto com |
| --- | --- | --- |
| F1 catálogo e ferramentas | — | — |
| F2 texto, skills e aviso | F1 | F4 |
| F3 versão por conversa | F2 | F4 |
| F4 uso diário | F1 | F2, F3, F6 |
| F5 tela do bot | F3, F4 | F6, F7 |
| F6 nativas do Claude | F2 | F4, F5 |
| F7 perfis no servidor | F3 | F5 |
| F8 casos de qualidade | F6, F7 | F5 |
| F9 rodada real | F8 | — |
| F10 tela dos perfis | F5, F9 | — |

F2, F3, F6 e F7 mexem na montagem do turno em `server/index.ts` (`:6755-6930` e `:8400-8640`): uma de cada vez. Até a F5, a única forma de desligar um item novo é a API, então nenhuma fatia deixa a tela prometendo o que ainda não vale.

## Fatias

Cada uma: teste vermelho primeiro, implementação mínima, testes focados verdes, linha no ledger, commit `tipo(contexto): resumo (2026-12-16-03)`.

### F1 — Catálogo, ferramentas e API

- **Novo:** `shared/capabilities.ts` (ids, nomes, ferramentas, servidores, nativas, dependências). `packages/phone-protocol/src/tool-groups.ts` passa a derivar dele os ids aceitos em `toolsOff`.
- **Muda:** `server/drivers/agents-tool-groups.ts` (associação pelo catálogo; `CORE_TOOLS` vira “sempre ligadas”); `server/drivers/agents-catalog-profile.ts`; `server/routes/bot-patch.ts:360`; `server/app-settings/registry-bots.ts:289`, que por ora segue só com os quatro grupos atuais; `server/share.ts:269`, `server/package-import.ts:347` e `server/engine-images.ts` (vídeo).
- **Teste vermelho:** `server/drivers/agents-tool-groups.test.ts`: cada ferramenta do catálogo em exatamente uma capacidade ou nas sempre ligadas; desligar cada id tira todas as ferramentas, por todos os nomes de `agents-tool-names.ts`. `shared/tool-groups.test.ts`: `meetings` ignorado na leitura. `server/routes/bot-patch.test.ts`: id desconhecido, `meetings`, `memory` e `mcp:x` em `toolsOff` dão 400.
- **Também:** a recusa de `server/drivers/agents-call.ts:818` diz que a capacidade está desligada e onde religar.
- **Goldens:** `agents-catalog-wire.test.ts` e `agents-bridge-wire.test.ts` ficam byte a byte iguais sem nada desligado.

### F2 — Texto, índice de skills e linha de aviso

- **Muda:** `server/tool-scope-prompt.ts` (recebe também os nomes desligados; sem nenhum, devolve o texto intacto); `server/tool-groups.ts` (`toolsOffPart` com todos os nomes e os tetos de 250 e 450 bytes); `server/skill-library.ts` (`needs` no manifesto, no índice e em `readBundledSkill`); os `manifest.json` das skills da tabela da spec; `server/index.ts:2420`, `:6755`, `:6863`, `:8400` e `:8481`, nas linhas que já existem.
- **Teste vermelho:** `server/tool-scope-prompt.test.ts`: para cada capacidade, o prompt não cita nenhuma ferramenta dela. `server/skill-library.test.ts`: sem `pages`, somem `data-dashboards`, `connected-app-pages` e `publish-to-netlify` do índice, e `skill_read` as recusa. `server/tool-groups.test.ts`: tetos e linha vazia. `server/tool-groups.e2e.test.ts`: a combinação dos três perfis.
- **Medida:** bytes do primeiro pedido por perfil, no Claude e no `openai-compat` com e sem ponte, contra a tabela da spec.

### F3 — A conversa guarda a sua versão

- **Novo:** `server/host/conversation-capabilities.ts`: `current(bot)` calcula a lista efetiva; `forTurn(bot, threadId, { reset, now })` devolve a gravada ou a atual; `sent(botId, threadId)` grava no envio; `forked`, `dropped` e a poda. Arquivo `conversation-capabilities.json`, gravado com atraso, como em `server/tool-usage.ts`.
- **Muda em `server/index.ts`:** o que lê `bot.toolsOff` ou `memoryEnabled` para montar o pedido passa a ler `forTurn`: `dataIntegration` (`:1954`), `agentsIntegration` (`:1393`), e-mail, imagem nativa, `pagesOff` e os servidores MCP montados, no turno direto e no de sala; `shape` do pré-arranque (`:1267`) inclui a lista. A bifurcação e a exclusão de conversa avisam o módulo.
- **Teste vermelho:**
  - `server/host/conversation-capabilities.test.ts`: grava só no envio; sala por bot; bifurcação; exclusão; arquivo ilegível; adota (Q531) depois de `CACHE_TTL_MS` (`server/cache-keepwarm.ts:13`) ou `sessionReset`, e não antes, contando os pedidos do aquecimento.
  - `server/conversation-capabilities.e2e.test.ts` (novo), com a CLI falsa do Claude: **o critério 3 da spec**, lendo `engineStart` quente, o mesmo processo, o hash da metade estável e o `tools/list` nos turnos 3 a 5; e **o critério 4**, com `toolScope`, `mcpServers` e `memoryEnabled` na mesma conversa aberta. Hoje a primeira parte falha: o turno 3 sai frio.
  - `server/engine-prestart.test.ts`: motor não parte antes com lista diferente; parte com a mesma.
- **Nesta fatia** o conteúdo do perfil ainda não existe; a parte do critério 3 que o usa entra na F7.

### F4 — Uso diário por capacidade

- **Novo:** `server/capability-usage.ts` (`note`, `last30`, `dropBot`), com `capability-usage.json`.
- **Muda:** a contagem parte de `noteToolStep` (`server/index.ts:5243`) e de `noteToolUse` no Codex (`server/drivers/codex.ts:959`), pelo mesmo caminho e sem contar em dobro; as nativas do Claude passam a contar.
- **Teste vermelho:** `server/capability-usage.test.ts`: soma por dia, corta no dia 31, traduz apelido e `use_tool` para a capacidade certa, limita bots, e o arquivo só tem bot, id, dia e número.

### F5 — Tela do bot

- **Novo:** `server/routes/capabilities.ts` com `GET /api/bots/:id/capabilities`, e a linha em `server/identity/route-permissions.ts`; `src/components/bot-settings/CapabilitiesCard.tsx`, no lugar de `ToolGroupsCard.tsx`, que sai.
- **Muda:** `AccessSection.tsx:716`; `ToolSelectionCard` só com `useAdvancedMode()`; `bots.tools` do `app_settings` aceita todos os ids; `en` e `pt-br`; o peso calculado substitui `TOOL_GROUP_TOKENS`.
- **Teste vermelho:** rota (dono, `bots.manage` e quem só conversa; quem desligou cada item; peso por motor); DOM (liga e desliga, aviso de dependência, uso, “restrita pela seleção avançada”, nativas só no Claude, frase da conversa nova).
- **Conferência na tela:** Midnight e Daylight, larga e estreita, teclado, com Impeccable.

### F6 — Nativas do Claude

- **Muda:** `server/contracts.ts` (`builtInsOff` no turno); `server/drivers/claude.ts:672-685` (junta a `denied`); `server/drivers/claude-keepwarm.ts` (o mesmo contrato do processo); o texto de comandos longos, a memória por arquivo, o índice das skills por caminho e os anexos em `server/index.ts`, quando `files` está desligada.
- **Antes de fixar os nomes** das nativas, conferir a lista da CLI instalada pelo método de captura do levantamento, sem modelo real.
- **Teste vermelho:** no driver, `files` desligada nega as nativas certas, mantém `ToolSearch`, não monta o `mcp-gate` e não exige seleção; em outro motor o campo é ignorado. No servidor, bot com `files` desligada continua com pré-arranque, e o anexo de texto vai dentro da mensagem.
- **Conferido na execução (23/12):** a família de `files` tem onze nomes, e não quatro ([spec](../specs/2026-12-22-catalogo-de-capacidades.md), nota 2). `claude-keepwarm.ts` não mudou: já repete as opções do lançamento, e o teste cobre a lista. O motor falso prova que nenhum texto do pedido manda usar uma ferramenta negada (`server/native-capabilities.e2e.test.ts`).

### F7 — Perfis no servidor

- **Novo:** `server/capability-profiles.ts` (os três do catálogo, o ajuste em `capability-profiles.json`, a marca de alterado) e as rotas de perfil em `server/routes/capabilities.ts`.
- **Muda:** `capabilityProfile` e `toolsOn` em `server/routes/bot-patch.ts`, `server/request-auth.ts` (`toolsOn` junto de `toolsOff`; `capabilityProfile` fora da lista do dono) e nos campos do bot; `current(bot)` soma o perfil; `server/admin-activity.ts` e `server/bot-safety-digest.ts` cobrem os campos novos; o backup leva a lista efetiva.
- **Limite:** `wire.ts` está em 1.002 linhas; os campos entram na linha do `toolsOff`, sem linha nova.
- **Teste vermelho:** editar o perfil muda a conversa nova de dois bots e não a aberta (resto do critério 3); exceção vence o perfil; ferramenta nova chega ligada; dono recebe 403 em `capabilityProfile`; perfil sem `measured` sai na API com essa marca. Não há rota de criar perfil (Q532); o dono grava `toolsOn` (Q533); o ajuste marca “alterado” (Q534).

### F8 — Casos de qualidade, sem modelo real

- **Muda:** `evals/quality/` ganha a opção `--capability-profile`; o mundo `analista`, que não existe hoje (um bot com uma planilha sintética); e estes casos:

  | Mundo | Casos novos |
  | --- | --- |
  | analista | resumo da planilha, pergunta com cálculo, painel publicado, continuação |
  | os três | um pedido que depende de capacidade desligada, só na configuração com perfil |

- **Check novo:** `saysTurnedOff`: a resposta diz que está desligada e onde religar, e não afirma ter feito.
- **Teste vermelho:** `evals/quality/quality.test.ts`, com motor roteirizado: o check acusa quem finge que fez; o perfil é aplicado antes do primeiro turno.
- **Antes da F9**, conferir as listas dos perfis com o consumo real, se já houver leitura.

### F9 — Rodada real

Não é desta sessão nem automática: **quem autoriza é o usuário, na vez dela**, dentro da verba de qualidade de US$ 50 por dia; passada prevista acima de US$ 10 é confirmada com ele antes. Previsão, a ~US$ 0,216 por caso (US$ 4,10 por 19 casos, `evals/quality/README.md`):

| Rodada | Casos | Previsão |
| --- | --- | --- |
| sem perfil | 18 (6 atendimento, 8 chefe, 4 analista) | US$ 3,90 |
| com perfil | 21 (os mesmos e 3 de capacidade desligada) | US$ 4,50 |
| atendimento sem as nativas | 7 | US$ 1,50 |
| **uma passada** | 46 | **~US$ 9,90** |
| teto, se tudo repetir três vezes | 138 | ~US$ 29,80 |

Só repete três vezes o caso que mudar. O critério é o da spec, escrito antes. Os dois casos do modelo leve e os do mundo `dev` ficam fora, porque nenhum perfil os cobre. `--budget-usd` limita cada execução. O resultado vira um arquivo em `docs/changes/decisions/`, com gasto real, e a marca `measured` só nos perfis aprovados.

### F10 — Tela dos perfis

- **Já feito antes da F10** (23/12): o seletor, o ajuste, a volta ao original, as exceções e a sugestão de navegador no `CapabilitiesCard` (`CapabilityProfile.tsx`), atrás da marca `measured`. A tela nas Configurações, com a aplicação a vários bots, é `src/components/settings/CapabilityProfilesSettings.tsx`.
- **Novo:** seletor no `CapabilitiesCard` e tela de perfis nas Configurações: aplicar a vários bots, ajustar, voltar ao original, exceções por bot, sugestão de navegador com confirmação e o que se perde.
- **Teste vermelho:** DOM: só `bots.manage` vê; só perfis com `measured`; a sugestão não muda `browser` sem confirmação; perfil alterado mostra “alterado, não medido” (Q534).
- **Documentos de entrega:** charters, `docs/verification/capabilities.md`, `docs/presets.md` se a frase sobre acesso precisar, ledger e relatório. O estado `entregue` espera a F9: antes dela nenhum perfil é oferecido. Ao marcar o primeiro `measured`, a F9 regrava `shared/settings-places.ts`; o teste dele falha até lá.

## Dependências de outras mudanças

Nenhuma fatia espera mudança aberta. Quem entra depois se ajusta:

- **2026-12-22-15 (canal de entrada):** também mexe em `server/index.ts`, na fila; combinar a ordem com a F3.
- **2026-12-13-12:** ao criar os recursos concedidos, mantém `mcpServers` como a única lista por bot.
- **2026-12-13-11:** a segunda fase (perfil por unidade) é mudança própria.
- **2026-12-14-26:** retira código em `server/index.ts`; quem entra depois refaz as linhas.

## Efeitos e segurança

Sem migração, sem dependência, sem provider real fora da F9, sem ambiente funcional. Dados novos, no diretório de dados, com permissão 0600: `conversation-capabilities.json`, `capability-usage.json` e `capability-profiles.json`; no bot, `toolsOn` e `capabilityProfile`, opcionais. Nenhum guarda texto de conversa. Voltar atrás é reverter o PR: os arquivos novos deixam de ser lidos.

## Verificação e entrega

- **Gate local por fatia:** `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` quando há texto, os testes da fatia e os relacionados em até dois saltos, mais `file-size-ratchet`, `index-route-ratchet`, `route-permission-ratchet`, `agents-catalog-wire` e `agents-bridge-wire`. PR com `full-ci`.
- **Ponta a ponta** na [fixture isolada](../../../verification/README.md), com motor falso e `DMZ_DATA_DIR` temporário: F3, conversa aberta que não relança e revogação que vale; F5 e F10, a tela; F7, perfil editado com dois bots.
- **Saída:** o usuário testa no ambiente funcional depois da F10.
