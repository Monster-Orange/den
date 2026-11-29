import * as fs from "fs";
import * as path from "path";

export interface UploadSettings {
  maxBytes: number;
  keepDays: number;
  dir: string | null;
}

export const UPLOAD_DEFAULTS: UploadSettings = {
  maxBytes: 25 * 1024 * 1024,
  keepDays: 7,
  dir: null,
};

const MAX_MAX_BYTES = 4 * 1024 * 1024 * 1024;

function isMapping(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function uploadsBlock(v: unknown): UploadSettings {
  const out = { ...UPLOAD_DEFAULTS };
  if (v === undefined || v === null) return out;
  if (!isMapping(v))
    throw new Error(
      `agents.uploads: must be a mapping of max_bytes, keep_days, dir (got ${JSON.stringify(v)})`,
    );
  for (const [k, x] of Object.entries(v)) {
    if (k === "max_bytes") {
      if (
        typeof x !== "number" ||
        !Number.isInteger(x) ||
        x < 1 ||
        x > MAX_MAX_BYTES
      )
        throw new Error(
          `agents.uploads.max_bytes: must be a whole number of bytes from 1 to ${MAX_MAX_BYTES} (got ${JSON.stringify(x)})`,
        );
      out.maxBytes = x;
    } else if (k === "keep_days") {
      if (typeof x !== "number" || !Number.isFinite(x) || x <= 0 || x > 3650)
        throw new Error(
          `agents.uploads.keep_days: must be a number of days, above 0 and at most 3650 (got ${JSON.stringify(x)})`,
        );
      out.keepDays = x;
    } else if (k === "dir") {
      if (typeof x !== "string" || !path.isAbsolute(x))
        throw new Error(
          `agents.uploads.dir: must be an absolute path (got ${JSON.stringify(x)})`,
        );
      out.dir = path.normalize(x);
    } else
      throw new Error(
        `agents.uploads.${k}: unknown key (agents.uploads takes max_bytes, keep_days, dir)`,
      );
  }
  return out;
}

export const UPLOAD_SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function safeUploadName(name: string): string {
  const base = String(name ?? "")
    .split(/[\\/]/)
    .pop()!
    .normalize("NFC");
  let s = base
    .replace(/[^\p{L}\p{N} ._+@()-]/gu, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "");
  if (s.length > 100) {
    const ext = path.extname(s).slice(0, 16);
    s = s.slice(0, 100 - ext.length) + ext;
  }
  return s || "file";
}

function stamp(at: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    `${at.getUTCFullYear()}${p(at.getUTCMonth() + 1)}${p(at.getUTCDate())}-` +
    `${p(at.getUTCHours())}${p(at.getUTCMinutes())}${p(at.getUTCSeconds())}-${p(at.getUTCMilliseconds(), 3)}`
  );
}

export function uploadsRoot(s: UploadSettings, stateDir: string): string {
  return s.dir ?? path.join(stateDir, "uploads");
}

export function uploadPath(
  root: string,
  sessionId: string,
  name: string,
  at: Date,
): string {
  if (!UPLOAD_SESSION_RE.test(sessionId))
    throw new Error(`not a session id: ${JSON.stringify(sessionId)}`);
  const dir = path.join(root, sessionId);
  const file = path.join(dir, `${stamp(at)}-${safeUploadName(name)}`);
  if (path.dirname(file) !== dir) throw new Error("upload path escapes");
  return file;
}

export function shellQuote(p: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(p)) return p;
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

export function pruneUploads(
  root: string,
  keepDays: number,
  now: number = Date.now(),
): number {
  const cutoff = now - keepDays * 24 * 60 * 60 * 1000;
  let gone = 0;
  let sessions: fs.Dirent[];
  try {
    sessions = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const d of sessions) {
    if (!d.isDirectory() || !UPLOAD_SESSION_RE.test(d.name)) continue;
    const dir = path.join(root, d.name);
    let files: fs.Dirent[];
    try {
      files = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    let left = files.length;
    for (const f of files) {
      if (!f.isFile()) continue;
      const file = path.join(dir, f.name);
      try {
        if (fs.lstatSync(file).mtimeMs < cutoff) {
          fs.unlinkSync(file);
          gone++;
          left--;
        }
      } catch {
        /* empty */
      }
    }
    if (left === 0)
      try {
        fs.rmdirSync(dir);
      } catch {
        /* empty */
      }
  }
  return gone;
}

export interface UploadEntry {
  path: string;
  name: string;
  bytes: number;
  at: number;
}

export function listUploads(root: string, sessionId: string): UploadEntry[] {
  if (!UPLOAD_SESSION_RE.test(sessionId)) return [];
  const dir = path.join(root, sessionId);
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: UploadEntry[] = [];
  for (const d of names) {
    if (!d.isFile() || d.name.endsWith(".part")) continue;
    const file = path.join(dir, d.name);
    try {
      const st = fs.lstatSync(file);
      out.push({ path: file, name: d.name, bytes: st.size, at: st.mtimeMs });
    } catch {
      /* empty */
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
