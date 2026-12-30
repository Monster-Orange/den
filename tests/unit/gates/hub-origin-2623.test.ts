import { describe, expect, it } from "@jest/globals";
import {
  allowOfHub,
  allowedUrl,
  guardContext,
  type ContextLike,
} from "../../../src/gate/pw-guard.js";

const HUB = "https://hub.example.test";
const allow = ["127.0.0.1:*", allowOfHub(HUB)!];

describe("issue 2623: the gate browser reaches the linked Hub's https origin, nothing wider", () => {
  it("allowOfHub: an https address on the default port gives its origin", () => {
    expect(allowOfHub(HUB)).toBe("https://hub.example.test");
    expect(allowOfHub("https://Hub.Example.test/")).toBe(
      "https://hub.example.test",
    );
    expect(allowOfHub("https://hub.example.test/some/path?q=1")).toBe(
      "https://hub.example.test",
    );
    expect(allowOfHub("https://hub.example.test:443")).toBe(
      "https://hub.example.test",
    );
  });

  it("allowOfHub: a custom port is a host:port entry; nothing else gives an entry", () => {
    expect(allowOfHub("https://hub.example.test:8443")).toBe(
      "hub.example.test:8443",
    );
    expect(allowOfHub("http://hub.example.test")).toBeNull();
    expect(allowOfHub("http://localhost:4000")).toBeNull();
    expect(allowOfHub("https://user:pw@hub.example.test")).toBeNull();
    expect(allowOfHub("not a url")).toBeNull();
    expect(allowOfHub("")).toBeNull();
    expect(allowOfHub(null)).toBeNull();
  });

  it("a Hub page, its files and its wss twin load", () => {
    for (const u of [
      "https://hub.example.test/",
      "https://hub.example.test/acme/a/mock-1/v/2",
      "https://hub.example.test:443/api/artifacts/x/versions/1/files/abc",
      "https://HUB.example.test/x",
      "wss://hub.example.test/live",
    ])
      expect([u, allowedUrl(u, allow)]).toEqual([u, true]);
  });

  it("any other https host, a look-alike, a subdomain, plain http, user:pass or another port stays blocked", () => {
    for (const u of [
      "https://other.example.test/",
      "https://hub.example.test.evil.test/",
      "https://xhub.example.test/",
      "https://a.hub.example.test/",
      "https://example.test/",
      "http://hub.example.test/",
      "ws://hub.example.test/live",
      "https://user:pw@hub.example.test/",
      "https://hub.example.test:8443/",
      "https://hub.example.test:80/",
      "ftp://hub.example.test/",
    ])
      expect([u, allowedUrl(u, allow)]).toEqual([u, false]);
  });

  it("with no Hub entry the Hub page is blocked, as before", () => {
    expect(allowedUrl("https://hub.example.test/", ["127.0.0.1:*"])).toBe(
      false,
    );
  });

  it("the browser's request guard lets the Hub through and aborts the rest as blockedbyclient", async () => {
    let handler: ((r: unknown) => Promise<void>) | undefined;
    const ctx = {
      route: (_p: string, h: (r: unknown) => Promise<void>) => {
        handler = h;
        return Promise.resolve();
      },
    };
    const blocked: string[] = [];
    await guardContext(ctx as unknown as ContextLike, allow, (u) =>
      blocked.push(u),
    );
    const seen: [string, string][] = [];
    for (const url of [
      "https://hub.example.test/acme/a/x",
      "https://other.example.test/",
    ])
      await handler!({
        request: () => ({ url: () => url }),
        continue: () => (seen.push([url, "continue"]), Promise.resolve()),
        abort: (code?: string) => (
          seen.push([url, `abort:${code}`]),
          Promise.resolve()
        ),
      });
    expect(seen).toEqual([
      ["https://hub.example.test/acme/a/x", "continue"],
      ["https://other.example.test/", "abort:blockedbyclient"],
    ]);
    expect(blocked).toEqual(["https://other.example.test/"]);
  });
});
