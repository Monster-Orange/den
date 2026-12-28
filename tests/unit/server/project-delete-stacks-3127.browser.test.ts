import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let n = 0;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const wsFile = () =>
  path.join(s!.tmp, "dist", "config", "local", "workspaces.yml");

const listed = () =>
  Object.keys(
    (yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as { workspaces: object })
      .workspaces,
  );

function project() {
  const slug = `p3127b${++n}`;
  const dir = path.join(s!.tmp, "acme-workspaces", slug);
  fs.mkdirSync(dir, { recursive: true });
  const doc = yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as {
    workspaces: Record<string, unknown>;
  };
  doc.workspaces[slug] = { directory: dir, services: {} };
  fs.writeFileSync(wsFile(), yaml.stringify(doc));
  return slug;
}

async function open(slug: string, stacks: number, refusals: boolean[]) {
  const ctx = await browser!.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.route("**/api/workspaces/cleanup-preview*", async (route) => {
    const real = await route.fetch();
    await route.fulfill({ json: { ...(await real.json()), stacks } });
  });
  await page.route("**/api/workspaces", async (route) => {
    const body = route.request().postDataJSON() as { stacksOnly?: boolean };
    if (route.request().method() !== "DELETE" || !body?.stacksOnly)
      return route.continue();
    const dockerAnswered = refusals.shift();
    if (dockerAnswered === undefined)
      return route.fulfill({ json: { ok: true } });
    return route.fulfill({
      status: 409,
      json: { code: "stacks_running", stacks: ["web"], dockerAnswered },
    });
  });
  await signInPage(page, s!.stateDir, s!.base, "/agents");
  await page.waitForFunction(() =>
    Boolean((window as never as { denShell?: unknown }).denShell),
  );
  await page.evaluate(
    `import("/project-delete.js").then((m) => {
      window.__del = m.deleteProject(${JSON.stringify(slug)});
    })`,
  );
  await page.waitForSelector("#pd-dlg[open]");
  return page;
}

const stacksLine = (page: Page) =>
  page.locator('#pd-dlg [data-what="stacks"]').count();

describe("the delete pop-up and a project's stacks (issue 3127)", () => {
  it("says the stacks stop only when the project has stacks", async () => {
    if (!browser) return;
    for (const [stacks, lines] of [
      [0, 0],
      [2, 1],
    ]) {
      const page = await open(project(), stacks!, []);
      expect(await stacksLine(page)).toBe(lines);
      await page.context().close();
    }
  });

  it.each([
    [false, "no"],
    [true, "yes"],
  ])(
    "keeps the project and offers Try again (docker answered: %s)",
    async (answered, mark) => {
      if (!browser) return;
      const slug = project();
      const page = await open(slug, 1, [answered]);
      await page.click('#pd-dlg button[value="ok"]');
      await page.waitForSelector("#pd-stacks[open]");
      expect(
        await page.getAttribute("#pd-stacks [data-docker]", "data-docker"),
      ).toBe(mark);
      expect(
        await page.$$eval("#pd-stacks button[value]", (b) =>
          b.map((x) => (x as HTMLButtonElement).value),
        ),
      ).toEqual(["ok"]);
      expect(listed()).toContain(slug);
      await page.click('#pd-stacks button[value="ok"]');
      await page.evaluate(
        () => (window as unknown as { __del: Promise<boolean> }).__del,
      );
      expect(listed()).not.toContain(slug);
      await page.context().close();
    },
  );
});
