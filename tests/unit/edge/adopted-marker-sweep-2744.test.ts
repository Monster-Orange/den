import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  markOwnFiles,
  routeFiles,
  routeHeader,
  thisDen,
} from "../../../src/projects/stacks/claims.js";

let tmp: string;
const other = { id: "f".repeat(16), name: "other", root: "/srv/other" };
const claim = (stack: string) =>
  JSON.parse(
    fs.readFileSync(path.join(tmp, "claims", `${stack}.json`), "utf8"),
  );
const old = (o: object) => JSON.stringify(o);
const bare = () => {
  const { id, name, root } = thisDen();
  return { id, name, root };
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-sweep-"));
  fs.mkdirSync(path.join(tmp, "claims"));
  fs.mkdirSync(path.join(tmp, "dynamic"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the web server marks every file of this Den at start (item 13)", () => {
  it("adds the marker to claims of running and of stopped stacks", () => {
    fs.writeFileSync(path.join(tmp, "claims", "up.json"), old(bare()));
    fs.writeFileSync(path.join(tmp, "claims", "stopped.json"), old(bare()));
    markOwnFiles(tmp);
    expect(claim("up")).toEqual({ ...bare(), edgeMarker: 1 });
    expect(claim("stopped")).toEqual({ ...bare(), edgeMarker: 1 });
  });

  it("adds the marker to the header of this Den's route files and keeps the rest", () => {
    const body = "http:\n  routers: {}\n";
    const header = `# den-claim: ${old({ ...bare(), stack: "up", networks: ["n"] })}\n`;
    fs.writeFileSync(path.join(tmp, "dynamic", "stack-up.yml"), header + body);
    markOwnFiles(tmp);
    const text = fs.readFileSync(
      path.join(tmp, "dynamic", "stack-up.yml"),
      "utf8",
    );
    expect(text.endsWith(body)).toBe(true);
    const [f] = routeFiles(tmp);
    expect(f?.header).toMatchObject({
      id: thisDen().id,
      stack: "up",
      networks: ["n"],
      edgeMarker: 1,
    });
  });

  it("never touches another Den's claim or route file", () => {
    fs.writeFileSync(path.join(tmp, "claims", "theirs.json"), old(other));
    const theirs = `# den-claim: ${old({ ...other, stack: "t", networks: [] })}\nx: 1\n`;
    fs.writeFileSync(path.join(tmp, "dynamic", "stack-t.yml"), theirs);
    markOwnFiles(tmp);
    expect(claim("theirs")).toEqual(other);
    expect(
      fs.readFileSync(path.join(tmp, "dynamic", "stack-t.yml"), "utf8"),
    ).toBe(theirs);
  });

  it("leaves a file that already has the marker byte for byte", () => {
    const text = old({ ...bare(), edgeMarker: 1 });
    const file = path.join(tmp, "claims", "a.json");
    fs.writeFileSync(file, text);
    const before = fs.statSync(file).mtimeMs;
    markOwnFiles(tmp);
    expect(fs.readFileSync(file, "utf8")).toBe(text);
    expect(fs.statSync(file).mtimeMs).toBe(before);
  });

  it("does nothing to an unreadable claim and keeps going", () => {
    fs.writeFileSync(path.join(tmp, "claims", "bad.json"), "{ nope");
    fs.writeFileSync(path.join(tmp, "claims", "ok.json"), old(bare()));
    expect(() => markOwnFiles(tmp)).not.toThrow();
    expect(claim("ok").edgeMarker).toBe(1);
    expect(fs.readFileSync(path.join(tmp, "claims", "bad.json"), "utf8")).toBe(
      "{ nope",
    );
  });

  it("writes nothing while the folder is adopted", () => {
    fs.writeFileSync(path.join(tmp, "claims", "a.json"), old(bare()));
    fs.writeFileSync(path.join(tmp, "den-edge-adopted.json"), "{}");
    markOwnFiles(tmp);
    expect(claim("a")).toEqual(bare());
  });
});

describe("routeHeader carries the marker", () => {
  it("spreads thisDen", () => {
    expect(routeHeader("s", [])).toContain('"edgeMarker":1');
  });
});
