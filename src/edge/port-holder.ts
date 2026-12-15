import { spawnSync } from "child_process";
import * as path from "path";
import type { PortHolder } from "../doctor/setup-web.js";
import { identifyServer, listenerPids } from "./server-identity.js";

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
