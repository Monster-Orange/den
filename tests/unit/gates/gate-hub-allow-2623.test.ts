import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { type BoxProbe } from "../../../src/gate/boxes.js";
import { GateStore } from "../../../src/gate/store.js";
import { cmdGate, type GateDeps } from "../../../src/gate/cli/gate-command.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate1033-"));
  tmps.push(d);
  return d;
};

const T0 = Date.parse("2026-11-22T12:00:00Z");

function storeWith(boxes: Record<string, unknown>[] = [{ name: "b1" }]) {
  const probe: BoxProbe = () => Promise.resolve({ state: "open" });
  const store = new GateStore({
    platform: "linux",
    dir: tmp(),
    alive: () => true,
    now: () => T0,
    probe,
  });
  for (const b of boxes)
    store.setBox({
      ssh: "ci@b1.test",
      playwright: "ws://b1.test:3000",
      playwright_version: "1.48.0",
      ...b,
    });
  return store;
}

function deps(store: GateStore, hubUrl?: () => string | null) {
  const out: string[] = [];
  const err: string[] = [];
  const ran: { cmd: string; env?: Record<string, string> }[] = [];
  let waits = 0;
  const d: GateDeps = {
    store,
    env: {},
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    now: () => T0,
    sleep: () =>
      ++waits > 20
        ? Promise.reject(new Error("waited for this machine's slot"))
        : Promise.resolve(),
    exec: (cmd, _args, env) => {
      ran.push({ cmd, ...(env ? { env } : {}) });
      return { pid: 5151, kill: () => {}, done: Promise.resolve(0) };
    },
    every: () => () => {},
    onSignal: () => () => {},
    exit: () => {},
    pid: 4242,
    cwd: "/x/repo",
    ...(hubUrl ? { hubUrl } : {}),
  };
  return { d, out, err, ran };
}

const BASE = ["--base-url", "http://den.localhost:4100"];
const plain = (more: string[] = []) => [
  "run",
  "--kind",
  "browser",
  "--label",
  "e2e",
  "--pw-version",
  "1.48.0",
  ...more,
  "--",
  "npm",
  "test",
];

describe("issue 2623: a box run's browser may reach the linked Hub's https origin", () => {
  const run = async (hub: string | null | undefined) => {
    const store = storeWith();
    const t = deps(store, hub === undefined ? undefined : () => hub);
    expect(await cmdGate(plain(["--box", "b1", ...BASE]), t.d)).toBe(0);
    return t.ran[0]!.env?.DEN_GATE_ALLOW;
  };

  it("the Hub's origin is in DEN_GATE_ALLOW with the base URLs", async () => {
    expect(await run("https://hub.example.test/")).toBe(
      "https://hub.example.test,den.localhost:4100",
    );
  });

  it("no Hub linked, or one that is not https: only the base URLs", async () => {
    expect(await run(null)).toBe("den.localhost:4100");
    expect(await run("http://localhost:4000")).toBe("den.localhost:4100");
    expect(await run("not a url")).toBe("den.localhost:4100");
  });
});
