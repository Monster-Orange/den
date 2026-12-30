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
