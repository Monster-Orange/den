import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { asPerson } from "./helpers/as-person.js";
import { denAuth } from "./helpers/den-auth.js";
import {
  git,
  makeRepo,
  removeRemotes,
  type Kind,
} from "../projects/helpers/real-repos.js";

let s: AgentsPageServer | null = null;
let n = 0;

beforeAll(async () => {
  s = await startAgentsPageServer();
}, 90_000);
afterAll(async () => {
  await s?.stop();
  removeRemotes();
});

const wsFile = () =>
  path.join(s!.tmp, "dist", "config", "local", "workspaces.yml");

interface Made {
  slug: string;
  dir: string;
  repos: Record<string, string>;
}

function project(repos: Record<string, Kind>, where: "folder" | "dev"): Made {
  const slug = `p2871x${++n}`;
  const dir = path.join(s!.tmp, "acme-workspaces", slug);
  fs.mkdirSync(dir, { recursive: true });
  const base = where === "folder" ? dir : path.join(s!.tmp, slug);
  const made: Record<string, string> = {};
  const services: Record<string, unknown> = {};
  for (const [name, kind] of Object.entries(repos)) {
    made[name] = makeRepo(base, name, kind);
    if (where === "dev")
      services[name] = { mode: "dev-managed", path: made[name] };
  }
  const doc = yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as {
    workspaces: Record<string, unknown>;
  };
  doc.workspaces[slug] = { directory: dir, services };
  fs.writeFileSync(wsFile(), yaml.stringify(doc));
  return { slug, dir, repos: made };
}

const api = async (method: string, url: string, body?: unknown) => {
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}${url}`, {
      method,
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* empty */
  }
  return { status: r.status, json };
};

const listed = () =>
  Object.keys(
    (yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as { workspaces: object })
      .workspaces,
  );

const KINDS: Kind[] = [
  "otherBranch",
  "noUpstream",
  "noRemote",
  "uncommitted",
  "stash",
  "unreadable",
];

describe("deleting a project with its folder (issue 2871)", () => {
  for (const kind of KINDS)
    it(`refuses, and removes nothing, when a repo has ${kind} work`, async () => {
      const p = project({ clean: "pushed", risky: kind }, "folder");
      const r = await api("DELETE", "/api/workspaces", {
        name: p.slug,
        cleanupDirectory: true,
      });
      expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
      const list = (r.json.unpushed as { directory: { repo: string }[] })
        .directory;
      expect(list.map((w) => w.repo)).toEqual(["risky"]);
      expect(fs.existsSync(p.repos.risky!)).toBe(true);
      expect(fs.existsSync(p.repos.clean!)).toBe(true);
      expect(listed()).toContain(p.slug);
    });

  it("deletes it when the box is ticked", async () => {
    const p = project({ risky: "otherBranch" }, "folder");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
      deleteUnpushed: true,
    });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.dir)).toBe(false);
    expect(listed()).not.toContain(p.slug);
  });

  it("deletes the folder with no box when everything is pushed", async () => {
    const p = project({ a: "pushed", b: "pushed" }, "folder");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
    });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.dir)).toBe(false);
  });

  it("keeps the files when the request doesn't ask to delete them", async () => {
    const p = project({ risky: "otherBranch" }, "folder");
    const r = await api("DELETE", "/api/workspaces", { name: p.slug });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    expect(listed()).not.toContain(p.slug);
  });

  it("checks again when Delete is pressed, and names work made since the preview", async () => {
    const p = project({ repo: "pushed" }, "folder");
    const before = await api(
      "GET",
      `/api/workspaces/cleanup-preview?name=${p.slug}`,
    );
    expect(
      (before.json.unpushed as { directory: unknown[] }).directory,
    ).toEqual([]);
    fs.writeFileSync(path.join(p.repos.repo!, "late.txt"), "late\n");
    git(p.repos.repo!, "add", "late.txt");
    git(p.repos.repo!, "commit", "-m", "late");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
    });
    expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
    expect(
      (r.json.unpushed as { directory: { commits: number }[] }).directory[0]
        ?.commits,
    ).toBe(1);
    expect(fs.existsSync(p.repos.repo!)).toBe(true);
  });

  it("the preview names each repo's work, by counts", async () => {
    const p = project(
      { a: "otherBranch", b: "uncommitted", c: "pushed" },
      "folder",
    );
    const r = await api(
      "GET",
      `/api/workspaces/cleanup-preview?name=${p.slug}`,
    );
    const dir = (r.json.unpushed as { directory: Record<string, unknown>[] })
      .directory;
    expect(
      dir.map((w) => [w.repo, w.commits, w.files, w.stashes, w.unreadable]),
    ).toEqual([
      ["a", 2, 0, 0, false],
      ["b", 0, 2, 0, false],
    ]);
  });
});

function managedProject(kind: Kind): { slug: string; clone: string } {
  const slug = `p2871x${++n}`;
  const repo = `jobs${n}`;
  const dist = path.join(s!.tmp, "dist");
  const clone = makeRepo(path.join(dist, ".acme-services", repo), "main", kind);
  fs.appendFileSync(
    path.join(dist, "config", "local", "service-catalog.yml"),
    `${repo}:\n  gh: acme/${repo}\n`,
  );
  const dir = path.join(s!.tmp, "acme-workspaces", slug);
  fs.mkdirSync(dir, { recursive: true });
  const doc = yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as {
    workspaces: Record<string, unknown>;
  };
  doc.workspaces[slug] = {
    directory: dir,
    services: { [repo]: { mode: "managed", branch: "main" } },
  };
  fs.writeFileSync(wsFile(), yaml.stringify(doc));
  return { slug, clone };
}

describe("deleting a project's Den-managed repos (issue 2871)", () => {
  it("refuses, and removes nothing, when the clone has unpushed work", async () => {
    const p = managedProject("otherBranch");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDen: true,
    });
    expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
    const den = (r.json.unpushed as { den: { branches: unknown[] }[] }).den;
    expect(den).toHaveLength(1);
    expect(den[0]?.branches).toEqual([
      { branch: "side", commits: 2, pushed: false },
    ]);
    expect(fs.existsSync(p.clone)).toBe(true);
    expect(listed()).toContain(p.slug);
  });

  it("deletes the clone when the box is ticked", async () => {
    const p = managedProject("otherBranch");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDen: true,
      deleteUnpushed: true,
    });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.clone)).toBe(false);
  });

  it("the preview lists its work as the managed repos' own", async () => {
    const p = managedProject("stash");
    const r = await api(
      "GET",
      `/api/workspaces/cleanup-preview?name=${p.slug}`,
    );
    const u = r.json.unpushed as Record<string, { stashes: number }[]>;
    expect([u.directory, u.dev, u.den?.map((w) => w.stashes)]).toEqual([
      [],
      [],
      [1],
    ]);
  });
});

describe("a folder that can't be deleted (issue 2871)", () => {
  it("answers with an error naming it, and leaves the project listed", async () => {
    const p = project({ repo: "pushed" }, "folder");
    const locked = path.join(p.dir, "locked");
    fs.mkdirSync(locked);
    fs.writeFileSync(path.join(locked, "f.txt"), "x\n");
    fs.chmodSync(locked, 0o555);
    try {
      const r = await api("DELETE", "/api/workspaces", {
        name: p.slug,
        cleanupDirectory: true,
        deleteUnpushed: true,
      });
      expect([r.status, r.json.ok, r.json.code]).toEqual([
        500,
        false,
        "folder_not_deleted",
      ]);
      expect(String(r.json.error)).toContain(p.dir);
      expect(listed()).toContain(p.slug);
      expect(fs.existsSync(locked)).toBe(true);
    } finally {
      fs.chmodSync(locked, 0o755);
    }
  });
});

describe("deleting a project's dev-managed repos (issue 2871)", () => {
  it("refuses, and removes nothing, when one has unpushed work", async () => {
    const p = project({ api: "otherBranch", web: "pushed" }, "dev");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDev: true,
    });
    expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
    expect(
      (r.json.unpushed as { dev: { repo: string }[] }).dev.map((w) => w.repo),
    ).toEqual(["api"]);
    expect(fs.existsSync(p.repos.api!)).toBe(true);
    expect(fs.existsSync(p.repos.web!)).toBe(true);
    expect(listed()).toContain(p.slug);
  });

  it("deletes them when the box is ticked", async () => {
    const p = project({ api: "stash" }, "dev");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDev: true,
      deleteUnpushed: true,
    });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.repos.api!)).toBe(false);
  });

  it("the preview lists their work apart from the folder's", async () => {
    const p = project({ api: "noUpstream" }, "dev");
    const r = await api(
      "GET",
      `/api/workspaces/cleanup-preview?name=${p.slug}`,
    );
    const u = r.json.unpushed as Record<string, { repo: string }[]>;
    expect([u.directory, u.dev?.map((w) => w.repo)]).toEqual([[], ["api"]]);
  });
});

describe("a tick covers only the work the person was shown (review of issue 2871)", () => {
  const shown = async (slug: string) => {
    const r = await api("GET", `/api/workspaces/cleanup-preview?name=${slug}`);
    const u = r.json.unpushed as Record<string, { key: string }[]>;
    return {
      directory: (u.directory ?? []).map((w) => w.key),
      dev: (u.dev ?? []).map((w) => w.key),
    };
  };

  it("deletes when the server finds the list the person saw", async () => {
    const p = project({ risky: "uncommitted" }, "folder");
    const seen = await shown(p.slug);
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
      deleteUnpushed: { directory: seen.directory },
    });
    expect(r.status).toBe(200);
    expect(fs.existsSync(p.dir)).toBe(false);
  });

  it("refuses when a commit was made after the list was shown", async () => {
    const p = project({ risky: "otherBranch" }, "folder");
    const seen = await shown(p.slug);
    git(p.repos.risky!, "commit", "--allow-empty", "-m", "later");
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
      deleteUnpushed: { directory: seen.directory },
    });
    expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    expect(listed()).toContain(p.slug);
  });

  it("refuses when the tick was for another pop-up", async () => {
    const p = project({ api: "stash" }, "dev");
    fs.writeFileSync(path.join(p.dir, "notes.md"), "x\n");
    const seen = await shown(p.slug);
    expect([seen.directory.length, seen.dev.length]).toEqual([1, 1]);
    const r = await api("DELETE", "/api/workspaces", {
      name: p.slug,
      cleanupDirectory: true,
      cleanupDev: true,
      deleteUnpushed: { directory: seen.directory },
    });
    expect([r.status, r.json.code]).toEqual([409, "unpushed_work"]);
    expect(fs.existsSync(p.repos.api!)).toBe(true);
    expect(fs.existsSync(p.dir)).toBe(true);
  });
});
