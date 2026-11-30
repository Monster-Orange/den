
import * as fs from "fs";
import * as path from "path";

export interface SnapshotIndexEntry {
  seq: number;
  action: string;
  url: string;
  path: string | null;
  ts: string;
  failure?: boolean;
  masked?: boolean;
  suppressed?: boolean;
  captureError?: string;
}

export interface PersistOptions {
  action: string;
  url: string;
  capture: (filePath: string) => Promise<void>;
  failure?: boolean;
  masked?: boolean;
  suppress?: boolean;
}

function slugify(action: string): string {
  return (
    action
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "action"
  );
}

export class SnapshotStore {
  private readonly entries: SnapshotIndexEntry[] = [];
  readonly snapshotsDir: string;

  constructor(reportDir: string) {
    this.snapshotsDir = path.join(reportDir, "snapshots");
  }

  get index(): readonly SnapshotIndexEntry[] {
    return this.entries;
  }

  async persist(options: PersistOptions): Promise<SnapshotIndexEntry> {
    const seq = this.entries.length + 1;
    const entry: SnapshotIndexEntry = {
      seq,
      action: options.action,
      url: options.url,
      path: null,
      ts: new Date().toISOString(),
    };
    if (options.failure) entry.failure = true;
    if (options.masked) entry.masked = true;

    if (options.suppress) {
      entry.suppressed = true;
      this.entries.push(entry);
      return entry;
    }

    const name = `${String(seq).padStart(3, "0")}-${slugify(options.action)}${
      options.failure ? "-failure" : ""
    }.png`;
    try {
      fs.mkdirSync(this.snapshotsDir, { recursive: true });
      const filePath = path.join(this.snapshotsDir, name);
      await options.capture(filePath);
      entry.path = filePath;
    } catch (error) {
      entry.captureError =
        error instanceof Error ? error.message : String(error);
    }
    this.entries.push(entry);
    return entry;
  }
}
