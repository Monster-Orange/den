import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import { listLive, readFolder } from "../../live-listing.js";

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "den-3175-"));
  fs.mkdirSync(path.join(root, "home", "notifications.json.lock"), {
    recursive: true,
  });
  fs.writeFileSync(path.join(root, "home", "login-env.json"), "{}");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const lock = () => path.join(root, "home", "notifications.json.lock");

describe("listing a folder a running server writes to", () => {
  it("skips a folder deleted after it was listed, and keeps the rest", () => {
    const found = listLive(root, (dir) => {
      const entries = readFolder(dir);
      if (dir === path.join(root, "home"))
        fs.rmSync(lock(), { recursive: true });
      return entries;
    });
    expect(found).toContain(path.join("home", "login-env.json"));
  });

  it("still fails on any other error", () => {
    expect(() =>
      listLive(root, () => {
        throw Object.assign(new Error("no"), { code: "EACCES" });
      }),
    ).toThrow(expect.objectContaining({ code: "EACCES" }));
  });
});
