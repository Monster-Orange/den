import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "./records.js";

export type OnDue = "auto" | "ask" | "off";

export interface RotateValues {
  after_compactions?: number | "never";
  on_due?: OnDue;
  on_pr_merged?: boolean;
  after_context_tokens?: number | "never";
  daily_hour?: number | "off";
  relaunch_gap_minutes?: number;
}

export type RotateKey = keyof RotateValues;
export const ROTATE_KEYS: readonly RotateKey[] = [
  "after_compactions",
  "on_due",
  "on_pr_merged",
  "after_context_tokens",
  "daily_hour",
  "relaunch_gap_minutes",
];

export const OVERRIDE_SCOPES = [
  "agent",
  "persona-workspace",
  "persona",
  "workspace",
  "service",
] as const;
export type OverrideScope = (typeof OVERRIDE_SCOPES)[number];
export type RotateScope = OverrideScope | "install" | "org" | "default";

export const ROTATE_DEFAULTS: Required<RotateValues> = {
  after_compactions: 3,
  on_due: "auto",
  on_pr_merged: false,
  after_context_tokens: 150000,
  daily_hour: "off",
  relaunch_gap_minutes: 30,
};

export interface RotateFile {
  install?: RotateValues;
  overrides?: Partial<Record<OverrideScope, Record<string, RotateValues>>>;
}

export interface RotateSubject {
  agent: string;
  persona: string;
  workspace: string;
  service?: string;
  standing?: boolean;
}

export interface RotateSource {
  scope: RotateScope;
  target?: string;
}

export interface EffectiveRotate {
  afterCompactions: number;
  onDue: OnDue;
  onPrMerged: boolean;
  afterContextTokens: number;
  dailyHour: number;
  relaunchGapMinutes: number;
  source: Record<RotateKey, RotateSource>;
}

export interface OrgRotate extends RotateValues {
  standing?: boolean;
}

export const rotateFilePath = (stateDir: string) =>
  path.join(stateDir, "agent-rotation.json");

export function checkRotateValue(key: string, v: unknown): string | null {
  if (key === "after_compactions")
    return v === "never" ||
      (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 100)
      ? null
      : `after_compactions: a whole number from 1 to 100, or never (got ${JSON.stringify(v)})`;
  if (key === "on_due")
    return v === "auto" || v === "ask" || v === "off"
      ? null
      : `on_due: auto, ask or off (got ${JSON.stringify(v)})`;
  if (key === "on_pr_merged")
    return typeof v === "boolean"
      ? null
      : `on_pr_merged: true or false (got ${JSON.stringify(v)})`;
  if (key === "after_context_tokens")
    return v === "never" ||
      (typeof v === "number" &&
        Number.isInteger(v) &&
        v >= 20000 &&
        v <= 2000000)
      ? null
      : `after_context_tokens: a whole number from 20000 to 2000000, or never (got ${JSON.stringify(v)})`;
  if (key === "daily_hour")
    return v === "off" ||
      (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23)
      ? null
      : `daily_hour: an hour from 0 to 23, or off (got ${JSON.stringify(v)})`;
  if (key === "relaunch_gap_minutes")
    return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1440
      ? null
      : `relaunch_gap_minutes: a whole number of minutes from 1 to 1440 (got ${JSON.stringify(v)})`;
  return `${key}: unknown key (takes ${ROTATE_KEYS.join(", ")})`;
}

export function parseRotateValue(key: string, raw: string): unknown {
  if (key === "after_compactions")
    return raw === "never" || raw === "0"
      ? "never"
      : /^\d+$/.test(raw)
        ? Number(raw)
        : raw;
  if (key === "after_context_tokens")
    return raw === "never" || raw === "0"
      ? "never"
      : /^\d+$/.test(raw)
        ? Number(raw)
        : raw;
  if (key === "daily_hour" || key === "relaunch_gap_minutes")
    return /^\d+$/.test(raw) ? Number(raw) : raw;
  if (key === "on_pr_merged")
    return raw === "true" ? true : raw === "false" ? false : raw;
  return raw;
}

function cleanValues(v: unknown): RotateValues {
  const out: RotateValues = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const k of ROTATE_KEYS) {
    const x = (v as Record<string, unknown>)[k];
    if (x !== undefined && checkRotateValue(k, x) === null)
      (out as Record<string, unknown>)[k] = x;
  }
  return out;
}

export function readRotateFile(stateDir: string): RotateFile {
  let v: unknown;
  try {
    v = JSON.parse(fs.readFileSync(rotateFilePath(stateDir), "utf-8"));
  } catch {
    return {};
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const out: RotateFile = {};
  const inst = cleanValues(o.install);
  if (Object.keys(inst).length) out.install = inst;
  if (o.overrides && typeof o.overrides === "object") {
    const ov: RotateFile["overrides"] = {};
    for (const scope of OVERRIDE_SCOPES) {
      const byTarget = (o.overrides as Record<string, unknown>)[scope];
      if (!byTarget || typeof byTarget !== "object") continue;
      for (const [target, vals] of Object.entries(byTarget)) {
        const c = cleanValues(vals);
        if (Object.keys(c).length) (ov[scope] ??= {})[target] = c;
      }
    }
    if (Object.keys(ov).length) out.overrides = ov;
  }
  return out;
}

export function writeRotateFile(stateDir: string, f: RotateFile): void {
  fs.mkdirSync(path.dirname(rotateFilePath(stateDir)), {
    recursive: true,
    mode: 0o700,
  });
  writePrivate(rotateFilePath(stateDir), JSON.stringify(f, null, 2) + "\n");
}

export function setRotateValue(
  stateDir: string,
  scope: OverrideScope | "install",
  target: string | undefined,
  key: string,
  value: unknown,
): RotateFile {
  if (value !== undefined) {
    const bad = checkRotateValue(key, value);
    if (bad) throw new Error(bad);
  } else if (!(ROTATE_KEYS as readonly string[]).includes(key))
    throw new Error(checkRotateValue(key, undefined)!);
  if (scope !== "install" && !target)
    throw new Error(`a ${scope} override needs the ${scope} it is for`);
  const f = readRotateFile(stateDir);
  const k = key as RotateKey;
  const apply = (vals: RotateValues | undefined): RotateValues => {
    const next: RotateValues = { ...(vals ?? {}) };
    if (value === undefined) delete next[k];
    else (next as Record<string, unknown>)[k] = value;
    return next;
  };
  if (scope === "install") {
    const next = apply(f.install);
    if (Object.keys(next).length) f.install = next;
    else delete f.install;
  } else {
    const ov = (f.overrides ??= {});
    const byTarget = (ov[scope] ??= {});
    const next = apply(byTarget[target!]);
    if (Object.keys(next).length) byTarget[target!] = next;
    else delete byTarget[target!];
    if (!Object.keys(byTarget).length) delete ov[scope];
    if (!Object.keys(ov).length) delete f.overrides;
  }
  writeRotateFile(stateDir, f);
  return f;
}

export function targetFor(
  scope: OverrideScope,
  s: RotateSubject,
): string | undefined {
  switch (scope) {
    case "agent":
      return s.agent;
    case "persona-workspace":
      return `${s.persona}@${s.workspace}`;
    case "persona":
      return s.persona;
    case "workspace":
      return s.workspace;
    case "service":
      return s.service;
  }
}

export function resolveRotate(
  s: RotateSubject,
  file: RotateFile,
  org: OrgRotate | undefined,
): EffectiveRotate {
  const layers: { source: RotateSource; values: RotateValues }[] = [];
  for (const scope of OVERRIDE_SCOPES) {
    const target = targetFor(scope, s);
    const values = target ? file.overrides?.[scope]?.[target] : undefined;
    if (values) layers.push({ source: { scope, target }, values });
  }
  if (file.install)
    layers.push({ source: { scope: "install" }, values: file.install });
  if (org) {
    const values: RotateValues = { ...org };
    delete (values as OrgRotate).standing;
    if (org.standing === false && s.standing)
      values.after_compactions = "never";
    layers.push({ source: { scope: "org" }, values });
  }
  const pick = <K extends RotateKey>(k: K) => {
    for (const l of layers)
      if (l.values[k] !== undefined)
        return {
          v: l.values[k] as Required<RotateValues>[K],
          source: l.source,
        };
    return {
      v: ROTATE_DEFAULTS[k],
      source: { scope: "default" } as RotateSource,
    };
  };
  const a = pick("after_compactions");
  const o = pick("on_due");
  const p = pick("on_pr_merged");
  const c = pick("after_context_tokens");
  const d = pick("daily_hour");
  const gap = pick("relaunch_gap_minutes");
  const stands = s.standing === true;
  return {
    afterContextTokens: stands && c.v !== "never" ? c.v : 0,
    dailyHour: stands && d.v !== "off" ? d.v : -1,
    afterCompactions: a.v === "never" ? 0 : a.v,
    onDue: o.v,
    onPrMerged: p.v,
    relaunchGapMinutes: gap.v,
    source: {
      after_compactions: a.source,
      on_due: o.source,
      on_pr_merged: p.source,
      after_context_tokens: c.source,
      daily_hour: d.source,
      relaunch_gap_minutes: gap.source,
    },
  };
}

export function sourceText(src: RotateSource): string {
  switch (src.scope) {
    case "default":
      return "default";
    case "install":
      return "this install";
    case "org":
      return "org config";
    case "persona-workspace":
      return `persona ${src.target!.replace("@", " in ")}`;
    default:
      return `${src.scope} ${src.target}`;
  }
}

export function sourceTexts(
  source: Record<RotateKey, RotateSource>,
): Record<RotateKey, string> {
  return Object.fromEntries(
    ROTATE_KEYS.map((k) => [k, sourceText(source[k])]),
  ) as Record<RotateKey, string>;
}
