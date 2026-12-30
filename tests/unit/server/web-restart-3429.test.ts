import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type * as http from "http";
import {
  heldRestart,
  restartFromPage,
  updateRestart,
  type RestartDeps,
} from "../../../src/ui/server/web-restart.js";

function fake(port: number) {
  const seen = { leases: 0, spawned: [] as number[] };
  const deps: RestartDeps = {
    lease: async () => {
      seen.leases++;
      return port;
    },
    spawn: (p) => {
      seen.spawned.push(p);
    },
  };
  return { seen, deps };
}

const later = () => new Promise((done) => setTimeout(done, 400));
const quiet = () => undefined;

describe("restarts that follow a moved port (#3429)", () => {
  it("the page's answer names the new port and carries the session", async () => {
    const { seen, deps } = fake(7002);
    let cookie = "";
    let body = "";
    const res = {
      req: {
        headers: { host: "localhost:7001", cookie: "den_session_7001=abc" },
        socket: { localPort: 7001 },
      },
      setHeader: (name: string, value: string) => {
        if (name === "Set-Cookie") cookie = value;
      },
      writeHead: () => res,
      end: (text: string) => {
        body = text;
      },
    } as unknown as http.ServerResponse;
    const guard = {
      ok: true,
      via: "loopback",
      principal: { kind: "person-browser", session: "s" },
    } as never;
    await restartFromPage(res, 7001, quiet, guard, deps);
    expect(JSON.parse(body)).toMatchObject({ restarting: true, port: 7002 });
    expect(cookie).toMatch(/^den_session_7002=abc; /);
    await later();
    expect(seen.spawned).toEqual([7002]);
  });

  it("a restart allowed in the bell answers with the new port and restarts on it", async () => {
    const state = fs.mkdtempSync(path.join(os.tmpdir(), "den-held-"));
    const { seen, deps } = fake(7002);
    const run = heldRestart(7001, quiet, deps, {
      stateDir: () => state,
      record: () => undefined,
    });
    expect(await run("pick up the pin")).toMatchObject({
      ok: true,
      restarting: true,
      port: 7002,
    });
    await later();
    expect(seen.spawned).toEqual([7002]);
    fs.rmSync(state, { recursive: true, force: true });
  });

  it.each([
    ["moved", 7002, { port: 7002 }],
    ["stayed", 7001, {}],
  ])(
    "an allowed update asks for the lease once when the port %s",
    async (_how, leasedPort, moved) => {
      const { seen, deps } = fake(leasedPort);
      const update = updateRestart(7001, quiet, deps);
      update.restart();
      const answer = await update.answer({ ok: true, restarting: true });
      expect(answer).toEqual({ ok: true, restarting: true, ...moved });
      await later();
      expect(seen.leases).toBe(1);
      expect(seen.spawned).toEqual([leasedPort]);
    },
  );

  it("an update that failed asks for no lease", async () => {
    const { seen, deps } = fake(7002);
    const update = updateRestart(7001, quiet, deps);
    expect(await update.answer({ ok: false })).toEqual({ ok: false });
    expect(seen.leases).toBe(0);
  });
});
