import { HUB_SLUG_RE } from "../shared/agents/hub-personas.js";
import { hubCall, HubCallError } from "./hub.js";
import { hubSlugOf, type CopySource } from "./hub-persona-pane.js";
import { instructionsOf, PERSONAS_PATH } from "./hub-personas.js";

export type CopyAction = "copy" | "skip_match" | "rename";

export interface CopyPlanItem {
  id: string;
  action: CopyAction;
  slug: string;
  name: string;
}

interface Taken {
  slug: string;
  name: string;
  body: () => Promise<string | null>;
}

const NAME_MAX = 80;
const SLUG_MAX = 56;
const MAX_TRIES = 20;

const cut = (v: string, max: number) => [...v].slice(0, max).join("");

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

async function takenInHub(
  hub: { url: string; token: string },
  opts: { fetch?: typeof fetch; timeoutMs?: number },
): Promise<Taken[]> {
  const base = hub.url.replace(/\/+$/, "");
  const get = (path: string) =>
    hubCall(
      `${base}${path}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${hub.token}`,
          Accept: "application/json",
        },
      },
      opts,
    );
  const listed = (await get(PERSONAS_PATH)).personas;
  if (!Array.isArray(listed))
    throw new HubCallError("unreachable", "no persona list");
  return listed.flatMap((v) => {
    const r = (v ?? {}) as Record<string, unknown>;
    const slug = r.slug;
    if (typeof slug !== "string" || !HUB_SLUG_RE.test(slug)) return [];
    let read: Promise<string | null> | undefined;
    return [
      {
        slug,
        name: typeof r.name === "string" ? r.name : slug,
        body: () =>
          (read ??= get(`${PERSONAS_PATH}/${slug}`).then(
            (one) =>
              typeof one.body === "string" ? instructionsOf(one.body) : null,
            (e) => {
              if (e instanceof HubCallError && e.status === 404) return null;
              throw e;
            },
          )),
      },
    ];
  });
}

function renamed(id: string, name: string, from: string, n: number) {
  const count = n > 1 ? ` ${n}` : "";
  const suffix = ` (from ${cut(from, 40)})${count}`;
  const tail = `-from-${hubSlugOf(from).slice(0, 20)}${n > 1 ? `-${n}` : ""}`;
  return {
    name: `${cut(name, NAME_MAX - [...suffix].length)}${suffix}`,
    slug: `${hubSlugOf(id)
      .slice(0, SLUG_MAX - tail.length)
      .replace(/-+$/, "")}${tail}`,
  };
}

export async function planCopyAll(
  sources: readonly CopySource[],
  hub: { url: string; token: string },
  from: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<CopyPlanItem[]> {
  const taken = await takenInHub(hub, opts);
  const plan: CopyPlanItem[] = [];
  for (const p of sources) {
    const text = instructionsOf(p.prompt);
    const own = {
      slug: hubSlugOf(p.id),
      name: cut(p.displayName || p.id, NAME_MAX),
    };
    let to = own;
    let action: CopyAction | null = null;
    for (let n = 0; action === null && n <= MAX_TRIES; n++) {
      if (n > 0) to = renamed(p.id, own.name, from, n);
      const clashes = taken.filter(
        (t) => t.slug === to.slug || same(t.name, to.name),
      );
      let matches = false;
      for (const t of clashes)
        if ((await t.body()) === text) {
          matches = true;
          break;
        }
      if (matches) action = "skip_match";
      else if (!clashes.length) action = n ? "rename" : "copy";
    }
    action ??= "rename";
    plan.push({ id: p.id, action, ...to });
    if (action !== "skip_match")
      taken.push({ ...to, body: () => Promise.resolve(text) });
  }
  return plan;
}
