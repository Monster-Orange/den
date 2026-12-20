import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const order: string[] = [];

jest.mock("../../../src/projects/stacks/retire-choices.js", () => ({
  retireChoicesAfter: () => {
    order.push("names");
    return () => order.push("retire");
  },
}));
jest.mock(
  "../../../src/projects/environment-manager/workspace-manager.js",
  () => ({
    deleteWorkspaceDirectory: async () => {
      order.push("files");
    },
  }),
);
jest.mock("../../../src/projects/environment-manager/workspaces.js", () => ({
  deleteWorkspaceConfig: () => order.push("config"),
}));
jest.mock("../../../src/sign-in/person-server-cli.js", () => ({
  personServerFor: () => null,
}));
jest.mock("../../../src/projects/workspace-person.js", () => ({
  workspaceViaServer: async () => ({ kind: "unanswered" }),
}));

import { deleteProjectCli } from "../../../src/startup/cli/workspace-delete-cli.js";

describe("deleting a project from the command line retires its saved stack choices (issue 3258)", () => {
  beforeEach(() => {
    order.length = 0;
    jest.spyOn(console, "log").mockImplementation(() => undefined);
  });

  it("reads the stack names before the project's files go", async () => {
    await deleteProjectCli("demo", [
      "delete",
      "demo",
      "--delete-files",
      "--yes",
    ]);
    expect(order).toEqual(["names", "files", "config", "retire"]);
  });

  it("retires after the project is removed when its files stay", async () => {
    await deleteProjectCli("demo", ["delete", "demo", "--yes"]);
    expect(order).toEqual(["names", "config", "retire"]);
  });
});
