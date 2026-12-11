import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
  createResult,
  parseCreateArgs,
  type CreatePortOptions,
} from "../../../src/distribution/create.js";

const FREE: CreatePortOptions = { startPort: 41000, inUse: async () => false };
const HUB = "https://hub.example.test";
const before = process.env.DEN_ROOT;
let tmp = "";

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-create-hub-"));
});
afterEach(() => {
  if (before === undefined) delete process.env.DEN_ROOT;
  else process.env.DEN_ROOT = before;
  jest.resetModules();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const made = async (url: string) => {
  const dir = path.join(tmp, "d");
  const r = await createResult(
    parseCreateArgs(["acme", dir, "--hub", url], tmp),
    tmp,
    "0.0.0",
    FREE,
  );
  return { r, dir, yml: path.join(dir, "config", "acme.yml") };
};

const loaded = async (dir: string) => {
  process.env.DEN_ROOT = dir;
  jest.resetModules();
  return import("../../../src/hub-link/hub-default.js");
};

describe("den create --hub (issue 2500)", () => {
  it("writes hub.default_url, which Connect fills in", async () => {
    const { dir, yml } = await made(`${HUB}/`);
    const cfg = parseYaml(fs.readFileSync(yml, "utf-8")) as {
      hub?: Record<string, unknown>;
    };
    expect(cfg.hub).toEqual({ default_url: HUB });
    const m = await loaded(dir);
    expect(m.withDefaultUrl({ configured: false })).toEqual({
      configured: false,
      defaultUrl: HUB,
    });
    expect((await m.hubAddressRows({ configured: false })).checks).toEqual([]);
  });

  it.each([
    "http://hub.example.test",
    "http://localhost:7000",
    "https://someone:pw@hub.example.test",
    "not a url",
  ])("refuses %s and writes nothing", async (url) => {
    await expect(made(url)).rejects.toThrow();
    expect(fs.existsSync(path.join(tmp, "d"))).toBe(false);
  });

  it("an old hub.url gets a Doctor row, and the file is left as it is", async () => {
    const { dir, yml } = await made(HUB);
    const old = fs
      .readFileSync(yml, "utf-8")
      .replace(/^ {2}(default_)?url: .*$/m, `  url: ${HUB}`);
    fs.writeFileSync(yml, old);
    const m = await loaded(dir);
    expect((await m.hubAddressRows({ configured: false })).checks).toEqual([
      expect.objectContaining({ id: "hub:old-url", status: "warn" }),
    ]);
    expect(fs.readFileSync(yml, "utf-8")).toBe(old);
  });

  it.each([
    ["alone", `  url: ${HUB}`, HUB],
    [
      "beside default_url, which wins",
      `  url: ${HUB}\n  default_url: https://new.example.test`,
      "https://new.example.test",
    ],
  ])("an old hub.url %s is the default address", async (_, keys, want) => {
    const { dir, yml } = await made(HUB);
    fs.writeFileSync(
      yml,
      fs.readFileSync(yml, "utf-8").replace(/^ {2}default_url: .*$/m, keys),
    );
    const m = await loaded(dir);
    expect(m.readDefaultHubUrl()).toEqual({ url: want, from: "distribution" });
  });
});
