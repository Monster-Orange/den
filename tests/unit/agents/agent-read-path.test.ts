import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { agentReadPath } from "../../../src/agents/agent-read-path.js";
import { registerInstall } from "../../../src/shared/install-registry.js";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "drp-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const reg = path.join(tmp, "installs");
const other = path.join(tmp, "other-den", "state");
const otherKeys = path.join(tmp, "other-edge");
const o = {
  stateDir: path.join(tmp, "den", "state"),
  distRoot: path.join(tmp, "den", "root"),
  env: { HOME: tmp, DEN_INSTALLS_DIR: reg } as NodeJS.ProcessEnv,
  agentId: "a1",
};
const put = (f: string) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x");
  return f;
};
fs.mkdirSync(o.stateDir, { recursive: true });
fs.mkdirSync(other, { recursive: true, mode: 0o700 });
fs.chmodSync(other, 0o700);
put(path.join(other, "web.secret"));
fs.mkdirSync(otherKeys, { recursive: true });
registerInstall(reg, { stateDir: other, edgeKeyDirs: [otherKeys] });

describe("agentReadPath: what Den may look at for an agent, by the agent's own launch rules", () => {
  it("refuses another install's state folder and its edge keys", () => {
    for (const f of [
      put(path.join(other, "web-sessions.json")),
      put(path.join(otherKeys, "ca", "key.pem")),
    ])
      expect([f, agentReadPath(o, f)]).toEqual([f, null]);
  });

  it("refuses its own state folder", () => {
    const f = put(path.join(o.stateDir, "web-sessions.json"));
    expect(agentReadPath(o, f)).toBeNull();
  });

  it("gives the resolved path for a file the agent may read, written or not", () => {
    const f = put(path.join(tmp, "beds", "auto", "v1", "verdict.md"));
    expect(agentReadPath(o, f)).toBe(f);
    const g = path.join(tmp, "beds", "auto", "v2", "verdict.md");
    expect(agentReadPath(o, g)).toBe(g);
  });

  it("resolves a link first: one pointing into another install is refused", () => {
    const link = path.join(tmp, "beds", "peek");
    fs.symlinkSync(path.join(other, "web-sessions.json"), link);
    expect(agentReadPath(o, link)).toBeNull();
  });

  it("an agent id that isn't a plain name reads nothing", () => {
    const f = put(path.join(tmp, "beds", "x.md"));
    expect(agentReadPath({ ...o, agentId: "../a2" }, f)).toBeNull();
  });
});
