import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { embedDelivery, type Delivery } from "../../hub-link/hub-delivery.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import type { GhGet, GhResponse } from "./gh-http.js";
import type { Watch } from "./watcher.js";

export interface FollowUpDeps {
  get: GhGet;
  relay: (dv: Delivery) => Promise<boolean>;
  watches: () => readonly Watch[];
  retellMinutes: () => number;
  retellTries?: () => number;
  intervalSeconds?: () => number;
  mayCall?: () => boolean;
  noteAnswer?: (r: GhResponse) => void;
  maxOpenHours: () => number;
  now?: () => number;
  file?: string;
  stat?: (p: string) => { mtimeMs: number; size: number } | null;
  readPath?: (agent: string, file: string) => string | null;
}

export interface FileWatchView {
  id: string;
  file: string;
  state: "waiting" | "done";
  note: string;
  createdAt: string;
  size?: number;
  writtenAt?: string;
  delivered: boolean;
  retold: boolean;
  ended: boolean;
}

export type FileWatchResult =
  | { ok: true; watch: FileWatchView }
  | { ok: false; code: "bad_request" | "too_many"; error: string };

type FileState = { mtimeMs: number; size: number };

interface FileWatch {
  id: string;
  agent: string;
  project: string;
  file: string;
  createdAt: number;
  seen?: FileState | null;
  doneAt?: number;
  size?: number;
  mtimeMs?: number;
  text?: string;
  delivered?: boolean;
  retold?: boolean;
  ended?: boolean;
}

interface Try {
  n: number;
  next: number;
}

interface Saved {
  told: Record<string, true>;
  tries: Record<string, Try>;
  files: FileWatch[];
}

const KEEP_MS = 60 * 60_000;
const FILES_PER_AGENT = 20;
const ORIGIN = "Den GitHub watch";

const isBot = (c: unknown): boolean => {
  const u = (c as { user?: { type?: unknown; login?: unknown } })?.user;
  return (
    u?.type === "Bot" ||
    (typeof u?.login === "string" && u.login.endsWith("[bot]"))
  );
};

const isNews = (w: FileWatch, st: FileState): boolean =>
  w.seen === undefined
    ? st.mtimeMs >= w.createdAt
    : st.mtimeMs !== w.seen?.mtimeMs || st.size !== w.seen.size;

const statFile = (p: string) => {
  try {
    const s = fs.lstatSync(p);
    return s.isFile() ? { mtimeMs: s.mtimeMs, size: s.size } : null;
  } catch {
    return null;
  }
};

function readSaved(file: string): Partial<Saved> | undefined {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf-8"));
    return v && typeof v === "object" ? (v as Partial<Saved>) : undefined;
  } catch {
    return undefined;
  }
}

export class WatchFollowUps {
  private told: Record<string, true> = {};
  private tries: Record<string, Try> = {};
  private files: FileWatch[] = [];
  private readonly now: () => number;
  private readonly stat: NonNullable<FollowUpDeps["stat"]>;

  constructor(private readonly d: FollowUpDeps) {
    this.now = d.now ?? Date.now;
    this.stat = d.stat ?? statFile;
    const v = d.file ? readSaved(d.file) : undefined;
    this.told = v?.told && typeof v.told === "object" ? v.told : {};
    this.tries = v?.tries && typeof v.tries === "object" ? v.tries : {};
    this.files = Array.isArray(v?.files) ? v.files : [];
  }

  watchFile(a: {
    agent: string;
    project: string;
    file: string;
  }): FileWatchResult {
    const f = a.file;
    if (
      typeof f !== "string" ||
      f.length > 1024 ||
      f.includes("\0") ||
      !path.isAbsolute(f) ||
      path.normalize(f) !== f
    )
      return {
        ok: false,
        code: "bad_request",
        error: "file: a file's absolute path, with no .. in it",
      };
    const mine = this.files.filter((w) => w.agent === a.agent && !w.doneAt);
    const open = mine.find((w) => w.file === f);
    if (open) return { ok: true, watch: this.view(open) };
    if (mine.length >= FILES_PER_AGENT)
      return {
        ok: false,
        code: "too_many",
        error: `You watch ${FILES_PER_AGENT} files already; cancel one with github_watch_cancel first.`,
      };
    const w: FileWatch = {
      id: `fw-${crypto.randomBytes(4).toString("hex")}`,
      agent: a.agent,
      project: a.project,
      file: f,
      createdAt: this.now(),
    };
    const real = this.agentPath(w);
    if (real !== null) w.seen = this.stat(real);
    this.files.push(w);
    this.save();
    return { ok: true, watch: this.view(w) };
  }

  list(agent: string): FileWatchView[] {
    return this.files.filter((w) => w.agent === agent).map((w) => this.view(w));
  }

  cancel(agent: string, id: string): boolean {
    const n = this.files.length;
    this.files = this.files.filter((w) => !(w.agent === agent && w.id === id));
    if (this.files.length === n) return false;
    this.save();
    return true;
  }

  async tick(): Promise<void> {
    const now = this.now();
    const wait = this.d.retellMinutes() * 60_000;
    let changed = await this.checkFiles(now, wait);
    for (const w of this.d.watches()) {
      if (this.told[w.id] || !this.due(w, now, wait)) continue;
      if ((this.tries[w.id]?.next ?? 0) > now) continue;
      if (!this.mayCall()) break;
      const verdict = await this.stillWaiting(w);
      if (verdict === "paused") break;
      if (verdict === "later") {
        this.tryLater(w.id, now);
        changed = true;
        continue;
      }
      delete this.tries[w.id];
      if (verdict === "acted") {
        this.told[w.id] = true;
        changed = true;
        continue;
      }
      const m = Math.round((now - w.doneAt!) / 60_000);
      const ok = await this.tell(
        `github-watch-${w.id}-again`,
        w,
        `Den: still waiting after ${m} minutes, with no new push or comment on it: ${w.text!.replace(/^Den: /, "")}`,
      );
      if (ok) {
        this.told[w.id] = true;
        changed = true;
      }
    }
    const live = new Set(this.d.watches().map((w) => w.id));
    for (const id of Object.keys(this.told))
      if (!live.has(id)) {
        delete this.told[id];
        changed = true;
      }
    for (const id of Object.keys(this.tries))
      if (!live.has(id)) {
        delete this.tries[id];
        changed = true;
      }
    const before = this.files.length;
    this.files = this.files.filter(
      (w) => !(w.doneAt && w.doneAt + KEEP_MS < now && w.delivered),
    );
    if (changed || this.files.length !== before) this.save();
  }

  private due(w: Watch, now: number, wait: number): boolean {
    return (
      w.kind === "pr" &&
      w.phase === "done" &&
      !!w.delivered &&
      !!w.head &&
      !!w.doneAt &&
      !!w.text?.startsWith(`Den: GitHub watch ${w.id} finished:`) &&
      now - w.doneAt >= wait &&
      !this.d
        .watches()
        .some(
          (o) =>
            o !== w &&
            o.agent === w.agent &&
            o.kind === "pr" &&
            o.number === w.number &&
            o.repo.toLowerCase() === w.repo.toLowerCase() &&
            o.createdAt > w.doneAt!,
        )
    );
  }

  private agentPath(w: FileWatch): string | null {
    if (!this.d.readPath) return w.file;
    try {
      return this.d.readPath(w.agent, w.file);
    } catch {
      return null;
    }
  }

  private mayCall(): boolean {
    return this.d.mayCall?.() ?? true;
  }

  private tryLater(id: string, now: number): void {
    const n = (this.tries[id]?.n ?? 0) + 1;
    if (n >= (this.d.retellTries?.() ?? 5)) {
      this.told[id] = true;
      delete this.tries[id];
      return;
    }
    const step = (this.d.intervalSeconds?.() ?? 60) * 1000;
    this.tries[id] = { n, next: now + step * 2 ** (n - 1) };
  }

  private async ask(p: string): Promise<GhResponse> {
    let r: GhResponse;
    try {
      r = await this.d.get(p);
    } catch (e) {
      r = { status: 0, headers: {}, body: null, error: String(e) };
    }
    this.d.noteAnswer?.(r);
    return r;
  }

  private async stillWaiting(
    w: Watch,
  ): Promise<"yes" | "acted" | "later" | "paused"> {
    const pr = await this.ask(`repos/${w.repo}/pulls/${w.number}`);
    if (pr.status === 404 || pr.status === 410) return "acted";
    if (pr.status !== 200) return this.mayCall() ? "later" : "paused";
    const b = pr.body as {
      state?: unknown;
      merged?: unknown;
      head?: { sha?: unknown };
    };
    if (b?.state !== "open" || b.merged === true || b.head?.sha !== w.head)
      return "acted";
    const since = new Date(w.doneAt!).toISOString();
    if (!this.mayCall()) return "paused";
    const cs = await this.ask(
      `repos/${w.repo}/issues/${w.number}/comments?since=${since}&per_page=100`,
    );
    if (cs.status !== 200 || !Array.isArray(cs.body))
      return this.mayCall() ? "later" : "paused";
    const people = cs.body.filter(
      (c: { created_at?: unknown }) =>
        !isBot(c) && Date.parse(String(c?.created_at)) >= w.doneAt!,
    );
    return people.length ? "acted" : "yes";
  }

  private async checkFiles(now: number, wait: number): Promise<boolean> {
    let changed = false;
    const maxMs = this.d.maxOpenHours() * 3600_000;
    for (const w of this.files) {
      if (!w.doneAt) {
        const real = this.agentPath(w);
        const st = real === null ? null : this.stat(real);
        if (st && isNews(w, st)) {
          w.doneAt = now;
          w.size = st.size;
          w.mtimeMs = st.mtimeMs;
          w.text = `Den: file watch ${w.id}: ${w.file} was written at ${new Date(st.mtimeMs).toISOString()} (${st.size} bytes).`;
          changed = true;
        } else if (now - w.createdAt >= maxMs) {
          w.doneAt = now;
          w.ended = true;
          w.text = `Den: file watch ${w.id} ended: ${w.file} wasn't written in ${this.d.maxOpenHours()} hours (github.watch_max_open_hours). Watch it again if you still need it.`;
          changed = true;
        }
      }
      if (w.doneAt && !w.delivered && w.text) {
        if (await this.tell(`file-watch-${w.id}`, w, w.text)) {
          w.delivered = true;
          changed = true;
        }
        continue;
      }
      if (
        w.delivered &&
        !w.ended &&
        !w.retold &&
        now - w.doneAt! >= wait &&
        !this.files.some(
          (o) =>
            o !== w &&
            o.agent === w.agent &&
            o.file === w.file &&
            o.createdAt > w.doneAt!,
        )
      ) {
        const m = Math.round((now - w.doneAt!) / 60_000);
        if (
          await this.tell(
            `file-watch-${w.id}-again`,
            w,
            `Den: still waiting after ${m} minutes: ${w.text!.replace(/^Den: /, "")}`,
          )
        ) {
          w.retold = true;
          changed = true;
        }
      }
    }
    return changed;
  }

  private async tell(
    id: string,
    w: { agent: string; project: string },
    text: string,
  ): Promise<boolean> {
    try {
      return await this.d.relay(
        embedDelivery({
          id,
          agent: w.agent,
          project: w.project,
          origin: ORIGIN,
          text: text.replace(/[\r\n]+/g, " "),
          at: this.now(),
        }),
      );
    } catch {
      return false;
    }
  }

  private view(w: FileWatch): FileWatchView {
    return {
      id: w.id,
      file: w.file,
      state: w.doneAt ? "done" : "waiting",
      note: w.doneAt
        ? (w.text ?? "")
        : "Den tells you once the file is written after you asked.",
      createdAt: new Date(w.createdAt).toISOString(),
      ...(w.size === undefined ? {} : { size: w.size }),
      ...(w.mtimeMs === undefined
        ? {}
        : { writtenAt: new Date(w.mtimeMs).toISOString() }),
      delivered: !!w.delivered,
      retold: !!w.retold,
      ended: !!w.ended,
    };
  }

  private save(): void {
    if (!this.d.file) return;
    try {
      fs.mkdirSync(path.dirname(this.d.file), { recursive: true });
      writeFileAtomic(
        this.d.file,
        JSON.stringify({
          told: this.told,
          tries: this.tries,
          files: this.files,
        }) + "\n",
        { mode: 0o600 },
      );
    } catch {
      return;
    }
  }
}
