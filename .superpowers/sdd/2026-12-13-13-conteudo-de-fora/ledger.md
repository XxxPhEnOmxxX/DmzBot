# Ledger: 2026-12-13-13, conteúdo de fora não dá ordem

Plano: docs/contexts/provedores-e-ferramentas/plans/2026-12-24-conteudo-de-fora.md.

| Fatia | Estado | PR | Data na `main` |
| --- | --- | --- | --- |
| Grilling, ADR 0022, spec e plano | na `main` | #340 | 2026-12-24 |
| F0, classificação de ações | na `main` | #349 | 2026-12-24 |
| F1, marca "leu conteúdo de fora" | na `main` | #366 | 2026-12-24 |
| F3a, porta no turno com pessoa e skill importada | na `main` | #382, #400 | 2026-12-24 e 25 |
| F3b, linha do cartão | na `main`, com captura; título em palavras e frase uma vez só | #391, #576 | 2026-12-25 |
| F2, marca no texto | na `main` | #407 | 2026-12-24 |
| F5, skill importada | na `main` (F3a e F7a); o evento da Q881 entrou no #525 | #382, #493 | 2026-12-25 |
| F4a, publicações seguem "Enviar em seu nome" | na `main` | #462 | 2026-12-25 |
| F4a2, mensagens seguem a regra de enviar sem perguntar | na `main` | #473 | 2026-12-25 |
| F4b, classificar ferramentas de MCP próprio | na `main`, com captura | #470 | 2026-12-25 |
| F4c1, porta do MCP próprio no runtime de API | na `main` | #513 | 2026-12-25 |
| F4c2, porta nos motores de CLI | na `main`: Claude Code, ACP e Muse, Pi, Codex (sem prova com CLI real) e o aviso de recurso e prompt | #526, #539, #542, #544, #546 | 2026-12-25 |
| F4c, resultado marcado no texto e servidor por endereço do Codex na porta | na `main` | #564 | 2026-12-25 |
| Q907, a marca na conversa é feita na porta | na `main` | #551 | 2026-12-25 |
| F6, eventos | na `main` | #498 | 2026-12-25 |
| F7a, portas de apps, e-mail e rotas internas | na `main` | #493 | 2026-12-25 |
| F7b, nível, comandos, arquivos, navegador e MCP próprio sem pessoa | na `main` | #493 | 2026-12-25 |
| F7c, esperar o responsável | na `main` | #503, #506 | 2026-12-25 |
| F8, tema da própria pessoa (Q877) | na `main` | #447, #467 | 2026-12-25 |
| Pagamento em conversa marcada (Q890) | na `main` | #517 | 2026-12-25 |
| Evento da Q881 e registro da decisão do cartão segurado | na `main` | #525 | 2026-12-25 |
| Q879 em `mcp_server` | na `main`, junto com o fechamento | #559 | 2026-12-25 |
| Q882, fatia A: marca no texto que passa entre conversas | na `main` | #548 | 2026-12-25 |
| Q882, fatia B: automação acordada por roteiro nasce marcada | na `main` | #552 | 2026-12-25 |
| Q882, teste das duas rotas do Skill Burger | na `main` | #555 | 2026-12-25 |
| F9, fechamento | documentos, testes, capturas e [relatório](report.md) feitos; prova no funcional feita em 2026-12-26 (6 de 6) | | 2026-12-25 |
| Q921: login salvo sem cartão em Auto e Acesso total | na `main`; sem prova no funcional | #700 | 2026-12-26 |
| Correção da Q921: sem login salvo não há cartão de aprovação; o cartão do `fill_login` diz o site e o login | na branch `dev/2026-12-26-login-salvo-sem-candidato`; testes focados, sem e2e de navegador e sem prova no funcional | | 2026-12-26 |
| Q921 e a correção dela: prova no funcional | provada em 2026-12-26 sobre `647adb9c13` e `ca8c3eee85` (#736), com ajuste de AppArmor só no serviço de teste; sem gate completo depois do #736 | #736 | 2026-12-26 |
| Correção: bot com MCP próprio volta a ter o motor adiantado | na `main` | #643 | 2026-12-25 |
| Correção: em conversa marcada, a revisão de habilidades vira cartão | na `main` | #650 | 2026-12-26 |
