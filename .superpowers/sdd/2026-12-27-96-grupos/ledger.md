# Ledger — 2026-12-27-96, canais em grupo

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canais-em-grupo.md`.

| Passo | Estado |
| --- | --- |
| P1 | feito nesta branch; **a primeira prova passou** |
| P2 | feito nesta branch |
| P3 e P4 | esperam o P8 da 84 na `main` |
| P8, P9 e P11 | esperam U1 |

## Resultado do P1

- Sete situações sem autorização (sem decisão, pendente, parado, recusado, fora, desconhecida e ilegível): sobra uma linha em `conversations`, com id oculto e nome do grupo selados. O texto, o nome e o telefone de quem escreveu e o id e o nome do grupo foram procurados em bruto em todos os arquivos da pasta, WAL incluído, e no log: nenhum achado.
- O mesmo num servidor de verdade com o canal simulado, em toda a pasta de dados, `messages.db` incluído, depois de o servidor já ter tratado uma mensagem posterior.
- Processo morto com SIGKILL no momento da decisão: nem a linha do grupo fica.
- Dezenove proteções do P1 e do P2 retiradas uma a uma. Os testes pegaram dezessete. Depois do ajuste de `readsSince`, mais três, todas pegas. As outras duas são redundantes: sem o estado `active` não há modo conhecido, e a referência da mensagem já leva a conversa.
- Não coberto: despejo de memória do processo e serviço real.

## Decisões e riscos

- Ruling (P1): o texto plantado na leitura em bruto prova pouco dos campos selados, porque selado não aparece. Por isso o teste também conta as linhas de todas as tabelas.
- Ruling (P1): `keepsOf` recebe também `known`. Edição e exclusão só são guardadas se a original foi. Sem isso, editar uma mensagem descartada gravaria o texto dela.
- Ruling (P1): encaminhada nunca chama, nem como resposta ao bot. Em Acompanha e Atua ela entra no lote.
- Ruling (P1): `standing` que lança avisa uma vez no log, só com o tipo do erro, até voltar a ser lido.
- Ruling (P1): do que se guarda, saem telefone e outros ids de quem escreveu, e o nome do grupo. No lote sai também o que a mensagem responde, porque pode ser fala de alguém bloqueado ou anterior à apresentação.
- Ruling (P1): `resume` só acorda conversa direta. Mensagem de grupo guardada espera o P5; até lá ninguém autoriza grupo, então nada é guardado.
- Risco para o P5: em Chamado, `quoted` pode trazer texto de alguém bloqueado. O P5 decide antes de entregar ao modelo.
- Ruling (P1): `readsSince` nulo descarta tudo em Acompanha e Atua, que esperam a apresentação, e não em Chamado, que não tem apresentação. Quando o serviço não deixa ler tudo, quem monta `standing` diz o modo `called` (P8).
- Risco para o P3: `readsSince` cobre também a época em que o canal ou o grupo esteve parado. Retomar tem de avançá-lo, inclusive em Chamado.
- Ruling (P2): os testes de grupo da bateria são pulados, e ditos como pulados, em conexão cuja montagem não traz `groups`. A do Telegram só passa a ser coberta quando a montagem dela os trouxer (P12).
- Intermitente, já na `main`: `server/identity/messengers.test.ts`, “is recorded once…”, procura `5511` no registro inteiro, com hashes e ids sorteados. Falhou uma vez aqui. Correção sugerida: procurar só nos detalhes.
- `messengers.db`: a versão 4 é do P8 da 84; a 5 fica para o P4 desta, combinado com a exec-84a.
