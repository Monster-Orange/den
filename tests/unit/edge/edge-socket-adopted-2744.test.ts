import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { edgeSocket } from "../../../src/edge/server-client.js";

let home = "";
const base = () => path.join(home, ".local", "share", "den-edge");
const pointer = (text: string) => {
  fs.mkdirSync(base(), { recursive: true });
  fs.writeFileSync(path.join(base(), "adopted.json"), text);
};

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "esa-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe("the client finds an adopted edge's socket (#2744)", () => {
  it("uses the base folder's socket with no pointer", () => {
    expect(edgeSocket({ HOME: home })).toBe(path.join(base(), "api.sock"));
  });

  it("follows adopted.json to the adopted folder", () => {
    pointer(JSON.stringify({ root: "/adopted/edge" }));
    expect(edgeSocket({ HOME: home })).toBe("/adopted/edge/api.sock");
  });

  it("ignores a pointer that is damaged or not an absolute path", () => {
    for (const text of ["{", JSON.stringify({ root: "relative" }), "[]"]) {
      pointer(text);
      expect(edgeSocket({ HOME: home })).toBe(path.join(base(), "api.sock"));
    }
  });

  it("lets DEN_EDGE_SOCKET win", () => {
    pointer(JSON.stringify({ root: "/adopted/edge" }));
    expect(edgeSocket({ HOME: home, DEN_EDGE_SOCKET: "/x/s.sock" })).toBe(
      "/x/s.sock",
    );
  });
});
