import { describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../src/edge/server-routes.js", () => ({
  sharedEdgeSilent: () => true,
  stackServer: async () => null,
}));

import { ensureEdge } from "../../../src/projects/stack-command";
import type { StackContext } from "../../../src/projects/stacks/runtime";

describe("stack up while a lease is held and the shared edge is silent", () => {
  it("names the setting that lets the lease go", async () => {
    await expect(
      ensureEdge({ edge: {} } as unknown as StackContext),
    ).rejects.toThrow(/edge\.server: off/);
  });
});
