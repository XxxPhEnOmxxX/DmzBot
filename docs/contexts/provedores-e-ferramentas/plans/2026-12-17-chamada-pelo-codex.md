# Chamada de voz pelo Codex no servidor (2026-12-17-15)

Plano para aprovação. Causas lidas no código; nada testado com conta real.

## Hoje no modo local
- A chamada ao vivo pode usar o login ChatGPT do Codex CLI da máquina, sem chave de API (`server/live-codex.ts:31-37`).
- Só no app de desktop em macOS ou Windows; o login do plano ChatGPT feito dentro do app é recusado para voz.
- O CLI só negocia a sessão, sem ferramentas; o áudio corre no app (`live-codex.ts:90-200`).

## O que falta no servidor
- `localLiveCodex` exige o desktop dono do servidor, e `codexLiveCallRefusal` exige loopback (`server/live-access.ts:42`).
- Não há login do Codex por pessoa: a entrada pessoal cobre só o Claude (`server/routes/own-sign-in.ts:47`). O login do Codex no servidor é da instância (`providers.manage`).

## A Q307 já a retirou?
Não. A Q307 e a ADR 0016 retiram "voz e ditado locais" do desktop, junto do CUA; nenhuma cita a chamada pelo Codex, e o código dela sobreviveu ao 4a. Trato como perda a resolver.

## Bloqueio
- **Q357:** entre a 14-28 e a 14-27, instâncias por assinatura são recusadas no servidor. A chamada feita antes pararia na 14-28.
- **Q367 (14-27):** a conta é da instância, do Owner; a entrada pessoal sai. "Login da pessoa" passa a ser, no máximo, o do Owner que entrou.
- **Q363:** o CLI não recebe refresh token nem arquivo de login dentro da caixa. A spec da 14-27 não trata de voz; o CLI da chamada roda fora da caixa, e isso precisa de decisão e de ADR.

## Saídas
| | O que é | Custo | A pessoa perde |
| --- | --- | --- | --- |
| Esperar | fazer depois da 14-27 | baixo agora | a chamada pelo plano até lá; as por chave (OpenAI, Azure, Gemini, ElevenLabs) seguem, liberadas ao membro pela 17-08 |
| Adiantar a 14-27 | trazer a 14-27 (e antes a 14-28, pela ordem da Q329) para antes do 4b | muito alto: duas features grandes e experimentos com contas reais | nada |

Recomendo **esperar**: adiantar inverte uma ordem aprovada e segura o 4b por um recurso que só existia em macOS e Windows.

## Solução, depois da 14-27
1. Experimento curto, com aprovação, no Linux: o `codex app-server` negocia voz sem a restrição de plataforma? Sem isso, nada se constrói.
2. O servidor guarda quem fez o login da instância Codex e oferece a chamada pelo plano só a essa pessoa. Nenhuma credencial é copiada: o CLI usa o `CODEX_HOME` da instância, no servidor.
3. Sai a restrição de desktop apenas para esse caminho.

## Quem vê o quê
- Quem fez o login chama pelo próprio plano; os demais não veem a opção e recebem 403, administrador incluído.
- A chamada segue presa à conversa de quem chamou.

## Arquivos
`server/live-codex.ts`, `server/live-access.ts`, `server/live-session-wiring.ts`, o ponto do login da instância (definido pela 14-27), ligação em `server/index.ts`.

## Testes
- quem fez o login cria a sessão com CLI falso; outra pessoa é recusada;
- o ambiente do CLI não leva chave de API nem credencial de outra instância;
- sem login, a recusa diz o que fazer, em en e pt-br.

## Dependências e riscos
- 14-27 e 14-28. 17-08 (chamada para membro). 13-11, 13-12, 16-15: nenhuma.
- Os termos da assinatura para voz com um servidor no meio não foram conferidos.
- O experimento pode falhar no Linux; então não há o que construir, e a perda volta ao usuário.

## Tamanho
M, depois da 14-27.

## Perguntas
1. Ficar sem a chamada pelo plano Codex até a 14-27, ou adiantá-la? Recomendo ficar sem. Muda: até lá, chamar exige uma chave de voz da empresa.
