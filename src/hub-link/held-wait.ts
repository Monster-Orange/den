import type { Delivery } from "./hub-delivery.js";

export function waitedSeconds(batch: Delivery[], now: number): number {
  const oldest = Math.min(
    ...batch.map((dv) => {
      const t = Date.parse(dv.createdAt);
      return Number.isFinite(t) ? t : now;
    }),
  );
  return Math.max(0, Math.round((now - oldest) / 1000));
}

export class HeldWaits {
  private readonly first = new Map<string, number>();

  held(id: string, now: number): void {
    if (!this.first.has(id)) this.first.set(id, now);
  }

  typed(
    id: string,
    agent: string,
    now: number,
    log?: (line: string) => void,
  ): void {
    const at = this.first.get(id);
    if (at === undefined) return;
    this.first.delete(id);
    log?.(
      `hub delivery: held ${id} for ${agent} delivered after ${Math.round((now - at) / 1000)}s`,
    );
  }
}

export function isQueued(queue: Map<string, Delivery[]>, id: string): boolean {
  return [...queue.values()].some((q) => q.some((dv) => dv.id === id));
}
