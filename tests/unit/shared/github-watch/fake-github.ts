import type {
  GhGet,
  GhResponse,
} from "../../../../src/github/watch/gh-http.js";

export interface FakeRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch?: string;
  display_title?: string;
  check_suite_id: number;
  run_attempt?: number;
  workflow_id?: number;
  event?: string;
  created_at?: string;
  pull_requests?: { number: number }[];
}

export interface FakeJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  attempt?: number;
}

export interface FakeCheck {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  suite: number;
  started_at?: string;
}

export interface FakeComment {
  login: string;
  type?: "User" | "Bot";
  created_at: string;
}

export class FakeGithub {
  calls: string[] = [];
  prs = new Map<string, { head: string; state: string }>();
  runs = new Map<string, FakeRun[]>();
  checks = new Map<string, FakeCheck[]>();
  jobs = new Map<string, FakeJob[]>();
  comments = new Map<string, FakeComment[]>();
  remaining = 4000;
  limit = 5000;
  reset = 0;
  next: Partial<GhResponse>[] = [];

  constructor(now: () => number) {
    this.reset = Math.floor(now() / 1000) + 3600;
  }

  pr(repo: string, n: number, head: string, state = "open"): void {
    this.prs.set(`${repo}#${n}`, { head, state });
  }
  run(repo: string, r: FakeRun): void {
    const l = this.runs.get(repo) ?? [];
    const i = l.findIndex((x) => x.id === r.id);
    this.runs.set(repo, i < 0 ? [...l, r] : l.map((x, j) => (j === i ? r : x)));
  }
  check(repo: string, sha: string, c: FakeCheck): void {
    const k = `${repo}@${sha}`;
    const l = this.checks.get(k) ?? [];
    this.checks.set(k, [...l.filter((x) => x.id !== c.id), c]);
  }

  job(repo: string, run: number, j: FakeJob): void {
    const k = `${repo}#${run}`;
    const l = this.jobs.get(k) ?? [];
    this.jobs.set(k, [
      ...l.filter(
        (x) => !(x.id === j.id && (x.attempt ?? 1) === (j.attempt ?? 1)),
      ),
      j,
    ]);
  }

  comment(repo: string, n: number, c: FakeComment): void {
    const k = `${repo}#${n}`;
    this.comments.set(k, [...(this.comments.get(k) ?? []), c]);
  }

  headers(): Record<string, string> {
    return {
      "x-ratelimit-remaining": String(this.remaining),
      "x-ratelimit-limit": String(this.limit),
      "x-ratelimit-reset": String(this.reset),
    };
  }

  get: GhGet = async (path) => {
    this.calls.push(path);
    const once = this.next.shift();
    if (once)
      return {
        status: once.status ?? 200,
        headers: { ...this.headers(), ...(once.headers ?? {}) },
        body: once.body ?? {},
      };
    const ok = (body: unknown): GhResponse => {
      this.remaining = Math.max(0, this.remaining - 1);
      return { status: 200, headers: this.headers(), body };
    };
    const missing: GhResponse = {
      status: 404,
      headers: this.headers(),
      body: { message: "Not Found" },
    };
    let m = /^repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/.exec(path);
    if (m) {
      const p = this.prs.get(`${m[1]}#${m[2]}`);
      return p
        ? ok({
            number: Number(m[2]),
            state: p.state === "merged" ? "closed" : p.state,
            merged: p.state === "merged",
            merged_at: p.state === "merged" ? "2030-01-01T12:30:00Z" : null,
            head: { sha: p.head },
            html_url: `https://github.example/${m[1]}/pull/${m[2]}`,
          })
        : missing;
    }
    m = /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments\?(.*)$/.exec(path);
    if (m) {
      const since = Date.parse(new URLSearchParams(m[3]).get("since") ?? "");
      return ok(
        (this.comments.get(`${m[1]}#${m[2]}`) ?? [])
          .filter((c) => !(Date.parse(c.created_at) < since))
          .map((c) => ({
            user: { login: c.login, type: c.type ?? "User" },
            created_at: c.created_at,
            updated_at: c.created_at,
          })),
      );
    }
    m = /^repos\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/jobs\?(.*)$/.exec(path);
    if (m) {
      const r = (this.runs.get(m[1]) ?? []).find((x) => x.id === Number(m![2]));
      if (!r) return missing;
      const q = new URLSearchParams(m[3]);
      const all = this.jobs.get(`${m[1]}#${m[2]}`) ?? [];
      const top = Math.max(1, ...all.map((j) => j.attempt ?? 1));
      const l =
        q.get("filter") === "all"
          ? all
          : all.filter((j) => (j.attempt ?? 1) === top);
      const page = paged(l, q);
      return ok({
        total_count: l.length,
        jobs: page.map((j) => ({
          id: j.id,
          run_id: r.id,
          run_attempt: j.attempt ?? 1,
          name: j.name,
          status: j.status,
          conclusion: j.conclusion,
          html_url: `https://github.example/${m![1]}/actions/runs/${r.id}/job/${j.id}`,
        })),
      });
    }
    m = /^repos\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)$/.exec(path);
    if (m) {
      const r = (this.runs.get(m[1]) ?? []).find((x) => x.id === Number(m![2]));
      return r ? ok(this.runView(m[1], r)) : missing;
    }
    m = /^repos\/([^/]+\/[^/]+)\/actions\/runs\?/.exec(path);
    if (m) {
      const q0 = new URLSearchParams(path.slice(path.indexOf("?") + 1));
      const sha = q0.get("head_sha");
      const l = (this.runs.get(m[1]) ?? []).filter(
        (r) => !sha || r.head_sha === sha,
      );
      const q = new URLSearchParams(path.slice(path.indexOf("?") + 1));
      const per = Number(q.get("per_page") ?? 30);
      return ok({
        total_count: l.length,
        workflow_runs: [...l]
          .reverse()
          .slice(0, per)
          .map((r) => this.runView(m![1], r)),
      });
    }
    m = /^repos\/([^/]+\/[^/]+)\/commits\/([0-9a-f]+)\/check-runs\?(.*)$/.exec(
      path,
    );
    if (m) {
      const l = this.checks.get(`${m[1]}@${m[2]}`) ?? [];
      return ok({
        total_count: l.length,
        check_runs: paged(l, new URLSearchParams(m[3])).map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          conclusion: c.conclusion,
          html_url: `https://github.example/${m![1]}/runs/${c.id}`,
          check_suite: { id: c.suite },
          ...(c.started_at ? { started_at: c.started_at } : {}),
        })),
      });
    }
    return missing;
  };

  private runView(repo: string, r: FakeRun) {
    return {
      ...r,
      run_attempt: r.run_attempt ?? 1,
      event: r.event ?? "pull_request",
      html_url: `https://github.example/${repo}/actions/runs/${r.id}`,
    };
  }
}

function paged<T>(l: T[], q: URLSearchParams): T[] {
  const per = Number(q.get("per_page") ?? 30);
  const page = Number(q.get("page") ?? 1);
  return l.slice((page - 1) * per, page * per);
}
