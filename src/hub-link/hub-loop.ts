export const HUB_DELIVERY_LOOP =
  "The Hub delivery loop (Den's default for projects connected to Hub):" +
  " work can start anywhere (a chat, an issue, a doc), and Hub connects it." +
  " Work that needs a person's agreement starts as a requirement doc in Hub." +
  " Link each doc to its issue in full form (owner/repo#number), and confirm the link is there." +
  " Submit the doc for review in Hub; feedback comes in Hub's threads, and you answer there." +
  " A build names its issue in the branch, the commits and the pull request; a build's status comes from git, so never set it by hand." +
  " Ask a person only for the critical parts; decide the rest yourself. A held action is always a person's decision." +
  " A Hub tool you need that is missing is a gap: say so, never skip the step.";

export const HUB_LOOP_EXTRA_MAX = 2000;

export interface ProjectHubLoop {
  on: boolean | null;
  extra: string;
}

export function projectHubLoop(cfg: unknown): ProjectHubLoop {
  const c = (cfg ?? {}) as Record<string, unknown>;
  const on =
    typeof c.hub_delivery_loop === "boolean" ? c.hub_delivery_loop : null;
  const x = c.hub_delivery_loop_extra;
  const extra =
    typeof x === "string" ? x.trim().slice(0, HUB_LOOP_EXTRA_MAX) : "";
  return { on, extra };
}

export const hubLoopOn = (install: boolean, project: ProjectHubLoop): boolean =>
  project.on ?? install;

export function hubLoopPrompt(
  install: boolean,
  project: ProjectHubLoop,
): string {
  if (!hubLoopOn(install, project)) return "";
  return project.extra
    ? `${HUB_DELIVERY_LOOP}\n\nThis project adds: ${project.extra}`
    : HUB_DELIVERY_LOOP;
}

export function patchProjectHubLoop(
  cfg: Record<string, unknown>,
  body: { hub_delivery_loop?: unknown; hub_delivery_loop_extra?: unknown },
): { ok: true } | { ok: false; error: string } {
  const on = body.hub_delivery_loop;
  if (on !== undefined && on !== null && typeof on !== "boolean")
    return {
      ok: false,
      error: "hub_delivery_loop must be true, false or null",
    };
  const x = body.hub_delivery_loop_extra;
  if (x !== undefined && x !== null && typeof x !== "string")
    return { ok: false, error: "hub_delivery_loop_extra must be text or null" };
  if (typeof x === "string" && x.trim().length > HUB_LOOP_EXTRA_MAX)
    return {
      ok: false,
      error: `hub_delivery_loop_extra is at most ${HUB_LOOP_EXTRA_MAX} characters`,
    };
  if (on === null) delete cfg.hub_delivery_loop;
  else if (on !== undefined) cfg.hub_delivery_loop = on;
  if (x === null || (typeof x === "string" && !x.trim()))
    delete cfg.hub_delivery_loop_extra;
  else if (typeof x === "string") cfg.hub_delivery_loop_extra = x.trim();
  return { ok: true };
}

export function patchHubDeliveryLoop(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && typeof v !== "boolean")
    return {
      ok: false,
      error: "hub_delivery_loop must be true, false or null",
    };
  const hub = { ...((user.hub as Record<string, unknown> | undefined) ?? {}) };
  if (v === null || v === true) delete hub.delivery_loop;
  else hub.delivery_loop = v;
  if (Object.keys(hub).length) user.hub = hub;
  else delete user.hub;
  return { ok: true };
}

export function patchHubSkills(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && typeof v !== "boolean")
    return { ok: false, error: "hub_skills must be true, false or null" };
  const hub = { ...((user.hub as Record<string, unknown> | undefined) ?? {}) };
  if (v === false) hub.skills = false;
  else delete hub.skills;
  if (Object.keys(hub).length) user.hub = hub;
  else delete user.hub;
  return { ok: true };
}

export type NewTextVersions = "auto" | "ask";

export const newTextVersionsMode = (user: unknown): NewTextVersions =>
  (user as { hub?: { new_text_versions?: unknown } } | null)?.hub
    ?.new_text_versions === "ask"
    ? "ask"
    : "auto";

export function patchHubNewTextVersions(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && v !== "auto" && v !== "ask")
    return {
      ok: false,
      error: "hub.new_text_versions must be auto or ask",
    };
  const hub = { ...((user.hub as Record<string, unknown> | undefined) ?? {}) };
  if (v === "ask") hub.new_text_versions = "ask";
  else delete hub.new_text_versions;
  if (Object.keys(hub).length) user.hub = hub;
  else delete user.hub;
  return { ok: true };
}

export const skillsFromHubOn = (user: unknown): boolean =>
  (user as { hub?: { skills?: unknown } } | null)?.hub?.skills !== false;

export const HUB_QUEUE_DAYS = { min: 1, max: 365, def: 7 };

const queueDaysOk = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= HUB_QUEUE_DAYS.min &&
  v <= HUB_QUEUE_DAYS.max;

export function deliveryMaxQueueDays(user: unknown): number {
  const v = (user as { hub?: { delivery_max_queue_days?: unknown } } | null)
    ?.hub?.delivery_max_queue_days;
  return queueDaysOk(v) ? v : HUB_QUEUE_DAYS.def;
}

export function patchHubDeliveryMaxQueueDays(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !queueDaysOk(v))
    return {
      ok: false,
      error: `hub.delivery_max_queue_days must be a whole number of days, ${HUB_QUEUE_DAYS.min} to ${HUB_QUEUE_DAYS.max}`,
    };
  const hub = { ...((user.hub as Record<string, unknown> | undefined) ?? {}) };
  if (v === null) delete hub.delivery_max_queue_days;
  else hub.delivery_max_queue_days = v;
  if (Object.keys(hub).length) user.hub = hub;
  else delete user.hub;
  return { ok: true };
}

export function patchHubDeliveryPrefs(
  user: object,
  body: {
    hub_delivery_loop?: unknown;
    hub_delivery_max_queue_days?: unknown;
    hub_skills?: unknown;
    hub_new_text_versions?: unknown;
  },
): { ok: true } | { ok: false; error: string } {
  const u = user as Record<string, unknown>;
  if (body.hub_new_text_versions !== undefined) {
    const r = patchHubNewTextVersions(u, body.hub_new_text_versions);
    if (!r.ok) return r;
  }
  if (body.hub_delivery_loop !== undefined) {
    const r = patchHubDeliveryLoop(u, body.hub_delivery_loop);
    if (!r.ok) return r;
  }
  if (body.hub_skills !== undefined) {
    const r = patchHubSkills(u, body.hub_skills);
    if (!r.ok) return r;
  }
  if (body.hub_delivery_max_queue_days === undefined) return { ok: true };
  return patchHubDeliveryMaxQueueDays(u, body.hub_delivery_max_queue_days);
}

export function hubDeliveryData(user: object): {
  hub_delivery_loop: boolean;
  hub_delivery_max_queue_days: number;
  hub_skills: boolean;
  hub_new_text_versions: NewTextVersions;
} {
  const hub = (user as { hub?: { delivery_loop?: unknown } }).hub;
  return {
    hub_delivery_loop: hub?.delivery_loop !== false,
    hub_delivery_max_queue_days: deliveryMaxQueueDays(user),
    hub_skills: skillsFromHubOn(user),
    hub_new_text_versions: newTextVersionsMode(user),
  };
}

export const HUB_FIELD_KEYS = [
  { key: "hub.delivery_loop", patch: patchHubDeliveryLoop },
  { key: "hub.skills", patch: patchHubSkills },
  { key: "hub.new_text_versions", patch: patchHubNewTextVersions },
  { key: "hub.delivery_max_queue_days", patch: patchHubDeliveryMaxQueueDays },
];
