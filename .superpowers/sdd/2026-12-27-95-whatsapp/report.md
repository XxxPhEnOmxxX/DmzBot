# 2026-12-27-95 — relatório

WhatsApp por QR Code como canal: código pronto e provado contra um WhatsApp falso, **não provado** com o real e fora do registro de canais. [Registro](../../../docs/changes/registro/2026-12-27-95.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canal-do-whatsapp-por-qr-code.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-por-qr-code.md) · [ledger](ledger.md).

## Resultado

Passos P0a a P8 do plano e o P9 sem a linha do registro (`20abaa50fe`, `4b9ae31742`, `cfefcc7468`, `1c61314eb3`, `c3dd7feebd`, `b6557f13e2`, `1e1b803fb0`, `2db980cac1`, `89384fa124`, `7c0e2eb9e4`, `1f28264639`, `870a4fd00d`, `1457dea311`, `d0d35f759f`, `761807d07d`), e a janela de conectar e o nó (`49bc970c75`, `3a882b9d03`, `19cd50e2b3`). P10 (número descartável), a linha do registro e o P11 não foram feitos.

## Testes e gate

Os testes de cada passo estão no [ledger](ledger.md). Na janela (31/12): canais, locales, guardas, catracas e preflight, 70 arquivos, 463 passados e 3 pendentes; `messenger-whatsapp` e `messengers` e2e, 21/21; rotas e `server/messengers/` no lote da primeira entrega da janela. Tipos e lint só dos arquivos tocados. Revisão da janela: exec-rev2, “pode juntar”, com 239/239 e quatro retiradas; o aceite a cada pareamento veio depois dela. Não provada: a imagem em arm64.

**Gate completo: não rodado.** Não há execução do `CI` para o conjunto; o projeto deixou o gate para a entrega final da fila.

## Conferência

Janela de conectar: capturas em Midnight e Daylight, larga e estreita, dos componentes de verdade com respostas de mentira no lugar do servidor; roteiro de navegador `studio-channels-ui` 1/1, com o canal simulado. Nada foi visto com o serviço real.

## Desvios

O modal passou do P9 para a T20 da 87 (Chefe, 28/12) e o aviso, o aceite e os textos só entraram em 31/12. O P5 foi dividido e o lado da thread ficou em arquivo próprio no P6 (ledger). A linha do registro ficou para depois da prova (usuário, 31/12).

## Limites para quem puser a linha no registro

A chave que desliga os grupos do WhatsApp por QR Code (resposta 5 de 31/12) e o teste `server/messenger-whatsapp-groups-off.e2e.test.ts` só existem na branch de prova. Quem puser a linha no registro (95 P11) precisa trazer junto a conexão com os grupos desligados e esse teste: nesta mudança a conexão declara grupos, e só a linha os abriria.

## Com o usuário

- **94 P9:** prova com um bot criado só para teste, com o token digitado por ele. Não provado.
- **95 P10:** prova com um número descartável e dois celulares, lendo o QR Code. Não provado.
- **Áudio da 84:** na mesma hora, pelo [roteiro](../2026-12-27-84-canais/prova-de-audio.md). Não provado.
- **Versão de prova no ambiente funcional:** `origin/prova/2026-12-27-94-95` (`5b115fa854`) contém a mudança inteira (`1b72f1bbe9`) mais as linhas do Telegram e do WhatsApp no registro, com grupos desligados; não há mais conflito. Fica fora da mudança e da integração, para a prova do usuário no ambiente funcional.
- **Teto ao afrouxar um limite de envio:** hoje não há; a tela avisa e o servidor só recusa número inválido. Criar um teto é escolha dele.
- **Ramo velho `bfdb6d19`:** apagado em 31/12 com o sim do usuário (“Apagar o ramo velho da 94/95: SIM”); era só local, e o mesmo conserto está em `e2f728c5cf`.

## Rastreabilidade da entrega

As specs não numeram requisitos; as linhas são os três exemplos e os critérios de sucesso. Resultado sem número é o que o ledger registrou na entrega do passo; não foi rodado de novo para este relatório.

| Requisito | Aceite | Tarefa | Teste e resultado observado | Revisão | Evidência |
| --- | --- | --- | --- | --- | --- |
| Três exemplos contra o falso | ponta a ponta | P9 | `server/messenger-whatsapp.e2e.test.ts` verde | — | ledger |
| Bateria comum sem exceção | contrato | P2 a P7 | `whatsapp-qr-contract.test.ts` | — | ledger |
| Núcleo não cita o serviço | guarda | P1 a P9 | `core.guard.test.ts` | — | ledger |
| Sessão, QR e código fora de log, erro, auditoria, arquivo e backup | varredura | P9 | e2e | — | ledger |
| Processo morto entre receber e gravar | nada some nem repete | P1 | `whatsapp-qr-crash.test.ts` | — | ledger |
| Falha fatal derruba só o canal | linha própria | P1, P4 | testes da conexão | — | ledger |
| Ritmo vale depois de reiniciar | espera certa | P3 | `whatsapp-qr-pace.test.ts` | — | ledger |
| Nenhum teste sai da máquina | guarda de rede | P1 | falso injetado | — | ledger |
| Sem aceite, nenhum código | recusa no servidor | janela | `routes/messengers.test.ts`, provado retirando | exec-rev2 | `3a882b9d03` |
| Funciona com o WhatsApp real | prova real | P10 | **não provado** (usuário) | — | [roteiro](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-29-prova-real-do-whatsapp-por-qr-code.md) |
