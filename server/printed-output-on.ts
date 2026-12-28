// The server's first import, so not even what a module prints while it loads goes out as it came.
import { cleanOutput } from "./printed-output.ts";

cleanOutput(process.stdout);
cleanOutput(process.stderr);
