import * as fs from "node:fs";
import * as path from "node:path";

const MANAGED = {
  darwin: "/Library/Application Support/ClaudeCode",
  linux: "/etc/claude-code",
  win32: "C:\\Program Files\\ClaudeCode",
};
const PREFERENCES = "/Library/Managed Preferences";
const PLIST = "com.anthropic.claudecode.plist";

class Unreadable extends Error {}

const missing = (err) => err?.code === "ENOENT" || err?.code === "ENOTDIR";

function textOf(file) {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch (err) {
    if (missing(err)) return null;
    throw new Unreadable(file);
  }
}

function entriesOf(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    if (missing(err)) return [];
    throw new Unreadable(dir);
  }
}

function gitFile(dir) {
  const file = path.join(dir, ".git");
  try {
    return fs.readFileSync(file, "utf-8");
  } catch (err) {
    if (missing(err) || err?.code === "EISDIR") return null;
    throw new Unreadable(file);
  }
}

function mainCheckout(dir) {
  const into = /^gitdir:\s*(.+?)\s*$/m.exec(gitFile(dir) ?? "")?.[1];
  if (!into || !/[\\/]worktrees[\\/]/.test(into)) return null;
  const m = /^(.+?)[\\/]\.git[\\/]worktrees[\\/]/.exec(into);
  if (!m) throw new Unreadable(into);
  return path.resolve(dir, m[1]);
}

function realOf(dir) {
  try {
    return fs.realpathSync(dir);
  } catch (err) {
    if (missing(err)) return dir;
    throw new Unreadable(dir);
  }
}

function projectFiles(starts) {
  const dirs = new Set();
  const given = starts.filter(Boolean).map((d) => path.resolve(d));
  for (const start of [...given, ...given.map(realOf)])
    for (let at = start; ; at = path.dirname(at)) {
      dirs.add(at);
      const main = mainCheckout(at);
      if (main) dirs.add(main);
      if (path.dirname(at) === at) break;
    }
  return [...dirs].flatMap((d) =>
    ["settings.json", "settings.local.json"].map((f) =>
      path.join(d, ".claude", f),
    ),
  );
}

function managedFiles(dir) {
  const drop = path.join(dir, "managed-settings.d");
  return [
    path.join(dir, "managed-settings.json"),
    ...entriesOf(drop)
      .filter((f) => f.endsWith(".json"))
      .map((f) => path.join(drop, f)),
  ];
}

function devicePolicy(platform, extra) {
  return [platform === "darwin" ? PREFERENCES : null, ...extra]
    .filter(Boolean)
    .flatMap((top) => [top, ...entriesOf(top).map((d) => path.join(top, d))])
    .some((d) => fs.existsSync(path.join(d, PLIST)));
}

function rulesOf(file, required) {
  const text = textOf(file);
  if (text === null) {
    if (required) throw new Unreadable(file);
    return [];
  }
  const json = JSON.parse(text);
  const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  if (!isObject(json) || json.policyHelper !== undefined)
    throw new Unreadable(file);
  if (json.permissions === undefined) return [];
  if (!isObject(json.permissions)) throw new Unreadable(file);
  return ["deny", "ask"].flatMap((key) => {
    const list = json.permissions[key] ?? [];
    if (!Array.isArray(list) || list.some((r) => typeof r !== "string"))
      throw new Unreadable(file);
    return list;
  });
}

const literal = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
const globbed = (s) => s.split("*").map(literal).join(".*");

function reading(pattern) {
  const source = globbed(pattern.replace(/:\*$/, " *")).replace(
    / \.\*$/,
    "( .*)?",
  );
  return new RegExp(`^${source}$`, "s");
}

function matcher(rule) {
  const r = rule.trim();
  const [, tool, rest] = /^([^(]*)(.*)$/s.exec(r);
  if (tool.includes("*")) {
    if (!new RegExp(`^${globbed(tool.trim())}$`).test("Bash"))
      return () => false;
    if (rest) throw new Unreadable(rule);
    return () => true;
  }
  if (r === "Bash") return () => true;
  if (!/^Bash\b/.test(r)) return () => false;
  const m = /^Bash\((.*)\)$/s.exec(r);
  if (!m) throw new Unreadable(rule);
  const readings = [m[1], m[1].replace(/\\/g, "")].map(reading);
  return (text) => readings.some((re) => re.test(text));
}

const squeeze = (s) => s.replace(/\s+/g, " ").trim();
const REDIRECT = /(^|\s)(\d*|&)(>>|>&|<>|>|<&|<)\s*("[^"]*"|'[^']*'|[^\s]+)/g;

function spellings(command, words) {
  const all = [command, words.join(" ")];
  const loose = all.flatMap((c) => [c, c.replace(REDIRECT, " ")]);
  return [...new Set([command, ...loose.map(squeeze)])];
}

export function ruleCouldMatch(command, words, opts) {
  const { cwd, env, launch, platform } = opts;
  const { managedDirs = [], preferenceDirs = [] } = opts;
  try {
    if (!launch) return true;
    const home = env.HOME || env.USERPROFILE;
    const config =
      env.CLAUDE_CONFIG_DIR || (home && path.join(home, ".claude"));
    if (devicePolicy(platform, preferenceDirs)) return true;
    const files = [
      ...(config
        ? ["settings.json", "remote-settings.json"].map((f) =>
            path.join(config, f),
          )
        : []),
      ...projectFiles([env.CLAUDE_PROJECT_DIR, cwd]),
      ...[MANAGED[platform], ...managedDirs]
        .filter(Boolean)
        .flatMap(managedFiles),
    ];
    const rules = [
      ...files.flatMap((f) => rulesOf(f, false)),
      ...rulesOf(launch, true),
    ];
    const tried = spellings(command, words);
    return rules.map(matcher).some((match) => tried.some(match));
  } catch {
    return true;
  }
}
