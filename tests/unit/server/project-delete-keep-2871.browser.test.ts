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

function repoProject(where: "dev" | "den", kind: Kind) {
  const slug = `p2871r${++n}`;
  const repo = `jobs${n}`;
  const dist = path.join(s!.tmp, "dist");
  const clone =
    where === "dev"
      ? makeRepo(path.join(s!.tmp, slug), repo, kind)
      : makeRepo(path.join(dist, ".acme-services", repo), "main", kind);
  if (where === "den")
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
    services: {
      [repo]:
        where === "dev"
          ? { mode: "dev-managed", path: clone }
          : { mode: "managed", branch: "main" },
    },
  };
  fs.writeFileSync(wsFile(), yaml.stringify(doc));
  return { slug, dir: null, clone };
}

const listed = () =>
  Object.keys(
    (yaml.parse(fs.readFileSync(wsFile(), "utf-8")) as { workspaces: object })
      .workspaces,
  );

async function open(
  p: { slug: string; dir: string | null },
  byKeyboard = false,
  dialog = "pd-directory",
): Promise<Page> {
  const ctx = await browser!.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await signInPage(page, s!.stateDir, s!.base, "/agents");
  await page.waitForFunction(() =>
    Boolean((window as never as { denShell?: unknown }).denShell),
  );
  await page.evaluate(
    `import("/project-delete.js").then((m) => {
      window.__del = m.deleteProject(${JSON.stringify(p.slug)}, { dir: ${JSON.stringify(p.dir ?? null)} });
    })`,
  );
  if (byKeyboard) {
    await page.focus('#pd-dlg button[value="ok"]');
    await page.keyboard.press("Enter");
  } else await page.click('#pd-dlg button[value="ok"]');
  await page.waitForSelector(`#${dialog}[open]`);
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
    const values = await page.$$eval("#pd-directory[open] button[value]", (b) =>
      b.map((x) => (x as HTMLButtonElement).value),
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

  it("Keep has the focus, with its ring showing, when the pop-up opens from the keyboard", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch" });
    const page = await open(p, true);
    const at = await page.evaluate(() => {
      const a = document.activeElement as HTMLButtonElement | null;
      return { value: a?.value ?? "", ring: a?.matches(":focus-visible") };
    });
    expect(at).toEqual({ value: "cancel", ring: true });
    await page.keyboard.press("Escape");
    expect(await result(page)).toBe(true);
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

  it("after Delete is refused the focus is on the tick box, and Enter deletes nothing", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch" });
    const page = await open(p);
    await page.click('#pd-directory[open] button[value="ok"]');
    await page.waitForFunction(
      () =>
        !!document.querySelector('#pd-directory [data-pd="err"]')?.textContent,
    );
    expect(
      await page.evaluate(
        () => document.activeElement?.getAttribute("data-pd") ?? "",
      ),
    ).toBe("tick");
    await page.keyboard.press("Enter");
    expect(await result(page)).toBe(true);
    expect(fs.existsSync(p.repos.risky!)).toBe(true);
    expect(fs.existsSync(p.dir)).toBe(true);
    await page.context().close();
  });

  for (const [name, answer] of [
    ["fails", { status: 500, body: "{}" }],
    ["is refused", { status: 403, body: '{"ok":false}' }],
  ] as const)
    it(`says it couldn't check, and needs the tick, when the look at the folder ${name}`, async () => {
      if (!browser) return;
      const p = project({ clean: "pushed" });
      const ctx = await browser.newContext({ reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.route("**/api/workspaces/cleanup-preview**", (r) =>
        r.fulfill({ ...answer, contentType: "application/json" }),
      );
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
      expect(await page.$('#pd-directory [data-pd="clean"]')).toBeNull();
      expect(
        await page.textContent('#pd-directory [data-pd="work"] li'),
      ).toContain(await word(page, "dlg.wUnreadable"));
      await page.click('#pd-directory[open] button[value="ok"]');
      expect(await page.textContent('#pd-directory [data-pd="err"]')).toBe(
        await word(page, "dlg.wNeedTick"),
      );
      expect(fs.existsSync(p.dir)).toBe(true);
      expect(listed()).toContain(p.slug);
      await ctx.close();
    });

  it("deletes when the second check finds the work was pushed meanwhile, with no tick asked for", async () => {
    if (!browser) return;
    const p = project({ risky: "otherBranch" });
    const page = await open(p);
    git(p.repos.risky!, "push", "origin", "--all");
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

describe("the repos pop-ups keep the files unless told otherwise (issue 2871)", () => {
  for (const [where, dialog] of [
    ["dev", "pd-dev"],
    ["den", "pd-den"],
  ] as const) {
    it(`${where}: Keep has the focus with its ring showing, and Delete refuses until the box is ticked`, async () => {
      if (!browser) return;
      const p = repoProject(where, "otherBranch");
      const page = await open(p, true, dialog);
      const at = await page.evaluate(() => {
        const a = document.activeElement as HTMLButtonElement | null;
        return { value: a?.value ?? "", ring: a?.matches(":focus-visible") };
      });
      expect(at).toEqual({ value: "cancel", ring: true });
      await page.click(`#${dialog} button[value="ok"]`);
      expect(await page.textContent(`#${dialog} [data-pd="err"]`)).toBe(
        await word(page, "dlg.wNeedTick"),
      );
      expect(fs.existsSync(p.clone)).toBe(true);
      await page.check(`#${dialog} [data-pd="tick"]`);
      await page.click(`#${dialog} button[value="ok"]`);
      expect(await result(page)).toBe(true);
      expect(fs.existsSync(p.clone)).toBe(false);
      await page.context().close();
    });

    it(`${where}: Escape keeps the clone`, async () => {
      if (!browser) return;
      const p = repoProject(where, "otherBranch");
      const page = await open(p, false, dialog);
      await page.keyboard.press("Escape");
      expect(await result(page)).toBe(true);
      expect(fs.existsSync(p.clone)).toBe(true);
      await page.context().close();
    });
  }
});
