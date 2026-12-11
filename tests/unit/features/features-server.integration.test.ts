import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { denAuth } from "../server/helpers/den-auth.js";
import { asPerson } from "../server/helpers/as-person.js";

let s: AgentsPageServer;
let config = "";
let original = "";

const VERIFY = [
  "/verify",
  "/verify.html",
  "/tests",
  "/api/verify/overview",
  "/api/verify/runs/abc",
  "/api/verify/schedules",
];
const RELEASES = [
  "/release",
  "/release.html",
  "/api/release/config",
  "/api/release/status?env=beta",
  "/api/release/runs",
  "/api/release/branches",
  "/api/release/deploy/active",
];
const POSTS = [
  "/api/verify/run",
  "/api/verify/plan",
  "/api/verify/schedules/allow",
  "/api/release/deploy",
];

function features(block: string): void {
  fs.writeFileSync(config, `${original}\n${block}\n`);
}

async function req(p: string, method = "GET") {
  const r = await asPerson(s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method,
      redirect: "manual",
      headers: {
        ...denAuth(s.stateDir),
        accept: p.startsWith("/api/") ? "application/json" : "text/html",
        "content-type": "application/json",
      },
      ...(method === "GET" ? {} : { body: "{}" }),
    }),
  );
  const body = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(body);
  } catch {
    json = {};
  }
  return { status: r.status, json };
}

beforeAll(async () => {
  s = await startAgentsPageServer({
    userYml: "release:\n  repos:\n    - name: seeded-repo\n",
  });
  config = path.join(s.tmp, "dist", "config", "acme.yml");
  original = fs.readFileSync(config, "utf-8");
}, 120_000);

afterAll(async () => {
  await s?.stop();
});

describe("issue 2486: routes with the keys unset", () => {
  it.each([
    ...VERIFY.map((p) => [p, "features.verify"]),
    ...RELEASES.map((p) => [p, "features.releases"]),
  ])("GET %s is 404", async (p, key) => {
    features("");
    const r = await req(p);
    expect(r.status).toBe(404);
    if (p.startsWith("/api/"))
      expect(r.json).toMatchObject({ code: "feature_off", key });
  });

  it.each(POSTS)("POST %s is 404 feature_off", async (p) => {
    features("");
    const r = await req(p, "POST");
    expect(r.status).toBe(404);
    expect(r.json.code).toBe("feature_off");
  });

  it("the shell is told both are off", async () => {
    features("");
    expect((await s.settingsGet()).features).toEqual({
      verify: false,
      releases: false,
    });
  });

  it("a non-boolean reads as off", async () => {
    features('features:\n  verify: "yes"\n  releases: 1');
    expect((await req("/verify")).status).toBe(404);
    expect((await req("/release")).status).toBe(404);
  });
});

describe("issue 2486: with a key true", () => {
  it("its routes answer again and the other's stay 404", async () => {
    features("features:\n  verify: true");
    expect((await req("/verify")).status).toBe(200);
    expect((await req("/tests")).status).toBe(301);
    expect((await req("/release")).status).toBe(404);
    features("features:\n  releases: true");
    expect((await req("/release")).status).toBe(200);
    expect((await req("/verify")).status).toBe(404);
  });

  it("earlier data shows unchanged after off then on", async () => {
    features("features:\n  releases: true");
    const before = (await req("/api/release/config")).json;
    expect(JSON.stringify(before)).toContain("seeded-repo");
    features("");
    expect((await req("/api/release/config")).status).toBe(404);
    features("features:\n  releases: true");
    expect((await req("/api/release/config")).json).toEqual(before);
  });
});
