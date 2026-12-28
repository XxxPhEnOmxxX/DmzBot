import { parentPort } from "node:worker_threads";

import { startLine } from "./whatsapp-qr-line.ts";

startLine(parentPort!);
