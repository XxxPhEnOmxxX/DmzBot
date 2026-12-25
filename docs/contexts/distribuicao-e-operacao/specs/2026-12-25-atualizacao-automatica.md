# Spec — Atualização automática das instalações (2026-12-12-06)

> **Proposta.** Espera a aprovação do usuário, com o [plano](../plans/2026-12-25-atualizacao-automatica.md). As Q806 a Q821 estão respondidas ([grilling](../../../../.superpowers/sdd/2026-12-12-06-atualizacao-automatica/grilling.md)); as Q841 a Q849 estão no fim desta spec. Arquitetura: [ADR 0028](../../../architecture/decisions/0028-atualizacao-puxada-das-instalacoes.md) (proposta). A execução fica para depois (Q812).

## Objetivo

**Problema.** Cada empresa tem a sua VM. Hoje alguém precisa entrar em cada uma e rodar o atualizador. Versão parada é correção que não chega.

**Resultado.** A instalação busca a versão nova sozinha, instala na janela escolhida, volta sozinha se der errado e avisa quem precisa saber. Ninguém precisa estar olhando.

## Como funciona

1. O usuário (fornecedor) publica uma versão à mão. Ela entra no canal **antecipado**.
2. Passadas 48 h sem ele segurar e sem volta automática no antecipado, ela é promovida ao **estável**.
3. Cada instalação lê o seu canal, que é um arquivo público com só a versão e a assinatura.
4. Ela baixa as imagens privadas com o token dela e confere as assinaturas, com o servidor ainda no ar.
5. Na janela, para de aceitar turnos novos, espera os em curso até o limite e reinicia.
6. Copia os dados, troca servidor, Caddy e scripts, e checa a saúde. Se não passar, volta.
7. Avisa quem administra e, se ligado, o fornecedor.

## O que quem administra escolhe

Na tela ou conversando com o agente, com a permissão de administrar o servidor.

| Ajuste | Padrão |
| --- | --- |
| Como atualizar: sozinho, ou avisar e esperar o meu sim | sozinho |
| Canal: estável ou antecipado | estável |
| Janela de manutenção (dias, início e fim, no fuso da instalação) | todos os dias, 03:00–05:00 |
| Limite de espera dos turnos em curso | 30 min |
| Adiar uma versão | nada adiado |
| Aviso ao fornecedor | ligado |
| Antecedência dos avisos de token | 30 e 7 dias |
| Idade máxima do backup para atualizar sozinho | 24 h |

As 48 h de promoção são ajuste do lado do fornecedor. O tempo da checagem de saúde já é ajuste da VM (120 s).

## Exemplo com quem administra olhando

Marta administra uma empresa e escolheu “avisar e esperar o meu sim”. Recebe na caixa de entrada: “Versão 0.4.0 pronta. Notas”. Ela pergunta ao agente: “o que muda, e dá para instalar hoje à noite?”. O agente resume as notas e Marta diz sim. O servidor baixa e confere as imagens enquanto todos trabalham. Às 03:00 para de aceitar turnos, espera os dois que corriam, reinicia e volta. De manhã a tela mostra “atualizado para 0.4.0”. Se Marta tivesse dito “pula essa”, a 0.4.0 ficaria adiada e a 0.4.1 seria oferecida normalmente.

## Exemplo de madrugada, sem ninguém

Uma instalação com o padrão tem rotinas e agentes ligados a sistemas. Às 03:00 há um turno longo conferindo lançamentos. O servidor recusa turnos novos; o que chega por rotina fica para depois. Aos 30 minutos o turno longo ainda corre: ele é interrompido e retomado depois do reinício. A rotina das 03:10 roda atrasada, uma vez. Nada esperou resposta de ninguém. Quem administra vê o registro na Auditoria, e o fornecedor recebe o aviso mínimo.

## Exemplo de falha com volta

A 0.4.1 não responde na checagem de saúde. O atualizador põe de volta a versão anterior e a cópia dos dados tirada antes, sobe o servidor e marca a 0.4.1 como “não repetir” nesta VM. Quem administra recebe: “A atualização para 0.4.1 não funcionou. O servidor voltou à 0.4.0”. O fornecedor recebe o resultado “voltou”; a 0.4.1 não vai ao estável. A próxima tentativa é a versão seguinte.

## Regras

- **Volta:** automática só dentro da checagem de saúde. Depois dela, o conserto é uma versão nova. A volta à mão continua possível e avisa que se perde o que foi escrito desde a atualização. A versão desfeita à mão também não volta a entrar sozinha.
- **Backup:** se o último backup cifrado falhou ou tem mais de 24 h, a atualização automática espera e avisa. “Atualizar agora”, apertado por uma pessoa, segue possível com o aviso.
- **Token:** faltando 30 e 7 dias, avisa quem administra (tela e Auditoria) e o fornecedor. Renovar é manual; a data informada é atualizada junto.
- **Bloqueio do operador:** o `"updates":"hold"` da VM continua valendo acima de tudo.
- **Segurar e retirar:** segurar é não promover. Retirar é o canal voltar à versão anterior: quem ainda não atualizou não atualiza; quem já atualizou fica onde está e recebe o conserto na versão seguinte.
- **Só `amd64`** e só a instalação feita pelo instalador.
- **Versão que pede mais que servidor, Caddy e scripts** (por exemplo, o arquivo de composição): ver Q848.

## Aviso ao fornecedor

Leva exatamente três campos, e nada mais:

| Campo | Conteúdo |
| --- | --- |
| `installation` | identificador aleatório da instalação |
| `version` | versão que está rodando |
| `lastUpdate` | resultado da última atualização: `none`, `updated`, `rolled-back`, `rollback-failed` ou `not-changed` |

Sem conteúdo, nomes, pessoas, bots nem uso. Quem administra desliga e a atualização segue igual. O aviso de token vencendo pede um quarto campo: é a Q845, aberta.

## Limites que ficam

- Durante a troca o servidor fica fora. Um evento enviado por webhook nesse intervalo depende de quem envia tentar de novo; a sondagem de canal retoma depois.
- Rotina que venceu várias vezes durante a parada roda uma vez; as anteriores ficam registradas como perdidas (comportamento de hoje).

## Critérios de sucesso

- Versão publicada chega a uma instalação com o padrão sem nenhuma ação nela.
- Versão que não passa na saúde deixa a instalação como estava, com um aviso, e não é tentada de novo.
- Nenhum turno é cortado antes do limite; o cortado é retomado.
- Todo ajuste da tabela muda pela tela e pela conversa.
- O aviso ao fornecedor tem só os campos listados.

## Perguntas abertas

- **Q841. Quem assina o arquivo de canal?** (A, recomendada) uma chave própria do fornecedor, guardada fora do GitHub: publicar, segurar e retirar não dependem do Actions. (B) o mesmo fluxo que assina as imagens: sem chave para guardar, mas cada mudança de canal precisa de um workflow.
- **Q842. Onde o arquivo de canal fica?** (A, recomendada) numa branch `channels` deste repositório público, com o endereço como ajuste da VM; se o repositório fechar, muda para um repositório público só de canais. (B) já criar o repositório só de canais.
- **Q843. De onde a VM tira os scripts e o Caddy novos?** (A, recomendada) do mesmo registro privado das imagens, com o mesmo token e a mesma conferência de assinatura. (B) dos anexos da release, que exigem repositório público: o token da VM só lê pacotes (não conferido contra o GitHub).
- **Q844. Quem recebe o aviso mínimo?** (A, recomendada) um endereço do fornecedor atendido por um DmzBot dele, pelo canal de entrada que o produto já tem: nenhum serviço novo. (B) um serviço pequeno à parte. (C) e-mail pelo SMTP da instalação: depende de SMTP e revela o remetente.
- **Q845. O aviso de token cabe no aviso mínimo?** A Q816 manda avisar o fornecedor por ele; a Q811 lista três campos. (A, recomendada) um quarto campo `tokenExpiresWithinDays` (30, 7 ou vazio), nunca a data nem o token. (B) ficam três campos e o fornecedor anota os vencimentos à parte. O canal de cada instalação não vai no aviso em nenhum caso: o fornecedor mantém a lista dele.
- **Q846. Quem promove ao estável depois das 48 h?** (A, recomendada) um programa do lado do fornecedor, rodado por temporizador, que lê os avisos e publica o estável, ou segura se houve volta. (B) a instalação estável conta 48 h desde a publicação e segurar é só manual: mais simples, mas a volta no antecipado deixa de bloquear sozinha, o que muda a Q820.
- **Q847. Sem nenhuma notícia do antecipado, promove?** A Q820 diz “sem volta registrada”, o que promove mesmo sem ninguém no antecipado. (A, recomendada) exigir pelo menos um “atualizado” de uma instalação antecipada; sem isso, espera e avisa o fornecedor. (B) seguir a Q820 ao pé da letra.
- **Q848. E a versão que muda o que só o instalador escreve** (composição, serviços do sistema)? (A, recomendada) a atualização automática espera e avisa “esta versão pede o instalador”. (B) a atualização reescreve também esses arquivos: menos ação manual, mais risco e mais trabalho.
- **Q849. O texto que diz “repositório privado” muda?** O `context.md` de Distribuição e a [ADR 0009](../../../architecture/decisions/0009-release-manual-em-rascunho.md), item 5, dizem que a imagem só é publicada com o repositório privado; o `docker.yml` e o `scripts/ghcr-private.sh` exigem só o pacote privado (2026-12-12-09, E13). (A, recomendada) corrigir o texto para “pacote privado”, que é o que o código faz. (B) manter o texto e mudar o código para exigir o repositório privado, o que hoje impede publicar imagem.
