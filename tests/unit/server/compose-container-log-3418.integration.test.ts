import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { startDenServer, stopServer } from "../../child-servers.js";
import { denAuth } from "./helpers/den-auth.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let port = 0;
let server: ChildProcess;

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

function get(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port,
        path: p,
        timeout: 15_000,
        agent: false,
        headers: denAuth(path.join(tmp, "home")),
      },
      (res) => {
        let body = "";
        const done = () => resolve(body);
        res.on("data", (d: Buffer) => {
          body += d.toString();
          if (body.includes("end-of-shim")) {
            done();
            req.destroy();
          }
        });
        res.on("end", done);
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
  });
}

const search = async (repo: string) =>
  JSON.parse(
    await get(`/api/logs/search?q=marker&targets=${repo}/${repo}&env=local`),
  ) as {
    results: {
      matches: { line: string }[];
      skipped?: boolean;
      looked?: { dirs: string[]; names: string[] };
    }[];
  };

const tailOf = (repo: string) =>
  get(`/api/service/taillog?repo=${repo}&service=${repo}`);

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-3418-")));
  const root = path.join(tmp, "dist");
  const repos = ["shop-hub", "lone-app", "web", "twin", "declared", "gone"];
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(path.join(root, "config", "den.yml"), "environments: [local]\n");
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    repos.map((r) => `${r}:\n  gh: acme/${r}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      ...repos.flatMap((r) => [
        `      ${r}:`,
        "        mode: dev-managed",
        `        path: ${path.join(tmp, "repos", r)}`,
      ]),
      "",
    ].join("\n"),
  );
  for (const r of repos) {
    write(
      path.join(tmp, "repos", r, ".den.yml"),
      [
        `name: ${r}`,
        "services:",
        `  ${r}:`,
        "    commands:",
        "      local:",
        '        up: "true"',
        "",
      ].join("\n"),
    );
    write(
      path.join(tmp, "home", "logs", r, `${r}.log`),
      "startup-marker-2b8e end-of-shim\n",
    );
  }

  fs.mkdirSync(path.join(tmp, "repos", "declared", "e2e"), { recursive: true });
  fs.appendFileSync(
    path.join(tmp, "repos", "declared", ".den.yml"),
    [
      "    logs:",
      "      local:",
      "        type: shell",
      '        cmd: "docker logs -f --tail 50 declared-real"',
      "",
    ].join("\n"),
  );

  const here = path.join(tmp, "repos", "shop-hub");
  const elsewhere = path.join(tmp, "elsewhere");
  const rows = [
    ["shop-hub-db", here, "db", "False"],
    ["shop-hub", here, "web", "False"],
    ["lone-app", elsewhere, "lone-app", "False"],
    ["web-db-1", path.join(tmp, "repos", "web"), "db", "False"],
    [
      "twin-south-twin-1",
      path.join(tmp, "repos", "twin"),
      "twin",
      "False",
      "0123456789abcdef",
    ],
    [
      "e2e-declared-1",
      path.join(tmp, "repos", "declared", "e2e"),
      "declared",
      "False",
    ],
    [
      "gone-old-1",
      path.join(tmp, "repos", "gone", ".worktrees", "old"),
      "gone",
      "False",
    ],
  ]
    .map((r) => r.join("\\t"))
    .join("\\n");
  const shimDir = path.join(tmp, "shim");
  write(
    path.join(shimDir, "docker"),
    [
      "#!/bin/sh",
      'case "$*" in',
      `  *com.docker.compose.project.working_dir*) printf '${rows}\\n' ;;`,
      "  \"ps --format {{.Names}}\") printf 'shop-hub-db\\nshop-hub\\nlone-app\\nweb-db-1\\n' ;;",
      '  logs*" shop-hub") echo "web-marker-7f3a end-of-shim" ;;',
      "  *name=^declared-real*) echo declared-real ;;",
      '  logs*" declared-real") echo "declared-marker-4e7a end-of-shim" ;;',
      '  logs*) echo "other-marker-9c1d end-of-shim" ;;',
      "esac",
      "exit 0",
      "",
    ].join("\n"),
    0o755,
  );

  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${shimDir}:${process.env.PATH ?? ""}`,
        DEN_ROOT: root,
        DEN_HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
}, 30_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("a running compose container whose name Den does not guess (issue 3418)", () => {
  it("logs_tail returns its last lines", async () => {
    const body = await tailOf("shop-hub");
    expect(body).toContain("web-marker-7f3a");
    expect(body).not.toContain("startup-marker-2b8e");
  }, 20_000);

  it("logs_search finds a line in it", async () => {
    const [hit] = (await search("shop-hub")).results;
    expect(hit.matches.map((m) => m.line).join("\n")).toContain(
      "web-marker-7f3a",
    );
  }, 20_000);

  it("never reads a same-named container run from another directory, and says where it looked", async () => {
    const [miss] = (await search("lone-app")).results;
    expect(miss.matches).toEqual([]);
    expect(miss.looked?.dirs).toEqual([path.join(tmp, "repos", "lone-app")]);
    expect(miss.looked?.names).toContain("lone-app");
    const body = await tailOf("lone-app");
    expect(body).not.toContain("other-marker-9c1d");
    expect(body).toContain(path.join(tmp, "repos", "lone-app"));
  }, 20_000);

  it("never returns a neighbour's log when the service's own container is down", async () => {
    const [miss] = (await search("web")).results;
    expect(miss.matches).toEqual([]);
    expect(miss.looked?.dirs).toEqual([path.join(tmp, "repos", "web")]);
    const body = await tailOf("web");
    expect(body).not.toContain("other-marker-9c1d");
    expect(body).toContain(path.join(tmp, "repos", "web"));
  }, 20_000);

  it.each(["twin", "gone"])(
    "does not take another stack's or a removed checkout's container (%s)",
    async (repo) => {
      const [miss] = (await search(repo)).results;
      expect(miss.matches).toEqual([]);
      expect(miss.looked?.names).toContain(repo);
      expect(await tailOf(repo)).not.toContain("other-marker-9c1d");
    },
    20_000,
  );

  it("searches the log command the repo declares before it looks at folders", async () => {
    const [hit] = (await search("declared")).results;
    const found = hit.matches.map((m) => m.line).join("\n");
    expect(found).toContain("declared-marker-4e7a");
    expect(found).not.toContain("other-marker-9c1d");
  }, 20_000);
});
