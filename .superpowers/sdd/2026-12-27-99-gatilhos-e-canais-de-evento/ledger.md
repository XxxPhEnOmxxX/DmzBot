# Ledger — 2026-12-27-99, gatilhos e canais de evento

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-gatilhos-e-canais-de-evento.md`. Spec: `docs/contexts/integracoes-e-servicos/specs/2026-12-27-gatilhos-e-canais-de-evento.md`. ADRs: 0020, 0021, 0022, 0027, 0034 e 0035.

```text
Mudança: 2026-12-27-99
Responsável: exec-99; os arquivos de cada passo do plano, e os disputados só depois de avisar a dona pelo Chefe
Base: 2026-12-29, dev/2026-12-27-99-regra-e-canal-de-evento, a partir de e9ea98a357, sem alteração local
Autorização: plano aprovado pelo Chefe em 2026-12-28, por delegação do usuário; goal de 2026-12-29. U1 a U5 sem resposta: vale o padrão da spec
Progresso: P1 a P5, P7, P8, P11, P12, P14 a P17 e P19 na main; P6 e P9 na main em parte (sem ligar o gatilho; a fala do grupo vem com o P11 da 96); P9b feito, esperando a ponta
Evidência: na tabela e em cada passo abaixo. Typecheck inteiro, suíte e telas: não rodados, ficam para a ponta no Actions
Bloqueios: P13 espera o P13 da 96; P18, o protótipo da diferença; a prova real do P20, o usuário
Próxima ação: P10, depois do P9b na main; com ele palavra e pessoa nova passam a poder ligar, e o e2e cobre a ligação do confinamento em server/index.ts
```

| Passo | Estado |
| --- | --- |
| P1 | feito: testes vermelhos antes; 17 proteções retiradas uma a uma, todas pegas (duas só depois de o teste melhorar) |
| P14 | feito: teste vermelho antes; o estado sem tradução pede alguém |
| P15 | feito: testes vermelhos antes; 14 proteções retiradas uma a uma, todas pegas; a trava de paridade confere filtro, endereço, segredo e mandato contra as rotas de hoje, para oito perfis |
| P2 | feito: testes vermelhos antes; `identity.db` 17; 19 proteções retiradas uma a uma, todas pegas (duas só depois de completar o teste) |
| P4 | feito: testes vermelhos antes; 12 proteções retiradas uma a uma, todas pegas (três só depois de completar o teste) |
| P3 | feito: testes vermelhos antes; 22 proteções retiradas uma a uma, todas pegas |
| P5 | pronto e ligado (`messenger-trigger-host.ts`), provado com o gatilho de queda num servidor de verdade |
| P8 | pronto e ligado ao supervisor, provado no mesmo e2e |
| P11 | pronto e ligado: operações, `MessengerLinkView.triggers` e item `channel-trigger`; falta `silent`, que é do P9 |
| P16 | pronto e ligado ao Studio (operações, ações na leitura, e2e de ligar, desfazer, pausar e ligar) |
| P6, P9, P17 | na main: P6 sem ligar o gatilho, P9 (#1188), P17 (#1193) |
| P9b | feito: testes vermelhos antes em parte; 15 barreiras retiradas uma a uma, todas pegas |
| P10, P13, P18, P20 | a fazer |

Versões de banco dadas pelo Chefe em 2026-12-29: `identity.db` 17 (P2) e `messengers.db` 10 (P3), que só entra depois da 9, da 96.

Impacto visual aceito pelo Chefe em 2026-12-29: P17 e P18, D3, com protótipo da diferença antes do código e aprovação visual do usuário; P19, D2.

## Decisões e riscos

- Ruling (P1): pessoa nova também só dispara para o bot que acompanha o grupo. A spec o diz da palavra (T3), mas o motivo é o mesmo: os outros bots estão ali em Chamado (G6 da 96), e a T4 não deixa pessoa nova disparar em Chamado. Custo se errado: um segundo bot do grupo não recebe a entrada; afrouxa-se numa linha.
- Ruling (P1): `TriggerKind` já nasce em `shared/messenger-triggers.ts`, que o plano cria no P2, porque a regra do P1 o usa.
- Limite conhecido (P1): palavra inteira segue o limite de letra do Unicode. Onde não há espaço entre palavras, como em japonês, ela só casa isolada ou junto de pontuação. Escrito nos riscos da spec, a pedido do Chefe.
- Conferido (P1): a conta que a conexão do WhatsApp declara é o LID, o mesmo id de `Sender.id`, então `accounts.ours` compara o que deve. A do Telegram não declara conta e conta como “nunca disse”; lá, mensagem de robô nem chega.
- Ruling (P15): não há porta “senão” no código: evento sem caso é ignorado, e o primeiro caso que casa vence. O filtro diz só as regras do próprio caso, sem a exclusão dos anteriores. Custo se errado: a frase pode parecer mais larga do que o canal é, quando dois casos se sobrepõem.
- Ruling (P15): `routesTo` tem uma terceira resposta, `"many"`, acima de 40 caminhos para a mesma vaga: decidir em sequência multiplica, e 15 casos em seis passos dariam milhões. Custo se errado: o limite é uma constante.
- Ruling (P15): a vaga que só empresta ferramentas à consulta tem linha e não tem filtro, porque nenhum evento vai por ela.
- Ruling (P15): o canal que consulta sem segredo não tem `event-secret`; o que manda um segredo na consulta diz se ele foi dado. Só observando, a linha fica `paused`: ninguém é acordado.
- Conferido (P15): a autora vê o próprio canal mesmo sem ver o bot (`views.sees`); o Studio continua a esconder o canal inteiro nesse caso, como antes. O primeiro teste disso não exercia a autora e foi corrigido.
- Processo (P15): o aviso às donas dos arquivos disputados saiu pelo Chefe depois da edição local, e não antes, como a ordem pede.
- Conferência do P10 pela exec-81b (2026-12-29), oito pontos: seis acolhidos nas emendas do passo. Dois decididos pelo Chefe: anotações ficam até a resposta do usuário (U5, nova), e `word` e `newcomer` não ligam com `features.singleLine` desligada.
- Ordem de entrada (Chefe, 2026-12-29): a ponta do P1, P14 e P15 só é pedida depois de juntar a `main` com a 96, a T8 da 90 e a Entrega B da 88, e de repetir a paridade e os cinco do preflight.
- Ruling (P2): quem muda palavras, grupos ou instrução passa a responder pelo gatilho, e o mandato anterior deixa de valer (o de quem não é mais o autor já não conta). Nome e freio não trocam o responsável. É a regra comum das automações. Custo se errado: trocar a lista de campos.
- Ruling (P2): desligar e remover pedem só administrar o canal, sem editar o bot. Quem administra já pode tirar a ligação inteira, e parar não pode ser mais difícil que isso. Custo se errado: uma palavra em duas chamadas.
- Ruling (P2): ligar `word` e `newcomer` depende de um fato que o servidor informa (`expires`), como `wholeReads` dos grupos. Até o P10 ele é falso; o P10 o liga a `features.singleLine`. Um gatilho já ligado passa a “esperando”, com o motivo `expiry`, que o plano não tinha.
- Ruling (P2): pausar e retomar não gravam auditoria aqui, porque a autoridade das automações já grava a dela (`automation-notices.ts`), no P4. Todas as escritas de pessoa gravam na mesma transação.
- Ruling (P2): a pausa desliga (`enabled` 0) e a volta religa, como nas outras automações; depois de assumido, um pausado fica desligado até alguém o ligar.
- Conferido (P2): `node scripts/generate-locale.mjs --record-hashes` grava também 124 hashes que faltam de outras entregas; só os três desta entraram.
- Ruling (P4): toda escrita de pessoa num gatilho passa por `messenger-trigger-authority.ts`. Trocar de responsável apaga o mandato, e não só o ignora: sem isso, quem reassumisse o gatilho encontraria de volta o mandato antigo.
- Ruling (P4): “assumir” pela conversa (`take.ts`) não alcança gatilhos, que só se mudam pela tela. O plano não citava o arquivo.
- Ruling (P4): `AutomationItem` ganhou também `home`. A pausa de um gatilho em canal pessoal só é avisada ao dono; sem isso, quem gere bots leria o nome dele.
- Ruling (P4): a lista de tipos de trabalho virou uma só (`WORK_KINDS`), usada pelos dois arquivos que a repetiam.
- Ruling (P4): gatilho que não existe mais não roda (`check` responde `no-author`). A autoridade comum responde “pode” para id desconhecido.
- A conferir no P11: a ferramenta de mandato pela conversa (`mandate-tool.ts`) alcança todo tipo de automação; o gatilho só pode ser configurado pela tela.
- Conhecido (P4): assumir um gatilho deixa duas linhas na auditoria, a do canal e a comum das automações.
- Condição do Chefe (29/12): quem só administra o canal desliga ou remove o gatilho e nada mais. O código já era assim; faltava o teste de editar e assumir. Há agora um caso por operação (criar, nome, freio, instrução, religar, assumir), nos três estados, e cada recusa foi retirada sozinha.
- Condição do Chefe (29/12): a Auditoria grava quem trocou o responsável e, quando havia mandato, que ele caiu (`agents.mandate-changed`, `changed: "removed"`).
- Ruling (P3): `messengers.db` vai da 8 à 10; a 9 é da 96. A migração não conta com a 9, e o passo dela encaixa na junção.
- Ruling (P3): `begin` devolve também gatilho, lugar e `more` (“e mais N”), que saiu de `due`: o texto do trabalho só é montado no começo, e a conta tem de zerar na mesma transação em que é lida.
- Ruling (P3): o lote é escolhido ao gravar, e não ao vencer; por isso o id não muda se o servidor cair. O que chega durante um trabalho vai todo para o seguinte, até 20.
- Ruling (P3): `drop` virou dois: `cancel` solta o que não começou e guarda a marca, para a repetição não disparar de novo; `forget` apaga tudo do gatilho ou do lugar, marcas também (P10).
- Ruling (P3): `toTell` dá os gatilhos cujo responsável deve saber do excesso, no máximo uma vez por dia. O plano tinha a coluna e nenhuma função. Quem manda o aviso é o P5.
- Conhecido (P3): repetição de um acontecimento já descartado pelo freio conta de novo, porque dele nada se guarda.
- Decisão do Chefe (29/12): a ligação do P5 em `messenger-host.ts` e `index.ts` espera a 96 e o P6 da 97 na `main`, e só se faz depois de juntá-la aqui.
- Ruling (P5): a execução não leva `subjectRef`. A ordem por gatilho e lugar já é garantida por `trigger-events.ts`, que só entrega um lote por vez; com ele, a execução passaria por turno de canal de evento (`channelRunOf`) sem ser.
- Ruling (P5): o conteúdo some no primeiro começo. Se a execução recomeça, o texto é relido da própria conversa.
- Ruling (P5): trabalho que deixou de valer não abre conversa nem conta como falha ao responsável.
- Ruling (P5): o aviso de falha sai no máximo uma vez por dia por gatilho, com a conta; o de excesso também, e essa marca fica no banco.
- Falta ao ligar o P5 em `index.ts`: `joinConversation`, `batchPrompt`, `onRunChanged` e `lineHeld` perguntam primeiro aos gatilhos; `channelAuthor` também; o fornecedor existe antes de `messengerHost`, então vai por variável preenchida depois; e a prova de ponta a ponta com motor falso (404 a quem só conversa, memória do dono, texto recebido).
- Ruling (P8): o aviso de sempre sai primeiro e não depende do gatilho; nem o gatilho dele. Queda e disparo são gravados juntos.
- P14: 10 proteções retiradas depois da entrega; uma pedia teste novo (canal ligado com motivo antigo), já escrito.
- Ruling (P8): trocar o motivo no meio da queda (de “fora” para “banido”) não dispara de novo.
- Ruling (P11): desfazer uma mudança ou remoção precisa do texto, que o histórico não pode guardar. Ele espera só na memória do servidor, por um dia e até 500 textos; depois, ou num reinício, a resposta é “não existe mais”. Se errado: um desfazer tardio não funciona, e a pessoa refaz.
- Ruling (P11): `revert_trigger` e `restore_trigger` são as operações do desfazer; levam só a chave desse texto.
- Ruling (P11): a prévia mexe só no cadastro, dentro da transação desfeita. Mandato e fila mudam na gravação, depois do sim conferido; se dar o mandato falha, tudo volta e o gatilho fica desligado.
- Ruling (P11): quem não responde por um gatilho o assume para dizer o que ele faz sozinho; ligar o de outra pessoa com mandato é recusado.
- Correção do P2: as recusas `trigger`, `group`, `follows` e `expiry` não tinham texto em `refusal-lines.ts`; o typecheck, que não rodo aqui, pararia nisso.
- Mudança de comportamento fora do gatilho: a prévia de um mandato de canal passa a contar as regras próprias de ferramenta (`overrides`), que antes não dizia. O texto é o mesmo módulo (`mandate-words.ts`).
- Pergunta ao Chefe (P16): o texto de aprovação do canal de evento é uma lista de frases que a tela traduz (`eventChannel.card.*`), e a prévia do Studio só leva textos prontos. Recomendação: campo opcional `phrases` em `StudioPreview` e `FamilyOutcome`, dentro da marca do sim; mexe em `server/studio/apply.ts`, da 88.
- Decisão do Chefe (P16): campo opcional `phrases` em `StudioPreview` e `FamilyOutcome`, dentro da marca do sim, com teste de que a marca muda com as frases. Editar `server/studio/apply.ts` só depois da Entrega B da 88 na `main`. Se o cartão da tela mostrar as frases, partir da Entrega C da 88 em `PreviewBody.tsx` e `use-studio-changes.ts`.
- Decisão do Chefe (P11): aceito o texto do desfazer só na memória por um dia, fora de log e de histórico; “não existe mais” testado depois do prazo e depois de reinício.
- Conferido na VM: `tsc -p tsconfig.server.json` limpo. Achou 16 erros de tipo, todos no teste do P2; o preflight e o teste de textos acharam dois meus (chave de texto montada em pedaços, pacote de idiomas carregado sem precisar).
- Ruling (P16): os canais de evento ficam num arquivo próprio; o histórico é gravado logo depois da mudança, não junto. Se essa gravação falhar, a mudança vale e não tem linha para desfazer.
- Ruling (P16): desfazer uma ligação compara só a vaga, não a revisão do canal; outra parte que mudou não o impede. `fill_event_channel` é a operação do desfazer.
- Ruling (P16): tirar o último destino de um canal em uso pausa e depois grava; desfazer devolve a vaga e avisa que o canal continua pausado.
- Ruling (P16): ligar sem mandato dito por quem liga é recusado com o código `mandate`. Quando quem liga não é o responsável, o mandato é gravado logo depois, porque só o responsável o dá; se falhar, o canal volta a ficar pausado.
- Regra do Chefe (29/12): marcas novas em `source-hashes.json` são recusadas na junção; as minhas saem.
- Junção da main `bdf507a26b` (96 e 97): `messengers.db` vai da 8 para a 9 (96) e daí para a 10 (99), com teste de cada passo; `plain` fica só em `shared/trigger-words.ts`.
- Ruling (P5): as peças se juntam em `server/host/messenger-trigger-host.ts`, que o `messenger-host.ts` cria e fecha. `index.ts` pergunta por `triggerRuns`, vazio até o anfitrião existir, porque a fila de automações nasce antes dele.
- Achado (P5): a conversa do gatilho é linha `group`, e só o operador a lê, na rota de linhas. Operador só existe com `features.singleLine` ligada: desligada, o gatilho trabalha e o responsável é avisado da falha, mas ninguém lê o que o bot escreveu. É o que a spec pede (seção 6, "Quem vê"); vai ao Chefe como informação.
- Ruling (P11): `can` do gatilho é `{ change, stop }`: mudar, ligar e assumir pedem administrar o canal e editar o bot; desligar e remover, só administrar o canal.
- `word` e `newcomer` continuam sem ligar: `expires` responde `false` até o P10.
- E2e novo: `server/messenger-trigger.e2e.test.ts` (4 casos). Barreiras das leituras: 11 retiradas, 11 pegas.

| P6 | feito para texto e sem ligar o gatilho; a voz espera o P8 da 96 |
- Espera dos P8 a P11 da 96: é do **código** dela (a exec-84b está no P7), não de resposta do usuário, que aceitou as recomendações em 28/12 (Chefe, 29/12).
- Ruling (P6): quem dispara é decidido em `server/messengers/trigger-heard.ts`, na transação que guarda a mensagem, dentro de um ponto de retorno: o que falhar ali não perde a mensagem do grupo.
- Ruling (P6): `firesAt(gatilho, lugar)` substitui `standingOf` na fila: um gatilho ligado noutro grupo não dispara nem roda pelo grupo que parou ou passou a Chamado.
- P6: 12 proteções retiradas, 11 pegas. A que sobra, `follows` na regra, é redundante: em Acompanha e Atua o grupo tem um bot só, e quando ele não serve o `keepsOf` não guarda nada.
- P6 sem e2e: `expires` responde `false`, então nenhum servidor liga um gatilho de palavra até o P10 e a U3.
- P7: feito sem ligar o gatilho. Habilidade `tellsNewcomers` (simulado sim; Telegram, WhatsApp QR e oficial não, até o P12) e item novo na bateria comum.
- Ruling (P7): quem entra é visto em `intake.newcomer`, que não cria grupo nem guarda nada além do que espera; a mesma pessoa conta uma vez por gatilho e grupo em 10 minutos (corrigido em 31/12: dizia 24 h; o código sempre usou 10 min, como a spec).
- P7: 7 proteções retiradas, 6 pegas. A que sobra (filtro por tipo em `entered`) é redundante: a `firesOn` recusa gatilho de palavra para quem entrou.
- Ponta n99a vermelha (run 52512054670). Meus: variável sem uso em `studio/channels.test.ts`; três testes de migração fixavam `identity.db` 16; a guarda de `subject-audience.test.ts` não conhecia `messenger-trigger.ts`, que abre conversa de assunto e de nenhuma pessoa, como o canal de evento. Não é meu: `internal-addresses.e2e` acusa "4998" dentro de um horário (`roomFeedSince` 1798544998903), e os outros dois casos caem em cascata.
- P12: feito. `chat_member` pedido sempre (só chega a administrador) e `new_chat_members` dá uma notícia por pessoa; `tellsNewcomers` só com grupos ligados. Nenhum teste que já existia mudou de expectativa sobre `new_chat_members` (o único usa `{}`); mudaram os de `allowed_updates` e `besides`, agora lista.
- P12: 6 proteções retiradas; uma sobreviveu (quem estava fora e continua fora), ganhou teste e foi pega.
- Junção com a 96 P7: a pessoa nova acha o grupo por `groupBy`, porque `moves` só existe com os ganchos completos; o grupo esvaziado solta o que um gatilho ainda segurava dele (`trigger-heard.emptied`).
- Junção com a `main` 51dec87b93 (98): conflito em `messenger-host.ts`, no teste do prompt e no `whatsapp-qr.ts`; ficam os dois lados. Focados, catracas e preflight depois dela: 2966 verdes.
- P19: nível **D2** (lista que já existe, com um tipo de item a mais), aprovado pelo Chefe em 29/12, registrado antes do código. P17 e P18 são D3: protótipo e aprovação visual do usuário antes do código; o protótipo ainda não existe.
- P19, Ruling: os gatilhos vêm de `GET /api/messengers` (o mesmo recorte da tela do canal), sem rota nova. A frase diz palavra e nome de grupo só quando o servidor os manda. Custo se errado: uma leitura a mais por minuto na tela.
- P19, Ruling: “abrir” seleciona o nó do canal no Studio (`src/lib/studio/asked.ts` + efeito na `StudioPage`, fora dos arquivos disputados com a 87); a ficha do canal mostra a ligação. Custo se errado: a pessoa dá mais um clique até a ligação.
- P19, Ruling: ligar e desligar passam pela prévia e confirmação do Studio (`turn_trigger`), e “Pausar todas” alcança só quem a pessoa pode desligar. Gatilho não tem “executar agora” nem “editar” nesta tela: nem a operação existe, nem o plano pede.
- P19, Ruling: falha de leitura dos canais só vira aviso quando o servidor responde com erro (404 é servidor sem canais; sem rede, a página já avisa pelas rotinas).

- P9, consequência da spec §5 levada ao Chefe (29/12): um bot comum tem arquivos, busca e ajudantes do motor, então o primeiro trabalho do gatilho já marca a linha e ele nunca fala no grupo; só fala com os três desligados e sem comandos no mandato. Segue a spec; a alternativa vai ao usuário como pergunta de desenho.
- P9, alternativa confinada (não implementada): o trabalho de gatilho com grupo rodaria como o turno de grupo da 96, sem nada do motor (`groupTurn` e `confinesGroups`, de `messenger-group-turn.ts`) e só com as rotas e marcas de `GROUP_ROUTES`/`mayInGroup`.
  O que muda: a preparação do turno de gatilho em `server/index.ts`; ele perde arquivos, comandos, navegador, busca e repasse, e só existiria em motor que confina; canal que caiu segue como hoje.
  O que se reaproveita: a cerca, a seleção de ferramentas e a chamada feita pelo servidor da 96; a marca da linha continua para o que sobrar.

- Ruling (P9b, aprovado pelo Chefe em 29/12): todo trabalho de gatilho de grupo é confinado, também em Acompanha. Confinar só onde ele poderia falar deixaria a linha marcada para sempre quando o grupo passasse a Atua. Custo se errado: em Acompanha o trabalho perde arquivos, busca e repasse sem precisar.
- P9b, Ruling: a pergunta ao responsável usa a porta do mandato das outras automações, sem cartão próprio, e o alvo é só o nome da conexão: nada do que o grupo escreveu vai a quem responde. Custo se errado: a pessoa decide vendo menos.
- P9b, limite: a ligação do confinamento em `server/index.ts` (cerca, `speaks`, `mandate`) e a espera retomada pelo mandato não têm prova de ponta a ponta, porque gatilho de palavra e de pessoa nova não ligam até o P10.
- P9b, rótulo: em Acompanha o trabalho também perde arquivos, comandos, navegador, busca e repasse.
- P9, entregue o motor: marca da linha, porta, ação `speak`, ligação. `speak()` do grupo não é passado até o P11 da 96 (responde que não). Fica para a entrega seguinte: `silent` na visão, o aviso na confirmação de ligar quando o bot vai marcar a linha, e o teste da frase de troca de responsável.
- P9, Ruling: `tools/list` e `initialize` de app conectado não marcam (não trazem conteúdo); chamada de app conectado marca sempre, porque nenhuma marca lista as leituras dele por aquela rota.
- P19, achado das capturas (29/12, aprovado pelo Chefe): o painel do gatilho pausado por falta de permissão mostra o motivo, com as frases que as outras automações já usam (não citam grupo nem pessoa). Não repete quando o acompanhamento responde.
- P17 (exec-99t), PARCIAL: componentes `channels/{TriggerList,TriggerForm}.tsx`, montados no `ChannelLink`. **Não alcançável no mapa até a T19b da 87**; lá vem também o roteiro com o servidor de verdade. Até lá, página de prévia `/studio-triggers-preview.html`, com capturas olhadas a 1280 e 390, Midnight e Daylight (leitor que só vê: só Midnight).
- P17: os gatilhos vêm de `GET /api/messengers`; a tela não lê nada de gatilho por conta própria, e `/api/messengers/kinds` só é pedido ao abrir o formulário. 18 testes; 15 proteções retiradas uma a uma, todas pegas (duas só depois de tirar um invólucro redundante). Sem campo novo no servidor: o bot que acompanha o grupo sai da leitura do Studio, e `tellsNewcomers` já vinha em `kinds`.
- P17, Ruling: o que o gatilho pode fazer sozinho é escolhido antes de ligar pelo passo que já existe (`askMandate`), e depois de assumir. A tela não sabe de antemão que `word` e `newcomer` ainda não ligam (sem o P10): aparece a recusa do servidor. O `silent` entra depois de a main o ter.
- P18 (exec-99t), PARCIAL: `channels/EventChannelNode.tsx` no lugar do botão do `ChannelNode`: como chega, para onde vai com o filtro em frase, "Ligar a…" com vaga e trocar ou dividir, tirar, ligar e desligar, endereço só ao abrir. `PreviewBody` passa a desenhar as frases do sim (`preview.phrases`). **Faltam** o arrasto e o "Ligar a…" do menu do mapa (88 T11), o nó no mapa (87 T19b) e o roteiro com servidor de verdade. "Editar filtro" abre o editor, sem ir ao passo: o `FlowEditor` não recebe passo.
- P18: quem não pode mudar o canal não pede detalhe, e só pede o catálogo quando há regra a dizer. 15 testes; 12 proteções retiradas, todas pegas (três pediram teste novo).
- P18, gesto (exec-99t), empilhado sobre a T11 da 88 (2b52c49640): o canal de evento puxa linha e tem "Ligar a…" no mapa e na lista; os alvos saem da leitura, a vaga é perguntada onde cai (`EventChannelPull`), e a prévia só aparece quando o servidor pede o sim, como no botão do nó. O caminho de `create_agent_link` não mudou. 5 testes; 6 retiradas, todas pegas. **Falta** o nó abrir no mapa (T19b) e o roteiro com servidor de verdade.

## Grupo C (exec-99c, 31/12)

Delegação, citação literal do usuário (31/12 00:05 UTC): “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”. Recomendações do preparo aceitas: “Todas recomendações”. As linhas abaixo marcadas “Chefe” são decisão do Chefe por essa delegação.

- **99.3 (usuário, “Todas recomendações”):** “Editar filtro” abre o editor no passo do filtro, sem sair do Studio. É o próprio `FlowEditor`, numa janela sobre o Studio (`channels/EventFlowDoor.tsx`), com a propriedade nova `step`. O passo é o mais próximo antes de quem acorda a vaga que pergunta alguma regra; sem nenhum, o que acorda.
- **“Abrir o editor” (Chefe):** abre a mesma janela, sem passo. Os dois botões só existem para quem pode mudar o canal (`channel.canChange`); o servidor já recusava o salvar dos outros (`server/routes/event-channels.ts`, teste em `event-channels.test.ts`: retirada a recusa, 5 testes caem). A propriedade `onOpenEvent`, que ninguém passava, saiu. Por isso o conserto 79b7a317a9 (esconder o botão sem porta) não foi aplicado.
- **`silent` na lista (Chefe, textos):** a linha do gatilho diz desde quando e por que não fala no grupo, em um grupo ou em todos, pelo tipo do que viu, sem nome. No motivo do motor, “o app”, e não “o servidor” (Chefe).
- **Falta:** o nó do canal de evento não abre no mapa na base (2d32dbb009 não chegou); entra com c395aaaa1d e 06abb6ef1c sobre o SHA da exec-90a.

## 31/12, grupo A (exec-99a): P9b sobre a base da 89 e P10

Citações do usuário: "Todas recomendações" e "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto" (31/12). Decisões marcadas "Chefe" são dele, por essa delegação.

- Decisão do usuário: 99.1 o trabalho de gatilho em grupo é sempre confinado; 99.2 o aviso de "canal caiu" não vence (só texto de grupo); 99.4 com a linha única desligada, palavra e pessoa nova não ligam, com aviso; 99.9 frases da confirmação aprovadas.
- Decisão do Chefe (99.6): quem responde pelo gatilho lê a conversa de "canal caiu", só leitura, com a autoridade dele valendo e editando o bot, e só com a linha única ligada. Fatos conferidos antes: o aviso que entra não tem texto de fora, mas o trabalho roda não confinado, e a conversa pode trazer o que o bot buscar. Sem a linha única ninguém a lê (limite; dito na confirmação de ligar).
- Decisão do Chefe (99.7, 99.8 e texto da 99.6): frases como estão nos catálogos.
- P10, Ruling: a linha de "canal caiu" diz isso na própria `source` (`messenger-trigger:down:<id>`), porque o tipo de um gatilho não muda. Vale também com o canal removido, sem coluna nova. Linhas de queda criadas antes venceriam como de grupo: não há instalação em produção.
- P10, limite: a leitura é só a regra de acesso à linha; nenhuma tela nova lista essa conversa para quem responde.
- Decisão do Chefe por delegação: `waits.engine` diz o mesmo motivo que a 99c ("o modelo do bot traz ferramentas próprias que o servidor não consegue desligar"); `saw.engine` diz "o modelo do bot"; `saw.command` como estava.
- P10, limite: gatilho de palavra e de pessoa nova só liga em grupo lido por inteiro (`WHOLE_READS`, da 96). O e2e da ligação fica pulado até lá; provado numa árvore descartável com a constante ligada só ali.
- P13 (exec-99b, 30/12): o WhatsApp por QR diz `tellsNewcomers: true` e dá uma notícia por pessoa que entra, também a recebida ao reconectar. O conector segue fora do registro; provado só no falso. Testes vermelhos antes; retiradas três proteções (telefone na notícia, telefone como id, filtro da própria conta), todas pegas.
- P13, Ruling: `group-participants.update` não traz id nem hora. A notícia sai da mensagem de aviso que a biblioteca grava do mesmo comunicado (`messages.upsert`), com o id e a hora dele; sem id, grupo, pessoa e minuto, como o plano diz.
- P13, limites: a entrada não passa pelo diário, então a que chegar com o servidor caindo se perde.
- P13, desvio do plano, **decisão do Chefe por delegação de 31/12** (usuário: "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): a notícia de entrada leva o telefone só em memória, até a checagem de bloqueio, como as mensagens já fazem; o núcleo o tira antes de passar aos gatilhos, e ele não vai a banco nem a log. Motivo: bloqueio de administrador vale também para quem só é conhecido pelo telefone. O plano dizia que o telefone não chega ao núcleo.

- Decisão do Chefe por delegação (guarda `everyday-words`): o motivo de prazo e o de motor dizem "o app", não "o servidor"; sem exceção em `ALLOWED`. A frase de `server.messengers.trigger.unread` a guarda não acusa e fica.
- Revisão do P10 (B1), consertado: a rota de atividade mostra resultados só a quem vê a automação (`sees`); `answers` vale só para o sim ou não. Quem só responde pelo gatilho não recebe mais as linhas das execuções.
- Anotado da revisão (saída das execuções do gatilho no prazo e no apagar grupo), conferido com o agendador real: não há o que apagar. A execução que leva eventos não grava a resposta (`routines.ts`), nem o texto da pergunta ou do pedido de aprovação (`routine-waits.ts`); o teste em `routine-events.test.ts` prende isso, e retirar qualquer das duas proteções o derruba. Fica no registro a mensagem de falha do motor (`error`). Nenhum código de exclusão foi acrescentado; o Chefe decide se quer mais (delegação do usuário, 31/12: "Todas recomendações").
- Decisão do Chefe (31/12), sobre o `error` das execuções de gatilho: a mensagem de falha do motor pode trazer texto de terceiro e sai com a conversa. `forgetTriggerFailures` (`routines.ts`) apaga `error` e `attention`, com os códigos e parâmetros, na exclusão da conversa (`deleted-runs.ts`), por onde passam o prazo de 30 dias, o apagar grupo e o apagar a conversa à mão. Vale para toda execução de gatilho, também a de "canal caiu" quando a conversa dela é apagada à mão (não vence pelo prazo).
- O e2e do gatilho de grupo (pulado sem `WHOLE_READS`) é intermitente no teste da espera pelo responsável, também sem esta mudança (em 364f812a21); o teste de apagar grupo depende dele.
- Limites do motivo da falha apagado (pedidos pela revisora, 31/12): `routines.json` é reescrito sem zerar os blocos antigos do disco; cópias de segurança feitas antes e notificação já enviada ainda guardam o motivo.
- Teste 2 do e2e do gatilho de grupo, intermitente: corrida do teste, não do produto (provada forçando a ordem, mesmo ENOENT). A pendência existe antes de o primeiro turno acabar, e segurar de novo apagava o arquivo de soltura antes de o motor falso o ler. O teste agora espera a resposta do primeiro turno; três rodadas seguidas, 4 de 4, com `WHOLE_READS` ligado só em árvore descartável.
- **Verbos da janela do canal de evento (Chefe, 31/12):** “Ligar a…” (apontar para um bot ou setor) e “Ligar o canal” repetiam o verbo em português. Primeiro o Chefe aprovou “Ativar o canal”; voltou atrás, porque o estado diz “Ligado” e o gatilho “Ligar o gatilho”. Fica: o canal se liga e desliga, e o botão de apontar passa a “Ligar a um bot ou setor…” (chave própria da janela, `studio.channels.event.link`; o inglês “Link to…” não repete).
- P13, limite (achado da revisão, 31/12): bloqueio feito em outro dia a quem então só era conhecido pelo contato passageiro e pelo telefone, e que hoje entra identificado por LID, não é reconhecido: o id do dia muda, e o telefone não é consultado de quem o serviço identifica (regra de `blocks.ts`, a mesma das mensagens). No mesmo dia, o alias barra. Ruling do Chefe por delegação de 31/12 (usuário: "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): a regra fica como está. Mudar é decisão sobre `blocks.ts`, fora desta mudança.
