import { product } from "../shared/product.js";
import { getDistRoot } from "../shared/paths.js";
import { readBrand } from "../shared/brand.js";
import { readLocalReadsNeedProof } from "../sign-in/local-reads.js";
import { sessionHostLines } from "./doctor-signin-host.js";
import { containerRuntimeOnPath } from "../projects/environment-manager/restore-on-boot.js";
import type { OnboardCheck } from "./doctor-onboard.js";

const SETTINGS_LINK = "/settings#access.local_reads_need_proof";

export function localReadsLines(
  on: boolean,
  runtime: boolean,
  title: string,
): { lines: string[]; checks: OnboardCheck[] } {
  if (!runtime) return { lines: [], checks: [] };
  const detail = on
    ? "reading from this machine needs sign-in"
    : `containers on this machine can read ${title}'s pages without signing in. To stop that, turn on "Reading from this machine needs sign-in" (web.local_reads_need_proof): ${SETTINGS_LINK}`;
  return {
    lines: [
      "",
      `${title} doctor: Containers`,
      "",
      `  local reads  ${on ? "✓" : "ℹ"}  ${detail}`,
    ],
    checks: [
      {
        id: "local_reads",
        status: "ok",
        detail,
        code: on ? "local_reads_need_proof" : "local_reads_open",
        ...(on ? {} : { settings: SETTINGS_LINK }),
      },
    ],
  };
}

export async function signInLines(
  ...host: Parameters<typeof sessionHostLines>
): Promise<{ lines: string[]; checks: OnboardCheck[] }> {
  let on = false;
  try {
    on = readLocalReadsNeedProof(getDistRoot(), product().configFile);
  } catch {
    on = false;
  }
  const own = sessionHostLines(...host);
  const reads = localReadsLines(
    on,
    await containerRuntimeOnPath(),
    readBrand().name,
  );
  return {
    lines: [...own.lines, ...reads.lines],
    checks: [own.check, ...reads.checks],
  };
}
