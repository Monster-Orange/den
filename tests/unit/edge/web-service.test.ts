import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { spawn } from "child_process";
import * as net from "net";

import {
  cmdWeb,
  setWebServiceDepsForTest,
} from "../../../src/edge/web-command.js";
import {
  webServiceAction,
  type WebService,
} from "../../../src/edge/web-service.js";

jest.mock("../../../src/github/owner-github.js", () => ({
  recordOwnerGithub: () => ({ state: "linked" }),
  ownerGithubLine: () => null,
}));
type Svc = WebService;

const CLOSED_PORT = 1;
async function closedPort(): Promise<number> {
  const refused = await new Promise<boolean>((resolve) => {
    const c = net.connect({ host: "127.0.0.1", port: CLOSED_PORT });
    c.once("connect", () => {
      c.destroy();
      resolve(false);
    });
    c.once("error", (e: NodeJS.ErrnoException) =>
      resolve(e.code === "ECONNREFUSED"),
    );
    c.setTimeout(2000, () => {
      c.destroy();
      resolve(false);
    });
  });
  if (!refused) {
    throw new Error(
      `port ${CLOSED_PORT} answers here, or doesn't refuse: this test needs it closed`,
    );
  }
  return CLOSED_PORT;
}

function fakeLaunchd(mode: "login" | "always" = "login") {
  const calls: { target: string; kill: boolean }[] = [];
  const lines: string[] = [];
  const signalled: number[] = [];
  let pid = 31126;
  const svc: Svc = {
    label: "com.example.acme.web",
    log: "/Users/x/Library/Logs/acme/web.log",
    job: {
      state: "loaded",
      mode,
      plist: "/p.plist",
      domain: mode === "always" ? "system" : "gui/501",
    },
  };
  return {
    calls,
    lines,
    signalled,
    deps: {
      service: () => svc,
      kickstart: (target: string, kill: boolean) => {
        calls.push({ target, kill });
        pid += 1;
        return 0;
      },
      signal: (target: number) => {
        signalled.push(target);
        pid += 1;
      },
      jobPid: () => pid,
      waitReady: async () => true,
      log: (l: string) => lines.push(l),
      pollMs: 1,
    },
  };
}

let logged: string[] = [];
const spy = () => {
  logged = [];
  jest.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    logged.push(a.map(String).join(" "));
  });
};
afterEach(() => {
  setWebServiceDepsForTest(undefined);
  process.exitCode = undefined;
  jest.restoreAllMocks();
});

describe("web restart / up / down with the service installed", () => {
  it("restart kickstarts the job and names its pid and the service log; no plain server", async () => {
    const port = await closedPort();
    const f = fakeLaunchd();
    setWebServiceDepsForTest(f.deps);
    spy();
    await cmdWeb(["restart", "--no-open", "--port", String(port)]);
    expect(process.exitCode ?? 0).toBe(0);
    expect(f.calls).toEqual([
      { target: "gui/501/com.example.acme.web", kill: true },
    ]);
    expect(f.lines).toContainEqual(
      expect.stringMatching(
        /web restarted by its service com\.example\.acme\.web \(pid 31127\)$/,
      ),
    );
    expect(f.lines).toContain("  Log: /Users/x/Library/Logs/acme/web.log");
    expect(logged.join("\n")).not.toMatch(
      /Starting|web started|starting again/,
    );
  });

  it("down is refused, naming service uninstall; launchd is not asked", async () => {
    const port = await closedPort();
    const f = fakeLaunchd();
    setWebServiceDepsForTest(f.deps);
    spy();
    await cmdWeb(["down", "--port", String(port)]);
    expect(process.exitCode).toBe(1);
    expect(f.calls).toEqual([]);
    expect(f.lines.join("\n")).toMatch(
      /runs as the service com\.example\.acme\.web \(login\): stopping it only makes launchd start it again[\s\S]*service uninstall/,
    );
    expect(logged.join("\n")).not.toMatch(/web stopped/);
  });

  it("up, not answering: the job is started through launchd", async () => {
    const port = await closedPort();
    const f = fakeLaunchd();
    setWebServiceDepsForTest(f.deps);
    spy();
    await cmdWeb(["up", "--no-open", "--port", String(port)]);
    expect(f.calls).toHaveLength(1);
    expect(f.lines).toContainEqual(
      expect.stringMatching(/web started by its service .* \(pid 31127\)$/),
    );
    expect(logged.join("\n")).not.toMatch(/Starting/);
  });

  it("always mode: signals the job's own process so launchd starts it again, without sudo (issue 2590)", async () => {
    const port = await closedPort();
    const f = fakeLaunchd("always");
    setWebServiceDepsForTest(f.deps);
    spy();
    await cmdWeb(["restart", "--no-open", "--port", String(port)]);
    expect(process.exitCode ?? 0).toBe(0);
    expect(f.signalled).toEqual([31126]);
    expect(f.calls).toEqual([]);
    expect(f.lines.join("\n")).toContain("(pid 31127)");
    expect(f.lines.join("\n")).not.toContain("sudo");
  });
});

describe("webServiceAction", () => {
  const ready = async () => true;
  it("no service, or up while it answers: not handled", async () => {
    expect(
      await webServiceAction("restart", 1, false, ready, {
        service: () => null,
      }),
    ).toEqual({ handled: false });
    const f = fakeLaunchd();
    expect(await webServiceAction("up", 1, true, ready, f.deps)).toEqual({
      handled: false,
    });
    expect(f.calls).toEqual([]);
  });

  it("the job never gets a new pid: fails naming the service log", async () => {
    const f = fakeLaunchd();
    const r = await webServiceAction("restart", 1, true, ready, {
      ...f.deps,
      jobPid: () => 31126,
      pidTimeoutMs: 20,
    });
    expect(r).toEqual({ handled: true, code: 1 });
    expect(f.lines).toContain(
      "✗ the service com.example.acme.web did not come back. See /Users/x/Library/Logs/acme/web.log",
    );
  });

  it("kickstart fails: says so", async () => {
    const f = fakeLaunchd();
    const r = await webServiceAction("restart", 1, true, ready, {
      ...f.deps,
      kickstart: () => 113,
    });
    expect(r).toEqual({ handled: true, code: 1 });
    expect(f.lines[0]).toBe(
      "✗ launchctl kickstart -k gui/501/com.example.acme.web failed (exit 113)",
    );
  });

  const sudoLine = "  sudo launchctl kickstart -k system/com.example.acme.web";

  it("always mode, the signal refused: names the sudo command", async () => {
    const f = fakeLaunchd("always");
    const r = await webServiceAction("restart", 1, true, ready, {
      ...f.deps,
      signal: () => {
        throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
      },
    });
    expect(r).toEqual({ handled: true, code: 1 });
    expect(f.lines).toContain(sudoLine);
  });

  it("always mode, the job has no process: signals nothing, names the sudo command", async () => {
    const f = fakeLaunchd("always");
    const r = await webServiceAction("restart", 1, false, ready, {
      ...f.deps,
      jobPid: () => null,
    });
    expect(r).toEqual({ handled: true, code: 1 });
    expect(f.signalled).toEqual([]);
    expect(f.lines).toContain(sudoLine);
  });

  it.each([0, 1])(
    "always mode, launchd reports pid %i: signals nothing, names the sudo command",
    async (reported) => {
      const f = fakeLaunchd("always");
      const r = await webServiceAction("restart", 1, true, ready, {
        ...f.deps,
        jobPid: () => reported,
      });
      expect(r).toEqual({ handled: true, code: 1 });
      expect(f.signalled).toEqual([]);
      expect(f.lines).toContain(sudoLine);
    },
  );

  it("always mode: by default the job's process gets SIGTERM", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    const gone = new Promise<NodeJS.Signals | null>((resolve) =>
      child.once("exit", (_code, signal) => resolve(signal)),
    );
    try {
      const { signal: _fake, ...deps } = fakeLaunchd("always").deps;
      const r = await webServiceAction("restart", 1, true, ready, {
        ...deps,
        jobPid: () =>
          child.signalCode === null ? child.pid! : child.pid! + 1,
        pidTimeoutMs: 5000,
      });
      expect(r).toEqual({ handled: true, code: 0, pid: child.pid! + 1 });
      expect(await gone).toBe("SIGTERM");
    } finally {
      child.kill("SIGKILL");
    }
  });
});
