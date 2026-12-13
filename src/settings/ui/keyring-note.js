const STORES = { doppler: "Doppler", "1password": "1Password" };

export function keyringNote(e, t) {
  const data = e?.data ?? e;
  if (data?.code !== "keyring_unavailable" && e?.code !== "keyring_unavailable")
    return "";
  return t("keep.keyring", {
    store: STORES[data?.provider] || t("keep.keyring.store"),
  });
}

export function gapNote(gaps, t) {
  return (gaps || [])
    .map((g) =>
      g.what === "gh"
        ? t("keep.gap.gh")
        : t("keep.gap.store", {
            store: STORES[g.what] || t("keep.keyring.store"),
          }),
    )
    .map((line) => ` ${line}`)
    .join("");
}
