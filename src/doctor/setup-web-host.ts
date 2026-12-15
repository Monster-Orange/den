import { spawnSync } from "child_process";
import * as path from "path";
import { readWebPort } from "../edge/config.js";
import { portHolder } from "../edge/port-holder.js";
import { cmdWeb, isDenWebRunning, isOurWebPid } from "../edge/web-command.js";
import { getDistRoot } from "../shared/paths.js";
import { readWebUrl } from "../edge/web-url.js";
import { takeWebPort } from "../edge/server-register.js";
import { sayTaken, sayRefused } from "../edge/server-words.js";
import { runSetupWeb } from "./setup-web.js";

export { portHolder };

export async function setupWeb(engineRoot: string): Promise<number> {
  const log = (line: string) => console.log(line);
  const ourPid = (pid: number) => isOurWebPid(pid, getDistRoot());
  const taken = await takeWebPort({
    holder: (port) => portHolder(port, ourPid),
    refused: (e) => sayRefused(e, log),
  });
  if (taken) sayTaken(taken, log);
  const port = readWebPort();
  const gate = path.join(engineRoot, "scripts", "setup-secrets.ts");
  const result = await runSetupWeb({
    port,
    holder: () => portHolder(port, ourPid),
    secretsGate: () =>
      spawnSync(process.execPath, [...process.execArgv, gate, "--gate"], {
        stdio: "inherit",
      }).status === 0,
    start: async () => {
      await cmdWeb(["up", "--no-open", "--port", String(port)]);
      return isDenWebRunning(port);
    },
    address: taken?.url ?? readWebUrl()?.url ?? null,
    log,
  });
  return result === "started" || result === "running" ? 0 : 1;
}
