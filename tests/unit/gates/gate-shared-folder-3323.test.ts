import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import {
  gateDir,
  GateSharedFolder,
  GateStore,
} from "../../../src/gate/store.js";
import { cmdGate } from "../../../src/gate/cli/gate-command.js";
import {
  gateBoxOps,
  gateRunnerEntryOp,
  handleGateRoutes,
} from "../../../src/gate/gate-routes.js";
import { runGateSettingsSet } from "../../../src/gate/settings-set.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { saveGateSettings } from "../../../src/ui/server/settings-gate-save.js";

const LASTING_STATE = path.resolve("/opt/den-3323/state");
let root = "";
let home = "";
let shared = "";
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-3323-")));
  home = path.join(root, "home");
  shared = gateDir({ HOME: home });
  fs.mkdirSync(shared, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const settingsFile = (dir = shared) => path.join(dir, "settings.json");

const scratch = (o: { dir?: string; stateDir?: string } = {}) =>
  new GateStore({
    dir: o.dir ?? shared,
    accountHome: home,
    stateDir: () => o.stateDir ?? path.join(root, "state"),
  });

const writes: [string, (s: GateStore) => unknown][] = [
  ["settings", (s) => s.writeSettings({ cpu_slots: 3 }, "a person")],
  ["a test box's removal", (s) => s.removeBox("box-a")],
  [
    "a test box",
    (s) =>
      s.setBox({
        name: "box-b",
        ssh: "runner@192.0.2.11",
        browser_slots: 1,
        enabled: true,
      }),
  ],
  [
    "a runner entry",
    (s) =>
      s.setRunnerEntry({
        repo: "octo/app",
        box: "box-a",
        labels: ["self-hosted"],
        heavy: false,
        slots: 1,
        routing_variable: "CI_RUNNER",
        owner: "octo",
      }),
  ],
];

describe("issue 3323: a scratch Den never writes the machine's shared gate settings", () => {
  it.each(writes)(
    "a write of %s is refused with a code and nothing changes",
    (_name, write) => {
      const owner = new GateStore({
        dir: shared,
        accountHome: home,
        stateDir: () => LASTING_STATE,
      });
      owner.writeSettings({ cpu_slots: 1 }, "a person");
      owner.setBox({
        name: "box-a",
        ssh: "runner@192.0.2.10",
        browser_slots: 1,
        enabled: true,
      });
      const before = fs.readFileSync(settingsFile(), "utf-8");
      const events = fs.readFileSync(owner.eventsFile, "utf-8");
      let thrown: unknown;
      try {
        write(scratch());
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(GateSharedFolder);
      expect((thrown as GateSharedFolder).code).toBe("gate_shared_folder");
      expect((thrown as Error).message).toContain("DEN_GATE_DIR");
      expect((thrown as Error).message).toContain("HOME");
      expect(fs.readFileSync(settingsFile(), "utf-8")).toBe(before);
      expect(fs.readFileSync(owner.eventsFile, "utf-8")).toBe(events);
    },
  );

  it("a link to the shared folder is the shared folder", () => {
    const link = path.join(root, "link");
    fs.symlinkSync(shared, link);
    expect(() =>
      scratch({ dir: link }).writeSettings({ cpu_slots: 3 }, "a person"),
    ).toThrow(GateSharedFolder);
    expect(fs.existsSync(settingsFile())).toBe(false);
  });

  it("a scratch Den writes its own gate folder", () => {
    const own = path.join(root, "own-gate");
    scratch({ dir: own }).writeSettings({ cpu_slots: 3 }, "a person");
    expect(fs.existsSync(settingsFile(own))).toBe(true);
    expect(fs.existsSync(settingsFile())).toBe(false);
  });
});

const BOX = {
  name: "box-a",
  ssh: "runner@192.0.2.10",
  browser_slots: 1,
  enabled: true,
};
const ENTRY = {
  repo: "octo/app",
  box: "box-a",
  labels: ["self-hosted"],
  heavy: false,
  slots: 1,
  routing_variable: "CI_RUNNER",
  owner: "octo",
};

function seed(): string {
  const owner = new GateStore({
    dir: shared,
    accountHome: home,
    stateDir: () => LASTING_STATE,
  });
  owner.writeSettings({ cpu_slots: 2 }, "a person");
  owner.setBox(BOX);
  owner.setRunnerEntry(ENTRY);
  return fs.readFileSync(settingsFile(), "utf-8");
}

const unchanged = (before: string) =>
  expect(fs.readFileSync(settingsFile(), "utf-8")).toBe(before);

async function post(p: string, body: unknown) {
  const store = scratch();
  const server = http.createServer((req, res) => {
    setPrincipal(req, { kind: "person", actor: "person:pat" } as never);
    void handleGateRoutes(req, res, new URL(req.url!, "http://x").pathname, {
      store: () => store,
      title: "Acme",
      audit: (() => ({})) as never,
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const r = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}${p}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    return { status: r.status, json: (await r.json()) as { code?: string } };
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe("issue 3323: each way of writing answers with the refusal", () => {
  it.each([
    ["/api/gate-slots/boxes", { box: { ...BOX, name: "box-b" } }],
    ["/api/gate-slots/boxes/enable", { name: "box-a", enabled: false }],
    ["/api/gate-slots/boxes/remove", { name: "box-a" }],
    ["/api/gate-slots/runner-entries", { entry: { ...ENTRY, slots: 2 } }],
    [
      "/api/gate-slots/runner-entries/remove",
      { repo: "octo/app", box: "box-a" },
    ],
  ])("web %s", async (p, body) => {
    const before = seed();
    const r = await post(p, body);
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("gate_shared_folder");
    unchanged(before);
  });

  it("the settings page save", async () => {
    const before = seed();
    const r = await saveGateSettings(scratch, { cpu_slots: 3 }, null);
    expect(r).toMatchObject({ status: 409, code: "gate_shared_folder" });
    unchanged(before);
  });

  it("the tools an agent asks with", async () => {
    const before = seed();
    const deps = { store: () => scratch(), audit: (() => ({})) as never };
    const boxes = gateBoxOps(deps);
    const answers = [
      await boxes.set.run({ box: { ...BOX, name: "box-b" } }, {} as never),
      await boxes.remove.run({ name: "box-a" }, {} as never),
      await gateRunnerEntryOp(deps).run({ ...ENTRY, slots: 2 }, {} as never),
      await runGateSettingsSet(
        {
          settings: (patch) => scratch().settings(patch),
          write: async (patch, by) => scratch().writeSettings(patch, by),
          installMode: () => "personal",
          kind: () => ({ category: "gate" as never, widens: false }),
          choices: () => undefined,
        },
        { settings: { cpu_slots: 3 }, reason: "a test" },
      ),
    ];
    for (const a of answers)
      expect(a).toMatchObject({ ok: false, code: "gate_shared_folder" });
    unchanged(before);
  });

  it.each([
    [["box", "remove", "box-a"]],
    [["box", "disable", "box-a"]],
    [["box", "add", "box-b", "--ssh", "runner@192.0.2.11", "--slots", "1"]],
    [["runner", "remove", "octo/app", "--box", "box-a"]],
  ])("the command line: gate %j", async (args) => {
    const before = seed();
    const err: string[] = [];
    const code = await cmdGate(args, {
      store: scratch(),
      env: {},
      server: async () => null,
      out: () => {},
      err: (l: string) => err.push(l),
    } as never);
    expect(code).not.toBe(0);
    expect(err.join("\n")).toContain("DEN_GATE_DIR");
    unchanged(before);
  });
});
