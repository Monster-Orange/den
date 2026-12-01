import { describe, expect, it } from "@jest/globals";
import {
  classifyServerInfo,
  classifyServerInfoResponse,
  foreignServerMessage,
  staleOwnServerPid,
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

  it("a failing server-info is never ours, whoever listens: no caller may send it a token", () => {
    const failed = '{"ok":false,"code":"internal"}';
    expect(
      classifyServerInfoResponse(500, failed, OWN, () => "/srv/acme"),
    ).toEqual({
      kind: "foreign",
      who: "a non-Den server",
    });
  });

  it("a stale server of ours: in our folder and running Den's server entry", () => {
    const cwds: Record<number, string> = {
      7: "/srv/elsewhere",
      42: "/srv/acme",
      43: "/srv/acme",
    };
    const cwdOf = (pid: number): string | null => cwds[pid] ?? null;
    const denServer = (pid: number): boolean => pid === 42 || pid === 7;
    expect(staleOwnServerPid(1, OWN, denServer, cwdOf, () => [7, 43, 42])).toBe(
      42,
    );
  });

  it("not stale: another folder, an unknown folder, or not Den's server entry", () => {
    const yes = (): boolean => true;
    const no = (): boolean => false;
    expect(
      staleOwnServerPid(
        1,
        OWN,
        yes,
        () => "/srv/other",
        () => [42],
      ),
    ).toBeUndefined();
    expect(staleOwnServerPid(1, OWN, yes, noCwd, () => [42])).toBeUndefined();
    expect(
      staleOwnServerPid(
        1,
        OWN,
        no,
        () => "/srv/acme",
        () => [42],
      ),
    ).toBeUndefined();
    expect(
      staleOwnServerPid(
        1,
        OWN,
        yes,
        () => "/srv/acme",
        () => [],
      ),
    ).toBeUndefined();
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
