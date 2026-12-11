import * as fs from "fs";
import {
  FEATURE_OFF,
  featureKey,
  featureOffText,
} from "../../shared/features.js";
import { readFeatures } from "../../shared/read-features.js";
import { isAgentEnv } from "./gate-command.js";
import { readImportSettings } from "../verify/imports.js";
import {
  importEnvRefusal,
  importEnvRefusalCode,
  importVerifyRun,
  removeImportedVerifyRun,
} from "../verify/import-run.js";
import { product } from "../../shared/product.js";
import {
  personServerFor,
  throughServer,
  type PersonServer,
} from "../../sign-in/person-server-cli.js";

export const VERIFY_HELP = {
  usage: "verify [import|remove]",
  lines: [
    "Verify's results from a shell.",
    "  import <file> --env <env> --project <p>   keep an outside runner's gate results",
    "                                            as a run (env: one of verify.environments)",
    "  remove <run> --project <p>                remove an imported run",
    "  --json                                    one JSON line: ok, and code when refused",
  ],
};

export interface VerifyCommandDeps {
  stateDir?: string;
  env?: Record<string, string | undefined>;
  verifyConfig?: () => unknown;
  projectExists?: (project: string) => boolean;
  orgEnvironments?: () => string[];
  out?: (line: string) => void;
  err?: (line: string) => void;
  server?: PersonServer;
}

async function viaServer(
  server: PersonServer,
  p: string,
  body: unknown,
  fail: (code: string, l: string) => number,
): Promise<string | "refused" | null> {
  try {
    const j = await throughServer(server, "POST", p, body);
    if (j === null) return null;
    const summary = (j as { summary?: unknown }).summary;
    return typeof summary === "string" ? summary : "";
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    fail(
      typeof code === "string" ? code : "refused",
      `${(e as Error).message}; nothing was changed`,
    );
    return "refused";
  }
}

function flags(args: readonly string[]): {
  pos: string[];
  opt: Record<string, string>;
} {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const m = /^--(env|project)(?:=(.*))?$/.exec(a);
    if (m) opt[m[1]] = m[2] ?? args[++i] ?? "";
    else if (a === "--json") opt.json = "1";
    else if (a === "-p") opt.project = args[++i] ?? "";
    else pos.push(a);
  }
  return { pos, opt };
}

export function verifyOff(args: readonly string[]): boolean {
  if (readFeatures().verify) return false;
  const error = featureOffText("verify");
  if (args.includes("--json"))
    console.log(
      JSON.stringify({
        ok: false,
        code: FEATURE_OFF,
        key: featureKey("verify"),
        error,
      }),
    );
  else console.error(error);
  process.exitCode = 1;
  return true;
}

export async function cmdVerify(
  args: readonly string[],
  deps: VerifyCommandDeps = {},
): Promise<number> {
  const cli = product().cli;
  const out = deps.out ?? ((l: string) => void process.stdout.write(`${l}\n`));
  const err = deps.err ?? ((l: string) => void process.stderr.write(`${l}\n`));
  const usage = () => {
    err(`usage: ${cli} ${VERIFY_HELP.usage}`);
    for (const l of VERIFY_HELP.lines) err(l);
    return 2;
  };
  const sub = args[0];
  const { pos, opt } = flags(args.slice(1));
  const json = opt.json === "1";
  const fail = (code: string, l: string) => {
    if (json) out(JSON.stringify({ ok: false, code, error: l }));
    else err(l);
    return 1;
  };
  const done = (summary: string) => {
    out(json ? JSON.stringify({ ok: true, summary }) : summary);
    return 0;
  };
  if (sub !== "import" && sub !== "remove") return usage();
  if (isAgentEnv(deps.env ?? process.env))
    return fail(
      "agent",
      `${cli} verify ${sub} is a person's: an agent can't change Verify's results.`,
    );
  const project = opt.project;
  if (!pos[0] || !project || (sub === "import" && !opt.env)) return usage();
  let exists = deps.projectExists;
  if (!exists) {
    const w = await import("../../projects/environment-manager/workspaces.js");
    exists = (p: string) => !!w.getWorkspaceByName(p);
  }
  if (!exists(project))
    return fail("no_project", `there is no project "${project}"`);
  const stateDir =
    deps.stateDir ?? (await import("../../shared/paths.js")).getStateDir();

  const server = deps.server ?? personServerFor(stateDir);

  if (sub === "remove") {
    const via = await viaServer(
      server,
      "/api/verify/remove",
      { project, run: pos[0] },
      fail,
    );
    if (via === "refused") return 1;
    if (via !== null) {
      if (via || json) done(via);
      return 0;
    }
    const r = removeImportedVerifyRun({ stateDir, project, runId: pos[0] });
    if (!r.ok) return fail(r.code ?? "refused", r.error);
    return done(r.summary);
  }

  let settings;
  try {
    const raw =
      deps.verifyConfig?.() ??
      (await import("../../shared/den-config.js")).readDenConfig().verify;
    settings = readImportSettings(raw);
  } catch (e) {
    return fail("config", (e as Error).message);
  }
  const env = opt.env;
  const org =
    deps.orgEnvironments?.() ??
    (await import("../../shared/den-config.js")).orgEnvironments();
  const badEnv = importEnvRefusal(env, settings, org);
  if (badEnv)
    return fail(importEnvRefusalCode(env, settings, org) ?? "refused", badEnv);
  let text: string;
  try {
    const st = fs.statSync(pos[0]);
    if (!st.isFile())
      return fail("unreadable", `can't read ${pos[0]}: not a regular file`);
    if (st.size > settings.maxBytes)
      return fail(
        "too_big",
        `the file is over ${settings.maxBytes} bytes (verify.import.max_bytes)`,
      );
    text = fs.readFileSync(pos[0], "utf-8");
  } catch (e) {
    return fail("unreadable", `can't read ${pos[0]}: ${(e as Error).message}`);
  }
  const via = await viaServer(
    server,
    "/api/verify/import",
    { project, env, text },
    fail,
  );
  if (via === "refused") return 1;
  if (via !== null) {
    if (via || json) done(via);
    return 0;
  }
  const r = importVerifyRun({
    stateDir,
    project,
    env,
    text,
    settings,
    orgEnvs: org,
    cli,
  });
  if (!r.ok) return fail(r.code ?? "refused", r.error);
  return done(r.summary);
}
