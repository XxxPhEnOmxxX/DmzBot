# Spec — Dados na sala e download do export (2026-12-22-07)

> Decisões aprovadas em 2026-12-24 ([grilling](../../../../.superpowers/sdd/2026-12-22-07-dados-da-sala/grilling.md), Q738 a Q741, mais Q482 e Q483). Esta spec e o [plano](../plans/2026-12-24-dados-da-sala.md) foram aprovados pelo usuário em 2026-12-24 (“Aprovo as cinco”).

## Objetivo e experiência

Hoje o resultado de dados numa sala de vários agentes só aparece no cartão da conversa: não dá para abrir a tabela, ordenar, filtrar nem exportar. E o export da aba Dados grava um arquivo no disco do servidor e mostra um caminho que quase ninguém alcança.

- **Na sala:** o cartão ganha "Abrir em Dados". A aba abre ao lado da conversa, sem sair da sala.
- **Export:** o arquivo baixa no navegador de quem clicou.

### Com uma pessoa presente

Numa sala com os agentes "Estoque" e "Vendas", Ana pede uma comparação. Cada um carrega a sua parte e mostra um resultado. Ana clica em "Abrir em Dados" no cartão do "Vendas": o painel abre ao lado, com "Vendas" no topo. Ela ordena a tabela, troca para "Estoque" no seletor, volta, escreve "agrupa este por mês" para o "Vendas", que sabe qual resultado ela está olhando, e baixa o `.xlsx`.

### Sem ninguém olhando

Uma rotina de sala carrega e analisa de madrugada. Nada nesta mudança pede uma pessoa: os agentes continuam gravando com `data_export` na pasta da conversa, como hoje. De manhã, quem lê a sala abre o cartão, explora e baixa o que quiser.

## Escopo

**Incluído:** painel lateral de Dados na sala; linha "Dados" no painel da sala; seletor de bot; o bot saber o resultado olhado; download pelo navegador na aba Dados, na sala e na conversa privada.

**Fora:** juntar tabelas de bots diferentes; mudar o `data_export` do agente; permissão nova; limite de tamanho.

**Dependências:** 2026-12-14-13 (entregue). Nenhuma das 2026-12-13-11, 2026-12-13-13, 2026-12-13-14 e 2026-12-14-28 é necessária. A sala de um grupo (13-11) usa as mesmas regras: quem lê a sala vê os dados dela. O que a 13-13 marca como conteúdo de fora na carga de dados não muda aqui.

## Design

- **Por bot.** Cada bot da sala tem as próprias tabelas; a aba mostra um por vez. O SQL de um não enxerga a tabela de outro.
- **Quem vê e faz.** Quem lê a sala abre, filtra, roda, exclui cartão e exporta, como as rotas já permitem hoje. A conferência continua no servidor, por conversa e audiência.
- **Linha "Dados".** O painel da sala pergunta ao servidor quais bots da sala têm dados, sem abrir banco nenhum (rota nova `GET /api/groups/:id/data`, resposta `{ bots: [ids] }`, mesma regra de acesso da sala). Sem bot com dados, a linha não aparece. O seletor usa a mesma lista.
- **Painel.** Ocupa o lugar do painel da sala; fechar volta à sala como estava. Abrir pelo cartão leva ao resultado dele. Em tela estreita segue o comportamento do painel da sala.
- **Resultado olhado.** A mensagem para a sala leva o bot e o cartão que a pessoa tem abertos. O servidor só entrega a dica ao turno do bot dono do resultado; aos outros, nada.
- **Download.** O mesmo `POST …/data/export` passa a responder os bytes, como anexo, com nome tirado do título. O arquivo é gerado numa pasta temporária e apagado; nada se acumula no servidor e nenhum caminho volta ao navegador.

## Interfaces e UX

Textos em `en` e `pt-br`. Midnight e Daylight, 1440 e 390 px, teclado. Estados: carregando, sem dados, erro de leitura, motor de dados indisponível, falha no download. O seletor tem rótulo acessível.

**Ferramenta do agente:** nenhuma nova. Nada aqui é configuração, e o agente já carrega, consulta, mostra e exporta. Custo em tokens: nenhum, salvo a dica curta do resultado olhado, que já existe na conversa privada.

## Segurança e operação

- Cada leitura e export confere a pessoa, a conversa e a audiência no servidor, como hoje.
- A dica do resultado olhado nunca vai a bot que não é dono dele.
- O download de um arquivo grande passa pela memória do navegador; não há teto, por decisão do usuário nesta fase.

## Verificação e mudança

Critérios de aceite:

1. Pelo cartão, a aba abre na sala, no resultado clicado, e a conversa continua.
2. Numa sala com dois bots com dados, o seletor troca entre eles; um bot sem dados não aparece.
3. Quem não lê a sala recebe a mesma recusa de hoje em todas as rotas, inclusive a nova.
4. O export baixa o arquivo nos cinco formatos e não deixa arquivo no disco nem caminho na resposta.
5. O turno do bot dono recebe o resultado olhado; o de outro bot, não.

Atualiza o `context.md` de Interface e desktop e o de Servidor e conversas. Sem migração.
