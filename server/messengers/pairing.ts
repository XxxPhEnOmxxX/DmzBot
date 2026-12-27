import type { PairingStep } from "./driver.ts";

type Step = NonNullable<PairingStep>;

/** The step that pairs each channel's account, while it is good. Security: whoever reads it takes the account, so it stays
 * in memory, out of every log and event, and goes only to who may connect that channel. */
export function createPairing(mayConnect: (person: string, channel: string) => boolean) {
  const steps = new Map<string, { step: Step; timer: NodeJS.Timeout }>();
  const drop = (channel: string) => { clearTimeout(steps.get(channel)?.timer); steps.delete(channel); };
  return {
    give(channel: string, step: PairingStep): void {
      drop(channel);
      const left = step ? step.until - Date.now() : 0;
      if (step && left > 0) steps.set(channel, { step, timer: setTimeout(() => drop(channel), left).unref() });
    },
    read(channel: string, person: string): PairingStep {
      return mayConnect(person, channel) ? steps.get(channel)?.step ?? null : null;
    },
  };
}
