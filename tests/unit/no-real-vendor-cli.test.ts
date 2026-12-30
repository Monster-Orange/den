import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

describe("the real PATH every spawn inherits", () => {
  it.each(["launchctl", "gh", "claude", "codex", "gemini", "grok"])(
    "%s is an inert stand-in",
    (bin) => {
      const r = spawnSync("sh", ["-c", `command -v ${bin}`], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        encoding: "utf-8",
      });
      expect(r.stdout.trim()).toMatch(/\/no-vendor-cli\//);
    },
  );
});
