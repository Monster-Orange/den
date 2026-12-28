import { afterEach, describe, expect, it, jest } from "@jest/globals";
import realFs from "fs";
import * as path from "path";
import { agents } from "./helpers/stop-rig.js";
import { cleanupRigs } from "./helpers/rig.js";

afterEach(cleanupRigs);

const TMP_SUFFIX = /\.\d+\.[0-9a-f]{8}\.tmp$/;

describe("issue 3397: what an agent's start forces to disk", () => {
  it("only the records a crash must not lose", async () => {
    const write = jest.spyOn(realFs, "writeFileSync");
    let calls: { file: string; flush: boolean }[] = [];
    let state = "";
    try {
      const { r } = await agents(1);
      state = r.stateDir;
      calls = write.mock.calls
        .filter(([f]) => TMP_SUFFIX.test(String(f)))
        .map(([f, , o]) => ({
          file: path.relative(state, String(f).replace(TMP_SUFFIX, "")),
          flush: (o as { flush?: boolean }).flush === true,
        }))
        .filter((c) => !c.file.startsWith(".."));
    } finally {
      write.mockRestore();
    }
    const names = (flush: boolean) =>
      calls
        .filter((c) => c.flush === flush)
        .map((c) => c.file.replace(/^sessions\/.*/, "sessions/<id>"))
        .sort();
    expect(names(true)).toEqual([
      "actor-tokens.json",
      "actor-tokens.json",
      "agent-files/w0/conversations.json",
      "agent-files/w0/rotation.json",
      "agents/w0.json",
      "sessions/<id>",
    ]);
    expect(names(false)).toEqual([
      "actor-token/w0/token",
      "agent-files/w0/env-hold.sh",
      "agent-files/w0/env-hold.sh",
      "agent-files/w0/instructions.json",
      "agent-files/w0/mcp.json",
      "agent-files/w0/settings.json",
      "agent-signing/sign-guard-x509.sh",
      "agent-signing/sign-guard.sh",
    ]);
  });
});
