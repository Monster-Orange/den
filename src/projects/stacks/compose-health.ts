import { execFile } from "child_process";
import type { RawManifest } from "../../shared/types/index.js";
import { manifestStackName } from "./config.js";
import { composeHealthCmd } from "./manifest-commands.js";
import { projectName } from "./render.js";
import { judgeStackRows, type ComposeRow } from "./stack-rows.js";
import { resolveStackWorkspaces } from "./status.js";
import { stacksOf, upServiceNames } from "./targets.js";

export { judgeStackRows, type ComposeRow };

export interface ComposeHealthTarget {
  project: string;
  service?: string;
  expected?: string[];
  cmd: string;
}

export interface ComposeVerdict {
  ok: boolean | null;
  detail: string;
  pending?: boolean;
}

export function composeHealthTarget(
  manifest: RawManifest,
  subsystem: string,
  repoName: string,
  workspace: string,
): ComposeHealthTarget | null {
  const cmd = composeHealthCmd(manifest, subsystem, repoName, workspace);
  if (!cmd) return null;
  const project = projectName(
    manifestStackName(manifest, repoName),
    resolveStackWorkspaces(workspace).stackWorkspace,
  );
  const service = cmd.includes(" --service ") ? subsystem : undefined;
  if (service) return { project, service, cmd };
  const name = manifestStackName(manifest, repoName);
  const stack = stacksOf(workspace).find((s) => s.name === name);
  const expected = stack ? upServiceNames(stack) : [];
  return { project, ...(expected.length ? { expected } : {}), cmd };
}

export const COMPOSE_LISTING_TIMEOUT_MS = 5_000;

export type ComposeListing =
  | { rows: ComposeRow[] }
  | { error: string; pending?: boolean };
type Listing = ComposeListing;

let inFlight: Promise<Listing> | null = null;

export function composeListing(): Promise<Listing> {
  return (inFlight ??= listOnce().finally(() => {
    inFlight = null;
  }));
}

function listOnce(): Promise<Listing> {
  return new Promise((done) => {
    const guard = setTimeout(
      () =>
        resolve({
          error: `docker gave no answer within ${COMPOSE_LISTING_TIMEOUT_MS / 1000}s`,
          pending: true,
        }),
      COMPOSE_LISTING_TIMEOUT_MS + 500,
    );
    let settled = false;
    const resolve = (l: Listing): void => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      done(l);
    };
    execFile(
      "docker",
      [
        "ps",
        "-a",
        "--format",
        '{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.service"}}\t{{.State}}\t{{.Status}}\t{{.Names}}',
      ],
      {
        encoding: "utf-8",
        timeout: COMPOSE_LISTING_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const killed = (err as { killed?: boolean }).killed === true;
          return resolve(
            killed
              ? {
                  error: `docker gave no answer within ${COMPOSE_LISTING_TIMEOUT_MS / 1000}s`,
                  pending: true,
                }
              : {
                  error:
                    String(stderr || err.message).trim() || "docker ps failed",
                },
          );
        }
        const rows = stdout
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const [
              project = "",
              service = "",
              state = "",
              status = "",
              name = "",
            ] = line.split("\t");
            return { project, service, state, status, name };
          });
        resolve({ rows });
      },
    );
  });
}

export function unknownListingVerdict(listing: {
  error: string;
  pending?: boolean;
}): ComposeVerdict {
  return {
    ok: null,
    detail: `container state unknown: ${listing.error}`,
    ...(listing.pending ? { pending: true } : {}),
  };
}

export async function composeHealth(
  target: ComposeHealthTarget,
): Promise<ComposeVerdict> {
  const listing = await composeListing();
  if ("error" in listing) return unknownListingVerdict(listing);
  return judgeStackRows(
    listing.rows,
    target.project,
    target.service,
    target.expected,
  );
}

export type ContainerHealthTarget =
  | { project: string; service: string; container_name?: undefined }
  | { container_name: string; project?: undefined; service?: undefined };

export function containerCheckLabel(t: ContainerHealthTarget): string {
  return `container ${containerTargetName(t)}`;
}

function containerTargetName(t: ContainerHealthTarget): string {
  return t.container_name ?? `${t.project}/${t.service}`;
}

function matchesTarget(r: ComposeRow, t: ContainerHealthTarget): boolean {
  if (t.container_name)
    return (r.name ?? "")
      .split(",")
      .map((n) => n.trim().replace(/^\//, ""))
      .includes(t.container_name);
  return r.project === t.project && r.service === t.service;
}

function rowVerdict(r: ComposeRow): ComposeVerdict & { rank: number } {
  const what = `${r.name || `${r.project}/${r.service}`}\t${r.state}\t${r.status}`;
  if (r.state !== "running") return { ok: false, detail: what, rank: 4 };
  if (/\(unhealthy\)/.test(r.status))
    return { ok: false, detail: what, rank: 3 };
  if (/\(health: starting\)/.test(r.status))
    return { ok: null, detail: what, rank: 2 };
  if (/\(healthy\)/.test(r.status)) return { ok: true, detail: what, rank: 0 };
  return { ok: true, detail: what, rank: 1 };
}

export function judgeContainerListing(
  listing: ComposeListing,
  target: ContainerHealthTarget,
): ComposeVerdict {
  if ("error" in listing) return unknownListingVerdict(listing);
  const best = listing.rows
    .filter((r) => matchesTarget(r, target))
    .map(rowVerdict)
    .sort((a, b) => a.rank - b.rank)[0];
  if (!best)
    return {
      ok: false,
      detail: `${containerTargetName(target)}: no container`,
    };
  return { ok: best.ok, detail: best.detail };
}

export async function containerHealth(
  target: ContainerHealthTarget,
): Promise<ComposeVerdict> {
  return judgeContainerListing(await composeListing(), target);
}
