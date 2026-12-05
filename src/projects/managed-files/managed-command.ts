import { product } from "../../shared/product.js";
import { backfill, type RepoRow } from "./managed-files.js";
import {
  MANAGED_IDLE_DAYS,
  MANAGED_PAUSE_MS,
  cliDeps,
  projectRepoList,
} from "./managed-run.js";

export const MANAGED_HELP = () =>
  `${product().cli} repo managed backfill [--json]`;

export function renderRows(rows: readonly RepoRow[]): string[] {
  const w = Math.max(4, ...rows.map((r) => r.repo.length));
  return [
    `${"repo".padEnd(w)}  result`,
    ...rows.map(
      (r) =>
        `${r.repo.padEnd(w)}  ${r.code}${r.pr ? ` PR ${r.pr}` : ""}${r.base ? ` -> ${r.base}` : ""}${r.error ? `: ${r.error}` : ""}`,
    ),
  ];
}

export async function cmdRepoManaged(argv: string[]): Promise<number> {
  const [sub, ...rest] = argv;
  const json = rest.includes("--json");
  if (sub !== "backfill") {
    console.error(`✗ repo managed: use ${MANAGED_HELP()}`);
    return 2;
  }
  const list = projectRepoList();
  const deps = cliDeps();
  const repos = [...new Set(list.map((r) => r.repo))];
  const rows = await backfill(repos, deps, {
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    pauseMs: MANAGED_PAUSE_MS,
    idleDays: MANAGED_IDLE_DAYS,
  });
  if (json) console.log(JSON.stringify({ ok: true, rows }, null, 2));
  else for (const l of renderRows(rows)) console.log(l);
  return rows.some((r) => r.code === "error") ? 1 : 0;
}
