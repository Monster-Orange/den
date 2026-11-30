import { execFileSync } from "child_process";
import { parse } from "yaml";
import { z } from "zod";
import { product } from "../../shared/product.js";
import { globRegExp } from "../../shared/verify/changes.js";

const words = z.array(z.string().min(1));

const matchSchema = z
  .object({
    paths: words.min(1).optional(),
    authors: z.enum(["any", "people", "agents"]).optional(),
    labels: words.min(1).optional(),
    labels_skip: words.optional(),
    min_lines_changed: z.number().int().min(0).optional(),
    drafts: z.boolean().optional(),
  })
  .strict();

const requireSchema = z
  .object({
    reviews: z.number().int().min(1).max(10).optional(),
    lenses: words.optional(),
    blocks_merge: z.boolean().optional(),
    skill: z.string().min(1).optional(),
    skill_args: z.string().optional(),
    ticket_coverage: z.boolean().optional(),
    reviewer: z.record(z.string(), z.unknown()).optional(),
    agent_may: z.record(z.string(), z.unknown()).optional(),
    escalate: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const ruleSchema = z
  .object({
    name: z.string().min(1),
    match: matchSchema.optional(),
    require: requireSchema.optional(),
  })
  .strict();

export const reviewSchema = z
  .object({ rules: z.array(ruleSchema) })
  .strict()
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.rules.forEach((r, i) => {
      if (seen.has(r.name))
        ctx.addIssue({
          code: "custom",
          path: ["rules", i, "name"],
          message: `rule name "${r.name}" is used twice: each rule needs its own name`,
        });
      seen.add(r.name);
    });
  });

export type Review = z.infer<typeof reviewSchema>;
export type ReviewRule = Review["rules"][number];

export const DEFAULT_REVIEW: Review = {
  rules: [{ name: "default", match: { authors: "agents" } }],
};

export interface ReviewPr {
  paths: string[];
  labels: string[];
  linesChanged: number;
  author: "person" | "agent";
  draft: boolean;
}

export interface MatchedRule {
  rule: string;
  reviews: number;
  lenses: string[];
  blocksMerge: boolean;
}

const matcher = (globs: string[]) => {
  const res = globs.map(globRegExp);
  return (p: string) => res.some((re) => re.test(p));
};

function matches(r: ReviewRule, pr: ReviewPr): boolean {
  const m = r.match ?? {};
  if (pr.draft && m.drafts !== true) return false;
  const authors = m.authors ?? "any";
  if (authors === "agents" && pr.author !== "agent") return false;
  if (authors === "people" && pr.author !== "person") return false;
  if (m.labels_skip?.some((l) => pr.labels.includes(l))) return false;
  if (m.labels && !m.labels.some((l) => pr.labels.includes(l))) return false;
  if (pr.linesChanged < (m.min_lines_changed ?? 0)) return false;
  if (m.paths) {
    const hit = matcher(m.paths);
    if (!pr.paths.some((p) => hit(p))) return false;
  }
  return true;
}

export function matchReview(
  review: Review | undefined,
  pr: ReviewPr,
): MatchedRule[] {
  return (review ?? DEFAULT_REVIEW).rules
    .filter((r) => matches(r, pr))
    .map((r) => ({
      rule: r.name,
      reviews: r.require?.reviews ?? 1,
      lenses: r.require?.lenses ?? [],
      blocksMerge: r.require?.blocks_merge ?? false,
    }));
}

const AUTHORS_WIDTH = { people: 1, agents: 1, any: 2 } as const;

export function reviewLoosenings(
  base: Review | undefined,
  next: Review | undefined,
): string[] {
  const b = base ?? DEFAULT_REVIEW;
  const n = next ?? DEFAULT_REVIEW;
  const out: string[] = [];
  for (const br of b.rules) {
    const nr = n.rules.find((r) => r.name === br.name);
    if (!nr) {
      out.push(`removes the rule "${br.name}"`);
      continue;
    }
    const say = (s: string) => out.push(`"${br.name}": ${s}`);
    const bm = br.match ?? {};
    const nm = nr.match ?? {};
    const breq = br.require ?? {};
    const nreq = nr.require ?? {};
    const was = breq.reviews ?? 1;
    const now = nreq.reviews ?? 1;
    if (now < was) say(`reviews ${was} → ${now}`);
    if ((breq.blocks_merge ?? false) && !(nreq.blocks_merge ?? false))
      say("blocks_merge true → false");
    for (const l of breq.lenses ?? [])
      if (!(nreq.lenses ?? []).includes(l)) say(`drops the lens "${l}"`);
    if (bm.paths && nm.paths)
      for (const p of bm.paths)
        if (!nm.paths.includes(p)) say(`drops the path "${p}"`);
    if (!bm.paths && nm.paths) say("narrows the whole repo to some paths");
    const ba = bm.authors ?? "any";
    const na = nm.authors ?? "any";
    if (na !== ba && AUTHORS_WIDTH[na] <= AUTHORS_WIDTH[ba])
      say(`authors ${ba} → ${na}`);
    for (const l of nm.labels_skip ?? [])
      if (!(bm.labels_skip ?? []).includes(l))
        say(`skips the label "${l}" too`);
    if (!bm.labels && nm.labels) say("only some labels now");
    if (bm.labels && nm.labels)
      for (const l of bm.labels)
        if (!nm.labels.includes(l)) say(`drops the label "${l}"`);
    const bl = bm.min_lines_changed ?? 0;
    const nl = nm.min_lines_changed ?? 0;
    if (nl > bl) say(`min_lines_changed ${bl} → ${nl}`);
    if ((bm.drafts ?? false) && !(nm.drafts ?? false))
      say("drafts true → false");
  }
  return out;
}

const SAFE_REF_RE = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,254}$/;

const manifestNames = (): string[] => [
  product().manifestYml,
  product().manifestJson,
];

export function reviewAt(
  repoPath: string,
  ref: string,
  names: readonly string[] = manifestNames(),
): { file: string | null; review: Review | undefined } | null {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf-8",
    });
  if (!SAFE_REF_RE.test(ref) || ref.includes("..")) return null;
  try {
    git([
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${ref}^{commit}`,
    ]);
  } catch {
    return null;
  }
  for (const name of names) {
    let text: string;
    try {
      text = git(["show", `${ref}:${name}`]);
    } catch {
      continue;
    }
    try {
      const doc = parse(text) as { review?: unknown } | null;
      if (doc?.review === undefined) return { file: name, review: undefined };
      const r = reviewSchema.safeParse(doc.review);
      return r.success ? { file: name, review: r.data } : null;
    } catch {
      return null;
    }
  }
  return { file: null, review: undefined };
}
