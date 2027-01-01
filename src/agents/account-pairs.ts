import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { NotificationStore } from "../notifications/notifications.js";
import { recordAction } from "../logs-audit/audit.js";
import { pairKey } from "../shared/agents/account-dialog.js";

export type PairChoice = "allow" | "ask" | "deny";

export interface SeenPair {
  from: number;
  to: number;
  pair: string;
}

interface Seen {
  logins: string[];
  pairs: string[];
  asked?: { login: string; list: string[] };
}

const PAIR_NOTE = /^record:agents-account-dialog-\d+-\d+$/;

const fileOf = (stateDir: string) => path.join(stateDir, "account-logins.json");

function load(stateDir: string): Seen {
  try {
    const s = JSON.parse(fs.readFileSync(fileOf(stateDir), "utf-8")) as Seen;
    if (Array.isArray(s.logins) && Array.isArray(s.pairs)) return s;
    return { logins: [], pairs: [] };
  } catch {
    return { logins: [], pairs: [] };
  }
}

function save(stateDir: string, s: Seen): void {
  writeFileAtomic(fileOf(stateDir), JSON.stringify(s), { mode: 0o600 });
}

export function askedNotes(stateDir: string, login: string) {
  const put = (list: string[]) =>
    save(stateDir, { ...load(stateDir), asked: { login, list } });
  const was = load(stateDir).asked;
  if (was && was.login !== login) put([]);
  const list = () => load(stateDir).asked?.list ?? [];
  return {
    has: (entry: string) => list().includes(entry),
    add: (...entries: string[]) => {
      const more = entries.filter((x) => !list().includes(x));
      if (more.length) put([...list(), ...more]);
    },
    drop: (subjects: readonly string[]) => {
      const kept = list().filter((x) => !subjects.includes(x.split(" ")[0]!));
      if (kept.length !== list().length) put(kept);
    },
  };
}

export function seeLogins(stateDir: string, from: string, to: string): void {
  const s = load(stateDir);
  if (!s.logins.length)
    new NotificationStore(stateDir).remove((n) => PAIR_NOTE.test(n.subject));
  const pair = pairKey(from, to);
  if (s.pairs.includes(pair)) return;
  for (const login of [from, to])
    if (!s.logins.includes(login)) s.logins.push(login);
  s.pairs.push(pair);
  save(stateDir, s);
}

export function seenPairs(stateDir: string): SeenPair[] {
  const { logins, pairs } = load(stateDir);
  return pairs.map((pair) => {
    const [from, to] = pair.split(">");
    return {
      pair,
      from: logins.indexOf(from) + 1,
      to: logins.indexOf(to) + 1,
    };
  });
}

export function loginNumbers(stateDir: string, pair: string) {
  return seenPairs(stateDir).find((p) => p.pair === pair) ?? null;
}

interface Lists {
  account_pairs?: unknown;
  account_pairs_declined?: unknown;
}

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function choiceOf(agents: Lists | undefined, pair: string): PairChoice {
  if (list(agents?.account_pairs_declined).includes(pair)) return "deny";
  return list(agents?.account_pairs).includes(pair) ? "allow" : "ask";
}

export function choiceRows(
  stateDir: string,
  user: { agents?: unknown },
): { from: number; to: number; choice: PairChoice }[] {
  const agents = user.agents as Lists | undefined;
  return seenPairs(stateDir).map(({ from, to, pair }) => ({
    from,
    to,
    choice: choiceOf(agents, pair),
  }));
}

export function patchPairChoices(
  user: { agents?: object },
  stateDir: string,
  value: unknown,
):
  | { ok: true; changed: boolean; audit: () => void }
  | { ok: false; error: string } {
  const rows: string[] = [];
  const audit = () =>
    rows.forEach((detail) => recordAction(null, { verb: "agents", detail }));
  if (value === undefined) return { ok: true, changed: false, audit };
  const bad = {
    ok: false as const,
    error:
      "agents_account_pairs: a list of {from, to, choice} for login pairs Den has seen; choice is allow, ask or deny",
  };
  if (!Array.isArray(value)) return bad;
  const seen = seenPairs(stateDir);
  const agents = { ...(user.agents as Record<string, unknown> | undefined) };
  let allowed = list(agents.account_pairs);
  let declined = list(agents.account_pairs_declined);
  for (const v of value as {
    from?: unknown;
    to?: unknown;
    choice?: unknown;
  }[]) {
    const hit = seen.find((p) => p.from === v?.from && p.to === v?.to);
    if (!hit || !["allow", "ask", "deny"].includes(v.choice as string))
      return bad;
    allowed = allowed.filter((p) => p !== hit.pair);
    declined = declined.filter((p) => p !== hit.pair);
    if (v.choice === "allow") allowed.push(hit.pair);
    if (v.choice === "deny") declined.push(hit.pair);
    if (v.choice !== choiceOf(user.agents as Lists | undefined, hit.pair))
      rows.push(`login pair Login ${hit.from} > Login ${hit.to}: ${v.choice}`);
  }
  if (allowed.length) agents.account_pairs = allowed;
  else delete agents.account_pairs;
  if (declined.length) agents.account_pairs_declined = declined;
  else delete agents.account_pairs_declined;
  if (Object.keys(agents).length) user.agents = agents;
  else delete user.agents;
  return { ok: true, changed: true, audit };
}
