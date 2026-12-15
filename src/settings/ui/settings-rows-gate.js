export const GATE_LOCK_ROWS = [
  {
    id: "server.gate_memory_reading_keep_seconds",
    category: "server",
    label: "If a memory reading fails, keep the last one for (seconds)",
    description:
      "When free memory or swap can't be read, the last good reading stands this many seconds. After that the reading is unknown, and an unknown reading holds new runs here while another run here is going. 0 holds at once. __DEN_CLI__ gate settings --memory-reading-keep-seconds 30",
    keywords: ["gate", "slot", "tests", "queue", "memory", "swap"],
    scope: "user",
    keys: ["gate_slots.memory_reading_keep_seconds"],
    control: { type: "number", min: 0, max: 3600, step: 1 },
    read: (ctx) => ctx.data.gate_slots?.memoryReadingKeepSeconds ?? 30,
    write: (v, ctx) =>
      ctx.post({ gate_slots: { memory_reading_keep_seconds: v } }),
  },
  {
    id: "server.gate_lock_wait_seconds",
    category: "server",
    label: "Wait for the test queue's lock (seconds)",
    description:
      "How long one try waits for another run to let go of the gate's lock. A queued run keeps its place and tries again; any other caller gets the code gate_lock_busy. __DEN_CLI__ gate settings --lock-wait-seconds 10",
    keywords: ["gate", "slot", "tests", "queue", "lock"],
    scope: "user",
    keys: ["gate_slots.lock_wait_seconds"],
    control: { type: "number", min: 1, max: 600, step: 1 },
    read: (ctx) => ctx.data.gate_slots?.lockWaitSeconds ?? 10,
    write: (v, ctx) => ctx.post({ gate_slots: { lock_wait_seconds: v } }),
  },
];
