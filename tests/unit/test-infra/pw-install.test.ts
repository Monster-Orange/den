import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();
const SCRIPT = "bash scripts/ci-pw-install.sh";
const installs = (s: Step) =>
  s.run === SCRIPT ||
  (!!s.run?.startsWith(`${SCRIPT} `) && !s.run.includes(" version"));

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  "timeout-minutes"?: number;
  with?: Record<string, unknown>;
}

function jobs(file: string): Record<string, { steps?: Step[] }> {
  return (
    yaml.parse(
      fs.readFileSync(path.join(ROOT, ".github", "workflows", file), "utf-8"),
    ) as { jobs: Record<string, { steps?: Step[] }> }
  ).jobs;
}

const WORKFLOWS = fs
  .readdirSync(path.join(ROOT, ".github", "workflows"))
  .filter((f) => /\.ya?ml$/.test(f));

const DEFAULT_S = (name: string) =>
  Number(
    new RegExp(`\\$\\{${name}:-(\\d+)\\}`).exec(
      fs.readFileSync(path.join(ROOT, "scripts", "ci-pw-install.sh"), "utf-8"),
    )?.[1],
  );
const WORST_CASE_S =
  3 * DEFAULT_S("CI_PW_DEPS_SECONDS") + 2 * DEFAULT_S("CI_PW_INSTALL_SECONDS");

describe("CI installs Playwright only through scripts/ci-pw-install.sh", () => {
  it("no workflow step runs playwright install itself", () => {
    for (const file of WORKFLOWS)
      for (const [name, job] of Object.entries(jobs(file)))
        for (const s of job.steps ?? [])
          expect([file, name, /playwright install/.test(s.run ?? "")]).toEqual([
            file,
            name,
            false,
          ]);
  });

  it("the jobs that run the browser tests install through it", () => {
    const users = WORKFLOWS.flatMap((file) =>
      Object.entries(jobs(file))
        .filter(([, j]) => (j.steps ?? []).some(installs))
        .map(([name]) => `${file}:${name}`),
    );
    expect(users).toEqual(
      expect.arrayContaining([
        "ci.yml:tests",
        "release-gates.yml:tests",
        "repeat.yml:repeat",
      ]),
    );
  });

  it("each install step has a step timeout, after the browser cache, keyed by OS and Playwright's version", () => {
    for (const file of WORKFLOWS)
      for (const [name, job] of Object.entries(jobs(file))) {
        const steps = job.steps ?? [];
        const at = steps.findIndex(installs);
        if (at < 0) continue;
        const t = steps[at]["timeout-minutes"];
        expect([file, name, typeof t === "number" && t > 0 && t <= 15]).toEqual(
          [file, name, true],
        );
        expect([file, name, (t as number) * 60 >= WORST_CASE_S]).toEqual([
          file,
          name,
          true,
        ]);
        const cache = steps.findIndex(
          (s) =>
            /^actions\/cache(\/restore)?@/.test(s.uses ?? "") &&
            String(s.with?.path ?? "")
              .split("\n")
              .map((l) => l.trim())
              .includes("~/.cache/ms-playwright") &&
            String(s.with?.path ?? "")
              .split("\n")
              .map((l) => l.trim())
              .includes("~/.cache/den-apt"),
        );
        expect([file, name, cache >= 0 && cache < at]).toEqual([
          file,
          name,
          true,
        ]);
        const key = String(steps[cache].with?.key);
        expect(key).toContain("${{ runner.os }}");
        expect(key).toContain("${{ steps.pw.outputs.version }}");
        expect([file, name, /-apt\b/.test(key)]).toEqual([file, name, true]);
        const ver = steps.findIndex((s) => s.id === "pw");
        expect(ver).toBeGreaterThanOrEqual(0);
        expect(ver).toBeLessThan(cache);
        expect(steps[ver].run).toBe(`${SCRIPT} version >> "$GITHUB_OUTPUT"`);
      }
  });
});

describe("scripts/ci-pw-install.sh (a fake npx)", () => {
  let tmp: string;
  const FAKE = `#!/bin/bash
part=$2
n=$(( $(cat "$FAKE_DIR/$part" 2>/dev/null || echo 0) + 1 ))
echo $n > "$FAKE_DIR/$part"
echo "npx $part" >> "$FAKE_DIR/order"
echo "fake npx $* (attempt $n)"
# apt run as root outlives the cut-off and holds dpkg's lock: while the
# leftover runs, the next install-deps fails at once (exit 100).
if [ "$part" = install-deps ] && [ -s "$FAKE_DIR/lock" ] && kill -0 "$(cat "$FAKE_DIR/lock")" 2>/dev/null; then
  echo "E: Could not get lock (fake)"; exit 100
fi
if [ "$part" = install-deps ] && [ -n "\${CI_PW_APT_SOURCES:-}" ]; then
  ls "$CI_PW_APT_SOURCES" > "$FAKE_DIR/sources-at-install" 2>/dev/null
  if grep -qsF packages.microsoft.com "$CI_PW_APT_SOURCES"/*; then
    echo "E: Failed to fetch https://packages.microsoft.com/ubuntu/26.04/prod/dists/resolute/InRelease  403  Forbidden"; exit 100
  fi
fi
if [ "$part" = install-deps ] && [ -n "\${FAKE_ARCHIVES:-}" ]; then
  ls "$FAKE_ARCHIVES" > "$FAKE_DIR/archives-at-install" 2>/dev/null
  touch "$FAKE_ARCHIVES/fetched_1.0_amd64.deb"
fi
var="FAKE_HANG_\${part//-/_}"
case " \${!var} " in *" $n "*)
  if [ "$part" = install-deps ] && [ -n "\${FAKE_LEFTOVER:-}" ]; then
    bash "$FAKE_BIN/fake-apt-leftover" "$FAKE_DIR" "$FAKE_LEFTOVER" &
    sleep 0.2
  fi
  exec sleep 30 ;;
esac
exit 0
`;
  const LEFTOVER = `#!/bin/bash
trap '' TERM
echo $$ > "$1/lock"
sleep "$2"
rm -f "$1/lock"
`;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-install-"));
    fs.mkdirSync(path.join(tmp, "bin"));
    fs.writeFileSync(path.join(tmp, "bin", "npx"), FAKE, { mode: 0o755 });
    fs.writeFileSync(
      path.join(tmp, "bin", "apt-cache"),
      `#!/bin/bash
echo " 500 http://archive.example/mirror noble-updates/main amd64 Packages"
[ -n "\${FAKE_NO_UBUNTU:-}" ] && echo "     release o=vendor-other,a=noble" || echo "     release v=24.04,o=Ubuntu,a=noble-updates,n=noble,l=Ubuntu,c=main,b=amd64"
`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(tmp, "bin", "dpkg"),
      `#!/bin/bash
echo "$*" >> "$FAKE_DIR/dpkg"
exit \${FAKE_DPKG_EXIT:-0}
`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(tmp, "bin", "apt-get"),
      `#!/bin/bash
echo "$*" >> "$FAKE_DIR/apt-get"
case " $* " in
  *" -f "*) echo "apt-get -f" >> "$FAKE_DIR/order"; exit \${FAKE_APT_FIX_EXIT:-0} ;;
esac
echo "apt-get install" >> "$FAKE_DIR/order"
exit \${FAKE_APT_EXIT:-0}
`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(tmp, "bin", "sysctl"),
      `#!/bin/bash
echo "sysctl $*" >> "$FAKE_DIR/order"
exit \${FAKE_SYSCTL_EXIT:-0}
`,
      { mode: 0o755 },
    );
    fs.writeFileSync(path.join(tmp, "bin", "fake-apt-leftover"), LEFTOVER, {
      mode: 0o755,
    });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const run = (
    name: string,
    env: Record<string, string>,
    args: string[] = [],
  ) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir);
    const r = spawnSync(
      "bash",
      [path.join(ROOT, "scripts", "ci-pw-install.sh"), ...args],
      {
        timeout: 300_000,
        killSignal: "SIGKILL",
        cwd: ROOT,
        encoding: "utf-8",
        env: {
          PATH: `${path.join(tmp, "bin")}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
          FAKE_DIR: dir,
          FAKE_BIN: path.join(tmp, "bin"),
          CI_PW_APT_CACHE: path.join(dir, "apt-cache"),
          CI_PW_APT_ARCHIVES: path.join(dir, "apt-archives"),
          CI_PW_SUDO: "",
          CI_PW_APT_SOURCES: path.join(dir, "no-sources"),
          CI_PW_DEPS_SECONDS: "2",
          CI_PW_INSTALL_SECONDS: "2",
          ...env,
        },
      },
    );
    const count = (p: string) =>
      Number(
        fs.existsSync(path.join(dir, p))
          ? fs.readFileSync(path.join(dir, p), "utf-8")
          : 0,
      );
    return {
      code: r.status,
      out: r.stdout + r.stderr,
      deps: count("install-deps"),
      install: count("install"),
    };
  };

  it("both parts on the first try: one attempt each", () => {
    const r = run("ok", {});
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([1, 1]);
    expect(r.out).toMatch(/fake npx playwright install-deps chromium webkit/);
    expect(r.out).toMatch(/fake npx playwright install chromium webkit/);
  });

  it("apt hangs once: cut off at its limit, retried, and passes", () => {
    const r = run("deps-once", { FAKE_HANG_install_deps: "1" });
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([2, 1]);
    expect(r.out).toMatch(/::warning::.*install-deps.*2 s.*retrying/);
  }, 30_000);

  it("issue 2227: apt cut off but still running, holding dpkg's lock: it is stopped, dpkg is repaired, and the retry passes", () => {
    const r = run("deps-leftover", {
      FAKE_HANG_install_deps: "1",
      FAKE_LEFTOVER: "120",
    });
    const dpkg = path.join(tmp, "deps-leftover", "dpkg");
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([2, 1]);
    expect(fs.existsSync(dpkg) ? fs.readFileSync(dpkg, "utf-8") : "").toMatch(
      /--configure -a/,
    );
    const lock = fs.readFileSync(
      path.join(tmp, "deps-leftover", "lock"),
      "utf-8",
    );
    expect(
      spawnSync("kill", ["-0", lock.trim()], {
        timeout: 90_000,
        killSignal: "SIGKILL",
      }).status,
    ).not.toBe(0);
  }, 60_000);

  it("apt's packages come from the cache, and go back to it after a good install", () => {
    const cache = path.join(tmp, "apt-cache");
    const archives = path.join(tmp, "apt-archives");
    fs.mkdirSync(cache);
    fs.mkdirSync(archives);
    fs.writeFileSync(path.join(cache, "cached_1.0_amd64.deb"), "");
    const r = run("apt-cache-run", {
      CI_PW_APT_CACHE: cache,
      CI_PW_APT_ARCHIVES: archives,
      CI_PW_SUDO: "",
      FAKE_ARCHIVES: archives,
    });
    expect(r.code).toBe(0);
    expect(
      fs.readFileSync(
        path.join(tmp, "apt-cache-run", "archives-at-install"),
        "utf-8",
      ),
    ).toContain("cached_1.0_amd64.deb");
    expect(fs.readdirSync(cache).sort()).toEqual([
      "cached_1.0_amd64.deb",
      "den-apt-complete",
      "fetched_1.0_amd64.deb",
    ]);
  });

  const offline = (
    name: string,
    marker: string | null,
    env: Record<string, string> = {},
  ) => {
    const cache = path.join(tmp, `${name}-cache`);
    const archives = path.join(tmp, `${name}-archives`);
    fs.mkdirSync(cache);
    fs.mkdirSync(archives);
    fs.writeFileSync(path.join(cache, "cached_1.0_amd64.deb"), "");
    if (marker !== null)
      fs.writeFileSync(path.join(cache, "den-apt-complete"), marker);
    const r = run(name, {
      CI_PW_APT_CACHE: cache,
      CI_PW_APT_ARCHIVES: archives,
      FAKE_ARCHIVES: archives,
      ImageOS: "ubuntu24",
      ImageVersion: "20261201.1",
      ...env,
    });
    const read = (f: string) =>
      fs.existsSync(path.join(tmp, name, f))
        ? fs.readFileSync(path.join(tmp, name, f), "utf-8")
        : "";
    return {
      ...r,
      cache,
      dpkg: read("dpkg"),
      apt: read("apt-get"),
      order: read("order").trim().split("\n"),
    };
  };

  it("issue 2193: a complete apt cache for this runner image installs offline, never asking the mirror", () => {
    const r = offline("apt-offline", "ubuntu24 20261201.1\n");
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([0, 1]);
    expect(r.apt).toMatch(
      /^install -y --no-download .*cached_1\.0_amd64\.deb$/m,
    );
    expect(r.dpkg).toBe("");
  });

  it("issue 2193: a cache for another runner image, or with no marker, goes to the mirror as before", () => {
    for (const [name, marker] of [
      ["apt-other-image", "ubuntu22 20250101.1\n"],
      ["apt-no-marker", null],
    ] as [string, string | null][]) {
      const r = offline(name, marker);
      expect([name, r.code, r.deps, r.dpkg, r.apt]).toEqual([
        name,
        0,
        1,
        "",
        "",
      ]);
    }
  });

  it("issue 2193: the offline install fails: install-deps runs, as before", () => {
    const r = offline("apt-offline-fails", "ubuntu24 20261201.1\n", {
      FAKE_APT_EXIT: "100",
    });
    expect(r.code).toBe(0);
    expect(r.deps).toBe(1);
    expect(r.out).toMatch(/::warning::/);
  });

  it("issue 2227: the step names the path it took in a notice", () => {
    const hit = offline("apt-notice-hit", "ubuntu24 20261201.1\n");
    const miss = offline("apt-notice-miss", null);
    const notices = (out: string) =>
      out.split("\n").filter((l) => l.startsWith("::notice::"));
    expect(notices(hit.out)).toHaveLength(1);
    expect(notices(hit.out)[0]).toMatch(/offline.*ubuntu24 20261201\.1/);
    expect(notices(miss.out)).toHaveLength(1);
    expect(notices(miss.out)[0]).toMatch(/install-deps.*ubuntu24 20261201\.1/);
  });

  it("issue 2227: a failed offline install is repaired before install-deps runs", () => {
    const r = offline("apt-offline-repair", "ubuntu24 20261201.1\n", {
      FAKE_APT_EXIT: "100",
    });
    expect(r.order.slice(0, 3)).toEqual([
      "apt-get install",
      "apt-get -f",
      "npx install-deps",
    ]);
    expect(r.code).toBe(0);
  });

  it("issue 2227: the repair fails too: install-deps still runs", () => {
    const r = offline("apt-offline-repair-fails", "ubuntu24 20261201.1\n", {
      FAKE_APT_EXIT: "100",
      FAKE_APT_FIX_EXIT: "100",
    });
    expect(r.deps).toBe(1);
    expect(r.code).toBe(0);
  });

  it("issue 2193: after a good install-deps, the cache is marked for this runner image", () => {
    const r = offline("apt-mark", null);
    expect(r.code).toBe(0);
    expect(
      fs.readFileSync(path.join(r.cache, "den-apt-complete"), "utf-8").trim(),
    ).toBe("ubuntu24 20261201.1");
  });

  it("the browsers hang once: retried, and passes", () => {
    const r = run("install-once", { FAKE_HANG_install: "1" });
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([1, 2]);
  }, 30_000);

  it("hangs twice: fails loudly, and goes no further", () => {
    const r = run("deps-twice", { FAKE_HANG_install_deps: "1 2" });
    expect(r.code).not.toBe(0);
    expect([r.deps, r.install]).toEqual([2, 0]);
    expect(r.out).toMatch(/::error::.*install-deps.*failed twice/);
  }, 30_000);

  it("install-deps fails on a runner with no Ubuntu apt sources: no retry, and the error says why and never to re-run", () => {
    const r = run("no-ubuntu", {
      FAKE_HANG_install_deps: "1",
      FAKE_NO_UBUNTU: "1",
      ImageOS: "ubuntu26",
      ImageVersion: "20261116.88.1",
    });
    expect(r.code).not.toBe(0);
    expect([r.deps, r.install]).toEqual([1, 0]);
    expect(r.out).toMatch(
      /::error::.*ubuntu26 20261116\.88\.1.*no Ubuntu apt sources.*never re-run/,
    );
    expect(r.out).not.toMatch(/(?<!never )re-run the job/);
  }, 30_000);

  it("failing twice names the runner image and asks for a fresh head, never a re-run", () => {
    const r = run("deps-twice-hint", {
      FAKE_HANG_install_deps: "1 2",
      ImageOS: "ubuntu26",
      ImageVersion: "20261116.88.1",
    });
    expect(r.out).toMatch(
      /::error::.*failed twice.*ubuntu26 20261116\.88\.1.*fresh head/,
    );
    expect(r.out).not.toMatch(/(?<!never )re-run the job/);
  }, 30_000);

  const MS_SOURCE =
    "Types: deb\nURIs: https://packages.microsoft.com/ubuntu/26.04/prod\nSuites: resolute\nComponents: main\n";
  const withSources = (name: string) => {
    const dir = path.join(tmp, `${name}-sources`);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "azure-cli.sources"), MS_SOURCE);
    fs.writeFileSync(
      path.join(dir, "microsoft-named.list"),
      "deb http://archive.example/ubuntu noble main\n",
    );
    return dir;
  };
  const atInstall = (name: string) =>
    fs.readFileSync(path.join(tmp, name, "sources-at-install"), "utf-8");

  it("an apt source naming packages.microsoft.com (it 403s) is set aside for install-deps, matched by content, and put back after", () => {
    const sources = withSources("ms-403");
    const r = run("ms-403", { CI_PW_APT_SOURCES: sources });
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([1, 1]);
    expect(atInstall("ms-403")).not.toContain("azure-cli.sources");
    expect(atInstall("ms-403")).toContain("microsoft-named.list");
    expect(fs.readdirSync(sources).sort()).toEqual([
      "azure-cli.sources",
      "microsoft-named.list",
    ]);
    expect(
      fs.readFileSync(path.join(sources, "azure-cli.sources"), "utf-8"),
    ).toBe(MS_SOURCE);
  });

  it("the Microsoft source is put back when install-deps fails twice too", () => {
    const sources = withSources("ms-fail");
    const r = run("ms-fail", {
      CI_PW_APT_SOURCES: sources,
      FAKE_HANG_install_deps: "1 2",
    });
    expect(r.code).not.toBe(0);
    expect(atInstall("ms-fail")).not.toContain("azure-cli.sources");
    expect(
      fs.readFileSync(path.join(sources, "azure-cli.sources"), "utf-8"),
    ).toBe(MS_SOURCE);
  }, 30_000);

  it("with the Microsoft source aside, no Ubuntu sources still fails fast, and the source is put back", () => {
    const sources = withSources("ms-no-ubuntu");
    const r = run("ms-no-ubuntu", {
      CI_PW_APT_SOURCES: sources,
      FAKE_HANG_install_deps: "1",
      FAKE_NO_UBUNTU: "1",
    });
    expect(r.code).not.toBe(0);
    expect([r.deps, r.install]).toEqual([1, 0]);
    expect(r.out).toMatch(/::error::.*no Ubuntu apt sources/);
    expect(atInstall("ms-no-ubuntu")).not.toContain("azure-cli.sources");
    expect(fs.readdirSync(sources)).toContain("azure-cli.sources");
  }, 30_000);

  it("a Microsoft source that can't be put back is kept where it was set aside, with a warning, never deleted", () => {
    const sources = withSources("ms-stuck");
    const sudo = path.join(tmp, "ms-stuck-sudo");
    fs.writeFileSync(
      sudo,
      `#!/bin/bash
[ "$1" = mv ] && [ "\${3%/*}" = "${sources}" ] && exit 1
exec "$@"
`,
      { mode: 0o755 },
    );
    const r = run("ms-stuck", { CI_PW_APT_SOURCES: sources, CI_PW_SUDO: sudo });
    expect(r.code).toBe(0);
    expect(fs.readdirSync(sources)).not.toContain("azure-cli.sources");
    const kept = /::warning::could not put \S+ back: kept in (\S+)/.exec(
      r.out,
    )?.[1];
    expect(kept).toBeDefined();
    expect(
      fs.readFileSync(path.join(kept as string, "azure-cli.sources"), "utf-8"),
    ).toBe(MS_SOURCE);
    fs.rmSync(kept as string, { recursive: true, force: true });
  });

  const order = (name: string) =>
    fs
      .readFileSync(path.join(tmp, name, "order"), "utf-8")
      .trim()
      .split("\n");
  const NO_DUMPS = "sysctl -q -w kernel.core_pattern=/dev/null";

  it("issue 3397: on GitHub's own machines a crashed browser's memory is not saved to disk, set before the browsers install", () => {
    const r = run("dumps-hosted", { RUNNER_ENVIRONMENT: "github-hosted" });
    expect(r.code).toBe(0);
    expect(order("dumps-hosted")).toEqual([
      NO_DUMPS,
      "npx install-deps",
      "npx install",
    ]);
  });

  it("issue 3397: any other machine keeps its own crash dump setting", () => {
    for (const [name, env] of [
      ["dumps-own", { RUNNER_ENVIRONMENT: "self-hosted" }],
      ["dumps-unset", {}],
    ] as const) {
      expect(run(name, env).code).toBe(0);
      expect(order(name)).toEqual(["npx install-deps", "npx install"]);
    }
  });

  it("issue 3397: a refused crash dump setting is a warning, and the browsers still install", () => {
    const r = run("dumps-refused", {
      RUNNER_ENVIRONMENT: "github-hosted",
      FAKE_SYSCTL_EXIT: "1",
    });
    expect(r.code).toBe(0);
    expect([r.deps, r.install]).toEqual([1, 1]);
    expect(r.out).toMatch(/::warning::.*crash dumps/);
  });

  it("the browsers are arguments: chromium and webkit when none are given", () => {
    const r = run("chromium-only", {}, ["chromium"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/fake npx playwright install-deps chromium \(/);
    expect(r.out).toMatch(/fake npx playwright install chromium \(/);
  });

  it("an unknown browser is refused before anything installs", () => {
    const r = run("bad-browser", {}, ["chromium", "edge;rm"]);
    expect(r.code).toBe(2);
    expect([r.deps, r.install]).toEqual([0, 0]);
    expect(r.out).toMatch(/not a Playwright browser: edge;rm/);
  });

  it("the limits are settings; a bad one is refused", () => {
    const r = run("bad", { CI_PW_DEPS_SECONDS: "soon" });
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/CI_PW_DEPS_SECONDS is a number of seconds/);
  });

  it("version: Playwright's version from package-lock.json, for the cache key", () => {
    const r = run(
      "version",
      { ImageOS: "ubuntu24", ImageVersion: "20261201.1" },
      ["version"],
    );
    const lock = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf-8"),
    ) as { packages: Record<string, { version: string }> };
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe(
      `version=${lock.packages["node_modules/playwright"].version}\nimage=ubuntu24-20261201.1`,
    );
  });
});
