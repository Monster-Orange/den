
import * as fs from "fs";
import * as path from "path";
import type { DerivedGraph } from "./derivation/types.js";
import type { ResolvedService } from "../../shared/types/index.js";
import { resolveService } from "./service-runner.js";
import { readManifest } from "../../shared/manifest/read-manifest.js";
import { effectiveLocalCommands } from "../../shared/stacks/manifest-commands.js";
import { getFocusedWorkspaceName } from "./workspaces.js";
import { placementRefusal, servicePlacement } from "../../shared/manifest/placement.js";
import { listMakeTargets } from "./make-targets.js";
import { devOpContainerNames } from "./opctl.js";

import { product } from "../../shared/product.js";
export type UpFlag = "auto-start off" | "interactive" | "no-command" | "remote";

export interface NodePlan {
  repo: string;
  upCommand: string | null;
  upSource: "manifest" | "make" | "opctl-dev" | "none";
  containerNames: string[];
  healthUrl: string | null;
  noAutostart: boolean;
  interactive: boolean;
  interactiveReason: string;
  interactiveKind: string;
  defaultAction: "start" | "skip";
  flags: UpFlag[];
  notes: string[];
}

export function resolveUpCommand(svc: ResolvedService): {
  command: string | null;
  source: NodePlan["upSource"];
  overrideAvailable?: string;
} {
  const manifest = readManifest(svc.repoPath);
  const manifestUp = manifest
    ? effectiveLocalCommands(
        manifest,
        svc.subsystem,
        svc.repoName,
        getFocusedWorkspaceName() ?? "default",
      )["up"]
    : undefined;
  if (manifest?.compose && manifestUp) {
    const cmd = typeof manifestUp === "string" ? manifestUp : manifestUp.cmd;
    return { command: cmd, source: "manifest" };
  }
  const manifestUpCmd =
    typeof manifestUp === "string" ? manifestUp : manifestUp?.cmd;

  const hasMakeUp = listMakeTargets(svc.repoPath).targets.includes("up");
  if (hasMakeUp) {
    return {
      command: "make up",
      source: "make",
      ...(manifestUpCmd && manifestUpCmd !== "make up"
        ? { overrideAvailable: manifestUpCmd }
        : {}),
    };
  }
  if (devOpContainerNames(svc.repoPath).length > 0) {
    return { command: "opctl run dev", source: "opctl-dev" };
  }
  if (manifestUpCmd) return { command: manifestUpCmd, source: "manifest" };
  return { command: null, source: "none" };
}

export function resolveHealthUrl(
  svc: ResolvedService,
  containerNames: string[],
): string | null {
  const manifest = readManifest(svc.repoPath);
  const health = manifest?.services?.[svc.subsystem]?.health?.local as
    | { url?: string; cmd?: string }
    | undefined;
  if (health?.url) return health.url;
  if (containerNames.length > 0) return `http://${containerNames[0]}/healthz`;
  return null;
}

const INTERACTIVE_MARKERS =
  /\bosascript\b|\bstripe\s+(login|listen)\b|\bread\s+-[rp]\b/;
const TTY_GUARD = /-t\s+1\b|USE_TABS|\bCI\b|\[\[\s*-t/;

function makeRecipe(
  makefilePath: string,
  target: string,
  seen = new Set<string>(),
): string {
  if (seen.has(target)) return "";
  seen.add(target);
  let text: string;
  try {
    text = fs.readFileSync(makefilePath, "utf-8");
  } catch {
    return "";
  }
  const lines = text.split("\n");
  const recipe: string[] = [];
  const prereqs: string[] = [];
  let capturing = false;
  for (const line of lines) {
    const header = new RegExp(`^${target}:(.*)$`).exec(line);
    if (header) {
      capturing = true;
      for (const tok of header[1].replace(/##.*/, "").trim().split(/\s+/)) {
        if (tok && /^[\w.-]+$/.test(tok)) prereqs.push(tok);
      }
      continue;
    }
    if (capturing) {
      if (line.startsWith("\t") || line.trim() === "") recipe.push(line);
      else capturing = false;
    }
  }
  const prereqRecipes = prereqs.map((p) => makeRecipe(makefilePath, p, seen));
  return [recipe.join("\n"), ...prereqRecipes].join("\n");
}

function entryScripts(recipe: string, repoPath: string): string[] {
  const out: string[] = [];
  for (const m of recipe.matchAll(/(?:\.\/)?([\w./-]+\.sh)\b/g)) {
    const rel = m[1].replace(/^\.\//, "");
    const abs = path.join(repoPath, rel);
    if (fs.existsSync(abs)) out.push(abs);
  }
  return out;
}

function interactiveKindOf(hit: string): string {
  if (/osascript|new tab/i.test(hit)) return "tabs";
  if (/stripe/i.test(hit)) return "stripe";
  if (/op\s+signin/i.test(hit)) return "1pwd";
  return "prompt";
}

export function classifyInteractive(
  svc: ResolvedService,
  upCommand: string | null,
): { interactive: boolean; reason: string; kind: string } {
  if (!upCommand) return { interactive: false, reason: "", kind: "" };

  const makeTarget = upCommand.match(/^make\s+([\w-]+)/)?.[1];
  const sources: { label: string; content: string }[] = [];
  if (makeTarget) {
    const recipe = makeRecipe(path.join(svc.repoPath, "Makefile"), makeTarget);
    sources.push({ label: `Makefile:${makeTarget}`, content: recipe });
    for (const script of entryScripts(recipe, svc.repoPath)) {
      try {
        sources.push({
          label: path.relative(svc.repoPath, script),
          content: fs.readFileSync(script, "utf-8"),
        });
      } catch {
        /* empty */
      }
    }
  }

  for (const s of sources) {
    if (INTERACTIVE_MARKERS.test(s.content) && !TTY_GUARD.test(s.content)) {
      const hit = s.content.match(INTERACTIVE_MARKERS)?.[0] ?? "prompt";
      return {
        interactive: true,
        reason: `${s.label} runs an unguarded ${hit.trim()}`,
        kind: interactiveKindOf(hit),
      };
    }
  }
  return { interactive: false, reason: "", kind: "" };
}

export interface UpPlanOptions {
  noAutostart?: Set<string>;
}

export function buildUpPlan(
  graph: DerivedGraph,
  order: string[],
  opts: UpPlanOptions = {},
): NodePlan[] {
  const noAutostartSet = opts.noAutostart ?? new Set<string>();
  void graph;
  return order.map((repo) => {
    const svc = resolveService(repo);
    const notes: string[] = [];
    if (!svc) {
      return {
        repo,
        upCommand: null,
        upSource: "none",
        containerNames: [],
        healthUrl: null,
        noAutostart: noAutostartSet.has(repo),
        interactive: false,
        interactiveReason: "",
        interactiveKind: "",
        defaultAction: "skip",
        flags: ["no-command"],
        notes: ["not resolvable in the active project"],
      };
    }

    const remote = placementRefusal(
      svc.address,
      servicePlacement(readManifest(svc.repoPath), svc.subsystem, "local"),
      () => false,
    );
    if (remote) {
      return {
        repo,
        upCommand: null,
        upSource: "none",
        containerNames: [],
        healthUrl: null,
        noAutostart: noAutostartSet.has(repo),
        interactive: false,
        interactiveReason: "",
        interactiveKind: "",
        defaultAction: "skip",
        flags: ["remote"],
        notes: [remote],
      };
    }

    const { command, source, overrideAvailable } = resolveUpCommand(svc);
    if (overrideAvailable) {
      notes.push(
        `${product().manifestYml} up override available: ${overrideAvailable}`,
      );
    }
    const containerNames = devOpContainerNames(svc.repoPath);
    const healthUrl = resolveHealthUrl(svc, containerNames);
    const noAutostart = noAutostartSet.has(repo);
    const { interactive, reason, kind } = classifyInteractive(svc, command);

    const flags: UpFlag[] = [];
    if (noAutostart) flags.push("auto-start off");
    if (interactive) flags.push("interactive");
    if (!command) flags.push("no-command");

    const defaultAction: NodePlan["defaultAction"] =
      noAutostart || interactive || !command ? "skip" : "start";

    return {
      repo,
      upCommand: command,
      upSource: source,
      containerNames,
      healthUrl,
      noAutostart,
      interactive,
      interactiveReason: reason,
      interactiveKind: kind,
      defaultAction,
      flags,
      notes,
    };
  });
}
