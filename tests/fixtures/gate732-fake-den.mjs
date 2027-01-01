const BUSY = "the agent is busy with a turn";

const KEEPS_OPEN = ["first-turn-never-over", "first-turn-shown-open"];

export function fakeDen(fault = null) {
  const id = { session: "s-1" };
  let clock = 1_800_000_000_000;
  let agent = null;
  let turn = false;
  let job = false;
  let active = null;
  let n = 0;
  let waiting = [];
  let asked = false;
  const keys = [];
  const realNow = Date.now;
  Date.now = () => clock;

  const type = (dv) => {
    const text = `from: Gate Writer\n\n${dv.text}`;
    keys.push({ at: clock, text, enter: true });
    if (fault === "typed-twice" && dv.n === 2)
      keys.push({ at: clock, text, enter: true });
    if (fault === "first-turn-not-seen" && dv.n === 1) return;
    active = { ids: [dv.id], sawBusy: false };
  };
  const pump = () => {
    if (active && turn) active.sawBusy = true;
    if (active?.sawBusy && !turn && !KEEPS_OPEN.includes(fault)) active = null;
    if (asked && !turn) {
      asked = false;
      if (fault === "restarts-after-turn") id.session = "s-2";
    }
    if (!waiting.length || (active && fault !== "first-turn-shown-open"))
      return;
    const dv = waiting[0];
    if (fault === "never-typed" && dv.n === 1) return;
    if (fault === "held-after-turn" && dv.n === 2) return;
    if (turn && fault !== "typed-mid-turn") {
      if (fault === "no-reason") return;
      dv.reason =
        fault === "other-reason" ? "the agent is asking for permission" : BUSY;
      return;
    }
    waiting = waiting.slice(1);
    type(dv);
  };
  const tick = (ms) => {
    for (let t = 0; t < ms; t += 500) {
      clock += 500;
      pump();
    }
  };

  const restart = () => {
    if (turn) {
      if (fault === "refused-mid-turn")
        return { status: 409, body: { ok: false, code: "turn_unknown" } };
      if (fault === "restarts-mid-turn") id.session = "s-2";
      asked = true;
      return { status: 202, body: { ok: true, pending: true, state: "turn" } };
    }
    if (!job || (fault === "job-forgotten" && n === 2)) {
      if (fault !== "job-forgotten") id.session = "s-2";
      return { status: 202, body: { ok: true, pending: true, state: "now" } };
    }
    return {
      status: 409,
      body: {
        ok: false,
        code: "job_running",
        job: { minutes: 0, command: "sleep 270" },
      },
    };
  };

  const ctx = {
    log() {},
    async sleep(ms) {
      tick(ms);
    },
    async until(fn, ms) {
      const from = clock;
      while (clock - from <= ms) {
        if (await fn()) return clock - from;
        tick(500);
      }
      return null;
    },
    transcriptPath: () => "/bed/cfg/t.jsonl",
    readBed(rel) {
      if (rel === "state:hub/deliveries-seen.json")
        return JSON.stringify({
          held: {
            queue: waiting.length
              ? {
                  [agent]: waiting.map((d) => ({
                    id: d.id,
                    ...(d.reason ? { held_reason: d.reason } : {}),
                  })),
                }
              : {},
            active: active ? { [agent]: active } : {},
          },
        });
      if (rel === `state:agents/${agent}.json`)
        return JSON.stringify({ session: { id: id.session } });
      return null;
    },
    agent(name) {
      agent = name;
      return {
        start: () => ({ code: 0 }),
        running: async () => 5,
        state: () => "running",
        remove: () => ({ code: 0 }),
        print() {},
        async hook(event) {
          if (event === "Stop") turn = false;
        },
        async sh(cmd) {
          const rec = JSON.parse(/^printf '%s\\n' '(.*)' >> /.exec(cmd)[1]);
          if (rec.type === "user") turn = true;
          return { status: 0, out: "", err: "" };
        },
        typed: async ({ since }) =>
          keys
            .filter((k) => k.at >= since)
            .map(({ text, enter }) => ({ text, enter })),
      };
    },
    async fetch(path, init) {
      const body = JSON.parse(init.body);
      let r = { status: 200, body: { ok: true } };
      if (path.endsWith("/restart")) r = restart();
      else if (body.text.startsWith("/bg ")) job = fault !== "no-job";
      else if (body.text === "/bg-stop") job = false;
      return { status: r.status, body: JSON.stringify(r.body) };
    },
    hub: {
      async comment({ text }) {
        n++;
        waiting.push({ id: `dv-${n}`, n, text });
        return { id: `dv-${n}` };
      },
      async delivery() {
        return { state: "held", ack: null };
      },
    },
  };
  return { ctx, close: () => void (Date.now = realNow) };
}
