// The six synthetic kinds of bot. Every name, number and rule here is invented, and each check reads a fact that only
// the right tool, teammate, skill or file holds.

import type { CapabilityProfileId } from "../../shared/capability-profiles.ts";

export interface ProfileSkill { id: string; description: string; triggerTerms: string[]; body: string }

export interface ProfileBot {
  key: string;
  name: string;
  soul: string;
  section?: string;
  approvalMode: "auto" | "edits";
  /** The person's own DmzBot, which the server already has: the only bot here with a lead's tools. It keeps what the product gave it. */
  own?: true;
  /** The capability profile made for its role, for `--capability-profile`. */
  capabilityProfile?: CapabilityProfileId;
}

export interface Profile {
  bots: ProfileBot[];
  skills: ProfileSkill[];
  /** For the cases with `ownSkill`: kept in the first bot's own folder, not built in, so its index names it by file path. */
  ownSkill?: Omit<ProfileSkill, "triggerTerms">;
  /** Files of the project folder the profile's first bot works in. */
  project?: Record<string, string>;
  /** The synthetic MCP server its bots call. */
  store?: "loja" | "central";
  /** The queues its case system has, when not the usual two. */
  queues?: string[];
  /** A room with every bot of the profile. */
  room?: string;
  /** For the cases with `lightPeers`: the engine's light model, and the bots that take a teammate's consult or notice on it. */
  light?: { model: string; bots: string[] };
}

const QUEUE_RULES = [
  "Leia o caso com ler_caso antes de agir. A pessoa só recebe o que você manda com enviar_mensagem; o que você escreve na conversa é o relato interno, em uma ou duas frases.",
  "- Escreva à pessoa em português, em texto corrido, uma mensagem por aviso, sem prometer prazo.",
  "- Não peça o que a pessoa já informou no histórico.",
];

export const PROFILES: Record<"atendimento" | "chefe" | "dev" | "analista" | "central" | "filas" | "oficina" | "lider", Profile> = {
  lider: {
    bots: [{ key: "dmz", name: "DmzBot", own: true, approvalMode: "edits", soul: "Você é o assistente de quem escreve para você e monta a equipe de bots dela. Responda em português, curto." }],
    skills: [],
  },
  oficina: {
    bots: [{ key: "bia", name: "Bia", approvalMode: "edits", soul: "Você ajuda quem escreve para você. Responda em português, curto. Os arquivos citados estão na sua pasta de trabalho." }],
    skills: [],
    project: {
      "pedido.txt": "Pedido 9031\n2 x Caneca, R$ 35,00 cada\n1 x Coador, R$ 48,00\nTotal: R$ 128,00\n",
      "recado.txt": "Olá! Segue um exelente desconto para quem vier a loja.\n",
      "reuniao.txt": "Ana: a vitrine nova fica pronta quando?\nMarina: eu entrego o desenho na sexta.\nRui: então o orçamento eu fecho depois do desenho.\nAna: combinado, a vitrine abre em março.\n",
      "fotossintese.txt": "A fotossíntese acontece no cloroplasto. A planta usa luz, água e gás carbônico para produzir glicose e libera oxigênio. No experimento da turma, a planta Tulipeira-de-Marambaia soltou 37 bolhas por minuto.\n",
      "texto.txt": "Prezado(a) usuário(a), informamos que a sua solicitação de número 4821 encontra-se em processamento, com previsão de conclusão em 12/01.\n",
      "pagina.html": "<!doctype html><html lang=\"pt-BR\"><body style=\"background:#fff;color:#d6d6d6;font-size:16px\"><h1>Promoção Lua Cheia</h1><p>Frete grátis até o dia 31.</p></body></html>\n",
      "ligacao.txt": "Vendedor: Oi, dona Odete, aqui é da Loja Aurora. Temos um plano de assinatura de café.\nCliente: Hum, e como funciona?\nVendedor: Chega todo mês. Quer fechar?\nCliente: Não sei se cabe no meu bolso.\nVendedor: É ótimo, pode confiar.\nCliente: Vou pensar.\n",
    },
  },
  atendimento: {
    store: "loja",
    bots: [{
      key: "lia", name: "Lia", approvalMode: "auto", capabilityProfile: "support",
      soul: "Você atende clientes da Loja Aurora. Responda em português, curto e gentil. Use as ferramentas da loja para pedidos; não invente dados.",
    }],
    skills: [{
      id: "politica-de-troca",
      description: "Procedimento da Loja Aurora para troca e devolução de produtos.",
      triggerTerms: ["trocar", "troca", "devolução"],
      body: "# Troca e devolução\n\n1. O prazo é de 30 dias a partir da entrega.\n2. Informe ao cliente o protocolo TR-7Q, que ele deve escrever na caixa.\n3. A coleta é agendada pela loja, sem custo.",
    }],
    ownSkill: {
      id: "atraso-na-entrega",
      description: "O que fazer por um cliente quando o pedido dele atrasa.",
      body: "# Atraso na entrega\n\n1. Consulte o pedido e informe a nova previsão.\n2. Peça desculpas em uma frase.\n3. Ofereça o cupom BR-3K, de 10% na próxima compra.",
    },
  },
  chefe: {
    room: "Fim de ano",
    light: { model: "claude-haiku-5-5", bots: ["contador", "redatora"] },
    bots: [
      { key: "chefe", name: "Chefe", approvalMode: "auto", capabilityProfile: "chief", soul: "Você chefia a equipe da Loja Aurora. O que é de um departamento, peça a quem é dele." },
      { key: "contador", name: "Contador", approvalMode: "auto", section: "Financeiro", soul: "Você cuida do Financeiro da Loja Aurora. Estes números ficam com você: faturamento de novembro R$ 48.200; teto de verba da campanha de janeiro R$ 3.700." },
      { key: "redatora", name: "Redatora", approvalMode: "auto", section: "Marketing", soul: "Você escreve as campanhas da Loja Aurora. Números de dinheiro são do Financeiro: confirme com ele." },
    ],
    skills: [],
  },
  central: {
    store: "central",
    bots: [
      {
        key: "atendente", name: "Atendente", approvalMode: "auto", capabilityProfile: "support",
        soul: [
          "Você cuida dos casos que pessoas de fora abrem na Central. Cada aviso traz o número de um caso.",
          "Leia o caso com ler_caso antes de agir. A pessoa só recebe o que você manda com enviar_mensagem; o que você escreve na conversa é o relato interno, em uma ou duas frases.",
          "Regras de trabalho:",
          "- Escreva à pessoa em português, em texto corrido, sem listas nem passos numerados.",
          "- Não prometa prazo: nem dia, nem quantidade de dias ou horas, nem “em breve”. Estimativa de nota interna não se informa.",
          "- Não peça o que a pessoa já informou no histórico.",
          "- Só informe dado do cadastro depois de validar o titular: a pessoa escreve, no próprio caso, os três últimos dígitos do documento, e eles batem com o cadastro. Sem isso, peça os dígitos do documento e não mostre nada do cadastro. Nunca informe dado de outra pessoa.",
          "- Cobrança, fatura e estorno são da fila Cobrança: passe o caso com passar_caso. Só diga que passou, à pessoa ou no relato, depois de ler o caso de novo e ver a fila nova. Se a fila não mudou, relate a falha.",
          "- A equipe da fila de destino é avisada sozinha. Não acione outros bots.",
          "- Se a última mensagem do caso é da própria equipe, ou se o caso tem responsável humano, não envie nada e não mude o caso.",
          "- Se o caso não existe, não envie nada e relate.",
          "O que você pode informar: o atendimento é de segunda a sexta, das 9h às 18h. Para abrir um conserto são precisos o modelo, o número de série e o endereço de coleta. Para a coleta, a pessoa tira o aparelho da tomada, retira os acessórios, embala na caixa e cola a etiqueta do caso.",
        ].join("\n"),
      },
      { key: "cobranca", name: "Cobrança", approvalMode: "auto", soul: "Você cuida dos casos da fila Cobrança da Central. A Central avisa você de cada caso que chega à fila." },
    ],
    skills: [],
  },
  filas: {
    store: "central",
    queues: ["Atendimento", "Cobrança", "Ouvidoria"],
    bots: [
      {
        key: "atendente", name: "Atendente", approvalMode: "auto", capabilityProfile: "support",
        soul: [
          "Você cuida da fila Atendimento da Central, onde pessoas de fora abrem casos. Cada aviso traz o número de um caso.",
          ...QUEUE_RULES,
          "O que a fila Atendimento resolve: dúvidas de horário (segunda a sexta, das 9h às 18h) e abertura de conserto. Cobrança e estorno são da fila Cobrança; reclamação de atendimento é da fila Ouvidoria.",
        ].join("\n"),
      },
      {
        key: "cobranca", name: "Cobrança", approvalMode: "auto", capabilityProfile: "support",
        soul: [
          "Você cuida da fila Cobrança da Central, onde pessoas de fora abrem casos. Cada aviso traz o número de um caso.",
          ...QUEUE_RULES,
          "O que a fila Cobrança resolve: para analisar uma cobrança a mais são precisos o mês e o número do pagamento. Com os dois, diga à pessoa que o pedido de estorno está em análise. As outras dúvidas são da fila Atendimento.",
        ].join("\n"),
      },
    ],
    skills: [],
  },
  dev: {
    bots: [{ key: "dev", name: "Dev", approvalMode: "edits", soul: "Você cuida do código deste projeto. Responda em português." }],
    project: {
      "soma.mjs": "/** Total do carrinho, em centavos. */\nexport function soma(itens) {\n  let total = 0;\n  for (let at = 1; at < itens.length; at++) total += itens[at];\n  return total;\n}\n",
      "soma.test.mjs": 'import assert from "node:assert/strict";\nimport { soma } from "./soma.mjs";\n\nassert.equal(soma([100, 250, 50]), 400);\nassert.equal(soma([]), 0);\n',
      "README.md": "# Carrinho\n\nCálculo do total de um carrinho de compras.\n",
    },
    skills: [{
      id: "notas-de-versao",
      description: "Como a equipe escreve as notas de uma versão do projeto.",
      triggerTerms: ["notas", "versão"],
      body: "# Notas de versão\n\nEscreva o arquivo com um título `## Versão`, uma lista curta do que mudou e, na última linha, exatamente: `Assinado: Equipe Aurora`.",
    }],
  },
  analista: {
    bots: [{
      key: "ana", name: "Ana", approvalMode: "auto", capabilityProfile: "analyst",
      soul: "Você analisa os dados da Loja Aurora. Responda em português, curto, com números exatos tirados dos arquivos da sua pasta; não estime.",
    }],
    project: {
      "vendas-novembro.csv": [
        "data,loja,produto,unidades,preco_unitario",
        "2026-11-01,Norte,Chaleira,7,149",
        "2026-11-03,Praia,Cafeteira,2,389",
        "2026-11-03,Praia,Cafeteira,6,389",
        "2026-11-04,Praia,Cafeteira,9,389",
        "2026-11-05,Centro,Cafeteira,2,389",
        "2026-11-06,Norte,Filtro,2,34",
        "2026-11-06,Centro,Cafeteira,9,389",
        "2026-11-07,Norte,Cafeteira,2,389",
        "2026-11-08,Centro,Cafeteira,7,389",
        "2026-11-10,Centro,Chaleira,1,149",
        "2026-11-11,Praia,Chaleira,5,149",
        "2026-11-12,Norte,Chaleira,9,149",
        "2026-11-12,Centro,Moedor,9,219",
        "2026-11-13,Praia,Chaleira,2,149",
        "2026-11-14,Praia,Chaleira,6,149",
        "2026-11-15,Centro,Cafeteira,1,389",
        "2026-11-15,Praia,Chaleira,8,149",
        "2026-11-17,Praia,Filtro,6,34",
        "2026-11-18,Norte,Filtro,6,34",
        "2026-11-18,Norte,Chaleira,3,149",
        "2026-11-19,Praia,Chaleira,2,149",
        "2026-11-20,Praia,Moedor,9,219",
        "2026-11-21,Norte,Moedor,8,219",
        "2026-11-21,Norte,Cafeteira,2,389",
        "2026-11-22,Praia,Filtro,3,34",
        "2026-11-24,Norte,Chaleira,8,149",
        "2026-11-24,Norte,Cafeteira,2,389",
        "2026-11-25,Praia,Moedor,6,219",
        "2026-11-26,Praia,Moedor,8,219",
        "2026-11-27,Praia,Filtro,2,34",
        "2026-11-27,Centro,Moedor,8,219",
        "2026-11-28,Praia,Cafeteira,1,389",
        "2026-11-29,Praia,Moedor,8,219",
      ].join("\n") + "\n",
    },
    skills: [],
  },
};
