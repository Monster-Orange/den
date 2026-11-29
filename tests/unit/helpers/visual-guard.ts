import type { Browser } from "@playwright/test";
import * as path from "path";
import {
  envMismatch,
  readVisualEnv,
  visualEnvOf,
} from "../../../src/shared/gates/visual.js";

const ROOT = path.resolve(__dirname, "..", "..", "..");

export async function visualOff(
  browser: Browser,
  record: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const want = readVisualEnv(path.join(ROOT, record));
  const why =
    typeof want === "string"
      ? want
      : envMismatch(want, await visualEnvOf(browser));
  if (!why) return "";
  const said =
    typeof want === "string" ? why : `this browser ${why} (${record})`;
  if (env.DEN_VISUAL_JOB === "1")
    throw new Error(`visual job: the references can't be compared: ${said}`);
  console.log(`visual references: skipped, ${said}`);
  return said;
}
