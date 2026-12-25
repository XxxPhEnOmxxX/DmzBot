# Spec — quem vê cada automação (2026-12-13-10)

Mudança [2026-12-13-10](../../../changes/registro/2026-12-13-10.md). Decisões: [grilling](../../../../.superpowers/sdd/2026-12-13-10-visibilidade-das-automacoes/grilling.md) e [ADR 0027](../../../architecture/decisions/0027-quem-ve-cada-automacao.md) (aceita). Spec e plano aprovados pelo usuário em 2026-12-24.

## Dois pontos para conferir antes de aprovar

- **Sala:** quem está na sala e não é o autor nem gerencia o bot **continua sem ver** a rotina nascida nela. A Q761 só tira acesso de quem gerencia e não lê a sala; não dá acesso novo a ninguém.
- **Canal de entrada:** fica **fora** desta mudança e segue a [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md). Nele, quem gerencia e conversa com os bots do fluxo continua vendo o fluxo.

## Objetivo e experiência

**Problema.** Quem administra um bot lê hoje o texto das instruções que outra pessoa escreveu para uma rotina, um webhook ou um evento de app, inclusive de uma rotina nascida numa sala que o administrador não lê. A instrução pode carregar dado de qualquer negócio.

**Resultado.** Administrar é saber o que existe, quando roda, de quem é e se está funcionando. O conteúdo é do autor. Quem precisa do conteúdo **assume** a automação, à vista do autor.

Três níveis, iguais em todo lugar:

| Nível | Quem | O que vê |
| --- | --- | --- |
| **Completo** | o autor; na meta e no webhook de sala, também quem lê a sala | tudo, como hoje |
| **Resumo** | quem gerencia o bot, na automação de outra pessoa criada na tela, no webhook e no evento de app | nome, quando roda, autor e estado |
| **Nada** | os demais; a automação nascida na conversa privada de outra pessoa; a nascida numa sala que a pessoa não lê | a automação não existe para ela |

"Quem gerencia" é quem tem `bots.manage` e, quando os grupos existirem (2026-12-13-11), também o responsável do grupo do bot. O DmzBot próprio de outra pessoa continua como hoje.

### Dois exemplos de ponta a ponta

**Com a pessoa presente.** Marta administra o bot de atendimento. Ana criou nele a rotina "Fechamento do dia". Marta pergunta ao agente: "o que roda sozinho neste bot?". Ele responde: "Fechamento do dia, todo dia às 18h, da Ana, ativa; as instruções são dela". Ana saiu de férias e Marta precisa mudar a rotina. Ela pede "quero assumir a Fechamento do dia"; o agente mostra um cartão que diz o que muda (a rotina passa a rodar em nome de Marta, Ana é avisada), Marta confirma e então vê e edita as instruções.

**Sem ninguém olhando.** Um sistema de fora chama um webhook que Ana criou. A execução roda em nome dela, na conversa dela, dentro do mandato dela. Marta vê na tela de Automações que o webhook existe, quando disparou e se falhou. Se falha por falta de autoridade, o DmzBot pausa e avisa, como hoje. Marta nunca vê o que o sistema mandou nem o que o bot respondeu.

### Quem gerencia e não lê (Q758)

Ela pode criar rotina e webhook para o bot. Como não há conversa que ela abra, o resultado de cada execução aparece para ela no acompanhamento das automações, com o estado e a resposta final. Só o autor vê a resposta.

**Critérios de sucesso:** um teste em servidor isolado mostra, para cada tipo de automação e cada pessoa, o nível acima, por todos os caminhos de leitura.

## Escopo

**Incluído:** a regra dos três níveis; sua aplicação nas listas e na consulta por id, nos eventos ao vivo, no calendário, na ferramenta do bot, na exportação (tela e ferramenta, inclusive a de departamento) e nos eventos do acompanhamento; a ação **Assumir**, na tela e pelo agente; o aviso ao autor anterior; o resultado no acompanhamento para quem gerencia sem ler.

**Fora:** o canal de entrada (segue a [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md)); mandato e a tela de acompanhamento em si (2026-12-14-28); quem lê conversas, salas e memória; ampliar o que quem está numa sala vê.

**Dependências:**

- 2026-12-24-33 e 2026-12-24-34 na `main` (regras de sala na ferramenta e na exportação).
- 2026-12-14-28: o acompanhamento e o mandato. Os itens "Assumir pede mandato novo" e "resultado no acompanhamento" dependem dela; o resto não.
- 2026-12-13-11: só amplia quem é "quem gerencia"; não bloqueia.
- 2026-12-13-13 e 2026-12-13-14: nenhuma. Ligações não são automações.

## Design

- **Uma função só** responde, para uma pessoa e uma automação: completo, resumo ou nada. Toda leitura a consulta; nenhuma rota repete a regra.
- **O resumo é uma lista do que entra**, não do que sai: nome, bot, tipo, agenda ou evento e app, ligado ou pausado e o motivo, falhas seguidas, contagem da semana, autor. Campo novo nasce fora do resumo. Ficam fora, entre outros: instruções, script e argumentos, filtro, amostra recebida, endereço e segredo do webhook, anexos, textos de erro e prévias.
- **Nascida numa sala:** vale a sala de origem. Sala apagada: só o autor.
- **Execuções** continuam só do autor.
- **Exportar:** automação que a pessoa só vê em resumo fica fora do arquivo, e a tela e o agente dizem quantas ficaram. **Exceção (Q803, 2026-12-25):** quem administra o servidor (`server.manage`) leva no backup todas as rotinas dos bots que vão no arquivo, com o texto; o arquivo é a única leitura por esse caminho, e tela e rotas continuam em resumo.
- **Restaurar:** a automação de outra pessoa volta ao autor, desligada, com o motivo “aguarda o autor”; só ele a liga ou roda, e outra pessoa só assumindo, o que não a liga. Webhooks e eventos de app entram pela mesma regra (Q839), sem segredo, endereço nem ligação de conta.
- **Desfazer:** quem mudou pela conversa uma automação que não vê por inteiro continua podendo desfazer. O conteúdo anterior fica num arquivo só do servidor, por 7 dias, e nunca vai ao cartão, a uma rota ou a uma exportação. O Desfazer devolve a automação ao autor anterior, pausada se ele já não tiver permissão, e o avisa.
- **Assumir:** exige a permissão da área (`routines.create` ou `webhooks.create`), "editar" no bot e ver a automação ao menos em resumo. Passa a rodar em nome de quem assumiu; as execuções anteriores e as conversas delas não vêm junto. O autor anterior recebe um aviso na caixa de entrada, e a Auditoria grava `agents.work-taken` (já existe). Pela conversa, assumir pede a confirmação da pessoa num cartão (ADR 0021, Q777). Quem assume dá um mandato novo; o do autor anterior não é herdado (ADR 0021), e sem escolha a automação fica sem classe nenhuma.
- **Mudar sem ler:** pausar e apagar continuam. Reescrever as instruções pela ferramenta já assume hoje e continua assim, agora com o mesmo aviso.
- **Concorrência:** quem assume enquanto uma execução roda não muda essa execução; a próxima usa o novo autor. Assumir duas vezes não repete o aviso.

## Interfaces e UX

- **Tela Automações:** item em resumo mostra nome, quando roda, autor e estado, a frase "As instruções são de {autor}" e o botão **Assumir** (com confirmação). O calendário mostra o mesmo item.
- **Agente:** `trigger_info` devolve o resumo com a marca de conteúdo oculto; `trigger` ganha a operação de assumir, com cartão de confirmação também no acesso total. Estender a ferramenta que já existe, sem criar outra.
- **Contrato:** a resposta das listas ganha um indicador de conteúdo oculto; o campo das instruções vem ausente, não vazio.
- Larguras larga e estreita, temas Midnight e Daylight, textos em `en` e `pt-br`.

## Segurança e operação

O resumo não é sigilo absoluto: quem gerencia e pode editar o bot consegue assumir e então ler. O que a regra garante é que ler é um ato explícito, registrado e avisado ao autor. Auditoria sem conteúdo.

## Verificação e mudança

Sem migração nem compatibilidade: não há instalação em produção. Testes: o `server/routine-visibility.e2e.test.ts` ampliado (Q758, Q760 a Q762), testes da função única, os e2e de rotina e webhook e a conferência na tela (skill `verify-dmz`). Na entrega: o [charter de Servidor e conversas](../context.md) e a emenda ao que a decisão de 2026-12-17-46 registrou.
