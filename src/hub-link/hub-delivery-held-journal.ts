import type { Delivery } from "./hub-delivery.js";
import type { JournalEntry } from "./hub-delivery-journal.js";

const FIRST_GAP_MS = 60_000;
const MAX_GAP_MS = 3_600_000;

const END = new Set<JournalEntry["outcome"]>([
  "done",
  "failed",
  "no-answer",
  "refused",
  "passed",
]);

type Row = { at: number; gap: number; skipped: number };

export class HeldJournal {
  private readonly rows = new Map<string, Map<string, Row>>();
  private readonly seen = new Set<string>();
  private readonly last = new Map<string, string>();

  constructor(
    private readonly now: () => number,
    private readonly note: (
      id: string,
      outcome: JournalEntry["outcome"],
      dv: Delivery,
      why: string,
      count?: number,
    ) => void,
  ) {}

  see(id: string, outcome: JournalEntry["outcome"]): void {
    if (outcome === "received") this.seen.add(id);
    else if (outcome === "typed") this.last.delete(id);
    else if (END.has(outcome)) {
      this.last.delete(id);
      this.rows.delete(id);
      this.seen.delete(id);
    }
  }

  changed(id: string, code: string): boolean {
    if (this.last.get(id) === code) return false;
    this.last.set(id, code);
    return true;
  }

  held(dv: Delivery, code: string): void {
    if (!this.seen.has(dv.id)) this.note(dv.id, "received", dv, "restored");
    const rows = this.rows.get(dv.id) ?? new Map<string, Row>();
    this.rows.set(dv.id, rows);
    const now = this.now();
    const r = rows.get(code);
    if (!r) {
      rows.set(code, { at: now, gap: FIRST_GAP_MS, skipped: 0 });
      this.note(dv.id, "held", dv, code);
    } else if (now - r.at >= r.gap) {
      this.note(dv.id, "held", dv, code, r.skipped + 1);
      r.at = now;
      r.gap = Math.min(r.gap * 2, MAX_GAP_MS);
      r.skipped = 0;
    } else r.skipped++;
  }
}
