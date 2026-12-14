import {
  type NotificationKind,
  type NotificationStore,
} from "./notifications.js";

export const BELL_POST_PATH = "/api/notifications/post";
export const AGENT_BELL_POST_PATH = "/api/agents/self/bell-post";

const KINDS: readonly NotificationKind[] = ["decision", "service"];
const VALUE_MAX = 200;
const LINK_MAX = 2048;

const TITLES: Record<
  string,
  { vars: readonly string[]; text: (v: Record<string, string>) => string }
> = {
  "bell.m.trainStopped": {
    vars: ["step", "code"],
    text: (v) => `The release train stopped at ${v.step} (${v.code}).`,
  },
  "bell.m.quarantineExpiring": {
    vars: ["file", "expires"],
    text: (v) => `A test set aside as flaky expires on ${v.expires}: ${v.file}`,
  },
};

export interface BellPost {
  kind: NotificationKind;
  title: string;
  fields: Record<string, string>;
  link?: string;
  dedupe?: string;
  agent?: string;
}

export type BellPostRefusal =
  | "bad_kind"
  | "bad_title"
  | "bad_field"
  | "bad_link"
  | "bad_dedupe"
  | "bad_agent";

const bounded = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;

function httpsLink(v: unknown): v is string {
  if (!bounded(v, LINK_MAX)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function parseBellPost(
  b: Record<string, unknown>,
): BellPost | BellPostRefusal {
  const kind = b.kind as NotificationKind;
  if (!KINDS.includes(kind)) return "bad_kind";
  const title = typeof b.title === "string" ? b.title : "";
  if (!Object.hasOwn(TITLES, title)) return "bad_title";
  const f = b.fields;
  if (!f || typeof f !== "object" || Array.isArray(f)) return "bad_field";
  const fields = f as Record<string, unknown>;
  const { vars } = TITLES[title];
  if (
    Object.keys(fields).length !== vars.length ||
    !vars.every(
      (k) => Object.hasOwn(fields, k) && bounded(fields[k], VALUE_MAX),
    )
  )
    return "bad_field";
  if (b.link !== undefined && !httpsLink(b.link)) return "bad_link";
  if (b.dedupe !== undefined && !bounded(b.dedupe, VALUE_MAX))
    return "bad_dedupe";
  if (b.agent !== undefined && !bounded(b.agent, VALUE_MAX)) return "bad_agent";
  return {
    kind,
    title,
    fields: fields as Record<string, string>,
    ...(b.link !== undefined ? { link: b.link as string } : {}),
    ...(b.dedupe !== undefined ? { dedupe: b.dedupe as string } : {}),
    ...(b.agent !== undefined ? { agent: b.agent as string } : {}),
  };
}

export function postToBell(
  store: NotificationStore,
  p: BellPost,
  workspace: string,
  by?: string,
): { id: string; duplicate: boolean } {
  const text = TITLES[p.title].text(p.fields);
  const agent = by ?? p.agent;
  return store.post({
    kind: p.kind,
    scope: `workspace/${workspace}`,
    ...(agent ? { subject: `agent:${agent}` } : {}),
    text: by ? `${by}: ${text}` : text,
    msg: by
      ? { key: `${p.title}Agent`, vars: { name: by, ...p.fields } }
      : { key: p.title, vars: p.fields },
    ...(p.link ? { link: p.link } : {}),
    ...(p.dedupe ? { dedupe: by ? `agent:${by}:${p.dedupe}` : p.dedupe } : {}),
  });
}
