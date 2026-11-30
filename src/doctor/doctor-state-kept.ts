import * as path from "path";
import { getStateDir } from "../shared/paths.js";
import { BACKUP_DIR, KEEP_PER_FILE, readKept } from "../shared/state-backup.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export const KEPT_DAYS = 30;
export const oneCheck = (check: OnboardCheck) => ({ check, checks: [check] });
export function stateKeptLines(
  title: string,
  stateDir: () => string = getStateDir,
  now: () => number = Date.now,
): { lines: string[]; check?: OnboardCheck; checks: OnboardCheck[] } {
  let dir: string;
  try {
    dir = stateDir();
  } catch {
    return { lines: [], checks: [] };
  }
  const since = now() - KEPT_DAYS * 24 * 3600_000;
  const recent = readKept(dir).filter((k) => Date.parse(k.at) >= since);
  if (!recent.length) return { lines: [], checks: [] };
  const files = [...new Set(recent.map((k) => k.file))];
  const detail = `${title} couldn't read ${files.length === 1 ? "a state file" : `${files.length} state files`} and kept ${recent.length === 1 ? "a copy" : "copies"} in ${path.join(dir, BACKUP_DIR)} (the newest ${KEEP_PER_FILE} per file): ${files.join(", ")}. Each started fresh; to put one back, stop ${title} and copy it over the file`;
  const check: OnboardCheck = { id: "state_kept", status: "warn", detail };
  return {
    lines: [
      "",
      `${title} doctor: State files`,
      "",
      `  state files  ⚠  ${detail}`,
    ],
    check,
    checks: [check],
  };
}
