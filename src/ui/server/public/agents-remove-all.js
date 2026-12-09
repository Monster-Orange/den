import { runAction } from "/kit/action.js";
import { showToast } from "/kit/toast.js";

const KEY = "agents:remove-stopped";
const WAIT_MS = 600_000;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function removeEach(items, remove) {
  const removed = [];
  const skipped = [];
  const failed = [];
  for (const item of items)
    try {
      const out = await remove(item);
      removed.push(...out.removed);
      if (out.blockers) skipped.push({ item, blockers: out.blockers });
    } catch (err) {
      failed.push({ item, why: err instanceof Error ? err.message : `${err}` });
    }
  return { removed, skipped, failed };
}

const BLOCKER_WORDS = {
  held_write: "ag.waiting.approval",
  open_ask: "ag.waiting.asked",
};

function leftLines(skipped, failed, t) {
  return [
    ...skipped.map(({ item, blockers }) => ({
      text: `${item.agent}: ${blockers.map((b) => t(BLOCKER_WORDS[b])).join(", ")}`,
      data: { skipped: item.agent, why: blockers.join(" ") },
    })),
    ...failed.map(({ item, why }) => ({
      text: `${item.agent}: ${why}`,
      data: { failed: item.agent },
    })),
  ];
}

export function removeAllButtonHtml(n, t) {
  return n
    ? `<button type="button" class="den-btn sm" data-act="remove-stopped" data-den-action="${KEY}" data-n="${n}">${esc(t("ag.rmAll", { n }))}</button>`
    : "";
}

export async function removeAllStopped({
  rows,
  kept,
  opener,
  remove,
  done,
  t,
}) {
  if (!rows.length) return;
  let out = null;
  await runAction({
    key: KEY,
    button: opener,
    timeoutMs: WAIT_MS,
    run: async () => {
      out = await removeEach(rows, remove);
      await done(out.removed);
    },
  });
  if (!out) return;
  const skipped = [
    ...kept.map((item) => ({ item, blockers: item.removeBlockers })),
    ...out.skipped,
  ];
  const left = skipped.length + out.failed.length;
  if (!left) return;
  showToast({
    id: "agents:left",
    kind: out.failed.length ? "error" : "info",
    ms: 0,
    text: t("ag.stoppedGroup", { n: left }),
    lines: leftLines(skipped, out.failed, t),
  });
}
