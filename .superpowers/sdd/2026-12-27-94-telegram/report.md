# 2026-12-27-94 — relatório

Telegram como canal: código pronto e provado contra um Telegram falso, **não provado** com o real e fora do registro de canais. [Registro](../../../docs/changes/registro/2026-12-27-94.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canal-do-telegram.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-telegram.md) · [ledger](ledger.md).

## Resultado

Passos P1 a P8b do plano (`dcb7d8db31`, `9ec9094105`, `dfee25448c`, `83fa0187ad`, `db474ac6ed`, `c3bde0d241`, `55ebfdf3bc`, `ae03577048`), a máscara do token (`958be1529a`) e a janela de conectar (`3a882b9d03`, `19cd50e2b3`). P9 (bot real), P9b (linha no registro) e P10 (fechamento) não foram feitos.

## Testes e gate

Os testes de cada passo, com o vermelho lido antes e as retiradas, estão no [ledger](ledger.md). Na janela (31/12): canais, locales, guardas, catracas e preflight, 70 arquivos, 463 passados e 3 pendentes; `server/messenger-whatsapp` e `messengers` e2e, 21/21 (os do Telegram não rodaram de novo depois da janela). Tipos e lint só dos arquivos tocados.

**Gate completo: não rodado.** Não há execução do `CI` para o conjunto; o projeto deixou o gate para a entrega final da fila.

## Conferência

Janela de conectar: capturas em Midnight e Daylight, larga e estreita, dos componentes de verdade com respostas de mentira no lugar do servidor; roteiro de navegador `studio-channels-ui` 1/1, com o canal simulado. Nada foi visto com o serviço real.

## Desvios

A conferência da janela contra o falso passou do P8 para a T20 da 87 (Chefe, 28/12), e foi nessa passagem que os textos ficaram sem leitor; entraram em 31/12. A linha do registro virou o P9b, depois da prova (Chefe, 29/12).

## Limites para quem puser a linha no registro

No Telegram a chave já existe na conexão (`createTelegram`, `groups`), mas vem ligada, e a linha escrita no plano (P9b) e no `registry.test.ts` não a passa: só essa linha abriria os grupos. Quem a puser (94 P9b) precisa passar `groups: false`, como faz a branch de prova, salvo decisão do usuário em contrário. Para o WhatsApp: A chave que desliga os grupos do WhatsApp por QR Code (resposta 5 de 31/12) e o teste `server/messenger-whatsapp-groups-off.e2e.test.ts` só existem na branch de prova. Quem puser a linha no registro (95 P11) precisa trazer junto a conexão com os grupos desligados e esse teste: nesta mudança a conexão declara grupos, e só a linha os abriria.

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
| Três exemplos contra o falso | ponta a ponta | P8 | `server/messenger-telegram.e2e.test.ts`, verde na entrega do passo | — | ledger |
| Bateria comum sem exceção | contrato | P6 | verde contra o falso na entrega do passo | — | ledger |
| Núcleo não cita o serviço | guarda | P1 a P8 | `core.guard.test.ts` | — | ledger |
| Token fora de log, erro, rota, auditoria, arquivo e backup | varredura | P3, P8 | e2e e `telegram-api.test.ts` | — | ledger |
| Queda entre receber e gravar | nada some nem repete | P5, P8 | e2e | — | ledger |
| Nenhum teste chama `api.telegram.org` | falso e guarda de rede | P3 | falso injetado | — | ledger |
| Funciona com o Telegram real | prova real | P9 | **não provado** (usuário) | — | [roteiro](prova-real.md) |
