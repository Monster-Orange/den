import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { AgentError, assertSettingsFit } from "../../../src/agents/deps-cli.js";
import {
  SETTINGS_LIMIT_BYTES,
  SETTINGS_TOO_LARGE,
} from "../../../src/shared/agents/settings-size.js";

describe("issue 2567: a start that would pass the settings limit is refused", () => {
  it("over the limit: refused with the code", () => {
    const files = { "/f/settings.json": "x".repeat(SETTINGS_LIMIT_BYTES + 1) };
    let err: unknown;
    try {
      assertSettingsFit(files);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AgentError);
    expect((err as AgentError).code).toBe(SETTINGS_TOO_LARGE);
    expect((err as AgentError).status).toBe(409);
  });

  it("at the limit and under: allowed", () => {
    expect(() =>
      assertSettingsFit({
        "/f/settings.json": "x".repeat(SETTINGS_LIMIT_BYTES),
      }),
    ).not.toThrow();
    expect(() => assertSettingsFit(undefined)).not.toThrow();
  });

  it("both ways of writing an agent's files check the size first", () => {
    for (const f of ["start-cli.ts", "lifecycle-cli.ts"]) {
      const src = fs.readFileSync(
        path.join(__dirname, "../../../src/agents", f),
        "utf-8",
      );
      const w = src.indexOf("writeRuntimeFiles(input.filesDir");
      expect(
        src.lastIndexOf("assertSettingsFit(out.files)", w),
      ).toBeGreaterThan(w - 80);
    }
  });
});
