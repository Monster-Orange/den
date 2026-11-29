
export function terminalFailText(err, t) {
  const e = err?.message || String(err);
  return t(err?.code === "pty_open" ? "ag.term.ptyFailed" : "ag.term.failed", {
    e,
  });
}

export function startFailTail(err) {
  const d = err?.data ?? err?.body ?? null;
  if ((err?.code ?? d?.code) !== "exited_at_once") return [];
  const tail = d?.tail;
  return Array.isArray(tail)
    ? tail.filter((l) => typeof l === "string").slice(-20)
    : [];
}

export function startFailText(err, t) {
  const e = err?.message || String(err);
  return err?.code === "pty_open" ? t("ag.term.ptyFailed", { e }) : e;
}
