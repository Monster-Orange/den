import { describe, it, expect, afterAll } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { spawnServer, stopServer } from "../../child-servers.js";

const TEST_PORT = 19876 + Math.floor(Math.random() * 1000);

let serverProcess: ReturnType<typeof import("child_process").spawn> | null =
  null;
let tmp = "";

function fetch(path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      `http://localhost:${TEST_PORT}${path}`,
      { timeout: 5000 },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
  });
}

describe("server smoke", () => {
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-smoke-"));
    const dist = path.join(tmp, "dist");
    fs.mkdirSync(path.join(dist, "config"), { recursive: true });
    fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
    fs.writeFileSync(
      path.join(dist, "config", "den.yml"),
      "environments: [local]\n",
    );
    serverProcess = spawnServer("npx", ["tsx", "src/ui/server/index.ts"], {
      env: {
        ...process.env,
        DEN_ROOT: dist,
        DEN_ENGINE_ROOT: process.cwd(),
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        PORT: String(TEST_PORT),
        DEN_NO_OPEN: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const maxWait = 10000;
    const start = Date.now();
    while (Date.now() - start < maxWait) {
      try {
        await fetch("/api/environments");
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error("Server did not start within 10s");
  }, 15000);

  afterAll(async () => {
    await stopServer(serverProcess ?? undefined);
    serverProcess = null;
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("GET /api/environments returns JSON array", async () => {
    const res = await fetch("/api/environments");
    expect(res.status).toBe(200);
    const data = JSON.parse(res.body);
    expect(Array.isArray(data)).toBe(true);
  });

  it("GET /api/changelog returns JSON array", async () => {
    const res = await fetch("/api/changelog");
    expect(res.status).toBe(200);
    const data = JSON.parse(res.body);
    expect(Array.isArray(data)).toBe(true);
  });

  it("GET /api/settings returns editor/terminal config", async () => {
    const res = await fetch("/api/settings");
    expect(res.status).toBe(200);
    const data = JSON.parse(res.body);
    expect(data).toHaveProperty("editors");
    expect(data).toHaveProperty("terminals");
    expect(data.graph).toEqual(
      expect.objectContaining({ direction: expect.any(String) }),
    );
  });

  it("serves the graph's modules and the vendored ELK layout", async () => {
    for (const p of ["/graph.js", "/page-frame/ui/panel.js", "/graph.css"])
      expect((await fetch(p)).status).toBe(200);
    const elk = await fetch("/vendor/elk.bundled.js");
    expect(elk.status).toBe(200);
    expect(elk.body).toMatch(/ELK/);
  });

  it("GET /api/workspaces returns workspace data", async () => {
    const res = await fetch("/api/workspaces");
    expect(res.status).toBe(200);
    const data = JSON.parse(res.body);
    expect(data).toHaveProperty("workspaces");
  });

  it("GET /api/health returns JSON array", async () => {
    const res = await fetch("/api/health");
    expect(res.status).toBe(200);
    const data = JSON.parse(res.body);
    expect(Array.isArray(data)).toBe(true);
  });

  it("GET /api/workspaces/deps-check returns JSON", async () => {
    const res = await fetch("/api/workspaces/deps-check");
    expect(res.status).toBe(200);
  });

  it("GET / returns HTML", async () => {
    const res = await fetch("/");
    expect(res.status).toBe(200);
    expect(res.body).toMatch(/<!doctype html>/i);
  });

  it("GET /nonexistent returns 404", async () => {
    const res = await fetch("/api/nonexistent");
    expect(res.status).toBe(404);
  });
});
