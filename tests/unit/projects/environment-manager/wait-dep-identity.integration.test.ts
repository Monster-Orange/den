
import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

let tmp: string;
let resolveService: typeof import("../../../../src/projects/environment-manager/service-runner.js").resolveService;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function identityOf(addr: string, wsName: string): string {
  const r = resolveService(addr, wsName);
  return r ? `${r.repoName}/${r.subsystem}` : addr;
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-identity-"));
  const distRoot = path.join(tmp, "den");
  const repos = path.join(tmp, "repos");

  write(path.join(distRoot, "den.yml"), "product:\n  name: den\n");
  write(path.join(distRoot, "config", "den.yml"), "repos_root: ../repos\n");
  write(
    path.join(distRoot, "config", "local", "service-catalog.yml"),
    [
      "solo:",
      "  gh: x/solo",
      "selfnamed:",
      "  gh: x/selfnamed",
      "entry:",
      "  gh: x/entry",
      "",
    ].join("\n"),
  );
  write(
    path.join(distRoot, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      "      solo:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "solo")}`,
      "      selfnamed:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "selfnamed")}`,
      "      entry/api:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "entry")}`,
      "      entry/db:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "entry")}`,
      "",
    ].join("\n"),
  );

  write(
    path.join(repos, "solo", ".den.yml"),
    "name: solo\nservices:\n  svc:\n    commands:\n      local:\n        up: true\n",
  );
  write(
    path.join(repos, "selfnamed", ".den.yml"),
    "name: selfnamed\nservices:\n  selfnamed:\n    commands:\n      local:\n        up: true\n  api:\n    commands:\n      local:\n        up: true\n",
  );
  write(
    path.join(repos, "entry", ".den.yml"),
    "name: entry\nentrypoint: api\nservices:\n  api:\n    commands:\n      local:\n        up: true\n  db:\n    commands:\n      local:\n        up: true\n",
  );

  process.env.DEN_ROOT = distRoot;
  delete process.env.DEN_INVOKE_CWD;
  ({ resolveService } =
    await import("../../../../src/projects/environment-manager/service-runner.js"));
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.DEN_ROOT;
});

describe("wait-dep identity (real resolveService wiring)", () => {
  it("maps a bare single-service repo onto its only service key", () => {
    expect(identityOf("solo", "default")).toBe("solo/svc");
    expect(identityOf("solo/svc", "default")).toBe("solo/svc");
  });

  it("collapses repo/repo onto the bare address when the key equals the repo name", () => {
    expect(identityOf("selfnamed", "default")).toBe("selfnamed/selfnamed");
    expect(identityOf("selfnamed/selfnamed", "default")).toBe(
      "selfnamed/selfnamed",
    );
  });

  it("maps a bare multi-service repo onto its declared entrypoint", () => {
    expect(identityOf("entry", "default")).toBe("entry/api");
    expect(identityOf("entry/api", "default")).toBe("entry/api");
  });

  it("keeps genuinely different services distinct", () => {
    expect(identityOf("entry/db", "default")).toBe("entry/db");
    expect(identityOf("entry/db", "default")).not.toBe(
      identityOf("entry/api", "default"),
    );
    expect(identityOf("selfnamed/api", "default")).toBe("selfnamed/api");
  });

  it("falls back to the raw address when nothing resolves", () => {
    expect(identityOf("not-in-workspace", "default")).toBe("not-in-workspace");
  });
});
