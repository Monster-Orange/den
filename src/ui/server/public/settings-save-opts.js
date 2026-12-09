const CONTROL = "button, input, select, textarea";

function saveSlot(url, body) {
  const paths = (v, at) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.keys(v).flatMap((k) => paths(v[k], at ? `${at}.${k}` : k))
      : [at];
  return ["save", url, body.workspace, paths(body, "").join(",")]
    .filter(Boolean)
    .join(":");
}

export function trackPressed(ctx) {
  let last = null;
  const note = (e) => {
    last = e.target?.closest?.(CONTROL) ?? last;
  };
  globalThis.document?.addEventListener?.("click", note, true);
  globalThis.document?.addEventListener?.("change", note, true);
  Object.defineProperty(ctx, "pressed", {
    get() {
      const el = last?.isConnected ? last : globalThis.document?.activeElement;
      return el?.matches?.(CONTROL) ? el : undefined;
    },
  });
}

export const saveOpts = (url, body) => ({
  slot: saveSlot(url, body),
  toastFast: false,
});
