import * as fs from "fs";
import * as path from "path";

export interface HubBinding {
  url: string;
  origin: string;
  company?: string;
  at: string;
}

export const hubDir = (stateDir: string) => path.join(stateDir, "hub");
export const boundFile = (stateDir: string) =>
  path.join(hubDir(stateDir), "bound.json");

export function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

export function parseBinding(v: unknown): HubBinding | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.url !== "string" || typeof o.origin !== "string") return null;
  return {
    url: o.url,
    origin: o.origin,
    ...(typeof o.company === "string" && o.company
      ? { company: o.company }
      : {}),
    at: typeof o.at === "string" ? o.at : "",
  };
}

export function readHubBinding(stateDir: string): HubBinding | null {
  return parseBinding(readJson(boundFile(stateDir)));
}
