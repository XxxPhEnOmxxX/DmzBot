# 2026-12-27-85 — relatório

Studio S1: o servidor devolve a estrutura inteira numa leitura só, recortada pelo que quem olha pode ver, e oferece cada ação do Studio como uma operação que a tela e o bot usam. O detalhe de cada fatia está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-85.md) · [spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) · [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-leitura-unica-da-estrutura.md).

## Resultado

| Parte | O que ficou |
| --- | --- |
| Leitura (F1 a F6) | nós, itens com origem e significado, ligações, automações e canais; atualização ao vivo |
| Operações (F7, F8, F10, F11) | um executor para a tela; prévia de ganhos e perdas, confirmação e desfazer |
| Arranjo (F9) | ordem e lado dos ramos, um só para a empresa |
| Bot (F12) | a conversa usa os mesmos executores de grupo e de arranjo |
| Velocidade (F14) | cortes 1 a 5 e o das habilidades; 6 e 7 não feitos |

## Tempo e tamanho

Medido em 31/12 sobre 6b6826a65f, sob carga de 12 a 24 numa máquina de 16 núcleos; em VM calma o tempo é igual ou menor. Sob essa carga não dá para comparar uma volta com outra.

Cenário grande em servidor real: 30 setores, 6 servidores de ferramentas e 4 aplicativos liberados a todos, 6 habilidades por bot no disco e uma memória por bot. Nove leituras por série, três voltas, medianas em ms (1ª série / repetida). O teto de 100 bots foi subido só numa árvore descartável, para 302.

| Volta | 98 bots (alvo) | 302 bots (informação) |
| --- | --- | --- |
| 1 | 124 / 102 | 342 / 267 |
| 2 | 155 / 119 | 452 / 318 |
| 3 | 176 / 125 | 344 / 265 |

**Alvo atingido:** até 0,3 s com 100 bots, medido com 98. Leituras isoladas chegaram a 683 ms. Tamanho: 93 mil caracteres com 98 bots e 279 mil com 302.

Fixture em memória (`view.scale.test.ts`): 30 nós, 67 ms; 299 nós, 247 ms e 369 kB; 332 nós, 231 ms e 399 kB; 1.201 nós, 898 ms e 1,19 MB (informação: acima de 1 MB e de 0,3 s, fora do alvo); 2.000 pessoas, 738 kB.

### Perfil

Milissegundos por leitura, sob o perfil (duas voltas).

| Parte | 98 bots | 302 bots |
| --- | --- | --- |
| Habilidades de cada bot | 47 a 58 | 142 a 153 |
| Montagem dos itens | 17 a 22 | 58 a 60 |
| Memória | 8 a 9 | 27 a 28 |
| Ramos, ordem e versão | 9 a 10 | 24 a 27 |
| Pessoas | 7 a 8 | 14 a 17 |
| Busca do bot por id (corte 7) | 2 | 9 a 15 |
| Total | 96 a 117 | 295 a 316 |

O maior custo que resta é ler o manifesto das habilidades de cada bot (21 a 27 ms com 98, 67 a 68 com 302).

## Testes e gate

- Focados em 31/12: 26 arquivos, 423/423. E2e de grupos do fim do plano: 9 arquivos, 71/71.
- `verify-dmz` em servidor isolado, duas pessoas, pela tela e pelo bot: ver o ledger, “F13”.
- **Gate completo:** não rodou nesta mudança; é o do fim do goal, sobre a branch de integração. `pnpm typecheck` e `pnpm lint` inteiros também não.

## Desvios

- O alvo de tempo passou de 300 para 100 bots (emenda de 31/12, decisão do usuário).
- Cortes 6 e 7 da F14 não feitos (decisão do usuário).
- Duas mudanças não atualizam o mapa sozinhas e há uma exceção ao “oculto não deixa rastro” no arquivar setor (emendas de 31/12).

## Para confirmar ou desfazer

Já valem na base, decididas por delegação ou pela executora; o usuário não as respondeu. A recomendação é confirmar todas.

1. A leitura diz em quais setores a pessoa pode pôr um bot.
2. Pela conversa, a mudança comum vale na hora, com desfazer; a tela pede “sim” em mais casos.
3. Pela conversa, bot que a pessoa não vê é tratado como inexistente.
4. Ao mover, ganhos e perdas nomeiam só o que a pessoa pode ler; do resto, um aviso único.
5. Desfazer a saída do bot coordenador devolve a coordenação, se ninguém assumiu.
6. O mapa carrega os detalhes só dos bots abertos.
7. Permissões, pessoas e habilidades são lidas uma vez por abertura do mapa, nunca guardadas entre aberturas. Os cortes 2 e 4 passaram por revisão independente em 31/12: sem defeito no código, e as duas barreiras que não tinham prova ganharam teste. Ressalva: a memória dos canais é guardada pela pessoa dona, e o bot é lido de novo a cada vez; o teste dela fixa que cada resposta começa uma memória nova, não uma troca de dono que hoje apareceria na tela.
8. O computador de um bot só aparece a quem tem a permissão de confiança, mesmo que seja o dono.
9. O mapa é às vezes mais restrito que as listas atuais, mostra o nome tirado do próprio e-mail e o `MEMORY.md`, e a quem só conversa mostra as próprias rotinas.
10. O responsável arruma a ordem dentro do setor dele, não a posição do setor entre os vizinhos.
11. Liberar “para a empresa” substitui os alvos anteriores; bloquear num bot cria a lista fixa dos servidores dele; a prévia mostra o endereço ou comando do servidor a quem libera, com segredos encobertos.

## O que não tem prova

- Tempo com a VM calma.
- A variante com bots que já rodaram um turno (pastas de conversa), medida em 30/12 e não repetida.
- Nenhuma prova do usuário pendente: a mudança não usa serviço real, provedor, segredo nem tela nova. Falta ele testar no ambiente funcional para o estado `verificada`.
