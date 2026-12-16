const SEEN = "den-coach-seen";
const EVERY_MS = 60_000;
let worth = [];

const shell = () => globalThis.window?.denShell;

function seen() {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function recount() {
  const known = seen();
  const n = worth.filter((id) => !known.includes(id)).length;
  shell()?.setState?.({ coachNew: n });
}

export function markCoachSeen(ids) {
  try {
    const known = seen();
    for (const id of ids) if (!known.includes(id)) known.push(id);
    localStorage.setItem(SEEN, JSON.stringify(known.slice(-500)));
  } catch (e) {
    void e;
  }
  recount();
}

async function poll() {
  if (!document.hidden) {
    try {
      const r = await fetch("/api/coach/worth", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const b = r.ok ? await r.json() : null;
      worth = Array.isArray(b?.worth) ? b.worth : [];
      recount();
    } catch (e) {
      void e;
    }
  }
  setTimeout(poll, EVERY_MS);
}

export function mountCoachCount() {
  setTimeout(poll, 2500);
}
