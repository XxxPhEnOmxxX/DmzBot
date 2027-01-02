# 2027-01-02-06 — Studio 2: engrenagem, observabilidade e continuidade

**Situação:** proposta, espera a aprovação do usuário.

[Registro](../../../changes/registro/2027-01-02-06.md) · [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md) · [plano](../plans/2027-01-02-studio-2-engrenagem-e-operacao.md)

Nenhuma pergunta nova ao usuário. Resolvido pelo que ele já decidiu, e dito a ele na aprovação:

- **Quem responde por um setor vê a engrenagem** (Q22), só com a fila e os resultados dos setores dele.
- **“Devolvida”** é a demanda reaberta depois de encerrada ou parada (evento `reopened`).
- **Ausência:** a pessoa, ou quem a administra, marca “ausente até” uma data.
- **O suplente não responde sem assumir:** assume e autoriza de novo; o responsável retoma quando voltar.

## Objetivo e experiência

Achar o que parou e quem responde. A **engrenagem**, no canto superior direito, reúne o que se acompanha e o que se configura na instalação. O nó com problema ganha uma marca; o setor fechado mostra o que há dentro. Cada automação pode ter um suplente.

## Escopo

Fora: fim dos modos (02); painel e canvas (03); Biblioteca e catálogo (04); alçada e ordem de chamada (14); topo e menu da foto (08). Sem limite de gasto novo, sem ligar `features.singleLine`, sem linha de suplente, sem número por pessoa.

## Para onde vai cada página

São 22 (`src/components/settings/settings-index.ts`), 17 com dono “instalação”. As permissões não mudam.

- **Engrenagem:** `devices`, `data`, `features`, `storage`, `ai`, `desktops`, `usage`, `people`, `profiles`, `audit`, `security`, `installations`.
- **Engrenagem, menos o que é da pessoa:** `overview` (o bot padrão na barra vai para a conta), `bots` (“Sobre você” e e-mails de ausência vão para a conta), `vault` (os próprios logins vão para a conta).
- **Nó da empresa e do setor:** `groups`, em “Gerenciar setores”, que abre a mesma página.
- **Conta:** `transfer` (traz os apps de IA da pessoa), `account`, `app`, `general`, `appearance`, `privacy`.

Quem não tem engrenagem continua vendo no menu da conta `overview`, `bots`, `vault` e `groups`, como hoje. Nenhuma se perde.

## Design

**Engrenagem.** É a `SettingsWindow` de hoje, com as páginas da instalação e o grupo “Acompanhar” (`queue` e `results`, novas, mais `usage` e `audit`). Aparece para quem abre alguma página dela, tem `org.manage` ou `bots.manage`, ou responde por um setor. Saúde do servidor é o que já existe (versão, atualização, disco) e as linhas da fila sobre a instalação. Não há backup no app (`route-permissions.ts` desliga `/api/workspace-backup/*`).

**Fila (`GET /api/operations`).** Derivada a cada leitura, sem tabela. Cada linha diz o motivo, desde quando, o nó e onde resolver.

| Linha | Fato | Quem vê | Some quando |
| --- | --- | --- | --- |
| Canal fora ou pede alguém | `standingOfMessenger`/`standingOfEvent` (`down`, `needs-someone`) | quem pode alterar o canal | volta ou é desligado |
| Conexão pede login ou recusada | saúde da conexão; login OAuth `needs-sign-in` | compartilhada: `connectors.manage`; própria: só a pessoa | conecta ou sai |
| Automação falhou | `routineHealthOf` com falha seguida | quem a vê (ADR 0027; em resumo, só o nome) | conclui uma vez ou é desligada |
| Automação parada ou esperando sim | `pausedReason`; pendência do mandato | responsável, suplente e quem pode assumir | retomada, respondida ou vencida |
| Demanda vencida | aberta com `dueAt` passado | quem a lê inteira (`demands/view.ts`) | encerra ou muda o prazo |
| Demanda parada | `status` `stalled` | quem a lê, inteira ou em resumo | sai de `stalled` |
| Bot esperando você | pedidos da caixa de entrada; conexões pedidas (`asks`) | quem já pode responder | respondido |
| Item incompleto | setor em montagem (`warnings`), bot ou item em rascunho (04), canal `draft`, segredo `missing` | quem administra o item | completado |
| Testes falharam ou skill proposta | resultado de `bot-tests` e propostas pendentes da 04 | quem edita o bot | passa, ou a proposta é respondida |
| Chamada sem resposta | chamada `exhausted` da 14 | quem responde pelo setor do bot e quem lê a demanda | alguém responde ou ela é cancelada |

Demandas só entram com `features.singleLine` ligada. A saúde das conexões hoje não é gravada (`server/index.ts` cria o módulo com `dataDir: null`); passa a ser, só pelo uso real.

Fonte que falha vem em `unavailable`: a tela diz o que não leu, nunca “nada pede ação”. Relê nos avisos ao vivo e a cada 60 s enquanto visível, com ETag.

**Sinais.** A marca sai das mesmas linhas, em duas formas (“falhou/fora” e “incompleto”), com texto (“Pede ação”, “Pede ação dentro: N”). Nó fechado soma o que há dentro, como `markedPlaces` (`src/lib/studio/marks.ts`). Vale no mapa, no canvas da 03 e na lista, e alimenta a ordem “o que pede ação primeiro”.

**Resultados (`GET /api/operations/results?days=7|30&unit=`).** Por setor (o da demanda, o do bot dono ou “Sem setor”):
- concluídas: encerradas como `done` no período;
- devolvidas: com evento `reopened`;
- levadas a uma pessoa: com evento em que o próximo passo era de uma pessoa (`demand_events.owes`), contando a que subiu ao bot de recurso como a mesma;
- tempo até resolver: mediana entre abrir e concluir.

Vê `bots.manage` ou `org.manage` (todos) e o responsável (os seus). A resposta não traz pessoa, título nem id de demanda. Aparece também no painel do setor. Com as demandas desligadas: “As demandas estão desligadas nesta instalação; não há resultados”, sem zeros. Ligadas e sem dado: “Nenhuma demanda no período”. Os números são dos registros que restam: encerradas saem em 30 dias.

**Uso e custo.** A página `usage`, com `GET /api/usage?groupBy=group` que já existe, só para `usage.manage`.

**Suplente.** Uma pessoa por rotina, webhook, evento de app, canal de evento ou gatilho de canal, em `automation-alternates.json` (como `mandates.json`: cobre os cinco sem mudar cinco esquemas).
- Define o responsável ou quem pode assumir, na tela ou na conversa (`set_alternate`).
- Candidato é quem passaria em `mayTake` e vê a automação ao menos em resumo. Rotina privada de outra pessoa não tem suplente.
- É chamado quando ela pausa por falta do responsável (desativado, sem permissão ou acesso) e quando ele está ausente com algo esperando. “Ausente até” fica no mesmo arquivo, por pessoa (operação `set_away`). A ordem de chamada da 14 pula quem está ausente, como pula convidado e desativado.
- Chamar é uma linha na fila e um aviso, só com o nome. **Não dá autoridade.** Para agir, assume pelo caminho de hoje e dá um mandato novo: o mandato é a intenção de quem o deu, sobre o que essa pessoa pode (ADR 0021, 5.3). Alçada que a 14 der numa ligação segue o caminho dela. Canal e gatilho se assumem na tela deles.
- Suplente que deixa de poder vale como nenhum. Trocar o responsável ou apagar a automação apaga o registro.
- Sem suplente, como hoje: pausa e espera quem assuma.

## Segurança e operação

As rotas novas exigem sessão de pessoa (nunca token) e conferem linha a linha, com os predicados das telas atuais. Linhas não trazem conteúdo, segredo nem texto de erro. Definir suplente e ausência vai para a Auditoria.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 Nenhuma página se perde | A1 em cada perfil, toda página visível hoje abre pela engrenagem, pela conta ou pelo nó |
| R2 Engrenagem por permissão | A2 membro sem responsabilidade não a vê e as rotas novas respondem vazio ou 404 |
| R3 Fila derivada e filtrada | A3 cada tipo aparece para quem pode e não para outro; A4 resolvido o fato, some; fonte que falha aparece como não lida |
| R4 Sinais | A5 nó marcado e setor fechado mostra o de dentro |
| R5 Resultados por equipe | A6 os quatro números saem dos eventos, sem pessoa; A7 desligadas, há aviso e nenhum zero |
| R6 Suplente | A8 desativado o responsável, o suplente é chamado, não age antes de assumir e não herda o mandato |
| R7 Custo | A9 sem `usage.manage`, nada de custo ou tokens |

Impacto visual D3. Telas em Marinho e Marfim, larga e estreita, com dados de teste.

## Emendas

- ADR 0021: suplente (quem se chama; nenhuma autoridade nem mandato herdado).
- `DESIGN.md` 2 (engrenagem e conta) e 18 (marcas).
- Charters de interface e de servidor; `shared/settings-places.ts` regenerado.
