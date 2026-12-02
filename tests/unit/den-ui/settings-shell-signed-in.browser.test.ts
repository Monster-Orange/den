import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { expectSettingsContract } from "../../../packages/den-ui/src/settings-contract.js";

const DEN_BODY_PANES_PENDING_PERSONAS_HOOK = ["agents"];
const PROJECT = "north";
const FAILED = "Couldn't load this setting";
const LEVELS = [
  {
    name: `This Den (allows ${JSON.stringify(DEN_BODY_PANES_PENDING_PERSONAS_HOOK)}: agents.personas waits on another branch's hook)`,
    url: "/?settings=general",
    project: false,
    allowed: DEN_BODY_PANES_PENDING_PERSONAS_HOOK,
  },
  {
    name: "All projects",
    url: "/?settings=projects",
    project: false,
    allowed: [] as string[],
  },
  {
    name: `a project (${PROJECT})`,
    url: `/?settings=general&project=${PROJECT}`,
    project: true,
    allowed: [] as string[],
  },
];

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
}, 90_000);

async function settled(p: Page): Promise<void> {
  await p.waitForFunction(
    () => {
      const pane = document.querySelector(
        "dialog[open] section[data-pane]:not([hidden])",
      );
      const b = pane?.lastElementChild;
      return (
        !!b &&
        !b.hasAttribute("data-dn-load") &&
        !b.hasAttribute("data-dn-lazy") &&
        b.children.length > 0
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}

for (const level of LEVELS)
  describe(`Settings, signed in, ${level.name}`, () => {
    it("meets the kit's Settings contract at 1280 and 390, and no row says it couldn't load", async () => {
      if (!browser || !s) return;
      const ctx = await browser.newContext({ reducedMotion: "reduce" });
      try {
        const p = await ctx.newPage();
        const failed = new Set<string>();
        await p.exposeFunction("denSawFailed", (e: string) => {
          failed.add(e);
        });
        await p.addInitScript((text: string) => {
          new MutationObserver(() => {
            for (const r of document.querySelectorAll("[data-entry]"))
              if ((r.textContent || "").includes(text))
                void (
                  window as unknown as { denSawFailed: (e: string) => void }
                ).denSawFailed(r.getAttribute("data-entry") || "");
          }).observe(document, {
            subtree: true,
            childList: true,
            characterData: true,
          });
        }, FAILED);
        await signInPage(p, s.stateDir, s.base, level.url);
        const href = new URL(level.url, s.base).href;
        await expectSettingsContract(p, {
          open: async (pg) => {
            await pg.goto(href);
          },
          allowBodyPanes: level.allowed,
        });
        expect([...failed]).toEqual([]);
      } finally {
        await ctx.close();
      }
    }, 240_000);
  });

describe("Settings, signed in: a form saves through the kit's save line", () => {
  it("This Den › Server › Den's address, empty: Not saved with why, no toast, no busy pop-up", async () => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      const p = await ctx.newPage();
      await signInPage(p, s.stateDir, s.base, "/?settings=server");
      await settled(p);
      await p.evaluate(() => {
        const w = window as unknown as {
          denShell: Record<string, (...a: unknown[]) => unknown>;
          toasts: unknown[];
        };
        w.toasts = [];
        for (const k of ["toast", "errorToast"]) {
          const was = w.denShell[k];
          w.denShell[k] = (...a: unknown[]) => {
            w.toasts.push([k, ...a]);
            return was?.apply(w.denShell, a);
          };
        }
      });
      const form = p.locator('form[data-entry="server.address"]');
      await form.getByRole("textbox").fill("");
      await form.locator('button[type="submit"]').click();
      const line = form.getByRole("alert");
      await line.waitFor();
      expect(await line.textContent()).toContain(
        "Not saved. Type an address first.",
      );
      expect(
        await form.getByRole("button", { name: "Try again" }).count(),
      ).toBe(1);
      expect(
        await p.evaluate(
          () => (window as unknown as { toasts: unknown[] }).toasts,
        ),
      ).toEqual([]);
      expect(await p.locator("den-busy").count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
