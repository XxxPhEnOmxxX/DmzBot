# Relatório 2026-12-23-43, segredo de saída na tela do canal

[Registro](../../../docs/changes/registro/2026-12-23-43.md)

## Entregas

- [x] `CallSecret`, com `{ channel, onChanged }`
- [x] Motivos de falha da sondagem no registro do canal

## Achado

O campo não é controlado pelo React: num campo controlado, o React escreve o valor na marcação da página, e o segredo apareceria nela enquanto a pessoa digita.

## Verificação

- Testes antes do código: 7 falharam. Um varre a página, os campos, o armazenamento do navegador, o endereço e o console à procura do valor.
- A lista de motivos do teste usa o tipo do servidor: um motivo novo sem texto não passa na checagem de tipos.
- Presa à origem no servidor: `poll.test.ts` (outra origem e redirecionamento), `poll-pages.test.ts` (página em outro endereço) e `event-channels.test.ts`.
- Chrome real, servidor isolado com motor falso, pela prévia com `secret=1`, 15 conferências de 15, só com teclado até guardar: campo vazio, valor recusado, guardar, trocar, cancelar, ligar o canal, motivo no registro, outro servidor pede o segredo de novo, tela de 380 px. O valor não estava na página, no armazenamento do navegador nem, em claro, em arquivo da pasta de dados do servidor.
- Fotos em Marinho e Marfim a 1440 px e em Marfim a 380 px.

O que o bot recebe não muda.
