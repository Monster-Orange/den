import { spawnSync } from "child_process";
import * as path from "path";
import { readWebPort } from "../edge/config.js";
import { identifyServer, listenerPids } from "../edge/server-identity.js";
import { cmdWeb, isDenWebRunning } from "../edge/web-command.js";
import { readWebUrl } from "../edge/web-url.js";
import { runSetupWeb, type PortHolder } from "./setup-web.js";

function programOf(pid: number): string {
  const r = spawnSync("ps", ["-p", String(pid), "-o", "comm="], {
    encoding: "utf-8",
  });
  const name = path.basename((r.stdout ?? "").trim()) || "a program";
  return `${name} (pid ${pid})`;
}

export async function portHolder(port: number): Promise<PortHolder> {
  const id = await identifyServer(port);
  if (id.kind === "ours") return { kind: "ours" };
  const [pid] = listenerPids(port);
  if (pid !== undefined) return { kind: "other", program: programOf(pid) };
  return id.kind === "none"
    ? { kind: "free" }
    : { kind: "other", program: "a program that does not say what it is" };
}

export async function setupWeb(engineRoot: string): Promise<number> {
  const port = readWebPort();
  const gate = path.join(engineRoot, "scripts", "setup-secrets.ts");
  const result = await runSetupWeb({
    port,
    holder: () => portHolder(port),
    secretsGate: () =>
      spawnSync(process.execPath, [...process.execArgv, gate, "--gate"], {
        stdio: "inherit",
      }).status === 0,
    start: async () => {
      await cmdWeb(["up", "--no-open", "--port", String(port)]);
      return isDenWebRunning(port);
    },
    address: readWebUrl()?.url ?? null,
    log: (line) => console.log(line),
  });
  return result === "started" || result === "running" ? 0 : 1;
}
