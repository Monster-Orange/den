import chalk from "chalk";
import { getDistRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { readWebPort } from "./config.js";
import { portHolder } from "./port-holder.js";
import { takeWebPort } from "./server-register.js";
import { savedLease } from "./server-lease.js";
import { edgeServerMode } from "./server-mode.js";
import { samePath } from "./server-identity.js";
import { sayRefused, sayTaken } from "./server-words.js";

export interface WebUpDeps {
  isOurPid: (pid: number, root: string) => boolean;
  recorded: () => { port: number; pid?: number; root: string } | null;
  stop: (port: number) => Promise<{ stopped: boolean; pids: number[] }>;
}

async function stopOtherPort(port: number, deps: WebUpDeps): Promise<void> {
  const root = getDistRoot();
  const lease = savedLease(root);
  if (!lease) return;
  const old = deps.recorded();
  if (
    !old ||
    old.port === port ||
    !samePath(old.root, root) ||
    old.pid === undefined ||
    !deps.isOurPid(old.pid, root)
  )
    return;
  if (edgeServerMode(root) === "off" && old.port !== lease.port) return;
  const result = await deps.stop(old.port);
  if (!result.stopped && result.pids.length > 0)
    throw new Error(
      `Could not stop ${product().title} web on port ${old.port}, so it would run twice.`,
    );
}

export async function leasePort(
  options: { action: string; port: number },
  isOurPid: WebUpDeps["isOurPid"],
  recorded: WebUpDeps["recorded"],
  stop: WebUpDeps["stop"],
): Promise<void> {
  const deps: WebUpDeps = { isOurPid, recorded, stop };
  if (options.action !== "up" && options.action !== "restart") return;
  try {
    if (options.port !== readWebPort()) return;
  } catch {
    return;
  }
  const log = (line: string) => console.log(chalk.yellow(line));
  const taken = await takeWebPort({
    holder: (port) =>
      portHolder(port, (pid) => deps.isOurPid(pid, getDistRoot())),
    refused: (e) => sayRefused(e, log),
  });
  if (taken) {
    sayTaken(taken, log);
    options.port = taken.port;
  }
  await stopOtherPort(options.port, deps);
}

const leaving = new Map<string, Promise<number>>();

export function restartPort(
  port: number,
  holder: (port: number) => ReturnType<typeof portHolder>,
  root = getDistRoot(),
): Promise<number> {
  const key = `${port} ${root}`;
  const known = leaving.get(key);
  if (known) return known;
  const asked = leasedPort(port, holder, root);
  leaving.set(key, asked);
  const forget = () => leaving.delete(key);
  void asked.then((got) => got === port && forget(), forget);
  return asked;
}

async function leasedPort(
  port: number,
  holder: (port: number) => ReturnType<typeof portHolder>,
  root: string,
): Promise<number> {
  try {
    if (port !== readWebPort(root)) return port;
  } catch {
    return port;
  }
  const taken = await takeWebPort({
    root,
    holder,
    refused: (e) => sayRefused(e, (line) => console.log(chalk.yellow(line))),
  });
  return taken?.port ?? port;
}
