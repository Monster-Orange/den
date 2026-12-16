export const pk = { for: null };

if (typeof window !== "undefined") {
  for (const e of ["den:settings-discarded", "den:settings-committed"])
    window.addEventListener(e, () => {
      pk.for = null;
    });
}
