import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";
import type { ReleaseStep } from "./stuck.js";

export const TOLD_FILE = "coach-told.json";
const KEPT = 100;

export async function tellOnce(
  stateDir: string,
  due: readonly ReleaseStep[],
  tell: (repo: string, text: string) => Promise<boolean>,
): Promise<void> {
  const file = path.join(stateDir, TOLD_FILE);
  let told: string[] = [];
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown;
    if (Array.isArray(v)) told = v.filter((x) => typeof x === "string");
  } catch {
    told = [];
  }
  for (const s of due) {
    if (s.code !== "bed_pass_no_promote" && s.code !== "promote_refused")
      continue;
    const key = `${s.code}:${s.id}:${s.since}`;
    if (!s.repo || told.includes(key)) continue;
    const why = s.refused
      ? ` step=${s.refused.step} code=${s.refused.code}`
      : "";
    const text = `Den: release ${s.code} ${s.id} in ${s.repo}${why}. ${s.line}`;
    if (await tell(s.repo, text).catch(() => false)) told.push(key);
  }
  writePrivate(file, JSON.stringify(told.slice(-KEPT)));
}
