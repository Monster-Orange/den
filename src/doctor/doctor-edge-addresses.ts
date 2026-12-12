import { inspectPortBindings } from "../edge/exposure.js";
import { hasEdgeBlock, readEdgeConfig } from "../edge/config.js";
import { edgeNames } from "../edge/render.js";
import { addressWord } from "../edge/address-words.js";
import { hostPort } from "../edge/publish-addresses.js";
import { cliLanguage } from "../edge/address-check.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export async function edgeAddressRow(
  container: string,
  bindings: (c: string) => Promise<unknown> = inspectPortBindings,
): Promise<{ lines: string[]; check?: OnboardCheck }> {
  const found = await bindings(container);
  if (!found || typeof found !== "object") return { lines: [] };
  const bound = Object.values(found as object).flatMap((list) =>
    Array.isArray(list)
      ? (list as { HostIp?: string; HostPort?: string }[])
      : [],
  );
  if (!bound.length) return { lines: [] };
  const addresses = [...new Set(bound.map((b) => b.HostIp || "0.0.0.0"))];
  const detail = addressWord(cliLanguage(), "doctor.published", {
    addresses: [
      ...new Set(
        bound.map((b) => hostPort(b.HostIp || "0.0.0.0", String(b.HostPort))),
      ),
    ].join(", "),
  });
  return {
    lines: [`  ${detail}`],
    check: { id: "edge:addresses", status: "ok", detail, addresses },
  };
}

export async function edgePublishedRows(): Promise<{
  lines: string[];
  checks: OnboardCheck[];
}> {
  try {
    if (!hasEdgeBlock()) return { lines: [], checks: [] };
    const row = await edgeAddressRow(edgeNames(readEdgeConfig().org).container);
    return { lines: row.lines, checks: row.check ? [row.check] : [] };
  } catch {
    return { lines: [], checks: [] };
  }
}
