# Relatório: 2026-12-27-84, núcleo do módulo de canais

**Entregue em 2026-12-29:** os 16 passos estão na `main`, menos uma prova, a de [áudio com um serviço real](prova-de-audio.md), que depende do usuário. Nenhum canal real está ligado: o registro de canais tem só o canal simulado. As decisões e os limites de cada passo estão no [ledger](ledger.md); os contratos, na [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) e na [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md).

## O que passou a existir

- Um administrador cadastra vários canais, liga cada um a bots e escolhe o que cada ligação permite. Só pela web; nenhuma ferramenta de bot lê ou muda isso.
- A pessoa vincula o mensageiro à conta por convite ou código e confirma na web, com a senha de novo. A partir daí, conversa com o bot pelo mensageiro na mesma conversa que tem com ele na web.
- Quem não tem conta só é atendido onde a ligação aceita desconhecidos. Tem conversa própria, separada da de todos.
- Tudo que sai passa por um lugar só, que confere a permissão na hora de sair, assina e converte para o que o serviço aceita.
- Imagem, documento e áudio entram e saem; o áudio é transcrito quando há serviço de transcrição.
- Um bot passa a conversa a outro, e um operador assume e responde com o próprio nome.
- “Parar” encerra as mensagens; o administrador bloqueia, desbloqueia e apaga um contato.
- Queda, reconexão, pareamento e troca de número têm estado visível e aviso.

## O que foi provado

Motor falso, canal simulado, servidor de verdade.

| O quê | Onde |
| --- | --- |
| os três exemplos da spec juntos, em três canais, um por perfil de capacidade; varredura dos arquivos e do log atrás dos valores de teste | `server/messengers.e2e.test.ts` |
| processo morto em cada passo da entrada e da saída | `server/messengers/crash.test.ts` |
| conversa da pessoa, e contato de fora | `messenger-person.e2e`, `messenger-contact.e2e` |
| automação cujo texto muda pelo canal | `messenger-automation.e2e` |
| arquivos e áudio | `messenger-files.e2e` |
| pergunta e resposta, uma por vez | `messenger-asks.e2e` |
| transferência, com a falha do trabalho repassado | `messenger-transfer.e2e` |
| operador, e bloqueio | `messenger-operator.e2e`, `messenger-blocks.e2e` |

A conversão com o `ffmpeg` de verdade foi provada na VM em 27/12, com sete formatos. AMR não foi provado, e a imagem do servidor, que usa outra versão, não foi construída.

## Medidas

Motor falso, na VM carregada: indicação, e não alvo. Os números estão no ledger.

- **50 contatos juntos, porta de memória ligada:** todos respondidos, nenhum duas vezes, em 15 a 104 s.
- **200 contatos:** todos respondidos, nenhum duas vezes. A última resposta saiu em 449 s com a porta e em 241 s sem ela.
- A medida achou o servidor 10,9 s sem responder a mais nada com 20 contatos; depois da correção, 2,1 s.

## Falta

- **Prova de áudio com um serviço real.** Roteiro em [prova-de-audio.md](prova-de-audio.md), na mesma hora da prova do Telegram.

Dois pontos menores têm dona e não seguram esta mudança:

- a mesma falha de trabalho repassado pode ser avisada duas vezes depois de um reinício: [2026-12-29-08](../../../docs/changes/registro/2026-12-29-08.md), aberta;
- o estado final entregue a um bot que já tem sessão aberta com o contato está provado só em teste de unidade: a prova em servidor real é da [2026-12-27-96](../../../docs/changes/registro/2026-12-27-96.md).

Antes de um canal real aceitar gente de fora, o disco do servidor onde ele roda precisa ser cifrado, com a chave à parte (decisão do usuário, U3 da 94).
