import { describe, expect, it, jest } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import {
  browserLoadFailed,
  PageNotLoaded,
  retryUnloaded,
  serverAnswers,
  openLoaded,
  reloadable,
} from "./helpers/page-load.js";
import { openSettingsAt } from "./helpers/settings-popup.js";
import { signInPage } from "./helpers/signed-in.js";
import { startAgentsPageServer } from "./helpers/agents-page-server.js";
import type { Page } from "playwright";

const SERVER_START_MS = 60_000;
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

describe("WebKit's own error, loaded once more only if Den's server answered 200 or never saw it (issue 2301)", () => {
  const PAGE = "/?settings=general";
  it.each([
    ["the page itself, answered 200", [at(PAGE)], [`200 ${PAGE}`]],
    ["the page itself, never reached the server", [at(PAGE)], []],
    ["a page path, answered 200", [at("/settings")], ["200 /settings"]],
    ["a script, answered 200", [at("/i18n/en.js")], ["200 /i18n/en.js"]],
    ["a script, never reached the server", [at("/kit/base.css?v=1")], []],
  ])("%s: loaded once more", (_n, trace, requests) => {
    expect(reloadable(trace, requests)).toBe(true);
  });

  it.each([
    ["the page, the server answered 500", [at(PAGE)], [`500 ${PAGE}`]],
    ["the page, the server answered 404", [at(PAGE)], [`404 ${PAGE}`]],
    ["the page, the server cut the connection", [at(PAGE)], [`cut ${PAGE}`]],
    [
      "the page answered 200, a script the server answered 404",
      [at(PAGE), at("/x.js")],
      [`200 ${PAGE}`, "404 /x.js"],
    ],
    ["only an API call", [at("/api/alerts")], ["200 /api/alerts"]],
    ["only the manifest", [at("/site.webmanifest")], []],
    [
      "a cancelled page",
      [at(PAGE, "Load request cancelled")],
      [`200 ${PAGE}`],
    ],
    ["no failed request", [], [`200 ${PAGE}`]],
  ])("%s: not loaded again", (_n, trace, requests) => {
    expect(reloadable(trace as string[], requests)).toBe(false);
  });
});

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
    [
      "a refused connection, webkit",
      [at("/shell.js", "Could not connect to the server.")],
    ],
    [
      "a dropped connection, webkit",
      [at("/shell.js", "The network connection was lost.")],
    ],
    [
      "a refused connection, chromium",
      [at("/shell.js", "net::ERR_CONNECTION_REFUSED")],
    ],
    ["an empty answer, chromium", [at("/shell.js", "net::ERR_EMPTY_RESPONSE")]],
    [
      "a cut-off answer, chromium",
      [at("/shell.js", "net::ERR_CONTENT_LENGTH_MISMATCH")],
    ],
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

function fakePage(failFirst: string | null) {
  const listeners = new Set<(r: unknown) => void>();
  const gotos: string[] = [];
  let at = "about:blank";
  const page = {
    on: (_: string, f: (r: unknown) => void) => listeners.add(f),
    off: (_: string, f: (r: unknown) => void) => listeners.delete(f),
    url: () => at,
    context: () => ({ addCookies: async () => {} }),
    goto: async (url: string) => {
      at = url;
      if (url === "about:blank") return "blank";
      gotos.push(url);
      if (gotos.length === 1 && failFirst)
        for (const f of [...listeners])
          f({
            url: () => "http://localhost/i18n/en.js",
            failure: () => ({ errorText: failFirst }),
          });
      return "loaded";
    },
    waitForFunction: async () => {},
    locator: () => ({}),
  };
  return { page, gotos, listening: () => listeners.size };
}

describe("the shared helpers that open a page (issue 2273)", () => {
  it("says it opens once more, and only while the server answers", async () => {
    const said = jest.spyOn(console, "warn").mockImplementation(() => {});
    const server = http.createServer((_q, r) => r.writeHead(401).end());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const open = () => {
      const { page, gotos } = fakePage(BROKE);
      const run = openLoaded(
        page as unknown as Page,
        base,
        "page-under-test",
        () => page.goto(`${base}x`),
      );
      return { run, gotos };
    };
    try {
      const up = open();
      await up.run;
      expect(up.gotos.length).toBe(2);
      expect(said).toHaveBeenCalledTimes(1);
      expect(said.mock.calls[0]![0]).toContain("page-under-test");
      await new Promise((done) => server.close(done));
      const gone = open();
      await expect(gone.run).rejects.toMatchObject({ name: "ServerGone" });
      expect(gone.gotos.length).toBe(1);
      expect(said).toHaveBeenCalledTimes(1);
    } finally {
      said.mockRestore();
      server.close();
    }
  });

  it.each([
    ["the browser's own load error", BROKE, 2],
    ["a cancelled request", "Load request cancelled", 1],
    ["no failed request", null, 1],
  ])("after %s, a signed-in page is opened %#", async (_n, why, times) => {
    const s = await startAgentsPageServer();
    try {
      const { page, gotos, listening } = fakePage(why);
      await signInPage(page as unknown as Page, s.stateDir, s.base, "/agents");
      expect(gotos.length).toBe(times);
      expect(new Set(gotos).size).toBe(times);
      expect(listening()).toBe(0);
    } finally {
      await s.stop();
    }
  }, SERVER_START_MS);

  it("opens a settings pane again after the browser's own load error", async () => {
    const s = await startAgentsPageServer();
    try {
      const { page, gotos } = fakePage(BROKE);
      await openSettingsAt(page as unknown as Page, s.base, "general");
      expect(gotos.length).toBe(2);
    } finally {
      await s.stop();
    }
  }, SERVER_START_MS);

  it("gives up after the second failed load", async () => {
    const s = await startAgentsPageServer();
    try {
      const { page } = fakePage(BROKE);
      const once = page.goto;
      let calls = 0;
      page.goto = async (url: string) => {
        if (url !== "about:blank") calls++;
        const r = await once(url);
        if (calls > 1 && url !== "about:blank")
          await Promise.reject(new Error("net broke"));
        return r;
      };
      await expect(
        openSettingsAt(page as unknown as Page, s.base, "general"),
      ).rejects.toThrow("net broke");
      expect(calls).toBe(2);
    } finally {
      await s.stop();
    }
  }, SERVER_START_MS);
});
