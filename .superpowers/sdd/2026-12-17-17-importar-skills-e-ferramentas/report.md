# Relatório — importar skills e ferramentas no modo servidor (2026-12-17-17)

## Achado fora do plano, não corrigido

`src/components/SettingsModal.keys.dom.test.ts`, caso "searching Settings for a key … lands on its row, focused"
(foco na chave do Fish Audio), falha também sem a mudança desta branch:

| Onde | Como | Resultado |
| --- | --- | --- |
| Esta branch | em grupo com 7 arquivos de tela | 1 falhou |
| Esta branch | arquivo sozinho | 2 falharam, 3 passaram |
| Worktree da 17-14, árvore limpa, sem esta mudança | arquivo sozinho | 2 falharam, 3 passaram |
