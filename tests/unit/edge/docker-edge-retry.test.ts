import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { dockerPull, dockerRunOnFreePort } from "./helpers/docker-edge.js";

const FAKE = `#!/bin/sh
d="$FAKE_DOCKER_DIR"
echo "$*" >> "$d/calls"
n() { c=$(cat "$d/$1" 2>/dev/null || echo 0); c=$((c+1)); echo $c > "$d/$1"; echo $c; }
case "$1" in
  image) exit 1 ;;
  pull)
    if [ "$(n pulls)" -le "\${FAKE_PULL_FAILS:-0}" ]; then echo "E_PULL_2225" >&2; exit 1; fi
    exit 0 ;;
  run)
    if [ "$(n runs)" -le "\${FAKE_RUN_FAILS:-0}" ]; then echo "$FAKE_RUN_ERR" >&2; exit 125; fi
    echo cid; exit 0 ;;
  rm) exit 0 ;;
  port) echo "127.0.0.1:49153"; exit 0 ;;
esac
exit 2
`;

const made: string[] = [];
const saved = { ...process.env };
let dir = "";

const calls = () =>
  fs
    .readFileSync(path.join(dir, "calls"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split(" "));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-docker-2225-"));
  made.push(dir);
  fs.writeFileSync(path.join(dir, "docker"), FAKE, { mode: 0o755 });
  process.env.PATH = `${dir}${path.delimiter}${saved.PATH ?? ""}`;
  process.env.FAKE_DOCKER_DIR = dir;
});

afterEach(() => {
  for (const k of Object.keys(process.env))
    if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

describe("issue 2225: the test edge's docker start survives a flaky runner", () => {
  it("an image pull that fails twice is retried and then succeeds", () => {
    process.env.FAKE_PULL_FAILS = "2";
    dockerPull("traefik:test", 3, 0);
    expect(calls().filter((c) => c[0] === "pull")).toHaveLength(3);
  });

  it("an image pull that keeps failing throws with docker's stderr", () => {
    process.env.FAKE_PULL_FAILS = "9";
    expect(() => dockerPull("traefik:test", 3, 0)).toThrow("E_PULL_2225");
    expect(calls().filter((c) => c[0] === "pull")).toHaveLength(3);
  });

  it("a port taken between picking and binding is retried on a fresh port", async () => {
    process.env.FAKE_RUN_FAILS = "1";
    process.env.FAKE_RUN_ERR =
      "docker: Error response from daemon: Bind for 127.0.0.1:1 failed: port is already allocated.";
    const port = await dockerRunOnFreePort("edge-2225", (p) => [
      "-p",
      `127.0.0.1:${p}:80`,
      "traefik:test",
    ]);
    const runs = calls().filter((c) => c[0] === "run");
    expect(runs).toHaveLength(2);
    expect(runs[1]).toContain(`127.0.0.1:${port}:80`);
    expect(calls().map((c) => c[0])).toEqual(["run", "rm", "run"]);
  });

  it("any other docker run failure throws at once with docker's stderr", async () => {
    process.env.FAKE_RUN_FAILS = "9";
    process.env.FAKE_RUN_ERR = "E_RUN_2225";
    await expect(
      dockerRunOnFreePort("edge-2225", (p) => ["-p", `127.0.0.1:${p}:80`, "x"]),
    ).rejects.toThrow("E_RUN_2225");
    expect(calls().filter((c) => c[0] === "run")).toHaveLength(1);
  });
});

describe("issue 2943: docker picks the host port and the test reads it back", () => {
  it("asks docker which host port it bound for the container port", async () => {
    const { publishedPort } = await import("./helpers/docker-edge.js");
    expect(publishedPort("edge-2943", 80)).toBe(49153);
    expect(calls().map((c) => c.join(" "))).toEqual(["port edge-2943 80/tcp"]);
  });

  it("a container that published nothing throws", async () => {
    const { publishedPort } = await import("./helpers/docker-edge.js");
    fs.writeFileSync(
      path.join(dir, "docker"),
      FAKE.replace('echo "127.0.0.1:49153"; exit 0', "exit 0"),
      { mode: 0o755 },
    );
    expect(() => publishedPort("edge-2943", 80)).toThrow("edge-2943");
  });
});
