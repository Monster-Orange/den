import { playAlertSound } from "/alert-sounds.js";
import { pushOff, pushOn, pushSubscription, pushSupported } from "/alerts.js";
import { formatTime, formatTitle } from "/kit/time.js";
import { qrSvg } from "/page-kit/ui/qr.js";
import { L, escHtml, seg, shortTime } from "./settings-common.js";

export function bellRows() {
  const BELL_ROWS = [
    [
      "waiting",
      "Agent is waiting for you",
      "An agent is waiting for you, or asked you a question, and can't go on.",
    ],
    [
      "finished",
      "Agent finished its turn",
      "An agent stopped and is idle. Off by default.",
    ],
    [
      "hub",
      "Replies and comments in Hub",
      "Someone answered a comment on something you made.",
    ],
    ["pr", "Pull requests", "A pull request needs a look or changed state."],
    ["release", "Releases and checks", "A release shipped, or a check failed."],
    [
      "pick",
      "Projects need your pick",
      "Den can't tell which Hub project fits a project.",
    ],
    ["shared", "Shared with you", "An agent shared a doc or mock with you."],
  ];
  const on = (ctx, k) => {
    const v = ctx.data.bell_kinds?.[k];
    return typeof v === "boolean" ? v : k !== "finished";
  };
  return [
    ...BELL_ROWS.map(([k, label, description]) => ({
      id: `notifications.${k}`,
      category: "notifications",
      label,
      description,
      keywords: ["notifications", "bell", "badge", "kinds", k],
      scope: "user",
      control: {
        type: "toggle",
        ...(k === "waiting"
          ? {
              notice: (ctx) =>
                on(ctx, "waiting")
                  ? ""
                  : L(
                      "set.notifications.waiting.warn",
                      "While this is off, agents waiting for you won't show here or on the badge.",
                    ),
            }
          : {}),
      },
      keys: ["bell_kinds"],
      read: (ctx) => on(ctx, k),
      write: (v, ctx) => ctx.post({ bell_kinds: { [k]: v === true } }),
    })),
    ...alertRows(),
    {
      id: "notifications.fold_days",
      category: "notifications",
      label: "Fold items older than",
      description:
        "Older items move under \u201cOlder than N days\u201d. Nothing is deleted.",
      keywords: ["notifications", "bell", "fold", "older", "days"],
      scope: "user",
      control: seg(
        [3, 7, 14, 30].map((n) => ({ value: String(n), label: `${n} days` })),
      ),
      keys: ["bell_fold_days"],
      read: (ctx) => String(ctx.data.bell_fold_days ?? 7),
      write: (v, ctx) => ctx.post({ bell_fold_days: Number(v) }),
    },
    {
      id: "notifications.dialog_minutes",
      category: "notifications",
      label: "Stuck on a dialog after, in minutes",
      description:
        "An agent stopped on a choice only you can make, with no turn for this long, shows in the bell.",
      keywords: ["notifications", "bell", "stuck", "dialog", "prompt"],
      scope: "user",
      control: { type: "number", min: 1, max: 1440 },
      keys: ["bell_dialog_minutes"],
      read: (ctx) => ctx.data.bell_dialog_minutes ?? 5,
      write: (v, ctx) => ctx.post({ bell_dialog_minutes: Number(v) }),
    },
  ];
}

const notifyApi = () =>
  typeof window !== "undefined" && typeof window.Notification === "function"
    ? window.Notification
    : null;

function alertRows() {
  return [
    {
      id: "notifications.desktop",
      category: "notifications",
      label: "Desktop alerts",
      description:
        "When an agent needs you (a permission, a question, an Allow), this browser shows a notification, even while __DEN_TITLE__ is in the background. Click it to open the agent. The browser asks once.",
      keywords: ["notifications", "alerts", "desktop", "browser", "push"],
      scope: "user",
      control: {
        type: "toggle",
        notice: () => {
          const N = notifyApi();
          if (!N)
            return L(
              "set.notifications.desktop.none",
              "This browser can't show notifications here. On iPhone, add __DEN_TITLE__ to your Home Screen first, then open it from there. The bell and the tab count still work.",
            );
          return N.permission === "denied"
            ? L(
                "set.notifications.desktop.blocked",
                "This browser blocks notifications from this page. Allow them in its site settings, then turn this on. The bell and the tab count still work.",
              )
            : "";
        },
      },
      keys: ["alerts.desktop"],
      read: (ctx) =>
        ctx.data.alerts?.desktop !== false &&
        notifyApi()?.permission === "granted",
      write: async (v, ctx) => {
        const N = notifyApi();
        if (v === true && N && N.permission === "default")
          await N.requestPermission();
        return ctx.post({ alerts: { desktop: v === true } });
      },
    },
    {
      id: "notifications.alert_finished",
      category: "notifications",
      label: "Also tell me when an agent finishes",
      description:
        "A notification when an agent finishes a turn and you are not looking at it. Off by default. An agent you muted never alerts.",
      keywords: ["notifications", "alerts", "finished", "done", "turn"],
      scope: "user",
      shown: () => !!notifyApi(),
      control: { type: "toggle" },
      keys: ["alerts.finished"],
      read: (ctx) => ctx.data.alerts?.finished === true,
      write: (v, ctx) => ctx.post({ alerts: { finished: v === true } }),
    },
    {
      id: "notifications.alert_sound",
      category: "notifications",
      label: "Sounds",
      description:
        "A short sound with each desktop alert, one for \u201cneeds you\u201d and a softer one for \u201cfinished\u201d. Plays only while a __DEN_TITLE__ tab is open; a closed tab or a phone uses its own alert sound.",
      keywords: ["notifications", "alerts", "sound", "chime", "audio"],
      scope: "user",
      control: { type: "custom", render: drawSounds },
      keys: ["alerts.sound"],
      read: (ctx) => ctx.data.alerts?.sound === true,
      write: (v, ctx) => ctx.post({ alerts: { sound: v === true } }),
    },
    {
      id: "notifications.tab_count",
      category: "notifications",
      label: "Count in the tab",
      description:
        "Show the number of agents that need you in the tab title and on the tab icon (not the bell's count). Zero shows nothing.",
      keywords: ["notifications", "tab", "title", "icon", "count", "badge"],
      scope: "user",
      control: { type: "toggle" },
      keys: ["alerts.tab_count"],
      read: (ctx) => ctx.data.alerts?.tab_count !== false,
      write: (v, ctx) => ctx.post({ alerts: { tab_count: v === true } }),
    },
    {
      id: "notifications.phone",
      category: "notifications",
      label: "Alerts on this device by push",
      description:
        "Open __DEN_TITLE__ on your phone and turn this on there: when an agent needs you, the phone shows it, even with __DEN_TITLE__ closed. Here it works with every tab closed. Each device turns it on for itself.",
      keywords: [
        "notifications",
        "alerts",
        "phone",
        "push",
        "mobile",
        "iphone",
      ],
      scope: "user",
      shown: () => !!notifyApi(),
      control: { type: "custom", render: drawPush },
      keys: ["alerts.phone"],
      read: (ctx) => ctx.data.alerts?.phone !== false,
      write: (v, ctx) => ctx.post({ alerts: { phone: v === true } }),
    },
    {
      id: "notifications.push_devices",
      category: "notifications",
      label: "Devices that get push",
      description:
        "Each device that turned on push. Send a test alert to check that your phone gets it: each device says whether its push service took it. Forget one you no longer use.",
      keywords: [
        "notifications",
        "alerts",
        "phone",
        "push",
        "devices",
        "test",
        "iphone",
      ],
      scope: "user",
      control: { type: "custom", render: drawPushDevices },
      read: () => null,
    },
    ...[
      [
        "quiet_from",
        "Quiet hours start",
        "From this time, no alerts outside the bell until quiet hours end. The bell still has everything. In your time zone.",
      ],
      [
        "quiet_to",
        "Quiet hours end",
        "Alerts outside the bell start again at this time.",
      ],
    ].map(([k, label, description]) => ({
      id: `notifications.${k}`,
      category: "notifications",
      label,
      description,
      keywords: ["notifications", "alerts", "quiet", "hours", "night"],
      scope: "user",
      control: {
        type: "select",
        options: () => [
          { value: "", label: L("set.notifications.quiet.off", "Off") },
          ...Array.from({ length: 24 }, (_, h) => {
            const t = `${String(h).padStart(2, "0")}:00`;
            return { value: t, label: t };
          }),
        ],
        notice: (ctx) => {
          const a = ctx.data.alerts ?? {};
          return k === "quiet_from" && !a.quiet_from !== !a.quiet_to
            ? L(
                "set.notifications.quiet.half",
                "Quiet hours need a start and an end.",
              )
            : "";
        },
      },
      keys: [`alerts.${k}`],
      read: (ctx) => ctx.data.alerts?.[k] ?? "",
      write: (v, ctx) => ctx.post({ alerts: { [k]: v || null } }),
    })),
    {
      id: "notifications.push_timeout",
      category: "alerts-server",
      label: "Push wait",
      description:
        "How long __DEN_TITLE__ waits for a push service to take one alert for a device. After this, that alert is left; the next one tries again. __DEN_CLI__ config alerts.push_timeout_seconds=30",
      keywords: ["notifications", "alerts", "push", "timeout", "wait"],
      scope: "user",
      keys: ["alerts.push_timeout_seconds"],
      control: { type: "number", min: 1, max: 3600, step: 1, unit: "s" },
      read: (ctx) => ctx.data.alerts?.push_timeout_seconds ?? 30,
      write: (v, ctx) => ctx.post({ alerts: { push_timeout_seconds: v } }),
    },
    {
      id: "notifications.push_ttl",
      category: "alerts-server",
      label: "Push kept for",
      description:
        "How long a push service keeps an alert for a device that is off or offline, in seconds. 86400 is a day; 0 drops it unless the device is on now. __DEN_CLI__ config alerts.push_ttl_seconds=86400",
      keywords: ["notifications", "alerts", "push", "ttl", "offline", "keep"],
      scope: "user",
      keys: ["alerts.push_ttl_seconds"],
      control: { type: "number", min: 0, max: 2419200, step: 1, unit: "s" },
      read: (ctx) => ctx.data.alerts?.push_ttl_seconds ?? 86400,
      write: (v, ctx) => ctx.post({ alerts: { push_ttl_seconds: v } }),
    },
    {
      id: "notifications.tab_first",
      category: "alerts-server",
      label: "Open tab first",
      description:
        "When a __DEN_TITLE__ tab is open and in front on a device that also gets push, the tab shows the alert and the push to that device is skipped. If the tab hasn't shown it within this many seconds, the push goes. __DEN_CLI__ config alerts.tab_first_seconds=3",
      keywords: ["notifications", "alerts", "push", "tab", "double", "wait"],
      scope: "user",
      keys: ["alerts.tab_first_seconds"],
      control: { type: "number", min: 1, max: 10, step: 1, unit: "s" },
      read: (ctx) => ctx.data.alerts?.tab_first_seconds ?? 3,
      write: (v, ctx) => ctx.post({ alerts: { tab_first_seconds: v } }),
    },
    {
      id: "notifications.max_streams",
      category: "alerts-server",
      label: "Open tabs that get alerts",
      description:
        "How many open __DEN_TITLE__ tabs of yours get alerts at once. Past this, the oldest stops getting them until it is reloaded. __DEN_CLI__ config alerts.max_streams=20",
      keywords: ["notifications", "alerts", "tabs", "limit", "streams"],
      scope: "user",
      keys: ["alerts.max_streams"],
      control: { type: "number", min: 1, max: 200, step: 1 },
      read: (ctx) => ctx.data.alerts?.max_streams ?? 20,
      write: (v, ctx) => ctx.post({ alerts: { max_streams: v } }),
    },
  ];
}

function soundsShell(ctx, row) {
  return [
    {
      kind: "toggle",
      instant: true,
      id: row.id,
      label: row.label,
      help: row.description,
      checked: ctx.data.alerts?.sound === true,
    },
    {
      kind: "action",
      id: `${row.id}|try`,
      label: L("set.notifications.alert_sound.try", "Try them"),
      buttons: ["needs", "finished"].map((k) => ({
        label: L(
          `set.notifications.alert_sound.${k}`,
          k === "needs" ? "\u25b6 Needs you" : "\u25b6 Finished",
        ),
        action: `${row.id}|play|${k}`,
      })),
    },
  ];
}

function soundsAct(action) {
  const [, verb, which] = String(action).split("|");
  if (verb === "play") playAlertSound(window, which);
  return false;
}

const PUSH_WHY = {
  unsupported: () =>
    L(
      "set.notifications.phone.none",
      "This browser can't get push. On an iPhone, add __DEN_TITLE__ to the Home Screen (Share, then Add to Home Screen) and open it from there.",
    ),
  denied: () =>
    L(
      "set.notifications.desktop.denied",
      "This browser blocks notifications from this page. Allow them in its site settings, then turn this on.",
    ),
  failed: () =>
    L("set.notifications.phone.failed", "Couldn't turn on push here."),
};

async function pushShell(ctx, row) {
  const ok = pushSupported();
  const sub = ok ? await pushSubscription().catch(() => null) : null;
  return {
    kind: "toggle",
    instant: true,
    id: `${row.id}|on`,
    label: row.label,
    help: ok ? row.description : `${row.description} ${PUSH_WHY.unsupported()}`,
    checked: !!sub && ctx.data.alerts?.phone !== false,
    readOnly: !ok,
  };
}

function busyPost(ctx, button, name, path, body) {
  const run = (headers) => ctx.shell.api("POST", path, body, { headers });
  return ctx.shell.busyAction
    ? ctx.shell.busyAction(name, run, { button, toastFast: false })
    : run({});
}

async function pushAct(action, ctx, el, value) {
  if (String(action).split("|")[1] !== "on") return false;
  const api = (m, p, b) => ctx.shell.api(m, p, b);
  const send = (path, body) => busyPost(ctx, el, "save", path, body);
  let got = "ok";
  try {
    if (value) got = await pushOn(api, send);
    else await pushOff(send);
  } catch {
    got = "failed";
  }
  if (got !== "ok") throw new Error(PUSH_WHY[got]?.() ?? PUSH_WHY.failed());
  if (value) await ctx.post({ alerts: { phone: true } });
  window.dispatchEvent(new CustomEvent("den:push-devices"));
  return true;
}

let pushTests = null;

const pushOutcome = (d) =>
  d.reached
    ? L("set.notifications.test.reached", "Sent: its push service took it.")
    : d.gone
      ? L(
          "set.notifications.test.gone",
          "Gone: this device no longer takes push, so it was removed.",
        )
      : d.status === 404 || d.status === 410
        ? L(
            "set.notifications.test.unknown",
            "Not sent: {service} no longer knows this device ({status}). Turn push off and on again on the phone, or Forget it.",
            { service: pushServiceName(d.service), status: d.status },
          )
        : d.status
          ? L(
              "set.notifications.test.refused",
              "Not sent: its push service answered {status}.",
              { status: d.status },
            )
          : L(
              "set.notifications.test.noAnswer",
              "Not sent: no answer from its push service in time (Push wait).",
            );

async function pushDevicesShell(ctx, row) {
  const r = await ctx.shell.api("GET", "/api/alerts/devices").catch(() => null);
  const devices = Array.isArray(r?.devices) ? r.devices : [];
  const mine = await thisDeviceId();
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      empty: L(
        "set.notifications.devices.none",
        "No device gets push yet. Open __DEN_TITLE__ on your phone (Pair a device, under Access, signs it in), then turn on Alerts on this device by push there.",
      ),
      rows: devices.map((d) => {
        const test = pushTests?.get(d.id);
        return {
          title: [d.device, pushServiceName(d.service)]
            .filter(Boolean)
            .join(" \u00b7 "),
          reason: escHtml([
            d.id === mine
              ? L("set.notifications.devices.this", "(this device)")
              : "",
            L("set.notifications.devices.added", "Added {t}", {
              t: shortTime(d.at),
            }),
          ]
            .filter(Boolean)
            .join(" \u00b7 ")),
          extra: test
            ? `<p class="${test.reached ? "set-note" : "set-warn"} set-push-result" role="status">${escHtml(pushOutcome(test))}</p>`
            : "",
          actions: [
            {
              label: L("set.notifications.devices.forget", "Forget"),
              action: `${row.id}|forget|${d.id}`,
            },
          ],
        };
      }),
    },
    {
      kind: "action",
      id: `${row.id}|test`,
      label: L("set.notifications.devices.check", "Check delivery"),
      buttons: [
        {
          label: L("set.notifications.devices.test", "Send a test alert"),
          action: `${row.id}|test`,
          disabled: devices.length === 0,
        },
      ],
    },
  ];
}

async function pushDevicesAct(action, ctx, el) {
  const [, verb, id] = String(action).split("|");
  if (verb === "test") {
    const r = await busyPost(ctx, el, "push-test", "/api/alerts/test", {});
    if (Array.isArray(r?.devices))
      pushTests = new Map(r.devices.map((d) => [d.id, d]));
    return true;
  }
  if (verb === "forget" && id) {
    pushTests?.delete(id);
    await busyPost(ctx, el, "push-forget", "/api/alerts/forget", { id });
    return true;
  }
  return false;
}

drawSounds.shell = soundsShell;
drawSounds.act = soundsAct;
drawPush.shell = pushShell;
drawPush.act = pushAct;
drawPushDevices.shell = pushDevicesShell;
drawPushDevices.act = pushDevicesAct;

function drawSounds(host, ctx, io) {
  const on = ctx.data.alerts?.sound === true;
  host.innerHTML =
    `<input type="checkbox" class="set-check" id="set-alert-sound" aria-labelledby="l-notifications-alert_sound"${on ? " checked" : ""}>` +
    `<span class="set-sound-try">` +
    `<button type="button" class="den-btn sm" data-sound="needs">${escHtml(L("set.notifications.alert_sound.needs", "\u25b6 Needs you"))}</button> ` +
    `<button type="button" class="den-btn sm" data-sound="finished">${escHtml(L("set.notifications.alert_sound.finished", "\u25b6 Finished"))}</button>` +
    `</span>`;
  host
    .querySelector("input")
    .addEventListener("change", (e) => void io.save(e.target.checked));
  for (const b of host.querySelectorAll("button[data-sound]"))
    b.addEventListener("click", () => playAlertSound(window, b.dataset.sound));
}

function drawPush(host, ctx, io) {
  const api = (m, p, b) => ctx.shell.api(m, p, b);
  const send = (path, body) => {
    const run = (headers) => ctx.shell.api("POST", path, body, { headers });
    if (!ctx.shell.busyAction) return run({}).catch(() => null);
    const button = host.querySelector("input") || undefined;
    return ctx.shell.busyAction("save", run, { button, toastFast: false });
  };
  const draw = (on, note) => {
    host.innerHTML =
      `<input type="checkbox" class="set-check" id="set-phone-push" aria-labelledby="l-notifications-phone"${on ? " checked" : ""}>` +
      (note ? `<p class="set-warn" role="status">${escHtml(note)}</p>` : "");
    host
      .querySelector("input")
      .addEventListener("change", (e) => void flip(e.target.checked));
  };
  const why = {
    unsupported: () =>
      L(
        "set.notifications.phone.none",
        "This browser can't get push. On an iPhone, add __DEN_TITLE__ to the Home Screen (Share, then Add to Home Screen) and open it from there.",
      ),
    denied: () =>
      L(
        "set.notifications.desktop.denied",
        "This browser blocks notifications from this page. Allow them in its site settings, then turn this on.",
      ),
    failed: () =>
      L("set.notifications.phone.failed", "Couldn't turn on push here."),
  };
  const flip = async (on) => {
    let got = "ok";
    try {
      if (on) got = await pushOn(api, send);
      else await pushOff(send);
    } catch {
      got = "failed";
    }
    if (got === "ok" && on) await io.save(true);
    if (got === "ok" && typeof window !== "undefined")
      window.dispatchEvent(new CustomEvent("den:push-devices"));
    const now = !!(await pushSubscription());
    draw(now, got === "ok" ? "" : why[got]());
  };
  draw(false, pushSupported() ? "" : why.unsupported());
  void pushSubscription().then((s) => {
    if (s && ctx.data.alerts?.phone !== false) draw(true, "");
  });
}

const pushServiceName = (svc) =>
  ({
    apple: () => L("set.notifications.svc.apple", "Apple push"),
    google: () => L("set.notifications.svc.google", "Google push"),
    mozilla: () => L("set.notifications.svc.mozilla", "Firefox push"),
    microsoft: () => L("set.notifications.svc.microsoft", "Microsoft push"),
  })[svc]?.() ?? L("set.notifications.svc.other", "Other push service");

async function thisDeviceId() {
  try {
    const sub = await pushSubscription();
    if (!sub?.endpoint || !globalThis.crypto?.subtle) return "";
    const d = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(sub.endpoint),
    );
    return [...new Uint8Array(d)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 16);
  } catch {
    return "";
  }
}

export function drawPushDevices(host, ctx) {
  let result = null;
  const busy = (name, path, body, { button }) => {
    const run = (headers) => ctx.shell.api("POST", path, body, { headers });
    return ctx.shell.busyAction
      ? ctx.shell.busyAction(name, run, { button, toastFast: false })
      : run({}).catch(() => null);
  };
  const outcome = (d) =>
    d.reached
      ? L("set.notifications.test.reached", "Sent: its push service took it.")
      : d.gone
        ? L(
            "set.notifications.test.gone",
            "Gone: this device no longer takes push, so it was removed.",
          )
        : d.status
          ? L(
              "set.notifications.test.refused",
              "Not sent: its push service answered {status}.",
              { status: d.status },
            )
          : L(
              "set.notifications.test.noAnswer",
              "Not sent: no answer from its push service in time (Push wait).",
            );
  const draw = (devices, mine) => {
    const rows = devices
      .map((d) => {
        const what = [d.device, pushServiceName(d.service)]
          .filter(Boolean)
          .join(" \u00b7 ");
        const r = result?.get(d.id);
        return (
          `<li class="set-push-device" data-device="${escHtml(d.id)}" data-service="${escHtml(d.service ?? "")}"${d.id === mine ? " data-this" : ""}>` +
          `<span><b>${escHtml(what)}</b>` +
          (d.id === mine
            ? ` <span class="set-note">${escHtml(L("set.notifications.devices.this", "(this device)"))}</span>`
            : "") +
          `<br><span class="set-note">${escHtml(L("set.notifications.devices.added", "Added {t}", { t: shortTime(d.at) }))}</span>` +
          (r
            ? `<br><span class="${r.reached ? "set-note" : "set-warn"}" data-test-result role="status">${escHtml(outcome(r))}</span>`
            : "") +
          `</span> <button type="button" class="den-btn" data-forget="${escHtml(d.id)}">${escHtml(L("set.notifications.devices.forget", "Forget"))}</button></li>`
        );
      })
      .join("");
    const gone = result
      ? [...result.values()].filter(
          (r) => r.gone && !devices.some((d) => d.id === r.id),
        )
      : [];
    host.innerHTML =
      (devices.length
        ? `<ul id="set-push-devices" style="list-style:none;margin:0 0 8px;padding:0;display:grid;gap:8px">${rows}</ul>`
        : `<p class="set-note" id="set-push-none">${escHtml(L("set.notifications.devices.none", "No device gets push yet. Open __DEN_TITLE__ on your phone (Pair a device, under Access, signs it in), then turn on Alerts on this device by push there."))}</p>`) +
      gone
        .map(
          (r) =>
            `<p class="set-warn" data-test-result role="status">${escHtml([r.device, pushServiceName(r.service)].filter(Boolean).join(" \u00b7 "))}: ${escHtml(outcome(r))}</p>`,
        )
        .join("") +
      `<button type="button" class="den-btn" id="set-push-test"${devices.length ? "" : " disabled"}>${escHtml(L("set.notifications.devices.test", "Send a test alert"))}</button>`;
    host.querySelector("#set-push-test")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      void busy("push-test", "/api/alerts/test", {}, { button: btn })
        .then((r) => {
          if (r && Array.isArray(r.devices))
            result = new Map(r.devices.map((d) => [d.id, d]));
        })
        .finally(() => void load());
    });
    host.querySelectorAll("[data-forget]").forEach((btn) =>
      btn.addEventListener("click", () => {
        btn.disabled = true;
        result?.delete(btn.dataset.forget);
        void busy(
          "push-forget",
          "/api/alerts/forget",
          { id: btn.dataset.forget },
          { button: btn },
        ).finally(() => void load());
      }),
    );
  };
  const load = async () => {
    let devices = [];
    try {
      const r = await ctx.shell.api("GET", "/api/alerts/devices");
      devices = Array.isArray(r?.devices) ? r.devices : [];
    } catch {
      devices = [];
    }
    if (host.isConnected !== false) draw(devices, await thisDeviceId());
  };
  const changed = () =>
    host.isConnected === false
      ? window.removeEventListener("den:push-devices", changed)
      : void load();
  if (typeof window !== "undefined")
    window.addEventListener("den:push-devices", changed);
  void load();
}

export function seenAgo(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 90) return L("set.ui.justNow", "just now");
  if (s < 5400)
    return L("set.ui.minAgo", "{n} min ago", { n: Math.round(s / 60) });
  if (s < 129600)
    return L("set.ui.hAgo", "{n} h ago", { n: Math.round(s / 3600) });
  return L("set.ui.dAgo", "{n} d ago", { n: Math.round(s / 86400) });
}

export function deviceWords(name, tr = L) {
  const s = String(name ?? "").trim();
  if (!s || s === "Unknown browser")
    return tr("set.ui.unknownBrowser", "Unknown browser");
  const any = /^A browser on (.+)$/.exec(s);
  if (any) return tr("set.ui.aBrowserOn", "A browser on {os}", { os: any[1] });
  const on = /^(.+?) on (.+)$/.exec(s);
  if (on)
    return tr("set.ui.deviceOn", "{browser} on {os}", {
      browser: on[1],
      os: on[2],
    });
  return s;
}

export function deviceLine(d, now = Date.now()) {
  const how =
    d.via === "github"
      ? d.login
        ? L("set.ui.viaGithubAs", "signed in with GitHub (@{login})", {
            login: d.login,
          })
        : L("set.ui.viaGithub", "signed in with GitHub")
      : d.via === "code"
        ? L("set.ui.viaCode", "approved with a code")
        : d.via === "claim"
          ? L("set.ui.viaClaim", "claimed with a setup link")
          : d.via === "agent-view"
            ? L("set.ui.viaAgentView", "{agent}'s read-only view", {
                agent: d.agent || "",
              })
            : L("set.ui.viaLink", "signed in with a one-time link");
  const name = deviceWords(d.name);
  const from = d.client || d.host;
  return {
    title: name,
    current: !!d.current,
    tip: [
      d.createdAt
        ? L("set.ui.created", "created {ago}", {
            ago: formatTitle(d.createdAt),
          })
        : "",
      d.lastSeenAt
        ? L("set.ui.lastSeen", "last seen {ago}", {
            ago: formatTitle(d.lastSeenAt),
          })
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    detail: [
      how,
      L("set.ui.created", "created {ago}", { ago: seenAgo(d.createdAt, now) }),
      from ? L("set.ui.fromAt", "from {from} ({name})", { from, name }) : "",
      L("set.ui.lastSeen", "last seen {ago}", {
        ago: seenAgo(d.lastSeenAt, now),
      }),
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

const W = {
  ownerIs: () => L("set.ui.ownerIs", "Owner:"),
  unlink: () => L("set.ui.unlink", "Unlink"),
  noOwner: () => L("set.ui.noOwner", "This Den has no owner identity yet."),
  noClient: (key) =>
    L(
      "set.ui.noClient",
      "Linking needs a GitHub App client id, and none is configured: set {key} in config/local/user.yml, then restart the server.", // words-ok: moved word for word into the catalog (0.4.45)
      { key },
    ),
  ownerSignedIn: () =>
    L("set.ui.ownerSignedIn", "The owner can only be shown signed in."),
  noDevices: () =>
    L(
      "set.ui.noDevices",
      "No linked devices. A browser that signs in with GitHub, is approved with a code, or opens a one-time link appears here.",
    ),
  devicesSignedIn: () =>
    L("set.ui.devicesSignedIn", "The devices can only be listed signed in."),
  waitingSignedIn: () =>
    L(
      "set.ui.waitingSignedIn",
      "Waiting devices can only be listed signed in, or on this machine.",
    ),
  noPairHost: (cmd) =>
    L(
      "set.ui.noPairHost",
      "No edge hostname routes to __DEN_TITLE__, so there is no address another device could open. Add one to the config's edge block (edge.aliases for a VPN name), then use the button below: it starts the edge, or applies the change to the one running. {cmd}",
      { cmd },
    ),
  pairSignedIn: () => L("set.ui.pairSignedIn", "Pairing works only signed in."),
  edgeStart: () => L("set.ui.edgeStart", "Start the edge"),
  edgeApply: () => L("set.ui.edgeApply", "Apply"),
};

const signInButton = (ctx) => ({
  label: ctx.shell.t("shell.signin.btn"),
  href:
    "/signin?next=" +
    encodeURIComponent(location.pathname + location.search + location.hash),
});

const statusRow = (row, status, buttons = []) => ({
  kind: "action",
  id: row.id,
  label: row.label,
  help: row.description,
  ...(status ? { status } : {}),
  buttons,
});

async function getJson(path, needOk) {
  try {
    const r = await fetch(path, { cache: "no-store" });
    if (needOk && !r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

const ROW_STYLE =
  "display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%;padding:6px 0;border-top:1px solid var(--border)";
const CODE_STYLE =
  "font:22px/1.4 var(--mono);letter-spacing:0.12em;padding:6px 12px;border:1px solid var(--border);border-radius:var(--radius-button);background:var(--sunken)";

export function drawOwner(host, ctx) {
  const api = (m, p, b) => ctx.shell.api(m, p, b);
  let timer = null;
  const draw = (o) => {
    clearTimeout(timer);
    if (o.owner) {
      host.innerHTML =
        `<output class="set-ro" id="set-owner">${escHtml(W.ownerIs())} <b>@${escHtml(o.owner.login)}</b> <span class="set-note">(${escHtml(o.owner.id)})</span></output> ` +
        `<button type="button" class="den-btn" id="set-owner-unlink">${escHtml(W.unlink())}</button>`;
      const unlink = host.querySelector("#set-owner-unlink");
      unlink.addEventListener("click", () => {
        ownerUnlink(ctx, unlink)
          .then(load)
          .catch((e) => fail(e.message));
      });
      return;
    }
    host.innerHTML =
      `<output class="set-ro" id="set-owner">${escHtml(W.noOwner())}</output> ` +
      (o.clientId
        ? `<button type="button" class="den-btn primary" id="set-owner-link">${escHtml(L("set.ui.linkGithub", "Link your GitHub account"))}</button>`
        : `<span class="set-note" id="set-owner-noclient" style="flex-basis:100%">${W.noClient("<code>web.github_client_id</code>")}</span>`) +
      '<div id="set-owner-flow" style="flex-basis:100%" aria-live="polite"></div>';
    host.querySelector("#set-owner-link")?.addEventListener("click", startLink);
  };
  const fail = (text) => {
    const box = host.querySelector("#set-owner-flow");
    if (box)
      box.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(text)}</span>`;
    const b = host.querySelector("#set-owner-link");
    if (b) b.disabled = false;
  };
  const poll = (id) =>
    fetch(`/api/web/owner/link/${encodeURIComponent(id)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((b) => {
        if (b.state === "pending") {
          timer = setTimeout(() => poll(id), 1500);
          return;
        }
        if (b.state === "ok") return load();
        fail(b.error || L("set.ui.linkFailed", "Linking failed. Try again."));
      })
      .catch(
        () =>
          fail(L("set.ui.noAnswer", "The server didn't answer. Try again.")), // words-ok: moved word for word into the catalog (0.4.45)
      );
  function startLink() {
    const b = host.querySelector("#set-owner-link");
    startOwnerLink(api, b)
      .then((f) => {
        if (b) b.disabled = true;
        const box = host.querySelector("#set-owner-flow");
        const url = f.verificationUri || "https://github.com/login/device";
        box.innerHTML =
          `<p class="set-note" style="margin:8px 0">${L(
            "set.ui.enterCode",
            "Enter this code at {link} and approve the app. It asks for no permissions.",
            {
              link: `<a href="${escHtml(url)}" target="_blank" rel="noopener noreferrer">${escHtml(url.replace(/^https:\/\//, ""))}</a>`,
            },
          )}</p>` +
          `<span id="set-owner-code" style="${CODE_STYLE}">${escHtml(f.userCode)}</span> ` +
          `<a class="den-btn" href="${escHtml(url)}" target="_blank" rel="noopener noreferrer">${escHtml(L("set.ui.openGithub", "Open GitHub"))}</a>` +
          `<p class="set-note" style="margin:8px 0 0">${escHtml(L("set.ui.waitingGithub", "Waiting for GitHub…"))}</p>`;
        timer = setTimeout(() => poll(f.id), 1500);
      })
      .catch((e) => fail(e.message));
  }
  function load() {
    fetch("/api/web/owner", { cache: "no-store" })
      .then((r) => r.json())
      .then(draw)
      .catch(() => {
        host.innerHTML = `<output class="set-ro">${escHtml(W.ownerSignedIn())}</output>`;
      });
  }
  load();
}

const holdOf = (button) =>
  globalThis.window?.denShell?.holdDots?.(button) ?? (async () => {});

const ownerUnlink = (ctx, button) => {
  const release = holdOf(button);
  return ctx.shell.api("POST", "/api/web/owner/unlink", {}).finally(release);
};

drawOwner.shell = async (ctx, row) => {
  const o = await getJson("/api/web/owner");
  if (!o) return statusRow(row, W.ownerSignedIn());
  if (o.owner)
    return statusRow(row, `${W.ownerIs()} @${o.owner.login} (${o.owner.id})`, [
      { label: W.unlink(), action: `${row.id}|unlink` },
    ]);
  if (o.clientId) return ownerLinkRow(row, ctx);
  return statusRow(row, `${W.noOwner()} ${W.noClient("web.github_client_id")}`);
};

let ownerFlow = null;

const startOwnerLink = (api, button) => {
  const release = holdOf(button);
  return api("POST", "/api/web/owner/link", {}).finally(release);
};

function ownerLinkRow(row, ctx) {
  if (ownerFlow?.code)
    return statusRow(
      row,
      `${L(
        "set.ui.enterCode",
        "Enter this code at {link} and approve the app. It asks for no permissions.",
        { link: ownerFlow.url.replace(/^https:\/\//, "") },
      )} ${ownerFlow.code}`,
      [
        {
          label: L("set.ui.openGithub", "Open GitHub"),
          href: ownerFlow.url,
          attrs: { target: "_blank", rel: "noopener noreferrer" },
        },
      ],
    );
  return statusRow(
    row,
    ownerFlow?.failed
      ? `${W.noOwner()} ${L("set.ui.linkFailed", "Linking failed. Try again.")}`
      : W.noOwner(),
    [
      {
        label: ctx.shell.t("set.ui.linkGithub"),
        action: `${row.id}|link`,
        primary: true,
      },
    ],
  );
}

function ownerRedraw() {
  globalThis.document?.querySelector?.("dialog.dn[open]")?.dispatchEvent(
    new CustomEvent("dn:action", {
      bubbles: true,
      detail: { action: "access.owner|refresh" },
    }),
  );
}

function ownerPoll(id) {
  setTimeout(async () => {
    const b = await getJson(`/api/web/owner/link/${encodeURIComponent(id)}`);
    if (b?.state === "pending") return ownerPoll(id);
    ownerFlow = b?.state === "ok" ? null : { failed: true };
    ownerRedraw();
  }, 1500);
}

async function ownerLink(ctx, button) {
  try {
    const f = await startOwnerLink((m, p, b) => ctx.shell.api(m, p, b), button);
    ownerFlow = {
      code: f.userCode,
      url: f.verificationUri || "https://github.com/login/device",
    };
    if (f.id) ownerPoll(f.id);
  } catch {
    ownerFlow = { failed: true };
  }
  return true;
}

drawOwner.act = async (action, ctx, button) => {
  if (action === "access.owner|refresh") return true;
  if (action === "access.owner|link") return ownerLink(ctx, button);
  if (action !== "access.owner|unlink") return false;
  await ownerUnlink(ctx, button);
  return true;
};

export function drawDevices(host, ctx) {
  const load = () =>
    fetch("/api/web/sessions", { cache: "no-store" })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
      )
      .then((b) => {
        const list = b.sessions || [];
        if (!list.length) {
          host.innerHTML = `<output class="set-ro" id="set-devices">${escHtml(W.noDevices())}</output>`;
          return;
        }
        const now = Date.now();
        host.innerHTML =
          '<div id="set-devices" style="width:100%">' +
          list
            .map((d) => {
              const l = deviceLine(d, now);
              return (
                `<div class="set-device" data-id="${escHtml(d.id)}" style="${ROW_STYLE}">` +
                `<div style="flex:1 1 220px;min-width:0"><div>${escHtml(l.title)}` +
                (l.current
                  ? ` <b class="set-this-device" style="font-weight:600">· ${escHtml(L("set.ui.thisDevice", "This device"))}</b>`
                  : "") +
                `</div>` +
                `<div class="set-note" style="overflow-wrap:anywhere"${l.tip ? ` title="${escHtml(l.tip)}"` : ""}>${escHtml(l.detail)}</div></div>` +
                `<button type="button" class="den-btn" data-revoke="${escHtml(d.id)}">${escHtml(L("set.ui.revoke", "Revoke"))}</button></div>`
              );
            })
            .join("") +
          "</div>" +
          `<div data-signout-box style="margin-top:10px"><button type="button" class="den-btn" data-signout-all>${escHtml(L("set.ui.signOutAll", "Sign out everywhere"))}</button></div>`;
        const box = host.querySelector("[data-signout-box]");
        const idle = box.innerHTML;
        box.addEventListener("click", (e) => {
          const b = e.target.closest?.("button");
          if (!b) return;
          if (b.hasAttribute("data-signout-all")) {
            box.innerHTML =
              `<div data-signout-ask role="group" aria-label="${escHtml(L("set.ui.signOutAll", "Sign out everywhere"))}" style="display:grid;gap:8px">` +
              `<p class="set-note" style="margin:0">${escHtml(L("set.ui.signOutAllB", "This signs out every browser and phone, including this one. Each signs in again the usual way."))}</p>` +
              `<label class="set-note" style="display:flex;gap:6px;align-items:flex-start"><input type="checkbox" data-signout-rotate> ${escHtml(L("set.ui.signOutRotate", "Also replace the sign-in secret. Running agents stop until they are restarted."))}</label>` +
              `<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="den-btn" data-signout-yes>${escHtml(L("set.ui.signOutAll", "Sign out everywhere"))}</button><button type="button" class="den-btn" data-signout-no>${escHtml(L("set.ui.cancel", "Cancel"))}</button></div></div>`;
            box.querySelector("[data-signout-no]")?.focus();
            return;
          }
          if (b.hasAttribute("data-signout-no")) {
            box.innerHTML = idle;
            box.querySelector("[data-signout-all]")?.focus();
            return;
          }
          if (b.hasAttribute("data-signout-yes")) {
            const rotate = !!box.querySelector("[data-signout-rotate]")
              ?.checked;
            ctx.shell
              .busyAction(
                "sign-out-all",
                (headers) =>
                  ctx.shell.api(
                    "POST",
                    "/api/web/logout",
                    rotate ? { rotate: true } : {},
                    { headers },
                  ),
                { button: b },
              )
              .then((r) => {
                if (r !== undefined) location.reload();
              });
          }
        });
        host.querySelectorAll("[data-revoke]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const release =
              window.denShell?.holdDots?.(btn) ?? (async () => {});
            ctx.shell
              .api("POST", "/api/web/logout", { id: btn.dataset.revoke })
              .then(load)
              .catch(() => {})
              .finally(release);
          }),
        );
      })
      .catch(() => {
        host.innerHTML = `<output class="set-ro">${escHtml(W.devicesSignedIn())}</output>`;
      });
  load();
}

drawDevices.shell = async (ctx, row) => {
  const b = await getJson("/api/web/sessions", true);
  if (!b) return statusRow(row, W.devicesSignedIn(), [signInButton(ctx)]);
  const list = b.sessions || [];
  if (!list.length) return statusRow(row, W.noDevices());
  const now = Date.now();
  const signOut = L("set.ui.signOutAll", "Sign out everywhere");
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      rows: list.map((d) => {
        const l = deviceLine(d, now);
        return {
          title: l.title,
          ...(l.current
            ? {
                badges: [escHtml(L("set.ui.thisDevice", "This device"))],
              }
            : {}),
          reason: escHtml(l.detail),
          attrs: { "data-id": d.id },
          actions: [
            {
              label: L("set.ui.revoke", "Revoke"),
              action: `${row.id}|revoke|${d.id}`,
            },
          ],
        };
      }),
    },
    {
      kind: "form",
      id: `${row.id}|signout`,
      action: "",
      attrs: { "data-den-act": row.id },
      label: signOut,
      help: L(
        "set.ui.signOutAllB",
        "This signs out every browser and phone, including this one. Each signs in again the usual way.",
      ),
      rows: [
        {
          kind: "toggle",
          id: `${row.id}|rotate`,
          name: "rotate",
          label: L(
            "set.ui.signOutRotate",
            "Also replace the sign-in secret. Running agents stop until they are restarted.",
          ),
          checked: false,
        },
      ],
      submit: signOut,
      danger: true,
    },
  ];
};

const fieldOf = (f, name) => f?.elements?.namedItem?.(name) ?? null;
const formOf = (el) => el?.closest?.("form") ?? null;
const submitOf = (f, el) => f?.querySelector?.('button[type="submit"]') ?? el;
const splitAct = (action) => {
  const [, verb, ...rest] = String(action ?? "").split("|");
  return { verb, item: rest.join("|") };
};

drawDevices.act = async (action, ctx, el) => {
  const { verb, item } = splitAct(action);
  if (verb === "revoke" && item) {
    await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api("POST", "/api/web/logout", { id: item }, { headers }),
      { button: el },
    );
    return true;
  }
  if (verb !== "submit") return false;
  const f = formOf(el);
  const rotate = !!fieldOf(f, "rotate")?.checked;
  if (!(await (await import("./sign-out-confirm.js")).askSignOutAll(rotate))) return false;
  const r = await ctx.shell.busyAction(
    "sign-out-all",
    (headers) =>
      ctx.shell.api("POST", "/api/web/logout", rotate ? { rotate: true } : {}, {
        headers,
      }),
    { button: submitOf(f, el) },
  );
  if (r !== undefined) globalThis.location?.reload?.();
  return false;
};

function clockOf(iso) {
  return formatTime(iso, { style: "time" });
}

export function waitingLine(w, now = Date.now()) {
  return {
    title: deviceWords(w.device),
    tip: w.createdAt
      ? L("set.ui.asked", "asked {ago}", { ago: formatTitle(w.createdAt) })
      : "",
    detail: [
      w.client,
      L("set.ui.asked", "asked {ago}", { ago: seenAgo(w.createdAt, now) }),
      w.fromLogin
        ? L("set.ui.fromLogin", "from the web login run at {time}", {
            time: clockOf(w.fromLogin),
          })
        : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export function typedPairCode(v) {
  return String(v ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
}

export function pairCodeReady(v) {
  return typedPairCode(v).length === 6;
}

export function approveRefusal(e) {
  const code = e && e.code;
  if (code === "approve_not_agent" || code === "fixture_cannot_approve")
    return L(
      "set.access.approveNotAgent",
      "Only a person approves a device, from their own signed-in browser.",
    );
  if (code === "approve_needs_browser" || code === "signin_to_approve")
    return L(
      "set.access.approveNeedsBrowser",
      "Approving a device needs a signed-in browser. Sign in again on this page, then approve it.",
    );
  if (code === "wrong" || code === "malformed")
    return L(
      "set.access.wrongCode",
      "That code doesn't match the one on that computer's screen. Check it and type it again.",
    );
  if (code === "rate_limited")
    return L(
      "set.access.tooManyTries",
      "Too many tries. Wait a minute and try again.",
    );
  if (code === "ended" || code === "expired" || code === "unknown")
    return L(
      "set.access.ended",
      "That request ended or expired. Nothing was allowed.",
    );
  return String((e && e.message) || e);
}

export function drawWaiting(host, ctx) {
  let timer = null;
  let shown = "";
  let first = true;
  const load = () => {
    clearTimeout(timer);
    if (!host.isConnected && timer !== null) return;
    fetch("/api/web/waiting", { cache: "no-store" })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
      )
      .then((b) => {
        const now = Date.now();
        const list = (b.waiting || []).filter(
          (w) =>
            w &&
            typeof w.ref === "string" &&
            !(w.expiresAt && Date.parse(w.expiresAt) <= now),
        );
        const refs = list.map((w) => w.ref).join(",");
        timer = setTimeout(load, 5000);
        if (refs === shown && list.length) {
          list.forEach((w) => {
            const el = host.querySelector(
              `.set-waiting[data-ref="${CSS.escape(w.ref)}"] .set-note`,
            );
            if (el) el.textContent = waitingLine(w, now).detail;
          });
          return;
        }
        const typed = {};
        host.querySelectorAll("input[data-code-for]").forEach((i) => {
          typed[i.dataset.codeFor] = i.value;
        });
        const focused =
          document.activeElement && document.activeElement.dataset
            ? document.activeElement.dataset.codeFor
            : undefined;
        shown = refs;
        host.innerHTML = list.length
          ? '<div id="set-waiting" style="width:100%">' +
            list
              .map((w, i) => {
                const l = waitingLine(w, now);
                const ref = escHtml(w.ref);
                const id = `set-waiting-code-${i}`;
                return (
                  `<div class="set-waiting" data-ref="${ref}" style="${ROW_STYLE}">` +
                  `<div style="flex:1 1 220px;min-width:0"><div>${escHtml(l.title)}</div>` +
                  `<div class="set-note" style="overflow-wrap:anywhere"${l.tip ? ` title="${escHtml(l.tip)}"` : ""}>${escHtml(l.detail)}</div></div>` +
                  `<label for="${id}" class="set-note">${escHtml(L("set.ui.codeLabel", "Code on its screen"))}</label>` +
                  `<input id="${id}" class="mono" data-code-for="${ref}" autocomplete="off" spellcheck="false" autocapitalize="characters" maxlength="12" placeholder="K7Q-42M" style="width:10ch">` +
                  `<button type="button" class="den-btn primary" data-approve="${ref}" disabled>${escHtml(L("set.ui.approve", "Approve"))}</button>` +
                  `<button type="button" class="den-btn" data-deny="${ref}">${escHtml(L("set.ui.deny", "Deny"))}</button></div>`
                );
              })
              .join("") +
            '</div><div id="set-waiting-out" style="flex-basis:100%" aria-live="polite"></div>'
          : `<output class="set-ro" id="set-waiting">${escHtml(L("set.ui.noWaiting", "No computers are waiting. A signed-out page on another computer shows a code; it appears here to approve."))}</output>`;
        const act = (btn, path, body) => {
          btn.disabled = true;
          const release = window.denShell?.holdDots?.(btn) ?? (async () => {});
          ctx.shell
            .api("POST", path, body)
            .then(async () => {
              await release();
              shown = "";
              load();
            })
            .catch(async (e) => {
              await release();
              btn.disabled = false;
              const out = host.querySelector("#set-waiting-out");
              if (out)
                out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(approveRefusal(e))}</span>`;
              if (e && (e.code === "ended" || e.code === "expired")) {
                shown = "";
                load();
              }
            });
        };
        host.querySelectorAll("input[data-code-for]").forEach((input) => {
          const ref = input.dataset.codeFor;
          const go = host.querySelector(`[data-approve="${CSS.escape(ref)}"]`);
          const sync = () => {
            go.disabled = !pairCodeReady(input.value);
          };
          if (typed[ref] !== undefined) input.value = typed[ref];
          sync();
          input.addEventListener("input", sync);
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !go.disabled) {
              e.preventDefault();
              go.click();
            }
          });
          go.addEventListener("click", () =>
            act(go, "/api/web/approve", {
              ref,
              code: typedPairCode(input.value),
            }),
          );
          if (focused === ref) input.focus();
        });
        if (first && list.length && !focused) {
          host.querySelector("input[data-code-for]")?.focus();
          first = false;
        }
        host
          .querySelectorAll("[data-deny]")
          .forEach((b) =>
            b.addEventListener("click", () =>
              act(b, "/api/web/deny", { ref: b.dataset.deny }),
            ),
          );
      })
      .catch(() => {
        shown = "";
        host.innerHTML = `<output class="set-ro">${escHtml(W.waitingSignedIn())}</output>`;
      });
  };
  load();
}

drawWaiting.shell = async (ctx, row) => {
  const b = await getJson("/api/web/waiting", true);
  if (!b) return statusRow(row, W.waitingSignedIn(), [signInButton(ctx)]);
  const now = Date.now();
  const list = (b.waiting || []).filter(
    (w) =>
      w &&
      typeof w.ref === "string" &&
      !(w.expiresAt && Date.parse(w.expiresAt) <= now),
  );
  if (!list.length)
    return statusRow(
      row,
      L(
        "set.ui.noWaiting",
        "No computers are waiting. A signed-out page on another computer shows a code; it appears here to approve.",
      ),
    );
  const lines = list.map((w) => [w, waitingLine(w, now)]);
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      rows: lines.map(([w, l]) => ({
        title: l.title,
        reason: escHtml(l.detail),
        attrs: { "data-ref": w.ref },
        actions: [
          {
            label: L("set.ui.deny", "Deny"),
            action: `${row.id}|deny|${w.ref}`,
          },
        ],
      })),
    },
    ...lines.map(([w, l], i) => ({
      kind: "form",
      id: `${row.id}|approve|${i}`,
      action: "",
      attrs: { "data-den-act": row.id },
      hidden: { ref: w.ref },
      label: l.title,
      rows: [
        {
          kind: "text",
          id: `${row.id}|code|${i}`,
          name: "code",
          label: L("set.ui.codeLabel", "Code on its screen"),
          placeholder: "K7Q-42M",
          maxLength: 12,
          mono: true,
          required: true,
          autofocus: i === 0,
        },
      ],
      submit: L("set.ui.approve", "Approve"),
    })),
  ];
};

drawWaiting.act = async (action, ctx, el) => {
  const { verb, item } = splitAct(action);
  const f = verb === "submit" ? formOf(el) : null;
  const ref = verb === "deny" ? item : String(fieldOf(f, "ref")?.value ?? "");
  if (!ref || (verb !== "deny" && verb !== "submit")) return false;
  const code = typedPairCode(fieldOf(f, "code")?.value);
  if (verb === "submit" && !pairCodeReady(code))
    throw new Error(approveRefusal({ code: "malformed" }));
  try {
    await ctx.shell.busyAction(
      verb === "deny" ? "decide-deny" : "decide-allow",
      (headers) =>
        ctx.shell.api(
          "POST",
          verb === "deny" ? "/api/web/deny" : "/api/web/approve",
          verb === "deny" ? { ref } : { ref, code },
          { headers },
        ),
      { button: verb === "deny" ? el : submitOf(f, el), quietFail: true },
    );
  } catch (e) {
    throw new Error(approveRefusal(e));
  }
  return true;
};

export function drawPair(host, ctx) {
  let timer = null;
  fetch("/api/web/pair", { cache: "no-store" })
    .then((r) => r.json())
    .then((b) => {
      const hosts = b.hosts || [];
      if (!hosts.length) {
        host.innerHTML = `<output class="set-ro" id="set-pair">${W.noPairHost(
          "<code>__DEN_CLI__ edge up</code>",
        )}</output>`;
        drawEdgeUp(host, ctx);
        return;
      }
      host.innerHTML =
        `<select id="set-pair-host" aria-label="${escHtml(L("set.ui.edgeHost", "Edge hostname"))}">` +
        hosts
          .map((h) => `<option value="${escHtml(h)}">${escHtml(h)}</option>`)
          .join("") +
        "</select> " +
        `<button type="button" class="den-btn primary" id="set-pair-go">${escHtml(L("set.access.pair", "Pair a device"))}</button>` +
        '<div id="set-pair-out" style="flex-basis:100%" aria-live="polite"></div>';
      const out = host.querySelector("#set-pair-out");
      const go = () => {
        clearTimeout(timer);
        const release =
          window.denShell?.holdDots?.(host.querySelector("#set-pair-go")) ??
          (async () => {});
        ctx.shell
          .api("POST", "/api/web/pair", {
            host: host.querySelector("#set-pair-host").value,
          })
          .then((p) => {
            out.innerHTML =
              `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;margin-top:8px">` +
              `<div id="set-pair-qr" style="line-height:0">${qrSvg(p.url, { scale: 4, margin: 4 })}</div>` +
              `<div style="flex:1 1 220px;min-width:0"><p class="set-note" style="margin:0 0 8px">${escHtml(L("set.ui.pairScan", "Scan it with the other device, or open the link there. It works once, until it expires (below), and signs that browser in for good."))}</p>` +
              `<a id="set-pair-link" href="${escHtml(p.url)}" style="font:12px var(--mono);overflow-wrap:anywhere">${escHtml(p.url)}</a>` +
              `<p class="set-note" id="set-pair-left" style="margin:8px 0 0"></p></div></div>`;
            const until = Date.parse(p.expiresAt);
            const left = out.querySelector("#set-pair-left");
            const tick = () => {
              const s = Math.max(0, Math.round((until - Date.now()) / 1000));
              left.textContent = s
                ? L("set.ui.expiresIn", "Expires in {s} s.", { s })
                : L(
                    "set.ui.pairExpired",
                    "This link expired. Pair again for a new one.",
                  );
              if (s) timer = setTimeout(tick, 1000);
            };
            tick();
          })
          .catch((e) => {
            out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
          })
          .finally(release);
      };
      host.querySelector("#set-pair-go").addEventListener("click", go);
    })
    .catch(() => {
      host.innerHTML = `<output class="set-ro">${escHtml(W.pairSignedIn())}</output>`;
    });
}

let edgeDone = null;

let pairDone = null;

drawPair.shell = async (ctx, row) => {
  const b = await getJson("/api/web/pair");
  if (!b) return statusRow(row, W.pairSignedIn());
  if ((b.hosts || []).length) return pairRows(row, b.hosts);
  const done = edgeDone;
  edgeDone = null;
  const edge = await getJson("/api/edge", true);
  const apply = !!edge?.up || (done && done.kind !== "current");
  return statusRow(
    row,
    [W.noPairHost("__DEN_CLI__ edge up"), done ? edgeUpText(done) : ""]
      .filter(Boolean)
      .join(" "),
    [
      {
        label: apply ? W.edgeApply() : W.edgeStart(),
        action: `${row.id}|edge-up`,
      },
    ],
  );
};

function pairRows(row, hosts) {
  const done = pairDone;
  pairDone = null;
  const out = [
    {
      kind: "form",
      id: `${row.id}|form`,
      action: "",
      attrs: { "data-den-act": row.id },
      label: row.label,
      help: row.description,
      rows: [
        {
          kind: "picker",
          id: `${row.id}|host`,
          name: "host",
          label: L("set.ui.edgeHost", "Edge hostname"),
          style: "select",
          options: hosts.map((h) => ({ value: h, label: h })),
          value: done?.host && hosts.includes(done.host) ? done.host : hosts[0],
        },
      ],
      submit: L("set.access.pair", "Pair a device"),
    },
  ];
  if (done?.url) {
    const s = Math.max(
      0,
      Math.round((Date.parse(done.expiresAt) - Date.now()) / 1000),
    );
    out.push({
      kind: "note",
      id: `${row.id}|link`,
      html:
        `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">` +
        `<div id="set-pair-qr" style="line-height:0">${qrSvg(done.url, { scale: 4, margin: 4 })}</div>` +
        `<div style="flex:1 1 220px;min-width:0"><p class="dn-k-h">${escHtml(L("set.ui.pairScan", "Scan it with the other device, or open the link there. It works once, until it expires (below), and signs that browser in for good."))}</p>` +
        `<a id="set-pair-link" href="${escHtml(done.url)}" style="font:12px var(--mono);overflow-wrap:anywhere">${escHtml(done.url)}</a>` +
        `<p class="dn-k-h" id="set-pair-left">${escHtml(
          s
            ? L("set.ui.expiresIn", "Expires in {s} s.", { s })
            : L(
                "set.ui.pairExpired",
                "This link expired. Pair again for a new one.",
              ),
        )}</p></div></div>`,
    });
  }
  return out;
}

drawPair.act = async (action, ctx, button) => {
  if (action === "access.pair|submit") {
    const f = formOf(button);
    const host = String(fieldOf(f, "host")?.value ?? "");
    const p = await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api("POST", "/api/web/pair", { host }, { headers }),
      { button: submitOf(f, button), toastFast: false },
    );
    pairDone = p?.url ? { ...p, host } : null;
    return true;
  }
  if (action !== "access.pair|edge-up") return false;
  let r;
  try {
    r = await edgeUp(ctx, button);
  } catch {
    return false;
  }
  if (!r?.outcome) return false;
  edgeDone = r.outcome;
  return true;
};

function edgeUpText(o) {
  if (o?.kind === "started") return L("set.ui.edgeStarted", "Edge started");
  if (o?.kind === "current")
    return L("set.ui.edgeCurrent", "Edge up to date, nothing restarted");
  const why = (o?.changes || [])
    .map((c) => `${c.field}: ${c.old} → ${c.new}`)
    .join(", ");
  return L(
    "set.ui.edgeRecreated",
    "Edge recreated because {why}; it was unreachable for about {s} s",
    {
      why: why || L("set.ui.edgeWhy", "its settings changed"),
      s: o?.downSeconds ?? 1,
    },
  );
}

function drawEdgeUp(host, ctx) {
  const box = document.createElement("div");
  box.style.cssText = "flex-basis:100%;margin-top:8px";
  box.innerHTML =
    `<button type="button" class="den-btn sm" id="set-edge-up">${escHtml(W.edgeStart())}</button>` +
    '<p class="set-note" id="set-edge-up-out" aria-live="polite" hidden></p>';
  host.appendChild(box);
  const btn = box.querySelector("#set-edge-up");
  const out = box.querySelector("#set-edge-up-out");
  fetch("/api/edge", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => {
      if (b?.up) btn.textContent = W.edgeApply();
    })
    .catch(() => {});
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    out.hidden = true;
    try {
      const r = await edgeUp(ctx, btn);
      if (r?.outcome) {
        out.textContent = edgeUpText(r.outcome);
        out.hidden = false;
        if (r.outcome.kind !== "current") btn.textContent = W.edgeApply();
      }
    } finally {
      btn.disabled = false;
    }
  });
}

function edgeUp(ctx, button) {
  return ctx.shell.busyAction(
    "edge-up",
    (headers) => ctx.shell.api("POST", "/api/edge/up", {}, { headers }),
    { button, success: (r) => edgeUpText(r?.outcome) },
  );
}
