import * as path from "path";

export type Scope = "user" | "project";

export interface ServerSpec {
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface ConnectEnv {
  home: string;
  platform: NodeJS.Platform;
  appData?: string;
  projectDir: string;
  which: (bin: string) => boolean;
  exists: (p: string) => boolean;
}

export type ConnectAction =
  | {
      kind: "json";
      file: string;
      key: "mcpServers" | "servers";
      name: string;
      entry: Record<string, unknown>;
    }
  | {
      kind: "toml";
      file: string;
      name: string;
      entry: Record<string, unknown>;
    }
  | {
      kind: "exec";
      remove?: string[];
      add: string[];
      check?: string[];
    };

export interface McpClient {
  id: string;
  title: string;
  scopes: Scope[];
  detect(env: ConnectEnv): boolean;
  plan(spec: ServerSpec, scope: Scope, env: ConnectEnv): ConnectAction;
}

const stdioEntry = (s: ServerSpec): Record<string, unknown> => ({
  command: s.command,
  args: s.args,
  ...(Object.keys(s.env).length ? { env: s.env } : {}),
});

const envFlags = (flag: string, env: Record<string, string>): string[] =>
  Object.entries(env).flatMap(([k, v]) => [flag, `${k}=${v}`]);

function appSupport(env: ConnectEnv, app: string): string {
  if (env.platform === "darwin")
    return path.join(env.home, "Library", "Application Support", app);
  if (env.platform === "win32")
    return path.join(
      env.appData ?? path.join(env.home, "AppData", "Roaming"),
      app,
    );
  return path.join(env.home, ".config", app);
}

const json = (
  file: string,
  spec: ServerSpec,
  key: "mcpServers" | "servers" = "mcpServers",
  entry: Record<string, unknown> = stdioEntry(spec),
): ConnectAction => ({ kind: "json", file, key, name: spec.name, entry });

export const MCP_CLIENTS: readonly McpClient[] = [
  {
    id: "claude-code",
    title: "Claude Code",
    scopes: ["user", "project"],
    detect: (e) => e.which("claude"),
    plan: (s, scope, e) =>
      scope === "project"
        ? json(path.join(e.projectDir, ".mcp.json"), s)
        : {
            kind: "exec",
            remove: ["claude", "mcp", "remove", "--scope", "user", s.name],
            add: [
              "claude",
              "mcp",
              "add",
              s.name,
              "--scope",
              "user",
              ...envFlags("-e", s.env),
              "--",
              s.command,
              ...s.args,
            ],
            check: ["claude", "mcp", "get", s.name],
          },
  },
  {
    id: "codex",
    title: "Codex CLI",
    scopes: ["user"],
    detect: (e) => e.which("codex"),
    plan: (s) => ({
      kind: "exec",
      remove: ["codex", "mcp", "remove", s.name],
      add: [
        "codex",
        "mcp",
        "add",
        ...envFlags("--env", s.env),
        s.name,
        "--",
        s.command,
        ...s.args,
      ],
      check: ["codex", "mcp", "get", s.name],
    }),
  },
  {
    id: "cursor",
    title: "Cursor",
    scopes: ["user", "project"],
    detect: (e) => e.which("cursor") || e.exists(path.join(e.home, ".cursor")),
    plan: (s, scope, e) =>
      json(
        path.join(
          scope === "project" ? e.projectDir : e.home,
          ".cursor",
          "mcp.json",
        ),
        s,
      ),
  },
  {
    id: "vscode",
    title: "VS Code (Copilot agent)",
    scopes: ["user", "project"],
    detect: (e) => e.which("code"),
    plan: (s, scope, e) =>
      scope === "project"
        ? json(path.join(e.projectDir, ".vscode", "mcp.json"), s, "servers", {
            type: "stdio",
            ...stdioEntry(s),
          })
        : {
            kind: "exec",
            add: [
              "code",
              "--add-mcp",
              JSON.stringify({ name: s.name, type: "stdio", ...stdioEntry(s) }),
            ],
          },
  },
  {
    id: "claude-desktop",
    title: "Claude Desktop",
    scopes: ["user"],
    detect: (e) => e.exists(appSupport(e, "Claude")),
    plan: (s, _scope, e) =>
      json(path.join(appSupport(e, "Claude"), "claude_desktop_config.json"), s),
  },
  {
    id: "windsurf",
    title: "Windsurf",
    scopes: ["user"],
    detect: (e) =>
      e.which("windsurf") ||
      e.exists(path.join(e.home, ".codeium", "windsurf")),
    plan: (s, _scope, e) =>
      json(path.join(e.home, ".codeium", "windsurf", "mcp_config.json"), s),
  },
  {
    id: "gemini",
    title: "Gemini CLI",
    scopes: ["user", "project"],
    detect: (e) => e.which("gemini"),
    plan: (s, scope, e) =>
      json(
        path.join(
          scope === "project" ? e.projectDir : e.home,
          ".gemini",
          "settings.json",
        ),
        s,
      ),
  },
  {
    id: "grok",
    title: "Grok CLI",
    scopes: ["user", "project"],
    detect: (e) => e.which("grok") || e.exists(path.join(e.home, ".grok")),
    plan: (s, scope, e) => ({
      kind: "toml",
      file: path.join(
        scope === "project" ? e.projectDir : e.home,
        ".grok",
        "config.toml",
      ),
      name: s.name,
      entry: stdioEntry(s),
    }),
  },
];

export function findClient(id: string): McpClient | undefined {
  return MCP_CLIENTS.find((c) => c.id === id);
}

export const RUNTIME_CLIENTS: Readonly<Record<string, string>> = {
  claude: "claude-code",
  codex: "codex",
  gemini: "gemini",
  grok: "grok",
};

export function clientForRuntime(runtime: string): McpClient | undefined {
  const id = RUNTIME_CLIENTS[runtime];
  return id ? findClient(id) : undefined;
}

export function serverPath(nodeBinDir: string, platform: NodeJS.Platform) {
  const base =
    platform === "win32"
      ? []
      : ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  return [nodeBinDir, ...base.filter((d) => d !== nodeBinDir)].join(
    platform === "win32" ? ";" : ":",
  );
}

export function serverSpec(o: {
  cli: string;
  distRoot: string;
  nodeBinDir: string;
  platform: NodeJS.Platform;
  port?: number;
}): ServerSpec {
  return {
    name: o.cli,
    command: path.join(o.distRoot, "bin", o.cli),
    args: ["mcp", ...(o.port !== undefined ? ["--port", String(o.port)] : [])],
    env: { PATH: serverPath(o.nodeBinDir, o.platform) },
  };
}


export function mergeJsonConfig(
  text: string | null,
  key: string,
  name: string,
  entry: Record<string, unknown> | null,
): string {
  let doc: Record<string, unknown> = {};
  if (text !== null && text.trim()) {
    try {
      doc = JSON.parse(text) as Record<string, unknown>;
    } catch (e) {
      throw new Error(
        `not valid JSON (${(e as Error).message}); fix it or add the server by hand`,
      );
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc))
      throw new Error("not a JSON object; add the server by hand");
  }
  const servers =
    doc[key] && typeof doc[key] === "object" && !Array.isArray(doc[key])
      ? { ...(doc[key] as Record<string, unknown>) }
      : {};
  if (entry === null) delete servers[name];
  else servers[name] = entry;
  return `${JSON.stringify({ ...doc, [key]: servers }, null, 2)}\n`;
}

export function jsonHasEntry(
  text: string | null,
  key: string,
  name: string,
  entry: Record<string, unknown>,
): "connected" | "different" | "absent" {
  if (!text) return "absent";
  try {
    const doc = JSON.parse(text) as Record<string, Record<string, unknown>>;
    const have = doc?.[key]?.[name];
    if (have === undefined) return "absent";
    return JSON.stringify(have) === JSON.stringify(entry)
      ? "connected"
      : "different";
  } catch {
    return "absent";
  }
}

export function genericSnippet(spec: ServerSpec): string {
  return JSON.stringify(
    { mcpServers: { [spec.name]: stdioEntry(spec) } },
    null,
    2,
  );
}


const tomlString = (v: string): string => JSON.stringify(v);

function tomlValue(v: unknown): string {
  if (typeof v === "string") return tomlString(v);
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(", ")}]`;
  if (v && typeof v === "object")
    return `{ ${Object.entries(v as Record<string, unknown>)
      .map(
        ([k, x]) =>
          `${/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlString(k)} = ${tomlValue(x)}`,
      )
      .join(", ")} }`;
  return String(v);
}

export function tomlTable(
  name: string,
  entry: Record<string, unknown>,
): string {
  return [
    `[mcp_servers.${name}]`,
    ...Object.entries(entry).map(([k, v]) => `${k} = ${tomlValue(v)}`),
    "",
  ].join("\n");
}

function ownsHeader(line: string, name: string): boolean {
  const m =
    /^\s*\[\s*mcp_servers\.(?:"([^"]+)"|([A-Za-z0-9_-]+))\s*(\]|\.)/.exec(line);
  return !!m && (m[1] ?? m[2]) === name;
}

function splitTable(text: string, name: string): [string, string, string] {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => ownsHeader(l, name));
  if (start === -1) return [text, "", ""];
  let end = start + 1;
  while (
    end < lines.length &&
    !(/^\s*\[/.test(lines[end]) && !ownsHeader(lines[end], name))
  )
    end++;
  return [
    lines.slice(0, start).join("\n"),
    lines.slice(start, end).join("\n"),
    lines.slice(end).join("\n"),
  ];
}

export function mergeTomlConfig(
  text: string | null,
  name: string,
  entry: Record<string, unknown> | null,
): string {
  const [before, , after] = splitTable(text ?? "", name);
  const head = before.replace(/\n*$/, "");
  const tail = after.replace(/^\n*/, "").replace(/\n*$/, "");
  const parts = [
    head,
    entry ? tomlTable(name, entry).trimEnd() : "",
    tail,
  ].filter(Boolean);
  return parts.length ? `${parts.join("\n\n")}\n` : "";
}

export function tomlHasEntry(
  text: string | null,
  name: string,
  entry: Record<string, unknown>,
): "connected" | "different" | "absent" {
  if (!text) return "absent";
  const [, table] = splitTable(text, name);
  if (!table) return "absent";
  return table.trim() === tomlTable(name, entry).trim()
    ? "connected"
    : "different";
}
