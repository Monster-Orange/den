async function serverInfo() {
  try {
    const r = await fetch("/api/server-info", {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (r.status !== 200) return null;
    return await r.json();
  } catch {
    return null;
  }
}

let running = null;

export function restartDen({
  before = null,
  post = true,
  from = undefined,
  button = undefined,
} = {}) {
  if (running) return running;
  running = (async () => {
    const was = before ?? (await serverInfo());
    const { busyAction } = await import("/page-kit/ui/busy-den.js");
    return busyAction(
      "restart-den",
      (headers) => {
        if (!post) return Promise.resolve({});
        const api = window.denShell?.api;
        const body = from ? { from } : {};
        if (api) return api("POST", "/api/web/restart", body, { headers });
        return Promise.reject(new Error("restart needs the page's shell"));
      },
      { before: was ?? undefined, button },
    );
  })().finally(() => {
    running = null;
  });
  return running;
}

if (typeof window !== "undefined") window.denRestart = restartDen;

export const restartFrom = (from) => (e) =>
  void restartDen({ from, button: e.currentTarget });
