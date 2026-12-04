import { z } from "zod";
import { needArg } from "./approval-ask.js";
import { Refusal } from "../ui/mcp/guards.js";
import {
  type DenTool,
  read,
  githubWatchAgent,
  githubWatchCall,
} from "./tool-context.js";

export const GITHUB_WATCH_TOOLS: DenTool[] = [
  read(
    "github_watch",
    "Watch a pull request's checks or a workflow run",
    "Use this instead of `gh pr checks --watch` or `gh run watch`: Den has one GitHub watcher for every agent on this machine, so the GitHub sign-in they share stays under its hourly API limit. Give `repo` (owner/name, one of your project's repos) and `pr` (a pull request's number) or `run` (a workflow run's id). Den answers at once with a watch `id` and where it stands, then tells you, once, when the checks or the run finish: how many passed, failed and skipped, and each failure's name and URL. End your turn or do other work meanwhile; don't poll. A pull request is watched at the head it has now: when it merges or closes, or a new push replaces its head, the watch ends and Den tells you (after a new push, watch again). A run is counted by its own jobs (its latest attempt); a re-run within the hour after Den told you reopens its watch, and Den tells you the new attempt's result. A watch with no progress for a while ends, saying why. When Den watches as many as it can at once, a new watch is queued (state queued, \"queued, N ahead\") and starts when a slot frees. When GitHub's API budget is low, Den refuses new watches and says until when. Changes only your own watches. To hear when a file is written (a bed's verdict.md, say), give `file` (its absolute path) instead of repo and pr: Den tells you its size and time once it is written after you asked, never its content. Den tells you a finished result once more when it sits a while (github.watch_retell_minutes) with no new push and no comment, or for a file, no new watch of it.",
    {
      repo: z.string().optional().describe("The GitHub repo, owner/name"),
      file: z
        .string()
        .optional()
        .describe(
          "A file's absolute path to watch for (instead of repo and pr)",
        ),
      pr: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("A pull request's number (or give run)"),
      run: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("A workflow run's id (or give pr)"),
    },
    async (a, ctx) => {
      githubWatchAgent("github_watch", ctx);
      if (typeof a.file === "string")
        return githubWatchCall("github_watch", () =>
          ctx.api.get("/api/agents/self/github-watches", {}, "POST", {
            file: a.file,
          }),
        );
      const repo = needArg("github_watch", a, "repo", "owner/name");
      const pr = typeof a.pr === "number" ? a.pr : undefined;
      const run = typeof a.run === "number" ? a.run : undefined;
      if ((pr === undefined) === (run === undefined))
        throw new Refusal(
          "github_watch: give pr (a pull request's number) or run (a workflow run's id), one of them.",
        );
      return githubWatchCall("github_watch", () =>
        ctx.api.get(
          "/api/agents/self/github-watches",
          {},
          "POST",
          pr !== undefined ? { repo, pr } : { repo, run },
        ),
      );
    },
  ),
  read(
    "github_watch_list",
    "Your GitHub watches",
    "Your watches in Den's shared GitHub watcher (github_watch): each one's id, repo, pr or run, head, state (waiting, running, paused, done, queued), a plain note (when paused, why and until when), the check counts, the failures, and whether you were told. Also `status`: GitHub calls left this hour, the reset time and Den's current interval. Reads only.",
    {},
    async (_a, ctx) => {
      githubWatchAgent("github_watch_list", ctx);
      return githubWatchCall("github_watch_list", () =>
        ctx.api.get("/api/agents/self/github-watches", {}, "GET"),
      );
    },
  ),
  read(
    "github_watch_cancel",
    "Stop one of your GitHub watches",
    "Stop a watch you asked for with github_watch (its `id`); you are not told when it finishes. Only your own.",
    { id: z.string().describe("The watch's id (gw-… or fw-…)") },
    async (a, ctx) => {
      githubWatchAgent("github_watch_cancel", ctx);
      const id = needArg("github_watch_cancel", a, "id", "the watch's id");
      return githubWatchCall("github_watch_cancel", () =>
        ctx.api.get("/api/agents/self/github-watches/cancel", {}, "POST", {
          id,
        }),
      );
    },
  ),
];
