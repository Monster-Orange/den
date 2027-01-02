import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

type Kit = {
  denShell: {
    toast: (m: string) => void;
    errorToast: (e: { message: string }) => void;
    toastAction: (m: string, l: string, f: () => void, ms: number) => void;
  };
};

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ fresh: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function openPage(url: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, url);
  await p.waitForFunction(
    () => !!(window as unknown as Partial<Kit>).denShell?.errorToast,
  );
  return p;
}

async function withSettings(): Promise<Page> {
  const p = await openPage("/settings");
  await p.locator("dialog#dn-settings:modal").waitFor();
  return p;
}

const ACTION = '[role="status"][data-toast="action"]';
const ERROR = '[role="alert"]:has([data-te="close"])';
const MESSAGE = {
  toast: '[role="status"]:text-is("Saved.")',
  errorToast: ERROR,
  toastAction: ACTION,
};

const onTop = (p: Page, message: string) =>
  p.locator(message).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    return {
      top: !!hit && el.contains(hit),
      inView: r.top >= 0 && r.bottom <= innerHeight && r.width > 0,
    };
  });

const say = (p: Page, kind: "toast" | "errorToast" | "toastAction") =>
  p.evaluate((k) => {
    const d = (window as unknown as Kit).denShell;
    if (k === "toast") d.toast("Saved.");
    else if (k === "errorToast") d.errorToast({ message: "Not allowed." });
    else
      d.toastAction(
        "Removed.",
        "Undo",
        () => document.body.setAttribute("data-undone", ""),
        60_000,
      );
  }, kind);

describe("issue 3651: a message shows over an open window", () => {
  it.each(["toast", "errorToast", "toastAction"] as const)(
    "%s is drawn above Settings",
    async (kind) => {
      if (!browser) return;
      const p = await withSettings();
      await say(p, kind);
      expect(await onTop(p, MESSAGE[kind])).toEqual({
        top: true,
        inView: true,
      });
      await p.context().close();
    },
  );

  it("its buttons can be pressed while Settings is open", async () => {
    if (!browser) return;
    const p = await withSettings();
    await say(p, "toastAction");
    await p.locator("[data-toast-btn]").click({ timeout: 5_000 });
    expect(await p.locator("body[data-undone]").count()).toBe(1);
    await say(p, "errorToast");
    await p.locator('[data-te="close"]').click({ timeout: 5_000 });
    expect(await p.locator(ERROR).count()).toBe(0);
    expect(await p.locator("dialog#dn-settings:modal").count()).toBe(1);
    await p.context().close();
  });

  it("stays on the page when the window closes", async () => {
    if (!browser) return;
    const p = await withSettings();
    await say(p, "errorToast");
    await p.evaluate(() =>
      document.querySelector<HTMLDialogElement>("dialog#dn-settings")!.close(),
    );
    await p.locator(`body > ${ERROR}`).waitFor({ timeout: 5_000 });
    expect(await onTop(p, ERROR)).toEqual({ top: true, inView: true });
    await p.context().close();
  });

  it("goes over the newest of two windows, and back to the page with none", async () => {
    if (!browser) return;
    const p = await openPage("/server-agent");
    await say(p, "errorToast");
    expect(await p.locator(`body > ${ERROR}`).count()).toBe(1);
    await p.evaluate(() => {
      for (const id of ["second", "first"]) {
        const d = document.createElement("dialog");
        d.id = id;
        d.textContent = id;
        document.body.appendChild(d);
      }
      for (const id of ["first", "second"])
        document.querySelector<HTMLDialogElement>(`#${id}`)!.showModal();
    });
    await say(p, "errorToast");
    expect(await p.locator(`#second > ${ERROR}`).count()).toBe(1);
    expect(await onTop(p, ERROR)).toEqual({ top: true, inView: true });
    await p.evaluate(() =>
      document.querySelector<HTMLDialogElement>("#second")!.close(),
    );
    await p.locator(`#first > ${ERROR}`).waitFor({ timeout: 5_000 });
    await p.context().close();
  });
});
