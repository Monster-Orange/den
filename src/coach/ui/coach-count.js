const EVERY_MS = 60_000;
const WORTH = ["coach", "worth"];
const SEEN = ["coach", "seen"];

const shell = () => globalThis.window?.denShell;

async function client() {
  if (!globalThis.window?.denQuery) await import("/islands/query.js");
  return globalThis.window.denQuery;
}

async function recount() {
  const q = await client();
  const b = await q.get(WORTH, () => shell().api("GET", "/api/coach/worth"));
  const n = b?.on && b?.ranAt && Array.isArray(b.unseen) ? b.unseen.length : 0;
  shell()?.setState?.({ coachNew: n });
}

export async function markCoachSeen() {
  shell()?.setState?.({ coachNew: 0 });
  try {
    const q = await client();
    // busy-ok: opening the Coach page marks its findings seen; there is no button to hold
    await q.save(SEEN, () => shell().api("POST", "/api/coach/seen", {}), {
      also: [WORTH],
    })({});
    await recount();
  } catch (e) {
    void e;
  }
}

async function poll() {
  if (!document.hidden) {
    try {
      await recount();
    } catch (e) {
      void e;
    }
  }
  setTimeout(poll, EVERY_MS);
}

export function mountCoachCount() {
  setTimeout(poll, 2500);
}
