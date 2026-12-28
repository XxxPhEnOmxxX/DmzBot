# Ledger — 2026-12-27-88

[Registro](../../../docs/changes/registro/2026-12-27-88.md) · [Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md)

## Levantamento e spec (2026-12-28)

Lido no código, sem executar nada: nenhum teste, typecheck, lint ou servidor, por ordem da tarefa.

- **Conversa da ligação é de quem a concedeu.** `turn.ts` a abre com a chave de `grantedBy`, e `view.ts` mostra a conversa a `grantedBy`. Gravar ali o administrador lhe daria a conversa do bot pessoal de outro. A spec separa quem fez de quem lê.
- **Desfazer hoje compara a versão inteira da estrutura** (`apply.ts`): qualquer mudança depois o impede. A conferência de permissão do desfazer acontece antes do gravar.
- **O histórico tem buracos.** `/api/org` (`server/routes/org.ts`), importação (`org-setup-host.ts`) e restauração (`team-backup-structure.ts`) mudam a estrutura sem `org_changes`.
- **A pausa vive num arquivo** (`paused-bots.json`), fora da transação que cria o grupo. Por isso a marca “em montagem” fica no `identity.db`.
- **Perda de ligação ao mover** sai como “concedido” em `impact.ts`; pela Q11 é encaminhamento.
- **Entre pessoas, a web não faz nada hoje** (`webActions`), e o ajuste “ninguém” pausa as ligações existentes.

**Perguntas:** 11 ao Chefe. Decididas por ele em 2026-12-28, pela recomendação: P7 a P11. Aguardam o usuário: U1 a U6; a U5 foi dividida em liberar (a) e perguntar ou pedir trabalho (b).

**Leituras minhas, a conferir na revisão:** a “hora marcada” da Q17c é a que vem no recado, com um lembrete só; importação e restauração também nascem em montagem; turno sem pessoa não ativa equipe; a ligação da administração pausa se quem a criou perde a permissão, como na ADR 0023.
