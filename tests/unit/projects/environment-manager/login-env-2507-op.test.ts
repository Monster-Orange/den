import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";

jest.mock("../../../../src/shared/den-config.js", () => ({
  ...jest.requireActual<object>("../../../../src/shared/den-config.js"),
  readUserConfig: jest.fn(() => ({})),
}));
jest.mock("../../../../src/secrets/command-op.js", () => ({
  withCommandOp: (env: NodeJS.ProcessEnv) => ({
    ...env,
    OP_SERVICE_ACCOUNT_TOKEN: "saved-token-2507",
  }),
}));

import {
  asPerson,
  forgetLoginEnv,
  loadLoginEnv,
} from "../../../../src/shared/process/login-env.js";
import { commandServiceEnv } from "../../../../src/projects/environment-manager/service-env.js";

describe("issue 2507: the saved 1Password token wins over the profile", () => {
  let home: string;
  let saved: NodeJS.ProcessEnv;

  beforeEach(() => {
    saved = { ...process.env };
    home = fs.mkdtempSync(path.join(os.tmpdir(), "den-2507-op-"));
    fs.writeFileSync(
      path.join(home, ".bash_profile"),
      "export OP_SERVICE_ACCOUNT_TOKEN=profile-token-2507\nexport PROFILE_ONLY_2507=1\n",
    );
    for (const k of Object.keys(process.env))
      Reflect.deleteProperty(process.env, k);
    Object.assign(process.env, {
      PATH: "/usr/bin:/bin",
      HOME: home,
      SHELL: "/bin/bash",
      DEN_LOGIN_SHELL: "/bin/bash",
    });
    forgetLoginEnv();
  });

  afterEach(() => {
    for (const k of Object.keys(process.env))
      Reflect.deleteProperty(process.env, k);
    Object.assign(process.env, saved);
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("a command gets the saved token and the other profile variables", async () => {
    await loadLoginEnv();
    const { env } = commandServiceEnv(undefined);
    expect(env.OP_SERVICE_ACCOUNT_TOKEN).toBe("saved-token-2507");
    expect(env.PROFILE_ONLY_2507).toBe("1");
    const person = asPerson(() => commandServiceEnv(undefined).env);
    expect(person.OP_SERVICE_ACCOUNT_TOKEN).toBe("saved-token-2507");
  });
});
