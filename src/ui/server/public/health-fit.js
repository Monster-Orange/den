import { compareRepos, rollupRepo } from "./health-rollup.js";

export function buildRow(rows, groups) {
  const byRepo = new Map();
  for (const r of rows || []) {
    if (!byRepo.has(r.repo)) byRepo.set(r.repo, []);
    byRepo.get(r.repo).push(r);
  }
  const repoOf = new Map(
    [...byRepo].map(([repo, signals]) => {
      const rollup = rollupRepo(repo, signals);
      return [
        repo,
        {
          repo,
          state: rollup.state,
          rollup,
          focused: signals.some((s) => s.focused),
          items: signals,
        },
      ];
    }),
  );
  const flat = [...repoOf.values()].sort(compareRepos);
  const units = [];
  for (const { app, repos } of groups || [
    { app: null, repos: [...repoOf.keys()] },
  ]) {
    const members = repos
      .map((r) => repoOf.get(r))
      .filter(Boolean)
      .sort(compareRepos);
    if (!members.length) continue;
    if (!app)
      for (const m of members) units.push({ app: null, repos: [m], ...key(m) });
    else
      units.push({
        app,
        repos: members,
        ...key({
          state: members[0].state,
          focused: members.some((m) => m.focused),
          repo: app.name,
        }),
      });
  }
  units.sort(compareRepos);
  return { units, flat };
}

const key = (x) => ({ state: x.state, focused: x.focused, repo: x.repo });

export function paintGate({
  delay = 300,
  cap = 8000,
  timers = globalThis,
} = {}) {
  let ready = true;
  let pending = null;
  let timer = null;
  let capTimer = null;
  const stop = (t) => t !== null && timers.clearTimeout(t);
  const fire = () => {
    stop(timer);
    timer = null;
    const paint = pending;
    pending = null;
    paint?.();
  };
  const settle = () => {
    stop(capTimer);
    capTimer = null;
    ready = true;
    fire();
  };
  return {
    get ready() {
      return ready;
    },
    hold() {
      ready = false;
      stop(timer);
      timer = null;
      stop(capTimer);
      capTimer = timers.setTimeout(settle, cap);
    },
    data(paint) {
      pending = paint;
      if (!ready) return;
      stop(timer);
      timer = timers.setTimeout(fire, delay);
    },
    done(paint) {
      if (paint) pending = paint;
      if (!ready) return settle();
      if (!pending) return;
      stop(timer);
      timer = timers.setTimeout(fire, delay);
    },
  };
}

export async function healthCycle({
  seed = [],
  last = null,
  gate,
  stream,
  fetchAll,
  paint,
  current = () => true,
}) {
  const keyOf = (r) => `${r.repo}/${r.service}`;
  const acc = new Map(seed);
  if (acc.size === 0) gate.hold();
  const paintOf = (m) => () => {
    if (current()) paint(m);
  };
  const partialOf = (m) => () => {
    if (!current()) return;
    const known = (last ? last() : null) ?? new Map();
    const out = new Map(known);
    for (const [k, r] of m) out.set(k, r);
    const described = new Set([...known.values()].map((r) => r.repo));
    for (const r of [...out.values()])
      if (!described.has(r.repo)) {
        described.add(r.repo);
        out.set(`${r.repo}/…`, {
          repo: r.repo,
          service: "…",
          ok: null,
          awaiting: true,
          idx: r.idx,
          focused: r.focused,
        });
      }
    paint(out);
  };
  const fresh = new Map();
  const end = await stream((r) => {
    acc.set(keyOf(r), r);
    fresh.set(keyOf(r), r);
    gate.data(partialOf(acc));
  });
  let complete = end === "done";
  if (!complete) {
    const rows = await fetchAll();
    if (Array.isArray(rows)) {
      fresh.clear();
      for (const r of rows) fresh.set(keyOf(r), r);
      complete = true;
    }
  }
  if (!current() || !complete) return null;
  if (fresh.size > 0 || !gate.ready) gate.done(paintOf(fresh));
  else gate.done();
  return fresh;
}

export function shellHealth(row) {
  let down = 0;
  const health = {};
  for (const r of row.flat) {
    health[r.repo] = r.state;
    down += r.rollup.down.length;
    for (const i of r.items) {
      if (i.awaiting) continue;
      health[`${r.repo}/${i.service}`] = r.rollup.awaiting
        ? "unknown"
        : i.ok === true
          ? "ok"
          : i.ok === false
            ? "down"
            : "unknown";
    }
  }
  return { down, health };
}
