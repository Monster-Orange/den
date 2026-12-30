import { describe, expect, it } from "@jest/globals";
import {
  guardContext,
  ROUTE_HANDLED,
  type ContextLike,
} from "../../../src/gate/pw-guard.js";

type Handler = (r: unknown) => Promise<void>;

async function guarded() {
  let handler: Handler | undefined;
  const ctx = {
    route: (_p: string, h: Handler) => {
      handler = h;
      return Promise.resolve();
    },
  };
  const blocked: string[] = [];
  await guardContext(ctx as unknown as ContextLike, ["127.0.0.1:4100"], (u) =>
    blocked.push(u),
  );
  return { handler: handler!, blocked };
}

const taken = () => new Error(`route.X: ${ROUTE_HANDLED}!`);
const route = (url: string, fail?: Error) => ({
  request: () => ({ url: () => url }),
  continue: () => (fail ? Promise.reject(fail) : Promise.resolve()),
  abort: () => (fail ? Promise.reject(fail) : Promise.resolve()),
});

describe("issue 3342: a request another handler already answered", () => {
  it("an allowed request that was answered elsewhere is not an error", async () => {
    const g = await guarded();
    await expect(
      g.handler(route("http://127.0.0.1:4100/api/x", taken())),
    ).resolves.toBeUndefined();
    expect(g.blocked).toEqual([]);
  });

  it("any other failure of an allowed request still surfaces", async () => {
    const g = await guarded();
    await expect(
      g.handler(route("http://127.0.0.1:4100/api/x", new Error("closed"))),
    ).rejects.toThrow("closed");
  });

  it("a refused request is still reported, and its failure still surfaces", async () => {
    const g = await guarded();
    await expect(
      g.handler(route("http://127.0.0.1:80/", taken())),
    ).rejects.toThrow(ROUTE_HANDLED);
    expect(g.blocked).toEqual(["http://127.0.0.1:80/"]);
  });
});
