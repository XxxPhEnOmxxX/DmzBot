# Ledger — 2026-12-27-90, pessoas como nós no Studio

```text
Mudança: 2026-12-27-90
Responsável: exec-85b; server/identity/arrivals.ts, server/studio/people.ts e person-channels.ts, server/host/arrival-host.ts, src/components/studio/people/
Base: 2026-12-29, branch dev/2026-12-29-90-nova-pessoa, sobre a T4, a T7, a T6, a T8 e a main
Autorização: spec e plano aprovados pelo Chefe em 2026-12-28 por delegação do usuário; ordem, níveis D e emenda da leitura por ramo aprovados pelo Chefe em 2026-12-29; U1, U2 e U3 decididas pelo usuário em 2026-12-29 pela recomendação (“Prossiga com as recomendações das decisões pendentes”, relatado pelo Chefe)
Progresso: T5, T1, T2, T3, T8, T6 e T7 na main (#1088, #1095, #1096, #1097, #1141); T4 e T9 na main (#1161); da T11, o roteiro de navegador sem o nó aberto, o roteiro de verificação e os charters
Evidência: T6: fluxo em servidor real com mensageiro e e-mail de teste; 17 regras retiradas uma a uma, cada uma com ao menos um teste falhando
Bloqueios: T10 espera a T20 da 87 e o protótipo D3; o fecho da T11 (celular com o nó aberto, DESIGN.md, relatório) espera a T10
Próxima ação: a T10, quando a T20 da 87 entrar e o protótipo for aprovado
```

[Spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-27-pessoas-como-nos-e-seus-canais.md), [plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-27-pessoas-como-nos-e-seus-canais.md) e [ADR 0014](../../../docs/architecture/decisions/0014-modelo-da-organizacao.md).

GitHub: branch local; push, pull request e merge são do Chefe.

## Marcos

- **2026-12-29, T5.** O convite aceita setor, papel e canais, guardados no `identity.db` 16. Diferenças do plano:
  - `check` devolve também qual parte foi recusada (`unit`, `role` ou `channels`), porque a T9 mostra a recusa no campo que a causou;
  - canal da organização que quem convida nem vê é "não existe", como o canal pessoal; o que ele vê e não administra é "não pode";
  - o teste de rota achou as duas frases de recusa fora de `server/user-errors.ts`, que davam erro 500.
- **2026-12-29, T1.** A pessoa a quem o bot de recurso recorre ganha um lugar sob ele. Diferenças do plano:
  - `turnsTo` leva `id` e `name`, sem `active`: só conta conta ativa, então o campo seria sempre verdadeiro;
  - o lugar folha, que estava na T8, veio para cá: sem ele o mapa de hoje contaria no setor o bot pessoal dessa pessoa até a T8 entrar;
  - o catálogo que um bot lê dos setores continua sem o nome dela; o plano não dizia, e `work` ia inteiro para ele.
- **2026-12-29, T2.** Quem nenhum lugar do mapa mostra aparece em Outras pessoas, só para quem tem `people.manage`. O plano não dizia:
  - o nó leva o nome em inglês, "Other people", para um cliente que não conhece o tipo; a tela terá a palavra dela na T8. Até lá ele aparece assim, e só no modo Avançado.
- **2026-12-29, T3.** Os canais de cada pessoa são itens do nó dela, com a emenda da leitura por ramo. O plano não dizia:
  - `GET /api/me/messengers` ganha também `again`, além de `asked`: a leitura precisa dele, e a pessoa passa a saber que tem de confirmar de novo antes de escrever ao canal;
  - `invite_to_channel` só sai para quem pode, e só em conta ativa: dizer "não pode" em cada uma de 2.000 pessoas gastaria o limite de tamanho;
  - o item da web tem o nome `web`, um código que a tela traduz (T8); até lá aparece assim, no modo Avançado;
  - com o banco dos canais fechado, a tela de hoje não marca a falta em cada pessoa, porque não sabe de quem faltaria. A T8 decide onde dizer isso.
- **2026-12-29, T7 em parte.** O teste de escala fixa 1 MB para 300 bots e 2.000 pessoas com um canal vinculado cada. Com dois canais a leitura passa do limite em 13 mil bytes. O caso ponta a ponta da chegada espera a T6.
- **2026-12-29, T7, tamanho e tempo.** A pessoa fechada leva `counts`, e `invite_to_channel` foi para o nó da empresa. O servidor real mostrou o que o teste em memória não via: cada pergunta sobre uma pessoa lia todas, e o mapa levava 21 s. A correção é a 2026-12-29-06, com PR próprio. O Chefe decidiu que o tempo acima de 300 ms sem as pessoas vai para a medição da 85.
- **2026-12-29, T8.** Outras pessoas, humano de recurso e canais aparecem com palavras no mapa e na lista. O plano não dizia:
  - as palavras do que o servidor nomeia por código (Outras pessoas, web) entram num ponto só, na chegada da leitura, e assim a busca acha o nó pelo nome da tela;
  - a pessoa de recurso tem um rótulo mais largo, para a frase dela caber;
  - com o banco dos canais fechado, “Não carregou” aparece em cada pessoa só para quem tem `people.manage`. Os demais só receberiam os próprios canais, e a leitura não diz qual nó é o deles; o nó da pessoa aberto (T10) dirá isso a eles.
- **2026-12-29, T6.** O pedido do convite é aplicado na chegada. O plano não dizia:
  - `arrivals.settle` grava e audita cada parte (`invite.arrival-done` e `invite.arrival-refused`); a spec pedia a auditoria e o plano não dava o método;
  - erro inesperado deixa a parte em espera para a partida seguinte, e o aviso espera com ela, para continuar a ser um só;
  - o DmzBot da pessoa só é criado aqui quando há canal pedido; sem canal, ele nasce na primeira entrada, como hoje. Se a criação falhar, “ninguém atende” não é gravado como motivo;
  - com quem convidou desativado e sem grupo no pedido, só quem tem `people.manage` é avisado; quem também vê os canais recebe o detalhe. A própria pessoa que chegou não recebe o aviso;
  - de grupo arquivado, que ninguém gerencia, o aviso sai sem nome nem motivo, pela tabela da spec.
- **2026-12-29, T7.** Ponta a ponta com dois mensageiros, regra do identificador e o que nenhum perfil lê. O plano não dizia:
  - o teste entre espaços do mesmo tipo ficou no de unidade, `messenger-people.test.ts`: os mensageiros de teste do servidor real têm um espaço por tipo;
  - a catraca das famílias, pedida pelo Chefe, achou `group-mode` e `channel` sem nome na tela, além do `person-channel` que a T8 já resolvia;
  - `published-apps-ui` caiu uma vez na ponta da T8. Passou 3 de 3 na T8 e na main; a causa não foi provada. O roteiro clicava na barra lateral logo depois de voltar da largura do celular, e agora espera a entrada aparecer.
- **2026-12-29, T4.** Quem administra o canal desfaz o vínculo de uma pessoa, e cada escrita avisa o mapa. O plano não dizia:
  - saem todas as contas da pessoa no espaço do canal, e não só a que escreveu ali: uma que ficasse continuaria falando por ela;
  - o convite aberto por aquela conta também acaba quando a própria pessoa desfaz o vínculo, e não só o código;
  - quem desfaz o próprio vínculo como administrador não recebe aviso;
  - desfazer fecha o que a pessoa esperava em grupo (`groupTurns.letGo`, em `unlinked` nas dependências de `messengerPeople`): o cartão vence no canal em que nenhuma conta dela ficou. Vale também para o desfazer pela própria pessoa.
- **2026-12-29, T9.** A janela Nova pessoa. O plano não dizia:
  - sem setor nem canal, o pedido vai como `null`, para não ficar valendo o de um convite anterior;
  - “Abrir esta pessoa” só aparece quando ela está no mapa de quem convida;
  - a lista, usada no celular, não tem menu de nó; ali a pessoa continua sendo convidada pela tela Pessoas.
- **2026-12-30, T10 (PARCIAL: componentes).** `PersonOpen` e `PersonChannels` prontos e testados, sem ligação no mapa. D3 pelo protótipo da exec-81a (`b0e27ef92f`), liberado em 29/12. Sete barreiras de leitura provadas por retirada. O plano não dizia:
  - os componentes recebem em `person` o id que as rotas de canal e de conta entendem; o nó do mapa traz só a chave, e a ligação precisa dessa resolução (proposta ao Chefe). Sem o id, nada se administra dali;
  - a `LinkMine` da 87 não desfaz vínculo nem volta a receber: os dois ficaram em “Contas vinculadas”, abaixo dela;
  - falta na `LinkMine`: o canal pedido na criação primeiro, com “Vincular agora”, e o aviso de que a mensagem passa pela empresa do mensageiro;
  - o protótipo mostra o prazo do convite da conta (“vale até”); a lista de pessoas não o traz, e ficou só o estado;
  - ficam para a ligação: a montagem na moldura e a página no celular, `open-nodes`/`open-tree`, `StudioTreeView` e o endereço da pessoa na tela Pessoas.
- **2026-12-29, T4b.** `messenger_people.kind_ref` (`identity.db` 19) e a recusa em `bind`. O plano não dizia: a linha anterior à coluna ganha a referência quando a própria pessoa a confirma de novo, mesmo que já exista duplicata antiga, que fica; o convite aberto pela conta de outra pessoa do mesmo tipo responde “aguarda o sim”, e a recusa vem no sim.
- **2026-12-30, T10 (a pessoa pela chave).** Proposta aprovada pelo Chefe: desfazer e convidar aceitam também a chave que o mapa traz, e `GET /api/identity/people` devolve `key`. A chave só vale para quem vê a pessoa no mapa (`server/identity/person-sight.ts`); fora disso segue como escrita e é recusada como quem não existe. O id continua valendo como antes. `GET /api/team/people` já lista chave e e-mail a quem está conectado: a restrição é a do mapa, mais estreita que a dessa rota.
- **2026-12-30, T10 (a conta pela chave).** `PersonOpen` procurava a conta por `id` com a chave do mapa na mão: o bloco “Conta” sairia vazio. Acha por `key` e usa o `id` achado em `/api/identity/invites/:id`. Vermelho lido com a chave diferente do id: 3 casos de `PersonOpen.dom.test.ts`, “Conta” sem nada.
- **2026-12-30, T10 (abrir em Pessoas).** `src/identity/asked-person.ts` guarda a chave pedida, e Settings → People abre o painel quando a lista chega, uma vez. Convidada não tem painel, e o pedido é só consumido. Vermelho lido: o painel não abria. Quem chama vem com a ligação.
- **2026-12-31, as respostas do usuário.** **Citação:** “Todas recomendações” (31/12, 00:05 UTC, relatado pelo Chefe). Delegação do mesmo dia: **“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”**. Liberam a ligação do nó da pessoa; as capturas vão ao Chefe.
- **2026-12-31, T10 (a ligação).** `person` entra em `OpenWhat` e abre como o próprio nó; `PersonNodeOpen` tira da leitura e de quem está conectado o que cada leitor vê. No celular é a página inteira. A própria pessoa vê “Web: ativo” e desfaz e volta a receber também no Simples; o convite da conta diz até quando vale (`inviteUntil` em `GET /api/identity/people`, só a quem administra pessoas), com o texto que o convite de canal já usava. Convite a canal só para conta em uso. Vermelho lido: 6 casos e o módulo novo ausente. Retiradas, cada uma com teste falhando: a permissão `people.manage`, o nó próprio tratado como alheio, o estado da conta no convite, a permissão da empresa no convite e as contas próprias em nó alheio.
- **2026-12-31, T11 (lista, teclado e documentos).** A pessoa abre pela linha da lista e com Enter; o bot pessoal se mostra pela seta ao lado, com o nome acessível que o mapa já usa. `DESIGN.md` §18 ganha a pessoa. Vermelho lido: 4 casos. Sobre a T8/T9 da 2026-12-27-91 (`bfba3e4221`).
- **2026-12-31, dois defeitos achados pelo roteiro de navegador com o nó aberto.** (1) Escolhido na lista com o mapa visto e afastado (só grupos), o nó não aparecia: o mapa nascia já com ele aberto e a câmera não ia até lá. Passa a usar o pedido de “ir ao que abriu” que o mapa já tem; vale também para o canal, onde o defeito vinha de antes. Vermelho lido em `StudioPage.dom.test.ts`. (2) `GET /api/me/messengers` dá em `linked[].channels` os **nomes** dos canais, e “Contas vinculadas” os procurava por id: a conta não dizia o canal, e desfazer uma de Telegram não avisava que vale para todos. O teste inventava ids ali. Vermelho lido com o formato da rota.
- **2026-12-31, roteiro.** `studio-people-ui` passa com o nó aberto: quem administra (ponteiro e Enter), celular com a rolagem de volta e a própria pessoa. Como root nesta VM, com `DMZ_BROWSER_SANDBOX=0`.

- **2026-12-31, “Meus canais” (decisão do Chefe por delegação de 31/12).** A janela da própria pessoa ganha o título “Meus canais”/“My channels” e perde a repetição (o canal dito vinculado em cima e de novo em “Contas vinculadas”): em cima só o que não está vinculado ou espera confirmação; depois uma linha por **conta** (título: os canais; nota: o nome da conta; “Desfazer vínculo”) e “Web: ativo”. A resposta 2c do usuário (desfazer por conta) não muda. A revisão pediu o caso do convite recusado (`allowed: false`): escrito, e cai sem a barreira.
- **2026-12-31, erro inesperado na chegada (pergunta 9; decisão do Chefe por delegação de 31/12).** `arrival-host.ts`: com uma parte em espera por erro não previsto, o aviso genérico que já existia sai na hora para quem convidou (desativado: quem tem `people.manage`) e a chegada é tentada de novo em 1 min, 10 min e depois de hora em hora, com a autoridade conferida outra vez. Um aviso de espera por chegada; no fim, o das falhas, sem repetir as mesmas palavras a quem não pode saber mais. Canais sem funcionar no servidor não é erro inesperado e segue esperando a partida. Tentativas e avisados ficam na memória, sem coluna nova.
- **2026-12-31, “Nova pessoa” na lista (pergunta 17; decisão do Chefe por delegação de 31/12).** `StudioList` recebe `people` e oferece o botão no topo a quem o servidor deixa convidar; abre o `NewPersonModal` sem grupo escolhido. D2: botão e janela que já existem.
- **2026-12-31, tipos das prévias.** `studio-preview.tsx` e `studio-preview-open.tsx` não tratavam `person`, que `OpenWhat` ganhou na ligação do nó; os tipos conferidos então não alcançavam as duas. O `typecheck` da ponta cairia.
