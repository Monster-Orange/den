import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { product } from "../shared/product.js";

export type EdgeServerMode = "auto" | "off";

function serverKey(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
  return (yaml.parse(text) as { edge?: { server?: unknown } } | null)?.edge
    ?.server;
}

export function edgeServerMode(root: string): EdgeServerMode {
  const v =
    serverKey(path.join(root, "config", "local", "user.yml")) ??
    serverKey(path.join(root, product().configFile)) ??
    "auto";
  if (v === "off" || v === false) return "off";
  if (v !== "auto") throw new Error(`edge.server must be auto or off`);
  return "auto";
}

export const SERVER_KEY = "edge.server";

export function patchEdgeServer(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  const mode = v === false || v === "false" ? "off" : v;
  if (mode !== null && mode !== "auto" && mode !== "off")
    return { ok: false, error: `${SERVER_KEY} must be auto or off` };
  const edge = {
    ...((user.edge as Record<string, unknown> | undefined) ?? {}),
  };
  if (mode === null) delete edge.server;
  else edge.server = mode;
  if (Object.keys(edge).length) user.edge = edge;
  else delete user.edge;
  return { ok: true };
}
