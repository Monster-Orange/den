import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  listOtherInstalls,
  registerInstall,
} from "../../../src/shared/install-registry.js";

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function folder(): string {
  const d = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "reg-2567-")),
  );
  made.push(d);
  return d;
}

function rig() {
  const root = folder();
  const reg = path.join(root, "installs");
  const own = path.join(root, "own");
  const other = path.join(root, "tree", "other");
  for (const d of [own, other])
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  registerInstall(
    reg,
    { stateDir: other, edgeKeyDirs: [] },
    { DEN_INSTALLS_DIR: reg },
  );
  const entries = () => fs.readdirSync(reg);
  const rewrite = (body: Record<string, unknown>) =>
    fs.writeFileSync(
      path.join(reg, entries()[0]),
      JSON.stringify({ edgeKeyDirs: [], ...body }) + "\n",
    );
  const read = () => listOtherInstalls(reg, { ownStateDir: own });
  return { root, other, entries, rewrite, read };
}

const outsideTemp = `/den-2567-no-such-folder/state`;

describe("a registry entry whose install is gone (issue 2567)", () => {
  it("is removed at read, also when its whole tree is gone", () => {
    const r = rig();
    fs.rmSync(path.join(r.root, "tree"), { recursive: true });
    expect(r.read()).toEqual([]);
    expect(r.entries()).toEqual([]);
  });

  it("records the disk of the state folder when it registers", () => {
    const r = rig();
    const [name] = r.entries();
    const entry: unknown = JSON.parse(
      fs.readFileSync(path.join(r.root, "installs", name), "utf-8"),
    );
    expect(entry).toHaveProperty("dev", fs.statSync(r.other).dev);
  });

  it("is removed outside the temp area when it was on the disk that is there", () => {
    const r = rig();
    r.rewrite({ stateDir: outsideTemp, dev: fs.statSync("/").dev });
    r.read();
    expect(r.entries()).toEqual([]);
  });

  it("stays while its folder is there, even without a web secret", () => {
    const r = rig();
    r.read();
    expect(r.entries()).toHaveLength(1);
  });

  it("stays when the disk it was on is not the disk that is there now", () => {
    const r = rig();
    const dev = fs.statSync(r.other).dev;
    fs.rmSync(path.join(r.root, "tree"), { recursive: true });
    r.rewrite({ stateDir: r.other, dev: dev + 1 });
    r.read();
    expect(r.entries()).toHaveLength(1);
  });

  it("written before disks were recorded: removed only from the temp area", () => {
    const r = rig();
    r.rewrite({ stateDir: outsideTemp });
    r.read();
    expect(r.entries()).toHaveLength(1);
    fs.rmSync(path.join(r.root, "tree"), { recursive: true });
    r.rewrite({ stateDir: r.other });
    r.read();
    expect(r.entries()).toEqual([]);
  });
});
