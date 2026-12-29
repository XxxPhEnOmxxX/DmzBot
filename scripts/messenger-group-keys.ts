// node --experimental-strip-types scripts/messenger-group-keys.ts --data <pasta de dados do servidor>
// Conta, por grupo, as chaves de grupo que o cofre de canais tem no disco. Só leitura; nunca mostra valores.
import { parseArgs } from "node:util";

import { groupKeysReport } from "../server/messengers/group-keys-report.ts";

try {
  const { values } = parseArgs({ options: { data: { type: "string" } } });
  if (!values.data) throw new Error("usage");
  console.log(groupKeysReport(values.data).join("\n"));
} catch {
  // Security: what failed may carry what was read, so none of it is repeated.
  console.error("Não foi possível ler o cofre. Uso: --data <pasta de dados com messengers.db, messengers.key e identity.db>.");
  process.exitCode = 1;
}
