import { describe, expect, it } from "@jest/globals";
import {
  classifyServerInfo,
  classifyServerInfoResponse,
  foreignServerMessage,
} from "../../../src/edge/server-identity.js";

const OWN = { root: "/srv/acme", product: "acme" };
const noCwd = (): string | null => null;

describe("classifyServerInfo", () => {
  it("our root and product: ours", () => {
    expect(
      classifyServerInfo(
        { pid: 9, version: "0.2.6", root: "/srv/acme", product: "acme" },
        OWN,
        noCwd,
      ),
    ).toEqual({ kind: "ours", version: "0.2.6", pid: 9 });
  });

  it("another root, or our root under another product: foreign, named", () => {
    expect(
      classifyServerInfo(
        { root: "/srv/other", product: "acme-ops" },
        OWN,
        noCwd,
      ),
    ).toEqual({ kind: "foreign", who: "acme-ops at /srv/other" });
    expect(
      classifyServerInfo(
        { root: "/srv/acme", product: "acme-ops" },
        OWN,
        noCwd,
      ),
    ).toEqual({ kind: "foreign", who: "acme-ops at /srv/acme" });
  });

  it("an older server with no root: ours only when it runs from our root", () => {
    const old = { pid: 42, version: "0.2.3" };
    expect(classifyServerInfo(old, OWN, () => "/srv/acme")).toEqual({
      kind: "ours",
      version: "0.2.3",
      pid: 42,
    });
    expect(classifyServerInfo(old, OWN, () => "/srv/other")).toEqual({
      kind: "foreign",
      who: "another server (Den 0.2.3)",
    });
    expect(classifyServerInfo(old, OWN, noCwd).kind).toBe("foreign");
  });

  it("anything that is not a Den server-info: a non-Den server", () => {
    for (const body of [null, [], "x", { hello: 1 }])
      expect(classifyServerInfo(body, OWN, noCwd)).toEqual({
        kind: "foreign",
        who: "a non-Den server",
      });
    expect(classifyServerInfoResponse(404, "nope", OWN, noCwd)).toEqual({
      kind: "foreign",
      who: "a non-Den server",
    });
    expect(classifyServerInfoResponse(200, "<html>", OWN, noCwd).kind).toBe(
      "foreign",
    );
  });

  it("a failing server-info from a listener in our folder: ours, broken, with its pid", () => {
    const cwds: Record<number, string> = {
      7: "/srv/elsewhere",
      42: "/srv/acme",
    };
    const cwdOf = (pid: number): string | null => cwds[pid] ?? null;
    const failed = '{"ok":false,"code":"internal","requestId":"16ae6811"}';
    expect(
      classifyServerInfoResponse(500, failed, OWN, cwdOf, () => [7, 42]),
    ).toEqual({ kind: "ours", pid: 42, broken: true });
    expect(
      classifyServerInfoResponse(200, "<html>", OWN, cwdOf, () => [42]),
    ).toEqual({ kind: "ours", pid: 42, broken: true });
  });

  it("a failing server-info from any other listener stays foreign", () => {
    const failed = '{"ok":false,"code":"internal"}';
    for (const cwdOf of [noCwd, (): string | null => "/srv/other"])
      expect(
        classifyServerInfoResponse(500, failed, OWN, cwdOf, () => [42]),
      ).toEqual({ kind: "foreign", who: "a non-Den server" });
    expect(
      classifyServerInfoResponse(
        500,
        failed,
        OWN,
        () => "/srv/acme",
        () => [],
      ),
    ).toEqual({ kind: "foreign", who: "a non-Den server" });
  });

  it("an empty 200 is a server still starting, not a foreign one", () => {
    expect(classifyServerInfoResponse(200, "", OWN, noCwd)).toEqual({
      kind: "unresponsive",
      why: "empty",
    });
  });

  it("the message names the port and the owner", () => {
    expect(foreignServerMessage(7001, "acme-ops at /srv/other")).toBe(
      "port 7001 is in use by acme-ops at /srv/other",
    );
  });
});
