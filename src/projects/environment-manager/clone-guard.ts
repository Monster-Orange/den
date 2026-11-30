
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { getDistRoot } from "../../shared/paths.js";
import { getReposRoot } from "../../shared/den-config.js";
import { DEN_SERVICES_DIR, DEN_WORKSPACES_DIR } from "./workspaces.js";

import { envKey, product } from "../../shared/product.js";
export class CloneDestinationError extends Error {}

function splitExisting(p: string): { real: string; suffix: string } {
  let probe = path.resolve(p);
  let suffix = "";
  for (;;) {
    if (fs.existsSync(probe)) {
      let real = probe;
      try {
        real = fs.realpathSync(probe);
      } catch {
        /* empty */
      }
      return { real, suffix };
    }
    suffix = suffix
      ? path.join(path.basename(probe), suffix)
      : path.basename(probe);
    const parent = path.dirname(probe);
    if (parent === probe) return { real: probe, suffix };
    probe = parent;
  }
}

function realFull(p: string): string {
  const { real, suffix } = splitExisting(p);
  return suffix ? path.join(real, suffix) : real;
}

function gitToplevelOf(dir: string): string | null {
  try {
    const out = execFileSync(
      "git",
      ["-C", dir, "rev-parse", "--show-toplevel"],
      {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    return out ? realFull(out) : null;
  } catch {
    return null;
  }
}

function isWithin(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function refuse(
  reason: string,
  dest: string,
  extra: Record<string, string> = {},
): never {
  const lines = [
    `${product().cli}: REFUSING to clone — ${reason}`,
    `  destination:  ${dest}`,
    `  process cwd:  ${process.cwd()}`,
    `  ${product().cli} root:  ${getDistRoot()}`,
  ];
  for (const [k, v] of Object.entries(extra)) lines.push(`  ${k}:  ${v}`);
  lines.push(
    `  If the destination is wrong, fix the anchor (${envKey("ROOT")} / ` +
      `repos_root in ${product().configFile}) rather than cloning by hand.`,
  );
  throw new CloneDestinationError(lines.join("\n"));
}

export function assertSafeCloneDestination(
  dest: string,
  repoName: string,
): void {
  const absDest = path.resolve(dest);
  const distRoot = realFull(getDistRoot());

  const allowedRoots = [
    realFull(getReposRoot()),
    realFull(DEN_WORKSPACES_DIR),
    realFull(DEN_SERVICES_DIR),
    realFull(path.join(distRoot, ".smoke-clones")),
  ];

  const destReal = realFull(absDest);
  const containingRoot = allowedRoots.find((r) => isWithin(destReal, r));
  if (!containingRoot) {
    refuse(
      `destination is outside every ${product().cli}-owned location`,
      absDest,
      {
        "allowed under": allowedRoots.join(" | "),
      },
    );
  }

  const enclosingTree = gitToplevelOf(
    splitExisting(path.dirname(absDest)).real,
  );
  if (enclosingTree) {
    if (path.basename(enclosingTree) === repoName) {
      refuse(
        `destination would nest ${repoName} inside a checkout of itself`,
        absDest,
        { "enclosing git working tree": enclosingTree },
      );
    }
    const isDenTree = enclosingTree === distRoot;
    const enclosesAllowedRoot = isWithin(containingRoot, enclosingTree);
    if (!isDenTree && !enclosesAllowedRoot) {
      refuse(
        `destination is inside a git working tree ${product().cli} does not own`,
        absDest,
        { "enclosing git working tree": enclosingTree },
      );
    }
  }
}
