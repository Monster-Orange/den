import { describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import {
  browserLoadFailed,
  PageNotLoaded,
  retryUnloaded,
  serverAnswers,
} from "./helpers/page-load.js";

const BROKE = "WebKit encountered an internal error";
const at = (path: string, why = BROKE) =>
  `2075 ms requestfailed http://localhost:33447${path} ${why}`;

function attempts(results: (Error | string)[], alive = true) {
  const said: string[] = [];
  let calls = 0;
  const run = retryUnloaded(
    "webkit / @390x800",
    async () => {
      const r = results[calls++];
      if (r instanceof Error) throw r;
      return r;
    },
    async () => alive,
    (l) => said.push(l),
  );
  return { run, said, calls: () => calls };
}

describe("a page the browser failed to load (issue 2273)", () => {
  it.each(["/page-frame/ui/shell.js?v=1", "/kit/base.css?v=1"])(
    "%s failing inside the browser is a load failure",
    (path) => {
      expect(browserLoadFailed([at(path)])).toBe(true);
    },
  );

  it.each([
    ["no failed request", []],
    ["a cancelled script", [at("/shell.js", "Load request cancelled")]],
    ["a script the server refused", ["9 ms response 404 http://x/shell.js"]],
    ["only the manifest", [at("/site.webmanifest")]],
    ["a script error", [`9 ms pageerror ${BROKE} in /shell.js`]],
  ])("%s is not one", (_name, trace) => {
    expect(browserLoadFailed(trace as string[])).toBe(false);
  });

  it("is loaded once more, and the output says so", async () => {
    const a = attempts([new PageNotLoaded("first"), "loaded"]);
    await expect(a.run).resolves.toBe("loaded");
    expect(a.calls()).toBe(2);
    expect(a.said).toHaveLength(1);
    expect(a.said[0]).toContain("webkit / @390x800");
  });

  it("fails when the second load fails too", async () => {
    const second = new PageNotLoaded("second");
    const a = attempts([new PageNotLoaded("first"), second, "never"]);
    await expect(a.run).rejects.toBe(second);
    expect(a.calls()).toBe(2);
  });

  it("a wrong page is not loaded again", async () => {
    const wrong = new Error("no dock");
    const a = attempts([wrong, "never"]);
    await expect(a.run).rejects.toBe(wrong);
    expect(a.calls()).toBe(1);
    expect(a.said).toEqual([]);
  });

  it("is not loaded again when Den's server is gone", async () => {
    const first = new PageNotLoaded("first");
    const a = attempts([first, "never"], false);
    await expect(a.run).rejects.toMatchObject({
      name: "ServerGone",
      cause: first,
    });
    expect(a.calls()).toBe(1);
  });
});

describe("Den's server is running and answers (issue 2273)", () => {
  const running = { exitCode: null, signalCode: null };
  async function withServer<T>(use: (url: string) => Promise<T>): Promise<T> {
    const s = http.createServer((_q, r) => r.writeHead(401).end());
    await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
    try {
      return await use(
        `http://127.0.0.1:${(s.address() as AddressInfo).port}/`,
      );
    } finally {
      await new Promise((done) => s.close(done));
    }
  }

  it("counts any answer", async () => {
    await withServer(async (url) => {
      await expect(serverAnswers(running, url)).resolves.toBe(true);
    });
  });

  it.each([
    ["exited", { exitCode: 1, signalCode: null }],
    ["killed", { exitCode: null, signalCode: "SIGKILL" as const }],
    ["never started", undefined],
  ])("is false when the process %s", async (_name, proc) => {
    await withServer(async (url) => {
      await expect(serverAnswers(proc, url)).resolves.toBe(false);
    });
  });

  it("is false when nothing answers", async () => {
    const url = await withServer(async (u) => u);
    await expect(serverAnswers(running, url)).resolves.toBe(false);
  });
});
