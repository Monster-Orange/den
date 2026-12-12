import { formatTime } from "/kit/time.js";
import { restartDen, restartFrom } from "/updates/ui/restart-den.js";
import { drawAppKeys, drawOrigins } from "./settings-ui-gates.js";
import {
  drawDevices,
  drawOwner,
  drawPair,
  drawWaiting,
} from "./settings-ui-devices.js";
import { L, escHtml } from "./settings-common.js";
import { escR } from "./settings-ui-runtimes.js";
import { keyringNote } from "./keyring-note.js";

export const EMBED_ROWS = [
  {
    id: "embed.origins",
    category: "embed",
    label: "Web apps that may embed agents",
    description:
      "Each web app's address, exactly, one a line: https://app.example.com. Only these can show an agent pane inside their pages, and only after you allow it. No other site can show any page of this Den inside its own.",
    keywords: ["embed", "frame", "iframe", "origin", "allow", "web app"],
    scope: "user",
    keys: ["embed.origins"],
    control: { type: "custom", render: drawOrigins },
    read: (ctx) => ctx.data.embed?.origins ?? [],
    write: (v, ctx) => ctx.post({ embed: { origins: v.length ? v : null } }),
  },
  {
    id: "embed.app_keys",
    category: "embed",
    label: "App keys",
    description:
      "A key for a web app's own backend on this computer: it can pass on its person's messages to one agent, typed after the agent's turn, and read that agent's state. Nothing else. You allow each key, it is shown once, and you can revoke it here.",
    keywords: ["embed", "key", "app key", "web app", "message", "revoke"],
    scope: "user",
    control: { type: "custom", render: drawAppKeys },
    read: () => null,
  },
  {
    id: "embed.context_max_kb",
    category: "embed",
    label: "Largest shared page",
    description:
      "The largest page another web app may share with an agent. A larger one is refused, and the pane says why.",
    keywords: ["embed", "share", "page", "context", "size", "limit"],
    scope: "user",
    keys: ["embed.context_max_kb"],
    control: { type: "number", min: 1, max: 10240, step: 1, unit: "KB" },
    read: (ctx) => ctx.data.embed?.context_max_kb ?? 256,
    write: (v, ctx) => ctx.post({ embed: { context_max_kb: v } }),
  },
  {
    id: "embed.key_minutes",
    category: "embed",
    label: "Embedded pane's permission lasts",
    description:
      "How long an embedded agent pane may send before it asks again.",
    keywords: ["embed", "key", "minutes", "expire"],
    scope: "user",
    keys: ["embed.key_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1, unit: "min" },
    read: (ctx) => ctx.data.embed?.key_minutes ?? 15,
    write: (v, ctx) => ctx.post({ embed: { key_minutes: v } }),
  },
  {
    id: "embed.app_key_audit",
    category: "embed",
    label: "App key reads in one activity line",
    description:
      "An app key's state reads go into the activity trail as one line per this many seconds, with how many there were, so a web app that checks often doesn't flood it.",
    keywords: ["embed", "app key", "audit", "activity", "window", "seconds"],
    scope: "user",
    keys: ["embed.app_key_audit_window_seconds"],
    control: { type: "number", min: 1, max: 86400, step: 1, unit: "s" },
    read: (ctx) => ctx.data.embed?.app_key_audit_window_seconds ?? 60,
    write: (v, ctx) => ctx.post({ embed: { app_key_audit_window_seconds: v } }),
  },
  {
    id: "embed.feed_max_streams",
    category: "embed",
    label: "App feeds read at once",
    description:
      "The most app event feeds Den reads at one time, across every project. Past it, a feed isn't read, and its project's notifications say so.",
    keywords: ["feed", "events", "stream", "limit"],
    scope: "user",
    keys: ["embed.feed_max_streams"],
    control: { type: "number", min: 1, max: 10000, step: 1 },
    read: (ctx) => ctx.data.embed?.feed_max_streams ?? 50,
    write: (v, ctx) => ctx.post({ embed: { feed_max_streams: v } }),
  },
  {
    id: "embed.feed_event_max_kb",
    category: "embed",
    label: "Largest app feed event",
    description:
      "The largest event an app feed keeps for its agent. A larger one is kept as a note that it came, without its data, and the project's notifications say so.",
    keywords: ["feed", "event", "size", "limit"],
    scope: "user",
    keys: ["embed.feed_event_max_kb"],
    control: { type: "number", min: 1, max: 10240, step: 1, unit: "KB" },
    read: (ctx) => ctx.data.embed?.feed_event_max_kb ?? 32,
    write: (v, ctx) => ctx.post({ embed: { feed_event_max_kb: v } }),
  },
  {
    id: "embed.feed_events_per_minute",
    category: "embed",
    label: "App feed events a minute",
    description:
      "How many events Den reads from one app feed in a minute. Past it, Den reads the rest as the rate allows, and the project's notifications say so.",
    keywords: ["feed", "events", "rate", "minute", "limit"],
    scope: "user",
    keys: ["embed.feed_events_per_minute"],
    control: { type: "number", min: 1, max: 1000000, step: 1 },
    read: (ctx) => ctx.data.embed?.feed_events_per_minute ?? 600,
    write: (v, ctx) => ctx.post({ embed: { feed_events_per_minute: v } }),
  },
  {
    id: "embed.feed_keep_events",
    category: "embed",
    label: "Events one app feed keeps",
    description:
      "The most events Den keeps for one app feed. Past it, the oldest go, and the project's notifications say so when one wasn't read yet.",
    keywords: ["feed", "events", "keep", "limit"],
    scope: "user",
    keys: ["embed.feed_keep_events"],
    control: { type: "number", min: 1, max: 1000000, step: 1 },
    read: (ctx) => ctx.data.embed?.feed_keep_events ?? 1000,
    write: (v, ctx) => ctx.post({ embed: { feed_keep_events: v } }),
  },
  {
    id: "embed.feed_read_max_kb",
    category: "embed",
    label: "Most app feed data in one read",
    description:
      "The most event data one app_feed_read call gives an agent. It reads the rest with another call.",
    keywords: ["feed", "read", "size", "limit"],
    scope: "user",
    keys: ["embed.feed_read_max_kb"],
    control: { type: "number", min: 1, max: 102400, step: 1, unit: "KB" },
    read: (ctx) => ctx.data.embed?.feed_read_max_kb ?? 256,
    write: (v, ctx) => ctx.post({ embed: { feed_read_max_kb: v } }),
  },
  {
    id: "embed.feed_list_timeout",
    category: "embed",
    label: "App feed list wait",
    description:
      "How long Den waits for an app's list of events (it fills a gap after a cut) before it tries again later.",
    keywords: ["feed", "list", "timeout", "wait"],
    scope: "user",
    keys: ["embed.feed_list_timeout_seconds"],
    control: { type: "number", min: 1, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.embed?.feed_list_timeout_seconds ?? 30,
    write: (v, ctx) => ctx.post({ embed: { feed_list_timeout_seconds: v } }),
  },
  {
    id: "embed.feed_list_max_mb",
    category: "embed",
    label: "Largest app feed list answer",
    description:
      "The largest list of events Den reads from an app at once. A larger answer is refused and tried again later.",
    keywords: ["feed", "list", "size", "limit"],
    scope: "user",
    keys: ["embed.feed_list_max_mb"],
    control: { type: "number", min: 1, max: 1024, step: 1, unit: "MB" },
    read: (ctx) => ctx.data.embed?.feed_list_max_mb ?? 8,
    write: (v, ctx) => ctx.post({ embed: { feed_list_max_mb: v } }),
  },
  {
    id: "embed.paste_max_kb",
    category: "embed",
    label: "Most text typed into an agent at once",
    description:
      "The most text Den types into an agent in one go: Hub comments, relayed messages and app feed lines. The rest are typed next.",
    keywords: ["paste", "type", "agent", "limit", "size"],
    scope: "user",
    keys: ["embed.paste_max_kb"],
    control: { type: "number", min: 1, max: 102400, step: 1, unit: "KB" },
    read: (ctx) => ctx.data.embed?.paste_max_kb ?? 256,
    write: (v, ctx) => ctx.post({ embed: { paste_max_kb: v } }),
  },
  {
    id: "embed.url_max",
    category: "embed",
    label: "Longest link context",
    description:
      "The longest web address a link to an agent may carry for its message box. A longer one opens a page that says so.",
    keywords: ["link", "deep link", "context", "url", "length", "embed"],
    scope: "user",
    keys: ["embed.url_max_chars"],
    control: { type: "number", min: 64, max: 1000000, step: 1 },
    read: (ctx) => ctx.data.embed?.url_max_chars ?? 8192,
    write: (v, ctx) => ctx.post({ embed: { url_max_chars: v } }),
  },
];

export const ACCESS_ROWS = [
  {
    id: "access.owner",
    category: "access",
    label: "Owner",
    description:
      "The GitHub account this Den belongs to. Linking stores only its id (the token is thrown away), and from then on that account can sign in from any device. __DEN_CLI__ web owner link does the same from the command line.",
    keywords: ["owner", "github", "identity", "link", "account"],
    scope: "user",
    control: { type: "custom", render: drawOwner },
    read: () => null,
  },
  {
    id: "access.devices",
    category: "access",
    label: "Linked devices",
    description:
      "The browsers signed in to this Den. Revoke ends one at once. __DEN_CLI__ web logout --all ends them all.",
    keywords: ["devices", "sessions", "revoke", "browsers", "signed in"],
    scope: "user",
    control: { type: "custom", render: drawDevices },
    read: () => null,
  },
  {
    id: "access.waiting",
    category: "access",
    label: "Waiting devices",
    description:
      "Computers whose signed-out page shows a code. Type the code that computer's screen shows to approve it, and its page signs in by itself; a request lasts 10 minutes. __DEN_CLI__ web approve --list lists them.",
    keywords: ["waiting", "approve", "code", "pair", "device", "deny"],
    scope: "user",
    control: { type: "custom", render: drawWaiting },
    read: () => null,
  },
  {
    id: "access.pair_requests",
    category: "access",
    label: "New sign-in requests per address, a minute",
    description:
      "How many new devices one address may ask to sign in a minute. More are turned away until the minute is up. __DEN_CLI__ config web.pair_requests_per_minute=30",
    keywords: [
      "pair",
      "sign-in",
      "requests",
      "limit",
      "rate",
      "web.pair_requests_per_minute",
    ],
    scope: "user",
    keys: ["web_pairing.requests_per_minute"],
    control: { type: "number", min: 1, max: 10000, step: 1 },
    read: (ctx) => ctx.data.web_pairing?.requestsPerMinute ?? 30,
    write: (v, ctx) => ctx.post({ web_pairing: { requests_per_minute: v } }),
  },
  {
    id: "access.approve_attempts",
    category: "access",
    label: "Wrong codes allowed when approving",
    description:
      "How many wrong codes approving a device may take in the window below before it waits. __DEN_CLI__ config web.approve_attempts=10",
    keywords: ["approve", "code", "wrong", "limit", "web.approve_attempts"],
    scope: "user",
    keys: ["web_pairing.approve_attempts"],
    control: { type: "number", min: 1, max: 1000, step: 1 },
    read: (ctx) => ctx.data.web_pairing?.approveAttempts ?? 10,
    write: (v, ctx) => ctx.post({ web_pairing: { approve_attempts: v } }),
  },
  {
    id: "access.approve_window",
    category: "access",
    label: "Wrong-code window, in seconds",
    description:
      "How long wrong codes are counted for. Once it passes, approving can be tried again. __DEN_CLI__ config web.approve_window_seconds=30",
    keywords: [
      "approve",
      "code",
      "wrong",
      "window",
      "web.approve_window_seconds",
    ],
    scope: "user",
    keys: ["web_pairing.approve_window_seconds"],
    control: { type: "number", min: 1, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.web_pairing?.approveWindowSeconds ?? 30,
    write: (v, ctx) => ctx.post({ web_pairing: { approve_window_seconds: v } }),
  },
  {
    id: "access.agent_view",
    category: "access",
    label: "Agents may view pages, read-only",
    description:
      "On, an agent running here may open these pages read-only, as itself, to look or take a screenshot. It changes nothing, and each page it opens is logged with its name. Off, the agent is told views are off.",
    keywords: ["agent", "view", "read-only", "page_view", "web.agent_view"],
    scope: "user",
    keys: ["web_agent_view.on"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.web_agent_view?.on !== false,
    write: (v, ctx) => ctx.post({ web_agent_view: { on: !!v } }),
  },
  {
    id: "access.agent_view_minutes",
    category: "access",
    label: "An agent's view lasts, in minutes",
    description:
      "How long an agent's read-only view of these pages lasts, then it ends. __DEN_CLI__ config web.agent_view_minutes=10",
    keywords: ["agent", "view", "read-only", "minutes", "web.agent_view"],
    scope: "user",
    keys: ["web_agent_view.minutes"],
    control: { type: "number", min: 1, max: 60, step: 1, unit: "min" },
    read: (ctx) => ctx.data.web_agent_view?.minutes ?? 10,
    write: (v, ctx) => ctx.post({ web_agent_view: { minutes: v } }),
  },
  {
    id: "access.sessions_lock_wait",
    category: "access",
    label: "Sign-in waits for the sign-ins file, in ms",
    description:
      "How long a sign-in waits while another command changes the sign-ins file, then it asks to try again. __DEN_CLI__ config web.sessions_lock_wait_ms=2000",
    keywords: ["sign-in", "lock", "wait", "busy", "web.sessions_lock_wait_ms"],
    scope: "user",
    keys: ["web_sessions.lock_wait_ms"],
    control: { type: "number", min: 0, max: 30000, step: 100, unit: "ms" },
    read: (ctx) => ctx.data.web_sessions?.lockWaitMs ?? 2000,
    write: (v, ctx) => ctx.post({ web_sessions: { lock_wait_ms: v } }),
  },
  {
    id: "access.machine_name",
    category: "access",
    label: "Machine name",
    description:
      'What the signed-out page calls this machine ("runs on <name>"), so people on other computers know where to run a command. Empty: its short hostname.',
    keywords: ["machine", "name", "hostname", "host", "signed out"],
    scope: "user",
    control: { type: "text" },
    keys: ["machine_name"],
    read: (ctx) => ctx.data.machine_name ?? "",
    write: (v, ctx) =>
      ctx.post({ machine_name: String(v ?? "").trim() || null }),
  },
  {
    id: "access.pair",
    category: "access",
    label: "Pair a device",
    description:
      "Without GitHub, or offline: a one-time link and QR code for one edge hostname (__DEN_CLI__ web login --host <name>).",
    keywords: ["pair", "qr", "device", "link", "phone", "edge"],
    scope: "user",
    control: { type: "custom", render: drawPair },
    read: () => null,
  },
  {
    id: "access.test_install",
    category: "access",
    label: "Test install",
    description:
      "Whether this install is marked a test install: web.test_install in the distribution config, set by hand. Only then can live checks sign in, as a test person (never you, never an agent). Set up test person makes it once, here in your browser.",
    keywords: ["test", "test install", "live checks", "fixture", "gate"],
    scope: "user",
    control: { type: "custom", render: drawTestInstall },
    read: () => null,
  },
  {
    id: "access.test_installs_here",
    category: "access",
    label: "Test installs on this computer",
    description:
      "Test installs on this computer whose launcher announces them and that wait for their test person. Set up test person sets it up from here, in any browser, on your own Allow.",
    keywords: ["test", "test install", "test person", "live checks", "bed"],
    scope: "user",
    control: { type: "custom", render: drawTestInstallsHere },
    read: () => null,
  },
];

const TI = {
  none: (t) =>
    t(
      "set.ui.testInstallsNone",
      "No test install on this computer is waiting for its test person.",
    ),
  one: (t, i) =>
    t("set.ui.testInstallsOne", "{where} (test install {id})", {
      where: i.where,
      id: i.id,
    }),
  setUp: (t) => t("set.ui.testPersonSetUp", "Set up test person"),
  hereSignedIn: () =>
    L(
      "set.ui.testInstallsSignedIn",
      "Only the signed-in person sees the test installs on this computer.",
    ),
  signedIn: () =>
    L(
      "set.ui.testInstallSignedIn",
      "The test install can only be read signed in, or on this machine.",
    ),
};

const statusRow = (row, status, buttons = []) => ({
  kind: "action",
  id: row.id,
  label: row.label,
  help: row.description,
  ...(status ? { status } : {}),
  buttons,
});

async function getOk(path) {
  try {
    const r = await fetch(path, { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export function testInstallsHereHtml(installs, t = (_k, en) => en) {
  if (!installs || !installs.length)
    return `<output class="set-ro" id="set-test-installs" data-count="0">${escHtml(TI.none(t))}</output>`;
  return (
    `<ul class="set-list" id="set-test-installs" data-count="${installs.length}">` +
    installs
      .map(
        (i) =>
          `<li><span>${escHtml(TI.one(t, i))}</span> ` +
          `<button type="button" class="den-btn sm" data-test-install-setup="${escHtml(i.id)}">${escHtml(TI.setUp(t))}</button></li>`,
      )
      .join("") +
    `</ul>`
  );
}

function askTestPerson(ctx, id, button) {
  const run = (headers) =>
    ctx.shell.api(
      "POST",
      "/api/approvals",
      { action: "test_person_setup", args: { id } },
      { headers },
    );
  return (
    ctx.shell.busyAction
      ? ctx.shell.busyAction("ask-allow", run, { button })
      : run({})
  ).then(() => window.dispatchEvent(new CustomEvent("den:approvals-poll")));
}

function drawTestInstallsHere(host, ctx) {
  const load = () =>
    fetch("/api/web/test-installs", { cache: "no-store" })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
      )
      .then((b) => {
        host.innerHTML = testInstallsHereHtml(b.installs || [], L);
        for (const btn of host.querySelectorAll("[data-test-install-setup]"))
          btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-test-install-setup");
            void askTestPerson(ctx, id, btn).catch((e) => {
              host.insertAdjacentHTML(
                "beforeend",
                `<p class="set-note set-warn" role="alert">${escHtml(e.message)}</p>`,
              );
            });
          });
      })
      .catch(() => {
        host.innerHTML = `<output class="set-ro">${escHtml(TI.hereSignedIn())}</output>`;
      });
  load();
  window.addEventListener("den:approval-done", (ev) => {
    if (host.isConnected && ev.detail?.action === "test_person_setup") load();
  });
}

drawTestInstallsHere.shell = async (ctx, row) => {
  const b = await getOk("/api/web/test-installs");
  if (!b) return statusRow(row, TI.hereSignedIn());
  return {
    kind: "list",
    id: row.id,
    label: row.label,
    help: row.description,
    rows: (b.installs || []).map((i) => ({
      title: TI.one(L, i),
      as: "div",
      actions: [{ label: TI.setUp(L), action: `${row.id}|setup|${i.id}` }],
    })),
    empty: TI.none(L),
  };
};

drawTestInstallsHere.act = async (action, ctx, button) => {
  const [, verb, id] = String(action).split("|");
  if (verb === "reload") return true;
  if (verb !== "setup" || !id) return false;
  await askTestPerson(ctx, id, button);
  return false;
};

if (
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function"
)
  window.addEventListener("den:approval-done", (ev) => {
    if (ev.detail?.action !== "test_person_setup") return;
    const el = document.querySelector(
      'dialog.dn[open] [data-dn-row="list"][data-entry="access.test_installs_here"]',
    );
    el?.dispatchEvent(
      new CustomEvent("dn:action", {
        bubbles: true,
        detail: {
          action: "access.test_installs_here|reload",
          row: "access.test_installs_here",
        },
      }),
    );
  });

function testInstallLines(b) {
  const lines = [
    b.testInstall
      ? L("set.ui.testInstallYes", "This is a test install.")
      : L(
          "set.ui.testInstallNo",
          "Not a test install. Live checks can't sign in here. A person marks a test install by hand in the distribution config (web.test_install: true).",
        ),
  ];
  if (b.testInstall)
    lines.push(
      b.ready
        ? L("set.ui.testPersonReady", "The test person is set up.")
        : L("set.ui.testPersonMissing", "The test person isn't set up yet."),
    );
  return lines;
}

function setUpTestPerson(ctx, button) {
  const run = (headers) =>
    ctx.shell.api("POST", "/api/web/fixture-person", {}, { headers });
  return ctx.shell.busyAction
    ? ctx.shell.busyAction("test-person", run, { button })
    : run({});
}

function drawTestInstall(host, ctx) {
  const draw = (b) => {
    const lines = testInstallLines(b);
    host.innerHTML =
      `<output class="set-ro" id="set-test-install" data-test-install="${b.testInstall ? "yes" : "no"}" data-ready="${b.ready ? "yes" : "no"}">${lines.map(escHtml).join(" ")}</output>` +
      (b.testInstall
        ? ` <button type="button" class="den-btn" id="set-test-person">${escHtml(TI.setUp(L))}</button>`
        : "");
    const btn = host.querySelector("#set-test-person");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const r = await setUpTestPerson(ctx, btn);
        if (r?.ok) draw(r);
      } finally {
        btn.disabled = false;
      }
    });
  };
  fetch("/api/web/fixture-person", { cache: "no-store" })
    .then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
    )
    .then(draw)
    .catch(() => {
      host.innerHTML = `<output class="set-ro">${escHtml(TI.signedIn())}</output>`;
    });
}

drawTestInstall.shell = async (ctx, row) => {
  const b = await getOk("/api/web/fixture-person");
  if (!b) return statusRow(row, TI.signedIn());
  return statusRow(
    row,
    testInstallLines(b).join(" "),
    b.testInstall ? [{ label: TI.setUp(L), action: `${row.id}|setup` }] : [],
  );
};

drawTestInstall.act = async (action, ctx, button) => {
  if (action !== "access.test_install|setup") return false;
  let r;
  try {
    r = await setUpTestPerson(ctx, button);
  } catch {
    return false;
  }
  return !!r?.ok;
};

export async function applyKeepRunning(on, { post, askSudo, waitBack }) {
  let r = await post({ on });
  if (r?.needsSudo) {
    if (!(await askSudo(r.needsSudo))) return { state: "refused" };
    r = await post({ on });
  }
  if (!r?.ok) return { state: "failed" };
  if (!r.applied) return { state: "saved", mode: r.mode };
  await waitBack();
  return { state: "applied", mode: r.mode };
}

export function keepTokenLine(s, t) {
  if (!s || !s.configured)
    return {
      state: "missing",
      text: s?.no_store
        ? t("keep.noStore")
        : s && s.mode !== "token"
          ? t("keep.noTokenNotNeeded")
          : t("keep.noToken", { runtime: tokenRuntime(s, t) }),
      ...(s?.no_store || (s && s.mode !== "token") ? {} : { go: true }),
    };
  if (s.cred_keychain) return { state: "cred", text: t("keep.credKeychain") };
  if (s.old)
    return {
      state: "old",
      text: t("keep.tokenOld", { n: s.age_days, runtime: tokenRuntime(s, t) }),
      go: true,
    };
  if (s.set_at) {
    const set = t("keep.tokenSet", { date: localDay(s.set_at) });
    return {
      state: "set",
      text: s.process_local ? `${set} ${t("keep.processLocal")}` : set,
    };
  }
  return { state: "set", text: t("keep.tokenStore", { store: s.store || "" }) };
}

function localDay(iso) {
  return formatTime(iso, { style: "date" }) || String(iso ?? "").slice(0, 10);
}

export function appKeyWhen(iso) {
  return iso ? formatTime(iso) : "";
}

export function accountLine(a, t) {
  if (!a?.configured) return { state: "missing", text: t("acct.none") };
  if (!a.set_at) return { state: "set", text: t("acct.setUnknown") };
  return { state: "set", text: t("acct.set", { date: localDay(a.set_at) }) };
}

export function accountName(a, t, vendor) {
  return (
    a.name ||
    t("acct.default", { vendor: vendor || "", letter: a.letter || a.id })
  );
}

function accountRows(v) {
  return v.runtime !== "den-claude" || v.accounts.length > 1;
}

function renderAccountList(list, t) {
  return (list || [])
    .map((v) => {
      const rows = accountRows(v)
        ? v.accounts
            .map((a, i) => {
              const name = accountName(a, t, v.account || v.name);
              const l = accountLine(a, t);
              const last = i === v.accounts.length - 1;
              return (
                `<div class="set-note" data-acct="${escR(a.id)}" data-acct-state="${l.state}" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">` +
                `<strong>${escR(name)}</strong> <span data-acct-status>${escR(l.text)}${a.first ? ` ${escR(t("acct.first"))}` : ""}</span>` +
                `<input type="password" autocomplete="off" spellcheck="false" data-acct-token aria-label="${escR(t("acct.tokenLabel", { name }))}">` +
                `<button type="button" class="den-btn sm" data-acct-save>${escR(t("acct.tokenSave"))}</button>` +
                `<button type="button" class="den-btn sm" data-acct-up aria-label="${escR(t("acct.up"))}" title="${escR(t("acct.up"))}"${i === 0 ? " disabled" : ""}>↑</button>` +
                `<button type="button" class="den-btn sm" data-acct-down aria-label="${escR(t("acct.down"))}" title="${escR(t("acct.down"))}"${last ? " disabled" : ""}>↓</button>` +
                `</div>`
              );
            })
            .join("")
        : "";
      return (
        `<div data-acct-runtime="${escR(v.runtime)}" style="display:grid;gap:6px">` +
        `<p class="set-note"><strong>${escR(t("acct.title", { vendor: v.account || v.name }))}</strong></p>` +
        rows +
        `<div><button type="button" class="den-btn sm" data-acct-add>${escR(t("acct.add", { vendor: v.account || v.name }))}</button></div>` +
        `<p class="set-note" data-acct-note hidden></p>` +
        `</div>`
      );
    })
    .join("");
}

function wireAccounts(host, ctx, t) {
  const box = host.querySelector("[data-acct-list]");
  if (!box) return;
  const legacyRow = host.querySelector("[data-keep-token-row]");
  const draw = (list) => {
    ctx.data.agent_accounts = list;
    box.innerHTML = renderAccountList(list, t);
    const claude = (list || []).find((v) => v.runtime === "den-claude");
    if (legacyRow)
      legacyRow.style.display = claude && accountRows(claude) ? "none" : "flex";
  };
  draw(ctx.data.agent_accounts || []);
  const post = (url, body, button) =>
    ctx.shell.busyAction(
      "save",
      (headers) => ctx.shell.api("POST", url, body, { headers }),
      { button },
    );
  box.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("button");
    if (!btn || btn.disabled) return;
    const vbox = btn.closest("[data-acct-runtime]");
    if (!vbox) return;
    const runtime = vbox.getAttribute("data-acct-runtime");
    const note = vbox.querySelector("[data-acct-note]");
    note.hidden = true;
    const row = btn.closest("[data-acct]");
    let url = "";
    let body = null;
    if (btn.hasAttribute("data-acct-add")) {
      url = "/api/agents/accounts";
      body = { runtime };
    } else if (row && btn.hasAttribute("data-acct-save")) {
      const input = row.querySelector("[data-acct-token]");
      const token = input.value;
      input.value = "";
      if (!token.trim()) {
        input.focus();
        return;
      }
      url = "/api/agents/accounts/token";
      body = { runtime, account: row.getAttribute("data-acct"), token };
    } else if (
      row &&
      (btn.hasAttribute("data-acct-up") || btn.hasAttribute("data-acct-down"))
    ) {
      const ids = [...vbox.querySelectorAll("[data-acct]")].map((r) =>
        r.getAttribute("data-acct"),
      );
      const i = ids.indexOf(row.getAttribute("data-acct"));
      const j = btn.hasAttribute("data-acct-up") ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      url = "/api/agents/accounts/order";
      body = { runtime, order: ids };
    } else return;
    btn.disabled = true;
    try {
      const r = await post(url, body, btn);
      if (r?.ok) return draw(r.accounts);
      note.textContent =
        keyringNote(r, t) || t("acct.failed", { error: r?.error || "" });
      note.hidden = false;
    } catch (e) {
      note.textContent =
        keyringNote(e, t) ||
        t("acct.failed", {
          error: String(e?.message || ""),
        });
      note.hidden = false;
    }
    btn.disabled = false;
  });
}

function tokenRuntime(s, t) {
  return s?.runtime || t("keep.runtimeAny");
}

export function keepTokenHtml(l, s, t) {
  const html = escR(l.text);
  if (!l.go) return html;
  const docs =
    typeof s?.docs === "string" && /^https:\/\//.test(s.docs)
      ? `<a href="${escR(s.docs)}" target="_blank" rel="noopener noreferrer" data-keep-token-docs>${escR(t("keep.docs"))}</a>`
      : escR(t("keep.docs"));
  const field = `<a href="#" data-keep-token-go>${escR(t("keep.tokenLabel"))}</a>`;
  return html.replace("{docs}", docs).replace("{field}", field);
}

export const SETUP_TOKEN_CMD = "claude setup-token";

function wireTokenField(host, ctx, line, t) {
  const input = host.querySelector("[data-keep-token-input]");
  const save = host.querySelector("[data-keep-token-save]");
  const note = host.querySelector("[data-keep-token-note]");
  host.querySelector("[data-keep-copy]").addEventListener("click", () => {
    void navigator.clipboard?.writeText(SETUP_TOKEN_CMD);
  });
  const noStore = () => {
    note.textContent = t("keep.noStore");
    note.hidden = false;
    input.disabled = true;
    save.disabled = true;
  };
  if (ctx.data.agent_signin?.no_store) noStore();
  const clear = host.querySelector("[data-keep-token-clear]");
  line.addEventListener("click", (e) => {
    const go = e.target?.closest?.("[data-keep-token-go]");
    if (!go) return;
    e.preventDefault();
    const row = host.querySelector("[data-keep-token-row]");
    const to =
      row && row.style.display === "none"
        ? host.querySelector(
            '[data-acct-runtime="den-claude"] [data-acct-token]',
          ) || input
        : input;
    to.scrollIntoView({ block: "center" });
    to.focus();
  });
  const showLine = (signin) => {
    const l = keepTokenLine(signin, t);
    line.dataset.keepToken = l.state;
    line.innerHTML = keepTokenHtml(l, signin, t);
    line.hidden = false;
    clear.hidden = l.state === "missing";
  };
  clear.addEventListener("click", async () => {
    note.hidden = true;
    const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
    const ok = await askConfirm({
      title: t("keep.clearTitle"),
      message: t("keep.clearAsk"),
      okLabel: t("keep.clearOk"),
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await ctx.shell.busyAction(
        "clear-token",
        (headers) =>
          ctx.shell.api("DELETE", "/api/agents/signin-token", undefined, {
            headers,
          }),
        { button: clear },
      );
      if (r?.ok) showLine(r.signin);
    } catch (e) {
      if (e?.code === "no_secrets_store") noStore();
    } finally {
      clear.disabled = false;
    }
  });
  save.addEventListener("click", async () => {
    const token = input.value;
    input.value = "";
    note.hidden = true;
    if (!token.trim()) {
      input.focus();
      return;
    }
    save.disabled = true;
    try {
      const r = await ctx.shell.busyAction(
        "save",
        (headers) =>
          ctx.shell.api(
            "POST",
            "/api/agents/signin-token",
            { token },
            { headers },
          ),
        { button: save },
      );
      if (r?.ok) {
        showLine(r.signin);
      } else if (r?.code === "no_secrets_store") {
        noStore();
        return;
      } else {
        note.textContent =
          keyringNote(r, t) ||
          t("keep.tokenFailed", {
            error: r?.error || "",
          });
        note.hidden = false;
      }
    } catch (e) {
      if (e?.code === "no_secrets_store") {
        noStore();
        return;
      }
      note.textContent =
        keyringNote(e, t) ||
        t("keep.tokenFailed", {
          error: String(e?.message || ""),
        });
      note.hidden = false;
    }
    save.disabled = false;
  });
}

export function renderKeepRunning(host, ctx) {
  const t = (k, v) => ctx.shell.t(k, v);
  const on0 = ctx.data.keep_running_after_logout === true;
  const mode = ctx.data.service_mode;
  const pending = mode && (mode === "always") !== on0;
  const offer = ctx.data.keep_running_unset === true;
  const signLine = keepTokenLine(ctx.data.agent_signin, t);
  host.innerHTML =
    `<div data-keep style="display:grid;gap:8px">` +
    `<label class="set-note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-keep-on${on0 ? " checked" : ""}> ${escR(t("keep.label"))}</label>` +
    `<p class="set-note" data-keep-offer${offer ? "" : " hidden"}>${escR(t("keep.offer"))}</p>` +
    `<p class="set-note" data-keep-warn${on0 ? "" : " hidden"}>${escR(t("keep.warn"))}</p>` +
    `<p class="set-note" data-keep-token="${signLine.state}"${on0 ? "" : " hidden"}>${keepTokenHtml(signLine, ctx.data.agent_signin, t)}</p>` +
    `<div data-keep-signin style="display:grid;gap:6px"${on0 ? "" : " hidden"}>` +
    `<p class="set-note" data-keep-setup style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${escR(t("keep.setup"))} <code>${escR(SETUP_TOKEN_CMD)}</code> <button type="button" class="den-btn sm" data-keep-copy>${escR(t("keep.copy"))}</button></p>` +
    `<label class="set-note" data-keep-token-row style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${escR(t("keep.tokenLabel"))} <input type="password" autocomplete="off" spellcheck="false" data-keep-token-input aria-label="${escR(t("keep.tokenLabel"))}"> <button type="button" class="den-btn sm" data-keep-token-save>${escR(t("keep.tokenSave"))}</button> <button type="button" class="den-btn sm" data-keep-token-clear${signLine.state === "missing" ? " hidden" : ""}>${escR(t("keep.tokenClear"))}</button></label>` +
    `<p class="set-note" data-keep-token-note hidden></p>` +
    `<div data-acct-list style="display:grid;gap:10px"></div>` +
    `</div>` +
    `<div><button type="button" class="den-btn sm" data-keep-apply>${escR(t("keep.apply"))}</button></div>` +
    `<p class="set-note" data-keep-note${pending ? "" : " hidden"}>${escR(pending ? t("keep.pending") : "")}</p>` +
    `</div>`;
  const box = host.querySelector("[data-keep-on]");
  const warn = host.querySelector("[data-keep-warn]");
  const btn = host.querySelector("[data-keep-apply]");
  const note = host.querySelector("[data-keep-note]");
  const say = (msg) => {
    note.hidden = !msg;
    note.textContent = msg || "";
  };
  const token = host.querySelector("[data-keep-token]");
  const signin = host.querySelector("[data-keep-signin]");
  box.addEventListener("change", () => {
    warn.hidden = !box.checked;
    token.hidden = !box.checked;
    signin.hidden = !box.checked;
  });
  wireTokenField(host, ctx, token, t);
  wireAccounts(host, ctx, t);
  btn.addEventListener("click", async () => {
    const on = box.checked;
    btn.disabled = true;
    say("");
    try {
      const r = await applyKeepRunning(on, {
        post: (body) =>
          ctx.shell.busyAction(
            "keep-running",
            (headers) =>
              ctx.shell.api("POST", "/api/keep-running-after-logout", body, {
                headers,
              }),
            {
              button: btn,
              success: (r) =>
                r?.needsSudo
                  ? t("keep.needs")
                  : r?.applied
                    ? t("keep.s")
                    : t("busy.saveS"),
            },
          ),
        askSudo: async (need) =>
          (await import("/page-frame/ui/topbar.js")).askSudo(need),
        waitBack: () => restartDen({ post: false }),
      });
      say(
        r.state === "applied"
          ? t(on ? "keep.onNow" : "keep.offNow")
          : r.state === "saved"
            ? t(mode ? "keep.saved" : "keep.noService")
            : r.state === "refused"
              ? t("keep.refused")
              : t("keep.failed"),
      );
    } finally {
      btn.disabled = false;
    }
  });
}

const restartLabel = () =>
  window.denShell?.t?.("rd.setButton") ?? "Restart Den";

export function drawRestart(host) {
  host.innerHTML = `<button type="button" class="den-btn sm" id="set-restart-den">${escR(restartLabel())}</button>`;
  host
    .querySelector("#set-restart-den")
    .addEventListener("click", restartFrom("settings"));
}

drawRestart.shell = (ctx, row) =>
  statusRow(row, "", [{ label: restartLabel(), action: `${row.id}|restart` }]);

drawRestart.act = async (action, _ctx, button) => {
  if (action !== "server.restart|restart") return false;
  void restartDen({ from: "settings", button });
  return false;
};
