# Relatório 2026-12-23-10, navegador por assunto

[Registro](../../../docs/changes/registro/2026-12-23-10.md) · [ledger](ledger.md) · [PR #276](https://github.com/XxxPhEnOmxxX/DmzBot/pull/276), na `main` em 2026-12-23

Escrito depois da entrega, com os números do PR.

## Resultado

- **Dono:** cada aba, popup e download é do turno que o abriu. Para outro turno, é como se não existisse.
- **Fim do turno:** as abas fecham e os downloads são apagados, também por erro, parada ou travamento.
- **Reinício do servidor:** o navegador dos assuntos começa em branco, com o login.
- **Painel ao vivo:** fechado nessas conversas (409).

## Testes e gate

| O que rodou | Resultado |
| --- | --- |
| Testes da fatia antes do código | 35 falharam |
| Os mesmos depois | passaram |
| Servidor e Chrome 153 reais, um caso por fim de turno | 7 passaram |
| Mutação: um dono só para todos os turnos | 26 falham, como deve |
| Navegador comum contra a base: 13 chamadas em 4 tipos de perfil, Chrome falso | idêntico |
| Relacionados, sem e2e | 738 passaram, 1 falhou |
| Relacionados, e2e | 59 passaram, 19 pulados por opções não ligadas |
| Tipos e lint | sem erro |
| CI do PR | 27 passaram |

A falha, em `browser/service.test.ts`, e outras 2 de `update-runner.test.ts`, vistas na junção com a `main`, acontecem na VM também sem a mudança.

## Medida

Página local, medianas: 63 ms por aba nova e 22 ms para fechar, depois da resposta. O turno que não usa o navegador não abre aba nem Chrome.

## Conferência

Sem interface nova. O painel ao vivo só passa a recusar essas conversas.

## Pendências na entrega

As do [registro](../../../docs/changes/registro/2026-12-23-10.md#adiado).
