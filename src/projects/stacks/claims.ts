import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { brandSlug } from "../../shared/brand.js";
import { getDistRoot, getStateDir } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { adoptedMark, assertNotAdopted } from "../../edge/adopted-guard.js";
import { edgeDomains, routeHost } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { hostsIn, routerHosts } from "./edge-names.js";

export interface ClaimOwner {
  id: string;
  name: string;
  root: string;
  edgeMarker?: 1;
}

export interface RouteHeader extends ClaimOwner {
  stack: string;
  networks: string[];
}

export class StackClaimError extends Error {
  constructor(
    readonly code: "stack_claim.stack_taken" | "stack_claim.host_taken",
    readonly stack: string,
    readonly owner: ClaimOwner | null,
    readonly host?: string,
  ) {
    const who = owner
      ? `the ${owner.name} Den at ${owner.root}`
      : "the Den that runs this machine's edge";
    super(
      `stack ${stack}: ${host ? `host ${host}` : "the name"} belongs to ${who}. ` +
        `Rename the stack, or stop it there with \`${product().cli} stack down ${stack}\` (${code})`,
    );
  }
}

const HEADER = "# den-claim: ";

export function thisDen(): ClaimOwner {
  return {
    id: createHash("sha256").update(getStateDir()).digest("hex").slice(0, 16),
    name: brandSlug(),
    root: getDistRoot(),
    edgeMarker: 1,
  };
}

export function routeHeader(stack: string, networks: string[]): string {
  const header: RouteHeader = { ...thisDen(), stack, networks };
  return `${HEADER}${JSON.stringify(header)}\n`;
}

function readHeader(text: string): RouteHeader | null {
  const line = text.split("\n", 1)[0];
  if (!line.startsWith(HEADER)) return null;
  try {
    return JSON.parse(line.slice(HEADER.length)) as RouteHeader;
  } catch {
    return null;
  }
}

export function routeFiles(
  stateDir: string,
): { file: string; text: string; header: RouteHeader | null }[] {
  const dir = path.join(stateDir, "dynamic");
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return [];
  }
  return names.flatMap((f) => {
    const file = path.join(dir, f);
    try {
      const text = fs.readFileSync(file, "utf-8");
      return [{ file, text, header: readHeader(text) }];
    } catch {
      return [];
    }
  });
}

const claimsDir = (stateDir: string) => path.join(stateDir, "claims");

function claimFile(stateDir: string, stack: string): string {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(stack))
    throw new Error(`not a stack name: ${JSON.stringify(stack)}`);
  return path.join(claimsDir(stateDir), `${stack}.json`);
}

function readClaim(stateDir: string, stack: string): ClaimOwner | null {
  try {
    return JSON.parse(
      fs.readFileSync(claimFile(stateDir, stack), "utf-8"),
    ) as ClaimOwner;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export function stackHosts(
  edge: EdgeConfig,
  stack: string,
  routes: readonly string[],
): string[] {
  return edgeDomains(edge).flatMap((d) =>
    routes.map((r) => routeHost(`${r}.${stack}`, d).toLowerCase()),
  );
}

function hostOfStackRouter(stack: string, text: string): string | undefined {
  const prefix = `stack-${stack}-`;
  for (const { name, hosts } of routerHosts(text)) {
    if (!name.startsWith(prefix)) continue;
    const own = `${name.slice(prefix.length)}.${stack}.`.toLowerCase();
    const host = hosts.find((h) => h.startsWith(own));
    if (host) return host;
  }
  return undefined;
}

export function assertStackFree(
  edge: EdgeConfig,
  stack: string,
  routes: readonly string[],
  shared = false,
): void {
  const me = thisDen().id;
  if (shared && adoptedMark(edge.stateDir)) return;
  const claim = readClaim(edge.stateDir, stack);
  if (claim && claim.id !== me)
    throw new StackClaimError("stack_claim.stack_taken", stack, claim);
  if (shared) return;
  const mine = new Set(stackHosts(edge, stack, routes));
  for (const { text, header } of routeFiles(edge.stateDir)) {
    if (header ? header.id === me : edge.managed !== false) continue;
    const routed = hostsIn(text).find((h) => mine.has(h));
    const named = header
      ? header.stack === stack
        ? hostsIn(text)[0]
        : undefined
      : hostOfStackRouter(stack, text);
    const host = routed ?? named;
    if (host)
      throw new StackClaimError("stack_claim.host_taken", stack, header, host);
  }
}

export function assertStackStoppable(
  edge: EdgeConfig,
  stack: string,
  routes: readonly string[],
  shared = false,
): void {
  if (readClaim(edge.stateDir, stack)?.id !== thisDen().id)
    assertStackFree(edge, stack, routes, shared);
}

export function claimStack(
  edge: EdgeConfig,
  stack: string,
  routes: readonly string[],
  shared = false,
): boolean {
  assertStackFree(edge, stack, routes, shared);
  if (adoptedMark(edge.stateDir)) return false;
  const had = readClaim(edge.stateDir, stack);
  if (had) {
    if (had.id === thisDen().id && had.edgeMarker !== 1)
      writeFileAtomic(
        claimFile(edge.stateDir, stack),
        JSON.stringify(thisDen()),
      );
    return false;
  }
  try {
    writeFileAtomic(
      claimFile(edge.stateDir, stack),
      JSON.stringify(thisDen()),
      { exclusive: true },
    );
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    assertStackFree(edge, stack, routes, shared);
    return false;
  }
}

export function releaseClaim(edge: EdgeConfig, stack: string): void {
  if (adoptedMark(edge.stateDir)) return;
  const me = thisDen().id;
  if (readClaim(edge.stateDir, stack)?.id !== me) return;
  const stillRouted = routeFiles(edge.stateDir).some(
    ({ header }) => header?.id === me && header.stack === stack,
  );
  if (!stillRouted) fs.rmSync(claimFile(edge.stateDir, stack), { force: true });
}

export function releaseStackByName(stateDir: string, stack: string): boolean {
  assertNotAdopted(stateDir);
  const claim = readClaim(stateDir, stack);
  if (!claim) return false;
  if (claim.id !== thisDen().id) {
    if (fs.existsSync(claim.root))
      throw new StackClaimError("stack_claim.stack_taken", stack, claim);
    for (const { file, header } of routeFiles(stateDir))
      if (header?.id === claim.id && header.stack === stack)
        fs.rmSync(file, { force: true });
  }
  fs.rmSync(claimFile(stateDir, stack), { force: true });
  return true;
}

export function orphanClaims(
  stateDir: string,
): { stack: string; owner: ClaimOwner }[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(claimsDir(stateDir));
  } catch {
    return [];
  }
  return names
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      const stack = f.slice(0, -".json".length);
      const owner = readClaim(stateDir, stack);
      return owner && !fs.existsSync(owner.root) ? [{ stack, owner }] : [];
    });
}

export function markOwnFiles(stateDir: string): void {
  if (adoptedMark(stateDir)) return;
  const me = thisDen().id;
  let names: string[] = [];
  try {
    names = fs.readdirSync(claimsDir(stateDir));
  } catch {
    names = [];
  }
  for (const f of names.filter((n) => n.endsWith(".json"))) {
    const file = path.join(claimsDir(stateDir), f);
    try {
      const claim = JSON.parse(fs.readFileSync(file, "utf-8")) as ClaimOwner;
      if (claim.id === me && claim.edgeMarker !== 1)
        writeFileAtomic(file, JSON.stringify({ ...claim, edgeMarker: 1 }));
    } catch {
      continue;
    }
  }
  for (const { file, text, header } of routeFiles(stateDir)) {
    if (header?.id !== me || header.edgeMarker === 1) continue;
    const rest = text.slice(text.indexOf("\n") + 1);
    try {
      writeFileAtomic(
        file,
        `${HEADER}${JSON.stringify({ ...header, edgeMarker: 1 })}\n${rest}`,
      );
    } catch {
      continue;
    }
  }
}
