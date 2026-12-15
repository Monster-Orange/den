export const GATE_HOLD_ROWS = [
  {
    id: "server.gate_waiter_return",
    category: "server",
    label:
      "A waiting test run keeps its place this long after it ends, in minutes",
    description:
      "When a waiting test run ends without giving up its place (a restart, or its window closed), its place in line is kept this long. Run again, it takes its place back. After that, the place is let go and the run says so the next time it asks. 0: let go at once. __DEN_CLI__ gate settings --waiter-return-minutes 10",
    keywords: ["gate", "slot", "queue", "restart", "place", "waiting"],
    scope: "user",
    keys: ["gate_slots.waiter_return_minutes"],
    control: { type: "number", min: 0, max: 1440, step: 1 },
    read: (ctx) => ctx.data.gate_slots?.waiterReturnMinutes ?? 10,
    write: (v, ctx) => ctx.post({ gate_slots: { waiter_return_minutes: v } }),
  },
  {
    id: "server.gate_holder_silent",
    category: "server",
    label: "A stopped holder's silent run is ended after, in minutes",
    description:
      "An agent that is stopped or waiting on a dialog, with a run past twice its estimate and silent this long, loses its slot: Den stops the command and the next in line starts. __DEN_CLI__ gate settings --holder-silent-minutes 10",
    keywords: ["gate", "slot", "agent", "stopped", "dialog", "silent"],
    scope: "user",
    keys: ["gate_slots.holder_silent_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1 },
    read: (ctx) => ctx.data.gate_slots?.holderSilentMinutes ?? 10,
    write: (v, ctx) => ctx.post({ gate_slots: { holder_silent_minutes: v } }),
  },
];
