// What an isolated box adds to its proxy environment for programs that do not read HTTP(S)_PROXY the way curl does.

/** Engines that work worse with NODE_USE_ENV_PROXY (BoxRequest.engine), each with why: their box goes without it, and so
 * do the programs they start. */
export const NODE_ENV_PROXY_EXCEPTIONS: ReadonlyMap<string, string> = new Map();

/** Called only for a box with its own network, whose one route out is the egress gate. */
export function applyNodeEnvProxy(env: Record<string, string>, engine: string | undefined, exceptions = NODE_ENV_PROXY_EXCEPTIONS): void {
  // Node's fetch ignores the proxy environment until this switch is on (Node 24).
  if (engine !== undefined && exceptions.has(engine)) delete env.NODE_USE_ENV_PROXY;
  else env.NODE_USE_ENV_PROXY = "1";
  // An ALL_PROXY of the server's is out of reach from here, and a client that takes it can fail on a scheme it lacks.
  for (const name of ["ALL_PROXY", "all_proxy"]) if (env[name] !== undefined && !/^https?:\/\//i.test(env[name])) delete env[name];
}
