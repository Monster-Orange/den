import { createHash } from "crypto";
import {
  copyFailure,
  copyPersonaToHub,
  linkedHub,
  refreshHubPersonas,
  type CopyCode,
} from "../hub-link/hub-persona-pane.js";
import {
  planCopyAll,
  type CopyAction,
  type CopyPlanItem,
} from "../hub-link/hub-persona-copy-all.js";
import {
  line as rl,
  reviewLines as review,
  type ReviewLine,
} from "../approvals/review-lines.js";
import type { AskedBy } from "../approvals/approvals.js";
import { recordAction } from "../logs-audit/audit.js";
import { SERVER_PERSONA_ID } from "../shared/agents/server-agent.js";
import type { Persona } from "../shared/agents/personas.js";
import { machineLabel } from "../shared/cli-command.js";
import { getDistRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { readWebAuthConfig } from "../sign-in/web-session.js";
import * as os from "os";
import type { AgentsResolved } from "./agent-ops.js";
import type { HeldOpCheck } from "./held-ops-cli.js";
import { personas } from "./personas-cli.js";

export interface CopyAllOptions {
  hub?: () => Promise<{ url: string; token: string } | null>;
  fetch?: typeof fetch;
  from?: string;
}

export type CopyOutcome =
  | "copied"
  | "renamed"
  | "skipped"
  | "persona_changed"
  | "persona_gone"
  | CopyCode;

type Agreed = CopyPlanItem & { hash: string };

type Refused = { ok: false; error: string; code: CopyCode | "nothing_to_copy" };

const DONE: Record<CopyAction, CopyOutcome> = {
  copy: "copied",
  rename: "renamed",
  skip_match: "skipped",
};

const refused = (code: Refused["code"], error: string): Refused => ({
  ok: false,
  code,
  error,
});

const hashOf = (p: Persona) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        p.displayName,
        p.description,
        p.role,
        p.category,
        p.prompt,
      ]),
    )
    .digest("hex");

function hubName(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function denName(): string {
  let set: string | undefined;
  try {
    set = readWebAuthConfig(getDistRoot(), product().configFile).machineName;
  } catch {
    set = undefined;
  }
  return machineLabel(set, os.hostname());
}

async function planned(d: AgentsResolved, opts: CopyAllOptions) {
  const hub = await (opts.hub ?? linkedHub)();
  if (!hub) return refused("hub_unlinked", "this Den isn't linked to a Hub");
  const own = new Map(
    [...personas(d).values()]
      .filter((p) => p.origin !== "hub" && p.id !== SERVER_PERSONA_ID)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => [p.id, p]),
  );
  const from = opts.from ?? denName();
  try {
    const items = await planCopyAll([...own.values()], hub, from, opts);
    return { ok: true as const, hub, own, items };
  } catch (e) {
    const { code } = copyFailure(e);
    return refused(code, `Hub's personas couldn't be read (${code})`);
  }
}

export async function planPersonaCopyAll(
  d: AgentsResolved,
  opts: CopyAllOptions = {},
): Promise<{ ok: true; hub: string; items: Agreed[] } | Refused> {
  const p = await planned(d, opts);
  return p.ok
    ? { ok: true, hub: hubName(p.hub.url), items: agreed(p.items, p.own) }
    : p;
}

const agreed = (items: CopyPlanItem[], own: Map<string, Persona>): Agreed[] =>
  items.map((i) => ({ ...i, hash: hashOf(own.get(i.id)!) }));

function itemLine(i: CopyPlanItem, p: Persona): ReviewLine {
  const name = p.displayName || p.id;
  const key = `ap.det.persona_copy_all.${i.action}`;
  if (i.action === "copy") return rl(`${name}: will be copied`, key, { name });
  if (i.action === "rename")
    return rl(`${name}: copied as ${i.name}`, key, { name, to: i.name });
  return rl(`${name}: already in Hub, left alone`, key, { name });
}

export async function checkPersonaCopyAll(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  opts: CopyAllOptions = {},
  again = false,
): Promise<Extract<HeldOpCheck<{ plan: Agreed[] }>, { ok: true }> | Refused> {
  if (again) {
    const plan = raw.plan;
    if (!Array.isArray(plan) || !plan.length)
      return refused("nothing_to_copy", "there is no list to run: ask again");
    return {
      ok: true,
      personOnly: true,
      summary: "",
      params: {},
      details: [],
      detailKeys: [],
      args: { plan: plan as Agreed[] },
    };
  }
  const p = await planned(d, opts);
  if (!p.ok) return p;
  const writes = p.items.filter((i) => i.action !== "skip_match").length;
  if (!writes)
    return refused("nothing_to_copy", "every persona is in Hub already");
  const count = String(writes);
  return {
    ok: true,
    personOnly: true,
    summary: `Copy ${count} personas to Hub`,
    params: {
      count,
      plan: p.items.map((i) => `${i.id}:${i.action}`).join(" "),
    },
    ...review([
      ...p.items.map((i) => itemLine(i, p.own.get(i.id)!)),
      rl(
        `Copies to the Hub at ${hubName(p.hub.url)}.`,
        "ap.det.persona_copy_all.hub",
        {
          hub: hubName(p.hub.url),
        },
      ),
      rl(
        "Each copy is private to you in Hub. Nothing in Hub is overwritten.",
        "ap.det.persona_copy_all.then",
        {},
      ),
    ]),
    args: { plan: agreed(p.items, p.own) },
  };
}

export async function runPersonaCopyAll(
  d: AgentsResolved,
  args: Record<string, unknown>,
  asked?: AskedBy,
  opts: CopyAllOptions = {},
): Promise<
  | {
      ok: boolean;
      error?: string;
      outcomes: { id: string; outcome: CopyOutcome }[];
    }
  | Refused
> {
  const now = await planned(d, opts);
  if (!now.ok) return now;
  const fresh = new Map(now.items.map((i) => [i.id, i]));
  const outcomes: { id: string; outcome: CopyOutcome }[] = [];
  let failed = 0;
  let wrote = false;
  const listed = new Map((args.plan as Agreed[]).map((i) => [i.id, i]));
  for (const was of listed.values()) {
    const is = fresh.get(was.id);
    const p = now.own.get(was.id);
    let outcome: CopyOutcome;
    if (!is || !p) outcome = "persona_gone";
    else if (is.action === "skip_match") outcome = "skipped";
    else if (
      is.action !== was.action ||
      is.slug !== was.slug ||
      hashOf(p) !== was.hash
    )
      outcome = "persona_changed";
    else {
      const r = await copyPersonaToHub(
        { ...p, displayName: is.name },
        now.hub,
        { fetch: opts.fetch, slug: is.slug },
      );
      outcome = r.ok ? DONE[is.action] : r.code;
      wrote ||= r.ok;
    }
    const ok = ["copied", "renamed", "skipped"].includes(outcome);
    if (!ok) failed++;
    outcomes.push({ id: was.id, outcome });
    recordAction(
      null,
      {
        verb: "agents",
        detail: `persona copy to Hub ${was.id}`,
        target: was.id,
        code: outcome,
        ...(ok ? {} : { outcome: "refused" as const, reason: outcome }),
      },
      asked?.decidedBy,
    );
  }
  if (wrote) await refreshHubPersonas().catch(() => undefined);
  return failed
    ? { ok: false, error: `${failed} personas weren't copied`, outcomes }
    : { ok: true, outcomes };
}
