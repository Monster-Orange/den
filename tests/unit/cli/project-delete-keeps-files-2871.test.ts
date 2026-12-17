import { describe, expect, it } from "@jest/globals";
import { workspaceViaServer } from "../../../src/projects/workspace-person.js";
import { nothingChanged } from "../../../src/startup/cli/workspace-delete-cli.js";
import type { PersonServer } from "../../../src/sign-in/person-server-cli.js";

function fake(): {
  server: PersonServer;
  calls: { method: string; path: string; body: unknown }[];
} {
  const calls: { method: string; path: string; body: unknown }[] = [];
  return {
    calls,
    server: async (method, path, body) => {
      calls.push({ method, path, body });
      return { status: 200, json: { ok: true } };
    },
  };
}

describe("the command line's project delete (issue 2871)", () => {
  it("keeps the files unless the request says to delete them", async () => {
    const f = fake();
    await workspaceViaServer("delete", "demo", f.server);
    const body = f.calls[0]?.body as Record<string, unknown>;
    expect(f.calls[0]?.method).toBe("DELETE");
    expect(body.name).toBe("demo");
    expect(body.cleanupDirectory).not.toBe(true);
  });

  it("asks to delete the files, and the unpushed work, only when told", async () => {
    const f = fake();
    await workspaceViaServer("delete", "demo", f.server, {
      deleteFiles: true,
      deleteUnpushed: true,
    });
    const body = f.calls[0]?.body as Record<string, unknown>;
    expect([body.cleanupDirectory, body.deleteUnpushed]).toEqual([true, true]);
  });

  it("does not say nothing was changed when some files may already be gone", () => {
    expect(nothingChanged("folder_not_deleted")).toBe(false);
    expect(nothingChanged("unpushed_work")).toBe(true);
    expect(nothingChanged(undefined)).toBe(true);
  });
});
