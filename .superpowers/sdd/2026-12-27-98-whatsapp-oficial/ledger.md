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
| P3, P7, P9 a P12 | a fazer |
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
