import {
  HubCallError,
  hubGithubCoverage,
  readHubConfig,
  readHubToken,
  scrubToken,
} from "../hub.js";
import { readCoverage, type OrgCoverage } from "./hub-project-sync.js";

export async function githubCoverage(): Promise<
  { orgs: OrgCoverage[] } | { error: string } | null
> {
  const cfg = readHubConfig();
  if (!cfg) return null;
  const token = await readHubToken(cfg);
  if (!token) return null;
  try {
    return { orgs: readCoverage(await hubGithubCoverage(cfg.url, token)) };
  } catch (e) {
    return { error: coverageError(e, token) };
  }
}

export function coverageError(e: unknown, token: string): string {
  if (e instanceof HubCallError && e.status === 404)
    return "not available on this Hub yet";
  return scrubToken(String((e as Error)?.message ?? e), token);
}
