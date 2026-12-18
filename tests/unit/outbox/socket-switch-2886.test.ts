import { describe, expect, it } from "@jest/globals";
import {
  configKeyNames,
  patchConfigKey,
} from "../../../src/ui/cli/config-command.js";
import {
  SOCKET_KEY,
  socketRouteOn,
} from "../../../src/outbox/socket-switch.js";

describe("the socket route switch (config key, no settings row)", () => {
  it("is a known config key", () => {
    expect(SOCKET_KEY).toBe("outbox.socket_route");
    expect(configKeyNames()).toContain(SOCKET_KEY);
  });

  it("is on when nothing is set, and off only for false", () => {
    expect(socketRouteOn(null)).toBe(true);
    expect(socketRouteOn({})).toBe(true);
    expect(socketRouteOn({ outbox: { socket_route: "yes" } })).toBe(true);
    expect(socketRouteOn({ outbox: { socket_route: false } })).toBe(false);
    expect(socketRouteOn({ outbox: { socket_route: true } })).toBe(true);
  });

  it("sets, refuses a non-boolean, and removes", () => {
    const user: Record<string, unknown> = {};
    expect(patchConfigKey(user, SOCKET_KEY, true)).toEqual({ ok: true });
    expect(user.outbox).toEqual({ socket_route: true });
    expect(socketRouteOn(user)).toBe(true);
    const bad = patchConfigKey(user, SOCKET_KEY, "maybe");
    expect(bad.ok).toBe(false);
    expect(user.outbox).toEqual({ socket_route: true });
    expect(patchConfigKey(user, SOCKET_KEY, false)).toEqual({ ok: true });
    expect(socketRouteOn(user)).toBe(false);
    expect(patchConfigKey(user, SOCKET_KEY, null)).toEqual({ ok: true });
    expect(user.outbox).toBeUndefined();
  });
});
