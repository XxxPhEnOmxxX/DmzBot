# 2026-12-27-98 — relatório

WhatsApp pela API oficial da Meta. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). Estado em 2026-12-31: **em andamento**. Tudo foi provado contra um serviço falso; nenhuma chamada foi feita à Meta, e a conexão **não é oferecida a ninguém** até a [prova real](prova-real.md) (P15), com o usuário.

## O que foi entregue

| Passo | O que ficou |
| --- | --- |
| P1 a P7 | contrato das conexões; porta `/hooks/mg_<canal>`; “parar” nos dois modos do WhatsApp; troca de identificador; modelos por canal; janela de 24 horas e pendência; falha depois do aceite |
| P8 | início por ordem de uma pessoa, por modelo, com a declaração de consentimento |
| U3 | o que perdeu a janela espera 7 dias |
| P9 a P12 | a conexão: abrir, receber, enviar, listar e usar modelos |
| P13 | rotas, textos e ponta a ponta |
| P14 | telas: passos da conexão, endereço e código, resultado (nome verificado e número), lista “Modelos”, motivo de cada mensagem que não saiu, “Mandar de novo” |
| P17 | cadastrar contato pelo telefone, no servidor e na tela |

## O que falta

- **Automação (grupo D): a completar com o grupo D.** A declaração na autorização e o início por modelo pela automação.
- **P15, do usuário:** a prova com número real e a linha em `registry.ts`. Os pontos N1 a N7 da spec só se respondem ali.
- **Frase no aviso do QR Code** (spec da 95), guardada para o commit que puser o tipo no registro: chave `messengers.kind.whatsapp-qr.risk`, ao fim do texto, pt “Para uma conexão autorizada, use a API oficial.” e en “For an authorized connection, use the official API.”. Decisão do Chefe por delegação de 31/12.

## Decisões

### Do usuário

- **29/12**, “Prossiga com as recomendações das decisões pendentes”: U1 (modo para bots da organização, com aviso ao ligar o bot pessoal), U2 (número real no fim, só com o celular dele), U3 (7 dias), U4 (pode escrever a telefone que nunca escreveu, por modelo e a contato cadastrado).
- **31/12**, “Todas recomendações”, sobre as decisões em aberto do preparo: começar antes da 97 no que não dependia dela; lista “Modelos” revista sobre a tela atual; textos vistos antes de gravar; texto próprio quando o endereço não pôde ser retirado; protótipo da tela de contato antes do código; consentimento numa caixa na autorização da automação; aceita a resposta em dobro se o servidor morrer entre enviar e saber; a branch antiga `…-98-p7-em-espera` sai na limpeza final.

### Do Chefe, pela delegação de 31/12

Citação: “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”. O usuário pode rever ou desfazer.

- Textos do endereço (recusa do cadastro e aviso ao remover o canal) e dos passos da conexão.
- Cadastrar contato: pede confirmação, só quem administra o canal e só pela tela; auditoria e histórico sem nome nem telefone.
- Lista “Modelos”: ligar um modelo usa o cartão do Studio, uma confirmação só; ajustes às capturas.
- “Mandar de novo” põe o texto na caixa de resposta, sem enviar, só a quem assumiu a linha.
- Falha depois do aceite por prazo fechado ganha motivo e frase próprios, em vez da frase dos 7 dias.
- Nome verificado: campo novo no contrato, só em memória, só a quem administra o canal, nunca em log nem auditoria.
- Resultado da conexão: “Nome verificado” e “Número”, só neste tipo e só quando o valor existe.
- Frase da 95 guardada para o P15 (acima).

### Por delegação anterior, sem resposta do usuário

As decisões 9 a 29 do preparo (spec e plano aprovados pelo Chefe em 28/12, e os desvios que cada passo registrou como “Ruling” no ledger) valem como estão e **esperam confirmação**. As que mais mudam o produto:

- modelo de utilidade não conta na trava de mesmo texto a muitos contatos novos (só o limite do dia e o ritmo seguram);
- este modo fica sem grupo nenhum, diferente da tabela da 84 (emendada);
- “voltar” dito num modo não desfaz o “parar” marcado no outro;
- com o banco dos canais ilegível, a porta responde 404, e não 503 como a spec; a recomendação no preparo era voltar ao 503, e **não foi mudado**.

Nenhuma dessas decisões foi desfeita.

## Limites

- Quem escreve sem telefone (nome de usuário) não se liga ao contato cadastrado.
- Um número “9” seguido de 1 a 5 não casa com a forma sem o 9.
- A falha na hora por janela fechada e sem modelo de pendência ainda diz que a mensagem esperou 7 dias. O conserto, com frase própria, é uma entrega à parte.
- O número aparece sem formatação (não há formatador de telefone no produto).
- Os nomes dos campos de um modelo não são cortados no servidor.
- `/api/messengers/kinds` diz a qualquer sessão se o servidor tem endereço público.
- Teclado e leitor de tela das telas novas não têm teste próprio; há capturas em tela larga e estreita.
- O filtro na frente do servidor deixar passar 3 MB não foi conferido (P15).
