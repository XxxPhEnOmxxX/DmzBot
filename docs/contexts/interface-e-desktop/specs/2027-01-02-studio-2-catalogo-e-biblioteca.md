# 2027-01-02-04 — Studio 2: “+” com catálogo, Biblioteca, teste antes de ativar e aprendizagem

**Situação:** aprovada pelo usuário em 2027-01-02.

Fontes: [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md) (Q15, Q24, Q62–Q65, Q67–Q70, Q79–Q81), [roadmap](../../../changes/decisions/2027-01-02-roadmap-studio-2.md), [plano](../plans/2027-01-02-studio-2-catalogo-e-biblioteca.md). D3.

## Só o usuário decide

Respondido em 2027-01-02: vale a recomendação de cada linha. **Citação** (2027-01-02): “Q87 isso deve ser configurável”, “Q88 como os membros fariam isso ?” e “restante todas recomendações”.

| Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- |
| U1. O teste pode consultar sistemas (leitura real)? | Não nesta mudança. O bot responde em texto e diz que ferramenta usaria e com que dados; nada é chamado. | Sem ferramenta. |
| U2. O bot novo exige teste aprovado para ativar? | Exigir pelo menos um exemplo e que todos passem; quem responde pela instalação ativa sem isso, com registro. | Essa regra. |
| U3. O responsável de setor cadastra servidor MCP? | Só por endereço remoto. Comando local roda no servidor e segue com `connectors.manage`. | Ele não cadastra servidor MCP. |
| U4. A revisão de aprendizagem já nasce ligada e aplica sozinha (`server/config.ts:575`, `docs/feature-flags.md`); a Q70 (“só propor” de fábrica) foi aceita com o dado errado de que ela vinha desligada. Qual é o padrão? | Manter **automática** no que o bot aprendeu sozinho, com histórico e desfazer, como hoje, e “só propor” em tudo o que é do setor, da empresa ou veio de fora. “Só propor” em tudo reduziria o que os bots já fazem e pediria uma pessoa a cada mudança. | O de hoje. |
| U5. Prova com o Claude real (gasta) antes de ligar a limpeza por padrão e de mudar qualquer padrão da aprendizagem. | Fazer, na entrega E4. | Padrão não muda. |

## Objetivo e experiência

Quem monta a empresa faz tudo sem sair do Studio (Q5).

- “+” abre no painel o catálogo do que cabe no nó: criar, conectar ou escolher algo já na tela.
- O que dá acesso mostra a prévia que o Studio já tem (`server/studio/impact.ts`), e tudo se desfaz.

## Escopo

Entra: catálogo (com capacidades); estado incompleto; ativar; testes; Biblioteca (janela grande, aberta pelo nó da empresa, pelo “+” e pela busca); controles da aprendizagem.

Fora: nós, visões e painel único (03); alcance e exceção (05); fila e custos (06); sugestão de passar ao setor (07); documentos e pastas (09); nó Humano (14).

## Design

### Catálogo

O servidor diz o que cabe: `GET /api/studio/catalog?node=<id>` devolve só o que quem pede pode fazer ali. Escolher algo existente chama a operação ou rota de hoje: `connect_bot`, `release_resource`, biblioteca de skills, rotinas, mensageiros. Criar usa o formulário que já existe (`PluginsPanel`, `bot-settings`, `studio/channels`).

Capacidades (Q79) são `connect_bot`/`disconnect_bot`, que só aceitam bot (`server/studio/connection-operations.ts`); o catálogo de setor não as oferece, como no protótipo. Setor recebe servidor MCP, app, skill e canal, que o código já libera a grupo. O computador segue exigindo quem gerencia o bot e `bots.trust` (`server/host/may-connect.ts`). O que não se tira aparece como “vem com a IA”.

Canais: o catálogo lê os tipos do registro (`/api/messengers/kinds`). Hoje `server/messengers/registry.ts` só monta `simulated`; os outros motores ficam fora até a 94 a 96 os registrarem. Canal de evento entra; Telegram e WhatsApp, quando registrados.

Informações, nesta mudança: pasta de trabalho do bot (`cwd`). Documento e base são da 09.

Modelos: os que já existem (`/api/bot-presets`, biblioteca de times e da organização). Todo bot criado por modelo nasce incompleto.

### Estado incompleto

Duas formas, porque os outros itens, ao contrário do bot, não existem sem os campos obrigatórios.

- **Bot:** campo `draft` no registro. `server/host/bot-holds.ts` passa a segurar bot com `draft`, o mesmo ponto que segura pausado e grupo em montagem; por ele passam conversa, rotina, canal, demanda, repasse e sala. Criado pelo Studio (catálogo ou modelo) nasce assim; os bots atuais e os pessoais não. `activate_bot` exige descrição e a regra de U2, na mesma permissão de quem edita o bot e responde por ele.
- **Ferramenta, app, canal, automação, skill e informação:** um rascunho em `studio-drafts.json` (`id`, tipo, nome, nó, autor, data). É só um lugar no mapa: nada o executa, então nada a impedir. Sem segredo. Completar cria o item pela rota de hoje e apaga o rascunho.
- Item existente e não pronto é derivado do que já há, sem campo novo: servidor MCP desligado (o padrão ao criar, `server/mcp-registry.ts`) ou sem login; canal sem pareamento ou desligado; automação desligada. Nenhum deles roda hoje.

A prontidão é calculada no servidor (`ready`, `missing[]`) e vem na leitura do Studio, só para quem já vê o nó.

### Teste antes de ativar

- Exemplos por bot: mensagem e o que se espera, em texto (até 20). Guardados em `bot-tests/<botId>.json`, com o último resultado de cada um.
- Rodar usa a chamada de texto sem ferramentas da IA do próprio bot, trabalho novo `bot-test` em `server/side-jobs.ts`: `generateText` onde existe, senão `generateMemoryText` (Codex e motores ACP, processo próprio em pasta vazia, sem ferramenta). Motor sem nenhuma das duas ativa com o aviso “esta IA não permite testar”; nunca se usa outra IA no lugar. Como não há ferramenta, **por construção** o teste não grava em sistema, não envia a contato, não cria demanda nem escreve memória. O texto do pedido leva instruções, essência, índice de skills, memória do bot e a lista do que está conectado, com o pedido de dizer que ferramenta usaria e com que dados, para o juiz conferir também a escolha.
- Julgamento: segunda chamada avulsa, mesma IA, recebe pedido, esperado e resposta e devolve `pass`, `fail` ou `inconclusive` com o motivo. Saída ilegível é `inconclusive`. A pessoa vê ambos. O esperado e a resposta entram como dados, nunca como instrução ao juiz.
- Quem dispara: quem pode editar o bot. Automático, só em bot ativo com exemplos, depois de mudança importante: instruções, essência, skill em uso, modelo, ou conexão e recurso dado ou tirado. Várias mudanças seguidas viram uma rodada. Cada resultado guarda o resumo (hash) disso; diferente, aparece “desatualizado”.
- Reprovar um bot ativo não o desativa: marca o nó (“testes falharam”), para a fila da 06.
- Gasto: a conta é a da IA do bot, registrada no uso como as outras; o teto existente (`assertWithinBudget`) recusa; uma rodada por bot por vez, na fila `backgroundTextSlots`.

### Biblioteca

Abas: ferramentas, skills, informações, canais, automações, modelos. `GET /api/library?kind=` compõe as listas atuais com o mesmo filtro de cada rota: ninguém vê mais que hoje. Cada item traz `usedBy` (só bots visíveis), estado, origem, versão e `can`.

- **Quem gerencia:** a empresa, a permissão atual de cada tipo (`connectors.manage` para MCP; `server.manage` para as bibliotecas; `server/identity/route-permissions.ts`). O responsável, os itens com dono no seu setor (`library-owners.json`; sem registro, é da empresa), só com alcance dentro do setor. Ele pode **propor** que vire da empresa; quem administra aprova. Os demais só leem o que já podem usar.
- **Segredo:** a leitura devolve apenas “configurado”; editar sem informar mantém o atual; versão nunca o guarda.
- **Versões com volta:** cópia da definição sem segredo a cada mudança (texto e referências da skill, configuração de MCP, automação, canal, modelo), as 20 últimas, em `library-versions/`. Voltar grava uma versão nova pela rota de escrita, com as mesmas conferências.
- **Mudar ou tirar** mostra antes quem é afetado; a confirmação leva a marca da leitura e, se mudou, devolve 409 com a prévia nova.
- **Arquivar:** desliga pelo interruptor existente e marca `archivedAt`; desfazer restaura o estado anterior. **Apagar de vez:** só item arquivado, ação separada com confirmação, pela exclusão que já existe.

### Aprendizagem

- Nível `off`, `propose` ou `auto`, no bot (`BotRecord.learning`), no setor (coluna `org_units.learning`) e na empresa (configuração). Vale o mais próximo; `features.skillReview=false` desliga tudo. Sem escolha em lugar nenhum, vale a U4. Quem cuida só de um subsetor ou bot reduz o nível, nunca amplia (Q18).
- `off`: não revisa nem conta. `propose`: toda mudança vira cartão. `auto`: aplica no que o bot aprendeu. Em qualquer nível, skill compartilhada, do setor, da empresa ou obrigatória, e o que veio de automação ou de fora, só se propõe (`server/routine-review-gate.ts`, hoje aplicado a compartilhadas só em linhas). Proposta fica pendente e visível no nó; nada espera tela aberta.
- A limpeza (curador da 92) segue o nível: desligada em `off`.
- Skill aprendida aparece com marca, histórico (versões acima), trabalho de origem, usos, parada apagada, arquivada só na lista, e tokens da revisão nos últimos 7 dias.
- Mudança aplicada em bot com exemplos roda o teste. Exemplo que passava e falha duas vezes seguidas devolve a versão anterior e registra o motivo. `inconclusive` não reverte.
- “Passar para o setor”: cópia proposta como item do setor; vale com o sim do responsável, que vê o texto inteiro e confirma que não há dado de cliente ou de pessoa.

## Rotas e autorização

| Rota ou operação | Quem |
| --- | --- |
| `GET /api/studio/catalog` | quem vê o nó; itens filtrados por `can` |
| `POST/PATCH/DELETE /api/studio/drafts` | quem pode criar aquele tipo naquele nó; apagar: autor ou quem gerencia o nó |
| `activate_bot` (`/api/studio/apply`) | quem gerencia o bot |
| `GET/PUT /api/bots/:id/tests`, `POST …/tests/run` | quem edita o bot; respostas nunca a quem só vê |
| `GET /api/library`, `…/:kind/:id/versions` | o filtro atual de cada tipo |
| `POST …/restore`, `…/archive`, `…/unarchive` | quem gerencia o item |
| `POST …/propose`, `…/approve` | responsável propõe; permissão da empresa ou do setor de destino aprova |
| `PUT …/learning` (operação `set_learning`) | quem gerencia o bot ou o setor |

Erros: 404 para o que a pessoa não vê, 403 sem permissão, 409 estado mudou. Ativar, arquivar e aprovar repetidos não duplicam efeito. Rodada interrompida por reinício fica `inconclusive`.

## Segurança e operação

Auditoria de ativar (e do ativar sem teste), arquivar, apagar, aprovar e mudar o nível, sem texto de conversa nem segredo. Arquivos novos com modo 0600; ilegível, bloqueia a escrita e não é reescrito. Mudança só aditiva; sem dependência nova.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 catálogo por nó e permissão | A1: setor não oferece capacidade; sem `bots.trust` o computador é recusado; canal não registrado não aparece. |
| R2 incompleto não trabalha | A2: bot `draft` recusa conversa, rotina, canal e repasse; ativado, trabalha. A3: rascunho não aparece a motor nenhum. |
| R3 teste isolado | A4: com drivers falsos, a rodada só faz chamadas avulsas; nenhuma ferramenta, mensagem, demanda ou memória. |
| R4 ativação e mudança | A5: sem teste aprovado, recusa (U2). A6: mudar instrução marca desatualizado e roda uma vez. |
| R5 Biblioteca | A7: pessoa comum não vê item de outro setor nem segredo; responsável não muda item da empresa. A8: voltar versão e arquivar/desfazer. A9: apagar recusa item não arquivado. |
| R6 aprendizagem | A10: nível mais próximo vale; subsetor não amplia; `propose` não aplica. A11: falha repetida reverte. |

## Emendas

- `DESIGN.md`, seções 2, 9 e 18: “+”, catálogo, janela da Biblioteca, marca de incompleto (bloqueia, ao contrário do grupo em montagem, que hoje só avisa).
- Charters de Interface, Servidor e conversas e Identidade.
- ADR nova: rascunho e bot incompleto; dono de item por setor (estende a ADR 0025).
