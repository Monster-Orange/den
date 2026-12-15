import chalk from "chalk";
import { getDistRoot } from "../shared/paths.js";
import { readWebPort } from "./config.js";
import { portHolder } from "./port-holder.js";
import { takeWebPort } from "./server-register.js";
import { sayRefused, sayTaken } from "./server-words.js";

export async function leaseWebPort(
  options: { action: string; port: number },
  isOurPid: (pid: number, root: string) => boolean,
  stopOld: (port: number) => Promise<unknown> = async () => undefined,
): Promise<void> {
  if (options.action !== "up" && options.action !== "restart") return;
  try {
    if (options.port !== readWebPort()) return;
  } catch {
    return;
  }
  const log = (line: string) => console.log(chalk.yellow(line));
  const taken = await takeWebPort({
    holder: (port) => portHolder(port, (pid) => isOurPid(pid, getDistRoot())),
    refused: (e) => sayRefused(e, log),
  });
  if (!taken) return;
  sayTaken(taken, log);
  if (taken.port !== options.port) await stopOld(options.port);
  options.port = taken.port;
}
