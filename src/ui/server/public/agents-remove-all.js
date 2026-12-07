const WORDS = {
  en: {
    "ag.rmAll": "Remove all stopped ({n})",
    "ag.rmAll.t": "Remove {n} stopped agents?",
    "ag.rmAll.t.one": "Remove {n} stopped agent?",
    "ag.rmAll.m": "Running agents stay.",
    "ag.rmAll.ok": "Remove {n}",
    "ag.rmAll.failed": "Some agents were not removed",
  },
  es: {
    "ag.rmAll": "Quitar todos los detenidos ({n})",
    "ag.rmAll.t": "¿Quitar {n} agentes detenidos?",
    "ag.rmAll.t.one": "¿Quitar {n} agente detenido?",
    "ag.rmAll.m": "Los agentes en ejecución se quedan.",
    "ag.rmAll.ok": "Quitar {n}",
    "ag.rmAll.failed": "No se quitaron algunos agentes",
  },
  ja: {
    "ag.rmAll": "停止中をすべて削除 ({n})",
    "ag.rmAll.t": "停止中のエージェント {n} 件を削除しますか？",
    "ag.rmAll.t.one": "停止中のエージェント {n} 件を削除しますか？",
    "ag.rmAll.m": "実行中のエージェントは残ります。",
    "ag.rmAll.ok": "{n} 件を削除",
    "ag.rmAll.failed": "削除できなかったエージェントがあります",
  },
};

const catalogs = globalThis.window?.denMessages;
if (catalogs)
  for (const [lang, words] of Object.entries(WORDS))
    if (catalogs[lang]) Object.assign(catalogs[lang], words);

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
    title: t(n === 1 ? "ag.rmAll.t.one" : "ag.rmAll.t", { n }),
    message: t("ag.rmAll.m"),
    okLabel: t("ag.rmAll.ok", { n }),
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
      title: t("ag.rmAll.failed"),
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
