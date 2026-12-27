# Ledger — 2026-12-27-86

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-studio-como-pagina-inicial.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-studio-como-pagina-inicial.md) · aprovados em 2026-12-27 pelo Chefe, por [delegação do usuário](../../../docs/changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).

## S2 — câmera e gestos

- Vermelho: os três arquivos de teste falham por `./camera`, `./visible` e `./StudioCanvas` inexistentes. Depois, 37 testes verdes.
- A câmera tem quatro funções além do plano. `size()` e `resize(size)`: `fit(box)` precisa do tamanho da tela, e quem mede é o canvas; mudar de tamanho mantém o meio, e um canvas escondido (tamanho zero) não muda nada, o que devolve a mesma vista quando o chat fecha. `pivot()` e `shift(by)`: a S3 precisa saber que ponto manter parado ao trocar de nível, e deslocar sem cortar a animação.
- `zoomAt` e `fit` aceitam o mesmo `{ animate }` de `set`, para os botões. A animação dura 240 ms (teto da spec: 260).
- `fit` não passa de 1: uma árvore pequena não abre ampliada. Uma árvore que não cabe nem no menor zoom fica centrada.
- "Margem de uma tela pequena" foi lida como 390 px da tela, para cada lado. Acima do teto de 200, ficam primeiro os nós na tela e depois os mais próximos; descer o nível de detalhe quando isso acontece é da S3.
- O arrasto pode começar sobre um nó, senão no celular não haveria onde arrastar. O clique que termina o arrasto é engolido; o do teclado, não. Um nó com arrasto próprio (S12) para o `pointerdown`.
- A pinça do trackpad no Safari chega por `gesturechange`, não por roda com Ctrl; é tratada à parte, por teste com evento simulado, sem prova em Safari real.
- O canvas usa `overflow: clip`: com `hidden`, focar um nó fora da tela rolaria a caixa e soltaria o mapa da câmera.
- Conferido também em Chrome real (página avulsa, fora do repositório): clique, arrasto pelo fundo e por um nó, roda, Ctrl com roda sem zoom da página, um dedo, pinça, soltar um dedo e foco fora da tela. Com 300 e 1.200 nós, 49 e 47 quadros por segundo numa máquina com carga 45 em 16 núcleos: indício, não a medição da S16.
