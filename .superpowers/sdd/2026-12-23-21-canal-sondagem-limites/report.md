# Relatório 2026-12-23-21, limites da sondagem

## Resultado

Primeira parte da fatia F10b do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md). Sem rota nem tela, e o servidor não a usa ainda.

- **Páginas:** quatro tipos, num registro próprio. O motor segue até 10, só na mesma origem da chamada. Itens, bytes e tempo somam a rodada inteira.
- **Cursor de tempo:** a primeira leitura começa da hora atual, e cada consulta volta 5 minutos.
- **Espera pedida:** `Retry-After` em segundos ou em data, até 24 horas, nunca abaixo do intervalo nem do recuo.
- **Credencial recusada:** motivo próprio e pausa depois de 3 seguidas.
- **Sinal do aviso:** `failed` traz `tell` na 4ª falha seguida e na pausa. Quem entrega é a segunda parte.
- **Chave no endereço ou nos argumentos:** recusada ao salvar, com a alternativa na mensagem.

O registro guarda só o código da falha. Um teste confere que a resposta, os cabeçalhos dela e o segredo não aparecem no banco nem no registro.

## Medida

Rodada inteira, da busca à gravação, em disco, nesta VM com carga de 21 a 24 de outras sessões. O outro sistema é uma função, então a rede não entra. Duas execuções, com 150 rodadas cada; na última linha, 20. Tempo em que o processo do servidor fica ocupado.

| Rodada | Soma, mediana | Soma, 95% | Maior fatia, mediana | Maior fatia, pior caso |
| --- | --- | --- | --- | --- |
| 500 itens numa página, sem mudança | 6,4 a 6,8 ms | 11 ms | 3,1 ms | 11 ms |
| 500 em 5 páginas, sem mudança | 7,1 a 7,3 ms | 11 a 13 ms | 1,9 a 2,1 ms | 9 ms |
| 500 em 10 páginas, sem mudança | 7,6 a 7,7 ms | 12 a 14 ms | 2,1 ms | 19 ms |
| No teto, sem mudança: 500 itens e 973 KB | 8,1 a 9,0 ms | 11 a 14 ms | 3,0 a 3,6 ms | 9 ms |
| No teto, todos mudados | 249 a 269 ms | 291 a 356 ms | 9,6 a 10,7 ms | 18 ms |

- **Meta de 6 a 7 ms sem mudança:** vale com uma página. Com 10 páginas passa um pouco, e no teto de 1 MB chega a 9 ms.
- **Fatias:** ler cada página e gravar cada parte são passos separados, e o servidor atende os outros entre eles.
- **Todos mudados:** medido com o canal só observando, sem lotes à espera de um bot.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR. Nenhum endereço real foi chamado.

## Conferência

Sem interface.

## Desvios

A espera pedida também não fica abaixo do recuo, pelo motivo no [registro](../../../docs/changes/registro/2026-12-23-21.md).

## Pendências

- **Usuário:** Q583 a Q586.
- **Segunda parte da F10b:** `app`, `script`, conferência ao ligar, tela, modo de teste, amostra e entrega do aviso.
