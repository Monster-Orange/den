import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { isDenWebRunning } from "../../../src/edge/web-command.js";
import { denAuth } from "./helpers/den-auth.js";
import {
  removeFrameTmp,
  startFrameServer,
  type FrameServer,
} from "./helpers/error-frame-server.js";

let s: FrameServer | null = null;

const setting = (on: boolean) =>
  fs.writeFileSync(
    path.join(s!.tmp, "dist", "config", "local", "user.yml"),
    `web:\n  local_reads_need_proof: ${on}\n`,
  );
const status = async (p: string, headers?: Record<string, string>) =>
  (await s!.req("GET", p, { headers })).status;

beforeAll(async () => {
  s = await startFrameServer({ prefix: "den-local-reads-" });
}, 60_000);

afterAll(async () => {
  await s?.stop();
  removeFrameTmp(s);
});

describe("a running server and web.local_reads_need_proof", () => {
  it("off: a read with no proof answers", async () => {
    setting(false);
    expect(await status("/api/settings")).toBe(200);
  });

  it("on, with no restart: refused without proof, open with the person's token", async () => {
    setting(true);
    const r = await s!.req("GET", "/api/settings");
    expect([r.status, JSON.parse(r.body).code]).toEqual([
      401,
      "signin_required",
    ]);
    const auth = denAuth(path.join(s!.tmp, "den-home"));
    expect(await status("/api/settings", auth)).toBe(200);
    expect(await status("/api/server-info")).toBe(200);
  });

  it("on: Den's own readiness probe still sees the server", async () => {
    setting(true);
    expect(await isDenWebRunning(s!.port)).toBe(true);
  });
});
