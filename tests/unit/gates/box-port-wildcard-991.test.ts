import { describe, expect, it } from "@jest/globals";
import {
  allowOf,
  allowedUrl,
  checkBaseUrl,
} from "../../../src/shared/gates/pw-guard.js";

describe("issue 991: a loopback host with any port", () => {
  it("checkBaseUrl takes host:* on loopback only", () => {
    expect(checkBaseUrl("http://127.0.0.1:*")).toBeNull();
    expect(checkBaseUrl("http://localhost:*")).toBeNull();
    expect(checkBaseUrl("http://den.localhost:*/")).toBeNull();
    expect(checkBaseUrl("http://example.com:*")).toMatch(/loopback/);
    expect(checkBaseUrl("ftp://127.0.0.1:*")).toMatch(/http or https/);
    expect(checkBaseUrl("http://127.0.0.1:*80")).not.toBeNull();
  });

  it("allowOf keeps the wildcard", () => {
    expect(allowOf("http://127.0.0.1:*")).toBe("127.0.0.1:*");
    expect(allowOf("http://Den.localhost:*/x")).toBe("den.localhost:*");
  });

  it("allowedUrl: host:* covers only the run's own ports, never 80 or 443; no other host", () => {
    const allow = ["127.0.0.1:*"];
    const own = new Set([4100, 51234, 80, 443]);
    expect(allowedUrl("http://127.0.0.1:4100/a", allow, own)).toBe(true);
    expect(allowedUrl("ws://127.0.0.1:51234/ws", allow, own)).toBe(true);
    expect(allowedUrl("http://127.0.0.1:5432/", allow, own)).toBe(false);
    expect(allowedUrl("http://127.0.0.1:4100/a", allow)).toBe(false);
    expect(allowedUrl("http://127.0.0.1:4100/a", allow, new Set())).toBe(false);
    expect(allowedUrl("http://127.0.0.1:4100/a", ["127.0.0.1:4100"])).toBe(
      true,
    );
    for (const url of [
      "http://127.0.0.1:80/",
      "https://127.0.0.1:443/",
      "http://127.0.0.1/",
      "https://127.0.0.1/",
      "ws://127.0.0.1/",
      "http://127.0.0.2:4100/",
    ])
      expect([url, allowedUrl(url, allow, own)]).toEqual([url, false]);
  });

  it("allowedUrl: 127.0.0.1, localhost and *.localhost are one loopback host", () => {
    const own = new Set([55734]);
    for (const [allow, url] of [
      ["127.0.0.1:*", "http://localhost:55734/agents"],
      ["127.0.0.1:*", "ws://den.localhost:55734/ws"],
      ["localhost:*", "http://127.0.0.1:55734/agents"],
      ["den.localhost:*", "http://localhost:55734/"],
      ["127.0.0.1:55734", "http://localhost:55734/"],
      ["localhost:55734", "http://127.0.0.1:55734/"],
    ])
      expect([allow, url, allowedUrl(url!, [allow!], own)]).toEqual([
        allow,
        url,
        true,
      ]);
    for (const [allow, url] of [
      ["127.0.0.1:*", "http://localhost:5432/"],
      ["localhost:55734", "http://127.0.0.1:5433/"],
      ["127.0.0.1:*", "http://localhost/"],
      ["localhost:*", "https://127.0.0.1:443/"],
      ["localhost:*", "http://[::1]:55734/"],
      ["localhost:*", "http://127.0.0.2:55734/"],
      ["127.0.0.1:*", "http://example.com:55734/"],
      ["localhost:*", "http://localhost.example.com:55734/"],
    ])
      expect([allow, url, allowedUrl(url!, [allow!], own)]).toEqual([
        allow,
        url,
        false,
      ]);
  });
});
