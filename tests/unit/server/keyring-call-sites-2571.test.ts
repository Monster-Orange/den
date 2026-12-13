import { describe, expect, it } from "@jest/globals";
import { keepRunningAct } from "../../../src/settings/ui/settings-kit-keep.js";
import { renderKeepRunning } from "../../../src/settings/ui/settings-ui-access.js";

const refused = () =>
  Object.assign(new Error("boom"), {
    code: "keyring_unavailable",
    data: { code: "keyring_unavailable", provider: "doppler" },
  });

const answered = () =>
  Promise.resolve({
    ok: false,
    code: "keyring_unavailable",
    provider: "doppler",
  });

const ctxOf = (
  data: Record<string, unknown> = {},
  api: () => Promise<unknown> = () => Promise.reject(refused()),
) => ({
  data,
  shell: {
    t: (k: string, v?: { error?: string }) =>
      v?.error ? `${k}(${v.error})` : k,
    api,
    busyAction: (_k: string, run: (h: object) => unknown) => run({}),
    configInvalid: () => false,
  },
});

const form = {
  tagName: "FORM",
  querySelector: () => ({ value: "fake-token-0123456789" }),
};

type Fake = Record<string, unknown> & {
  on: Record<string, (e?: unknown) => unknown>;
};

function fake(extra: Record<string, unknown> = {}): Fake {
  const on: Fake["on"] = {};
  return {
    on,
    value: "",
    textContent: "",
    hidden: false,
    disabled: false,
    dataset: {},
    style: {},
    addEventListener: (name: string, fn: (e?: unknown) => unknown) => {
      on[name] = fn;
    },
    ...extra,
  };
}

function hostOf() {
  const found = new Map<string, Fake>();
  return {
    innerHTML: "",
    querySelector: (sel: string) => {
      if (!found.has(sel)) found.set(sel, fake());
      return found.get(sel)!;
    },
  };
}

const ways: [string, () => Promise<unknown>][] = [
  ["thrown", () => Promise.reject(refused())],
  ["answered", answered],
];

async function signInRow(api: () => Promise<unknown>) {
  const host = hostOf();
  renderKeepRunning(host, ctxOf({ keep_running_after_logout: true }, api));
  host.querySelector("[data-keep-token-input]").value = "fake-token-012345";
  await host.querySelector("[data-keep-token-save]").on.click!();
  return host.querySelector("[data-keep-token-note]").textContent;
}

async function accountRow(api: () => Promise<unknown>) {
  const host = hostOf();
  renderKeepRunning(host, ctxOf({ keep_running_after_logout: true }, api));
  const note = fake();
  const vbox = {
    getAttribute: () => "den-claude",
    querySelector: () => note,
  };
  const row = {
    style: {},
    getAttribute: () => "a",
    querySelector: () => ({ value: "fake-token-012345", focus: () => {} }),
  };
  const button = {
    disabled: false,
    closest: (sel: string) => (sel === "[data-acct]" ? row : vbox),
    hasAttribute: (name: string) => name === "data-acct-save",
  };
  await host.querySelector("[data-acct-list]").on.click!({
    target: { closest: () => button },
  });
  return note.textContent;
}

describe("the keyring message reaches every place a token is saved", () => {
  it.each([
    "agents.keep_running|token|submit",
    "agents.keep_running|acct|den-claude|a|submit",
  ])("%s throws the bare note, for the kit to lead", async (action) => {
    await expect(keepRunningAct(action, ctxOf(), form)).rejects.toMatchObject({
      message: "keep.keyring",
    });
  });

  it.each(ways)("the sign-in token row, %s", async (_way, api) => {
    expect(await signInRow(api)).toBe("keep.tokenFailed(keep.keyring)");
  });

  it.each(ways)("an account's token row, %s", async (_way, api) => {
    expect(await accountRow(api)).toBe("acct.failed(keep.keyring)");
  });
});
