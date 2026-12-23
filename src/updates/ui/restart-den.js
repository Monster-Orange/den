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

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

async function openOnPort(port, was) {
  if (!port || !location.port || !LOOPBACK.includes(location.hostname)) return;
  const there = new URL(location.href);
  there.port = String(port);
  const limit = Number(was?.restartWaitSeconds) * 1000 || 90_000;
  const until = Date.now() + limit;
  while (Date.now() < until) {
    await new Promise((done) => setTimeout(done, 1000));
    try {
      await fetch(new URL("/api/server-info", there), {
        mode: "no-cors",
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      continue;
    }
    location.assign(there.href);
    await new Promise(() => {});
  }
}

let running = null;

export function restartDen({
  before = null,
  post = true,
  from = undefined,
  button = undefined,
  port = undefined,
} = {}) {
  if (running) return running;
  running = (async () => {
    const was = before ?? (await serverInfo());
    const { busyAction } = await import("/page-kit/ui/busy-den.js");
    return busyAction(
      "restart-den",
      async (headers) => {
        if (!post) {
          await openOnPort(port, was);
          return {};
        }
        const api = window.denShell?.api;
        const body = from ? { from } : {};
        if (!api) throw new Error("restart needs the page's shell");
        const sent = await api("POST", "/api/web/restart", body, { headers });
        await openOnPort(sent?.port, was);
        return sent;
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
