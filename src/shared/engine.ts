import * as fs from "node:fs";
import { stableNode } from "./stable-node.js";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { getDistRoot, getEngineRoot } from "./paths.js";

export function enginePath(...parts: string[]): string {
  return path.join(getEngineRoot(), ...parts);
}

export function engineBin(name: string, engineRoot = getEngineRoot()): string {
  let dir = path.resolve(engineRoot);
  for (;;) {
    const candidate = path.join(dir, "node_modules", ".bin", name);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return name;
    dir = parent;
  }
}

export function engineModuleFile(
  rel: string,
  engineRoot = getEngineRoot(),
): string | null {
  let dir = path.resolve(engineRoot);
  for (;;) {
    const candidate = path.join(dir, "node_modules", rel);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function tsxBin(): string {
  return engineBin("tsx");
}

export interface EngineCommand {
  command: string;
  args: string[];
}

export function tsxCommand(script: string, ...args: string[]): EngineCommand {
  return { command: tsxBin(), args: [enginePath(script), ...args] };
}

export function distPath(...parts: string[]): string {
  return path.join(getDistRoot(), ...parts);
}

export function playwrightCommand(...args: string[]): EngineCommand {
  return { command: engineBin("playwright"), args };
}

export function cliEntrypoint(engine: string = getEngineRoot()): EngineCommand {
  return scriptEntrypoint("src/ui/cli/index.ts", engine);
}

export function scriptEntrypoint(
  rel: string,
  engine: string = getEngineRoot(),
): EngineCommand {
  const built = path.join(engine, "dist", rel.replace(/\.ts$/, ".js"));
  if (process.env.DEN_USE_DIST === "1" && fs.existsSync(built))
    return { command: stableNode(), args: [built] };
  const loader = engineModuleFile("tsx/dist/loader.mjs", engine);
  const src = path.join(engine, rel);
  if (loader && fs.existsSync(src))
    return {
      command: stableNode(),
      args: ["--import", pathToFileURL(loader).href, src],
    };
  if (fs.existsSync(built)) return { command: stableNode(), args: [built] };
  return { command: engineBin("tsx", engine), args: [src] };
}
