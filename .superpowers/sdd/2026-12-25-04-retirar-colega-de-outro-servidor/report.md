# Relatório — 2026-12-25-04, retirar o colega de outro servidor

Uma instalação não fala mais diretamente com outra ([ADR 0029](../../../docs/architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md)). Quem tinha um colega de outro servidor cadastrado o perde.

## Verificação

- Testes focados (guardas, catracas, ligações, identidade, Settings, idiomas, mandato): 187 arquivos, 2043 passaram, 3 todo.
- e2e (o novo, ligações, API do bot, runtime externo, mandato de automação): 6 arquivos, 29 passaram.
- `tc`, lint e `i18n:check` limpos.
- Ajustes → Você e seus bots conferido em servidor isolado com motor falso, 1440 e 390 px, escuro e claro (o claro forçado pelo atributo de tema): sem o bloco do colega.

## Não rodado

Gate completo (pede o sim do usuário; no goal, o do fim) e a suíte inteira.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passou o passo 4. O passo 2 falhou em parte: nada foi cadastrado, mas o bot pediu o endereço do outro servidor, como se desse para ligar; corrigido depois no #666, **não revalidado no funcional**. Passos 1 e 3 são de tela e não foram feitos.
