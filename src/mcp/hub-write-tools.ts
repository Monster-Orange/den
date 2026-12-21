import {
  type ToolContext,
  type Args,
  str,
  type DenTool,
  ServerRefusal,
} from "./tool-context.js";
import {
  type HubVia,
  parseHubRef,
  hubPut,
  hubPull,
} from "../hub-link/hub-files.js";
import { actorTokenOf } from "../sign-in/actor-token.js";
import { Refusal } from "../ui/mcp/guards.js";
import * as path from "path";
import { z } from "zod";
import { needArg } from "./approval-ask.js";
import { ScopeRefusal } from "../ui/mcp/scope.js";
import { checkIssueWrite } from "../github/issue-write.js";
import { DenHttpError } from "../ui/mcp/api.js";

async function hubVia(tool: string, ctx: ToolContext): Promise<HubVia> {
  const token = actorTokenOf(ctx.env ?? process.env);
  if (!token)
    throw new Refusal(
      `${tool} is for an agent Den started: it calls Hub through Den as that agent.`,
    );
  await ctx.api.get("/api/server-info");
  return { denBase: ctx.api.baseUrl, token };
}

function absPath(tool: string, a: Args, k: string): string {
  const p = str(a[k]);
  if (!p || !path.isAbsolute(p))
    throw new Refusal(`${tool}: \`${k}\` is an absolute path.`);
  return path.resolve(p);
}

function hubRef(tool: string, a: Args, latestOk: boolean) {
  const ref = parseHubRef(str(a.ref) ?? "");
  if (!ref || (!latestOk && ref.version !== null))
    throw new Refusal(
      latestOk
        ? `${tool}: \`ref\` is hub:<slug>@vN or hub:<slug>@latest.`
        : `${tool}: \`ref\` is hub:<slug> (a put makes the next version).`,
    );
  return ref;
}

export const HUB_FILE_TOOLS: DenTool[] = [
  {
    name: "hub_put",
    title: "Publish files to Hub",
    description:
      "den#49: publish a file or a folder as ONE new version of a Hub mock, image or doc, sent in parts (the way to publish a large page: never paste a page's text into one call). Checks Hub's limits, sends only the files Hub lacks, then commits. A single .html file is the one-page mock (index.html); a folder of several files opens on `entry` (default index.html). Captions: captions.json in the folder, one per path. `base` is the version you changed (default the latest): if Hub moved past it, nothing is published and the latest version is named. Answers the pointer hub:<slug>@vN and its link, never a file's body. The artifact must already exist in Hub.",
    action: true,
    shape: {
      path: z
        .string()
        .describe("Absolute path of the file or folder to publish"),
      ref: z.string().describe('The artifact: "hub:<slug>"'),
      note: z.string().optional().describe("What changed, for the version"),
      entry: z
        .string()
        .optional()
        .describe("A mock of several files: the .html page it opens on"),
      base: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("The version you changed (default the latest)"),
    },
    async run(a, ctx) {
      const src = absPath("hub_put", a, "path");
      const ref = hubRef("hub_put", a, false);
      const via = await hubVia("hub_put", ctx);
      return hubPut(
        {
          src,
          slug: ref.slug,
          ...(str(a.note) !== undefined ? { note: str(a.note) } : {}),
          ...(str(a.entry) !== undefined ? { entry: str(a.entry) } : {}),
          ...(typeof a.base === "number" ? { base: a.base } : {}),
        },
        via,
      );
    },
  },
  {
    name: "hub_pull",
    title: "Fetch a Hub version's files",
    description:
      "den#49: write a Hub mock's, image's or doc's version into a folder: each file checked against its sha256 and size, every path checked first (relative, no \"..\"). Answers the pointer and how many files, never a file's body.",
    action: true,
    shape: {
      ref: z
        .string()
        .describe('"hub:<slug>@vN" or "hub:<slug>@latest" (the default)'),
      dir: z.string().describe("Absolute path of the folder to write into"),
    },
    async run(a, ctx) {
      const dir = absPath("hub_pull", a, "dir");
      const ref = hubRef("hub_pull", a, true);
      const via = await hubVia("hub_pull", ctx);
      return hubPull(
        { slug: ref.slug, version: ref.version ?? "latest", dir },
        via,
      );
    },
  },
];

export const DIRECT_WRITE_TOOLS: DenTool[] = [
  {
    name: "issue_write",
    title: "Write a GitHub issue",
    description:
      "Create or update a GitHub issue in one of your project's repos, at once (no person's Allow), as you: one action per call. `create`: `title` (1-256 characters), `body`, optional `labels` and `milestone` (its title). `comment`: `issue` (its number) and `body`. `label`: `issue`, with `add` and/or `remove` (label names). `milestone`: `issue` and `milestone` (its title). Den adds a line naming you and this Den to every issue and comment you write, and records each write (never its text). It never closes, reopens, deletes, transfers or locks an issue: those are a person's, and Den has no held write for them yet. `repo` (owner/name) must be one of your project's repos; Den's own agent names `project`. Only roles the person allows (agents.issue_writes), and at most agents.issue_writes_per_hour writes an hour for the whole Den.",
    action: true,
    shape: {
      action: z.string().describe("create, comment, label or milestone"),
      repo: z.string().describe("The GitHub repo, owner/name"),
      issue: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("The issue's number (comment, label, milestone)"),
      title: z.string().optional().describe("create: the title, one line"),
      body: z
        .string()
        .optional()
        .describe("create, comment: the text, Markdown"),
      labels: z.array(z.string()).optional().describe("create: label names"),
      add: z.array(z.string()).optional().describe("label: names to add"),
      remove: z.array(z.string()).optional().describe("label: names to remove"),
      milestone: z
        .string()
        .optional()
        .describe("create, milestone: the milestone's title"),
      project: z
        .string()
        .optional()
        .describe(
          "The project (default: the one you work in; Den's own agent names it)",
        ),
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("issue_write", a, "project", "the project whose repo it is");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `issue_write: you work in project "${ctx.scope.workspace}" and write issues in its repos only, not project "${project}"; nothing was sent.`,
        );
      const c = checkIssueWrite(a);
      if (!c.ok) throw new Refusal(`issue_write: ${c.error}`);
      const fields = Object.fromEntries(
        [
          "action",
          "repo",
          "issue",
          "title",
          "body",
          "labels",
          "add",
          "remove",
          "milestone",
        ]
          .filter((k) => a[k] !== undefined)
          .map((k) => [k, a[k]]),
      );
      try {
        return await ctx.api.get(ISSUE_WRITE_ROUTE, {}, "POST", {
          project,
          ...fields,
        });
      } catch (e) {
        if (!(e instanceof DenHttpError) || e.status === 404) throw e;
        let said = e.body;
        try {
          const j = JSON.parse(e.body) as { error?: unknown };
          if (typeof j.error === "string") said = j.error;
        } catch {
          /* empty */
        }
        throw new ServerRefusal(`issue_write: ${said} (${e.status})`);
      }
    },
  },
  {
    name: "review_ok",
    title: "Sign and post your Reviewer OK",
    description:
      "Give your OK on a pull request's head, as a reviewer. Den signs the text `<owner/repo>#<pr> <base branch> <head sha>` and a newline with your own reviewer key (made on first use, never the key workers sign commits with; you never handle it) and posts a comment whose first line is `Reviewer OK: <head sha>`, then the armored signature. `repo` (owner/name) must be one of your project's repos and `pr` an open pull request's number. `head` (the full sha you reviewed) is required, and Den refuses when the pull request has moved on. Den refuses an OK when your reviewer key itself signed a commit in the pull request. It does not know who wrote the change: that the author and the commit signers' keys can't give a counted OK is checked by the verifier against the repo's .den/reviewers.allowed_signers, not here. The answer carries your key's fingerprint and `signerLine`, the line for the repo's .den/reviewers.allowed_signers (added by a reviewed pull request, never by you).",
    action: true,
    shape: {
      repo: z.string().describe("The GitHub repo, owner/name"),
      pr: z.number().int().positive().describe("The pull request's number"),
      head: z.string().describe("The full 40-hex head sha you reviewed"),
    },
    async run(a, ctx) {
      const repo = needArg("review_ok", a, "repo", "owner/name");
      try {
        return await ctx.api.get(REVIEW_OK_ROUTE, {}, "POST", {
          repo,
          pr: a.pr,
          head: str(a.head),
        });
      } catch (e) {
        if (!(e instanceof DenHttpError) || e.status === 404) throw e;
        let said = e.body;
        try {
          const j = JSON.parse(e.body) as { error?: unknown };
          if (typeof j.error === "string") said = j.error;
        } catch {
          said = e.body;
        }
        throw new ServerRefusal(`review_ok: ${said} (${e.status})`);
      }
    },
  },
];

const ISSUE_WRITE_ROUTE = "/api/agents/self/issue-write";
const REVIEW_OK_ROUTE = "/api/agents/self/review-ok";

export const DIRECT_WRITE_TOOL_NAMES: readonly string[] =
  DIRECT_WRITE_TOOLS.map((t) => t.name);

export const HUB_FILE_TOOL_NAMES: readonly string[] = HUB_FILE_TOOLS.map(
  (t) => t.name,
);
