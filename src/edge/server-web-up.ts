import { readWebPort } from "./config.js";
import { portHolder } from "./port-holder.js";
import { takeWebPort } from "./server-register.js";
import { sayRefused, sayTaken } from "./server-words.js";

export async function leaseWebPort(
  options: { action: string; port: number },
  log: (line: string) => void,
): Promise<void> {
  if (options.action !== "up" && options.action !== "restart") return;
  try {
    if (options.port !== readWebPort()) return;
  } catch {
    return;
  }
  const taken = await takeWebPort({
    holder: portHolder,
    refused: (e) => sayRefused(e, log),
  });
  if (!taken) return;
  sayTaken(taken, log);
  options.port = taken.port;
}
