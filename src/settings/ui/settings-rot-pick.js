export const pk = { for: null };

const host = globalThis.window;
if (host && typeof host.addEventListener === "function") {
  for (const e of ["den:settings-discarded", "den:settings-committed"])
    host.addEventListener(e, () => {
      pk.for = null;
    });
}
