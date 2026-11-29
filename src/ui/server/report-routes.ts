import type { FiledHit, FiledText } from "../../shared/filed-text-check.js";
import * as http from "http";
import * as os from "os";
import { spawn } from "child_process";
import {
  issueBody,
  issueTitle,
  redactReport,
  type RedactNames,
  type ReportForm,
  type ReportKind,
} from "../../shared/feedback.js";
import type { Decision, FlowView } from "./device-flows.js";
import {
  repoVisibilities,
  type PublicLookup,
  type RepoVisibility,
} from "./report-visibility.js";
import {
  draftStore,
  sentLog,
  type FeedbackSettings,
} from "../../shared/report-store.js";
import {
  MAX_KEPT_BYTES,
  REPORT_ID,
  newReportId,
  pngOfDataUrl,
  shotStore,
} from "../../shared/report-shots.js";
import type { ReportShotHub, UploadWhy } from "./report-shot-hub.js";
import type { GuardResult } from "./request-guard.js";
import { approverAllowed } from "./approvals.js";
import { isServerScope } from "../../shared/agents/server-agent.js";

export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function reportAgentOf(
  principal: { actor: string } | null,
  actor: { client?: string; agent?: string } | null,
): string | null {
  if (principal) return principal.actor.replace(/^agent:/, "");
  if (!actor) return null;
  return (actor.agent ?? actor.client ?? "unverified").replace(/^agent:/, "");
}

export interface ReportRouteDeps {
  wordsCheck?: (
    repo: string,
    texts: FiledText[],
  ) => Promise<{ error: string; hits: FiledHit[] } | null>;
  maskListed?: (text: string) => string;
  settings: () => FeedbackSettings;
  stateDir: () => string;
  gh: (args: string[], stdin?: string) => Promise<GhResult>;
  names: () => RedactNames;
  diagnostics: () => Promise<Record<string, unknown>>;
  agentOf: (req: http.IncomingMessage) => string | null;
  personOf: (req: http.IncomingMessage) => string;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  now?: () => number;
  flows?: {
    start(
      purpose: "report",
    ): Promise<FlowView | { error: "busy" | "no_client_id" }>;
    get(id: string, purpose: "report"): FlowView | null;
  };
  shotHub?: Pick<ReportShotHub, "preflight" | "upload">;
  shotMaxBytes?: () => number;
  shotReader?: (req: http.IncomingMessage) => ShotReader;
  filedByFixture?: (req: http.IncomingMessage) => boolean;
  publicRepo?: PublicLookup;
  audit?: (e: {
    by: string;
    repo: string;
    url: string;
    added: boolean;
  }) => void;
  searchOpen?: (
    repo: string,
    title: string,
  ) => Promise<{ number: number; url: string; title: string } | null>;
}

export type ShotReader =
  { ok: true; fixture?: true } | { ok: false; status: 401 | 403; who?: string };

export function shotReaderOf(
  req: http.IncomingMessage,
  guard: GuardResult,
): ShotReader {
  if (!guard.ok) return { ok: false, status: 401 };
  const p = guard.principal;
  if (p?.kind === "agent")
    return isServerScope(p.workspace)
      ? { ok: true }
      : { ok: false, status: 403, who: p.actor };
  if (p?.kind === "person") return { ok: true };
  const browser = approverAllowed(req, guard, "read");
  if (browser.ok) return { ok: true };
  if (browser.code === "fixture_cannot_approve")
    return { ok: true, fixture: true };
  return { ok: false, status: 401 };
}

const KIND_LABEL: Record<ReportKind, string> = {
  bug: "bug",
  idea: "enhancement",
  question: "question",
};

interface Held {
  repo: string;
  title: string;
  body: string;
  label: string;
  addTo: number | null;
  who: string;
  draftId?: string;
  shot?: PendingShot;
  shotHub?: ReportRouteDeps["shotHub"];
  stateDir: string;
  maxPerHour: number;
  at: number;
}
const HELD = new Map<string, Held>();
const HELD_MS = 20 * 60_000;

function sweepHeld(now: number): void {
  for (const [id, h] of HELD) if (now - h.at > HELD_MS) HELD.delete(id);
}

export async function decideReport(
  ctx: {
    id: string;
    api(
      method: "GET" | "POST" | "PATCH",
      path: string,
      body?: unknown,
    ): Promise<{ status: number; body: Record<string, unknown> }>;
  },
  now: () => number = Date.now,
): Promise<Decision> {
  const h = HELD.get(ctx.id);
  HELD.delete(ctx.id);
  if (!h) return { refused: "this report is no longer held: send it again" };
  const log = sentLog(h.stateDir);
  if (log.recent(h.who, now()) >= h.maxPerHour)
    return { refused: `at most ${h.maxPerHour} reports an hour` };
  const labelled =
    h.addTo === null &&
    (
      await ctx
        .api("GET", `/repos/${h.repo}/labels/${encodeURIComponent(h.label)}`)
        .catch(() => ({ status: 0 }))
    ).status === 200;
  const r =
    h.addTo !== null
      ? await ctx.api("POST", `/repos/${h.repo}/issues/${h.addTo}/comments`, {
          body: h.body + filedLine(h.shot ?? null),
        })
      : await ctx.api("POST", `/repos/${h.repo}/issues`, {
          title: h.title,
          body: h.body + filedLine(h.shot ?? null),
          ...(labelled ? { labels: [h.label] } : {}),
        });
  if (r.status !== 201)
    return {
      refused:
        r.status === 403 || r.status === 404
          ? `GitHub refused it (${r.status}): Den's GitHub App isn't installed on ${h.repo}, or can't write issues there. Nothing was sent; the link files it in a browser tab.`
          : `GitHub refused it (${r.status}). Nothing was sent; the link files it in a browser tab.`,
    };
  log.add(h.who, now());
  if (h.draftId) draftStore(h.stateDir).remove(h.draftId);
  const shot = h.shot
    ? await afterFiling(
        h.shot,
        h.repo,
        h.stateDir,
        h.shotHub,
        now(),
        async (body) => {
          const where =
            h.addTo !== null
              ? typeof r.body.id === "number"
                ? `/repos/${h.repo}/issues/comments/${r.body.id}`
                : null
              : typeof r.body.number === "number"
                ? `/repos/${h.repo}/issues/${r.body.number}`
                : null;
          if (!where) return;
          await ctx.api("PATCH", where, { body: h.body + body });
        },
      )
    : null;
  return {
    ok: {
      url: typeof r.body.html_url === "string" ? r.body.html_url : "",
      repo: h.repo,
      added: h.addTo !== null,
      ...(shot ? { shot: pageOutcome(shot) } : {}),
    },
  };
}

type ShotOutcome =
  | {
      where: "hub";
      report: string;
      id: string | null;
      recipient: string | null;
    }
  | { where: "local"; id: string; why?: UploadWhy };

interface PendingShot {
  id: string;
  png: Buffer;
  share: boolean;
  byFixture: boolean;
}

function pageOutcome(o: ShotOutcome): Record<string, unknown> {
  return o.where === "hub"
    ? { where: "hub", recipient: o.recipient ?? "Den Hub" }
    : { where: "local", id: o.id, ...(o.why ? { why: o.why } : {}) };
}

export function shotLine(o: ShotOutcome): string {
  return o.where === "hub"
    ? o.id
      ? `Screenshot: hub_report_screenshot ${o.id} (sent to Den Hub)`
      : `Screenshot: hub_report_screenshot for report ${o.report} (sent to Den Hub)`
    : `Screenshot: kept on the reporting install; its agent can read it with report_screenshot(${o.id})`;
}

export const NOT_KEPT_LINE = "Screenshot: not kept on the reporting install";

const HUB_ID = /^[A-Za-z0-9_-]{1,64}$/;

function pendingShot(
  b: Record<string, unknown>,
  maxBytes: number,
  byFixture = false,
  stateDir?: string,
): PendingShot | null | string | { conflict: string } {
  if (b.shot === undefined || b.shot === null) return null;
  const png = pngOfDataUrl(b.shot, maxBytes);
  if (!png)
    return `the screenshot must be a PNG data URL of at most ${Math.round((maxBytes / 1024 / 1024) * 10) / 10} MB`;
  const id =
    typeof b.draftId === "string" && REPORT_ID.test(b.draftId)
      ? b.draftId
      : newReportId();
  const kept = stateDir ? shotStore(stateDir).get(id) : null;
  if (kept && (kept.record.byFixture === true) !== byFixture)
    return {
      conflict:
        "that report id holds another filer's screenshot: send it as a new report",
    };
  return { id, png, share: b.shareShot === true, byFixture };
}

const filedLine = (p: PendingShot | null) =>
  p ? `\n\n${shotLine({ where: "local", id: p.id })}` : "";

async function afterFiling(
  p: PendingShot,
  repo: string,
  stateDir: string,
  hub: ReportRouteDeps["shotHub"],
  now: number,
  update: (line: string) => Promise<void>,
): Promise<ShotOutcome | null> {
  const store = shotStore(stateDir);
  const kept = store.get(p.id);
  if (kept && (kept.record.byFixture === true) !== p.byFixture) {
    await update(`\n\n${NOT_KEPT_LINE}`).catch(() => undefined);
    return null;
  }
  store.save(p.id, p.png, repo, now, { byFixture: p.byFixture });
  const local = (why?: UploadWhy): ShotOutcome => ({
    where: "local",
    id: p.id,
    ...(why ? { why } : {}),
  });
  if (!p.share) return local();
  if (!hub) return local("not-connected");
  const up = await hub
    .upload(p.png, { draftId: p.id, targetRepo: repo })
    .catch(() => ({ ok: false as const, why: "unreachable" as const }));
  let o: ShotOutcome;
  if (up.ok) {
    if (!HUB_ID.test(up.id)) return local("refused");
    store.recordHub(p.id, {
      id: up.id,
      sha256: up.sha256,
      expires: up.expires,
      recipient: up.recipient,
      confirmed: up.confirmed,
    });
    o = { where: "hub", report: p.id, id: up.id, recipient: up.recipient };
  } else if (up.why === "conflict") {
    const had = store.get(p.id)?.record.hub;
    o = {
      where: "hub",
      report: p.id,
      id: had && HUB_ID.test(had.id) ? had.id : null,
      recipient: had?.recipient ?? null,
    };
  } else return local(up.why);
  await update(`\n\n${shotLine(o)}`).catch(() => undefined);
  return o;
}

const FLOW_PATH = /^\/api\/report\/github-send\/([A-Za-z0-9_-]{16,64})$/;
const SHOT_PATH = /^\/api\/report\/shots\/([a-f0-9]{16})$/;
const DRAFT_PATH = /^\/api\/report\/drafts\/([a-f0-9]{16})$/;

const KINDS: readonly ReportKind[] = ["bug", "idea", "question"];

export interface Draftish {
  kind?: unknown;
  title?: unknown;
  description?: unknown;
  sections?: unknown;
  client?: unknown;
  redact?: unknown;
  repo?: unknown;
}

function formOf(b: Draftish): ReportForm | string {
  const kind = KINDS.includes(b.kind as ReportKind)
    ? (b.kind as ReportKind)
    : null;
  if (!kind) return "kind: bug, idea or question";
  if (typeof b.title !== "string" || !b.title.trim())
    return "a title is needed";
  if (b.title.length > 200) return "the title is longer than 200 characters";
  const description = typeof b.description === "string" ? b.description : "";
  if (description.length > 20_000)
    return "the description is longer than 20,000 characters";
  const sections: Record<string, boolean> = {};
  if (b.sections && typeof b.sections === "object")
    for (const [k, v] of Object.entries(b.sections as Record<string, unknown>))
      sections[k] = v === true;
  return { kind, title: b.title, description, sections };
}

export function newIssueUrl(repo: string, title: string, body: string): string {
  const max = 6000;
  const cut =
    body.length > max
      ? `${body.slice(0, max)}\n\n…(cut: paste the rest)`
      : body;
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(cut)}`;
}

export async function compose(
  b: Draftish,
  d: ReportRouteDeps,
): Promise<
  | {
      title: string;
      body: string;
      repo: string;
      label: string;
      own: FiledText[];
    }
  | string
> {
  const form = formOf(b);
  if (typeof form === "string") return form;
  const s = d.settings();
  const repo = typeof b.repo === "string" ? b.repo : s.repos[0];
  if (!repo || !s.repos.includes(repo)) return "no such destination";
  const server = await d.diagnostics();
  const client =
    b.client && typeof b.client === "object"
      ? (b.client as Record<string, unknown>)
      : {};
  const diag: Record<string, unknown> = { ...server };
  for (const [k, v] of Object.entries(client))
    if (typeof v === "string") diag[k] = v.slice(0, 20_000);
  const mask = d.maskListed;
  if (mask)
    for (const [k, v] of Object.entries(diag)) diag[k] = maskDeep(v, mask);
  const opts = { names: b.redact !== false };
  const names = d.names();
  return {
    title: issueTitle(form, names, opts),
    body: issueBody(form, diag, names, opts),
    repo,
    label: KIND_LABEL[form.kind],
    own: [
      { field: "title", text: issueTitle(form, names, opts) },
      {
        field: "description",
        text: redactReport(form.description, names, opts),
      },
    ],
  };
}

function maskDeep(v: unknown, mask: (s: string) => string): unknown {
  if (typeof v === "string") return mask(v);
  if (Array.isArray(v)) return v.map((x) => maskDeep(x, mask));
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, maskDeep(x, mask)]),
    );
  return v;
}

async function wordsRefusal(
  d: ReportRouteDeps,
  c: { repo: string; own: FiledText[] },
): Promise<FiledReport | null> {
  const r = await d.wordsCheck?.(c.repo, c.own);
  if (!r) return null;
  return {
    status: 400,
    body: { ok: false, code: "words", hits: r.hits, error: r.error },
  };
}

async function ghSignedIn(d: ReportRouteDeps): Promise<boolean> {
  try {
    return (
      (await d.gh(["auth", "status", "--hostname", "github.com"])).code === 0
    );
  } catch {
    return false;
  }
}

export type DestinationVisibility = RepoVisibility | "unknown";

export async function reportDestinations(d: ReportRouteDeps): Promise<{
  signedIn: boolean;
  repos: { repo: string; visibility: DestinationVisibility }[];
}> {
  const s = d.settings();
  const signedIn = await ghSignedIn(d);
  const vis =
    signedIn || d.publicRepo
      ? await repoVisibilities(d.stateDir(), s.repos, {
          gh: signedIn ? (a) => d.gh(a) : null,
          anon: d.publicRepo,
          ttlMs: s.visibilityCacheHours * 3_600_000,
          timeoutMs: s.visibilityTimeoutSeconds * 1000,
          retryMs: s.visibilityRetrySeconds * 1000,
          now: d.now ?? Date.now,
        })
      : {};
  return {
    signedIn,
    repos: s.repos.map((repo) => ({
      repo,
      visibility: vis[repo] ?? "unknown",
    })),
  };
}

export interface FiledReport {
  status: number;
  body: Record<string, unknown>;
}

export async function fileReport(
  d: ReportRouteDeps,
  b: Draftish & Record<string, unknown>,
  who: string,
  by: string,
  opts: { byFixture?: boolean } = {},
): Promise<FiledReport> {
  const now = d.now ?? Date.now;
  const c = await compose(b, d);
  if (typeof c === "string")
    return { status: 400, body: { ok: false, error: c } };
  const words = await wordsRefusal(d, c);
  if (words) return words;
  const s = d.settings();
  const log = sentLog(d.stateDir());
  if (log.recent(who, now()) >= s.maxPerHour)
    return {
      status: 429,
      body: {
        ok: false,
        limit: s.maxPerHour,
        nextAt: new Date(log.nextAt(who, now())).toISOString(),
        error: `at most ${s.maxPerHour} reports an hour`,
      },
    };
  if (!(await ghSignedIn(d)))
    return {
      status: 409,
      body: {
        ok: false,
        need: "github",
        error: "sending needs a GitHub sign-in: nothing was sent",
        deviceFlow: !!d.flows,
        newIssueUrl: newIssueUrl(c.repo, c.title, c.body),
      },
    };
  const addTo = Number.isInteger(b.addTo) ? (b.addTo as number) : null;
  if (addTo === null && b.fileNew !== true) {
    const dup = await sameTitle(d, c.repo, c.title);
    if (dup) return { status: 409, body: { ok: false, duplicate: dup } };
  }
  const pending = pendingShot(
    b,
    d.shotMaxBytes?.() ?? MAX_KEPT_BYTES,
    opts.byFixture === true,
    d.stateDir(),
  );
  if (typeof pending === "string")
    return { status: 400, body: { ok: false, error: pending } };
  if (pending && "conflict" in pending)
    return { status: 409, body: { ok: false, error: pending.conflict } };
  const body = c.body + filedLine(pending);
  const r =
    addTo !== null
      ? await d.gh(
          ["issue", "comment", String(addTo), "-R", c.repo, "--body-file", "-"],
          body,
        )
      : await d.gh(
          [
            "issue",
            "create",
            "-R",
            c.repo,
            "--title",
            c.title,
            ...((await hasLabel(d, c.repo, c.label))
              ? ["--label", c.label]
              : []),
            "--body-file",
            "-",
          ],
          body,
        );
  if (r.code !== 0)
    return {
      status: 502,
      body: {
        ok: false,
        error: `GitHub refused it: ${(r.stderr || r.stdout).trim().split("\n")[0] || `gh exited ${r.code}`}`,
        newIssueUrl: newIssueUrl(c.repo, c.title, c.body),
      },
    };
  log.add(who, now());
  if (typeof b.draftId === "string") draftStore(d.stateDir()).remove(b.draftId);
  const url = r.stdout.trim().split("\n").pop() ?? "";
  try {
    d.audit?.({ by, repo: c.repo, url, added: addTo !== null });
  } catch {
    /* empty */
  }
  const shot = pending
    ? await afterFiling(
        pending,
        c.repo,
        d.stateDir(),
        d.shotHub,
        now(),
        async (line) => {
          const issue = /\/issues\/(\d+)$/.exec(url)?.[1];
          const comment = /#issuecomment-(\d+)$/.exec(url)?.[1];
          if (addTo !== null && comment)
            await d.gh(
              [
                "api",
                "-X",
                "PATCH",
                `repos/${c.repo}/issues/comments/${comment}`,
                "--input",
                "-",
              ],
              JSON.stringify({ body: c.body + line }),
            );
          else if (addTo === null && issue)
            await d.gh(
              ["issue", "edit", issue, "-R", c.repo, "--body-file", "-"],
              c.body + line,
            );
        },
      )
    : null;
  return {
    status: 200,
    body: {
      ok: true,
      url,
      repo: c.repo,
      added: addTo !== null,
      ...(shot ? { shot: pageOutcome(shot) } : {}),
    },
  };
}

const MINE_QUERY =
  "query($q:String!,$n:Int!){viewer{login} search(query:$q,type:ISSUE,first:$n){nodes{... on Issue{number title url state updatedAt repository{nameWithOwner} comments(last:1){totalCount nodes{bodyText createdAt author{login}}}}}}}";

export interface MyReport {
  repo: string;
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
  updatedAt: string;
  replies: number;
  lastReply?: { text: string; at: string; by: string };
}

export function myReportsOf(raw: unknown): MyReport[] {
  const nodes = (raw as { data?: { search?: { nodes?: unknown[] } } } | null)
    ?.data?.search?.nodes;
  if (!Array.isArray(nodes)) return [];
  const out: MyReport[] = [];
  for (const n of nodes as Record<string, unknown>[]) {
    if (!n || typeof n.number !== "number" || typeof n.url !== "string")
      continue;
    const repo = (n.repository as { nameWithOwner?: unknown } | undefined)
      ?.nameWithOwner;
    const c = (n.comments ?? {}) as {
      totalCount?: unknown;
      nodes?: Record<string, unknown>[];
    };
    const last = Array.isArray(c.nodes) ? c.nodes[0] : undefined;
    const row: MyReport = {
      repo: typeof repo === "string" ? repo : "",
      number: n.number,
      title: typeof n.title === "string" ? n.title : "",
      url: n.url,
      state: n.state === "OPEN" ? "open" : "closed",
      updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : "",
      replies: typeof c.totalCount === "number" ? c.totalCount : 0,
    };
    if (last && typeof last.bodyText === "string") {
      const text = last.bodyText.replace(/\s+/g, " ").trim();
      row.lastReply = {
        text: text.length > 140 ? `${text.slice(0, 139)}…` : text,
        at: typeof last.createdAt === "string" ? last.createdAt : "",
        by:
          typeof (last.author as { login?: unknown } | undefined)?.login ===
          "string"
            ? (last.author as { login: string }).login
            : "",
      };
    }
    out.push(row);
  }
  return out;
}

async function hasLabel(
  d: ReportRouteDeps,
  repo: string,
  label: string,
): Promise<boolean> {
  try {
    return (
      (await d.gh(["api", `repos/${repo}/labels/${encodeURIComponent(label)}`]))
        .code === 0
    );
  } catch {
    return false;
  }
}

async function sameTitle(
  d: ReportRouteDeps,
  repo: string,
  title: string,
): Promise<{ number: number; url: string; title: string } | null> {
  const r = await d.gh([
    "issue",
    "list",
    "-R",
    repo,
    "--state",
    "open",
    "--search",
    `${title} in:title`,
    "--json",
    "number,title,url",
    "--limit",
    "20",
  ]);
  if (r.code !== 0) return null;
  try {
    const list = JSON.parse(r.stdout) as {
      number: number;
      title: string;
      url: string;
    }[];
    const want = title.trim().toLowerCase();
    return list.find((i) => i.title.trim().toLowerCase() === want) ?? null;
  } catch {
    return null;
  }
}

export function handleReportRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: ReportRouteDeps,
): boolean {
  if (!/^\/api\/report(?:\/|$)/.test(pathname)) return false;
  const now = d.now ?? Date.now;
  const json = async (): Promise<Draftish & Record<string, unknown>> =>
    JSON.parse((await d.readBody(req)) || "{}") as Draftish &
      Record<string, unknown>;
  const run = (f: () => Promise<void>) => {
    f().catch((e) => {
      if (!res.headersSent)
        d.sendJson(res, { ok: false, error: (e as Error).message }, 500);
    });
    return true;
  };
  const off = () =>
    d.sendJson(
      res,
      {
        ok: false,
        error: "reports are turned off here (feedback.enabled: false)",
      },
      404,
    );

  if (pathname === "/api/report" && req.method === "GET")
    return run(async () => {
      const s = d.settings();
      const who = d.personOf(req);
      const { signedIn, repos } = await reportDestinations(d);
      d.sendJson(res, {
        ok: true,
        enabled: s.enabled,
        repos,
        github: { signedIn, deviceFlow: !!d.flows },
        maxPerHour: s.maxPerHour,
        captureSeconds: s.captureSeconds,
        sentThisHour: sentLog(d.stateDir()).recent(who, now()),
      });
    });

  if (pathname === "/api/report/diagnostics" && req.method === "GET")
    return run(async () => {
      if (!d.settings().enabled) return off();
      d.sendJson(res, { ok: true, sections: await d.diagnostics() });
    });

  if (pathname === "/api/report/preview" && req.method === "POST")
    return run(async () => {
      if (!d.settings().enabled) return off();
      const c = await compose(await json(), d);
      if (typeof c === "string")
        return d.sendJson(res, { ok: false, error: c }, 400);
      d.sendJson(res, { ok: true, ...c });
    });

  if (pathname === "/api/report/send" && req.method === "POST")
    return run(async () => {
      if (!d.settings().enabled) return off();
      if (d.agentOf(req))
        return d.sendJson(
          res,
          {
            ok: false,
            error:
              "only a person sends a report here; an agent asks with `report` (a held write the person allows)",
          },
          403,
        );
      const b = await json();
      const r = await fileReport(d, b, d.personOf(req), "person", {
        byFixture: d.filedByFixture?.(req) === true,
      });
      d.sendJson(res, r.body, r.status);
    });

  if (pathname === "/api/report/github-send" && req.method === "POST")
    return run(async () => {
      if (!d.settings().enabled) return off();
      if (d.agentOf(req))
        return d.sendJson(
          res,
          { ok: false, error: "only a person sends a report" },
          403,
        );
      const b = await json();
      const c = await compose(b, d);
      if (typeof c === "string")
        return d.sendJson(res, { ok: false, error: c }, 400);
      const words = await wordsRefusal(d, c);
      if (words) return d.sendJson(res, words.body, words.status);
      const link = newIssueUrl(c.repo, c.title, c.body);
      const pending = pendingShot(
        b,
        d.shotMaxBytes?.() ?? MAX_KEPT_BYTES,
        d.filedByFixture?.(req) === true,
        d.stateDir(),
      );
      if (typeof pending === "string")
        return d.sendJson(res, { ok: false, error: pending }, 400);
      if (pending && "conflict" in pending)
        return d.sendJson(res, { ok: false, error: pending.conflict }, 409);
      const s = d.settings();
      const who = d.personOf(req);
      const log = sentLog(d.stateDir());
      if (log.recent(who, now()) >= s.maxPerHour)
        return d.sendJson(
          res,
          {
            ok: false,
            limit: s.maxPerHour,
            nextAt: new Date(log.nextAt(who, now())).toISOString(),
            error: `at most ${s.maxPerHour} reports an hour`,
          },
          429,
        );
      const addTo = Number.isInteger(b.addTo) ? (b.addTo as number) : null;
      if (addTo === null && b.fileNew !== true && d.searchOpen) {
        const dup = await d.searchOpen(c.repo, c.title).catch(() => null);
        if (dup) return d.sendJson(res, { ok: false, duplicate: dup }, 409);
      }
      const v = d.flows ? await d.flows.start("report") : null;
      if (!v || "error" in v)
        return d.sendJson(
          res,
          {
            ok: false,
            error:
              v?.error === "busy"
                ? "too many GitHub sign-ins at once: try again in a minute"
                : "no GitHub App is set up here (web.github_client_id)",
            newIssueUrl: link,
          },
          v?.error === "busy" ? 503 : 409,
        );
      sweepHeld(now());
      HELD.set(v.id, {
        repo: c.repo,
        title: c.title,
        body: c.body,
        ...(pending ? { shot: pending, shotHub: d.shotHub } : {}),
        label: c.label,
        addTo,
        who,
        ...(typeof b.draftId === "string" ? { draftId: b.draftId } : {}),
        stateDir: d.stateDir(),
        maxPerHour: s.maxPerHour,
        at: now(),
      });
      d.sendJson(res, { ok: true, flow: v, newIssueUrl: link });
    });

  const fm = FLOW_PATH.exec(pathname);
  if (fm && req.method === "GET")
    return run(async () => {
      const v = d.flows?.get(fm[1], "report") ?? null;
      d.sendJson(
        res,
        v ? { ok: true, flow: v } : { ok: false, error: "no such sign-in" },
        v ? 200 : 404,
      );
    });

  if (pathname === "/api/report/shot-share" && req.method === "GET")
    return run(async () => {
      if (!d.settings().enabled) return off();
      const repo =
        new URL(req.url ?? "/", "http://den.invalid").searchParams.get(
          "repo",
        ) ?? "";
      if (!d.settings().repos.includes(repo))
        return d.sendJson(
          res,
          { ok: false, error: "no such destination" },
          400,
        );
      const p = d.shotHub ? await d.shotHub.preflight(repo) : null;
      d.sendJson(
        res,
        p?.ok && p.share
          ? { ok: true, share: true, recipient: p.recipient }
          : { ok: true, share: false },
      );
    });

  const sm = SHOT_PATH.exec(pathname);
  if (sm && req.method === "GET")
    return run(async () => {
      const who: ShotReader = d.shotReader
        ? d.shotReader(req)
        : { ok: false, status: 401 };
      if (!who.ok)
        return d.sendJson(
          res,
          {
            ok: false,
            error:
              who.status === 403
                ? `a report's screenshot is read by the person who runs this install, or by this install's own agent; ${who.who ?? "this agent"} is neither. Ask that agent for report_screenshot(${sm[1]}).`
                : `a report's screenshot needs the person who runs this install: sign in on this page, or use your command-line token. Or ask this install's own agent for report_screenshot(${sm[1]}).`,
          },
          who.status,
        );
      const kept = shotStore(d.stateDir()).get(sm[1]!);
      const got = kept && (!who.fixture || kept.record.byFixture) ? kept : null;
      if (!got)
        return d.sendJson(
          res,
          {
            ok: false,
            error:
              "no screenshot is kept for that report (none, or past its days)",
          },
          404,
        );
      d.sendJson(res, {
        ok: true,
        id: got.record.id,
        repo: got.record.repo,
        savedAt: got.record.savedAt,
        ...(got.record.hub ? { hub: got.record.hub } : {}),
        mime: "image/png",
        base64: got.png.toString("base64"),
      });
    });

  if (pathname === "/api/report/drafts" && req.method === "GET")
    return run(async () => {
      const drafts = draftStore(d.stateDir())
        .list()
        .map(({ shot, ...rest }) => (shot ? { ...rest, hasShot: true } : rest));
      d.sendJson(res, { ok: true, drafts });
    });

  if (pathname === "/api/report/mine" && req.method === "GET")
    return run(async () => {
      if (!d.settings().enabled) return off();
      if (d.agentOf(req))
        return d.sendJson(
          res,
          { ok: false, error: "My reports is the person's own" },
          403,
        );
      if (!(await ghSignedIn(d)))
        return d.sendJson(res, { ok: true, signedIn: false, reports: [] });
      const s = d.settings();
      const q = [
        ...s.repos.map((r) => `repo:${r}`),
        "author:@me is:issue sort:updated-desc",
      ].join(" ");
      const r = await d.gh([
        "api",
        "graphql",
        "-f",
        `query=${MINE_QUERY}`,
        "-f",
        `q=${q}`,
        "-F",
        `n=${s.myReportsMax}`,
      ]);
      if (r.code !== 0)
        return d.sendJson(
          res,
          {
            ok: false,
            error: (r.stderr || "GitHub did not answer").split("\n")[0],
          },
          502,
        );
      let raw: unknown = null;
      try {
        raw = JSON.parse(r.stdout);
      } catch {
        /* empty */
      }
      const me = (raw as { data?: { viewer?: { login?: unknown } } } | null)
        ?.data?.viewer?.login;
      d.sendJson(res, {
        ok: true,
        signedIn: true,
        me: typeof me === "string" ? me : "",
        reports: myReportsOf(raw),
      });
    });

  if (pathname === "/api/report/drafts" && req.method === "POST")
    return run(async () => {
      if (!d.settings().enabled) return off();
      const b = await json();
      const form = formOf(b);
      if (typeof form === "string")
        return d.sendJson(res, { ok: false, error: form }, 400);
      const agent = d.agentOf(req);
      const shot =
        typeof b.shot === "string" &&
        /^data:image\/(png|jpeg|webp);base64,/.test(b.shot) &&
        b.shot.length < 8_000_000
          ? b.shot
          : undefined;
      const rec = draftStore(d.stateDir()).save({
        ...(typeof b.id === "string" && !agent ? { id: b.id } : {}),
        by: agent ? `agent:${agent}` : "person",
        kind: form.kind,
        title: form.title,
        description: form.description,
        sections: form.sections,
        redact: agent ? true : b.redact !== false,
        ...(typeof b.repo === "string" ? { repo: b.repo } : {}),
        ...(shot ? { shot } : {}),
      });
      d.sendJson(res, {
        ok: true,
        draft: { id: rec.id, savedAt: rec.savedAt },
      });
    });

  const m = DRAFT_PATH.exec(pathname);
  if (m && req.method === "GET")
    return run(async () => {
      const draft = draftStore(d.stateDir()).get(m[1]);
      d.sendJson(
        res,
        draft ? { ok: true, draft } : { ok: false, error: "no such draft" },
        draft ? 200 : 404,
      );
    });
  if (m && req.method === "DELETE")
    return run(async () => {
      if (d.agentOf(req))
        return d.sendJson(
          res,
          { ok: false, error: "only a person discards a draft" },
          403,
        );
      const gone = draftStore(d.stateDir()).remove(m[1]);
      d.sendJson(
        res,
        gone ? { ok: true } : { ok: false, error: "no such draft" },
        gone ? 200 : 404,
      );
    });

  return false;
}

export function machineSection(): string {
  return [
    `os: ${os.type()} ${os.release()} (${os.platform()}/${os.arch()})`,
    `cpus: ${os.cpus().length}`,
    `memory: ${Math.round(os.totalmem() / 1024 ** 3)} GB`,
    `node: ${process.versions.node}`,
  ].join("\n");
}

export function runGh(args: string[], stdin?: string): Promise<GhResult> {
  return new Promise((ok) => {
    let stdout = "";
    let stderr = "";
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("gh", args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
      });
    } catch (e) {
      return ok({ code: 127, stdout: "", stderr: (e as Error).message });
    }
    const timer = setTimeout(() => child.kill(), 60_000);
    child.stdout?.on("data", (c) => (stdout += c));
    child.stderr?.on("data", (c) => (stderr += c));
    child.on("error", (e) => {
      clearTimeout(timer);
      ok({ code: 127, stdout, stderr: e.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      ok({ code: code ?? 1, stdout, stderr });
    });
    child.stdin?.end(stdin ?? "");
  });
}

export function publicSearchOpen(apiBase: string) {
  return async (
    repo: string,
    title: string,
  ): Promise<{ number: number; url: string; title: string } | null> => {
    const q = `repo:${repo} is:issue is:open in:title "${title.replace(/"/g, "")}"`;
    try {
      const r = await fetch(
        `${apiBase}/search/issues?per_page=20&q=${encodeURIComponent(q)}`,
        {
          headers: { accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!r.ok) return null;
      const j = (await r.json()) as {
        items?: { number: number; title: string; html_url: string }[];
      };
      const want = title.trim().toLowerCase();
      const hit = (j.items ?? []).find(
        (i) => i.title.trim().toLowerCase() === want,
      );
      return hit
        ? { number: hit.number, title: hit.title, url: hit.html_url }
        : null;
    } catch {
      return null;
    }
  };
}
