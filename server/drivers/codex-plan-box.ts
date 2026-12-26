// A ChatGPT plan's Codex in the bots' sandbox (ADR 0017): the process gets the broker's address and the broker's token,
// and the broker asks here for the account's access token at each request, which renews it when due. Security: neither
// the access nor the refresh token is ever inside the sandbox, so the sandbox needs no token command and no bridge.
import { declaredGrantName, type DeclaredCredential } from "../bot-box/broker-env.ts";
import { brokerHeaderUrl } from "../bot-box/broker.ts";
import { BOX_BROKER_PORT, botBox } from "../bot-box/box.ts";
import { DATA_DIR } from "../config.ts";
import { providerAnswered } from "../host/provider-refusals.ts";
import type { ChatGptPlanAuthController } from "./chatgpt-plan-auth.ts";
import { chatgptAccountSignsInByDevice } from "./codex-account-home.ts";
import { chatgptPlanCodexArgs, startPlanTokenBridge, type PlanTokenBridge } from "./codex-plan-token.ts";

const UPSTREAM = "https://api.openai.com/v1";

/** What one boxed spawn of a plan is told. `stillCurrent` throws once the account changed or was signed out. */
export function planBoxRoute(instanceId: string, auth: Pick<ChatGptPlanAuthController, "accessToken">, stillCurrent: () => void): { args: string[]; declared: DeclaredCredential[] } {
  const name = declaredGrantName(instanceId);
  return {
    args: chatgptPlanCodexArgs(false, brokerHeaderUrl(BOX_BROKER_PORT, name)),
    declared: [{
      name, keyEnv: "DMZBOT_CHATGPT_TOKEN", header: "authorization", baseUrl: UPSTREAM, answered: providerAnswered(instanceId),
      // A renewal the provider refuses for good has already erased the sign-in: the request is answered with no token.
      current: async () => {
        try {
          stillCurrent();
          const token = await auth.accessToken();
          stillCurrent();
          return token;
        } catch {
          return null;
        }
      },
    }],
  };
}

/** Whether the server holds this instance's ChatGPT plan (credential-declaration.ts serverSubscription): signed in or
 * not, its sign-in is the server's own. A plan that signs in with Codex's device code is Codex's login in a folder. */
export function chatgptPlanHeld(instance: { driver: string; instanceId: string; config?: unknown }, dataDir: string = DATA_DIR): boolean {
  return instance.driver === "codex" && (instance.config as { authMode?: unknown } | undefined)?.authMode === "chatgpt-plan"
    && !chatgptAccountSignsInByDevice(instance.config, process.env, instance.instanceId, { dataDir });
}

/** How one background call of a plan signs in: through the broker in the sandbox; outside it, the token command where
 * this Codex renews, else the token it has now. */
export async function planBackgroundSignIn(instanceId: string, auth: Pick<ChatGptPlanAuthController, "accessToken">, renews: () => Promise<boolean>, token: string,
  stillCurrent: () => void): Promise<{ args: string[]; declared?: DeclaredCredential[]; env: Record<string, string>; bridge: PlanTokenBridge | null }> {
  if (botBox.enabled()) return { ...planBoxRoute(instanceId, auth, stillCurrent), env: {}, bridge: null };
  const renewing = await renews();
  stillCurrent();
  const bridge = renewing ? await startPlanTokenBridge(() => auth.accessToken(), stillCurrent) : null;
  return { args: chatgptPlanCodexArgs(!!bridge), env: bridge?.env ?? { DMZBOT_CHATGPT_TOKEN: token }, bridge };
}
