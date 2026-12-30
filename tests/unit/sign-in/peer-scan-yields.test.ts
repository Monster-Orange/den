import { describe, expect, it } from "@jest/globals";
import { loopbackPeerFind } from "../../../src/sign-in/peer-process.js";

const PORT = 50123;
const TO = 4321;
const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
const row = (inode: number) =>
  `   0: 0100007F:${hex(PORT)} 0100007F:${hex(TO)} 01 00000000:00000000 00:00000000 00000000  1000        0 ${inode}`;
const PROCS = 60;
const FDS = 20;
const SELF = 999_999;

const spin = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};

function fake(holders: number[]) {
  const seen = { links: 0 };
  return {
    seen,
    deps: {
      platform: "linux" as const,
      self: SELF,
      read: (p: string) => {
        if (p === "/proc/net/tcp") return `head\n${row(77)}\n`;
        const stat = /^\/proc\/(\d+)\/stat$/.exec(p);
        if (stat) return `${stat[1]} (x) S 1 0`;
        throw new Error("absent");
      },
      readdir: (p: string) =>
        p === "/proc"
          ? Array.from({ length: PROCS }, (_, i) => String(1000 + i))
          : Array.from({ length: FDS }, (_, i) => String(i)),
      readlink: (p: string) => {
        seen.links++;
        spin(0.05);
        const [, pid, fd] = /^\/proc\/(\d+)\/fd\/(\d+)$/.exec(p)!;
        return holders.includes(Number(pid)) && fd === String(FDS - 1)
          ? "socket:[77]"
          : "pipe:[1]";
      },
    },
  };
}

describe("the Linux peer scan lets other work run", () => {
  it("a timer fires while it reads the processes", async () => {
    const f = fake([1000 + PROCS - 1]);
    let linksWhenFired = -1;
    const timer = setTimeout(() => (linksWhenFired = f.seen.links), 0);
    const found = await loopbackPeerFind(PORT, TO, f.deps);
    clearTimeout(timer);
    expect(found).toEqual({ line: [1000 + PROCS - 1, 1] });
    expect(linksWhenFired).toBeGreaterThanOrEqual(0);
    expect(linksWhenFired).toBeLessThan(f.seen.links);
  });

  it("a timer fires across a run of processes it may not read", async () => {
    const f = fake([]);
    let refused = 0;
    let refusedWhenFired = -1;
    f.deps.readdir = (p: string) => {
      if (p === "/proc")
        return Array.from({ length: PROCS * 10 }, (_, i) => String(1000 + i));
      refused++;
      spin(0.05);
      throw new Error("EACCES");
    };
    const timer = setTimeout(() => (refusedWhenFired = refused), 0);
    const found = await loopbackPeerFind(PORT, TO, f.deps);
    clearTimeout(timer);
    expect(found).toEqual({ miss: "none" });
    expect(refused).toBe(PROCS * 10);
    expect(refusedWhenFired).toBeGreaterThanOrEqual(0);
    expect(refusedWhenFired).toBeLessThan(refused);
  });

  it("a timer fires while it reads one process with many files", async () => {
    const f = fake([]);
    const files = FDS * PROCS;
    f.deps.readdir = (p: string) =>
      p === "/proc"
        ? ["1000"]
        : Array.from({ length: files }, (_, i) => String(i));
    let linksWhenFired = -1;
    const timer = setTimeout(() => (linksWhenFired = f.seen.links), 0);
    await loopbackPeerFind(PORT, TO, f.deps);
    clearTimeout(timer);
    expect(f.seen.links).toBe(files);
    expect(linksWhenFired).toBeGreaterThanOrEqual(0);
    expect(linksWhenFired).toBeLessThan(files);
  });

  it("still reads every process, so a second holder is not missed", async () => {
    const f = fake([1000, 1000 + PROCS - 1]);
    expect(await loopbackPeerFind(PORT, TO, f.deps)).toEqual({
      miss: "several",
      lines: [
        [1000, 1],
        [1000 + PROCS - 1, 1],
      ],
    });
    expect(f.seen.links).toBe(PROCS * FDS);
  });

  it("no holder is none; an unreadable /proc is failed", async () => {
    expect(await loopbackPeerFind(PORT, TO, fake([]).deps)).toEqual({
      miss: "none",
    });
    const broken = fake([]);
    broken.deps.readdir = () => {
      throw new Error("denied");
    };
    expect(await loopbackPeerFind(PORT, TO, broken.deps)).toEqual({
      miss: "failed",
    });
  });
});
