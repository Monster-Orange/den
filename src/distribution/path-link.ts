import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write";

export type CliLinkState =
  | "linked"
  | "already"
  | "taken"
  | "off_path"
  | "failed"
  | "off";

export interface CliLinkResult {
  state: CliLinkState;
  file?: string;
  dir?: string;
}

export interface CliLinkWhere {
  env: NodeJS.ProcessEnv;
  systemDirs?: string[];
}

export interface CliLinkAsk extends CliLinkWhere {
  cli: string;
  target: string;
}

const MARK = "# den-cli-link";
const SYSTEM_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const script = (target: string) =>
  `#!/bin/sh\n${MARK}\nexec ${quote(target)} "$@"\n`;

function linkedTo(file: string): string | null {
  try {
    if (fs.statSync(file).size > 4096) return null;
    const text = fs.readFileSync(file, "utf-8");
    if (text.split("\n")[1] !== MARK) return null;
    const m = /^exec '(.*)' "\$@"$/m.exec(text);
    return m ? m[1].replace(/'\\''/g, "'") : null;
  } catch {
    return null;
  }
}

const there = (file: string) => !!fs.lstatSync(file, { throwIfNoEntry: false });

function sameFile(a: string, b: string): boolean {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

function writable(dir: string): boolean {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

const replaceable = (file: string) => {
  const old = linkedTo(file);
  return old !== null && !fs.existsSync(old);
};

function write(
  file: string,
  target: string,
  done: CliLinkResult,
): CliLinkResult {
  try {
    writeFileAtomic(file, script(target), { mode: 0o755 });
  } catch {
    return { state: "failed", file };
  }
  return done;
}

export function linkCli(ask: CliLinkAsk): CliLinkResult {
  const { cli, target, env } = ask;
  if (env.DEN_CLI_LINK === "off" || !env.HOME) return { state: "off" };
  const onPath = (env.PATH ?? "")
    .split(path.delimiter)
    .filter((d) => path.isAbsolute(d) && !d.includes("node_modules"))
    .map((d) => path.resolve(d));
  const local = path.join(env.HOME, ".local", "bin");
  const dir = [local, ...(ask.systemDirs ?? SYSTEM_DIRS)].find(
    (d) => onPath.includes(d) && (d === local || writable(d)),
  );
  const file = path.join(dir ?? local, cli);

  for (const d of onPath) {
    const found = path.join(d, cli);
    if (found === file) break;
    if (!there(found)) continue;
    if (sameFile(found, target) || linkedTo(found) === target)
      return { state: "already", file: found };
    if (!replaceable(found)) return { state: "taken", file: found };
    return write(found, target, { state: "linked", file: found });
  }

  const done: CliLinkResult = dir
    ? { state: "linked", file }
    : { state: "off_path", file, dir: local };
  if (there(file)) {
    if (linkedTo(file) === target)
      return dir ? { state: "already", file } : done;
    if (!replaceable(file)) return { state: "taken", file };
  }
  return write(file, target, done);
}

export function cliLinkLine(
  r: CliLinkResult,
  cli: string,
  target: string,
): string | null {
  switch (r.state) {
    case "linked":
      return `✓ The ${cli} command is on your PATH: ${r.file}. A terminal already open may need reopening.`;
    case "already":
      return `✓ The ${cli} command is on your PATH: ${r.file}`;
    case "taken":
      return `⚠ ${r.file} isn't Den's link to this install, so it is left as it is. Run ${target} instead, or remove that file and install again.`;
    case "off_path":
      return `⚠ ${r.dir} isn't on your PATH. Add this to your shell's start file, then open a new terminal: export PATH="${r.dir}:$PATH"`;
    case "failed":
      return `⚠ Den couldn't write ${r.file}. Run ${target} instead.`;
    case "off":
      return null;
  }
}

const shim = (dir: string, cli: string) => path.join(dir, "bin", cli);

export function linkInstall(
  where: CliLinkWhere | undefined,
  cli: string,
  dir: string,
): { command?: CliLinkResult } {
  return where
    ? { command: linkCli({ ...where, cli, target: shim(dir, cli) }) }
    : {};
}

export function linkInstallLine(
  r: CliLinkResult | undefined,
  cli: string,
  dir: string,
): string | null {
  return r ? cliLinkLine(r, cli, shim(dir, cli)) : null;
}
