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
import {
  git,
  makeRepo,
  removeRemotes,
  type Kind,
} from "../projects/helpers/real-repos.js";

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
  removeRemotes();
});

const wsFile = () =>
  path.join(s!.tmp, "dist", "config", "local", "workspaces.yml");

function project(repos: Record<string, Kind>) {
  const slug = `p2871b${++n}`;
  const dir = path.join(s!.tmp, "acme-workspaces", slug);
  fs.mkdirSync(dir, { recursive: true });
  const made: Record<string, string> = {};
  for (const [name, kind] of Object.entries(repos))
    made[name] = makeRepo(dir, name, kind);
  const doc = yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as {
    workspaces: Record<string, unknown>;
  };
  doc.workspaces[slug] = { directory: dir, services: {} };
  fs.writeFileSync(wsFile(), yaml.stringify(doc));
  return { slug, dir, repos: made };
}

const listed = () =>
  Object.keys(
    (yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as { workspaces: object })
      .workspaces,
  );

async function open(p: { slug: string; dir: string }): Promise<Page> {
  const ctx = await browser!.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await signInPage(page, s!.stateDir, s!.base, "/agents");
  await page.waitForFunction(() =>
    Boolean((window as never as { denShell?: unknown }).denShell),
  );
  await page.evaluate(
    `import("/project-delete.js").then((m) => {
      window.__del = m.deleteProject(${JSON.stringify(p.slug)}, { dir: ${JSON.stringify(p.dir)} });
    })`,
  );
  await page.click('#pd-dlg button[value="ok"]');
  await page.waitForSelector("#pd-directory[open]");
  return page;
}

const word = (page: Page, key: string) =>
  page.evaluate(
    (k) =>
      (window as unknown as { denShell: { t(k: string): string } }).denShell.t(
        k,
      ),
    key,
  );

const result = (page: Page) =>
  page.evaluate(() => (window as unknown as { __del: Promise<boolean> }).__del);

describe("the folder pop-up keeps the files unless told otherwise (issue 2871)", () => {
  it("puts Keep last, primary and focused, with Delete before it", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch" });
    const page = await open(p);
    const values = await page.$$eval(
      "#pd-directory[open] .dk-ft button[value]",
      (b) => b.map((x) => (x as HTMLButtonElement).value),
    );
    expect(values).toEqual(["ok", "cancel"]);
    const keep = page.locator('#pd-directory[open] button[value="cancel"]');
    expect(await keep.evaluate((e) => e.classList.contains("primary"))).toBe(
      true,
    );
    expect(
      await page.evaluate(
        () => (document.activeElement as HTMLButtonElement | null)?.value ?? "",
      ),
    ).toBe("cancel");
    await page.keyboard.press("Escape");
    expect(await result(page)).toBe(true);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    expect(listed()).not.toContain(p.slug);
    await page.context().close();
  });

  it("Enter keeps the files", async () => {
    if (!browser) return;
    const p = project({ risky: "uncommitted" });
    const page = await open(p);
    await page.keyboard.press("Enter");
    expect(await result(page)).toBe(true);
    expect(listed()).not.toContain(p.slug);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    await page.context().close();
  });

  it("lists the unpushed work and refuses Delete until the box is ticked", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch", clean: "pushed" });
    const page = await open(p);
    const names = await page.$$eval(
      '#pd-directory[open] [data-pd="work"] li b',
      (b) => b.map((x) => x.textContent),
    );
    expect(names).toEqual(["risky"]);
    await page.click('#pd-directory[open] button[value="ok"]');
    expect(await page.textContent('#pd-directory[open] [data-pd="err"]')).toBe(
      await word(page, "dlg.wNeedTick"),
    );
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    expect(listed()).toContain(p.slug);
    await page.check('#pd-directory[open] [data-pd="tick"]');
    await page.click('#pd-directory[open] button[value="ok"]');
    expect(await result(page)).toBe(true);
    expect(fs.existsSync(p.dir)).toBe(false);
    expect(listed()).not.toContain(p.slug);
    await page.context().close();
  });

  it("shows no box when everything is pushed", async () => {
    if (!browser) return;
    const p = project({ clean: "pushed" });
    const page = await open(p);
    expect(
      await page.locator('#pd-directory[open] [data-pd="clean"]').count(),
    ).toBe(1);
    expect(
      await page.locator('#pd-directory[open] [data-pd="tick"]').count(),
    ).toBe(0);
    await page.click('#pd-directory[open] button[value="ok"]');
    expect(await result(page)).toBe(true);
    expect(fs.existsSync(p.dir)).toBe(false);
    await page.context().close();
  });

  it("checks again on Delete and refuses with the new list", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch", late: "pushed" });
    const page = await open(p);
    fs.writeFileSync(path.join(p.repos.late!, "new.txt"), "new\n");
    git(p.repos.late!, "add", "new.txt");
    await page.check('#pd-directory[open] [data-pd="tick"]');
    await page.click('#pd-directory[open] button[value="ok"]');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('#pd-directory[open] [data-pd="work"] li')
          .length === 2,
    );
    expect(fs.existsSync(p.repos.late!)).toBe(true);
    expect(listed()).toContain(p.slug);
    expect(
      await page.$$eval('#pd-directory[open] [data-pd="work"] li b', (b) =>
        b.map((x) => x.textContent),
      ),
    ).toEqual(["late", "risky"]);
    await page.keyboard.press("Escape");
    expect(await result(page)).toBe(true);
    expect(fs.existsSync(p.repos.late!)).toBe(true);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    await page.context().close();
  });
});
