# Spec — Limites de gasto e tokens por pessoa no modo servidor (2026-12-14-02)

Mudança [2026-12-14-02](../../../changes/README.md), feature de Provedores e ferramentas; toca Identidade e acesso e Servidor e conversas. Decisões no [grilling](../../../../.superpowers/sdd/2026-12-14-02-limites-por-pessoa/grilling.md) (Q206 a Q220) e em [`decisions.md#planos-da-14-15-e-14-16-e-q221`](../../../changes/decisions.md#planos-da-14-15-e-14-16-e-q221). Base factual: o inventário só de leitura da mudança (scratch) e o código da `main` depois da 2026-12-13-05 e da 2026-12-14-13.

## Objetivo e experiência

No modo servidor, quem gerencia o consumo (`usage.manage`) define quanto cada pessoa pode gastar com IA, em dólares e em tokens, por dia e por mês. O padrão vem do perfil da pessoa, e uma exceção por pessoa vale por cima dele. Cada gasto conta para quem pediu o turno. Ao chegar no limite, o que conta para a pessoa para, ela sabe por quê e quando volta, e vê o próprio consumo. O modo local fica como está.

**Personagens**
- **Olívia, com `usage.manage`:** define que o perfil Membro gasta até US$ 5 por dia e US$ 60 por mês, e dá ao Beto uma exceção de US$ 20 por dia.
- **Ana, Membro:** conversa com o bot de vendas. No meio da tarde chega a 80 % do limite do dia e recebe um aviso. Ao chegar a 100 %, a próxima mensagem é recusada com “Você chegou ao seu limite de gasto de hoje (US$ 5,00). Ele volta às 00:00 UTC.” A rotina diária que ela criou também não roda até o limite voltar. Em Configurações ela vê quanto gastou hoje e no mês e qual é o limite.
- **Beto, Membro com exceção:** segue usando até US$ 20 por dia.
- **Diego, dono do servidor:** não tem limite pessoal, mesmo que alguém o configure.
- **Bot de vendas com teto próprio de US$ 50 por dia:** continua valendo. Vale sempre o menor dos três tetos (servidor, bot, pessoa).

## Escopo

**Entra**
- A chave da pessoa (`p_`, ADR 0011) nas linhas novas do registro de uso (Q206).
- A pessoa de cada gasto pelo “quem pediu” da 05 (Q207).
- Limites por pessoa de gasto (USD) e tokens, por dia e por mês UTC (Q208 C).
- Padrão por perfil e exceção por pessoa no `config.json`, editados por `usage.manage` (Q211); o dono isento (Q212).
- O limite pessoal interrompe tudo o que conta na pessoa (Q209); o menor dos três tetos vale, e o repasse conta na origem e no teto do bot de destino (Q210).
- Recusa `spend_cap` com `scope: "person"` e frases novas traduzidas (Q214).
- A pessoa vê o próprio consumo e limite e recebe os avisos de 80 % e de limite atingido; `usage.manage` também (Q215).
- Mudança de limite na Atividade (`budget.update`); recusa sem linha de auditoria (Q216).
- Teto global de bancos DuckDB abertos pela memória da máquina (Q217, Q134 da 14-13).
- A correção do comentário de `server/config.ts` sobre `budgets` (Q213).

**Fica fora**
- Turnos, upload e conexões simultâneas por pessoa: 2026-12-14-17 (Q208 C, Q218, Q219).
- Cota de disco: 2026-12-12-09.
- As mensagens anteriores em inglês de orçamento, teto, upload e perfis: correção própria (Q214).
- O orçamento mensal do servidor (`budgets`) continua como está (Q213).
- Gasto do broker por pessoa: o broker não mede gasto (ADR 0012).
- Modo local e Cloud: nada muda.

## Design

### Quem paga cada gasto

- **Registro de uso:** `UsageRow` (`server/usage-ledger.ts`) ganha o campo opcional `person` com a chave `p_`, gravado só no modo servidor e só quando o turno tem quem pediu. O e-mail continua como está. O formato do arquivo mensal (`<data>/usage/<AAAA-MM>.jsonl`) é aditivo.
- **Origem da pessoa (Q207):** o `actor` que a 05 grava no início do turno (`turnActorOf`):
  - mensagem de uma pessoa: quem a enviou;
  - rotina ou webhook: o autor (`createdBy`);
  - repasse entre bots: a pessoa de origem da cadeia;
  - turno sem pessoa (API do bot, runtime externo sem repasse, mensagens de mais de uma pessoa no mesmo turno): `person` vazio, e o gasto conta só nos tetos do bot e do servidor.
- **Trabalhos laterais** (títulos, memória, sugestões) herdam a pessoa do turno pai, como a atribuição de hoje herda o e-mail. Eles somam no consumo da pessoa, mas o portão pessoal não os recusa: a recusa acontece na entrada do turno.
- **Linhas antigas** (só e-mail, sem `person`) não contam para limite pessoal (Q206).

### Limites e onde moram

- **`config.json` → `usageCaps`** ganha dois mapas opcionais, com o mesmo formato de teto de hoje (`dailyUsd`, `monthlyUsd`, `dailyTokens`, `monthlyTokens`, cada um opcional):
  - `profiles[<id do perfil>]`: o padrão do perfil;
  - `people[<chave p_>]`: a exceção da pessoa, que vale campo a campo por cima do padrão do perfil.
- **Limite efetivo de uma pessoa:** para cada campo, a exceção da pessoa, senão o padrão do perfil dela, senão sem limite. O perfil `owner` não tem limite pessoal: a configuração dele é ignorada e a tela não oferece. Um perfil apagado deixa a entrada órfã sem efeito.
- **Quem edita:** `usage.manage`, pelo mesmo caminho dos tetos de hoje (`PUT /api/usage/caps` e `PUT /api/config` campo `usageCaps`).
- **Sem migração** do `identity.db` (Q211).

### Soma e portão

- **Soma por pessoa:** o motor de tetos (`server/usage-caps.ts`) ganha o escopo `person`, somando as linhas com `person` igual à chave, em USD e tokens (entrada nova + saída, como hoje), por dia e mês UTC, com o mesmo cache e as linhas ainda não gravadas que já conta.
- **Portão:** nos mesmos pontos onde o turno já passa por `usageCapGate.assertTurn` ou `refusal` (envio direto, `beginTurn`, turno de membro em sala, webhook enfileirado, rotina agendada, repasse), o portão confere também o limite pessoal da pessoa do turno.
- **O limite pessoal interrompe tudo o que conta na pessoa (Q209):** a regra `stops` (`unattended`/`everything`) não se aplica a ele.
- **O menor vale (Q210):** servidor, bot e pessoa são conferidos juntos, e a recusa nomeia o teto que bateu primeiro. O repasse conta na pessoa de origem e também no teto do bot de destino, como hoje.
- **Rotina agendada** cuja pessoa está no limite: pulada e contada como `missed`, como o teto de hoje.
- **Repasse barrado:** o texto ao modelo segue o molde de `usageCapGate.handoff`.
- **Contagem com atraso (Q220):** o custo é lançado no fim do turno. Turnos em paralelo da mesma pessoa podem passar todos antes de o limite aparecer; o excesso é limitado pelas conversas paralelas por bot e pelos tetos de bot e servidor, até a 2026-12-14-17. Risco registrado no charter.

### Recusa e avisos

- **Recusa (Q214):** 409 com `code: "spend_cap"`, `scope: "person"`, `resetsAt` e a chave de frase `serverError.usage.personCap` (com `{period}`, `{limit}` e `{resetsAt}`), traduzida em `en` e `pt-br`, sem “dono” nem “admin”. Os consumidores atuais de `spend_cap` (API do bot, metas, orquestração, recuperação de rotina, trabalhos laterais, pergunta lateral) seguem funcionando sem mudança. Webhook enfileirado: 429, como hoje.
- **Avisos (Q215):** ao chegar em 80 % e em 100 % de cada limite pessoal, um aviso por limite, por período e por pessoa (marcas em `<data>/usage/cap-notices.json`, no molde dos tetos de hoje). O aviso vai à própria pessoa e a quem tem `usage.manage`, traduzido, sem conversa (no molde do D8 da 04).
- **Registro (Q216):** a mudança de `usageCaps.profiles` e `usageCaps.people` aparece na Atividade como `budget.update`, com antes e depois. A recusa não gera linha de auditoria nem de atividade.

### O próprio consumo

- **`GET /api/usage/me`** (nova, regra `base`, só no modo servidor; fora dele responde 404): devolve à própria pessoa `{ today: { usd, tokens }, month: { usd, tokens }, limits: { dailyUsd?, monthlyUsd?, dailyTokens?, monthlyTokens? }, resetsAt: { day, month }, exempt: boolean }`. Nunca devolve o consumo de outra pessoa nem detalhes de conversa.
- **Telas:**
  - **Configurações → Gastos** (`usage.manage`): o cartão novo “Limites por pessoa”, com o padrão de cada perfil (o dono aparece como isento) e a lista de exceções por pessoa (adicionar, editar e remover), com os estados carregando, vazio, erro com “Tentar de novo”, salvando e salvo.
  - **Configurações → Meu consumo** (toda pessoa, no modo servidor): gasto e tokens de hoje e do mês, o limite e quando volta, ou “Sem limite”.

### Teto de bancos DuckDB (Q217)

- O motor de dados (`server/data/engine.ts`) passa a ter um orçamento global de memória: a soma do `memory_limit` das instâncias abertas fica abaixo de metade da RAM da máquina, com uma variável de ambiente para o operador mudar a fração.
- Ao abrir uma camada além do orçamento: fecha a instância parada há mais tempo (as que não estão em consulta). Se todas estiverem em uso, a abertura é recusada com uma frase traduzida (“Os dados estão ocupados agora; tente de novo em instantes.”), sem derrubar o servidor.
- Vale nos dois modos, porque protege o processo; no modo local, com uma camada por bot, o comportamento visível não muda.

## Interfaces e UX

| Rota | Mudança | Permissão |
| --- | --- | --- |
| `GET /api/usage/me` | nova | `base`, só no modo servidor |
| `GET` e `PUT /api/usage/caps` | o corpo ganha `profiles` e `people` | `usage.manage` |
| `PUT /api/config` campo `usageCaps` | idem | `usage.manage` |
| recusa de turno | `spend_cap` com `scope: "person"` | — |

- Frases novas em `serverError.usage.*`, nos avisos e nas duas telas, em `en` e `pt-br`.
- Valores em USD com duas casas e tokens com separador de milhar pela língua da pessoa; datas pela língua da pessoa.
- A galeria (`identity-preview`) ganha os estados do cartão “Limites por pessoa” e de “Meu consumo”.

## Segurança e operação

- Ninguém lê o consumo de outra pessoa sem `usage.manage`.
- Um limite nunca trava o dono do servidor.
- `person` no registro é a chave `p_`, não o e-mail; nada de conteúdo de conversa no registro.
- **Compatibilidade:** o registro e o `config.json` são aditivos. A Tarefa 0 confere como a versão anterior lê um `usageCaps` com `profiles` e `people` (o esquema de hoje é `.strict()`); se ela recusar o arquivo, isso vai ao charter como limite de volta de versão, aceito porque não há instalação no modo servidor.
- O teto de DuckDB troca uma queda do processo por memória por uma recusa de abertura.

## Verificação e mudança

| Decisão | Prova |
| --- | --- |
| Q206, Q207 | linhas novas com `person` pelo `actor`; repasse com a pessoa de origem; turno sem pessoa sem `person`; trabalho lateral herda |
| Q208 C, Q211, Q212 | limite efetivo campo a campo (exceção sobre perfil); dono isento; perfil apagado sem efeito |
| Q209, Q210 | rotina da pessoa no limite não roda; o menor dos três tetos vale; repasse conta na origem e no bot de destino |
| Q214 | 409 `spend_cap` com `scope: "person"` e frase traduzida; consumidores de `spend_cap` sem mudança |
| Q215 | `/api/usage/me` só da própria pessoa; avisos de 80 % e 100 % à pessoa e a `usage.manage`, uma vez por período |
| Q216 | `budget.update` com antes e depois de `profiles` e `people`; nenhuma linha de auditoria na recusa |
| Q217 | orçamento de memória do DuckDB: fecha a parada mais antiga, recusa com todas em uso |
| modo local | sem `DMZ_MODE=server`, a bateria de consumo e tetos passa sem mudar expectativa |

**Critérios de aceite**
1. No modo servidor, a Ana com limite de perfil é recusada ao passar do limite, com a frase traduzida e quando volta; a Carla, sem limite, segue.
2. A exceção do Beto vale por cima do perfil; o Diego (dono) nunca é recusado por limite pessoal.
3. A rotina da Ana não roda com ela no limite; o repasse iniciado por ela conta para ela.
4. A Ana vê o próprio consumo e limite em “Meu consumo” e recebe os avisos; a Olívia também recebe.
5. A Olívia define padrões e exceções em Gastos, e a mudança aparece na Atividade.
6. Abrir camadas DuckDB além do orçamento fecha a parada mais antiga, ou recusa sem derrubar o servidor.
7. O modo local não muda.

## Decisões desta spec

As do grilling (Q206 a Q220, com a Q208 C) e, do orquestrador:
1. Trabalhos laterais somam no consumo da pessoa, mas não são recusados pelo portão pessoal.
2. O teto de DuckDB usa metade da RAM como padrão, ajustável por variável de ambiente.
3. A rota `/api/usage/me` responde 404 fora do modo servidor.
