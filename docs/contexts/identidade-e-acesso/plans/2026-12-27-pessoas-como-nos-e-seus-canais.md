# Plano — Pessoas como nós, com os canais delas (2026-12-27-90)

Mudança [2026-12-27-90](../../../changes/registro/2026-12-27-90.md). [Spec](../specs/2026-12-27-pessoas-como-nos-e-seus-canais.md). **Situação:** aprovado pelo Chefe em 2026-12-28, por [delegação](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). A T4b só existe com o sim do usuário à U3, dado em 2026-12-29 (`identity.db` 19). Conferido contra a `main` em 2026-12-28. Corrigido depois da revisão do Chefe no mesmo dia.

**Objetivo:** criar uma pessoa pelo mapa com setor e canais, e ver e cuidar dos canais dela no próprio nó.

**Arquitetura:** a leitura da 85 ganha lugares e itens de pessoa, tirados de funções que as telas de hoje já consultam. Um módulo novo do `identity.db` guarda o que foi pedido no convite e o aplica depois do aceite, pelo executor de estrutura e pelo convite de mensageiro que já existem. A tela usa a moldura e o `LinkMine` da 87. **Stack:** a do projeto, sem dependência nova.

## Regras de todos os passos

- Teste vermelho antes, com a saída lida; implementação mínima; verde; commit. Motor falso e canal simulado. Só o T12 usa serviço real, com o usuário presente.
- Ninguém recebe nome, estado ou contagem que as rotas de hoje neguem. Falha ao ler permissão é não.
- `server/index.ts`, `StudioPage.tsx` e `StudioTreeView.tsx` não crescem: código novo em arquivo próprio.
- A tela desenha `can` e não calcula permissão. Texto por `t()`, em `en.json` e `pt-br.json`. Só tokens; `ms-`/`me-`/`start-`/`end-`.
- Código e comentários em inglês. Exemplos de teste com processos diferentes.
- Versão do `identity.db`: **16**, dada pelo Chefe. A 14 está na `main` e a 15 é da T1 da 88, que entra antes.
- Commits `feat(identidade-e-acesso): … (2026-12-27-90)`; na tela, `interface-e-desktop`.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc`, `vaga pnpm lint` e, com textos, `pnpm i18n:check`.

## Arquivos disputados, um dono por vez

| Marca | Arquivos | Também usam |
| --- | --- | --- |
| [db] | `server/identity/db.ts` | 88 T1, 96, 97 |
| [srv] | `server/studio/{structure,view}.ts`, `server/host/studio-host.ts` | 87, 88, 89, 96 |
| [org] | `shared/org.ts`, `server/host/org-host.ts` | 81, 88 T1 (retomada em 28/12) |
| [perm] | `server/identity/route-permissions.ts` | 84, 87, 88, 95 a 97 |
| [aud] | `shared/identity/audit-events.ts` | 84, 88, 95 a 97 |
| [msg] | `server/identity/messenger-people.ts`, `server/host/messenger-host.ts`, `server/routes/messengers.ts` | 84, 95, 96, 97 |
| [idx] | `server/index.ts`, `server/identity/service.ts` | 81, 88, 89 |
| [tree] | `src/lib/studio/{tree,detail}.ts`, `src/lib/studio/config/open-*.ts` | 87 |
| [page] | `StudioTreeView`, `StudioList`, `NodeMenu`, `UnitMenu`, `PersonNode` e `families` em `src/components/studio/`; `src/lib/studio/fixtures.ts` | 86, 87, 88 |
| [loc] | catálogos | todas |
| [ds] | `DESIGN.md` | 87, 88, 89 |

## Ordem

| Passo | Em uma linha | Depende | Marcas |
| --- | --- | --- | --- |
| **Entrega A, servidor** | | | |
| T1 | Humano de recurso como lugar | combinar `shared/org.ts` com a T1 da 88 | srv org |
| T2 | Outras pessoas e convidados na leitura | T1 | srv |
| T3 | Canais como itens da pessoa | T2, T4, T5 | srv msg idx |
| T4 | Avisar o mapa e desfazer pela administração | — | msg perm loc |
| T4b | Uma conta, uma pessoa, entre canais do mesmo tipo | T4, T5; **U3 com sim** | db msg |
| T5 | Guardar o que foi pedido no convite | 88 T1 na `main` (versão 15) | db idx aud |
| T6 | Aplicar na chegada | T4, T5 | idx loc |
| T7 | Matriz por perfil, ponta a ponta e escala | T1 a T6 | — |
| **Entrega B, tela** | | | |
| T8 | Árvore: lugar folha, Outras pessoas e palavras | T3 | tree page loc |
| T9 | Nova pessoa | T5, T8 | page loc |
| T10 | Nó da pessoa aberto | T8; 87 T20 na `main` | tree page loc |
| T11 | Celular, navegador e documentos | T9, T10 | page ds |
| T12 | Prova real, **com o usuário presente** | T11; 94 e 95 provadas | — |

**Em paralelo:** T1 e T4 no primeiro dia, sem arquivo comum; T5 assim que a versão 15 entrar. Depois, T2 e T6. T3 sozinho em [srv], [msg] e [idx]. Na tela, T8 primeiro; T9 e T10 podem andar juntos se os catálogos e `NodeMenu.tsx` tiverem um dono por vez.

**Entregas.** A vai à `main` aos poucos: itens de uma família que a tela não conhece não podem aparecer, e por isso o T3 confere que `StudioTreeView` de hoje a ignora ou a mostra só pelo nome da família; se mostrar código cru, T3 espera o T8. B vai inteira.

## Entrega A — servidor

### T1 — Humano de recurso como lugar [srv] [org]

- **Arquivos:** `server/studio/structure.ts`, `server/studio/structure.test.ts`, `server/host/org-host.ts` e teste, `shared/org.ts`.
- **Consome:** `GroupWork { bot, person }`, `answersFor(unitId)`, `work` de `org.view`.
- **Produz:** em `OrgUnitView.work`, `turnsTo?: { id, name, active }`, a pessoa efetiva; ausente quando ela só responde por um setor acima que o leitor não gerencia. Na leitura, `StudioPlace { node: person, parent: bot, role: "resource" }`.
- **Teste vermelho:** pessoa escolhida aparece sob o bot; com `person: null`, quem responde pelo setor; vinda de setor acima não gerenciado, nenhum lugar e nenhum nome; desativada a escolhida, passa a quem responde; bot que o leitor não vê não ganha lugar; quem só é membro não recebe; com `features.singleLine` desligada, a leitura é igual à de antes; a pessoa que também é membro tem um nó e dois lugares.

### T2 — Outras pessoas e convidados [srv]

- **Arquivos:** `server/studio/people.ts` e teste (novos); `server/studio/{structure,view}.ts`, `server/host/studio-host.ts`.
- **Consome:** `may(auth, "people.manage")` e a lista de `administration` que `GET /api/identity/people` usa.
- **Produz:** `readPeople(viewer, deps, tree): { nodes, places }`. Nó `people:others` (`kind: "people"`, sob a empresa), só quando não vazio; pessoa convidada com `name` igual ao e-mail e `state: "invited"`. `can` da empresa, do setor e do nó `people` ganha `new_person`, permitido só por `people.manage`. No setor que o leitor não gerencia, o modal abre sem setor preenchido; como `receive_bot`, nenhuma operação tem esse nome.
- **Teste vermelho:** sem `people.manage`, nem nó, nem convidado, nem contagem; com ela, cada pessoa da tela Pessoas está em algum lugar, uma vez só em Outras pessoas; convidado com setor pedido fica em Outras pessoas, e o setor não aparece em lugar nenhum da resposta, para nenhum perfil; a própria pessoa continua onde está hoje; sem ninguém fora, o nó não existe.

### T3 — Canais como itens da pessoa [srv] [msg] [idx]

- **Arquivos:** `server/studio/person-channels.ts` e teste (novos); `server/identity/messenger-people.ts` e teste; `server/studio/view.ts`, `server/host/studio-host.ts`, `server/index.ts` só na ligação já existente dos canais.
- **Consome:** `of(personId)`, `mayManage`, contatos (`contacts.ref`), `arrivals`.
- **Produz:**
  - em `messengerPeople`, `linkedOn(channelId): string[]`, as pessoas cujo vínculo tem a `ref` de um contato daquele canal, com a mesma resposta de `personOf` que `…/contacts` usa;
  - o estado `asked` da própria pessoa: um canal de `of().channels` que está em `arrivals.of(me)` e não está vinculado. `GET /api/me/messengers` ganha `asked: true` nesse canal, para o `LinkMine`;
  - `readPersonChannels(viewer, deps, present): StudioItem[]`, família `person-channel`, id `<nó da pessoa>/person-channel/<web ou id do canal>`, `state` pela tabela da spec, no item, `can` com `unlink_from_channel` conforme `mayManage`; no nó da empresa, uma vez só, `invite_to_channel` para quem administra canais da organização (emenda de 2026-12-29). Nenhuma operação tem esses nomes.
- **Teste vermelho:** cada linha da tabela “Quem vê o quê” da spec; responsável de setor que vê o canal não recebe quem está vinculado; vínculo sem contato naquele canal não sai a quem administra; canal pessoal alheio nunca, nem com todas as permissões; conta a reconfirmar sai `again` à própria pessoa e `linked` a quem administra; `waiting`, `asked`, convite em aberto, vencido ou recusado não deixam rastro na leitura de quem administra; canal pedido que não atende a pessoa não aparece a ela, e passa a `asked` quando atende; quando ela também administra o canal, um item só; nenhum telefone, nome de mensageiro ou `ref` no JSON; banco dos canais fechado põe `person-channel` em `unavailable` e o resto da leitura sai.
- **Por ramo (emenda de 2026-12-29):** `foldBranches` e `?open=` passam a aceitar pessoa; o nó da própria pessoa vem sempre inteiro. **Teste vermelho:** para cada perfil, a contagem da pessoa fechada (`counts`) é a dos itens dela aberta; pedir uma pessoa que não se vê dá a mesma resposta que pedir uma inexistente.
- **Confere:** a tela de hoje com o item novo, antes de ir à `main` (ver Entregas).

### T4 — Avisar o mapa e desfazer pela administração [msg] [perm] [loc]

- **Arquivos:** `server/identity/messenger-people.ts`, `server/routes/messengers.ts`, `server/identity/route-permissions.ts`, `server/host/messenger-host.ts` e testes; catálogos do servidor.
- **Produz:** `studioChanged()` nas escritas de `bind`, `undo`, convite criado ou apagado, código oferecido e recusado; `unlinkFrom(by, channelId, personId): void`; `DELETE /api/messengers/:id/people/:person` (`base`; quem decide é `mayManage`), 200 `{ ok: true }`; aviso `server.messengers.unlinkedNotice` à pessoa.
- **Teste vermelho:** cada escrita acorda o quadro uma vez e uma leitura não; desfaz e a mensagem seguinte daquela conta já é de desconhecido; responsável de setor, canal pessoal alheio, pessoa não vinculada ali e inexistente recebem a mesma resposta 404, byte a byte; **no Telegram**, desfazer no canal da organização tira também o vínculo do canal próprio da pessoa e do outro canal da organização, e o aviso a ela diz isso; com espaço por canal, o vínculo do outro canal fica; encerra convite e código abertos daquela conta, de modo que um sim atrasado não a vincula; a pessoa recebe um aviso; auditoria com autor na mesma transação; token de script e turno de bot são recusados.

### T4b — Uma conta, uma pessoa, entre canais do mesmo tipo [db] [msg] — só com o sim da U3

- **Arquivos:** `server/identity/{db,messenger-people}.ts` e testes. Vai na versão 16 se a resposta vier antes da T5 ir à `main`; senão, na que o Chefe der.
- **Produz:** coluna `kind_ref` em `messenger_people`, a referência do identificador no espaço do tipo (`refOf("kind/<tipo>", id)`), e índice por ela; `bind` recusa com `taken` se outra pessoa a tem. Linha anterior fica nula e é preenchida na confirmação seguinte. O vínculo e a voz continuam por canal.
- **Teste vermelho:** dois canais do mesmo tipo com espaços diferentes: a mesma conta, já de uma pessoa, é recusada para outra por código, convite e à mão; a mesma pessoa se vincula nos dois; tipos diferentes com o mesmo número de identificador não se confundem; desfeito o primeiro, o segundo passa.

### T5 — Guardar o que foi pedido no convite [db] [idx] [aud]

- **Arquivos:** `server/identity/arrivals.ts` e teste (novos); `server/identity/{db,onboarding,service}.ts`, `server/routes/identity-admin.ts`, `shared/identity/{types,audit-events}.ts` e testes.
- **Produz:** as duas tabelas da spec; `inviteRequestSchema` com `arrival: { unit?: string; role?: "member" | "responsible"; channels?: string[] (até 20, sem repetição) } | null`, opcional; `createArrivals(context, deps)` com:
  - `check(by, wish): "denied" | "missing" | null`, a mesma regra de `setPerson` e de `mayManage`;
  - `keep(by, personId, wish | null)`, dentro da transação do convite;
  - `of(personId): { unit, role, unitState, channels: { id, state }[], by } | null`;
  - `waiting(): string[]`, pessoas ativas com algo em `waits`.
- **Teste vermelho:** banco na versão anterior abre na nova sem perder nada, e queda no meio deixa a anterior inteira; setor que quem convida não gerencia, “responsável” sem `org.manage` e canal que não administra recusam antes de criar a pessoa e de mandar e-mail; canal pessoal é “não encontrado”; renovar sem o campo mantém, com `null` apaga, com outro pedido troca pedido e autor; cancelar o convite apaga as linhas; canal removido sai do pedido; a reautenticação continua exigida; a auditoria traz ids e nunca o e-mail; a tela Pessoas de hoje continua convidando sem o campo.

### T6 — Aplicar na chegada [idx] [loc]

- **Arquivos:** `server/host/arrival-host.ts` e teste (novos); `server/routes/identity-public.ts`, `server/index.ts` (uma ligação, com retirada equivalente), catálogos.
- **Consome:** `arrivals`, `createOperations(...).run(personKey, [{ op: "add_person", … }], "screen")` com o registro no histórico, `ownDmzBot.ensureForKey(key)`, `messengerPeople.invite(by, person, channel)`, `inbox().deliver`.
- **Produz:** `createArrivalHost(deps): { arrived(personId): Promise<void>; resume(): Promise<void> }`. A rota de aceite responde antes e chama `arrived` depois; a partida chama `resume` uma vez. Um pedido por pessoa de cada vez.
- **Teste vermelho:** aceite põe no setor com o papel, e a mudança está no histórico em nome de quem convidou; convite do canal ligado ao “bot de quem escreve” sai mesmo sem a pessoa ter aberto a web; quem convidou desativado entre o aceite e a aplicação, sem a gestão do setor ou do canal, setor arquivado, canal desligado, ninguém atende e e-mail recusado deixam cada parte com o seu motivo e as outras feitas; quem perdeu `people.manage` antes do aceite tem o convite recusado, como hoje; o aviso segue a tabela da spec, um caso por linha, e no texto sem detalhe não há nome de setor, de canal nem motivo; parar entre o setor e os canais e reiniciar termina sem duplicar convite; dois aceites simultâneos aplicam uma vez; erro inesperado não muda a resposta do aceite nem a sessão; convite sem pedido não escreve nada.

### T7 — Matriz por perfil, ponta a ponta e escala

- **Arquivos:** `server/identity/studio-parity.e2e.test.ts` (casos novos); `server/person-arrival.e2e.test.ts` (novo); `server/studio/view.scale.test.ts` (da 85, F13, ainda não está na `main`: quem chegar primeiro o cria).
- **Teste vermelho:**
  - paridade: para os oito perfis do arquivo, mais um só com `people.manage`, todo nome e estado de pessoa e de canal já está numa resposta que a mesma pessoa recebe hoje. Não há exceção escrita no teste: convite em aberto, pedido da criação e setor pretendido são procurados pelo id e pelo nome na resposta de cada perfil e não aparecem (U2);
  - ponta a ponta, com dois canais simulados de espaços diferentes: criar, aceitar, setor, dois convites, dois sins; depois, web, canal 1 e canal 2 respondem na mesma linha;
  - identificador: no **mesmo espaço**, a conta de uma pessoa é recusada para outra; **entre espaços**, o teste fixa o comportamento vigente: aceita sem a T4b, recusada com ela;
  - escala: o alvo da 85 (300 bots com 20 itens, 300 ms e 1 MB) com mais 2.000 pessoas em Outras pessoas, fechadas, com três canais cada e a ordem dos lugares, e o teto de tamanho fixado no teste. Fora do alvo, parar e avisar o Chefe.

## Entrega B — tela

### T8 — Árvore, Outras pessoas e palavras [tree] [page] [loc]

- **Arquivos:** `src/lib/studio/{tree,detail,fixtures}.ts` e testes; `src/components/studio/{PersonNode,StudioTreeView,StudioList,families}` e testes; catálogos.
- **Produz:** lugar com `role: "resource"` não desce para os filhos da pessoa; tipo `people` no modo simples e no avançado, fechado de início; papel “Recebe o que o bot não resolve” no lugar de recurso; estado “Convidada” para a conta; família “Canais” da pessoa, com uma palavra por estado.
- **Teste vermelho:** `botsUnder` do setor não conta o bot pessoal do humano de recurso; não há ciclo quando a pessoa é humano de recurso do próprio setor; abrir o mapa pela primeira vez não abre Outras pessoas; a busca acha a pessoa lá dentro e abre o caminho; estado sai no nome acessível; família desconhecida continua sem quebrar.

### T9 — Nova pessoa [page] [loc]

- **Arquivos:** `src/components/studio/people/NewPersonModal.tsx` e teste (novos); `NodeMenu.tsx`, `UnitMenu.tsx`; catálogos.
- **Consome:** `new_person` de `can`; `GET /api/identity/profiles`, `GET /api/org`, `GET /api/messengers`; `POST /api/identity/invites` com `arrival`; `useReauth`.
- **Teste vermelho:** sem `new_person`, nenhum botão; aberto pelo setor, o setor vem preenchido; “responsável” só com `org.manage`; só canais ligados que a pessoa administra, e sem nenhum o campo não aparece; web marcada e fixa, com explicação; o aviso das conversas de evento aparece ao escolher setor; senha pedida e envio repetido uma vez, sem perder o que foi digitado; e-mail não enviado mostra o link, como em Pessoas; recusa aparece no campo que a causou; e-mail já em uso oferece abrir a pessoa; fechar com algo digitado pergunta.

### T10 — Nó da pessoa aberto [tree] [page] [loc]

- **Primeiro:** ler `LinkMine` e a moldura como a 87 os deixou. Hoje `OpenPlace` é `{ bot, what }` e `OpenNodes` guarda um aberto por bot. Aqui ele passa a aceitar qualquer nó dono, com `what: "person"`, sem mudar o que os bots fazem.
- **Arquivos:** `src/components/studio/people/{PersonOpen,PersonChannels}.tsx` e testes (novos); `src/lib/studio/config/{open-nodes,open-tree}.ts`; `src/components/studio/StudioTreeView.tsx`; `src/identity/IdentityPeople.tsx`, só para abrir uma pessoa por endereço.
- **Consome:** `LinkMine`; itens `person-channel` e `can`; `POST /api/messengers/:id/invites`; `DELETE /api/messengers/:id/people/:person` (T4); `POST /api/me/messengers/:id/return`; reenviar e cancelar convite.
- **Teste vermelho:** cada leitor da tabela da spec vê só a parte dele; quem não tem `people.manage` não dispara `GET /api/identity/people`; pendência no topo, com quem enviou, o aviso de que a mensagem passa pela empresa do mensageiro e a senha antes do sim; 409 `needs: "email"` pede o código e repete; canal pedido na criação aparece primeiro em Meus canais, com **Vincular agora**; **Convidar para um canal** diz que anula um convite anterior, sem dizer se há, e mostra o motivo da recusa e o prazo; desfazer pela administração confirma e, no Telegram, diz que vale para todos os canais, também os que a pessoa tiver conectado, com o mesmo texto quando ela não tem nenhum; quem pediu para parar vê “voltar a receber”; cancelar convite confirma; nós de bot abrem e fecham como antes.

### T11 — Celular, navegador e documentos [page] [ds]

- **Arquivos:** `src/components/studio/StudioList.tsx`; `scripts/testing/studio-people-ui.e2e.test.ts` (novo); `DESIGN.md`; charters de Identidade e acesso e de Interface e desktop; `docs/verification/studio.md`, registro, ledger e relatório.
- **Teste vermelho:** no celular, a linha da pessoa abre a página dela, e voltar devolve a rolagem; no navegador, o caminho de compras da spec inteiro, com canal simulado e duas pessoas; só teclado; direita para a esquerda; modo escuro; sem rolagem horizontal em 360 px.
- **Captura:** computador e celular, conferidas com os olhos antes de entregar.

### T12 — Prova real, com o usuário presente

- **Não roda sozinho nem nesta VM com contato de fora.** Usa o bot de teste do Telegram e o número descartável da 95, com uma conta do próprio usuário.
- **Prova:** criar a pessoa, receber os dois e-mails, abrir os links, escrever primeiro, confirmar na web, continuar a mesma conversa nos três lugares e desfazer. O relatório registra o que falhou; segredo e telefone ficam fora dele.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| humano de recurso revela quem responde por setor alheio | nenhum lugar | T1 |
| convidado visível a quem só está no setor, ou setor pretendido visível a alguém | só `people.manage`, em Outras pessoas, sem setor | T2 |
| aviso de falha conta canal a quem não o vê | texto sem setor, canal nem motivo | T6 |
| desfazer no Telegram surpreende | efeito na confirmação e no aviso | T4, T10 |
| quem vê o canal sem administrá-lo descobre quem está vinculado | nenhum item | T3 |
| sim atrasado refaz o vínculo que a administração desfez | código e convite encerrados juntos | T4 |
| pedido aplicado com autoridade perdida | recusa e aviso | T6 |
| reinício manda o segundo convite | parte feita fica gravada | T6 |
| bot pessoal contado no setor | lugar é folha | T8 |

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | duas tabelas novas no `identity.db`, versão 16; com a U3, uma coluna e um índice. Sem conversão. Servidor antigo recusa abrir a versão nova, como hoje |
| Exclusão | só as linhas do pedido, quando o convite é cancelado, como já acontece com a pessoa convidada |
| Rotas | um campo opcional no convite, `asked` em `GET /api/me/messengers` e um `DELETE` |
| Mensagem externa | e-mails de convite de canal, os mesmos de hoje, enviados sem um segundo clique porque quem convidou os pediu na criação |
| Bots | nenhuma ferramenta, permissão ou operação nova |
| ADR | nenhuma |

**Volta atrás:** reverter a entrega B deixa o servidor funcionando. Reverter a A exige a cópia do `identity.db` anterior, como em toda versão de esquema.

## Verificação e entrega

- Por passo: testes dos arquivos tocados e dos que os importam, `tc`, lint e `i18n:check`. O gate completo segue a regra vigente do Chefe.
- Ledger em `.superpowers/sdd/2026-12-27-90-pessoas/ledger.md`, com cada vermelho lido.
- **Git:** commits locais na branch da mudança; push, pull request e merge são do Chefe.
