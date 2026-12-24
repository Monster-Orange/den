import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import type { AddressInfo } from "net";
import { emptyStacksReason } from "../../../src/projects/stacks/status.js";
import {
  defaultReadonlyRouteDeps,
  handleReadonlyRoutes,
} from "../../../src/projects/readonly-routes.js";
import { readManifest } from "../../../src/projects/manifest/read-manifest.js";
import { readStacks } from "../../../src/projects/stacks/config.js";
import { product } from "../../../src/shared/product.js";

describe("emptyStacksReason", () => {
  it("names the org config and the workspace's manifests", () => {
    expect(
      emptyStacksReason({
        workspace: "north",
        workspaceExists: true,
        configStacks: 0,
      }),
    ).toMatch(
      /^no stacks: the org config \(\S+\) declares no stacks:, and no repo of project "north" has a compose: block in its \S+\. /,
    );
  });

  it("a workspace that does not exist: no manifest was read", () => {
    expect(
      emptyStacksReason({
        workspace: "default",
        workspaceExists: false,
        configStacks: 0,
      }),
    ).toMatch(/^no stacks: project "default" does not exist here/);
  });
});

describe("the empty reason shows what to declare (issue 3420)", () => {
  const why = (workspaceExists: boolean) =>
    emptyStacksReason({
      workspace: "north",
      workspaceExists,
      configStacks: 0,
    });
  const examples = (text: string) =>
    [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const dirWith = (file: string, body: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stacks-why-"));
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
    return dir;
  };

  it("gives a manifest block and an org config entry that both load", () => {
    const [block, entry, ...more] = examples(why(true));
    expect(more).toEqual([]);
    const repo = dirWith(product().manifestYml, `name: web\n${block}\n`);
    expect(readManifest(repo)?.compose).toBeDefined();
    const root = dirWith(product().configFile, `${entry}\n`);
    expect(Object.keys(readStacks(root, { manifests: false }))).toEqual(["web"]);
    for (const d of [repo, root]) fs.rmSync(d, { recursive: true });
  });

  it("links a docs heading that exists, beside the manifest block only", () => {
    const text = why(true);
    const [block, entry] = examples(text).map((e) => text.indexOf(e));
    const links = [...text.matchAll(/https:\/\/[^\s);]+/g)];
    expect(links).toHaveLength(1);
    expect(links[0].index).toBeGreaterThan(block);
    expect(links[0].index).toBeLessThan(entry);
    const [, file, anchor] = /\/blob\/main\/([^#]+)#(.+)$/.exec(links[0][0])!;
    const slugs = fs
      .readFileSync(path.join(__dirname, "../../..", file), "utf-8")
      .split("\n")
      .filter((l) => /^#+ /.test(l))
      .map((l) =>
        l
          .replace(/^#+ /, "")
          .toLowerCase()
          .replace(/[^\w\- ]/g, "")
          .replace(/ /g, "-"),
      );
    expect(slugs).toContain(anchor);
  });

  it("gives none for a project that does not exist", () => {
    expect(examples(why(false))).toEqual([]);
  });
});

describe("/api/stacks serves the reason", () => {
  it("passes `why` through with the empty list", async () => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      void handleReadonlyRoutes(req, res, url.pathname, url, {
        ...defaultReadonlyRouteDeps,
        workspaceExists: () => true,
        stacks: ({ workspace }) => ({
          workspace: workspace ?? "north",
          stackWorkspace: "north",
          stacks: [],
          why: emptyStacksReason({
            workspace: workspace ?? "north",
            workspaceExists: true,
            configStacks: 0,
          }),
        }),
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      const body = await new Promise<string>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            path: "/api/stacks?workspace=north&health=0",
            agent: false,
            headers: { Connection: "close" },
          },
          (res) => {
            let b = "";
            res.setEncoding("utf8");
            res.on("data", (c: string) => (b += c));
            res.on("end", () => resolve(b));
          },
        );
        req.on("error", reject);
        req.end();
      });
      expect(JSON.parse(body)).toMatchObject({
        workspace: "north",
        stacks: [],
        why: expect.stringMatching(/^no stacks: /),
      });
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
