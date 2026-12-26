# Ledger: 2026-12-24-32, rede para scripts Node do bot na caixa

[Registro e plano](../../../docs/changes/registro/2026-12-24-32.md). Trilha ajuste.

| Passo | Estado | PR | Data na `main` |
| --- | --- | --- | --- |
| Itens 1 a 5 do plano (variável na caixa, `ALL_PROXY`, Codex, MCP remoto `http://`, teste na caixa real) | na `main` | #440 | 2026-12-25 |
| Prova por motor (Q824) | por fazer; todos os motores “não provado” | | |

A mudança segue `em andamento` até a prova por motor.

## Verificação do código

Do #440, na branch juntada: os arquivos de teste tocados e as guardas de junção passam; typecheck 0; lint 0. A sessão autora relata 15 testes de caixa que já falhavam nesta VM com o código anterior e seguem iguais. Não rodados a suíte inteira, o gate completo, motor real nem outras versões do Node.

Tentativa em 2026-12-26, no funcional, com a caixa ligada: o turno em Claude foi recusado antes de o motor partir, porque o login por assinatura está em arquivo e a caixa não recebe arquivo de login. A prova de Claude continua **não provada**; nenhum turno chegou ao modelo.
