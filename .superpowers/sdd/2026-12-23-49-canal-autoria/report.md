# Relatório 2026-12-23-49, autoria e dados guardados do canal

[Registro](../../../docs/changes/registro/2026-12-23-49.md)

## Verificação

- Antes do código, 16 testes novos falharam pelo motivo esperado.
- Servidor inteiro com motor falso: quem muda o canal passa a responder pela execução seguinte e o autor anterior é avisado; a resposta não aparece na lista de execuções nem no arquivo dela, antes e depois de apagar o histórico.
- Recusas de rota que não tinham teste passaram a ter; o comportamento delas já estava certo.

O que o bot recebe não muda.
