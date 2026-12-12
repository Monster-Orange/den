import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { DopplerProvider } from "../../../src/secrets/stores/doppler.js";
import { saveAgentToken } from "../../../src/shared/agents/signin-token.js";
import { handleSignInTokenRoute } from "../../../src/ui/server/keep-running-routes.js";

const TOKEN = "fake-oat-token-keyring-0123456789";
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

async function world(stderr: string) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "den-keyring-"));
  tmps.push(t);
  const bin = path.join(t, "doppler");
  fs.writeFileSync(
    bin,
    `#!/bin/sh\ncat >/dev/null\necho "${stderr}" >&2\nexit 1\n`,
    { mode: 0o755 },
  );
  const save = (token: string) =>
    saveAgentToken(token, {
      provider: () => new DopplerProvider({ bin }),
      ref: () => null,
      status: () => ({
        backend: "doppler",
        label: "Doppler",
        implicit: false,
        detect: { available: true },
      }),
      saveRef: () => undefined,
      stateDir: path.join(t, "state"),
    });
  const lines: string[] = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const ok = handleSignInTokenRoute(req, res, u.pathname, {
      isAgent: () => false,
      save,
      status: () => ({}),
      log: (l) => lines.push(l),
      readBody: (r) =>
        new Promise((done) => {
          let b = "";
          r.on("data", (c) => (b += String(c)));
          r.on("end", () => done(b));
        }),
      sendJson: (r, body, status = 200) => {
        r.writeHead(status, { "content-type": "application/json" });
        r.end(JSON.stringify(body));
      },
    });
    if (!ok) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  const post = async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/agents/signin-token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: TOKEN }),
    });
    return { status: r.status, text: await r.text() };
  };
  return {
    save,
    post,
    lines,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

describe("a secrets store whose CLI token is in the login keychain (issue 2571)", () => {
  it("saving says so with a typed code, never a plain error", async () => {
    const w = await world("Error: Token not found in system keyring");
    await expect(w.save(TOKEN)).rejects.toMatchObject({
      code: "keyring_unavailable",
      provider: "doppler",
    });
    await w.close();
  });

  it("the route answers 409 with the code and the store, and no secret value", async () => {
    const w = await world("Error: Token not found in system keyring");
    const r = await w.post();
    expect(r.status).toBe(409);
    expect(JSON.parse(r.text)).toMatchObject({
      ok: false,
      code: "keyring_unavailable",
      provider: "doppler",
    });
    expect(r.text).not.toContain(TOKEN);
    expect(w.lines.join("\n")).not.toContain(TOKEN);
    await w.close();
  });

  it("any other store failure stays an honest error, never the keyring code", async () => {
    const w = await world("Error: could not reach the Doppler API");
    await expect(w.save(TOKEN)).rejects.not.toMatchObject({
      code: "keyring_unavailable",
    });
    const r = await w.post();
    expect(r.status).toBe(500);
    expect(JSON.parse(r.text).code).toBeUndefined();
    await w.close();
  });
});
