import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  beginWatch,
  routeLoadedProbe,
  settleWatches,
  providerErrorLine,
  type ProviderCheckDeps,
} from "../../../src/edge/provider-check.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function state(files = ["stack-a.yml"]): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-pc-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "dynamic"));
  for (const f of files) fs.writeFileSync(path.join(d, "dynamic", f), "x");
  return d;
}

const clock = (log: (t: number) => string | null) => {
  const c = { t: 0, waits: 0 };
  const deps: ProviderCheckDeps = {
    logs: () => log(c.t),
    wait: (ms: number) => void ((c.waits += 1), (c.t += ms)),
    now: () => c.t,
    sync: () => {},
  };
  return { c, deps };
};

const ERR = (f: string) =>
  `time=1 level=error msg="Cannot decode the configuration" providerName=file filename=${f}`;

const watch = (d: string, file: string, probe?: () => boolean | null) =>
  beginWatch({ stateDir: d, container: "c", file, probe });

const REAL_TRAEFIK_V3 =
  '\u001b[90m2026-12-11T23:05:06Z\u001b[0m \u001b[31mERR\u001b[0m \u001b[1mError while building configuration (for the first time)\u001b[0m \u001b[36merror=\u001b[0m\u001b[31m\u001b[1m"collecting file configs: /etc/edge/dynamic/stack-field.yml: field not found, node: noSuchField"\u001b[0m\u001b[0m \u001b[36mproviderName=\u001b[0mfile';

describe("Traefik's real console line (issue 2408)", () => {
  it("is matched for its own file, with the colour codes in it", () => {
    expect(
      providerErrorLine(REAL_TRAEFIK_V3, "stack-field.yml"),
    ).not.toBeNull();
    expect(providerErrorLine(REAL_TRAEFIK_V3, "stack-other.yml")).toBeNull();
  });
});

describe("ask Traefik after a route file is written (issue 2408)", () => {
  it("moves the new file to rejected/ and names its code on a file provider error", () => {
    const d = state();
    const { deps } = clock(() => ERR("stack-a.yml"));
    const [err] = settleWatches([watch(d, "stack-a.yml")], {}, deps);
    expect(err).toEqual(
      expect.objectContaining({ code: "stack_routes.traefik_error" }),
    );
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual([]);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
  });

  it("a route that answered BEFORE the write is not proof: the error at 1.5 s still rejects the file", () => {
    const d = state();
    const { deps } = clock((t) => (t >= 1500 ? ERR("stack-a.yml") : ""));
    const w = watch(d, "stack-a.yml", () => true);
    expect(w.answeredBefore).toBe(true);
    const errors = settleWatches([w], {}, deps);
    expect(errors).toHaveLength(1);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual([]);
  });

  it("a new stack whose route answers after the write returns at once", () => {
    const d = state();
    let n = 0;
    const { c, deps } = clock(() => "");
    const w = watch(d, "stack-a.yml", () => n++ > 0);
    expect(w.answeredBefore).toBe(false);
    expect(settleWatches([w], {}, deps)).toEqual([]);
    expect(c.waits).toBe(0);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
  });

  it("a route that never answers stops at the cap, no more", () => {
    const d = state();
    const { c, deps } = clock(() => "");
    settleWatches([watch(d, "stack-a.yml", () => false)], {}, deps);
    expect(c.t).toBeGreaterThanOrEqual(3000);
    expect(c.t).toBeLessThan(3500);
  });

  it("N stacks cost one window, and only the bad one is rejected", () => {
    const files = [
      "stack-a.yml",
      "stack-b.yml",
      "stack-c.yml",
      "stack-d.yml",
      "stack-e.yml",
    ];
    const d = state(files);
    const { c, deps } = clock((t) => (t >= 1000 ? ERR("stack-c.yml") : ""));
    const errors = settleWatches(
      files.map((f) => watch(d, f, () => true)),
      {},
      deps,
    );
    expect(errors.map((e) => e.file)).toEqual(["stack-c.yml"]);
    expect(c.t).toBeLessThan(3500);
    expect(fs.readdirSync(path.join(d, "dynamic")).sort()).toEqual(
      files.filter((f) => f !== "stack-c.yml"),
    );
  });

  it("leaves the file when the edge is not running (no log)", () => {
    const d = state();
    const { deps } = clock(() => null);
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toEqual([]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
  });

  it("ignores an error that names another file or another provider", () => {
    expect(providerErrorLine(ERR("stack-b.yml"), "stack-a.yml")).toBeNull();
    expect(
      providerErrorLine("level=error providerName=docker", "stack-a.yml"),
    ).toBeNull();
  });
});

describe("the log is read from the earliest write (issue 2408)", () => {
  it("an error stamped just after the first of two writes is not missed when the settle starts 3 s later", () => {
    const d = state(["stack-a.yml", "stack-b.yml"]);
    const t0 = Date.parse("2026-12-11T12:00:00.000Z");
    const c = { t: t0 + 3000 };
    const deps: ProviderCheckDeps = {
      logs: (_container, sinceIso) =>
        t0 + 500 >= Date.parse(sinceIso) ? ERR("stack-a.yml") : "",
      wait: (ms) => void (c.t += ms),
      now: () => c.t,
      sync: () => {},
    };
    const first = beginWatch(
      { stateDir: d, container: "c", file: "stack-a.yml" },
      () => t0,
    );
    const second = beginWatch(
      { stateDir: d, container: "c", file: "stack-b.yml" },
      () => t0 + 2500,
    );
    const errors = settleWatches([first, second], {}, deps);
    expect(errors.map((e) => e.file)).toEqual(["stack-a.yml"]);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
  });
});

describe("routeLoadedProbe (issue 2408)", () => {
  const edge = (ports: { http: number; https: number } | null, tls: boolean) =>
    ({
      domain: "acme.localhost",
      aliases: [],
      ports,
      tls: { strategy: tls ? "mkcert" : "none", ca: null },
    }) as never;

  const exec = (out: string, err = "") => {
    const calls: string[][] = [];
    return {
      calls,
      fn: (cmd: string, args: string[]) => (
        calls.push([cmd, ...args]),
        { code: 0, out, err }
      ),
    };
  };

  it("with a published port, asks through curl with the Host header", () => {
    const x = exec("200");
    expect(
      routeLoadedProbe(
        edge({ http: 8080, https: 8443 }, false),
        "h.x",
        "c",
        x.fn,
      )(),
    ).toBe(true);
    expect(x.calls[0][0]).toBe("curl");
    expect(x.calls[0]).toContain("Host: h.x");
    expect(x.calls[0].at(-1)).toBe("http://127.0.0.1:8080/");
  });

  it("with no published port, asks from inside the edge with wget", () => {
    const x = exec("", "  HTTP/1.1 302 Found");
    expect(routeLoadedProbe(edge(null, false), "h.x", "edge-c", x.fn)()).toBe(
      true,
    );
    expect(x.calls[0].slice(0, 4)).toEqual([
      "docker",
      "exec",
      "edge-c",
      "wget",
    ]);
    expect(x.calls[0]).toContain("Host: h.x");
  });

  it("404 and 000 are not answers; 200, 302 and 401 are", () => {
    const probe = (code: string) =>
      routeLoadedProbe(
        edge({ http: 80, https: 443 }, false),
        "h.x",
        "c",
        exec(code).fn,
      )();
    expect(["404", "000"].map(probe)).toEqual([false, false]);
    expect(["200", "302", "401"].map(probe)).toEqual([true, true, true]);
  });
});

describe("a clean settle clears the stack's old rejected copy (issue 2408)", () => {
  const stale = (d: string) => {
    fs.mkdirSync(path.join(d, "rejected"));
    fs.writeFileSync(path.join(d, "rejected", "stack-a.yml"), "old");
  };

  it("removes the copy from an earlier attempt when the file loads", () => {
    const d = state();
    stale(d);
    const { deps } = clock(() => "");
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toEqual([]);
    expect(fs.existsSync(path.join(d, "rejected", "stack-a.yml"))).toBe(false);
  });

  it("keeps the fresh copy when the same settle rejects the file", () => {
    const d = state();
    stale(d);
    const { deps } = clock(() => ERR("stack-a.yml"));
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toHaveLength(1);
    expect(
      fs.readFileSync(path.join(d, "rejected", "stack-a.yml"), "utf-8"),
    ).toBe("x");
  });
});

describe("a certificate another file left missing (issue 2744)", () => {
  const MISSING = "/etc/edge/certs/gone.pem";
  const NO_CERT = `2026-12-29T21:32:57Z ERR error="open ${MISSING}: no such file or directory" providerName=file`;

  it("keeps a route file that does not use it", () => {
    const d = state();
    const { deps } = clock(() => NO_CERT);
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toEqual([]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
  });

  it("still rejects a route file that uses it", () => {
    const d = state();
    fs.writeFileSync(
      path.join(d, "dynamic", "stack-a.yml"),
      `tls: { certificates: [{ certFile: ${MISSING} }] }`,
    );
    const { deps } = clock(() => NO_CERT);
    const errors = settleWatches([watch(d, "stack-a.yml")], {}, deps);
    expect(errors.map((e) => e.code)).toEqual(["stack_routes.traefik_error"]);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
  });

  it("still sees the file's own error on a later line", () => {
    const d = state();
    const { deps } = clock(() => `${NO_CERT}\n${ERR("stack-a.yml")}`);
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toHaveLength(1);
  });
});
