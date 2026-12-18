import { describe, expect, it, jest } from "@jest/globals";
import { createDenQuery } from "../../../src/ui/islands/query/den-query.js";

const SETTINGS = ["settings"] as const;
const AGENTS_ROW = ["agents", "limits"] as const;

describe("2947: the page's one client cache", () => {
  it("get reads once and shares the answer between callers", async () => {
    const q = createDenQuery();
    const fetcher = jest.fn(async () => ({ resume: 4 }));
    const [a, b] = await Promise.all([
      q.get(SETTINGS, fetcher),
      q.get(SETTINGS, fetcher),
    ]);
    expect(a).toEqual({ resume: 4 });
    expect(b).toBe(a);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("a save puts the saved value into its key and tells every watcher of it, with no second read", async () => {
    const q = createDenQuery();
    const read = jest.fn(async () => ({ resume: 4 }));
    await q.get(SETTINGS, read);
    const seenByPane: unknown[] = [];
    const seenByPage: unknown[] = [];
    q.onChange(SETTINGS, (d) => seenByPane.push(d));
    q.onChange(SETTINGS, (d) => seenByPage.push(d));
    const save = q.save<{ resume: number }, number>(SETTINGS, async (n) => ({
      resume: n,
    }));
    await save(8);
    expect(seenByPane.at(-1)).toEqual({ resume: 8 });
    expect(seenByPage.at(-1)).toEqual({ resume: 8 });
    expect(await q.get(SETTINGS, read)).toEqual({ resume: 8 });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a save also refreshes the other keys that show the value", async () => {
    const q = createDenQuery();
    let server = 4;
    const readLimits = jest.fn(async () => ({ resume: server }));
    await q.get(AGENTS_ROW, readLimits);
    const seen: unknown[] = [];
    q.onChange(AGENTS_ROW, (d) => seen.push(d));
    const save = q.save<{ resume: number }, number>(
      SETTINGS,
      async (n) => {
        server = n;
        return { resume: n };
      },
      { also: [AGENTS_ROW] },
    );
    await save(8);
    await q.settled();
    expect(seen.at(-1)).toEqual({ resume: 8 });
    expect(readLimits).toHaveBeenCalledTimes(2);
  });

  it("a failed save changes nothing and says why", async () => {
    const q = createDenQuery();
    await q.get(SETTINGS, async () => ({ resume: 4 }));
    const seen: unknown[] = [];
    q.onChange(SETTINGS, (d) => seen.push(d));
    const save = q.save<{ resume: number }, number>(SETTINGS, async () => {
      throw new Error("not_saved");
    });
    await expect(save(9)).rejects.toThrow("not_saved");
    expect(seen).toEqual([]);
    expect(q.client.getQueryData(SETTINGS)).toEqual({ resume: 4 });
  });

  it("onChange stops when its unsubscribe is called", async () => {
    const q = createDenQuery();
    await q.get(SETTINGS, async () => ({ resume: 4 }));
    const seen: unknown[] = [];
    const off = q.onChange(SETTINGS, (d) => seen.push(d));
    off();
    await q.save<{ resume: number }, number>(SETTINGS, async (n) => ({
      resume: n,
    }))(8);
    expect(seen).toEqual([]);
  });
});
