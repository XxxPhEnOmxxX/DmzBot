# Ledger — 2026-12-27-98, WhatsApp pela API oficial

Mudança: 2026-12-27-98
Responsável: exec-98; `server/messengers/drivers/whatsapp-official*`, `server/messengers/testing/fake-whatsapp-official.ts` e, no núcleo de canais, só o que cada passo do plano nomeia
Base: 2026-12-29, branch `dev/2026-12-27-98-contrato`, sobre a `origin/main` com o #1099
Autorização: spec e plano aprovados pelo Chefe em 2026-12-28, por [delegação do usuário](../../../docs/changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md); goal de 2026-12-29. P1 a P14 só contra o serviço falso; nenhuma chamada à Meta
Progresso: P1 feito
Evidência: ver “P1”
Bloqueios: P2 espera a 96 e o P6 da 97 na `main` (`supervisor.ts`, `messenger-host.ts`, `webhook-ingress.ts`, `server/index.ts`, Caddyfile); as migrações esperam `identity.db` 17 e `messengers.db` 10, da 99; P8 espera P7 e P12 da 97; P14 espera T19 e T20 da 87; P15 e P17 aguardam o usuário
Próxima ação: P9, na parte que só depende do contrato do P1; P2 quando as duas mudanças entrarem

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canal-do-whatsapp-api-oficial.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-api-oficial.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md)

| Passo | Estado |
| --- | --- |
| P1 | feito na branch `dev/2026-12-27-98-contrato` |
| P2 | espera a 96 e o P6 da 97 |
| P4, P5 e P6 | uma entrega só; esperam as versões 17 e 10 |
| P9 | feito na branch `dev/2026-12-27-98-conexao`, sobre o P1 |
| P10 | feito na branch `dev/2026-12-27-98-receber`, sobre o P9; a bateria comum fica para o P11 |
| P3, P7, P11 e P12 | a fazer |
| P8, P13, P14 | esperam outras mudanças |
| P15, P16, P17 | aguardam o usuário |

## Decisões do Chefe em 2026-12-29

- **Bancos.** Um número por banco para a mudança inteira: `identity.db` 18 e `messengers.db` 11. Por isso P4, P5 e P6 saem numa entrega só, com uma migração por banco. O plano os separava por tamanho.
- **“84 fechada”, no P13,** lê-se “código da 84 na `main`”. A prova de áudio real, que espera o usuário, não prende P13 nem P14.
- **P1** só acrescenta campos opcionais, porque outras executoras escrevem nos mesmos arquivos.

## P1 — contrato

- Acréscimos A1 a A10 no contrato, no canal simulado e na bateria comum. Nada muda para quem usa: só o simulado declara o que é novo.
- Vermelho lido antes do código: 21 casos.
- Oito proteções retiradas uma a uma, e os testes pegaram as oito: código da verificação, assinatura, cabeçalho sem prova, endereço de outro canal, modelo pausado, janela fechada, conexão chamada sem prova declarada e opção longa demais.
- Ruling: `notDelivered` nasce opcional em `DriverContext`; o plano o escrevia obrigatório. Obrigatório quebraria a checagem de tipos dos testes que outras executoras têm em curso. **Custo se errado:** uma falha tardia passaria em silêncio. O P7, que lhe dá efeito, o torna obrigatório.
- Ruling: `unfit` recusa como `unsupported` um modelo onde a conexão não os usa e uma opção acima de `choiceChars`. O plano só falava da conversão; assim a conexão também se protege.
- Ruling: os três motivos novos de recusa entram em `LineNotOut` (`shared/work-lines.ts`), fora da lista de arquivos do passo, porque o tipo acompanha `RefusedSend`. Os textos são do P7.
- O perfil `templates` da bateria deixa de ter grupos, como a tabela da spec manda. Os casos de grupo continuam provados nos outros perfis.
- `renamed` ainda não tem efeito: a entrada o descarta, como a tudo que não é mensagem, até o P4.
- Sem passo no plano: quem preenche `openChoices` na saída. Fica com o P7, que já mexe em `outbox.ts` e nos textos.
- Vermelho que não é desta mudança: “hands over a file whole, and stops a larger one before its end”, na bateria do WhatsApp por QR Code, falha às vezes também na `main` sem este código, com o mesmo número de bytes. É da 95; avisado ao Chefe.

## P9 — camada de chamada, serviço falso e abrir

- A conexão confere as credenciais e a conta, registra o número com o PIN, aponta as mensagens para este canal e relê a situação a cada hora. **Ainda sem efeito:** fica fora de `registry.ts`, e um teste falha se entrar antes do P15.
- Vermelho lido antes do código: os dois arquivos de teste falharam porque os módulos não existiam. Por isso o vermelho não mostra cada caso; quem mostra é a retirada das proteções.
- Nenhuma chamada à Meta. O formato de cada pedido veio da documentação pública, relida em 2026-12-29 (F3, F7, F15 e F23).
- **Achado na F3:** inscrever o aplicativo na conta sem endereço apaga o endereço que a conta tiver. A conexão só inscreve quando a conta não tem nenhum; com endereço, o aplicativo já está inscrito.
- Ruling: “desligar tira só o endereço que pôs” vira `signOut`, chamado sem conexão aberta, e não algo do `close`. Fechar também acontece quando o servidor reinicia, e aí o endereço tem de ficar. **Decisão do Chefe:** o gancho entra no contrato pela 95 (exec-84a), com `secrets` e `call`, chamado antes de apagar os segredos, ao remover e ao desligar o canal, com o motivo. Quando estiver na `main`, este `signOut` passa a ser o do contrato, antes do P13. **Até o núcleo o chamar, ninguém tira o endereço.** **Custo se errado:** a Meta segue chamando um canal removido e recebe recusa.
- Ruling: o PIN é apagado **antes** da tentativa. Se a resposta se perde, a pessoa digita outro. Tentar de novo sozinho poderia bloquear o número por 72 horas (F15).
- Ruling: se o endereço do número sumir com o canal ligado, a releitura da hora o repõe. Sem isso o canal ficaria mudo, sem sinal nenhum. De outro sistema, vira `in-use`.
- Ruling: situação desconhecida do número conta como no ar. A lista da Meta tem valores que não dizem se ele funciona; os erros de envio o dirão.
- Ruling: a leitura de resposta e a separação entre “não saiu” e “em dúvida” saíram de `telegram-api.ts` para `drivers/network.ts`, sem mudar o que fazem, para não haver duas cópias.
- O prazo de 2 minutos para arquivo existe como opção da chamada; quem o usa é o P10 e o P11. Enviar e receber ainda respondem que não dá.
- **Forma do gancho, acertada com a exec-84a:** `signOut?(context: Pick<DriverContext, "channel" | "session" | "secrets" | "call" | "signal"> & { reason: "removed" | "disabled" }): Promise<boolean>`, com prazo de 10 segundos e a conexão já fechada. Desligar e depois remover chama duas vezes, e o que já saiu conta como `true`. Se o P1 ainda não estiver na `main`, a 95 deixa `call` de fora e esta mudança o acrescenta. **Para o P13:** o aviso de `false` fala em aparelho conectado no celular e precisa de outro texto aqui.

## P10 — receber

- A conexão separa o que é do número dela, põe cada conversa em ordem e entrega um por um ao núcleo. A chamada só termina quando tudo está gravado. Arquivo é baixado por id, com endereço pedido na hora.
- Vermelho lido antes do código: o arquivo novo de leitura falhou por falta do módulo; na conexão, 11 casos falharam pelos motivos certos.
- Treze proteções retiradas uma a uma, e os testes pegaram as treze.
- Ruling: o plano prendia o P10 ao P4 na `main`. Saiu antes, porque `renamed` já está no contrato (P1) e a conexão está fora do registro. Até o P4, a troca de identificador não tem efeito. **Custo se errado:** nenhum para quem usa, porque ninguém pode conectar.
- Ruling: mensagem apagada pela pessoa (`revoke`) vira `delete`, como no modo por QR Code. A tabela da spec a deixava em “o resto”, que responde “não consigo ler isso” a quem só quis apagar.
- Ruling: `renamed` sem o identificador anterior é descartado, com o tipo no log. Não há a quem renomear: a pessoa entra como alguém novo.
- Ruling: situação “lida” conta como entregue, porque o aviso de entrega pode faltar ou chegar depois.
- As situações de envio já são lidas (`settled`), mas só o P11 as usa.
- **A bateria comum não rodou nesta conexão.** O plano pede aqui a parte da entrada, mas ela é uma só e exige enviar. Roda inteira no P11.
- Ainda não provado com o serviço real: o endereço de download (N7) e o formato do identificador da pessoa. Um identificador fora de letras, algarismos, ponto, `_` e `-` é recusado, e a mensagem não entra.
