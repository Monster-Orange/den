const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function removeEach(items, remove) {
  const removed = [];
  const failed = [];
  for (const item of items)
    try {
      removed.push(...(await remove(item)));
    } catch (err) {
      failed.push({ item, why: err instanceof Error ? err.message : `${err}` });
    }
  return { removed, failed };
}

export function removeAllButtonHtml(n, t) {
  return n
    ? `<button type="button" class="den-btn sm" data-act="remove-stopped" data-n="${n}">${esc(t("ag.rmAll", { n }))}</button>`
    : "";
}

export async function removeAllStopped({
  rows,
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
  if (!out?.failed.length) return;
  mountDialog(
    dialogHtml({
      title: t("v.i_b_failed"),
      body: out.failed
        .map(
          ({ item, why }) =>
            `<p class="dk-text" data-failed="${esc(item.agent)}">${esc(item.agent)}: ${esc(why)}</p>`,
        )
        .join(""),
      actions: [{ label: t("dlg.ok"), value: "ok", kind: "primary" }],
    }),
  );
}
