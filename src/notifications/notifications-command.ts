import { isAgentTokenEnv } from "../sign-in/actor-token.js";
import { AGENT_ACTOR_ENV } from "../sessions/env-names.js";
import {
  AGENT_BELL_POST_PATH,
  BELL_POST_PATH,
  parseBellPost,
  postToBell,
} from "./bell-post.js";
import {
  groupNotifications,
  NotificationStore,
  type Which,
} from "./notifications.js";
import { product } from "../shared/product.js";
import {
  personServerFor,
  throughServer,
  type PersonServer,
} from "../sign-in/person-server-cli.js";
import { withoutScreens } from "./screen-sample.js";

export const NOTIFICATIONS_HELP = {
  usage: "notifications [list|read|clear|post]",
  lines: [
    "The bell from a shell: what needs you, by project, then agent.",
    "  list [--json]               ● unread, ○ read (the default)",
    "  read [<id> | -p <project>]  mark read (default: all)",
    "  clear [-p <project>]        drop the read ones",
    "  post --kind decision|service --title <bell.m.key> --field k=v…",
    "       [--link https://…] [--dedupe <key>] [--agent <id>] [--json]",
  ],
};

export interface NotificationsDeps {
  stateDir?: string;
  env?: Record<string, string | undefined>;
  now?: () => number;
  out?: (line: string) => void;
  err?: (line: string) => void;
  server?: PersonServer;
}

function ago(iso: string, now: number): string {
  const m = Math.round((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(m)) return "";
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : iso.slice(0, 10);
}

function scopeLabel(scope: string, name = ""): string {
  if (scope === "workspace/den-server") return `${product().title} agent`;
  if (scope.startsWith("workspace/")) return scope.slice("workspace/".length);
  if (scope.startsWith("hub/")) {
    const project = name || scope.slice("hub/".length).split("/")[0];
    return project ? `Hub · ${project}` : "Hub";
  }
  return scope;
}

const POST_FLAGS = ["kind", "title", "field", "link", "dedupe", "agent"];

function postArgs(
  rest: readonly string[],
): { body: Record<string, unknown>; json: boolean } | null {
  const body: Record<string, unknown> = {};
  const fields = new Map<string, string>();
  let json = false;
  let repeated = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--json") {
      json = true;
      continue;
    }
    const flag = rest[i].replace(/^--/, "");
    const value = rest[++i];
    if (!POST_FLAGS.includes(flag) || value === undefined) return null;
    if (flag !== "field") body[flag] = value;
    else {
      const eq = value.indexOf("=");
      const key = value.slice(0, eq);
      if (eq < 1 || fields.has(key)) repeated = true;
      else fields.set(key, value.slice(eq + 1));
    }
  }
  body.fields = repeated ? null : Object.fromEntries(fields);
  return { body, json };
}

async function post(
  args: { body: Record<string, unknown>; json: boolean },
  ctx: {
    stateDir: string;
    env: Record<string, string | undefined>;
    now: () => number;
    server: PersonServer;
    out: (l: string) => void;
    err: (l: string) => void;
  },
): Promise<number> {
  const refused = (code: string, why = "") => {
    if (args.json) ctx.out(JSON.stringify({ ok: false, code }));
    else ctx.err(`✗ ${product().cli} notifications post: ${code}${why}`);
    return 1;
  };
  const done = (id: string, duplicate: boolean) => {
    if (args.json) ctx.out(JSON.stringify({ ok: true, id, duplicate }));
    else ctx.out(duplicate ? "Already posted." : "Posted.");
    return 0;
  };
  const parsed = parseBellPost(args.body);
  if (typeof parsed === "string") return refused(parsed);
  const agent =
    ctx.env[AGENT_ACTOR_ENV] !== undefined || isAgentTokenEnv(ctx.env);
  let answer: Record<string, unknown> | null;
  try {
    answer = await throughServer(
      ctx.server,
      "POST",
      agent ? AGENT_BELL_POST_PATH : BELL_POST_PATH,
      parsed,
    );
  } catch (e) {
    const code = (e as { code?: string }).code ?? "failed";
    return refused(code, `: ${(e as Error).message}`);
  }
  if (answer) return done(String(answer.id), answer.duplicate === true);
  if (agent) return refused("no_server");
  let workspace = "den-server";
  if (parsed.agent) {
    const { listRecords } = await import("../shared/agents/records.js");
    const record = listRecords(ctx.stateDir).find((r) => r.id === parsed.agent);
    if (!record) return refused("bad_agent");
    workspace = record.workspace;
  }
  const store = new NotificationStore(ctx.stateDir, () => new Date(ctx.now()));
  const made = postToBell(store, parsed, workspace);
  return done(made.id, made.duplicate);
}

export async function cmdNotifications(
  args: readonly string[],
  deps: NotificationsDeps = {},
): Promise<number> {
  const cli = product().cli;
  const out = deps.out ?? ((l: string) => void process.stdout.write(`${l}\n`));
  const err = deps.err ?? ((l: string) => void process.stderr.write(`${l}\n`));
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const stateDir =
    deps.stateDir ?? (await import("../shared/paths.js")).getStateDir();
  const store = new NotificationStore(stateDir, () => new Date(now()));
  const usage = () => {
    err(`usage: ${cli} ${NOTIFICATIONS_HELP.usage}`);
    for (const l of NOTIFICATIONS_HELP.lines) err(l);
    return 2;
  };
  const sub = args[0] ?? "list";
  const rest = args.slice(1);

  if (sub === "list") {
    const json = rest.includes("--json");
    if (rest.some((a) => a !== "--json")) return usage();
    const all = store.list();
    const items = isAgentTokenEnv(env) ? withoutScreens(all) : all;
    const unread = items.filter((n) => !n.read).length;
    const groups = groupNotifications(items);
    if (json) {
      out(JSON.stringify({ unread, groups, mutes: store.mutes() }, null, 2));
      return 0;
    }
    if (!items.length) {
      out("No notifications.");
      return 0;
    }
    out(`${unread} unread`);
    out("");
    for (const g of groups) {
      const name =
        g.subjects.flatMap((x) => x.items).find((n) => n.scopeName)
          ?.scopeName ?? "";
      out(scopeLabel(g.scope, name));
      for (const s of g.subjects)
        for (const n of s.items)
          out(`  ${n.read ? "○" : "●"} ${n.text} · ${ago(n.at, now())}`);
    }
    return 0;
  }

  if (sub === "post") {
    const parsed = postArgs(rest);
    if (!parsed) return usage();
    return post(parsed, {
      stateDir,
      env,
      now,
      server: deps.server ?? personServerFor(stateDir),
      out,
      err,
    });
  }

  if (sub !== "read" && sub !== "clear") return usage();
  if (isAgentTokenEnv(env)) {
    err(
      `${cli} notifications ${sub}: the bell is the person's to change; an agent reads it (list).`,
    );
    return 1;
  }
  let which: Which = { all: true };
  if (rest[0] === "-p" || rest[0] === "--project") {
    if (!rest[1] || rest.length > 2) return usage();
    which = { scope: `workspace/${rest[1]}` };
  } else if (rest.length === 1 && sub === "read") {
    which = { id: rest[0] };
  } else if (rest.length) return usage();
  let answer: Record<string, unknown> | null;
  try {
    answer = await throughServer(
      deps.server ?? personServerFor(stateDir),
      "POST",
      `/api/notifications/${sub}`,
      which,
    );
  } catch (e) {
    err(
      `✗ ${cli} notifications ${sub}: ${(e as Error).message}; nothing was changed`,
    );
    return 1;
  }
  if (answer) {
    const n = typeof answer.changed === "number" ? answer.changed : 0;
    out(sub === "read" ? `Marked ${n} read.` : `Cleared ${n}.`);
    return 0;
  }
  if (sub === "read") {
    out(`Marked ${store.markRead(which)} read.`);
  } else {
    out(`Cleared ${store.clearRead(which)}.`);
  }
  return 0;
}
