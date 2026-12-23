# Relatório 2026-12-23-40, teste de evento na tela do canal

[Registro](../../../docs/changes/registro/2026-12-23-40.md)

## Entregas

- [x] Teste de um evento e aviso de rascunho não guardado
- [ ] Importar e exportar: esperam as rotas `/file`, da [2026-12-23-32](../../../docs/changes/registro/2026-12-23-32.md)

## Achado

Desde a 2026-12-23-16, gravar um canal ligado ou observando pode voltar com o que faltaria a ele. O rascunho dizia só que não salvou. Agora `save()` entrega a lista, `{ is: "lacks", lacks }`, para o editor mostrar.

## Verificação

- Testes antes do código: 13 falharam. Os do nome do assunto e do valor de cada regra vieram depois das fotos e também falharam antes.
- O teste da tela roda contra o simulador do servidor, e o do rascunho confere que o pedido vai só a `/test`, com as mudanças não salvas.
- Chrome real, servidor isolado com motor falso, canal ligado com bot na vaga, pela prévia com `test=1`, 19 conferências de 19: só com teclado, colar, testar, somar um evento, escolher o resultado e abrir o passo em que parou. Depois disso, bots, conversas, registro e canal eram os mesmos no servidor, e nenhum valor do evento estava no log dele nem no armazenamento do navegador.
- Fotos em Marinho e Marfim a 1440 px e em Marinho a 380 px.

O que o bot recebe não muda.
