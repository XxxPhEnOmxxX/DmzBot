# Ledger — 2026-12-27-90, pessoas como nós no Studio

```text
Mudança: 2026-12-27-90
Responsável: exec-85b; server/identity/arrivals.ts, server/studio/people.ts e person-channels.ts, server/host/arrival-host.ts, src/components/studio/people/
Base: 2026-12-29, branch dev/2026-12-29-90-escala, a partir da ponta da T3 (6cef7787d0)
Autorização: spec e plano aprovados pelo Chefe em 2026-12-28 por delegação do usuário; ordem, níveis D e emenda da leitura por ramo aprovados pelo Chefe em 2026-12-29; U1, U2 e U3 esperam o usuário, com o padrão de cada uma valendo
Progresso: T5 na main (#1088); T1, T2 e T3 com o Chefe, à espera da ponta no Actions; T7 em parte: teto de tamanho, contagem no lugar dos nomes e perfil só de pessoas
Evidência: servidor real, 302 bots e 2.000 pessoas com três canais: 735.943 bytes; mediana de 1,9 s, fora do alvo de 300 ms (era de 21 s antes da correção do diretório de pessoas); testes focados com a paridade: 5.830 passaram, 4 pulados
Bloqueios: T4 espera a 96 na main; T6 espera a T4 da 88; T10 espera a T20 da 87; T4b só com sim à U3; tempo da leitura fora do alvo, avisado ao Chefe
Próxima ação: T8, na branch dev/2026-12-29-90-palavras-da-arvore; o tempo da leitura, conforme a resposta do Chefe
```

[Spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-27-pessoas-como-nos-e-seus-canais.md), [plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-27-pessoas-como-nos-e-seus-canais.md) e [ADR 0014](../../../docs/architecture/decisions/0014-modelo-da-organizacao.md).

GitHub: branch local; push, pull request e merge são do Chefe.

## Marcos

- **2026-12-29, T5.** O convite aceita setor, papel e canais, guardados no `identity.db` 16. Diferenças do plano:
  - `check` devolve também qual parte foi recusada (`unit`, `role` ou `channels`), porque a T9 mostra a recusa no campo que a causou;
  - canal da organização que quem convida nem vê é "não existe", como o canal pessoal; o que ele vê e não administra é "não pode";
  - o teste de rota achou as duas frases de recusa fora de `server/user-errors.ts`, que davam erro 500.
- **2026-12-29, T1.** A pessoa a quem o bot de recurso recorre ganha um lugar sob ele. Diferenças do plano:
  - `turnsTo` leva `id` e `name`, sem `active`: só conta conta ativa, então o campo seria sempre verdadeiro;
  - o lugar folha, que estava na T8, veio para cá: sem ele o mapa de hoje contaria no setor o bot pessoal dessa pessoa até a T8 entrar;
  - o catálogo que um bot lê dos setores continua sem o nome dela; o plano não dizia, e `work` ia inteiro para ele.
- **2026-12-29, T2.** Quem nenhum lugar do mapa mostra aparece em Outras pessoas, só para quem tem `people.manage`. O plano não dizia:
  - o nó leva o nome em inglês, "Other people", para um cliente que não conhece o tipo; a tela terá a palavra dela na T8. Até lá ele aparece assim, e só no modo Avançado.
- **2026-12-29, T3.** Os canais de cada pessoa são itens do nó dela, com a emenda da leitura por ramo. O plano não dizia:
  - `GET /api/me/messengers` ganha também `again`, além de `asked`: a leitura precisa dele, e a pessoa passa a saber que tem de confirmar de novo antes de escrever ao canal;
  - `invite_to_channel` só sai para quem pode, e só em conta ativa: dizer "não pode" em cada uma de 2.000 pessoas gastaria o limite de tamanho;
  - o item da web tem o nome `web`, um código que a tela traduz (T8); até lá aparece assim, no modo Avançado;
  - com o banco dos canais fechado, a tela de hoje não marca a falta em cada pessoa, porque não sabe de quem faltaria. A T8 decide onde dizer isso.
- **2026-12-29, T7 em parte.** O teste de escala fixa 1 MB para 300 bots e 2.000 pessoas com um canal vinculado cada. Com dois canais a leitura passa do limite em 13 mil bytes. O caso ponta a ponta da chegada espera a T6.
- **2026-12-29, T7, tamanho e tempo.** A pessoa fechada leva `counts`, e `invite_to_channel` foi para o nó da empresa. O servidor real mostrou o que o teste em memória não via: cada pergunta sobre uma pessoa lia todas e refazia a chave de cada uma, e o mapa levava 21 s com 2.000 pessoas. O diretório de pessoas agora lê só a linha pedida; guarda apenas o par de id e chave, que não muda. Os vínculos entre agentes usam a mesma consulta.
