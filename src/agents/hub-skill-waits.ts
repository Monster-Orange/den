import {
  allowHubSkill,
  hubSkillGrant,
  hubSkillId,
  readHubSkills,
  type HubSkill,
} from "../shared/agents/hub-skills-store.js";
import {
  line as rl,
  reviewLines as review,
  type ReviewLine,
} from "../approvals/review-lines.js";
import { carriesCode, uncoveredFiles, withheld } from "./hub-skill-delivery.js";
import type { AgentsResolved } from "./agent-ops.js";
import type { HeldOpCheck } from "./held-ops-cli.js";

export interface HubSkillWait {
  id: string;
  name: string;
  version: number;
  on: number | null;
  kind: "allow" | "hub" | "uncovered" | "unreadable";
  file?: string;
  more?: number;
  code: boolean;
  changed: string[];
  added: string[];
  url: string | null;
}

function waitOf(
  stateDir: string,
  next: HubSkill,
  now: HubSkill | undefined,
  allow: boolean,
): HubSkillWait {
  const held = allow ? undefined : withheld(stateDir, next);
  const had = new Map(now?.files.map((f) => [f.path, f.sha256]));
  return {
    id: hubSkillId(next),
    name: next.name,
    version: next.version,
    on: now ? now.version : null,
    kind: allow ? "allow" : held?.why === "code" || !held ? "hub" : held.why,
    ...(held?.file
      ? { file: held.file, more: uncoveredFiles(next).length - 1 }
      : {}),
    code: carriesCode(next) || held?.why === "code",
    changed: next.files
      .filter((f) => had.has(f.path) && had.get(f.path) !== f.sha256)
      .map((f) => f.path),
    added: next.files.filter((f) => !had.has(f.path)).map((f) => f.path),
    url: next.url ?? null,
  };
}

export function hubSkillWaits(stateDir: string): HubSkillWait[] {
  const { skills, waiting = [] } = readHubSkills(stateDir);
  const inUse = new Map(
    skills.filter((s) => !withheld(stateDir, s)).map((s) => [hubSkillId(s), s]),
  );
  const listed = new Set(waiting.map(hubSkillId));
  const unapproved = skills.filter(
    (s) => !listed.has(hubSkillId(s)) && !inUse.has(hubSkillId(s)),
  );
  return [
    ...waiting.map((s) =>
      waitOf(stateDir, s, inUse.get(hubSkillId(s)), !s.blocked),
    ),
    ...unapproved.map((s) => waitOf(stateDir, s, undefined, false)),
  ].sort((a, b) => a.name.localeCompare(b.name));
}

export interface HubSkillAllowArgs {
  id: string;
  grant: string;
}

export type HubSkillRefusal =
  | "person_only"
  | "nothing_to_allow"
  | "skill_changed";

type Refused = { ok: false; error: string; code: HubSkillRefusal };

const no = (code: HubSkillRefusal, error: string): Refused => ({
  ok: false,
  code,
  error,
});

function filesLine(w: HubSkillWait): ReviewLine[] {
  const changed = w.changed.join(", ");
  const added = w.added.join(", ");
  return [
    ...(changed
      ? [
          rl(`Changed ${changed}.`, "ap.det.hub_skill_allow.changed", {
            files: changed,
          }),
        ]
      : []),
    ...(added
      ? [
          rl(`Added ${added}.`, "ap.det.hub_skill_allow.added", {
            files: added,
          }),
        ]
      : []),
  ];
}

export function checkHubSkillAllow(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<HubSkillAllowArgs> | Refused {
  if (who.agent)
    return no(
      "person_only",
      "Only a person allows a new skill version, in Den.",
    );
  const id = typeof raw.id === "string" ? raw.id : "";
  const next = readHubSkills(d.stateDir()).waiting?.find(
    (s) => hubSkillId(s) === id && !s.blocked,
  );
  const w = hubSkillWaits(d.stateDir()).find(
    (x) => x.id === id && x.kind === "allow",
  );
  if (!next || !w) return no("nothing_to_allow", `${id} does not wait`);
  const name = w.name;
  const version = String(w.version);
  const on = w.on === null ? "" : String(w.on);
  return {
    ok: true,
    personOnly: true,
    summary: w.code
      ? `${name} v${version} adds code`
      : `${name} v${version} has new text`,
    params: { name, version, ...(w.code ? {} : { newText: "1" }) },
    ...review([
      ...filesLine(w),
      ...(w.url?.startsWith("https://")
        ? [
            rl("See the changes on Hub ↗", "ap.det.hub_skill_allow.changes", {
              hub: w.url,
            }),
          ]
        : []),
      w.code
        ? rl(
            "An Owner or Admin approved this code on Hub. Agents can run it when they use the skill.",
            "ap.det.hub_skill_allow.code",
          )
        : rl(
            "Only the text changes. It carries no code and asks for no new permission.",
            "ap.det.hub_skill_allow.text",
          ),
      on
        ? rl(
            `Until you allow it, agents use v${on}. Once allowed, each agent takes v${version} at its next start.`,
            "ap.det.hub_skill_allow.until",
            { on, version },
          )
        : rl(
            `Once allowed, each agent takes v${version} at its next start.`,
            "ap.det.hub_skill_allow.then",
            { version },
          ),
      rl("Asked on this Den only.", "ap.det.hub_skill_allow.here"),
    ]),
    args: { id, grant: hubSkillGrant(next) },
  };
}

export async function runHubSkillAllow(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<{ ok: true; id: string } | Refused> {
  const c = checkHubSkillAllow(d, args);
  if (!c.ok) return c as Refused;
  const { id } = c.args;
  if (!allowHubSkill(d.stateDir(), id, String(args.grant)))
    return no(
      "skill_changed",
      "Hub changed this skill since the request: nothing was allowed. Ask again.",
    );
  return { ok: true, id };
}
