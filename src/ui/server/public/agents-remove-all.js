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

function leftHtml(skipped, failed, t) {
  const line = (attrs, agent, why) =>
    `<p class="dk-text" ${attrs}>${esc(agent)}: ${esc(why)}</p>`;
  return [
    ...skipped.map(({ item, blockers }) =>
      line(
        `data-skipped="${esc(item.agent)}" data-why="${esc(blockers.join(" "))}"`,
        item.agent,
        blockers.map((b) => t(BLOCKER_WORDS[b])).join(", "),
      ),
    ),
    ...failed.map(({ item, why }) =>
      line(`data-failed="${esc(item.agent)}"`, item.agent, why),
    ),
  ].join("");
}

export function removeAllButtonHtml(n, t) {
  return n
    ? `<button type="button" class="den-btn sm" data-act="remove-stopped" data-n="${n}">${esc(t("ag.rmAll", { n }))}</button>`
    : "";
}

export async function removeAllStopped({
  rows,
  kept,
  opener,
  remove,
  done,
  t,
  askConfirm,
  mountDialog,
  dialogHtml,
}) {
  const n = rows.length;
  if (!n) return;
  let out = null;
  await askConfirm({
    title: t("ag.rmAll", { n }),
    okLabel: t("ag.remove"),
    danger: true,
    opener,
    onAnswer: (yes) =>
      yes
        ? removeEach(rows, remove).then(async (result) => {
            out = result;
            await done(result.removed);
          })
        : undefined,
  });
  if (!out) return;
  const skipped = [
    ...kept.map((item) => ({ item, blockers: item.removeBlockers })),
    ...out.skipped,
  ];
  const left = skipped.length + out.failed.length;
  if (!left) return;
  mountDialog(
    dialogHtml({
      title: t("ag.stoppedGroup", { n: left }),
      body: leftHtml(skipped, out.failed, t),
      actions: [{ label: t("dlg.ok"), value: "ok", kind: "primary" }],
    }),
  );
}
