import { describe, expect, it } from "@jest/globals";
import {
  forgetHubToken,
  hubTokenProblem,
  newHubTokenCache,
  readHubToken,
  rememberHubToken,
  type HubConfig,
} from "../../../src/hub-link/hub.js";
import type { SecretsProvider } from "../../../src/secrets/stores/index.js";

const TOKEN = "hubi_TESTONLYcount123";
const cfg: HubConfig = {
  url: "https://hub.example.test",
  tokenRef: { vault: "v", item: "i", field: "HUB_T", key: "HUB_T" },
  tokenFrom: "hub.token",
  allowTools: true,
};

function counting(...answers: (string | Error)[]) {
  const s = { reads: 0 };
  const next = () => answers[Math.min(s.reads - 1, answers.length - 1)];
  const read = async () => {
    s.reads++;
    const a = next();
    if (a instanceof Error) throw a;
    return a;
  };
  const provider = (() =>
    ({
      get: read,
      tryGet: read,
    }) as unknown as SecretsProvider) as () => SecretsProvider;
  return { s, provider };
}

const RATE = new Error(
  "[ERROR] Too many requests. Your client has been rate-limited.",
);

describe("the Hub token is read once, not per call", () => {
  it("100 Hub calls make 1 read", async () => {
    const { s, provider } = counting(TOKEN);
    const cache = newHubTokenCache();
    for (let i = 0; i < 100; i++)
      expect(await readHubToken(cfg, provider, cache)).toBe(TOKEN);
    expect(s.reads).toBe(1);
  });

  it("a store failure keeps the last good token and never reads per call", async () => {
    const { s, provider } = counting(TOKEN, RATE);
    const cache = newHubTokenCache();
    let now = 1_000_000;
    expect(await readHubToken(cfg, provider, cache, now)).toBe(TOKEN);
    expect(forgetHubToken(cache, now)).toBe(true);
    for (let i = 0; i < 50; i++) {
      now += 100;
      expect(await readHubToken(cfg, provider, cache, now)).toBe(TOKEN);
    }
    expect(s.reads).toBe(2);
  });

  it("no good token yet: the store's own words, and when Den tries again; it backs off", async () => {
    const { s, provider } = counting(RATE);
    const cache = newHubTokenCache();
    let now = 2_000_000;
    for (let i = 0; i < 50; i++) {
      now += 100;
      expect(await readHubToken(cfg, provider, cache, now)).toBeNull();
    }
    expect(s.reads).toBe(1);
    const p = hubTokenProblem(cache, now);
    expect(p).toMatch(/Den can't read the Hub token from its secrets store/);
    expect(p).toMatch(/rate-limited/);
    expect(p).toMatch(/trying again in \d+ (min|s)/);
    now += 10 * 60_000;
    await readHubToken(cfg, provider, cache, now);
    expect(s.reads).toBe(2);
  });

  it("401s let it read again at most once a minute; connecting again reads at once", async () => {
    const { s, provider } = counting(TOKEN);
    const cache = newHubTokenCache();
    const now = 3_000_000;
    await readHubToken(cfg, provider, cache, now);
    expect(forgetHubToken(cache, now)).toBe(true);
    await readHubToken(cfg, provider, cache, now);
    expect(forgetHubToken(cache, now + 5_000)).toBe(false);
    await readHubToken(cfg, provider, cache, now + 5_000);
    expect(s.reads).toBe(2);
    forgetHubToken(cache, now + 6_000, { now: true });
    await readHubToken(cfg, provider, cache, now + 6_000);
    expect(s.reads).toBe(3);
  });
});

describe("calls at the same moment share one read (0.4.48)", () => {
  it("10 calls while a read is out: 1 read, all get its token", async () => {
    const { s, provider } = counting(TOKEN);
    const cache = newHubTokenCache();
    const got = await Promise.all(
      Array.from({ length: 10 }, () => readHubToken(cfg, provider, cache)),
    );
    expect(got).toEqual(Array(10).fill(TOKEN));
    expect(s.reads).toBe(1);
  });

  it("a failed read counts once: the first wait is a minute, not two", async () => {
    const { s, provider } = counting(RATE);
    const cache = newHubTokenCache();
    const now = 5_000_000;
    await Promise.all([
      readHubToken(cfg, provider, cache, now),
      readHubToken(cfg, provider, cache, now),
    ]);
    expect(s.reads).toBe(1);
    expect(cache.failures).toBe(1);
    expect(cache.retryAt).toBe(now + 60_000);
  });
});

describe("a read out when Den writes the token itself (0.4.48)", () => {
  it("Connect or a rotation while a read is out: the new token stays", async () => {
    let release!: (v: string) => void;
    const provider = (() =>
      ({
        get: () => new Promise<string>((r) => (release = r)),
      }) as unknown as SecretsProvider) as () => SecretsProvider;
    const cache = newHubTokenCache();
    const out = readHubToken(cfg, provider, cache);
    rememberHubToken(cfg, "hubi_TESTONLYfresh", cache);
    release("hubi_TESTONLYold");
    await out;
    expect(await readHubToken(cfg, provider, cache)).toBe("hubi_TESTONLYfresh");
  });
});
