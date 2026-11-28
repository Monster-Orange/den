import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import {
  removeFrameTmp,
  startFrameServer,
  type FrameServer,
} from "./helpers/error-frame-server.js";
import { signedIn } from "./helpers/signed-in.js";

let s: FrameServer | null = null;

beforeAll(async () => {
  s = await startFrameServer({ prefix: "den-acct-route-" });
}, 60_000);

afterAll(async () => {
  await s?.stop();
  removeFrameTmp(s);
});

describe("GET /api/account", () => {
  it("tells a browser on this machine it is the owner, with no Admin link, never cached", async () => {
    const me = await signedIn(path.join(s!.tmp, "den-home"), s!.base);
    const r = await s!.req("GET", "/api/account", {
      headers: { cookie: me.cookie, "sec-fetch-site": "same-origin" },
    });
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(r.body)).toEqual({ owner: true, adminHref: null });
  }, 60_000);

  it("tells a caller with no session that it is not the owner", async () => {
    const r = await s!.req("GET", "/api/account", {
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ owner: false, adminHref: null });
  }, 60_000);
});
