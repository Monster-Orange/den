import { formatTime } from "/kit/time.js";
import { dismissable } from "/page-kit/ui/popover.js";

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export const gateTime = (iso) => formatTime(iso, { style: "time" });
const hm = gateTime;

export function removedAt(iso, now = Date.now()) {
  const day = formatTime(iso, { style: "date" });
  return day && day === formatTime(now, { style: "date" })
    ? hm(iso)
    : formatTime(iso, { style: "datetime" });
}

export function startHoldWords(s, t) {
  return s.startHold
    ? t("gate.startHold", {
        load: String(s.startHold.load),
        limit: String(s.startHold.limit),
      })
    : "";
}

export function removedWords(r, t) {
  const label = r.label || r.id;
  const images = (r.images ?? []).join(", ");
  return images
    ? t("gate.removed", { n: r.count, label, images })
    : t("gate.removedBare", { n: r.count, label });
}

export function leftoverWords(l, t) {
  return t("gate.leftovers", { n: l.count, cmd: l.cmd, label: l.label });
}

export function startGateChip(o) {
  const { button, t } = o;
  const kind = (k) =>
    t(k === "browser" ? "gate.kind.browser" : "gate.kind.cpu");
  let slots = [];
  let boxes = [];
  let leftovers = [];
  let removed = [];
  let machine = null;
  let pop = null;
  let release = null;
  let timer = 0;

  function chipText() {
    const held = slots.filter((s) => s.granted);
    const waiting = slots.length - held.length;
    const first = held[0];
    if (!first) return "";
    return (
      t("gate.chip", {
        kind: kind(first.kind),
        who: first.who,
        at: hm(first.expectedEnd),
      }) + (waiting ? t("gate.chipWaiting", { n: waiting }) : "")
    );
  }

  function paintChip() {
    const text = chipText();
    button.hidden = !text;
    button.textContent = text;
    button.dataset.over = slots.some((s) => s.overrun) ? "1" : "";
    if (pop) paintPop();
  }

  function lineHtml(s) {
    const when =
      (s.granted
        ? t("gate.holds", { kind: kind(s.kind), at: hm(s.expectedEnd) }) +
          (s.overrun ? " · " + t("gate.over") : "")
        : t("gate.waits", { kind: kind(s.kind), at: hm(s.expectedStart) })) +
      (s.box
        ? " · " + t("gate.onBox", { box: s.box })
        : s.where === "any"
          ? " · " + t("gate.anyBox")
          : s.where
            ? " · " + t("gate.onBox", { box: s.where })
            : "");
    const skips = (s.skips || [])
      .map((x) => t("gate.boxSkip", { box: x.box, reason: x.reason }))
      .join(" · ");
    const pri = s.priority
      ? t(
          s.granted || s.priority.holds
            ? "gate.priority"
            : "gate.priorityWaits",
          { reason: s.priority.reason },
        )
      : "";
    const ylds = (s.yieldedTo ?? [])
      .map((id) => slots.find((x) => x.id === id)?.label ?? id)
      .join(", ");
    const yld = ylds ? t("gate.yielded", { to: ylds }) : "";
    const cls = s.class
      ? t("gate.class", { name: s.class }) +
        (s.window ? " · " + t("gate.window", { window: s.window }) : "")
      : "";
    const hold = !s.loadHold
      ? ""
      : s.loadHold.why === "cores"
        ? t("gate.loadHoldCores", {
            load: String(s.loadHold.load),
            limit: String(s.loadHold.limit),
            perCore: String(s.loadHold.perCore),
            cores: String(s.loadHold.cores),
          })
        : t("gate.loadHold", {
            load: String(s.loadHold.load),
            limit: String(s.loadHold.limit),
          });
    const mem = s.memoryHold?.unavailable
      ? t("gate.memoryUnavailableHold")
      : s.memoryHold
        ? t("gate.memoryHold", {
            free: String(s.memoryHold.free),
            limit: String(s.memoryHold.limit),
          })
        : "";
    const sw = s.swapHold?.unavailable
      ? s.memoryHold?.unavailable
        ? ""
        : t("gate.memoryUnavailableHold")
      : s.swapHold
        ? t("gate.swapHold", {
            used: String(s.swapHold.usedGb),
            limit: String(s.swapHold.limitGb),
          })
        : "";
    return (
      '<li class="gate-li" data-gate-id="' +
      esc(s.id) +
      '"><div class="gate-who">' +
      esc(s.who) +
      ' · <span class="mono">' +
      esc(s.label) +
      '</span></div><div class="gate-when">' +
      esc(when) +
      "</div>" +
      (pri ? '<div class="gate-pri">' + esc(pri) + "</div>" : "") +
      (skips ? '<div class="gate-pri">' + esc(skips) + "</div>" : "") +
      (yld ? '<div class="gate-pri">' + esc(yld) + "</div>" : "") +
      (cls ? '<div class="gate-pri">' + esc(cls) + "</div>" : "") +
      (hold
        ? '<div class="gate-pri" data-gate-load-hold>' + esc(hold) + "</div>"
        : "") +
      (s.startHold
        ? '<div class="gate-pri" data-gate-start-hold>' +
          esc(startHoldWords(s, t)) +
          "</div>"
        : "") +
      (mem
        ? '<div class="gate-pri" data-gate-memory-hold>' + esc(mem) + "</div>"
        : "") +
      (sw
        ? '<div class="gate-pri" data-gate-swap-hold>' + esc(sw) + "</div>"
        : "") +
      (s.padded && s.expected
        ? '<div class="gate-pri" data-gate-padded>' +
          esc(
            t("gate.padded", {
              est: s.estimate?.minutes ?? "?",
              usual: s.expected.minutes,
            }),
          ) +
          "</div>"
        : "") +
      '<button type="button" class="den-btn sm" data-gate-end>' +
      esc(t("gate.end")) +
      "</button></li>"
    );
  }

  function machineHtml(m) {
    if (!m) return "";
    const gb = (b) => String(Math.round(b / 1024 ** 3));
    const rows = [];
    if (m.notMeasured) rows.push(esc(t("gate.memoryNotMeasured")));
    else if (m.unavailable) rows.push(esc(t("gate.memoryUnavailable")));
    if (typeof m.freeMemory === "number")
      rows.push(esc(t("gate.freeMemory", { free: String(m.freeMemory) })));
    if (typeof m.swapUsedGb === "number")
      rows.push(esc(t("gate.swapUsed", { used: String(m.swapUsedGb) })));
    if (Array.isArray(m.vms) && (m.vms.length || m.notCounted?.length)) {
      const vars = {
        promised: gb(m.promisedBytes),
        limit: gb(m.ramBytes * (m.share ?? 1)),
      };
      rows.push(
        m.over
          ? "<span data-gate-vms-over>⚠ " +
              esc(t("gate.vmsOver", vars)) +
              "</span>"
          : esc(t("gate.vms", vars)),
      );
      for (const v of m.vms)
        rows.push(
          '<span class="mono">' +
            esc(v.name) +
            "</span> · " +
            esc(gb(v.memBytes)) +
            " GB · " +
            esc(String(v.cpus)) +
            " cpu",
        );
      for (const n of m.notCounted ?? [])
        rows.push(esc(t("gate.vmsNotCounted", { runtime: n })));
    }
    return rows.length
      ? '<div class="gate-pri" data-gate-machine>' +
          rows.join("<br>") +
          "</div>"
      : "";
  }

  function boxHtml(b) {
    const text =
      b.state === "off"
        ? t("gate.boxOff", { box: b.name })
        : b.state === "window"
          ? t("gate.boxClosed", {
              box: b.name,
              time: b.opensAt ? gateTime(b.opensAt) : b.opens || "",
            })
          : b.state === "held" ||
              b.state === "unreachable" ||
              b.state === "low" ||
              b.state === "unknown"
            ? t(
                b.state === "held"
                  ? "gate.boxHeld"
                  : b.state === "low"
                    ? "gate.boxLow"
                    : b.state === "unknown"
                      ? "gate.boxMemUnknown"
                      : "gate.boxDown",
                { box: b.name, reason: b.reason || "" },
              )
            : t("gate.boxSlots", { box: b.name, held: b.held, n: b.slots });
    return (
      '<li class="gate-box" data-gate-box="' +
      esc(b.name) +
      '">' +
      esc(text) +
      "</li>"
    );
  }

  function paintPop() {
    pop.innerHTML =
      '<h2 class="gate-h" id="gate-pop-h">' +
      esc(t("gate.popH")) +
      "</h2>" +
      (slots.length
        ? '<ul class="gate-ul">' + slots.map(lineHtml).join("") + "</ul>"
        : '<p class="gate-none">' + esc(t("gate.none")) + "</p>") +
      (boxes.length
        ? '<h3 class="gate-h">' +
          esc(t("gate.boxesH")) +
          '</h3><ul class="gate-ul">' +
          boxes.map(boxHtml).join("") +
          "</ul>"
        : "") +
      (leftovers.length
        ? '<h3 class="gate-h">' +
          esc(t("gate.leftoversH")) +
          '</h3><ul class="gate-ul" data-gate-leftovers>' +
          leftovers
            .map(
              (l) =>
                '<li class="gate-box">' +
                esc(hm(l.at) + " · " + leftoverWords(l, t)) +
                "</li>",
            )
            .join("") +
          "</ul>"
        : "") +
      (removed.length
        ? '<h3 class="gate-h">' +
          esc(t("gate.removedH")) +
          '</h3><ul class="gate-ul" data-gate-removed>' +
          removed
            .map(
              (r) =>
                '<li class="gate-box">' +
                esc(removedAt(r.at) + " · " + removedWords(r, t)) +
                "</li>",
            )
            .join("") +
          "</ul>"
        : "") +
      machineHtml(machine);
  }

  async function endIt(li, btn) {
    const s = slots.find((x) => x.id === li.dataset.gateId);
    if (!s) return;
    const sure = await o.confirm({
      title: t("gate.endT"),
      message: t("gate.endQ", { label: s.label }),
      okLabel: t("gate.endGo"),
      danger: true,
    });
    if (!sure) return;
    await o.busyAction(
      "gate-end",
      (headers) =>
        o.api("POST", "/api/gate-slots/end", { id: s.id }, { headers }),
      { button: btn, vars: { name: s.label } },
    );
    await refresh();
  }

  function close(refocus) {
    if (!pop) return;
    release?.();
    release = null;
    pop.remove();
    pop = null;
    button.setAttribute("aria-expanded", "false");
    if (refocus) button.focus();
  }

  function open() {
    pop = document.createElement("div");
    pop.className = "den-pop gate-pop";
    pop.id = "ag-gate-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-labelledby", "gate-pop-h");
    paintPop();
    const r = button.getBoundingClientRect();
    pop.style.top = `${Math.round(r.bottom + 6)}px`;
    pop.style.left = `${Math.round(Math.max(16, Math.min(r.left, window.innerWidth - 16 - Math.min(420, window.innerWidth - 32))))}px`;
    document.body.append(pop);
    button.setAttribute("aria-expanded", "true");
    pop.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-gate-end]");
      const li = btn?.closest(".gate-li");
      if (li) void endIt(li, btn);
    });
    release = dismissable(pop, { opener: button, close });
    pop.querySelector("button")?.focus();
  }

  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => (pop ? close(true) : open()));

  async function refresh() {
    clearTimeout(timer);
    try {
      const r = await fetch("/api/gate-slots", {
        headers: { accept: "json" },
      });
      if (r.ok) {
        const before = JSON.stringify(slots);
        const body = await r.json();
        slots = body.slots ?? [];
        boxes = body.boxes ?? [];
        leftovers = body.leftovers ?? [];
        removed = body.removed ?? [];
        machine = body.machine ?? null;
        paintChip();
        if (JSON.stringify(slots) !== before) o.onChange?.();
      }
    } catch {
      /* empty */
    }
    timer = setTimeout(refresh, document.hidden ? 60_000 : 15_000);
  }
  void refresh();

  return {
    refresh,
    tagFor(actor) {
      const s = slots.find((x) => x.actor && x.actor === actor);
      if (!s) return "";
      return t(s.granted ? "gate.rowHolds" : "gate.rowWaits", {
        kind: kind(s.kind),
      });
    },
  };
}
