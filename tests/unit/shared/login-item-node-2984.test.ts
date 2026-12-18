import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  reloadLoginItem,
  rewriteLoginItemNode,
} from "../../../src/shared/login-item-node.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function rig(nodeInPlist: (r: { real: string; link: string }) => string) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2984l-")),
  );
  tmps.push(root);
  const real = path.join(root, "homebrew/Cellar/node/26.12.0/bin/node");
  const link = path.join(root, "homebrew/opt/node/bin/node");
  fs.mkdirSync(path.dirname(real), { recursive: true });
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.writeFileSync(real, "#!/bin/sh\n", { mode: 0o755 });
  fs.symlinkSync(real, link);
  const plist = path.join(root, "local.den.sessions.plist");
  fs.writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>local.den.sessions</string><key>ProgramArguments</key><array><string>${nodeInPlist({ real, link })}</string><string>--import</string></array></dict></plist>\n`,
  );
  return { root, real, link, plist };
}

describe("a login item that names a node version is rewritten (issue 2984)", () => {
  it("a Cellar path becomes the opt link; the rest of the plist is untouched", () => {
    const r = rig((x) => x.real);
    expect(rewriteLoginItemNode(r.plist)).toEqual({ from: r.real, to: r.link });
    const text = fs.readFileSync(r.plist, "utf8");
    expect(text).toContain(`<string>${r.link}</string>`);
    expect(text).not.toContain("Cellar");
    expect(text).toContain("<string>--import</string>");
    expect(text).toContain(
      "<key>Label</key><string>local.den.sessions</string>",
    );
  });

  it("a node that is gone but has an opt link is rewritten; one with no stable form is left", () => {
    const gone = rig((x) => x.real);
    fs.rmSync(gone.real);
    fs.rmSync(gone.link);
    fs.writeFileSync(gone.real, "#!/bin/sh\n", { mode: 0o755 });
    fs.rmSync(gone.real);
    expect(rewriteLoginItemNode(gone.plist)).toBeNull();
    const old = rig((x) => x.real.replace("26.12.0", "26.11.0"));
    expect(rewriteLoginItemNode(old.plist)).toEqual({
      from: old.real.replace("26.12.0", "26.11.0"),
      to: old.link,
    });
  });

  it("a stable plist, or one that does not exist, is left alone", () => {
    const r = rig((x) => x.link);
    const before = fs.readFileSync(r.plist, "utf8");
    expect(rewriteLoginItemNode(r.plist)).toBeNull();
    expect(fs.readFileSync(r.plist, "utf8")).toBe(before);
    expect(rewriteLoginItemNode(path.join(r.root, "none.plist"))).toBeNull();
  });

  it("reloading unloads the job and loads it again from the plist, in that order", async () => {
    const calls: string[][] = [];
    await reloadLoginItem({
      label: "local.den.sessions",
      plist: "/p/local.den.sessions.plist",
      domain: "gui/501",
      run: async (argv) => {
        calls.push(argv);
        return 0;
      },
    });
    expect(calls).toEqual([
      ["launchctl", "bootout", "gui/501/local.den.sessions"],
      ["launchctl", "bootstrap", "gui/501", "/p/local.den.sessions.plist"],
    ]);
  });
});
