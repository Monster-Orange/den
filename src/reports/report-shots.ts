import * as fs from "fs";
import * as path from "path";
import { randomBytes } from "crypto";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const REPORT_ID = /^[a-f0-9]{16}$/;

export const SHOT_KEEP_DAYS_DEFAULT = 30;
export const SHOT_KEEP_DAYS_MIN = 1;
export const SHOT_KEEP_DAYS_MAX = 3650;

export function shotKeepDays(user: unknown): number {
  const r =
    user && typeof user === "object"
      ? (user as { reports?: unknown }).reports
      : undefined;
  const v =
    r && typeof r === "object"
      ? (r as { screenshot_keep_days?: unknown }).screenshot_keep_days
      : undefined;
  return typeof v === "number" &&
    Number.isInteger(v) &&
    v >= SHOT_KEEP_DAYS_MIN &&
    v <= SHOT_KEEP_DAYS_MAX
    ? v
    : SHOT_KEEP_DAYS_DEFAULT;
}

export interface ShotRecord {
  id: string;
  repo: string;
  savedAt: string;
  byFixture?: true;
  hub?: {
    id: string;
    sha256: string;
    expires: string;
    recipient: string;
    confirmed: boolean;
  };
}

const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;
export const MAX_KEPT_BYTES = 8 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function pngOfDataUrl(
  v: unknown,
  maxBytes: number = MAX_KEPT_BYTES,
): Buffer | null {
  if (typeof v !== "string" || v.length > maxBytes * 1.4) return null;
  const m = PNG_DATA_URL.exec(v);
  if (!m) return null;
  const png = Buffer.from(m[1]!, "base64");
  if (png.length > maxBytes || !png.subarray(0, 8).equals(PNG_MAGIC))
    return null;
  return png;
}

export const SHOT_FILE_MAX_BYTES = 5_900_000;

export function shotFileDataUrl(file: string): string {
  let png: Buffer;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) throw new Error("not a file");
    if (st.size > SHOT_FILE_MAX_BYTES)
      throw new Error(
        `larger than ${Math.round(SHOT_FILE_MAX_BYTES / 100_000) / 10} MB`,
      );
    png = fs.readFileSync(file);
  } catch (e) {
    throw new Error(`the screenshot can't be read: ${(e as Error).message}`);
  }
  if (!png.subarray(0, 8).equals(PNG_MAGIC))
    throw new Error("the screenshot must be a PNG file");
  return `data:image/png;base64,${png.toString("base64")}`;
}

export const SHOT_LIMITS = {
  screenshot_max_mb: { def: 8, min: 1, max: 64 },
  hub_screenshot_max_mb: { def: 6, min: 1, max: 64 },
  hub_timeout_seconds: { def: 10, min: 1, max: 300 },
} as const;

export interface ShotLimits {
  keptBytes: number;
  hubBytes: number;
  hubTimeoutMs: number;
}

export function shotLimits(user: unknown): ShotLimits {
  const r =
    user && typeof user === "object"
      ? (user as { reports?: unknown }).reports
      : undefined;
  const of = (k: keyof typeof SHOT_LIMITS): number => {
    const { def, min, max } = SHOT_LIMITS[k];
    const v =
      r && typeof r === "object" ? (r as Record<string, unknown>)[k] : null;
    return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
      ? v
      : def;
  };
  const MB = 1024 * 1024;
  return {
    keptBytes: Math.floor(of("screenshot_max_mb") * MB),
    hubBytes: Math.floor(of("hub_screenshot_max_mb") * MB),
    hubTimeoutMs: Math.round(of("hub_timeout_seconds") * 1000),
  };
}

export function newReportId(): string {
  return randomBytes(8).toString("hex");
}

export function shotStore(stateDir: string) {
  const dir = path.join(stateDir, "reports", "shots");
  const fileOf = (id: string, ext: "png" | "json") => {
    if (!REPORT_ID.test(id)) throw new Error("no such report");
    return path.join(dir, `${id}.${ext}`);
  };
  const readRec = (id: string): ShotRecord | null => {
    try {
      return JSON.parse(
        fs.readFileSync(fileOf(id, "json"), "utf-8"),
      ) as ShotRecord;
    } catch {
      return null;
    }
  };
  return {
    dir,
    save(
      id: string,
      png: Buffer,
      repo: string,
      now = Date.now(),
      o: { byFixture?: boolean } = {},
    ): ShotRecord {
      const had = readRec(id);
      let same = false;
      try {
        same = !!had?.hub && fs.readFileSync(fileOf(id, "png")).equals(png);
      } catch {
        same = false;
      }
      const rec: ShotRecord = {
        id,
        repo,
        savedAt: new Date(now).toISOString(),
        ...(o.byFixture ? { byFixture: true as const } : {}),
        ...(same && had?.hub ? { hub: had.hub } : {}),
      };
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileAtomic(fileOf(id, "png"), png, { mode: 0o600 });
      writeFileAtomic(fileOf(id, "json"), JSON.stringify(rec), { mode: 0o600 });
      return rec;
    },
    recordHub(id: string, hub: NonNullable<ShotRecord["hub"]>): void {
      const rec = readRec(id);
      if (!rec) return;
      writeFileAtomic(fileOf(id, "json"), JSON.stringify({ ...rec, hub }), {
        mode: 0o600,
      });
    },
    get(id: string): { record: ShotRecord; png: Buffer } | null {
      if (!REPORT_ID.test(id)) return null;
      const record = readRec(id);
      if (!record) return null;
      try {
        return { record, png: fs.readFileSync(fileOf(id, "png")) };
      } catch {
        return null;
      }
    },
    sweep(keepDays: number, now = Date.now()): number {
      let names: string[];
      try {
        names = fs.readdirSync(dir);
      } catch {
        return 0;
      }
      const cutoff = now - keepDays * 86_400_000;
      let gone = 0;
      const ids = new Set(
        names
          .map((n) => /^([a-f0-9]{16})\.(png|json)$/.exec(n)?.[1])
          .filter((x): x is string => !!x),
      );
      for (const id of ids) {
        const rec = readRec(id);
        let at = rec ? Date.parse(rec.savedAt) : NaN;
        if (!Number.isFinite(at))
          try {
            at = fs.statSync(path.join(dir, `${id}.png`)).mtimeMs;
          } catch {
            at = 0;
          }
        if (at > cutoff) continue;
        for (const ext of ["png", "json"] as const)
          try {
            fs.unlinkSync(fileOf(id, ext));
          } catch {
            /* empty */
          }
        gone++;
      }
      return gone;
    },
  };
}
