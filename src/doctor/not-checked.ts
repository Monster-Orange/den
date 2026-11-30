import { product } from "../shared/product.js";
import type { Runs } from "../projects/manifest/placement.js";

export interface NotCheckedInput {
  env: string;
  runs: Runs | undefined;
  target?: { env?: string } | null;
  manifest?: boolean;
  conventional?: string | null;
}

export function notCheckedReason(o: NotCheckedInput): string {
  if (o.manifest === false)
    return `not checked: the repo has no ${product().manifestYml}`;
  if (o.runs === "remote") {
    const where = o.target?.env ?? o.env;
    return (
      `not checked: remote (runs in ${where}), and the manifest declares ` +
      `no health check or target.url for ${where}`
    );
  }
  if (o.runs === "none" || o.runs === undefined)
    return (
      `not checked: not deployed in ${o.env} (the manifest has no ` +
      `commands and no health check for ${o.env})`
    );
  return (
    `not checked: no health check in the manifest for ${o.env}` +
    (o.conventional ? `, and ${o.conventional} did not answer 2xx` : "")
  );
}
